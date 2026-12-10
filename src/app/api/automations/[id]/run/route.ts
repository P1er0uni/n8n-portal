// POST /api/automations/[id]/run — ejecución manual.
// Evalúa prerrequisitos con el usuario como actor, dispara n8n y registra.

import { recordAutomationAttempt, recordAutomationRun } from "@/lib/db";
import { getAutomation } from "@/lib/automation/registry";
import { canRunAutomation } from "@/lib/automation/permissions";
import { makeContext } from "@/lib/automation/context";
import { getCurrentUser } from "@/lib/session";
import { dispatchNotifications } from "@/lib/automation/notifications";
import { applyFailurePolicy } from "@/lib/automation/failure";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return Response.json({ error: "Sin sesión" }, { status: 401 });
  }

  const { id } = await params;
  const automation = getAutomation(id);
  if (!automation) {
    return Response.json({ error: "Automatización no encontrada" }, { status: 404 });
  }

  // Permiso de ejecución (por rol/per-automatización; por defecto operador = asignadas).
  if (!canRunAutomation(user, id)) {
    return Response.json(
      { error: "No tienes permiso para ejecutar esta automatización" },
      { status: 403 },
    );
  }

  if (!automation.enabled) {
    return Response.json({
      status: "skipped",
      message: "Automatización inactiva",
      skipReason: "La automatización está desactivada.",
    });
  }

  let body: { params?: Record<string, string>; force?: boolean } = {};
  try {
    body = (await request.json()) ?? {};
  } catch {
    // sin cuerpo: ok
  }

  const ctx = makeContext(new Date(), {
    kind: "user",
    user: { id: user.id, name: user.name, role: user.role },
  });

  const result = await automation.run(ctx, {
    params: body.params ?? {},
    force: body.force,
  });

  recordAutomationRun({
    automationId: automation.id,
    slotKey: null,
    trigger: "manual",
    status: result.status,
    actor: user.id,
    startedAt: result.startedAt.toISOString(),
    finishedAt: result.finishedAt.toISOString(),
    durationSec: result.durationSec,
    message: result.message,
    skipReason: result.skipReason,
    n8nExecutionId: result.n8nExecutionId,
  });

  for (const att of result.attempts ?? []) {
    recordAutomationAttempt({
      automationId: automation.id,
      slotKey: null,
      trigger: "manual",
      attemptNo: att.attemptNo,
      status: att.status,
      startedAt: att.startedAt.toISOString(),
      finishedAt: att.finishedAt.toISOString(),
      durationSec: att.durationSec,
      message: att.message,
      n8nExecutionId: att.n8nExecutionId,
    });
  }

  // Notificaciones por evento (HU-G1). Nunca rompe la ejecución.
  await dispatchNotifications(automation, result);

  // Acción ante fallo (HU-F4): desactivar / notificar / compensar.
  await applyFailurePolicy(automation, result);

  return Response.json({
    status: result.status,
    message: result.message,
    skipReason: result.skipReason,
    durationSec: result.durationSec,
    detalle: result.detalle ?? null,
  });
}
