// Permisos por automatización y rol (HU-I1) — SOLO SERVIDOR.
// Si una automatización NO tiene filas en `automation_permissions`, se aplican
// las reglas actuales (coordinador todo; analista ve/ejecuta; operador solo las
// asignadas). Si tiene filas, esa matriz manda para todos los roles.

import * as db from "@/lib/db";
import type { PublicUser } from "@/lib/db-types";
import type { AutomationPermissionRow } from "@/lib/db";
import { DEFAULT_MATRIX, PERM_ROLES, type PermMatrix, type RolePerm } from "./types";

export { DEFAULT_MATRIX, PERM_ROLES };
export type { PermMatrix, RolePerm };

function emptyMatrix(): PermMatrix {
  return {
    coordinador: { view: false, run: false, edit: false },
    analista: { view: false, run: false, edit: false },
    operador: { view: false, run: false, edit: false },
  };
}

/** Construye una matriz a partir de filas (las no presentes = sin permiso). */
export function matrixFromRows(rows: AutomationPermissionRow[]): PermMatrix {
  const m = emptyMatrix();
  for (const r of rows) {
    m[r.role] = { view: !!r.can_view, run: !!r.can_run, edit: !!r.can_edit };
  }
  return m;
}

export interface PermissionState {
  custom: boolean;
  matrix: PermMatrix;
}

export function getPermissionState(automationId: string): PermissionState {
  const rows = db.getAutomationPermissions(automationId);
  if (rows.length === 0) {
    return { custom: false, matrix: { ...DEFAULT_MATRIX } };
  }
  return { custom: true, matrix: matrixFromRows(rows) };
}

export function canViewAutomation(user: PublicUser, automationId: string): boolean {
  const { custom, matrix } = getPermissionState(automationId);
  if (custom) return matrix[user.role]?.view ?? false;
  if (user.role === "operador") return db.getAssignedAutomationIds(user.id).has(automationId);
  return true;
}

export function canRunAutomation(user: PublicUser, automationId: string): boolean {
  const { custom, matrix } = getPermissionState(automationId);
  if (custom) return matrix[user.role]?.run ?? false;
  if (user.role === "operador") return db.getAssignedAutomationIds(user.id).has(automationId);
  return true;
}

export function canEditAutomation(user: PublicUser, automationId: string): boolean {
  const { custom, matrix } = getPermissionState(automationId);
  if (custom) return matrix[user.role]?.edit ?? false;
  return user.role === "coordinador";
}
