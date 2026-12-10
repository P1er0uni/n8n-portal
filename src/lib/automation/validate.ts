// Validación de la configuración de una automatización (HU-J2).
// SOLO SERVIDOR: verifica que una config sea coherente antes de guardar/activar.

import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_EVENTS,
  type AutomationConfig,
  type NotificationRule,
  type PrereqNode,
  type Prerequisite,
} from "./types";
import { ROLES } from "@/lib/roles";

const PARAM_TYPES = ["text", "date", "select"] as const; // tipos soportados por la UI de ejecución

export function validateConfig(cfg: AutomationConfig, existingIds: Set<string>): string[] {
  const errors: string[] = [];

  if (!cfg.name || !cfg.name.trim()) errors.push("El nombre es obligatorio.");
  if (!cfg.category || !cfg.category.trim()) errors.push("La categoría es obligatoria.");

  // Horario
  const s = cfg.schedule;
  if (!s || !["manual", "recurring", "interval"].includes(s.type)) {
    errors.push("El horario es inválido.");
  } else {
    if (s.type === "recurring") {
      if (!["daily", "weekly", "monthly"].includes(s.frequency))
        errors.push("Frecuencia de horario inválida.");
      if (!/^\d{2}:\d{2}$/.test(s.atTime)) errors.push("La hora debe tener formato HH:MM.");
      const times = s.times && s.times.length > 0 ? s.times : [s.atTime];
      if (times.some((t) => !/^\d{2}:\d{2}$/.test(t)))
        errors.push("Todas las horas deben tener formato HH:MM.");
      if (s.catchUp) {
        if (!["skip", "run-once", "catch-up"].includes(s.catchUp.policy))
          errors.push("Política de ejecuciones perdidas inválida.");
        if (
          s.catchUp.graceMinutes != null &&
          (!Number.isFinite(s.catchUp.graceMinutes) || s.catchUp.graceMinutes < 0)
        )
          errors.push("La ventana de gracia debe ser ≥ 0 minutos.");
      }
      if (s.frequency === "weekly" && (!s.daysOfWeek || s.daysOfWeek.length === 0))
        errors.push("Selecciona al menos un día de la semana.");
      if (s.frequency === "monthly" && (!s.dayOfMonth || s.dayOfMonth < 1 || s.dayOfMonth > 31))
        errors.push("El día del mes debe estar entre 1 y 31.");
    }
    if (s.type === "interval") {
      if (!Number.isFinite(s.everyMinutes) || s.everyMinutes < 1)
        errors.push("El intervalo debe ser de al menos 1 minuto.");
    }
    if (s.type !== "manual" && s.validFrom && s.validUntil && s.validFrom > s.validUntil) {
      errors.push("La vigencia: 'desde' no puede ser posterior a 'hasta'.");
    }
  }

  // Vínculo con n8n (HU-H1 / HU-J2)
  if (cfg.n8n?.webhookUrl && !/^https?:\/\//i.test(cfg.n8n.webhookUrl)) {
    errors.push("El webhook de n8n debe ser una URL http(s).");
  }

  // Parámetros
  const seen = new Set<string>();
  (cfg.params ?? []).forEach((p, i) => {
    const at = `Parámetro #${i + 1}`;
    if (!p.key || !p.key.trim()) errors.push(`${at}: la clave es obligatoria.`);
    else if (!/^[a-zA-Z0-9_]+$/.test(p.key))
      errors.push(`${at}: la clave solo admite letras, números y guion bajo.`);
    else if (seen.has(p.key)) errors.push(`${at}: la clave "${p.key}" está repetida.`);
    else seen.add(p.key);
    if (!p.label || !p.label.trim()) errors.push(`${at}: la etiqueta es obligatoria.`);
    if (!PARAM_TYPES.includes(p.type as (typeof PARAM_TYPES)[number]))
      errors.push(`${at}: tipo de campo inválido.`);
    if (p.type === "select" && (!p.options || p.options.length === 0))
      errors.push(`${at}: un select necesita al menos una opción.`);
  });

  // Política de ejecución (HU-F1 / HU-F2)
  const ep = cfg.executionPolicy;
  if (ep) {
    if (!Number.isInteger(ep.maxRetries) || ep.maxRetries < 0 || ep.maxRetries > 10)
      errors.push("Los reintentos deben ser un entero entre 0 y 10.");
    if (!["none", "linear", "exponential"].includes(ep.backoff))
      errors.push("El tipo de backoff es inválido.");
    if (ep.maxRetries > 0 && ep.backoff !== "none") {
      if (!Number.isFinite(ep.retryDelaySec) || ep.retryDelaySec < 0)
        errors.push("La espera entre reintentos debe ser ≥ 0 segundos.");
    }
    if (
      ep.retryWindowSec != null &&
      (!Number.isFinite(ep.retryWindowSec) || ep.retryWindowSec < 0)
    )
      errors.push("La ventana de reintentos debe ser ≥ 0 segundos.");
    if (
      ep.timeoutSec != null &&
      (!Number.isInteger(ep.timeoutSec) || ep.timeoutSec < 1 || ep.timeoutSec > 3600)
    )
      errors.push("El timeout debe estar entre 1 y 3600 segundos.");
    if (
      ep.maxConcurrent != null &&
      (!Number.isInteger(ep.maxConcurrent) || ep.maxConcurrent < 1)
    )
      errors.push("El máximo de ejecuciones simultáneas debe ser ≥ 1.");
    if (ep.maxPerDay != null && (!Number.isInteger(ep.maxPerDay) || ep.maxPerDay < 1))
      errors.push("El máximo de ejecuciones por día debe ser ≥ 1.");
    if (ep.onOverflow != null && !["reject", "queue"].includes(ep.onOverflow))
      errors.push("La política de desbordamiento de concurrencia es inválida.");
  }

  // Acción ante fallo (HU-F4)
  const of = cfg.onFailure;
  if (of) {
    if (!["none", "notify", "disable", "compensate"].includes(of.action))
      errors.push("La acción ante fallo es inválida.");
    if (of.action === "compensate") {
      if (!of.compensationAutomationId)
        errors.push("Elige la automatización de compensación.");
      else if (!existingIds.has(of.compensationAutomationId))
        errors.push("La automatización de compensación no existe.");
    }
    if (of.action === "notify") {
      if (of.channel && !NOTIFICATION_CHANNELS.includes(of.channel))
        errors.push("El canal de notificación de fallo es inválido.");
      if (of.target && (of.channel === "webhook" || of.channel === "slack") &&
        !/^https?:\/\//i.test(of.target))
        errors.push("La URL de notificación de fallo debe ser http(s).");
    }
  }

  // Notificaciones (HU-G1)
  if (cfg.notifications !== undefined) {
    if (!Array.isArray(cfg.notifications)) {
      errors.push("Las notificaciones deben ser una lista.");
    } else {
      (cfg.notifications as NotificationRule[]).forEach((r, i) => {
        const at = `Notificación #${i + 1}`;
        if (!NOTIFICATION_EVENTS.includes(r.event))
          errors.push(`${at}: evento inválido.`);
        if (!NOTIFICATION_CHANNELS.includes(r.channel))
          errors.push(`${at}: canal inválido.`);
        const target = (r.target ?? "").trim();
        if (!target) {
          errors.push(`${at}: el destinatario es obligatorio.`);
        } else if (r.channel === "email") {
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target))
            errors.push(`${at}: correo electrónico inválido.`);
        } else if (
          (r.channel === "webhook" || r.channel === "slack") &&
          !/^https?:\/\//i.test(target)
        ) {
          errors.push(`${at}: la URL debe empezar por http:// o https://.`);
        }
      });
    }
  }

  // Prerrequisitos (lista plana + árbol AND/OR — HU-E1/E2)
  const checkCondition = (p: Prerequisite, at: string) => {
    switch (p.type) {
      case "dependency":
        if (!p.automationId) errors.push(`${at}: elige la automatización requerida.`);
        else if (!existingIds.has(p.automationId))
          errors.push(`${at}: la automatización requerida no existe.`);
        break;
      case "minTime":
        if (!/^\d{2}:\d{2}$/.test(p.time)) errors.push(`${at}: hora inválida.`);
        break;
      case "role":
        if (!p.roles || p.roles.length === 0)
          errors.push(`${at}: selecciona al menos un rol.`);
        else if (p.roles.some((r) => !ROLES.includes(r)))
          errors.push(`${at}: rol inválido.`);
        break;
      case "dateWindow":
        break;
      case "maxTime":
        if (!/^\d{2}:\d{2}$/.test(p.time)) errors.push(`${at}: hora inválida.`);
        break;
      case "quota":
        if (!Number.isFinite(p.max) || p.max < 1)
          errors.push(`${at}: la cuota debe ser ≥ 1.`);
        else if (p.period !== "day" && p.period !== "week")
          errors.push(`${at}: periodo inválido.`);
        break;
      case "featureFlag":
        if (!p.key || !p.key.trim()) errors.push(`${at}: la clave del flag es obligatoria.`);
        break;
      case "dataCondition":
        if (!p.automationId) errors.push(`${at}: elige la automatización a consultar.`);
        else if (!existingIds.has(p.automationId))
          errors.push(`${at}: la automatización a consultar no existe.`);
        if (!["status", "message"].includes(p.field))
          errors.push(`${at}: campo de datos inválido.`);
        if (!["exists", "eq", "neq", "contains"].includes(p.operator))
          errors.push(`${at}: operador inválido.`);
        if (p.operator !== "exists" && !(p.value ?? "").length)
          errors.push(`${at}: indica el valor a comparar.`);
        break;
      case "n8nState":
        if (!p.automationId) errors.push(`${at}: elige la automatización de n8n.`);
        else if (!existingIds.has(p.automationId))
          errors.push(`${at}: la automatización de n8n no existe.`);
        if (!["success", "error", "timeout"].includes(p.expect))
          errors.push(`${at}: estado de n8n inválido.`);
        break;
      default:
        errors.push(`${at}: tipo desconocido.`);
    }
  };

  (cfg.prerequisites ?? []).forEach((p, i) =>
    checkCondition(p, `Prerrequisito #${i + 1}`),
  );

  const walkTree = (node: PrereqNode, path: string) => {
    if (node.kind === "condition") {
      checkCondition(node.condition, path);
      return;
    }
    if (node.mode !== "all" && node.mode !== "any")
      errors.push(`${path}: modo de grupo inválido.`);
    (node.children ?? []).forEach((child, i) =>
      walkTree(child, `${path} › ${i + 1}`),
    );
  };
  if (cfg.prerequisiteTree) walkTree(cfg.prerequisiteTree, "Grupo de prerrequisitos");

  return errors;
}
