// Seed de automatizaciones como datos de config. El registry las convierte en
// instancias de la clase `Automation`. Datos puros (sin Node), importables por
// el cliente si hace falta (p. ej. pasos para logs).
//
// Limpieza (2026-12-10): se quitaron las 50 automatizaciones demo de relleno
// (webhooks placeholder). Solo quedan las 5 de Topes Roaming, que apuntan a
// los webhooks REALES del n8n local (:5678). El catálogo completo de prueba
// está respaldado en scripts/backup-seed/seed-completo-50-backup.ts.

import type { AutomationConfig, Schedule } from "./types";

// ---- Helpers de horario ----
const manual = (): Schedule => ({ type: "manual" });

// ---- Topes Roaming (paquete paquete_front) — webhooks reales de n8n en :5678 ----
// La asignación al operador se hace en el registry, resolviéndolo por correo
// (operador4@portal.dev); no se usa un id numérico aquí para evitar errores.
const topeWebhook = (path: string) => ({
  webhookUrl: `http://localhost:5678/webhook/${path}`,
});

const TOPE_STEPS = [
  "Consultar líneas afectadas",
  "Evaluar tope del control",
  "Registrar propuesta",
  "Aprobar y ejecutar (correo, Remedy, Front)",
];

// ───────────────────── Topes Roaming (paquete paquete_front) ─────────────────────
// 5 automatizaciones COMBINADAS: análisis del control + ejecución de lo
// aprobado (correo, Remedy y Front simulados en BD). Si el control sale
// ALERTADO, la propuesta queda PENDIENTE y el operador la aprueba desde el
// bloque de resultado asignando un técnico de soporte ("Asignar a"), que
// recibe el correo con copia a la lista de distribución. Workflows reales
// del n8n local (:5678), "TopeN Flujo Completo" generados por
// scripts/gen-flujo-workflows.mjs.
const tope = (n: number, codigo: string, webhook: string): AutomationConfig => ({
  id: `tope-${n}`,
  name: `Tope ${n} — análisis y ejecución (${codigo})`,
  description: `Analiza el control ${codigo} y, si detecta alerta, propone enviar el correo de alerta asignando un técnico de soporte que lo recibe (con copia a la lista) y crea el ticket Remedy y el registro Front.`,
  category: "Topes Roaming",
  icon: "shield",
  n8n: topeWebhook(webhook),
  schedule: manual(),
  assignees: [],
  params: [],
  steps: TOPE_STEPS,
  durationSec: 12,
});

export const AUTOMATION_CONFIGS: AutomationConfig[] = [
  tope(1, "DDS000176", "tope1-flujo"),
  tope(2, "DDS000177", "tope2-flujo"),
  tope(3, "DDS000178", "tope3-flujo"),
  tope(4, "DDS000179", "tope4-flujo"),
  tope(5, "DDS000180", "tope5-flujo"),
];

/** Pasos por id (para logs del cliente sin arrastrar toda la config). */
export function getAutomationSteps(id: string): string[] {
  return AUTOMATION_CONFIGS.find((a) => a.id === id)?.steps ?? [];
}
