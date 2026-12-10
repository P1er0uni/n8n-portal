// ARREGLO COMPLETO de los workflows de Topes Roaming en n8n:
// 1) Reescribe los 7 JSON del paquete para que apunten a las credenciales
//    REALES del servidor ("MySQL account" y "SMTP account", que viven en
//    la base de C:\n8n-data).
// 2) Los reimporta en la base CORRECTA (N8N_USER_FOLDER=C:\n8n-data).
// 3) Activa los 6 workflows con webhook (los 5 Tope + FASE3).
// 4) Prueba el webhook del Tope1 y reporta.
//
// Uso:  node scripts/fix-n8n-workflows.mjs

import { execSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const PAQUETE = "C:/Users/nunezpi/Downloads/paquete_front/workflows";
const SALIDA = "scripts/n8n-fixed";
const N8N_ENV = { ...process.env, N8N_USER_FOLDER: "C:\\n8n-data" };

// Credenciales reales del servidor (leídas de credentials_entity):
const CREDS = {
  mySql: { id: "EWweVi8iKY1ECXSb", name: "MySQL account" },
  smtp: { id: "4HbLIeTlElZ6BNyX", name: "SMTP account" },
};

const ARCHIVOS = [
  "FASE1_Tope1.json",
  "FASE1_Tope2.json",
  "FASE1_Tope3.json",
  "FASE1_Tope4.json",
  "FASE1_Tope5.json",
  "FASE3_ejecutar_aprobadas.json",
  "ERRORES_manejo.json",
];

// Los 6 que se activan (ERRORES no: se dispara solo ante fallos)
const ACTIVAR = [
  "F1Tope1Workflow0",
  "F1Tope2Workflow0",
  "F1Tope3Workflow0",
  "F1Tope4Workflow0",
  "F1Tope5Workflow0",
  "Fase3Ejecutar001",
];

function run(cmd) {
  try {
    execSync(cmd, { env: N8N_ENV, stdio: ["ignore", "pipe", "pipe"], timeout: 120_000 });
    return { ok: true };
  } catch (e) {
    return { ok: false, err: (e.stdout?.toString() || "") + (e.stderr?.toString() || "") };
  }
}

mkdirSync(SALIDA, { recursive: true });

console.log("== 1/4 Reescribiendo credenciales en los JSON ==");
for (const f of ARCHIVOS) {
  const wf = JSON.parse(readFileSync(join(PAQUETE, f), "utf8"));
  let cambios = 0;
  for (const node of wf.nodes ?? []) {
    if (!node.credentials) continue;
    for (const [tipo, ref] of Object.entries(node.credentials)) {
      const real = CREDS[tipo];
      if (real) {
        node.credentials[tipo] = { id: real.id, name: real.name };
        cambios++;
      }
    }
  }
  writeFileSync(join(SALIDA, f), JSON.stringify(wf, null, 2));
  console.log(`   ${f}: ${cambios} credenciales re-apuntadas`);
}

console.log("\n== 2/4 Importando en la base del servidor (C:\\n8n-data) ==");
for (const f of ARCHIVOS) {
  const r = run(`n8n.cmd import:workflow --input="${join(SALIDA, f)}"`);
  console.log(`   ${f}: ${r.ok ? "importado OK" : "FALLO → " + r.err.slice(0, 300)}`);
}

console.log("\n== 3/4 Activando los 6 workflows ==");
for (const id of ACTIVAR) {
  let r = run(`n8n.cmd publish:workflow --id=${id}`);
  if (!r.ok) r = run(`n8n.cmd update:workflow --id=${id} --active=true`);
  const activo = r.ok ? "activado" : "FALLO → " + r.err.slice(0, 300);
  console.log(`   ${id}: ${activo}`);
}

console.log("\n== 4/4 Probando el webhook del Tope1 ==");
try {
  const res = await fetch("http://localhost:5678/webhook/fase1-tope1", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source: "n8n-portal", test: true }),
  });
  const text = await res.text().catch(() => "");
  console.log(`   HTTP ${res.status} — cuerpo: ${text.slice(0, 300)}`);
  if (res.status === 404) {
    console.log("   404 = el servidor n8n aun no registro el webhook.");
    console.log("   REINICIA n8n (Ctrl+C en su terminal y 'n8n.cmd start' de nuevo) y vuelve a probar.");
  }
} catch (e) {
  console.log(`   No responde: ${e?.message ?? e}`);
}
