// Lógica de horario (presets + intervalos + varias horas). Cálculos en la zona
// horaria local del servidor (PORTAL_TZ). Soporta varias horas por día (HU-C3)
// y enumeración de ocurrencias para catch-up (HU-C6).

import type { RecurringSchedule, Schedule } from "./types";

export const WEEKDAYS_ES = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

/** Minutos desde medianoche de una fecha (hora local). */
export function minutesOfDay(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

/** "HH:MM" → minutos. */
export function timeToMinutes(time: string): number {
  const [h, m] = time.split(":").map((n) => parseInt(n, 10));
  return (h || 0) * 60 + (m || 0);
}

function ymd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Último día del mes de `d`. */
export function daysInMonth(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

/** Día efectivo del mes: recorta `dayOfMonth` al último día si el mes es corto. */
function effectiveDay(d: Date, dayOfMonth: number): number {
  return Math.min(dayOfMonth, daysInMonth(d));
}

/** Horas efectivas de un horario recurrente (ordenadas). */
export function recurringTimes(s: RecurringSchedule): string[] {
  const arr = s.times && s.times.length > 0 ? s.times : [s.atTime];
  return [...arr]
    .filter((t) => /^\d{2}:\d{2}$/.test(t))
    .sort((a, b) => timeToMinutes(a) - timeToMinutes(b));
}

/** ¿La fecha `d` cae dentro de la ventana de vigencia del horario? */
function withinValidity(schedule: Schedule, d: Date): boolean {
  if (schedule.type === "manual") return true;
  const today = ymd(d);
  if (schedule.validFrom && today < schedule.validFrom) return false;
  if (schedule.validUntil && today > schedule.validUntil) return false;
  return true;
}

/** ¿El día `d` corresponde a la recurrencia (frecuencia + días)? */
function dayMatches(s: RecurringSchedule, d: Date): boolean {
  switch (s.frequency) {
    case "daily":
      return true;
    case "weekly":
      return (s.daysOfWeek ?? []).includes(d.getDay());
    case "monthly":
      return d.getDate() === effectiveDay(d, s.dayOfMonth ?? 1);
  }
}

/** Ocurrencias (fecha + slot) de un día concreto. */
function occurrencesOnDay(s: RecurringSchedule, day: Date): { at: Date; slot: string }[] {
  return recurringTimes(s).map((t) => {
    const [h, m] = t.split(":").map((n) => parseInt(n, 10));
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h || 0, m || 0, 0, 0);
    return { at, slot: `${s.frequency}:${ymd(at)}:${t}` };
  });
}

/**
 * Todas las ocurrencias de un día (presentes y futuras), sólo si el día
 * cumple la frecuencia y la vigencia. Se usa para "programadas para hoy".
 */
export function dayOccurrences(
  schedule: Schedule,
  day: Date,
): { at: Date; slot: string }[] {
  if (schedule.type !== "recurring") return [];
  const d = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  if (!withinValidity(schedule, d)) return [];
  if (!dayMatches(schedule, d)) return [];
  return occurrencesOnDay(schedule, d);
}

/**
 * Clave del "slot" vigente para `d`, o null si es manual o aún no toca hoy.
 * Es la unidad de idempotencia del scheduler.
 */
export function slotKey(schedule: Schedule, d: Date): string | null {
  if (schedule.type === "manual") return null;
  if (schedule.type === "interval") {
    const bucketMs = Math.max(1, schedule.everyMinutes) * 60_000;
    return `interval:${schedule.everyMinutes}:${Math.floor(d.getTime() / bucketMs)}`;
  }
  if (!withinValidity(schedule, d)) return null;
  if (!dayMatches(schedule, d)) return null;
  const passed = occurrencesOnDay(schedule, d).filter((o) => o.at.getTime() <= d.getTime());
  return passed.length > 0 ? passed[passed.length - 1].slot : null;
}

/** ¿La automatización debe dispararse en `d`? (un slot; el catch-up lo maneja el scheduler) */
export function isDue(
  schedule: Schedule,
  d: Date,
  lastHandledSlot: string | null,
): boolean {
  if (schedule.type === "manual") return false;
  if (!withinValidity(schedule, d)) return false;

  if (schedule.type === "interval") {
    return slotKey(schedule, d) !== lastHandledSlot;
  }

  const slot = slotKey(schedule, d);
  if (!slot) return false;
  return slot !== lastHandledSlot;
}

/**
 * Ocurrencias de un horario recurrente en (fromExclusive, now], ordenadas.
 * Se usa para la política de ejecuciones perdidas (HU-C6).
 */
export function enumerateOccurrences(
  schedule: Schedule,
  fromExclusive: Date,
  now: Date,
  cap = 50,
): { at: Date; slot: string }[] {
  if (schedule.type !== "recurring") return [];
  const out: { at: Date; slot: string }[] = [];
  const startDay = new Date(fromExclusive.getFullYear(), fromExclusive.getMonth(), fromExclusive.getDate());
  const endDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  for (let d = new Date(startDay); d.getTime() <= endDay.getTime(); d.setDate(d.getDate() + 1)) {
    if (!withinValidity(schedule, d)) continue;
    if (!dayMatches(schedule, d)) continue;
    for (const occ of occurrencesOnDay(schedule, d)) {
      if (occ.at.getTime() > fromExclusive.getTime() && occ.at.getTime() <= now.getTime()) {
        out.push(occ);
      }
    }
    if (out.length > 2000) break;
  }
  out.sort((a, b) => a.at.getTime() - b.at.getTime());
  return out.slice(-cap);
}

/** Próxima fecha en que tocaría, después de `after` (null si es manual). */
export function nextRunAt(schedule: Schedule, after: Date): Date | null {
  if (schedule.type === "manual") return null;

  const cap = (cand: Date | null): Date | null => {
    if (!cand) return null;
    if (schedule.validUntil) {
      const limit = new Date(`${schedule.validUntil}T23:59:59`);
      if (cand.getTime() > limit.getTime()) return null;
    }
    return cand;
  };

  if (schedule.type === "interval") {
    const bucketMs = Math.max(1, schedule.everyMinutes) * 60_000;
    return cap(new Date((Math.floor(after.getTime() / bucketMs) + 1) * bucketMs));
  }

  // recurrente: escanear días hacia adelante y elegir la primera ocurrencia > after
  for (let i = 0; i <= 800; i++) {
    const day = new Date(after.getFullYear(), after.getMonth(), after.getDate() + i);
    if (!withinValidity(schedule, day)) continue;
    if (!dayMatches(schedule, day)) continue;
    for (const occ of occurrencesOnDay(schedule, day)) {
      if (occ.at.getTime() > after.getTime()) return cap(occ.at);
    }
  }
  return null;
}

/** Etiqueta legible del horario. */
export function scheduleLabel(schedule: Schedule): string {
  if (schedule.type === "manual") return "Manual";
  const suffix = schedule.validUntil ? ` · hasta ${schedule.validUntil}` : "";

  if (schedule.type === "interval") {
    const m = schedule.everyMinutes;
    const base = m >= 60 && m % 60 === 0 ? `Cada ${m / 60} h` : `Cada ${m} min`;
    return base + suffix;
  }

  const times = recurringTimes(schedule).join(", ");
  switch (schedule.frequency) {
    case "daily":
      return `Diario · ${times}${suffix}`;
    case "weekly": {
      const days = (schedule.daysOfWeek ?? []).map((d) => WEEKDAYS_ES[d]).join(", ");
      return `Semanal · ${days || "—"} · ${times}${suffix}`;
    }
    case "monthly":
      return `Mensual · día ${schedule.dayOfMonth ?? 1} · ${times}${suffix}`;
  }
}
