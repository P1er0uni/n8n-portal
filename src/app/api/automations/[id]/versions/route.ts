// GET /api/automations/[id]/versions — historial de versiones (HU-J1).

import { findUserById, listAutomationVersions } from "@/lib/db";
import { getAutomation, visibleAutomationsForUser } from "@/lib/automation/registry";
import { getCurrentUser } from "@/lib/session";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sin sesión" }, { status: 401 });

  const { id } = await params;
  if (!getAutomation(id)) {
    return Response.json({ error: "Automatización no encontrada" }, { status: 404 });
  }
  if (!visibleAutomationsForUser(user).some((a) => a.id === id)) {
    return Response.json({ error: "No tienes acceso a esta automatización" }, { status: 403 });
  }

  const versions = listAutomationVersions(id).map((r) => ({
    id: r.id,
    author:
      r.author != null ? findUserById(r.author)?.name ?? `Usuario ${r.author}` : "Sistema",
    summary: r.summary ?? "",
    createdAt: r.created_at,
  }));

  return Response.json({ versions });
}
