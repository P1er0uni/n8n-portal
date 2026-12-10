// Evaluación de prerrequisitos (spec §5).

import { ROLE_LABEL } from "@/lib/roles";
import { minutesOfDay, timeToMinutes } from "./schedule";
import type {
  PrereqNode,
  Prerequisite,
  PrerequisiteContext,
  PrerequisiteFailure,
  PrerequisiteMode,
  PrerequisiteResult,
} from "./types";

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}

/** Inicio del periodo (día o semana que empieza en lunes) para la cuota. */
function startOfPeriod(now: Date, period: "day" | "week"): Date {
  if (period === "day") return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const monday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - ((now.getDay() + 6) % 7),
  );
  return monday;
}

function evaluateOne(
  prereq: Prerequisite,
  ctx: PrerequisiteContext,
): PrerequisiteFailure | null {
  switch (prereq.type) {
    case "dependency": {
      const last = ctx.lastSuccessfulRun(prereq.automationId);
      const name = prereq.automationName ?? prereq.automationId;
      if (!last) {
        return {
          code: "dependency",
          message: `Requiere que «${name}» se haya ejecutado con éxito antes.`,
        };
      }
      if (
        prereq.withinMinutes !== undefined &&
        ctx.now.getTime() - last.getTime() > prereq.withinMinutes * 60_000
      ) {
        return {
          code: "dependency",
          message: `Requiere «${name}» ejecutada en los últimos ${prereq.withinMinutes} min.`,
        };
      }
      return null;
    }
    case "minTime": {
      if (minutesOfDay(ctx.now) < timeToMinutes(prereq.time)) {
        return {
          code: "minTime",
          message: `No se ejecuta antes de las ${prereq.time}.`,
        };
      }
      return null;
    }
    case "role": {
      // El sistema (reloj) está autorizado por diseño; el usuario debe tener el rol.
      if (ctx.actor.kind === "system") return null;
      if (!prereq.roles.includes(ctx.actor.user.role)) {
        return {
          code: "role",
          message: "No tienes permiso para ejecutar esta automatización.",
        };
      }
      return null;
    }
    case "dateWindow": {
      const today = ymd(ctx.now);
      if (prereq.from && today < prereq.from) {
        return { code: "dateWindow", message: `Disponible desde el ${prereq.from}.` };
      }
      if (prereq.to && today > prereq.to) {
        return { code: "dateWindow", message: `Disponible hasta el ${prereq.to}.` };
      }
      if (prereq.businessDaysOnly && !ctx.isBusinessDay(ctx.now)) {
        return { code: "dateWindow", message: "Solo se ejecuta en días hábiles." };
      }
      return null;
    }
    case "maxTime": {
      if (minutesOfDay(ctx.now) > timeToMinutes(prereq.time)) {
        return { code: "maxTime", message: `No se ejecuta después de las ${prereq.time}.` };
      }
      return null;
    }
    case "quota": {
      const id = ctx.currentAutomationId;
      if (!id) return null;
      const n = ctx.countRuns(id, startOfPeriod(ctx.now, prereq.period).toISOString());
      if (n >= prereq.max) {
        return {
          code: "quota",
          message: `Cuota alcanzada: máximo ${prereq.max} por ${prereq.period === "day" ? "día" : "semana"}.`,
        };
      }
      return null;
    }
    case "featureFlag": {
      const expect = prereq.expect ?? true;
      const enabled = ctx.isFeatureEnabled(prereq.key);
      if (enabled !== expect) {
        return {
          code: "featureFlag",
          message: `El interruptor «${prereq.key}» debe estar ${expect ? "activo" : "inactivo"}.`,
        };
      }
      return null;
    }
    case "dataCondition": {
      const name = prereq.automationName ?? prereq.automationId;
      const last = ctx.getLastRun(prereq.automationId);
      if (!last) {
        return { code: "dataCondition", message: `«${name}» no tiene ejecuciones previas.` };
      }
      const actual = String(
        prereq.field === "status" ? last.status : last.message ?? "",
      );
      const expected = prereq.value ?? "";
      let ok: boolean;
      switch (prereq.operator) {
        case "exists":
          ok = actual.trim() !== "";
          break;
        case "eq":
          ok = actual === expected;
          break;
        case "neq":
          ok = actual !== expected;
          break;
        case "contains":
          ok = actual.includes(expected);
          break;
        default:
          ok = false;
      }
      if (!ok) {
        const opLabel =
          prereq.operator === "exists"
            ? "con valor"
            : prereq.operator === "eq"
              ? "igual a"
              : prereq.operator === "neq"
                ? "distinto de"
                : "que contiene";
        return {
          code: "dataCondition",
          message: `Se requiere que «${name}» (${prereq.field}) sea ${opLabel} ${expected || ""}.`.trim(),
        };
      }
      return null;
    }
    case "n8nState": {
      const name = prereq.automationName ?? prereq.automationId;
      const last = ctx.getLastRun(prereq.automationId);
      if (!last) {
        return { code: "n8nState", message: `«${name}» no tiene ejecuciones en n8n.` };
      }
      if (last.status !== prereq.expect) {
        const label =
          prereq.expect === "success"
            ? "exitosa"
            : prereq.expect === "error"
              ? "con error"
              : "con timeout";
        return {
          code: "n8nState",
          message: `Se requiere que la última ejecución de «${name}» sea ${label}.`,
        };
      }
      return null;
    }
  }
}

export function evaluatePrerequisites(
  prerequisites: Prerequisite[],
  mode: PrerequisiteMode,
  ctx: PrerequisiteContext,
): PrerequisiteResult {
  if (prerequisites.length === 0) return { ok: true, failed: [] };

  const failures = prerequisites
    .map((p) => evaluateOne(p, ctx))
    .filter((f): f is PrerequisiteFailure => f !== null);

  if (mode === "any") {
    // Pasa si al menos uno se cumple → solo falla si TODOS fallaron.
    const ok = failures.length < prerequisites.length;
    return { ok, failed: ok ? [] : failures };
  }
  return { ok: failures.length === 0, failed: failures };
}

/** Evalúa un nodo del árbol AND/OR anidado (HU-E1), de forma recursiva. */
function evaluateNode(node: PrereqNode, ctx: PrerequisiteContext): PrerequisiteResult {
  if (node.kind === "condition") {
    const f = evaluateOne(node.condition, ctx);
    return { ok: !f, failed: f ? [f] : [] };
  }
  const children = node.children ?? [];
  if (children.length === 0) return { ok: true, failed: [] };
  const results = children.map((c) => evaluateNode(c, ctx));

  if (node.mode === "any") {
    if (results.some((r) => r.ok)) return { ok: true, failed: [] };
    const failed = results.flatMap((r) => r.failed);
    return {
      ok: false,
      failed: [
        {
          code: "group",
          message: `Ninguna alternativa se cumplió: ${failed.map((f) => f.message).join(" ")}`,
        },
      ],
    };
  }
  const failed = results.flatMap((r) => r.failed);
  return { ok: failed.length === 0, failed };
}

/** Evalúa el árbol completo de prerrequisitos. */
export function evaluatePrerequisiteTree(
  tree: PrereqNode,
  ctx: PrerequisiteContext,
): PrerequisiteResult {
  return evaluateNode(tree, ctx);
}

/** Todas las condiciones de un árbol (para etiquetas legibles / compatibilidad). */
export function flattenPrerequisiteTree(tree: PrereqNode): Prerequisite[] {
  if (tree.kind === "condition") return [tree.condition];
  return (tree.children ?? []).flatMap(flattenPrerequisiteTree);
}

/** Etiqueta legible de un prerrequisito (para el DTO de UI). */
export function prerequisiteLabel(prereq: Prerequisite): string {
  switch (prereq.type) {
    case "dependency":
      return `Requiere: ${prereq.automationName ?? prereq.automationId}`;
    case "minTime":
      return `No antes de ${prereq.time}`;
    case "role":
      return `Solo ${prereq.roles.map((r) => ROLE_LABEL[r]).join(", ")}`;
    case "dateWindow": {
      if (prereq.businessDaysOnly) return "Días hábiles";
      if (prereq.from && prereq.to) return `${prereq.from} → ${prereq.to}`;
      if (prereq.from) return `Desde ${prereq.from}`;
      if (prereq.to) return `Hasta ${prereq.to}`;
      return "Ventana de fechas";
    }
    case "maxTime":
      return `No después de ${prereq.time}`;
    case "quota":
      return `Máx ${prereq.max}/${prereq.period === "day" ? "día" : "semana"}`;
    case "featureFlag":
      return `Flag «${prereq.key}» ${prereq.expect === false ? "inactivo" : "activo"}`;
    case "dataCondition":
      return `Datos de ${prereq.automationName ?? prereq.automationId}: ${prereq.field} ${
        prereq.operator === "exists" ? "existe" : `${prereq.operator} ${prereq.value ?? ""}`
      }`;
    case "n8nState":
      return `n8n de ${prereq.automationName ?? prereq.automationId}: ${
        prereq.expect === "success" ? "exitosa" : prereq.expect === "error" ? "error" : "timeout"
      }`;
  }
}
