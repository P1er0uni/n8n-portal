// GET /api/auth/me — usuario de la sesión actual o 401.

import { getCurrentUser } from "@/lib/session";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return Response.json({ error: "Sin sesión" }, { status: 401 });
  }
  return Response.json({ user });
}
