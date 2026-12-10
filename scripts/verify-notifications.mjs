// Verificación del bloque de Notificaciones (HU-G1) contra el dev server.
// Uso: node scripts/verify-notifications.mjs   (requiere `npm run dev` en :3000)
// o BASE=http://localhost:3000 node scripts/verify-notifications.mjs
import Database from "better-sqlite3";

const BASE = process.env.BASE || "http://localhost:3000";
const AUTO = "reporte-inventario"; // sin prerrequisitos ni override previo

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  → " + detail : ""}`);
}

async function main() {
  console.log(`\n== Verificación Notificaciones ==\nBASE=${BASE} · automation=${AUTO}\n`);

  const login = await fetch(`${BASE}/api/auth/login-role`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "coordinador" }),
  });
  const cookie = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  check("Login coordinador", login.ok && cookie.length > 0, `HTTP ${login.status}`);
  const headers = { "Content-Type": "application/json", Cookie: cookie };

  const cfg = await (await fetch(`${BASE}/api/automations/${AUTO}/config`, { headers })).json();
  const original = cfg.config?.notifications;
  check("GET config", !!cfg.config, `original=${JSON.stringify(original)}`);

  const validRules = [
    { event: "success", channel: "email", target: "equipo@empresa.com" },
    { event: "success", channel: "webhook", target: "https://hooks.example.com/placeholder" },
  ];
  const patch = await fetch(`${BASE}/api/automations/${AUTO}/config`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ notifications: validRules }),
  });
  if (!patch.ok) console.log("   PATCH error:", await patch.text());
  check("PATCH notificaciones válidas", patch.ok, `HTTP ${patch.status}`);

  const bad = await fetch(`${BASE}/api/automations/${AUTO}/config`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({
      notifications: [{ event: "success", channel: "email", target: "" }],
    }),
  });
  check("PATCH destinatario vacío → 400", bad.status === 400, `HTTP ${bad.status}`);

  // Ejecutar (force) → debe disparar 2 notificaciones simuladas para 'success'
  const run = await fetch(`${BASE}/api/automations/${AUTO}/run`, {
    method: "POST",
    headers,
    body: JSON.stringify({ force: true }),
  });
  const runData = await run.json();
  check("Ejecución manual (force) exitosa", runData.status === "success", JSON.stringify(runData));

  // Endpoint de prueba (email sin gateway → simulado)
  const testRes = await fetch(`${BASE}/api/automations/${AUTO}/notifications/test`, {
    method: "POST",
    headers,
    body: JSON.stringify({ rule: { event: "error", channel: "email", target: "x@y.com" } }),
  });
  const testData = await testRes.json();
  check(
    "Endpoint /notifications/test responde",
    testRes.ok && !!testData.delivery,
    JSON.stringify(testData.delivery),
  );
  check(
    "Envío de email sin gateway → simulado",
    testData.delivery?.status === "simulated",
    testData.delivery?.status,
  );

  // BD: deben existir eventos registrados para la automatización
  const db = new Database("data/portal.db", { readonly: true });
  const rows = db
    .prepare(
      `SELECT channel, status FROM notification_events
       WHERE automation_id = ? ORDER BY id DESC LIMIT 10`,
    )
    .all(AUTO);
  db.close();
  const successSim = rows.filter((r) => r.status === "simulated").length;
  check("BD: ≥2 notificaciones 'simulated' registradas", successSim >= 2, JSON.stringify(rows));

  // Restaurar
  const restore = await fetch(`${BASE}/api/automations/${AUTO}/config`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ notifications: original ?? [] }),
  });
  check("Restaurar notificaciones originales", restore.ok, `HTTP ${restore.status}`);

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
