// Inspecciona las DOS bases de n8n de la máquina (solo lectura),
// descubriendo las columnas dinámicamente (el esquema cambia entre versiones).

import Database from "better-sqlite3";

const dbs = [
  { label: "SERVIDOR (C:\\n8n-data)", path: "C:/n8n-data/.n8n/database.sqlite" },
  { label: "POR DEFECTO (~/.n8n)", path: "C:/Users/nunezpi/.n8n/database.sqlite" },
];

function colsOf(db, table) {
  return db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => c.name);
}

for (const { label, path } of dbs) {
  console.log(`\n================ DB ${label} ================`);
  let db;
  try {
    db = new Database(path, { readonly: true });
  } catch (e) {
    console.log(`No se pudo abrir: ${e.message}`);
    continue;
  }

  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
    .all()
    .map((t) => t.name);

  // Credenciales
  for (const t of tables.filter((t) => t.includes("credential") && !t.includes("dependency") && !t.includes("shared") && !t.includes("assignment"))) {
    const cols = colsOf(db, t);
    console.log(`\n-- Credenciales (${t}) columnas: ${cols.join(", ")}`);
    const rows = db.prepare(`SELECT * FROM "${t}"`).all();
    for (const r of rows) {
      // imprime todo menos datos sensibles (no hay datos en claro, van cifrados)
      const safe = {};
      for (const [k, v] of Object.entries(r)) {
        if (/data|password|secret/i.test(k)) safe[k] = "<omitido>";
        else safe[k] = v;
      }
      console.log(`  ${JSON.stringify(safe)}`);
    }
  }

  // Workflows
  const wt = tables.find((t) => t === "workflow_entity");
  if (wt) {
    const cols = colsOf(db, wt);
    console.log(`\n-- Workflows (${wt}) columnas: ${cols.join(", ")}`);
    const rows = db.prepare(`SELECT * FROM "${wt}"`).all();
    for (const w of rows) {
      console.log(`  ${JSON.stringify({ id: w.id, name: w.name, active: w.active })}`);
    }
  }

  // Webhooks registrados
  const hk = tables.find((t) => t === "webhook_entity");
  if (hk) {
    const rows = db.prepare(`SELECT * FROM "${hk}"`).all();
    if (rows.length > 0) {
      console.log(`\n-- Webhooks registrados (${rows.length}) --`);
      for (const r of rows) {
        console.log(`  ${JSON.stringify({ webhookId: r.webhookId, method: r.httpMethod, path: r.webhookPath, workflowId: r.workflowId })}`);
      }
    }
  }

  db.close();
}
