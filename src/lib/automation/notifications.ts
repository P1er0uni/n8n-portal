// Motor de notificaciones (HU-G1) — SOLO SERVIDOR.
// Se ejecuta tras una corrida (manual o programada): mira las reglas de la
// automatización, filtra por evento y entrega por canal. Queda registrado en
// la tabla `notification_events` (enviado / simulado / error).
//
// Canales:
//  - webhook / slack: POST real si el destino es una URL http(s) real.
//  - email: se envía por un gateway HTTP configurable (PORTAL_MAIL_WEBHOOK).
//    Si no hay gateway, se registra como "simulado" (queda listo para probar
//    el envío real más adelante con solo definir la variable de entorno).

import { recordNotificationEvent } from "@/lib/db";
import type {
  NotificationChannel,
  NotificationDelivery,
  NotificationEvent,
  NotificationRule,
  RunResult,
  RunStatus,
} from "./types";

interface AutomationRef {
  id: string;
  name: string;
  category: string;
  notifications?: NotificationRule[];
}

const EVENT_LABEL: Record<NotificationEvent, string> = {
  success: "Exitosa",
  error: "Con error",
  timeout: "Timeout",
  skipped: "Omitida",
};

function isRealHttpUrl(target: string): boolean {
  if (!/^https?:\/\//i.test(target)) return false;
  return !/tu-dominio\.dev|example\.com|localhost/i.test(target);
}

function applyTemplate(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, key: string) => vars[key] ?? "");
}

function defaultTemplate(event: NotificationEvent): string {
  switch (event) {
    case "success":
      return "✅ {{name}} completó correctamente ({{duration}}s).";
    case "error":
      return "❌ {{name}} falló: {{reason}}";
    case "timeout":
      return "⏱️ {{name}} superó el tiempo máximo: {{reason}}";
    case "skipped":
      return "⊘ {{name}} se omitió: {{reason}}";
  }
}

/** Normaliza el resultado a un evento notificable (null si no aplica). */
function eventFromStatus(status: RunStatus): NotificationEvent | null {
  if (status === "success" || status === "error" || status === "timeout" || status === "skipped") {
    return status;
  }
  return null;
}

async function postJson(
  url: string,
  body: unknown,
): Promise<{ ok: boolean; detail?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, detail: `HTTP ${res.status}` };
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      detail: controller.signal.aborted
        ? "Tiempo de espera agotado"
        : e instanceof Error
          ? e.message
          : "No se pudo contactar el destino",
    };
  } finally {
    clearTimeout(timer);
  }
}

interface DeliveryOutcome {
  status: NotificationDelivery["status"];
  detail?: string;
}

async function deliver(
  rule: NotificationRule,
  automation: AutomationRef,
  event: NotificationEvent,
  message: string,
): Promise<DeliveryOutcome> {
  const channel: NotificationChannel = rule.channel;
  const target = (rule.target ?? "").trim();

  if (channel === "webhook" || channel === "slack") {
    if (!isRealHttpUrl(target)) {
      return {
        status: "simulated",
        detail: "URL de destino no real (placeholder); no se envió.",
      };
    }
    const body =
      channel === "slack"
        ? { text: message }
        : {
            source: "n8n-portal",
            automationId: automation.id,
            automationName: automation.name,
            event,
            message,
            at: new Date().toISOString(),
          };
    const r = await postJson(target, body);
    return r.ok ? { status: "sent" } : { status: "error", detail: r.detail };
  }

  // email → gateway HTTP configurable
  const gateway = process.env.PORTAL_MAIL_WEBHOOK;
  if (!gateway) {
    return {
      status: "simulated",
      detail:
        "Sin gateway de correo (define PORTAL_MAIL_WEBHOOK para envío real).",
    };
  }
  const r = await postJson(gateway, {
    to: target,
    from: process.env.PORTAL_MAIL_FROM ?? "portal@n8n.local",
    subject: `[${EVENT_LABEL[event]}] ${automation.name}`,
    text: message,
  });
  return r.ok ? { status: "sent" } : { status: "error", detail: r.detail };
}

/**
 * Entrega todas las notificaciones que correspondan al resultado de una corrida
 * y las registra en la BD. Nunca lanza: un fallo de envío no rompe la ejecución.
 */
export async function dispatchNotifications(
  automation: AutomationRef,
  result: RunResult,
): Promise<NotificationDelivery[]> {
  const event = eventFromStatus(result.status);
  if (!event) return [];

  const rules = (automation.notifications ?? []).filter(
    (r) => r && r.enabled !== false && r.event === event && r.target?.trim(),
  );
  if (rules.length === 0) return [];

  const reason = result.skipReason ?? result.message;
  const vars: Record<string, string> = {
    name: automation.name,
    category: automation.category,
    status: EVENT_LABEL[event],
    duration: result.durationSec.toFixed(1),
    reason,
    message: result.message,
    timestamp: result.finishedAt.toISOString(),
  };

  const deliveries: NotificationDelivery[] = [];
  for (const rule of rules) {
    const template = rule.template?.trim() || defaultTemplate(event);
    const text = applyTemplate(template, vars);
    let outcome: DeliveryOutcome;
    try {
      outcome = await deliver(rule, automation, event, text);
    } catch (e) {
      outcome = {
        status: "error",
        detail: e instanceof Error ? e.message : "Error inesperado",
      };
    }
    recordNotificationEvent({
      automationId: automation.id,
      event,
      channel: rule.channel,
      target: rule.target.trim(),
      status: outcome.status,
      detail: outcome.detail,
      message: text,
    });
    deliveries.push({
      event,
      channel: rule.channel,
      target: rule.target.trim(),
      status: outcome.status,
      detail: outcome.detail,
      message: text,
      at: new Date(),
    });
  }
  return deliveries;
}
