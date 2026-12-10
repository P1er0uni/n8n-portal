// Diagnóstico de solo lectura: lista los overrides guardados en la BD y marca
// los prerrequisitos inválidos (p. ej. dependencia con automationId vacío).
// Uso: node scripts/diagnose-overrides.mjs
import Database from "better-sqlite3";

const db = new Database("data/portal.db", { readonly: true });
const rows = db.prepare("SELECT automation_id, config_json, updated_at FROM automation_overrides ORDER BY updated_at DESC").all();
db.close();

console.log(`\nOverrides guardados: ${rows.length}\n`);
for (const r of rows) {
  let cfg;
  try {
    cfg = JSON.parse(r.config_json);
  } catch {
    console.log(`- ${r.automation_id} (${r.updated_at})  ⚠ JSON inválido`);
    continue;
  }
  const prereqs = cfg.prerequisites;
  const bad = [];
  if (Array.isArray(prereqs)) {
    prereqs.forEach((p, i) => {
      if (p.type === "dependency" && !p.automationId)
        bad.push(`prereq#${i + 1} dependency con automationId vacío`);
    });
  }
  const keys = Object.keys(cfg).join(", ");
  console.log(`- ${r.automation_id}  (${r.updated_at})`);
  console.log(`    campos: ${keys}`);
  if (Array.isArray(prereqs)) console.log(`    prerequisites: ${JSON.stringify(prereqs)}`);
  if (bad.length) console.log(`    ⚠ INVÁLIDO: ${bad.join(" | ")}`);
}
console.log("");
