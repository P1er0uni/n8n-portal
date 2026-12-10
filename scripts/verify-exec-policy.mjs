// Verificación end-to-end de la Política de ejecución (reintentos + timeout).
// Uso:  node scripts/verify-exec-policy.mjs
// Levanta `next start` en PORT (default 3901) con N8N_SIM_MS=1500, prueba la API
// y la BD, y restaura la config original al terminar.

import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import Database from "better-sqlite3";

const PORT = process.env.VERIFY_PORT || "3901";
const BASE = `http://localhost:${PORT}`;
const AUTO = "reporte-ventas";
const SIM_MS = 1500; // > timeoutSec(1s) → fuerza timeout en simulación

let server;
const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  → " + detail : ""}`);
}

async function waitForServer(timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE}/api/auth/me`);
      if (r.status === 401 || r.status === 200) return true;
    } catch {}
    await wait(400);
  }
  return false;
}

async function main() {
  console.log(`\n== Verificación Política de Ejecución ==\nPuerto ${PORT} · N8N_SIM_MS=${SIM_MS}\n`);

  server = spawn("npm", ["run", "start"], {
    env: { ...process.env, PORT, N8N_SIM_MS: String(SIM_MS) },
    shell: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", () => {});
  server.stderr.on("data", () => {});

  if (!(await waitForServer())) throw new Error("El servidor no arrancó a tiempo");
  await wait(500);

  // 1) Login como coordinador
  const login = await fetch(`${BASE}/api/auth/login-role`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "coordinador" }),
  });
  const cookie = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  check("Login coordinador", login.ok && cookie.length > 0, `HTTP ${login.status}`);

  const headers = { "Content-Type": "application/json", Cookie: cookie };

  // 2) Leer config original
  const cfgRes = await fetch(`${BASE}/api/automations/${AUTO}/config`, { headers });
  const cfg = await cfgRes.json();
  check("GET config", cfgRes.ok && !!cfg.config, `HTTP ${cfgRes.status}`);
  const originalPolicy = cfg.config?.executionPolicy ?? { maxRetries: 0, backoff: "none", retryDelaySec: 0 };
  console.log("   política original:", JSON.stringify(originalPolicy));

  // 3) Guardar política: 2 reintentos + timeout 1s
  const testPolicy = { maxRetries: 2, backoff: "none", retryDelaySec: 0, timeoutSec: 1 };
  const patch = await fetch(`${BASE}/api/automations/${AUTO}/config`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ executionPolicy: testPolicy }),
  });
  if (!patch.ok) console.log("   PATCH error:", await patch.text());
  check("PATCH política válida (2 reintentos, timeout 1s)", patch.ok, `HTTP ${patch.status}`);

  // 4) Validación: timeout inválido debe dar 400
  const bad = await fetch(`${BASE}/api/automations/${AUTO}/config`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ executionPolicy: { ...testPolicy, timeoutSec: 0 } }),
  });
  check("PATCH timeout inválido (0) → 400", bad.status === 400, `HTTP ${bad.status}`);

  // 5) Ejecutar con force (salta prerrequisitos de negocio) → debe agotar 3 intentos y dar timeout
  const run = await fetch(`${BASE}/api/automations/${AUTO}/run`, {
    method: "POST",
    headers,
    body: JSON.stringify({ force: true }),
  });
  const runData = await run.json();
  check("Ejecución → status 'timeout'", runData.status === "timeout", JSON.stringify(runData));
  check("Mensaje indica 3 intentos", String(runData.message || "").includes("3 intentos"), runData.message);

  // 6) Comprobar intentos persistidos en la BD
  const db = new Database("data/portal.db", { readonly: true });
  const attempts = db
    .prepare(
      `SELECT attempt_no, status FROM automation_run_attempts
       WHERE automation_id = ? AND trigger = 'manual'
       ORDER BY id DESC LIMIT 3`,
    )
    .all(AUTO);
  db.close();
  check(
    "BD: 3 intentos 'timeout' registrados",
    attempts.length === 3 && attempts.every((a) => a.status === "timeout"),
    JSON.stringify(attempts),
  );

  // 7) Restaurar política original
  const restore = await fetch(`${BASE}/api/automations/${AUTO}/config`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ executionPolicy: originalPolicy }),
  });
  check("Restaurar política original", restore.ok, `HTTP ${restore.status}`);

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n== Resultado: ${results.length - failed}/${results.length} OK ==\n`);
  return failed === 0;
}

main()
  .then((ok) => {
    if (server) server.kill();
    process.exit(ok ? 0 : 1);
  })
  .catch((e) => {
    console.error("\nERROR:", e.message);
    if (server) server.kill();
    process.exit(2);
  });
