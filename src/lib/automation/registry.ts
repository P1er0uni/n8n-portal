// Registry — SOLO SERVIDOR. Instancia las 50 automatizaciones a partir del
// seed, siembra historial/asignaciones iniciales y arma los DTOs para el cliente.

import * as db from "@/lib/db";
import type { PublicUser } from "@/lib/db-types";
import { Automation } from "./Automation";
import { prerequisiteLabel } from "./prerequisites";
import { scheduleLabel } from "./schedule";
import { AUTOMATION_CONFIGS } from "./seed";
import { matrixFromRows } from "./permissions";
import type { AutomationConfig, AutomationView, LastStatus } from "./types";

let seeded = false;

/** Aplica un override (posiblemente parcial) sobre una config del seed. */
function applyOverrideToConfig(
  cfg: AutomationConfig,
  ov: ReturnType<typeof db.getOverride>,
): AutomationConfig {
  if (!ov) return { ...cfg, enabled: cfg.enabled ?? true };
  return {
    ...cfg,
    name: ov.name ?? cfg.name,
    description: ov.description ?? cfg.description,
    category: ov.category ?? cfg.category,
    enabled: ov.enabled ?? cfg.enabled ?? true,
    schedule: (ov.schedule as AutomationConfig["schedule"]) ?? cfg.schedule,
    prerequisites:
      (ov.prerequisites as AutomationConfig["prerequisites"]) ?? cfg.prerequisites,
    prerequisiteMode:
      (ov.prerequisiteMode as AutomationConfig["prerequisiteMode"]) ??
      cfg.prerequisiteMode,
    prerequisiteTree:
      (ov.prerequisiteTree as AutomationConfig["prerequisiteTree"]) ??
      cfg.prerequisiteTree,
    params: (ov.params as AutomationConfig["params"]) ?? cfg.params,
    executionPolicy:
      (ov.executionPolicy as AutomationConfig["executionPolicy"]) ??
      cfg.executionPolicy,
    onFailure:
      (ov.onFailure as AutomationConfig["onFailure"]) ?? cfg.onFailure,
    notifications:
      (ov.notifications as AutomationConfig["notifications"]) ??
      cfg.notifications,
    n8n: (ov.n8n as AutomationConfig["n8n"]) ?? cfg.n8n,
  };
}

function withOverride(cfg: AutomationConfig): AutomationConfig {
  return applyOverrideToConfig(cfg, db.getOverride(cfg.id));
}

/** Config efectiva (seed + override guardado), o con un override explícito (para validar antes de guardar). */
export function getEffectiveConfig(
  id: string,
  override?: ReturnType<typeof db.getOverride>,
): AutomationConfig | null {
  const cfg = AUTOMATION_CONFIGS.find((c) => c.id === id);
  if (!cfg) return null;
  return applyOverrideToConfig(cfg, override ?? db.getOverride(id));
}

function hoursAgoIso(hours: number): string {
  return new Date(Date.now() - hours * 3_600_000).toISOString();
}

/** Siembra historial de ejecuciones y asignaciones iniciales (una sola vez). */
function ensureSeeded(): void {
  if (seeded) return;
  seeded = true;

  // (2026-12-10) Sin historial demo: el catálogo de relleno se eliminó y las
  // corridas reales viven en la BD. Solo se mantienen las asignaciones.

  // Asignaciones iniciales: siembra las que falten (idempotente por automatización).
  // Así las automatizaciones (p. ej. Topes Roaming) quedan asignadas a su
  // operador aunque la BD ya tuviera asignaciones de antes.
  for (const cfg of AUTOMATION_CONFIGS) {
    if (cfg.assignees && cfg.assignees.length > 0 && db.getAssignedUserIds(cfg.id).length === 0) {
      try {
        db.setAssignments(cfg.id, cfg.assignees);
      } catch {
        // Ignora asignaciones a usuarios inexistentes (no debe romper el arranque).
      }
    }
  }

  // Refuerzo para "Topes Roaming": aseguramos que TODAS sus automatizaciones
  // queden asignadas al operador correcto, resolviéndolo por correo (no por id).
  const topesOp = db.findUserByEmail("operador4@portal.dev");
  if (topesOp) {
    for (const cfg of AUTOMATION_CONFIGS) {
      if (cfg.category === "Topes Roaming") {
        try {
          db.setAssignments(cfg.id, [topesOp.id]);
        } catch {
          // no-op
        }
      }
    }
  }
}

export function getAutomations(): Automation[] {
  ensureSeeded();
  // Reconstruye desde seed+overrides en cada llamada (50 objetos, trivial):
  // así las ediciones del configurador se reflejan de inmediato.
  return AUTOMATION_CONFIGS.map((cfg) => new Automation(withOverride(cfg)));
}

export function getAutomation(id: string): Automation | undefined {
  return getAutomations().find((a) => a.id === id);
}

export function toView(a: Automation, now: Date): AutomationView {
  const assigneeIds = db.getAssignedUserIds(a.id);
  const assignees = assigneeIds.map((id) => {
    const u = db.findUserById(id);
    return { id, name: u?.name ?? `Usuario ${id}` };
  });

  const last = db.getLatestExecution(a.id);
  const status: LastStatus = last ? (last.status === "error" ? "error" : "success") : "never";
  const next = a.nextRunAt(now);

  return {
    id: a.id,
    name: a.name,
    description: a.description,
    category: a.category,
    icon: a.icon,
    params: a.params,
    steps: a.steps,
    requiresParams: a.params.length > 0,
    scheduleLabel: scheduleLabel(a.schedule),
    nextRunAt: next ? next.toISOString() : null,
    isAutomatic: a.schedule.type !== "manual",
    prerequisites: a.prerequisites.map(prerequisiteLabel),
    assignees,
    lastRunAt: last ? last.startedAt : null,
    lastStatus: status,
    durationSec: a.durationSec,
    enabled: a.enabled,
  };
}

/** Automatizaciones visibles para un usuario según la regla de asignación (§7.1). */
export function visibleAutomationsForUser(user: PublicUser): Automation[] {
  const all = getAutomations();

  // Matrices personalizadas por automatización (una sola consulta).
  const rows = db.getAllAutomationPermissions();
  const byAuto = new Map<string, ReturnType<typeof matrixFromRows>>();
  if (rows.length > 0) {
    const grouped = new Map<string, db.AutomationPermissionRow[]>();
    for (const r of rows) {
      const arr = grouped.get(r.automation_id) ?? [];
      arr.push(r);
      grouped.set(r.automation_id, arr);
    }
    for (const [aid, arr] of grouped) byAuto.set(aid, matrixFromRows(arr));
  }

  const assigned = user.role === "operador" ? db.getAssignedAutomationIds(user.id) : null;

  return all.filter((a) => {
    const m = byAuto.get(a.id);
    if (m) return m[user.role]?.view ?? false;
    if (user.role === "operador") return assigned!.has(a.id);
    return true; // coordinador / analista sin permisos personalizados
  });
}

export function listViewsForUser(user: PublicUser, now: Date = new Date()): AutomationView[] {
  return visibleAutomationsForUser(user).map((a) => toView(a, now));
}
