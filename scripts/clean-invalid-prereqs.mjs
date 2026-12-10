// Limpieza quirúrgica: elimina de cada override los prerrequisitos 'dependency'
// con automationId vacío (inválidos), conservando el resto de la config.
// Uso: node scripts/clean-invalid-prereqs.mjs
// (Hace backup del config_json afectado en consola antes de cambiarlo.)
import Database from "better-sqlite3";

const db = new Database("data/portal.db");
const rows = db.prepare("SELECT automation_id, config_json FROM automation_overrides").all();
const upd = db.prepare(
  "UPDATE automation_overrides SET config_json = ?, updated_at = datetime('now') WHERE automation_id = ?",
);

let changed = 0;
for (const r of rows) {
  let cfg;
  try {
    cfg = JSON.parse(r.config_json);
  } catch {
    continue;
  }
  if (!Array.isArray(cfg.prerequisites)) continue;
  const before = cfg.prerequisites;
  const cleaned = before.filter((p) => !(p && p.type === "dependency" && !p.automationId));
  if (cleaned.length !== before.length) {
    console.log(`- ${r.automation_id}`);
    console.log(`    antes:   ${JSON.stringify(before)}`);
    console.log(`    después: ${JSON.stringify(cleaned)}`);
    cfg.prerequisites = cleaned;
    upd.run(JSON.stringify(cfg), r.automation_id);
    changed++;
  }
}
db.close();
console.log(`\nOverrides corregidos: ${changed}`);
