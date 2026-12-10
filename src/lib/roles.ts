// Jerarquía de roles del portal — fuente única de verdad.
// Compartido entre cliente y servidor: sin imports de Node ni de la BD.

export type Role = "coordinador" | "analista" | "operador";

export const ROLES: readonly Role[] = [
  "coordinador",
  "analista",
  "operador",
] as const;

// Rango en la jerarquía: mayor = más alto. El coordinador (3) delega y audita;
// el analista (2) puede ser auditado; el operador (1) recibe tareas.
export const ROLE_RANK: Record<Role, number> = {
  coordinador: 3,
  analista: 2,
  operador: 1,
};

export const ROLE_LABEL: Record<Role, string> = {
  coordinador: "Coordinador",
  analista: "Analista",
  operador: "Operador",
};

// Permisos de la v0.2 (spec-usuarios.md §3). La v0.3 (tareas) solo agrega
// entradas aquí, no reescribe chequeos.
export type Permission =
  | "run-automations"
  | "view-logs"
  | "view-team";

const PERMISSIONS: Record<Permission, readonly Role[]> = {
  "run-automations": ROLES,
  "view-logs": ROLES,
  "view-team": ["coordinador"],
};

export function isRole(value: unknown): value is Role {
  return (
    typeof value === "string" &&
    (ROLES as readonly string[]).includes(value)
  );
}

export function can(role: Role, permission: Permission): boolean {
  return PERMISSIONS[permission].includes(role);
}
