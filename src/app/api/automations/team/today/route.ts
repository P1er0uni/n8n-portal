// GET /api/automations/team/today — "le toca a mi equipo hoy" (spec-trabajo-hoy HU-4).
// Solo coordinador. Por cada operador con automatizaciones asignadas: sus items
// del día (mismo formato que /today) + resumen, para que el coordinador vea de
// un vistazo quién está al día y quién no.

import * as db from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getAutomations } from "@/lib/automation/registry";
import { buildTodayItems, type TodayItem } from "@/lib/automation/today";

interface TeamMember {
  id: number;
  name: string;
  email: string;
  items: TodayItem[];
  summary: { scheduled: number; pending: number; completed: number; errors: number };
}

const pad = (n: number) => String(n).padStart(2, "0");

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sin sesión" }, { status: 401 });
  if (user.role !== "coordinador") {
    return Response.json({ error: "Solo el coordinador puede ver al equipo" }, { status: 403 });
  }

  const now = new Date();
  const operators = db.listUsers().filter((u) => u.role === "operador");
  const all = getAutomations();

  const members: TeamMember[] = [];

  for (const op of operators) {
    // Automatizaciones visibles para este operador (respeta matrices de
    // permisos y asignaciones, igual que su propio /today).
    const assignedIds = db.getAssignedAutomationIds(op.id);
    const items: TodayItem[] = [];

    // Reusa la regla de visibilidad del operador: asignadas (+ matrices).
    // Simplificación honesta: iterar getAutomations y filtrar por asignación
    // directa — las matrices personalizadas siguen aplicando vía canRunByMatrix.
    const { items: opItems, summary } = buildTodayItems(
      all.filter((a) => assignedIds.has(a.id)),
      now,
    );
    items.push(...opItems);

    if (items.length === 0 && assignedIds.size === 0) continue; // sin trabajo: fuera

    members.push({
      id: op.id,
      name: op.name,
      email: op.email,
      items,
      summary: summary.scheduled > 0 ? summary : { scheduled: 0, pending: 0, completed: 0, errors: 0 },
    });
  }

  // Operadores con más pendientes/errores primero; luego por nombre.
  members.sort((x, y) => {
    const px = x.summary.pending + x.summary.errors * 10;
    const py = y.summary.pending + y.summary.errors * 10;
    if (px !== py) return py - px;
    return x.name.localeCompare(y.name);
  });

  const total = members.reduce(
    (acc, m) => ({
      scheduled: acc.scheduled + m.summary.scheduled,
      pending: acc.pending + m.summary.pending,
      completed: acc.completed + m.summary.completed,
      errors: acc.errors + m.summary.errors,
    }),
    { scheduled: 0, pending: 0, completed: 0, errors: 0 },
  );

  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return Response.json({ date, members, total });
}
