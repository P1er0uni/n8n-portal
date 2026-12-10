// PATCH /api/automations/[id]/assignees — el coordinador asigna la
// automatización a uno o más operadores (responsabilidad y visibilidad, §7.1).

import { findUserById, getAssignedUserIds, setAssignments } from "@/lib/db";
import { getAutomation } from "@/lib/automation/registry";
import { getCurrentUser } from "@/lib/session";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return Response.json({ error: "Sin sesión" }, { status: 401 });
  }
  if (user.role !== "coordinador") {
    return Response.json(
      { error: "Solo el coordinador puede asignar automatizaciones" },
      { status: 403 },
    );
  }

  const { id } = await params;
  if (!getAutomation(id)) {
    return Response.json({ error: "Automatización no encontrada" }, { status: 404 });
  }

  let body: { userIds?: unknown };
  try {
    body = (await request.json()) ?? {};
  } catch {
    return Response.json({ error: "Solicitud inválida" }, { status: 400 });
  }

  if (!Array.isArray(body.userIds)) {
    return Response.json({ error: "userIds debe ser un arreglo" }, { status: 400 });
  }

  // Solo usuarios con rol operador son asignables
  const validIds = (body.userIds as unknown[])
    .filter((v): v is number => typeof v === "number")
    .filter((uid) => {
      const u = findUserById(uid);
      return u?.role === "operador";
    });

  setAssignments(id, validIds);
  return Response.json({ assignees: getAssignedUserIds(id) });
}
