// Verificación de Horarios: varias horas + catch-up (HU-C3 / HU-C6).
// Uso: node scripts/verify-schedules.mjs   (requiere `npm run dev` en :3000)
const BASE = process.env.BASE || "http://localhost:3000";
const AUTO = "reporte-inventario";

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  → " + detail : ""}`);
}
async function getConfig(headers) {
  return (await fetch(`${BASE}/api/automations/${AUTO}/config`, { headers })).json();
}
async function patchSchedule(headers, schedule) {
  return fetch(`${BASE}/api/automations/${AUTO}/config`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ schedule }),
  });
}

async function main() {
  console.log(`\n== Verificación Horarios (varias horas + catch-up) ==\nBASE=${BASE} · automation=${AUTO}\n`);

  const login = await fetch(`${BASE}/api/auth/login-role`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "coordinador" }),
  });
  const cookie = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  check("Login coordinador", login.ok && cookie.length > 0, `HTTP ${login.status}`);
  const headers = { "Content-Type": "application/json", Cookie: cookie };

  const cfg0 = await getConfig(headers);
  const original = cfg0.config?.schedule;
  check("GET config / schedule", !!original, JSON.stringify(original));

  const newSchedule = {
    type: "recurring",
    frequency: "daily",
    atTime: "06:00",
    times: ["06:00", "07:00", "23:59"],
    catchUp: { policy: "run-once", graceMinutes: 120 },
  };
  const p1 = await patchSchedule(headers, newSchedule);
  if (!p1.ok) console.log("   PATCH error:", await p1.text());
  check("PATCH varias horas + catch-up", p1.ok, `HTTP ${p1.status}`);

  const cfg1 = await getConfig(headers);
  check(
    "Persistió times (3) + catchUp run-once/120",
    Array.isArray(cfg1.config?.schedule?.times) &&
      cfg1.config.schedule.times.length === 3 &&
      cfg1.config.schedule.catchUp?.policy === "run-once" &&
      cfg1.config.schedule.catchUp?.graceMinutes === 120,
    JSON.stringify(cfg1.config?.schedule),
  );

  const listRes = await fetch(`${BASE}/api/automations`, { headers });
  const listData = await listRes.json();
  const list = listData.automations ?? listData;
  const view = Array.isArray(list) ? list.find((a) => a.id === AUTO) : null;
  check(
    "Catálogo: scheduleLabel con las horas",
    !!view && /06:00/.test(view.scheduleLabel) && /23:59/.test(view.scheduleLabel),
    view?.scheduleLabel,
  );
  check("Catálogo: nextRunAt calculado", !!view?.nextRunAt, view?.nextRunAt);

  const badTime = await patchSchedule(headers, {
    type: "recurring",
    frequency: "daily",
    atTime: "06:00",
    times: ["25:99"],
  });
  check("PATCH hora inválida → 400", badTime.status === 400, `HTTP ${badTime.status}`);

  const badPolicy = await patchSchedule(headers, {
    type: "recurring",
    frequency: "daily",
    atTime: "06:00",
    times: ["06:00"],
    catchUp: { policy: "bogus" },
  });
  check("PATCH catch-up inválido → 400", badPolicy.status === 400, `HTTP ${badPolicy.status}`);

  const restore = await patchSchedule(headers, original);
  check("Restaurar horario original", restore.ok, `HTTP ${restore.status}`);
  const cfgF = await getConfig(headers);
  check(
    "Horario final = original",
    JSON.stringify(cfgF.config?.schedule) === JSON.stringify(original),
    JSON.stringify(cfgF.config?.schedule),
  );

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n== Resultado: ${results.length - failed}/${results.length} OK ==\n`);
  return failed === 0;
}

main()
  .then((ok) => process.exit(ok ? 0 : 1))
  .catch((e) => {
    console.error("\nERROR:", e.message);
    process.exit(2);
  });
