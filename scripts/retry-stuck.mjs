// Recupera propuestas APROBADAS que quedaron a medias (p. ej. por un fallo
// del workflow a mitad de ejecución): reejecuta la parte 2 de cada una vía
// webhook (fase=ejecutar + propuesta_id) y reporta el resultado.

import { execSync } from "node:child_process";

const MYSQL = "C:/Users/nunezpi/mariadb-portable/mariadb-13.1.2-winx64/bin/mysql.exe";
const N8N = "http://localhost:5678/webhook";

const CONTROL_PATH = {
  Tope1: "tope1-flujo",
  Tope2: "tope2-flujo",
  Tope3: "tope3-flujo",
  Tope4: "tope4-flujo",
  Tope5: "tope5-flujo",
};

// Aprobadas sin ejecutar (quedaron a medias):
const out = execSync(
  `"${MYSQL}" -u root topes_roaming -N -e "SELECT id, control FROM propuestas WHERE accion='APROBADO' ORDER BY id;"`,
  { encoding: "utf8" },
);
const rows = out
  .trim()
  .split("\n")
  .filter(Boolean)
  .map((line) => {
    const [id, control] = line.trim().split(/\t/);
    return { id: Number(id), control };
  });

if (rows.length === 0) {
  console.log("No hay propuestas APROBADAS atascadas. Nada que recuperar.");
  process.exit(0);
}

for (const { id, control } of rows) {
  const path = CONTROL_PATH[control];
  if (!path) {
    console.log(`#${id} (${control}): control desconocido, se omite`);
    continue;
  }
  try {
    const res = await fetch(`${N8N}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "n8n-portal",
        params: { fase: "ejecutar", propuesta_id: id },
      }),
    });
    const text = await res.text().catch(() => "");
    console.log(`#${id} (${control}): HTTP ${res.status} — ${text.slice(0, 200)}`);
  } catch (e) {
    console.log(`#${id} (${control}): no responde — ${e?.message ?? e}`);
  }
}
