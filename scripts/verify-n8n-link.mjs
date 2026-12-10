// Verificación del bloque Vínculo n8n (HU-H1) contra el dev server.
// Uso: node scripts/verify-n8n-link.mjs   (requiere `npm run dev` en :3000)
// o BASE=http://localhost:3000 node scripts/verify-n8n-link.mjs
const BASE = process.env.BASE || "http://localhost:3000";
const AUTO = "reporte-inventario";

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  → " + detail : ""}`);
}

async function main() {
  console.log(`\n== Verificación Vínculo n8n ==\nBASE=${BASE} · automation=${AUTO}\n`);

  const login = await fetch(`${BASE}/api/auth/login-role`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "coordinador" }),
  });
  const cookie = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  check("Login coordinador", login.ok && cookie.length > 0, `HTTP ${login.status}`);
  const headers = { "Content-Type": "application/json", Cookie: cookie };

  const cfg0 = await (await fetch(`${BASE}/api/automations/${AUTO}/config`, { headers })).json();
  const original = cfg0.n8n;
  check("GET config / n8n", !!original, JSON.stringify(original));

  const newLink = { workflowId: "wf-test-123", webhookUrl: "https://tu-dominio.dev/webhook/abc" };
  const patch = await fetch(`${BASE}/api/automations/${AUTO}/config`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ n8n: newLink }),
  });
  if (!patch.ok) console.log("   PATCH error:", await patch.text());
  check("PATCH vínculo n8n", patch.ok, `HTTP ${patch.status}`);

  const cfg1 = await (await fetch(`${BASE}/api/automations/${AUTO}/config`, { headers })).json();
  check(
    "Persistió workflowId + webhookUrl",
    cfg1.n8n?.workflowId === "wf-test-123" && /tu-dominio\.dev/.test(cfg1.n8n?.webhookUrl ?? ""),
    JSON.stringify(cfg1.n8n),
  );

  const testRes = await fetch(`${BASE}/api/automations/${AUTO}/n8n/test`, {
    method: "POST",
    headers,
    body: JSON.stringify({}),
  });
  const testData = await testRes.json();
  check(
    "Probar conexión (placeholder → simulado)",
    testRes.ok && testData.mode === "simulated",
    JSON.stringify(testData),
  );

  const bad = await fetch(`${BASE}/api/automations/${AUTO}/config`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ n8n: { webhookUrl: "no-es-una-url" } }),
  });
  check("PATCH webhook inválido → 400", bad.status === 400, `HTTP ${bad.status}`);

  const restore = await fetch(`${BASE}/api/automations/${AUTO}/config`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ n8n: original }),
  });
  check("Restaurar vínculo original", restore.ok, `HTTP ${restore.status}`);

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
