// GET/PATCH /api/automations/[id]/config — configurador de una automatización.
// Solo coordinador. Edita SOLO el "envoltorio" (no toca el workflow de n8n).

import {
  addAutomationVersion,
  getAssignedUserIds,
  getOverride,
  listUsers,
  upsertOverride,
} from "@/lib/db";
import {
  getAutomation,
  getAutomations,
  getEffectiveConfig,
  toView,
  visibleAutomationsForUser,
} from "@/lib/automation/registry";
import { getCurrentUser } from "@/lib/session";
import { validateConfig } from "@/lib/automation/validate";
import { canEditAutomation, getPermissionState } from "@/lib/automation/permissions";
import type { AutomationConfig, Schedule } from "@/lib/automation/types";

// Campos "envoltorio" editables (para el resumen de cambios de cada versión).
const EDITABLE_KEYS = [
  "name",
  "description",
  "category",
  "enabled",
  "schedule",
  "prerequisites",
  "prerequisiteMode",
  "prerequisiteTree",
  "params",
  "executionPolicy",
  "onFailure",
  "notifications",
  "n8n",
] as const;

function summarizeChanges(prev: AutomationConfig, next: AutomationConfig): string[] {
  const changed: string[] = [];
  for (const k of EDITABLE_KEYS) {
    const a = (prev as unknown as Record<string, unknown>)[k];
    const b = (next as unknown as Record<string, unknown>)[k];
    if (JSON.stringify(a) !== JSON.stringify(b)) changed.push(k);
  }
  return changed;
}

function isSchedule(v: unknown): v is Schedule {
  if (!v || typeof v !== "object") return false;
  const s = v as Record<string, unknown>;
  if (s.type === "manual") return true;
  if (s.type === "interval") {
    return typeof s.everyMinutes === "number" && s.everyMinutes >= 1;
  }
  if (s.type !== "recurring") return false;
  if (!["daily", "weekly", "monthly"].includes(String(s.frequency))) return false;
  if (typeof s.atTime !== "string" || !/^\d{2}:\d{2}$/.test(s.atTime)) return false;
  if (s.frequency === "weekly" && !Array.isArray(s.daysOfWeek)) return false;
  if (s.frequency === "monthly" && typeof s.dayOfMonth !== "number") return false;
  if (s.times !== undefined) {
    if (
      !Array.isArray(s.times) ||
      s.times.some((t) => typeof t !== "string" || !/^\d{2}:\d{2}$/.test(t))
    )
      return false;
  }
  if (s.catchUp !== undefined) {
    const c = s.catchUp as Record<string, unknown>;
    if (!c || typeof c !== "object") return false;
    if (!["skip", "run-once", "catch-up"].includes(String(c.policy))) return false;
    if (
      c.graceMinutes !== undefined &&
      (typeof c.graceMinutes !== "number" || c.graceMinutes < 0)
    )
      return false;
  }
  return true;
}

function isExecutionPolicy(v: unknown): boolean {
  if (!v || typeof v !== "object") return false;
  const p = v as Record<string, unknown>;
  if (
    typeof p.maxRetries !== "number" ||
    !Number.isInteger(p.maxRetries) ||
    p.maxRetries < 0 ||
    p.maxRetries > 10
  )
    return false;
  if (!["none", "linear", "exponential"].includes(String(p.backoff))) return false;
  if (typeof p.retryDelaySec !== "number" || p.retryDelaySec < 0) return false;
  if (
    p.retryWindowSec !== undefined &&
    (typeof p.retryWindowSec !== "number" || p.retryWindowSec < 0)
  )
    return false;
  if (
    p.timeoutSec !== undefined &&
    (typeof p.timeoutSec !== "number" || p.timeoutSec < 1 || p.timeoutSec > 3600)
  )
    return false;
  if (
    p.maxConcurrent !== undefined &&
    (typeof p.maxConcurrent !== "number" || !Number.isInteger(p.maxConcurrent) || p.maxConcurrent < 1)
  )
    return false;
  if (
    p.maxPerDay !== undefined &&
    (typeof p.maxPerDay !== "number" || !Number.isInteger(p.maxPerDay) || p.maxPerDay < 1)
  )
    return false;
  if (p.onOverflow !== undefined && !["reject", "queue"].includes(String(p.onOverflow)))
    return false;
  return true;
}

const PREREQ_TYPES = [
  "dependency",
  "minTime",
  "maxTime",
  "role",
  "dateWindow",
  "quota",
  "featureFlag",
  "dataCondition",
  "n8nState",
];

function isCondition(v: unknown): boolean {
  return (
    !!v &&
    typeof v === "object" &&
    PREREQ_TYPES.includes(String((v as Record<string, unknown>).type))
  );
}

function isPrereqTree(v: unknown, depth = 0): boolean {
  if (depth > 10 || !v || typeof v !== "object") return false;
  const n = v as Record<string, unknown>;
  if (n.kind === "condition") return isCondition(n.condition);
  if (n.kind === "group") {
    if (n.mode !== "all" && n.mode !== "any") return false;
    if (!Array.isArray(n.children)) return false;
    return n.children.every((c) => isPrereqTree(c, depth + 1));
  }
  return false;
}

function isFailurePolicy(v: unknown): boolean {
  if (!v || typeof v !== "object") return false;
  const f = v as Record<string, unknown>;
  if (!["none", "notify", "disable", "compensate"].includes(String(f.action)))
    return false;
  if (f.compensationAutomationId !== undefined && typeof f.compensationAutomationId !== "string")
    return false;
  if (f.channel !== undefined && !["email", "slack", "webhook"].includes(String(f.channel)))
    return false;
  if (f.target !== undefined && typeof f.target !== "string") return false;
  return true;
}

function isN8nLink(v: unknown): boolean {
  if (!v || typeof v !== "object") return false;
  const n = v as Record<string, unknown>;
  if (n.workflowId !== undefined && typeof n.workflowId !== "string") return false;
  if (n.webhookUrl !== undefined && typeof n.webhookUrl !== "string") return false;
  if (
    typeof n.webhookUrl === "string" &&
    n.webhookUrl.trim() !== "" &&
    !/^https?:\/\//i.test(n.webhookUrl)
  )
    return false;
  return true;
}

function isPrereqArray(v: unknown): boolean {
  if (!Array.isArray(v)) return false;
  return v.every(isCondition);
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sin sesión" }, { status: 401 });

  const { id } = await params;
  const a = getAutomation(id);
  if (!a) return Response.json({ error: "Automatización no encontrada" }, { status: 404 });

  // Ver: coordinador/analista ven todas; operador solo las asignadas.
  if (!visibleAutomationsForUser(user).some((x) => x.id === id)) {
    return Response.json({ error: "No tienes acceso a esta automatización" }, { status: 403 });
  }

  const operators = listUsers().filter((u) => u.role === "operador");

  return Response.json({
    view: toView(a, new Date()),
    config: {
      id: a.id,
      name: a.name,
      description: a.description,
      category: a.category,
      icon: a.icon,
      enabled: a.enabled,
      schedule: a.schedule,
      prerequisiteMode: a.prerequisiteMode,
      prerequisites: a.prerequisites,
      prerequisiteTree: a.prerequisiteTree,
      params: a.params,
      executionPolicy: a.executionPolicy,
      onFailure: a.onFailure,
      notifications: a.notifications,
      steps: a.steps,
      durationSec: a.durationSec,
    },
    n8n: a.n8n,
    assignees: getAssignedUserIds(a.id),
    operators,
    canEdit: canEditAutomation(user, id),
    permissions: getPermissionState(id),
  });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sin sesión" }, { status: 401 });

  const { id } = await params;
  if (!getAutomation(id)) {
    return Response.json({ error: "Automatización no encontrada" }, { status: 404 });
  }
  if (!canEditAutomation(user, id)) {
    return Response.json(
      { error: "No tienes permiso para editar esta automatización" },
      { status: 403 },
    );
  }

  const before = getEffectiveConfig(id);

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) ?? {};
  } catch {
    return Response.json({ error: "Solicitud inválida" }, { status: 400 });
  }

  const next = { ...(getOverride(id) ?? {}) };

  if ("name" in body) {
    if (typeof body.name !== "string" || !body.name.trim()) {
      return Response.json({ error: "Nombre inválido" }, { status: 400 });
    }
    next.name = body.name.trim();
  }
  if ("description" in body) {
    if (typeof body.description !== "string") {
      return Response.json({ error: "Descripción inválida" }, { status: 400 });
    }
    next.description = body.description;
  }
  if ("category" in body) {
    if (typeof body.category !== "string" || !body.category.trim()) {
      return Response.json({ error: "Categoría inválida" }, { status: 400 });
    }
    next.category = body.category.trim();
  }
  if ("enabled" in body) {
    next.enabled = !!body.enabled;
  }
  if ("schedule" in body) {
    if (!isSchedule(body.schedule)) {
      return Response.json({ error: "Horario inválido" }, { status: 400 });
    }
    next.schedule = body.schedule;
  }
  if ("prerequisites" in body) {
    if (!isPrereqArray(body.prerequisites)) {
      return Response.json({ error: "Prerrequisitos inválidos" }, { status: 400 });
    }
    next.prerequisites = body.prerequisites;
  }
  if ("prerequisiteMode" in body) {
    if (body.prerequisiteMode !== "all" && body.prerequisiteMode !== "any") {
      return Response.json({ error: "Modo inválido" }, { status: 400 });
    }
    next.prerequisiteMode = body.prerequisiteMode;
  }
  if ("prerequisiteTree" in body) {
    if (body.prerequisiteTree === null) {
      next.prerequisiteTree = undefined;
    } else if (!isPrereqTree(body.prerequisiteTree)) {
      return Response.json({ error: "Árbol de prerrequisitos inválido" }, { status: 400 });
    } else {
      next.prerequisiteTree = body.prerequisiteTree;
    }
  }
  if ("onFailure" in body) {
    if (body.onFailure === null) {
      next.onFailure = undefined;
    } else if (!isFailurePolicy(body.onFailure)) {
      return Response.json({ error: "Acción ante fallo inválida" }, { status: 400 });
    } else {
      next.onFailure = body.onFailure;
    }
  }
  if ("params" in body) {
    if (!Array.isArray(body.params)) {
      return Response.json({ error: "Parámetros inválidos" }, { status: 400 });
    }
    next.params = body.params;
  }
  if ("executionPolicy" in body) {
    if (!isExecutionPolicy(body.executionPolicy)) {
      return Response.json({ error: "Política de ejecución inválida" }, { status: 400 });
    }
    next.executionPolicy = body.executionPolicy;
  }
  if ("notifications" in body) {
    if (!Array.isArray(body.notifications)) {
      return Response.json({ error: "Notificaciones inválidas" }, { status: 400 });
    }
    next.notifications = body.notifications;
  }
  if ("n8n" in body) {
    if (!isN8nLink(body.n8n)) {
      return Response.json({ error: "Vínculo n8n inválido" }, { status: 400 });
    }
    next.n8n = body.n8n;
  }

  // Validación antes de guardar/activar (HU-J2)
  const effective = getEffectiveConfig(id, next);
  if (!effective) {
    return Response.json({ error: "Automatización no encontrada" }, { status: 404 });
  }
  const errors = validateConfig(effective, new Set(getAutomations().map((a) => a.id)));
  if (errors.length > 0) {
    return Response.json({ error: "Configuración inválida", details: errors }, { status: 400 });
  }

  upsertOverride(id, next);

  // Historial de versiones (HU-J1): registra solo si hubo cambios reales.
  const after = getEffectiveConfig(id);
  if (before && after) {
    const changed = summarizeChanges(before, after);
    if (changed.length > 0) {
      addAutomationVersion({
        automationId: id,
        configJson: JSON.stringify(after),
        author: user.id,
        summary: changed.join(", "),
      });
    }
  }

  const updated = getAutomation(id);
  return Response.json({ view: updated ? toView(updated, new Date()) : null });
}
