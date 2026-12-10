// Modelo de dominio de la automatización (spec-automatizacion.md).
// Tipos puros, importables desde cliente y servidor. La clase vive aparte.

import type { Role } from "@/lib/roles";

// ---- Parámetros de formulario ----
export type ParamType = "text" | "date" | "select";

export interface AutomationParam {
  key: string;
  label: string;
  type: ParamType;
  required: boolean;
  placeholder?: string;
  options?: string[]; // solo para select
  defaultValue?: string;
}

export type LastStatus = "success" | "error" | "never";

export type AutomationIcon =
  | "report"
  | "mail"
  | "database"
  | "package"
  | "invoice"
  | "clean"
  | "calendar"
  | "users"
  | "shield"
  | "bell"
  | "sync"
  | "chart";

// ---- Horario (presets + hora) ----
export type Frequency = "daily" | "weekly" | "monthly";

export interface ManualSchedule {
  type: "manual";
  validFrom?: string; // "YYYY-MM-DD" (opcional)
  validUntil?: string;
}

export type CatchUpPolicy = "skip" | "run-once" | "catch-up";

export interface RecurringSchedule {
  type: "recurring";
  frequency: Frequency;
  atTime: string; // "HH:MM" 24h (primera hora; compat)
  times?: string[]; // varias horas "HH:MM"; si existe, manda sobre atTime
  daysOfWeek?: number[]; // 0=Dom … 6=Sáb (weekly)
  dayOfMonth?: number; // 1..31 (monthly, se recorta al último día)
  validFrom?: string; // ventana de vigencia opcional
  validUntil?: string;
  /** Qué hacer con ejecuciones perdidas (sistema caído) — HU-C6. */
  catchUp?: { policy: CatchUpPolicy; graceMinutes?: number };
}

export interface IntervalSchedule {
  type: "interval";
  everyMinutes: number; // cada N minutos
  validFrom?: string;
  validUntil?: string;
}

export type Schedule = ManualSchedule | RecurringSchedule | IntervalSchedule;

// ---- Política de ejecución (HU-F1 / HU-F2) ----
export type BackoffKind = "none" | "linear" | "exponential";

export interface ExecutionPolicy {
  /** Reintentos tras el primer intento (0 = sin reintentos). */
  maxRetries: number;
  /** Cómo crece la espera entre intentos. */
  backoff: BackoffKind;
  /** Espera base en segundos (lineal = base·n, exponencial = base·2^(n-1)). */
  retryDelaySec: number;
  /** Ventana total máxima para reintentar desde el inicio, en segundos (opcional). */
  retryWindowSec?: number;
  /** Tiempo máximo por intento, en segundos (0/undefined = sin límite). */
  timeoutSec?: number;
  /** HU-F3 — máximo de ejecuciones simultáneas de esta automatización (undefined = sin límite). */
  maxConcurrent?: number;
  /** HU-F3 — máximo de ejecuciones por día (undefined = sin límite). */
  maxPerDay?: number;
  /** HU-F3 — qué hacer al alcanzar `maxConcurrent`: omitir o esperar turno. */
  onOverflow?: "reject" | "queue";
}

export const DEFAULT_EXECUTION_POLICY: ExecutionPolicy = {
  maxRetries: 0,
  backoff: "none",
  retryDelaySec: 0,
};

/** Normaliza una política parcial (de BD/JSON) a valores válidos y seguros. */
export function normalizeExecutionPolicy(
  p?: Partial<ExecutionPolicy> | null,
): ExecutionPolicy {
  const maxRetries =
    typeof p?.maxRetries === "number" && Number.isFinite(p.maxRetries)
      ? Math.min(10, Math.max(0, Math.trunc(p.maxRetries)))
      : 0;
  const backoff: BackoffKind =
    p?.backoff === "linear" || p?.backoff === "exponential" ? p.backoff : "none";
  const retryDelaySec =
    typeof p?.retryDelaySec === "number" && Number.isFinite(p.retryDelaySec)
      ? Math.max(0, p.retryDelaySec)
      : 0;
  const retryWindowSec =
    typeof p?.retryWindowSec === "number" && Number.isFinite(p.retryWindowSec)
      ? Math.max(0, p.retryWindowSec)
      : undefined;
  const timeoutSec =
    typeof p?.timeoutSec === "number" && Number.isFinite(p.timeoutSec) && p.timeoutSec > 0
      ? Math.trunc(p.timeoutSec)
      : undefined;
  const maxConcurrent =
    typeof p?.maxConcurrent === "number" && Number.isFinite(p.maxConcurrent) && p.maxConcurrent > 0
      ? Math.trunc(p.maxConcurrent)
      : undefined;
  const maxPerDay =
    typeof p?.maxPerDay === "number" && Number.isFinite(p.maxPerDay) && p.maxPerDay > 0
      ? Math.trunc(p.maxPerDay)
      : undefined;
  const onOverflow: "reject" | "queue" = p?.onOverflow === "queue" ? "queue" : "reject";
  return {
    maxRetries,
    backoff,
    retryDelaySec,
    retryWindowSec,
    timeoutSec,
    maxConcurrent,
    maxPerDay,
    onOverflow,
  };
}

// ---- Acción ante fallo (HU-F4) ----
export type FailureAction = "none" | "notify" | "disable" | "compensate";
export interface FailurePolicy {
  action: FailureAction;
  /** Para action="compensate": automatización a disparar como compensación. */
  compensationAutomationId?: string;
  /** Para action="notify": canal y destino ad-hoc (si falta, usa las reglas de notificación). */
  channel?: NotificationChannel;
  target?: string;
}

// ---- Notificaciones (HU-G1) ----
export type NotificationEvent = "success" | "error" | "timeout" | "skipped";
export type NotificationChannel = "email" | "slack" | "webhook";

export interface NotificationRule {
  /** Evento que dispara la notificación. */
  event: NotificationEvent;
  /** Canal de envío. */
  channel: NotificationChannel;
  /** Destinatario: correo, URL de webhook de Slack, o URL de webhook genérico. */
  target: string;
  /** Plantilla del mensaje; admite variables {{name}}, {{status}}, {{duration}}, {{reason}}, {{timestamp}}. */
  template?: string;
  /** Si es false se ignora (útil para desactivar sin borrar). */
  enabled?: boolean;
}

export interface NotificationDelivery {
  event: NotificationEvent;
  channel: NotificationChannel;
  target: string;
  status: "sent" | "simulated" | "error";
  detail?: string;
  message: string;
  at: Date;
}

export const NOTIFICATION_EVENTS: NotificationEvent[] = [
  "success",
  "error",
  "timeout",
  "skipped",
];
export const NOTIFICATION_CHANNELS: NotificationChannel[] = [
  "email",
  "slack",
  "webhook",
];

// ---- Permisos por automatización y rol (HU-I1) ----
export interface RolePerm {
  view: boolean;
  run: boolean;
  edit: boolean;
}
export type PermMatrix = Record<Role, RolePerm>;
export const PERM_ROLES: Role[] = ["coordinador", "analista", "operador"];
/** Matriz por defecto (reglas actuales). operador: view/run limitado por asignación. */
export const DEFAULT_MATRIX: PermMatrix = {
  coordinador: { view: true, run: true, edit: true },
  analista: { view: true, run: true, edit: false },
  operador: { view: true, run: true, edit: false },
};

// ---- Prerrequisitos ----
export type PrerequisiteMode = "all" | "any";

export interface DependencyPrerequisite {
  type: "dependency";
  automationId: string;
  automationName?: string; // para etiquetas legibles
  withinMinutes?: number;
}

export interface MinTimePrerequisite {
  type: "minTime";
  time: string; // "HH:MM"
}

export interface RolePrerequisite {
  type: "role";
  roles: Role[];
}

export interface DateWindowPrerequisite {
  type: "dateWindow";
  from?: string; // "YYYY-MM-DD"
  to?: string;
  businessDaysOnly?: boolean;
}

export interface MaxTimePrerequisite {
  type: "maxTime";
  time: string; // "HH:MM" — no ejecutar después de esta hora
}

export interface QuotaPrerequisite {
  type: "quota";
  max: number; // máximo de ejecuciones por periodo
  period: "day" | "week";
}

/** HU-E2 — interruptor global (feature flag). */
export interface FeatureFlagPrerequisite {
  type: "featureFlag";
  key: string;
  /** Estado esperado; por defecto `true` (activo). */
  expect?: boolean;
}

/** HU-E2 — condición sobre los datos de la última ejecución de otra automatización. */
export interface DataConditionPrerequisite {
  type: "dataCondition";
  automationId: string;
  automationName?: string;
  field: "status" | "message";
  operator: "exists" | "eq" | "neq" | "contains";
  value?: string;
}

/** HU-E2 — estado de la última ejecución de n8n de otra automatización. */
export interface N8nStatePrerequisite {
  type: "n8nState";
  automationId: string;
  automationName?: string;
  expect: AttemptStatus;
}

export type Prerequisite =
  | DependencyPrerequisite
  | MinTimePrerequisite
  | RolePrerequisite
  | DateWindowPrerequisite
  | MaxTimePrerequisite
  | QuotaPrerequisite
  | FeatureFlagPrerequisite
  | DataConditionPrerequisite
  | N8nStatePrerequisite;

// ---- Árbol AND/OR anidado (HU-E1) ----
export interface PrereqConditionNode {
  kind: "condition";
  condition: Prerequisite;
}
export interface PrereqGroupNode {
  kind: "group";
  mode: PrerequisiteMode;
  children: PrereqNode[];
}
export type PrereqNode = PrereqConditionNode | PrereqGroupNode;

// ---- Contexto y resultados ----
export interface PrerequisiteActorUser {
  kind: "user";
  user: { id: number; name: string; role: Role };
}
export type PrerequisiteActor = { kind: "system" } | PrerequisiteActorUser;

export interface PrerequisiteContext {
  now: Date;
  timezone: string;
  actor: PrerequisiteActor;
  lastSuccessfulRun(automationId: string): Date | null;
  isBusinessDay(d: Date): boolean;
  /** automatización cuyo prerrequisito se evalúa (para cuota) */
  currentAutomationId?: string;
  /** ejecuciones (success/error) desde `sinceIso`, para cuota */
  countRuns(automationId: string, sinceIso: string): number;
  /** HU-E2 — estado de un feature flag global. */
  isFeatureEnabled(key: string): boolean;
  /** HU-E2 — última ejecución de una automatización (para dataCondition/n8nState). */
  getLastRun(automationId: string): { status: string; message: string; finishedAt: string } | null;
}

export interface PrerequisiteFailure {
  code: string; // "dependency" | "minTime" | "role" | "dateWindow"
  message: string;
}

export interface PrerequisiteResult {
  ok: boolean;
  failed: PrerequisiteFailure[];
}

export type RunStatus = "success" | "error" | "timeout" | "skipped" | "canceled";

/** Resultado de un intento individual (para el registro de intentos). */
export type AttemptStatus = "success" | "error" | "timeout";

export interface RunAttempt {
  attemptNo: number;
  status: AttemptStatus;
  startedAt: Date;
  finishedAt: Date;
  durationSec: number;
  message: string;
  n8nExecutionId?: string;
}

export interface RunResult {
  status: RunStatus;
  startedAt: Date;
  finishedAt: Date;
  durationSec: number;
  message: string;
  n8nExecutionId?: string;
  skipReason?: string;
  /** Resumen que respondió el workflow de n8n (estado, cantidad, propuesta_id…). */
  detalle?: Record<string, unknown>;
  /** Intentos realizados (incluye reintentos); vacío si se omitió por prerrequisito. */
  attempts?: RunAttempt[];
}

// ---- Config e instancia ----
export interface AutomationConfig {
  id: string;
  name: string;
  description: string;
  category: string;
  icon: AutomationIcon;
  n8n: { workflowId?: string; webhookUrl?: string };
  schedule: Schedule;
  prerequisiteMode?: PrerequisiteMode; // default "all"
  prerequisites?: Prerequisite[];
  /** HU-E1 — árbol AND/OR anidado. Si existe, manda sobre prerequisites+mode. */
  prerequisiteTree?: PrereqNode;
  params: AutomationParam[];
  /** Política de reintentos/timeout. Ausente = sin reintentos ni timeout. */
  executionPolicy?: ExecutionPolicy;
  /** HU-F4 — qué hacer cuando una ejecución termina en error/timeout. */
  onFailure?: FailurePolicy;
  /** Reglas de notificación por evento. Ausente = sin notificaciones. */
  notifications?: NotificationRule[];
  steps: string[];
  durationSec: number;
  /** ids de usuario (rol operador) responsables — responsabilidad y visibilidad */
  assignees?: number[];
  /** si está activa (el scheduler la ignora si no lo está) */
  enabled?: boolean;
}

// ---- DTO hacia el cliente ----
export interface AssigneeView {
  id: number;
  name: string;
}

export interface AutomationView {
  id: string;
  name: string;
  description: string;
  category: string;
  icon: AutomationIcon;
  params: AutomationParam[];
  steps: string[];
  requiresParams: boolean;
  scheduleLabel: string;
  nextRunAt: string | null; // ISO
  isAutomatic: boolean;
  prerequisites: string[]; // etiquetas legibles
  assignees: AssigneeView[];
  lastRunAt: string | null; // ISO
  lastStatus: LastStatus;
  durationSec: number;
  enabled: boolean;
}
