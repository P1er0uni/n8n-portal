// GET /api/automations — DTOs visibles para el usuario en sesión.
// Cliente nunca importa la clase; recibe AutomationView[] planos.

import { listViewsForUser } from "@/lib/automation/registry";
import { getCurrentUser } from "@/lib/session";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return Response.json({ error: "Sin sesión" }, { status: 401 });
  }
  return Response.json({ automations: listViewsForUser(user) });
}
