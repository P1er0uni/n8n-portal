// GET /api/automations/today — "programadas para hoy" del usuario actual.
// Calcula, en el servidor, qué automatizaciones toca ejecutar hoy (recurrentes/
// intervalos) y agrega las manuales asignadas, con su estado del día.
// Solo se muestra en el dashboard del operador, pero el endpoint sirve a
// cualquier sesión (devuelve lo visible para ese usuario).
//
// La lógica vive en src/lib/automation/today.ts (compartida con team/today).

import { getCurrentUser } from "@/lib/session";
import { visibleAutomationsForUser } from "@/lib/automation/registry";
import { buildTodayItems } from "@/lib/automation/today";

const pad = (n: number) => String(n).padStart(2, "0");

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sin sesión" }, { status: 401 });

  const now = new Date();
  const { items, summary } = buildTodayItems(visibleAutomationsForUser(user), now);

  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return Response.json({ date, items, summary });
}

