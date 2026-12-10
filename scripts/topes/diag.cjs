// Diagnóstico rápido (solo lectura): usuarios y asignaciones de "Topes Roaming".
// Uso:  node scripts/topes/diag.cjs
const Database = require("better-sqlite3");
const path = require("path");

const db = new Database(path.join(process.cwd(), "data", "portal.db"), {
  readonly: true,
});
const users = db.prepare("SELECT id, name, email, role FROM users ORDER BY id").all();
console.log("USERS:");
for (const u of users) console.log(`  #${u.id}  ${u.email}  (${u.name}, ${u.role})`);

const asg = db
  .prepare(
    "SELECT automation_id, user_id FROM automation_assignments WHERE automation_id LIKE 'tope%' ORDER BY automation_id",
  )
  .all();
console.log("\nASIGNACIONES TOPES:");
if (asg.length === 0) console.log("  (ninguna)");
for (const a of asg) console.log(`  ${a.automation_id} -> user_id ${a.user_id}`);
