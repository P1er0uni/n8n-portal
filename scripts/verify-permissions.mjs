// Verificación de Permisos por automatización y rol (HU-I1) contra el dev server.
// Uso: node scripts/verify-permissions.mjs   (requiere `npm run dev` en :3000)
const BASE = process.env.BASE || "http://localhost:3000";
const AUTO = "reporte-inventario"; // asignada al operador 5, no al 3

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  → " + detail : ""}`);
}

async function login(role) {
  const r = await fetch(`${BASE}/api/auth/login-role`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role }),
  });
  const cookie = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  return { ok: r.ok, cookie, headers: { "Content-Type": "application/json", Cookie: cookie } };
}
async function putPerms(headers, matrix) {
  return fetch(`${BASE}/api/automations/${AUTO}/permissions`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ custom: true, matrix }),
  });
}
async function getConfig(headers) {
  return (await fetch(`${BASE}/api/automations/${AUTO}/config`, { headers })).json();
}
async function operatorSees(headers) {
  const r = await fetch(`${BASE}/api/automations`, { headers });
  const d = await r.json();
  const list = d.automations ?? d;
  return Array.isArray(list) && list.some((a) => a.id === AUTO);
}

async function main() {
  console.log(`\n== Verificación Permisos por rol ==\nBASE=${BASE} · automation=${AUTO}\n`);

  const coord = await login("coordinador");
  check("Login coordinador", coord.ok, "");
  const cfg0 = await getConfig(coord.headers);
  check(
    "Por defecto: sin matriz custom y coordinador puede editar",
    cfg0.permissions?.custom === false && cfg0.canEdit === true,
    JSON.stringify({ custom: cfg0.permissions?.custom, canEdit: cfg0.canEdit }),
  );

  const grantOperador = {
    analista: { view: true, run: true, edit: false },
    operador: { view: true, run: true, edit: false },
  };
  const put1 = await putPerms(coord.headers, grantOperador);
  check("PUT permisos custom (operador ve/ejecuta)", put1.ok, `HTTP ${put1.status}`);

  const cfg1 = await getConfig(coord.headers);
  check(
    "GET refleja custom + operador.view=true",
    cfg1.permissions?.custom === true && cfg1.permissions?.matrix?.operador?.view === true,
    JSON.stringify(cfg1.permissions?.matrix?.operador),
  );

  const op = await login("operador");
  check("Login operador", op.ok, "");
  check(
    "Operador VE la automatización no asignada (override)",
    await operatorSees(op.headers),
    "",
  );

  const denyOperador = {
    analista: { view: true, run: true, edit: false },
    operador: { view: false, run: false, edit: false },
  };
  const put2 = await putPerms(coord.headers, denyOperador);
  check("PUT permisos: operador sin acceso", put2.ok, `HTTP ${put2.status}`);
  check("Operador YA NO la ve", !(await operatorSees(op.headers)), "");

  const runRes = await fetch(`${BASE}/api/automations/${AUTO}/run`, {
    method: "POST",
    headers: op.headers,
    body: JSON.stringify({ force: true }),
  });
  check("Operador NO puede ejecutar (403)", runRes.status === 403, `HTTP ${runRes.status}`);

  const clear = await fetch(`${BASE}/api/automations/${AUTO}/permissions`, {
    method: "PUT",
    headers: coord.headers,
    body: JSON.stringify({ custom: false }),
  });
  check("PUT custom=false (restaurar defaults)", clear.ok, `HTTP ${clear.status}`);
  const cfgF = await getConfig(coord.headers);
  check("Permisos finales = por defecto", cfgF.permissions?.custom === false, JSON.stringify(cfgF.permissions));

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
