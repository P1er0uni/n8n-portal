// GET /api/users — lista del equipo. Solo coordinador (chequeo en servidor:
// la UI no es la única barrera). Nunca expone password_hash.

import { listUsers } from "@/lib/db";
import { can } from "@/lib/roles";
import { getCurrentUser } from "@/lib/session";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return Response.json({ error: "Sin sesión" }, { status: 401 });
  }
  if (!can(user.role, "view-team")) {
    return Response.json(
      { error: "No tienes permiso para ver el equipo" },
      { status: 403 },
    );
  }
  return Response.json({ users: listUsers() });
}
