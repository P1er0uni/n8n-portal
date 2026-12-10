// Diagnóstico de las automatizaciones "Topes Roaming":
// 1) Últimas ejecuciones registradas en data/portal.db (mensaje real del error).
// 2) Overrides guardados en el portal (pueden pisar el webhook del catálogo).
// 3) Prueba del webhook NUEVO (tope1-flujo) contra n8n.

import Database from "better-sqlite3";

const db = new Database("data/portal.db", { readonly: true });

console.log("── Últimas ejecuciones registradas (portal.db) ──");
const runs = db
  .prepare(
    `SELECT id, automation_id, status, message, skip_reason, started_at
     FROM automation_runs ORDER BY id DESC LIMIT 10`,
  )
  .all();
for (const r of runs) {
  console.log(
    `[${r.started_at}] ${r.automation_id} → ${r.status} :: ${r.message}` +
      (r.skip_reason ? ` (motivo: ${r.skip_reason})` : ""),
  );
}

console.log("\n── Overrides guardados en el portal ──");
const overrides = db
  .prepare(`SELECT automation_id, config_json FROM automation_overrides ORDER BY automation_id`)
  .all();
if (overrides.length === 0) {
  console.log("(ninguno)");
}
for (const o of overrides) {
  const cfg = JSON.parse(o.config_json);
  console.log(
    `${o.automation_id}: webhook=${cfg.n8n?.webhookUrl ?? "(sin cambio)"} enabled=${cfg.enabled ?? "(sin cambio)"}`,
  );
}

db.close();

console.log("\n── Prueba del webhook NUEVO (tope1-flujo) ──");
try {
  const res = await fetch("http://localhost:5678/webhook/tope1-flujo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source: "n8n-portal", params: {} }),
  });
  const text = await res.text().catch(() => "");
  console.log(`HTTP ${res.status} — ${text.slice(0, 300)}`);
} catch (e) {
  console.log(`No responde: ${e?.message ?? e}`);
}
