// Acceso a la base topes_roaming (MariaDB) — SOLO SERVIDOR.
// Lee las propuestas de los controles de Topes Roaming y permite aprobarlas /
// rechazarlas. Al aprobar, se dispara la parte 2 del workflow del control
// (webhook topeN-flujo con fase=ejecutar), que envía el correo, registra
// Remedy/Front (simulado) y marca la propuesta como EJECUTADO.

import mysql from "mysql2/promise";

const DB = {
  host: process.env.TOPES_DB_HOST ?? "127.0.0.1",
  port: Number(process.env.TOPES_DB_PORT ?? 3306),
  user: process.env.TOPES_DB_USER ?? "root",
  password: process.env.TOPES_DB_PASSWORD ?? "",
  database: process.env.TOPES_DB_NAME ?? "topes_roaming",
};

const N8N_BASE = process.env.N8N_WEBHOOK_BASE ?? "http://localhost:5678/webhook";

/** control de la propuesta ("Tope1".."Tope5") → path del webhook combinado */
const CONTROL_PATH: Record<string, string> = {
  Tope1: "tope1-flujo",
  Tope2: "tope2-flujo",
  Tope3: "tope3-flujo",
  Tope4: "tope4-flujo",
  Tope5: "tope5-flujo",
};

export interface Propuesta {
  id: number;
  run_id: string | null;
  codigo: string | null;
  control: string | null;
  nombre: string | null;
  cantidad: number;
  estado_sistema: string | null;
  accion: string | null;
  cliente: string | null;
  usuario_asignado: string | null;
  prioridad: string | null;
  fecha_desde: string | null;
  fecha_hasta: string | null;
  fecha_registro: string | null;
}

async function withDb<T>(fn: (conn: mysql.Connection) => Promise<T>): Promise<T> {
  const conn = await mysql.createConnection(DB);
  try {
    return await fn(conn);
  } finally {
    await conn.end();
  }
}

/** Lista las últimas propuestas (todas las del historial reciente). */
export async function listPropuestas(limit = 100): Promise<Propuesta[]> {
  return withDb(async (conn) => {
    const [rows] = await conn.execute(
      `SELECT id, run_id, codigo, control, nombre, cantidad, estado_sistema, accion,
              cliente, usuario_asignado, prioridad,
              DATE_FORMAT(fecha_desde, '%Y-%m-%d') AS fecha_desde,
              DATE_FORMAT(fecha_hasta, '%Y-%m-%d') AS fecha_hasta,
              DATE_FORMAT(fecha_registro, '%Y-%m-%d %H:%i') AS fecha_registro
       FROM propuestas ORDER BY id DESC LIMIT ${Number(limit)}`,
    );
    return rows as Propuesta[];
  });
}

/**
 * Aprueba o rechaza una propuesta. Al aprobar dispara la ejecución del
 * workflow del control (fase=ejecutar) y devuelve el resumen que respondió n8n.
 * `asignado` es el correo del técnico de soporte ("Asignar a"): se guarda en
 * propuestas.usuario_asignado, llega al ticket Remedy/Front y el correo de
 * alerta se le envía a él con copia a toda la lista de distribución.
 */
export async function decidePropuesta(
  id: number,
  accion: "APROBADO" | "RECHAZADO",
  aprobadoPor: string,
  asignado?: string,
): Promise<{ ok: boolean; error?: string; resultado?: Record<string, unknown> }> {
  const propuesta = await withDb(async (conn) => {
    const [rows] = await conn.execute(
      "SELECT id, control, accion FROM propuestas WHERE id = ?",
      [id],
    );
    return (rows as { id: number; control: string; accion: string }[])[0] ?? null;
  });

  if (!propuesta) return { ok: false, error: "Propuesta no encontrada" };
  if (propuesta.accion !== "PENDIENTE") {
    return { ok: false, error: `La propuesta ya está ${propuesta.accion}` };
  }

  await withDb(async (conn) => {
    if (asignado) {
      await conn.execute(
        "UPDATE propuestas SET accion = ?, aprobado_por = ?, fecha_aprobacion = NOW(), usuario_asignado = ? WHERE id = ?",
        [accion, aprobadoPor, asignado, id],
      );
    } else {
      await conn.execute(
        "UPDATE propuestas SET accion = ?, aprobado_por = ?, fecha_aprobacion = NOW() WHERE id = ?",
        [accion, aprobadoPor, id],
      );
    }
  });

  if (accion === "RECHAZADO") return { ok: true };

  // Aprobada → dispara la parte 2 del workflow del control.
  const path = CONTROL_PATH[propuesta.control];
  if (!path) return { ok: false, error: `Control desconocido: ${propuesta.control}` };

  try {
    const res = await fetch(`${N8N_BASE}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "n8n-portal",
        // propuesta_id: el workflow procesa SOLO esta propuesta (un solo
        // correo por aprobación), no todas las aprobadas del control.
        params: { fase: "ejecutar", propuesta_id: id },
      }),
    });
    const resultado = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) {
      return {
        ok: false,
        error: `Se aprobó, pero la ejecución falló (n8n respondió ${res.status}). Revisa n8n → Executions.`,
      };
    }
    return { ok: true, resultado: resultado ?? undefined };
  } catch {
    return {
      ok: false,
      error: "Se aprobó, pero no se pudo contactar a n8n para ejecutarla.",
    };
  }
}
