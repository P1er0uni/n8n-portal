// POST /api/scheduler/tick — dispara un ciclo del planificador.
// Pensado para ser llamado por un cron externo (o node-cron en dev).

import { runSchedulerTick } from "@/lib/automation/scheduler";

export async function POST() {
  const executed = await runSchedulerTick();
  return Response.json({ executed });
}
