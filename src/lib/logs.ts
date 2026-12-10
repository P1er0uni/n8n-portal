// Registro de ejecuciones (logs). Mock + sesión, persistido en localStorage
// para que las ejecuciones del dashboard aparezcan en la página /logs.
// v0.2+: reemplazar por el historial real de ejecuciones de n8n.

import { getAutomationSteps } from "@/lib/automation/seed";

export type LogStatus = "success" | "error" | "canceled" | "running";
export type Trigger = "manual" | "automatico";

export interface LogStep {
  label: string;
  status: "done" | "error" | "skipped";
}

export interface LogEntry {
  id: string;
  automationId: string;
  automationName: string;
  category: string;
  trigger: Trigger;
  status: LogStatus;
  startedAt: number;
  durationSec: number;
  params: Record<string, string>;
  message: string;
  steps: LogStep[];
}

const STORAGE_KEY = "n8n-portal-logs";

export function createLogId(): string {
  return "exec_" + Math.random().toString(36).slice(2, 10);
}

function stepsFor(
  automationId: string,
  failedAt?: number,
  onlyDoneUpTo?: number,
): LogStep[] {
  const labels = getAutomationSteps(automationId);
  return labels.map((label, i) => {
    if (failedAt !== undefined) {
      if (i < failedAt) return { label, status: "done" };
      if (i === failedAt) return { label, status: "error" };
      return { label, status: "skipped" };
    }
    if (onlyDoneUpTo !== undefined) {
      return { label, status: i <= onlyDoneUpTo ? "done" : "skipped" };
    }
    return { label, status: "done" };
  });
}

// Historial de ejemplo precargado (relativo a "ahora").
// (2026-12-10) Seeds de las Topes Roaming — el resto del catálogo demo se retiró.
function seedLogs(): LogEntry[] {
  const now = Date.now();
  const H = 3_600_000;
  return [
    {
      id: "exec_a1f93c2e",
      automationId: "tope-1",
      automationName: "Tope 1 — análisis y ejecución (DDS000176)",
      category: "Topes Roaming",
      trigger: "manual",
      status: "success",
      startedAt: now - 3 * H,
      durationSec: 6.1,
      params: {},
      message: "ALERTADO con 2 línea(s). Propuesta creada: pendiente de tu aprobación.",
      steps: stepsFor("tope-1"),
    },
    {
      id: "exec_b7d41a90",
      automationId: "tope-2",
      automationName: "Tope 2 — análisis y ejecución (DDS000177)",
      category: "Topes Roaming",
      trigger: "manual",
      status: "success",
      startedAt: now - 5 * H,
      durationSec: 3.2,
      params: {},
      message: "ALERTADO con 2 línea(s). Propuesta creada: pendiente de tu aprobación.",
      steps: stepsFor("tope-2"),
    },
    {
      id: "exec_c92e6b17",
      automationId: "tope-3",
      automationName: "Tope 3 — análisis y ejecución (DDS000178)",
      category: "Topes Roaming",
      trigger: "manual",
      status: "success",
      startedAt: now - 26 * H,
      durationSec: 8.4,
      params: {},
      message: "Sin líneas afectadas para este control.",
      steps: stepsFor("tope-3"),
    },
    {
      id: "exec_d3a8f502",
      automationId: "tope-4",
      automationName: "Tope 4 — análisis y ejecución (DDS000179)",
      category: "Topes Roaming",
      trigger: "manual",
      status: "success",
      startedAt: now - 26 * H - 3 * H,
      durationSec: 9.0,
      params: {},
      message: "Sin líneas afectadas para este control.",
      steps: stepsFor("tope-4"),
    },
  ];
}

export function loadLogs(): LogEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LogEntry[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // almacenamiento no disponible o corrupto → usar semilla
  }
  const seeded = seedLogs();
  saveLogs(seeded);
  return seeded;
}

export function saveLogs(logs: LogEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(logs));
  } catch {
    // sin persistencia
  }
}

// ---- Store observable para useSyncExternalStore ----
const EMPTY: LogEntry[] = [];
let cached: LogEntry[] | null = null;
const listeners = new Set<() => void>();

export function subscribeLogs(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getLogsSnapshot(): LogEntry[] {
  if (cached === null) {
    cached = typeof window === "undefined" ? EMPTY : loadLogs();
  }
  return cached;
}

export function getLogsServerSnapshot(): LogEntry[] {
  return EMPTY;
}

function emit(): void {
  listeners.forEach((l) => l());
}

export function appendLog(entry: LogEntry): void {
  const next = [entry, ...getLogsSnapshot()];
  cached = next;
  saveLogs(next);
  emit();
}

