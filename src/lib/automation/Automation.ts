// Clase de dominio. Vive en el servidor (métodos + llamada a n8n); al cliente
// se le entrega un DTO plano (AutomationView), nunca una instancia (spec §10).

import { evaluatePrerequisites, evaluatePrerequisiteTree, flattenPrerequisiteTree } from "./prerequisites";
import { isDue, nextRunAt, slotKey } from "./schedule";
import { normalizeExecutionPolicy } from "./types";
import { acquire, release } from "./concurrency";
import type {
  AttemptStatus,
  AutomationConfig,
  ExecutionPolicy,
  FailurePolicy,
  PrerequisiteContext,
  PrerequisiteMode,
  PrerequisiteResult,
  PrereqNode,
  Prerequisite,
  RunAttempt,
  RunResult,
  Schedule,
  AutomationIcon,
  AutomationParam,
  NotificationRule,
} from "./types";

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Espera (ms) antes del reintento número `retryIndex` (1 = primer reintento). */
function retryDelayMs(policy: ExecutionPolicy, retryIndex: number): number {
  if (policy.backoff === "none" || policy.retryDelaySec <= 0) return 0;
  const base = policy.retryDelaySec * 1000;
  return policy.backoff === "linear" ? base * retryIndex : base * 2 ** (retryIndex - 1);
}

interface ExecuteOutcome {
  status: AttemptStatus;
  message: string;
  n8nExecutionId?: string;
  /** Resumen que respondió el workflow de n8n (estado, cantidad, propuesta_id…). */
  detalle?: Record<string, unknown>;
}

export class Automation {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category: string;
  readonly icon: AutomationIcon;
  readonly n8n: { workflowId?: string; webhookUrl?: string };
  readonly schedule: Schedule;
  readonly prerequisiteMode: PrerequisiteMode;
  readonly prerequisites: Prerequisite[];
  readonly prerequisiteTree?: PrereqNode;
  readonly params: AutomationParam[];
  readonly executionPolicy: ExecutionPolicy;
  readonly onFailure?: FailurePolicy;
  readonly notifications: NotificationRule[];
  readonly steps: string[];
  readonly durationSec: number;
  readonly assignees: number[];
  readonly enabled: boolean;

  constructor(config: AutomationConfig) {
    this.id = config.id;
    this.name = config.name;
    this.description = config.description;
    this.category = config.category;
    this.icon = config.icon;
    this.n8n = config.n8n;
    this.schedule = config.schedule;
    this.prerequisiteTree = config.prerequisiteTree;
    // Si hay árbol, se aplana para las etiquetas/DTO; si no, se usa la lista plana.
    this.prerequisites = config.prerequisiteTree
      ? flattenPrerequisiteTree(config.prerequisiteTree)
      : config.prerequisites ?? [];
    this.prerequisiteMode = config.prerequisiteMode ?? "all";
    this.params = config.params;
    this.executionPolicy = normalizeExecutionPolicy(config.executionPolicy);
    this.onFailure = config.onFailure;
    this.notifications = config.notifications ?? [];
    this.steps = config.steps;
    this.durationSec = config.durationSec;
    this.assignees = config.assignees ?? [];
    this.enabled = config.enabled ?? true;
  }

  /** ¿Le toca ejecutarse en `now`, dado el último slot atendido? */
  isDue(now: Date, lastHandledSlot: string | null): boolean {
    return isDue(this.schedule, now, lastHandledSlot);
  }

  /** Clave del slot vigente para `now` (null si es manual). */
  currentSlotKey(now: Date): string | null {
    return slotKey(this.schedule, now);
  }

  /** Próxima fecha en que tocaría, después de `after` (null si es manual). */
  nextRunAt(after: Date): Date | null {
    return nextRunAt(this.schedule, after);
  }

  /** Evalúa los prerrequisitos contra el contexto. */
  checkPrerequisites(ctx: PrerequisiteContext): PrerequisiteResult {
    const enriched: PrerequisiteContext = { ...ctx, currentAutomationId: this.id };
    if (this.prerequisiteTree) {
      return evaluatePrerequisiteTree(this.prerequisiteTree, enriched);
    }
    return evaluatePrerequisites(this.prerequisites, this.prerequisiteMode, enriched);
  }

  /**
   * Orquesta: evalúa prerrequisitos y dispara n8n.
   * No persiste el resultado (lo hace el servicio/API con acceso a la BD).
   */
  async run(
    ctx: PrerequisiteContext,
    opts: { force?: boolean; params?: Record<string, string> } = {},
  ): Promise<RunResult> {
    const startedAt = new Date();
    const pre = this.checkPrerequisites(ctx);

    // `force` salta los prerrequisitos de negocio, pero NUNCA el de rol.
    const blocking = opts.force
      ? pre.failed.filter((f) => f.code !== "role")
      : pre.failed;

    if (blocking.length > 0) {
      const finishedAt = new Date();
      return {
        status: "skipped",
        startedAt,
        finishedAt,
        durationSec: 0,
        message: "Omitida por prerrequisito",
        skipReason: blocking.map((b) => b.message).join(" "),
        attempts: [],
      };
    }

    // HU-F3 — límite de ejecuciones por día.
    const maxPerDay = this.executionPolicy.maxPerDay;
    if (maxPerDay) {
      const startOfDay = new Date(
        startedAt.getFullYear(),
        startedAt.getMonth(),
        startedAt.getDate(),
      );
      const runsToday = ctx.countRuns(this.id, startOfDay.toISOString());
      if (runsToday >= maxPerDay) {
        const finishedAt = new Date();
        return {
          status: "skipped",
          startedAt,
          finishedAt,
          durationSec: 0,
          message: "Omitida por límite diario",
          skipReason: `Se alcanzó el máximo de ${maxPerDay} ejecuciones por día.`,
          attempts: [],
        };
      }
    }

    // HU-F3 — límite de ejecuciones simultáneas (por automatización).
    const maxConcurrent = this.executionPolicy.maxConcurrent;
    let acquired = false;
    if (maxConcurrent) {
      acquired = await acquire(
        this.id,
        maxConcurrent,
        this.executionPolicy.onOverflow ?? "reject",
      );
      if (!acquired) {
        const finishedAt = new Date();
        return {
          status: "skipped",
          startedAt,
          finishedAt,
          durationSec: 0,
          message: "Omitida por concurrencia",
          skipReason: `Se alcanzó el máximo de ${maxConcurrent} ejecuciones simultáneas.`,
          attempts: [],
        };
      }
    }

    try {
      const attempts: RunAttempt[] = [];
      const policy = this.executionPolicy;
      const maxAttempts = policy.maxRetries + 1;
      let last: ExecuteOutcome | null = null;

      for (let attemptNo = 1; attemptNo <= maxAttempts; attemptNo++) {
        if (attemptNo > 1) {
          const waitMs = retryDelayMs(policy, attemptNo - 1);
          // Ventana de reintentos: no empezar un intento que caería fuera de ella.
          if (policy.retryWindowSec != null) {
            const elapsedMs = Date.now() - startedAt.getTime();
            if (elapsedMs + waitMs > policy.retryWindowSec * 1000) break;
          }
          if (waitMs > 0) await delay(waitMs);
        }

        const attemptStart = new Date();
        const outcome = await this.executeOnce(opts.params ?? {});
        const attemptEnd = new Date();
        attempts.push({
          attemptNo,
          status: outcome.status,
          startedAt: attemptStart,
          finishedAt: attemptEnd,
          durationSec: Math.max(0, (attemptEnd.getTime() - attemptStart.getTime()) / 1000),
          message: outcome.message,
          n8nExecutionId: outcome.n8nExecutionId,
        });
        last = outcome;

        if (outcome.status === "success") break;
      }

      const finishedAt = new Date();
      const final: ExecuteOutcome =
        last ?? { status: "error", message: "No se pudo ejecutar." };
      const retried = attempts.length > 1;

      return {
        status: final.status,
        startedAt,
        finishedAt,
        durationSec: Math.max(0, (finishedAt.getTime() - startedAt.getTime()) / 1000),
        message: retried ? `${final.message} (${attempts.length} intentos)` : final.message,
        n8nExecutionId: final.n8nExecutionId,
        detalle: final.detalle,
        attempts,
      };
    } finally {
      if (acquired) release(this.id);
    }
  }

  /** Un intento: dispara el webhook de n8n (con timeout), o simula si es placeholder. */
  private async executeOnce(params: Record<string, string>): Promise<ExecuteOutcome> {
    const url = this.n8n.webhookUrl;
    const isPlaceholder = !url || url.includes("tu-dominio.dev");
    const timeoutSec = this.executionPolicy.timeoutSec;

    if (isPlaceholder) {
      // Simulación (mientras no haya webhooks reales de n8n). N8N_SIM_MS permite
      // alargarla para probar el timeout en local.
      const simMs = Number(process.env.N8N_SIM_MS) || 300;
      if (timeoutSec && simMs > timeoutSec * 1000) {
        await delay(timeoutSec * 1000);
        return { status: "timeout", message: `Tiempo máximo excedido (${timeoutSec}s).` };
      }
      await delay(simMs);
      return { status: "success", message: `${this.name} completada` };
    }

    const controller = timeoutSec ? new AbortController() : null;
    const timer = controller
      ? setTimeout(() => controller.abort(), timeoutSec! * 1000)
      : null;

    try {
      const res = await fetch(url!, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "n8n-portal",
          automationId: this.id,
          params,
        }),
        signal: controller?.signal,
      });
      if (!res.ok) {
        return { status: "error", message: `n8n respondió con estado ${res.status}` };
      }
      // Los workflows de n8n responden con un resumen: { estado, mensaje, ... }.
      // Si viene, se muestra al operador; si no, el mensaje genérico.
      const data = (await res.json().catch(() => null)) as
        | { executionId?: string; estado?: string; mensaje?: string }
        | Record<string, unknown> & null;
      const mensaje =
        (data?.mensaje as string | undefined) ??
        (data?.estado ? `Resultado: ${data.estado}` : undefined) ??
        undefined;
      return {
        status: "success",
        message: mensaje ? `${this.name}: ${mensaje}` : `${this.name} completada`,
        n8nExecutionId: (data?.executionId as string | undefined) ?? undefined,
        detalle: (data as Record<string, unknown> | null) ?? undefined,
      };
    } catch {
      if (controller?.signal.aborted) {
        return { status: "timeout", message: `Tiempo máximo excedido (${timeoutSec}s).` };
      }
      return { status: "error", message: "No se pudo contactar a n8n." };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
