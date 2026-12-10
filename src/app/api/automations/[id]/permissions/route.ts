// PUT /api/automations/[id]/permissions — matriz de permisos por rol (HU-I1).
// Solo coordinador. custom=false borra la matriz (hereda reglas actuales).

import { setAutomationPermissions } from "@/lib/db";
import { getAutomation } from "@/lib/automation/registry";
import { getCurrentUser } from "@/lib/session";
import { getPermissionState, PERM_ROLES, type RolePerm } from "@/lib/automation/permissions";

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sin sesión" }, { status: 401 });
  if (user.role !== "coordinador") {
    return Response.json({ error: "Solo el coordinador define permisos" }, { status: 403 });
  }

  const { id } = await params;
  if (!getAutomation(id)) {
    return Response.json({ error: "Automatización no encontrada" }, { status: 404 });
  }

  let body: { custom?: boolean; matrix?: Record<string, RolePerm> };
  try {
    body = (await request.json()) ?? {};
  } catch {
    return Response.json({ error: "Solicitud inválida" }, { status: 400 });
  }

  if (typeof body.custom !== "boolean") {
    return Response.json({ error: "Falta 'custom' (boolean)" }, { status: 400 });
  }

  if (!body.custom) {
    setAutomationPermissions(id, []);
    return Response.json({ permissions: getPermissionState(id) });
  }

  const m = body.matrix;
  if (!m || typeof m !== "object") {
    return Response.json({ error: "Falta la matriz de permisos" }, { status: 400 });
  }

  const rows: { role: (typeof PERM_ROLES)[number]; view: boolean; run: boolean; edit: boolean }[] = [];
  for (const role of PERM_ROLES) {
    // El coordinador siempre conserva acceso completo (evita auto-bloqueo).
    if (role === "coordinador") {
      rows.push({ role, view: true, run: true, edit: true });
      continue;
    }
    const p = m[role];
    if (
      !p ||
      typeof p.view !== "boolean" ||
      typeof p.run !== "boolean" ||
      typeof p.edit !== "boolean"
    ) {
      return Response.json({ error: `Permisos inválidos para ${role}` }, { status: 400 });
    }
    rows.push({ role, view: p.view, run: p.run, edit: p.edit });
  }

  setAutomationPermissions(id, rows);
  return Response.json({ permissions: getPermissionState(id) });
}
