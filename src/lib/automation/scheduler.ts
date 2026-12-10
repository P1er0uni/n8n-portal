// Scheduler — el "reloj". SOLO SERVIDOR. En cada tick encuentra lo vencido y
// lo ejecuta (identidad system). Soporta intervalos, varias horas por día
// (HU-C3) y política de ejecuciones perdidas (HU-C6).

import * as db from "@/lib/db";
import { makeContext } from "./context";
import { getAutomations } from "./registry";
import { dispatchNotifications } from "./notifications";
import { applyFailurePolicy } from "./failure";
import { enumerateOccurrences } from "./schedule";
import type { Automation } from "./Automation";
import type { PrerequisiteContext } from "./types";

export interface ScheduledRunResult {
  automationId: string;
  status: string;
  message: string;
  skipReason?: string;
}

async function executeAndRecord(
  a: Automation,
  ctx: PrerequisiteContext,
  slot: string | null,
  results: ScheduledRunResult[],
): Promise<void> {
  const res = await a.run(ctx);
  db.recordAutomationRun({
    automationId: a.id,
    slotKey: slot,
    trigger: "scheduled",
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
      slotKey: slot,
      trigger: "scheduled",
      attemptNo: att.attemptNo,
      status: att.status,
      startedAt: att.startedAt.toISOString(),
      finishedAt: att.finishedAt.toISOString(),
      durationSec: att.durationSec,
      message: att.message,
      n8nExecutionId: att.n8nExecutionId,
    });
  }
  await dispatchNotifications(a, res);
  await applyFailurePolicy(a, res);
  results.push({
    automationId: a.id,
    status: res.status,
    message: res.message,
    skipReason: res.skipReason,
  });
}

export async function runSchedulerTick(now: Date = new Date()): Promise<ScheduledRunResult[]> {
  const automations = getAutomations();
  const ctx = makeContext(now, { kind: "system" });
  const results: ScheduledRunResult[] = [];

  for (const a of automations) {
    if (!a.enabled) continue;
    const s = a.schedule;
    if (s.type === "manual") continue;

    // --- Intervalos: un slot por bucket, idempotente ---
    if (s.type === "interval") {
      const lastSlot = db.getLatestSlotKey(a.id);
      if (!a.isDue(now, lastSlot)) continue;
      const slot = a.currentSlotKey(now);
      if (slot && db.hasRunForSlot(a.id, slot)) continue;
      await executeAndRecord(a, ctx, slot, results);
      continue;
    }

    // --- Recurrente (daily/weekly/monthly), con varias horas + catch-up ---
    const lastRunAt = db.getLatestScheduledRunAt(a.id);
    const from =
      lastRunAt ?? new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const occurrences = enumerateOccurrences(s, from, now);
    if (occurrences.length === 0) continue;

    const policy = s.catchUp?.policy ?? "skip";
    const grace = s.catchUp?.graceMinutes;

    // skip / run-once: solo la última ocurrencia; catch-up: todas.
    let toRun = policy === "catch-up" ? occurrences : [occurrences[occurrences.length - 1]];

    // Ventana de gracia (solo para skip/run-once): descarta lo más viejo.
    if (grace != null && policy !== "catch-up") {
      const cutoff = now.getTime() - grace * 60_000;
      const within = toRun.filter((o) => o.at.getTime() >= cutoff);
      if (within.length === 0) continue;
      toRun = [within[within.length - 1]];
    }

    for (const occ of toRun) {
      if (db.hasRunForSlot(a.id, occ.slot)) continue;
      await executeAndRecord(a, ctx, occ.slot, results);
    }
  }

  return results;
}
