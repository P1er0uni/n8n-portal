// Verificación del Historial de versiones (HU-J1) contra el dev server.
// Uso: node scripts/verify-versions.mjs   (requiere `npm run dev` en :3000)
const BASE = process.env.BASE || "http://localhost:3000";
const AUTO = "reporte-inventario";

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  → " + detail : ""}`);
}

async function getVersions(headers) {
  const r = await fetch(`${BASE}/api/automations/${AUTO}/versions`, { headers });
  const d = await r.json();
  return { ok: r.ok, versions: d.versions ?? [] };
}
async function getConfig(headers) {
  const r = await fetch(`${BASE}/api/automations/${AUTO}/config`, { headers });
  return r.json();
}

async function main() {
  console.log(`\n== Verificación Historial de Versiones ==\nBASE=${BASE} · automation=${AUTO}\n`);

  const login = await fetch(`${BASE}/api/auth/login-role`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "coordinador" }),
  });
  const cookie = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  check("Login coordinador", login.ok && cookie.length > 0, `HTTP ${login.status}`);
  const headers = { "Content-Type": "application/json", Cookie: cookie };

  const cfg0 = await getConfig(headers);
  const originalDesc = cfg0.config?.description ?? "";
  const before = await getVersions(headers);
  check("GET versiones", before.ok, `antes=${before.versions.length}`);

  const patchA = await fetch(`${BASE}/api/automations/${AUTO}/config`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ description: "Descripción de prueba A" }),
  });
  check("PATCH cambio A", patchA.ok, `HTTP ${patchA.status}`);

  const afterA = await getVersions(headers);
  check(
    "Se creó 1 versión (cambio A)",
    afterA.versions.length === before.versions.length + 1,
    `ahora=${afterA.versions.length}`,
  );
  check(
    "Resumen incluye 'description'",
    /description/.test(afterA.versions[0]?.summary ?? ""),
    afterA.versions[0]?.summary,
  );
  const vA = afterA.versions[0]?.id;

  const patchB = await fetch(`${BASE}/api/automations/${AUTO}/config`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ description: "Descripción de prueba B" }),
  });
  check("PATCH cambio B", patchB.ok, `HTTP ${patchB.status}`);
  const afterB = await getVersions(headers);
  check(
    "Se creó otra versión (cambio B)",
    afterB.versions.length === afterA.versions.length + 1,
    `ahora=${afterB.versions.length}`,
  );

  const restore = await fetch(`${BASE}/api/automations/${AUTO}/versions/${vA}/restore`, {
    method: "POST",
    headers,
  });
  if (!restore.ok) console.log("   restore error:", await restore.text());
  check("Restaurar versión A", restore.ok, `HTTP ${restore.status}`);

  const cfgR = await getConfig(headers);
  check(
    "Config quedó con la descripción de A",
    cfgR.config?.description === "Descripción de prueba A",
    cfgR.config?.description,
  );

  const patchOrig = await fetch(`${BASE}/api/automations/${AUTO}/config`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ description: originalDesc }),
  });
  check("Restaurar descripción original", patchOrig.ok, `HTTP ${patchOrig.status}`);
  const cfgF = await getConfig(headers);
  check("Descripción final = original", cfgF.config?.description === originalDesc, cfgF.config?.description);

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
