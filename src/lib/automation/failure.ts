// Acción ante fallo (HU-F4) — SOLO SERVIDOR.
// Se aplica DESPUÉS de registrar el resultado, cuando la corrida terminó en
// error o timeout. Opciones: desactivar, notificar o disparar una compensación.
// Nunca lanza: la acción de fallo no debe romper la ejecución ni el scheduler.

import * as db from "@/lib/db";
import { makeContext } from "./context";
import { dispatchNotifications } from "./notifications";
import { getAutomation } from "./registry";
import type { Automation } from "./Automation";
import type { NotificationEvent, NotificationRule, RunResult } from "./types";

const MAX_DEPTH = 3;

function recordRun(a: Automation, res: RunResult): void {
  db.recordAutomationRun({
    automationId: a.id,
    slotKey: null,
    // "manual" (no "scheduled") para no interferir con el cálculo de catch-up.
    trigger: "manual",
    status: res.status,
    actor: null,
    startedAt: res.startedAt.toISOString(),
    finishedAt: res.finishedAt.toISOString(),
    durationSec: res.durationSec,
    message: res.message,
    skipReason: res.skipReason,
    n8nExecutionId: res.n8nExecutionId,
  });
  for (const att of res.attempts ?? []) {
    db.recordAutomationAttempt({
      automationId: a.id,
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
}

export async function applyFailurePolicy(
  a: Automation,
  result: RunResult,
  depth = 0,
): Promise<void> {
  if (result.status !== "error" && result.status !== "timeout") return;
  const policy = a.onFailure;
  if (!policy || policy.action === "none") return;
  if (depth >= MAX_DEPTH) return;

  try {
    switch (policy.action) {
      case "disable": {
        const ov = db.getOverride(a.id) ?? {};
        db.upsertOverride(a.id, { ...ov, enabled: false });
        break;
      }
      case "notify": {
        const target = (policy.target ?? "").trim();
        if (!target) break;
        const rule: NotificationRule = {
          event: result.status as NotificationEvent,
          channel: policy.channel ?? "email",
          target,
          enabled: true,
        };
        await dispatchNotifications(
          { id: a.id, name: a.name, category: a.category, notifications: [rule] },
          result,
        );
        break;
      }
      case "compensate": {
        const compId = policy.compensationAutomationId;
        if (!compId || compId === a.id) break;
        const comp = getAutomation(compId);
        if (!comp) break;
        const ctx = makeContext(new Date(), { kind: "system" });
        const res = await comp.run(ctx, { force: true });
        recordRun(comp, res);
        await dispatchNotifications(comp, res);
        // Si la compensación también falla, aplica SU política (con límite de profundidad).
        await applyFailurePolicy(comp, res, depth + 1);
        break;
      }
    }
  } catch {
    // silencioso: la acción de fallo es best-effort
  }
}
