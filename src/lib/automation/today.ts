// Lógica compartida de "trabajo de hoy" — usada por /api/automations/today
// (operador) y /api/automations/team/today (coordinador). Extraída de la ruta
// original para no duplicarla (spec-trabajo-hoy.md).
//
// Regla de "cumplida" (HU-3): un slot cuenta como hecho si el scheduler lo
// ejecutó (hasRunForSlot) O si hubo una corrida exitosa hoy a partir de la hora
// del slot (corrida manual cuenta). Así el ítem pasa a "Completada" en vez de
// quedarse "En curso" para siempre.

import * as db from "@/lib/db";
import type { Automation } from "./Automation";
import { dayOccurrences, scheduleLabel } from "./schedule";
import { prerequisiteLabel } from "./prerequisites";

export type TodayStatus = "pending" | "partial" | "completed" | "error";

export interface TodayItem {
  id: string;
  name: string;
  description: string;
  category: string;
  icon: string;
  kind: "recurring" | "interval" | "manual";
  isAutomatic: boolean;
  scheduleLabel: string;
  times: { at: string; done: boolean }[];
  ranToday: number;
  lastTodayStatus: string | null;
  nextRunAt: string | null;
  prerequisites: string[];
  requiresParams: boolean;
  status: TodayStatus;
}

const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

export const STATUS_PRIORITY: Record<TodayStatus, number> = {
  error: 0,
  pending: 1,
  partial: 2,
  completed: 3,
};

export function summarize(items: TodayItem[]) {
  return {
    scheduled: items.length,
    pending: items.filter((i) => i.status === "pending" || i.status === "partial").length,
    completed: items.filter((i) => i.status === "completed").length,
    errors: items.filter((i) => i.status === "error").length,
  };
}

export function sortTodayItems(items: TodayItem[]): TodayItem[] {
  return [...items].sort((x, y) => {
    const p = STATUS_PRIORITY[x.status] - STATUS_PRIORITY[y.status];
    if (p !== 0) return p;
    const tx = x.times[0]?.at ?? "99:99";
    const ty = y.times[0]?.at ?? "99:99";
    if (tx !== ty) return tx < ty ? -1 : 1;
    return x.name.localeCompare(y.name);
  });
}

/**
 * Items "de hoy" para una lista de automatizaciones visibles.
 * `now` se inyecta para poder probar; en producción es la hora actual.
 */
export function buildTodayItems(
  automations: Automation[],
  now: Date = new Date(),
): { items: TodayItem[]; summary: ReturnType<typeof summarize> } {
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const sinceIso = startOfDay.toISOString();

  const items: TodayItem[] = [];

  for (const a of automations) {
    if (!a.enabled) continue;
    const s = a.schedule;

    let kind: TodayItem["kind"];
    let times: TodayItem["times"] = [];

    if (s.type === "manual") {
      kind = "manual";
    } else if (s.type === "interval") {
      kind = "interval";
    } else {
      const occ = dayOccurrences(s, now);
      if (occ.length === 0) continue; // hoy no corresponde
      kind = "recurring";
      // HU-3: corridas exitosas de hoy (manual o programada) marcan slots cuya
      // hora ya pasó al momento de la corrida.
      const successes = db.getSuccessRunsSince(a.id, sinceIso);
      times = occ.map((o) => {
        const scheduledDone = db.hasRunForSlot(a.id, o.slot);
        const manualDone =
          !scheduledDone &&
          successes.some((runAt) => runAt.getTime() >= o.at.getTime());
        return { at: hhmm(o.at), done: scheduledDone || manualDone };
      });
    }

    const summary = db.getRunSummarySince(a.id, sinceIso);
    const doneCount = times.filter((t) => t.done).length;

    let status: TodayStatus;
    if (summary.lastStatus === "error" || summary.lastStatus === "timeout") {
      status = "error";
    } else if (kind === "recurring") {
      status =
        times.length > 0 && doneCount === times.length
          ? "completed"
          : doneCount > 0 || summary.count > 0
            ? "partial"
            : "pending";
    } else {
      status = summary.count > 0 ? "completed" : "pending";
    }

    items.push({
      id: a.id,
      name: a.name,
      description: a.description,
      category: a.category,
      icon: a.icon,
      kind,
      isAutomatic: kind !== "manual",
      scheduleLabel: scheduleLabel(s),
      times,
      ranToday: summary.count,
      lastTodayStatus: summary.lastStatus,
      nextRunAt: a.nextRunAt(now)?.toISOString() ?? null,
      prerequisites: a.prerequisites.map(prerequisiteLabel),
      requiresParams: a.params.length > 0,
      status,
    });
  }

  const sorted = sortTodayItems(items);
  return { items: sorted, summary: summarize(sorted) };
}
