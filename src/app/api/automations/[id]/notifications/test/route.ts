// POST /api/automations/[id]/notifications/test — envía una notificación de
// prueba por el canal indicado (solo coordinador). Sirve para validar el
// transporte (p. ej. el envío real de emails cuando se configure el gateway).

import { getCurrentUser } from "@/lib/session";
import { getAutomation } from "@/lib/automation/registry";
import { dispatchNotifications } from "@/lib/automation/notifications";
import { canEditAutomation } from "@/lib/automation/permissions";
import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_EVENTS,
  type NotificationRule,
  type RunStatus,
} from "@/lib/automation/types";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sin sesión" }, { status: 401 });

  const { id } = await params;
  const automation = getAutomation(id);
  if (!automation) {
    return Response.json({ error: "Automatización no encontrada" }, { status: 404 });
  }
  if (!canEditAutomation(user, id)) {
    return Response.json({ error: "No tienes permiso sobre esta automatización" }, { status: 403 });
  }

  let body: { rule?: NotificationRule };
  try {
    body = (await request.json()) ?? {};
  } catch {
    return Response.json({ error: "Solicitud inválida" }, { status: 400 });
  }

  const rule = body.rule;
  if (!rule || !rule.channel || !rule.target?.trim()) {
    return Response.json(
      { error: "Falta la regla (canal y destinatario)." },
      { status: 400 },
    );
  }
  if (!NOTIFICATION_CHANNELS.includes(rule.channel)) {
    return Response.json({ error: "Canal inválido" }, { status: 400 });
  }
  if (!NOTIFICATION_EVENTS.includes(rule.event)) {
    return Response.json({ error: "Evento inválido" }, { status: 400 });
  }

  const status: RunStatus = rule.event === "skipped" ? "skipped" : rule.event;
  const now = new Date();
  const deliveries = await dispatchNotifications(
    {
      id: automation.id,
      name: automation.name,
      category: automation.category,
      notifications: [{ ...rule, enabled: true }],
    },
    {
      status,
      startedAt: now,
      finishedAt: now,
      durationSec: 0,
      message: "Notificación de prueba",
      skipReason: status === "skipped" ? "Prueba de notificación" : undefined,
    },
  );

  return Response.json({ delivery: deliveries[0] ?? null });
}
