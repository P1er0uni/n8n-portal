// Contexto de evaluación de prerrequisitos — SOLO SERVIDOR.
// Reúne el "ahora", el actor, el acceso a ejecuciones previas y días hábiles.

import { countRunsSince, getLatestRunDetail, getLatestSuccessfulRunAt } from "@/lib/db";
import type { PrerequisiteActor, PrerequisiteContext } from "./types";

export const PORTAL_TZ =
  process.env.PORTAL_TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

// Festivos configurables (vacío por ahora). Formato "YYYY-MM-DD".
const HOLIDAYS = new Set<string>([]);

// Feature flags globales (HU-E2): lista separada por comas en PORTAL_FLAGS.
// Ej.: PORTAL_FLAGS="nueva-facturacion,modo-beta"
const FEATURE_FLAGS = new Set(
  (process.env.PORTAL_FLAGS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
);

export function isFeatureEnabled(key: string): boolean {
  return FEATURE_FLAGS.has(key.trim());
}

export function isBusinessDay(d: Date): boolean {
  const weekday = d.getDay();
  if (weekday === 0 || weekday === 6) return false;
  const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
  return !HOLIDAYS.has(key);
}

export function makeContext(now: Date, actor: PrerequisiteActor): PrerequisiteContext {
  return {
    now,
    timezone: PORTAL_TZ,
    actor,
    lastSuccessfulRun: (automationId) => getLatestSuccessfulRunAt(automationId),
    isBusinessDay,
    countRuns: (automationId, sinceIso) => countRunsSince(automationId, sinceIso),
    isFeatureEnabled,
    getLastRun: (automationId) => getLatestRunDetail(automationId),
  };
}
