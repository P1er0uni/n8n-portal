// Instrumentación del servidor. Si PORTAL_SCHEDULER="on", arranca el reloj
// en proceso (dev / next start). En despliegues serverless, usa el cron
// externo contra POST /api/scheduler/tick. Por defecto está APAGADO.

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.PORTAL_SCHEDULER !== "on") return;

  const { runSchedulerTick } = await import("./lib/automation/scheduler");
  const intervalMs = Number(process.env.PORTAL_SCHEDULER_INTERVAL_MS ?? 60_000);
  setInterval(() => {
    runSchedulerTick().catch(() => {
      // noop: no romper el proceso por un fallo de una corrida
    });
  }, intervalMs);
}
