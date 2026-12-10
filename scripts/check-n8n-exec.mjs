// Diagnóstico: extrae el error real y el nodo que falló de la última
// ejecución con error de n8n (recorre toda la estructura del registro).

import Database from "better-sqlite3";

const db = new Database("C:/n8n-data/.n8n/database.sqlite", { readonly: true });

const lastError = db
  .prepare("SELECT id, workflowId, startedAt, status FROM execution_entity ORDER BY id DESC LIMIT 1")
  .get();

if (!lastError) {
  console.log("No hay ejecuciones.");
  db.close();
  process.exit(0);
}

console.log(`Ejecución #${lastError.id} (workflow ${lastError.workflowId}, ${lastError.startedAt}) estado=${lastError.status}`);

const row = db.prepare("SELECT data FROM execution_data WHERE executionId = ?").get(lastError.id);
if (!row) {
  console.log("Sin dato de ejecución guardado.");
  db.close();
  process.exit(0);
}

const parsed = JSON.parse(row.data);

// n8n serializa con "flatted": los valores tipo "21" son REFERENCIAS a
// posiciones del array raíz. Este helper resuelve esas referencias.
function resolve(idx) {
  const v = parsed[Number(idx)];
  return v && typeof v === "object" ? v : v;
}

// Busca objetos con pila de error y resuelve sus campos reales.
const found = [];
function walk(node, path) {
  if (!node || typeof node !== "object" || found.length >= 3) return;
  if (Array.isArray(node)) {
    node.forEach((c, i) => walk(c, `${path}[${i}]`));
    return;
  }
  if (typeof node.stack === "string" && typeof node.message === "string") {
    found.push({ path, node });
  }
  for (const [k, v] of Object.entries(node)) {
    if (v && typeof v === "object") walk(v, `${path}.${k}`);
  }
}
walk(parsed, "$");

// Último nodo ejecutado (n8n lo guarda como lastNodeExecuted):
function findLastNode(node) {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const c of node) {
      const r = findLastNode(c);
      if (r) return r;
    }
    return null;
  }
  if (typeof node.lastNodeExecuted === "string") return node.lastNodeExecuted;
  for (const v of Object.values(node)) {
    const r = findLastNode(v);
    if (r) return r;
  }
  return null;
}
const lastNodeRaw = findLastNode(parsed);
const lastNode =
  lastNodeRaw && /^\d+$/.test(lastNodeRaw) && typeof parsed[Number(lastNodeRaw)] === "string"
    ? parsed[Number(lastNodeRaw)]
    : lastNodeRaw;
console.log(`Último nodo ejecutado: ${lastNode ?? "(no registrado)"}`);

// ¿Devuelve el nodo INSERT el insertId? Busca "insertId" en el registro.
const idx = row.data.indexOf("insertId");
if (idx >= 0) {
  console.log("\n── Fragmento con insertId en la ejecución ──");
  console.log(row.data.slice(Math.max(0, idx - 200), idx + 200));
} else {
  console.log("\nNo aparece 'insertId' en el registro de la ejecución.");
}

for (const f of found) {
  const o = f.node;
  const msg = resolve(o.message);
  const stk = typeof o.stack === "string" ? resolve(o.stack) : null;
  const nodeRef = o.node ? resolve(o.node) : null;
  console.log(`\n· Ruta: ${f.path}`);
  console.log(`  Mensaje: ${typeof msg === "string" ? msg.slice(0, 600) : JSON.stringify(msg)?.slice(0, 600)}`);
  if (nodeRef && typeof nodeRef === "object") {
    console.log(`  Nodo: ${JSON.stringify({ name: nodeRef.name, type: nodeRef.type }).slice(0, 300)}`);
  }
  if (stk && typeof stk === "string") {
    console.log(`  Pila (primeras lineas): ${stk.split("\n").slice(0, 6).join(" | ").slice(0, 500)}`);
  }
}

db.close();

// Además: última propuesta en MariaDB (para ver si el INSERT llegó bien).
import { execSync } from "node:child_process";
try {
  const mysql = "C:/Users/nunezpi/mariadb-portable/mariadb-13.1.2-winx64/bin/mysql.exe";
  console.log("\n── Última propuesta en topes_roaming ──");
  console.log(execSync(`"${mysql}" -u root topes_roaming -e "SELECT id, run_id, control, cantidad, estado_sistema, accion FROM propuestas ORDER BY id DESC LIMIT 3;"`, { encoding: "utf8" }));
} catch {
  // sin MariaDB no pasa nada
}
process.exit(0);
