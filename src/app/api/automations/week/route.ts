// GET /api/automations/week — "mi semana" del usuario actual (spec-trabajo-hoy HU-2).
// 7 días empezando por hoy. Cada día trae sus automatizaciones recurrentes con
// sus horas; los intervalos y las manuales van en un bloque "cuando quieras"
// porque no tienen día/hora fija. El día de hoy incluye el estado real
// (completada/pendiente/error) con la misma regla que /today (una corrida
// exitosa desde la hora del slot cuenta como cumplida).

import { getCurrentUser } from "@/lib/session";
import { visibleAutomationsForUser } from "@/lib/automation/registry";
import { buildTodayItems, sortTodayItems, type TodayItem } from "@/lib/automation/today";
import { dayOccurrences, scheduleLabel } from "@/lib/automation/schedule";
import type { Automation } from "@/lib/automation/Automation";

interface WeekItem {
  id: string;
  name: string;
  category: string;
  icon: string;
  scheduleLabel: string;
  times: string[]; // HH:MM ordenados
  status?: TodayItem["status"]; // solo hoy
}

interface WeekDay {
  date: string; // YYYY-MM-DD
  weekday: string; // "jueves"
  dayLabel: string; // "10 dic"
  isToday: boolean;
  items: WeekItem[];
}

interface WheneverItem {
  id: string;
  name: string;
  category: string;
  icon: string;
  scheduleLabel: string;
  status?: TodayItem["status"];
}

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function itemBase(a: Automation): Pick<WeekItem, "id" | "name" | "category" | "icon" | "scheduleLabel"> {
  return {
    id: a.id,
    name: a.name,
    category: a.category,
    icon: a.icon,
    scheduleLabel: scheduleLabel(a.schedule),
  };
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sin sesión" }, { status: 401 });

  const now = new Date();
  const automations = visibleAutomationsForUser(user).filter((a) => a.enabled);

  // Estado de hoy (reusa la lógica de /today para no divergir).
  const { items: todayItems } = buildTodayItems(automations, now);
  const statusById = new Map(todayItems.map((i) => [i.id, i.status] as const));

  const days: WeekDay[] = [];
  const whenever: WheneverItem[] = [];

  for (let i = 0; i < 7; i++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const isToday = i === 0;
    const items: WeekItem[] = [];

    for (const a of automations) {
      const s = a.schedule;
      if (s.type === "manual" || s.type === "interval") continue; // van a "cuando quieras"

      const occ = dayOccurrences(s, day);
      if (occ.length === 0) continue;

      const times = occ.map((o) => `${pad(o.at.getHours())}:${pad(o.at.getMinutes())}`);
      items.push({
        ...itemBase(a),
        times,
        ...(isToday ? { status: statusById.get(a.id) ?? "pending" } : {}),
      });
    }

    items.sort((x, y) => (x.times[0] ?? "99:99").localeCompare(y.times[0] ?? "99:99"));

    days.push({
      date: ymd(day),
      weekday: day.toLocaleDateString("es", { weekday: "long" }),
      dayLabel: day.toLocaleDateString("es", { day: "numeric", month: "short" }),
      isToday,
      items,
    });
  }

  // Manuales e intervalos: sin día fijo → "cuando quieras".
  for (const a of automations) {
    const s = a.schedule;
    if (s.type !== "manual" && s.type !== "interval") continue;
    const status = statusById.get(a.id);
    whenever.push({
      ...itemBase(a),
      ...(status ? { status } : {}),
    });
  }

  // Días vacíos al final de la lista: se muestran igual ("nada programado"),
  // pero "cuando quieras" hereda el orden de hoy.
  const { summary } = buildTodayItems(automations, now);

  return Response.json({
    date: ymd(now),
    days,
    whenever,
    summary,
  });
}
