// Acceso a SQLite (better-sqlite3) — SOLO SERVIDOR.
// Nunca importar desde componentes de cliente: expone hashes y tokens.
// Inicialización y seed idempotentes: el primer arranque crea data/portal.db.

import Database from "better-sqlite3";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { isRole, type Role } from "./roles";
import type { PublicUser } from "./db-types";

// El tipo público vive en db-types.ts (importable desde el cliente);
// aquí se reexporta para que el servidor use la misma definición.
export type { PublicUser };

export interface UserRow {
  id: number;
  name: string;
  email: string;
  password_hash: string;
  role: Role;
}

const DB_PATH = path.join(process.cwd(), "data", "portal.db");
const SESSION_TTL_DAYS = 7;

let db: Database.Database | null = null;

function getDb(): Database.Database {
  if (db) return db;
  // SQLite no crea el directorio: hay que garantizarlo antes de abrir
  mkdirSync(path.dirname(DB_PATH), { recursive: true });
  db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  migrate(db);
  seed(db);
  return db;
}

function migrate(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      name          TEXT NOT NULL,
      email         TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role          TEXT NOT NULL CHECK (role IN ('coordinador','analista','operador')),
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token      TEXT PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL
    );
  `);

  // v0.3 — ejecuciones y asignaciones de automatizaciones
  db.exec(`
    CREATE TABLE IF NOT EXISTS automation_runs (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      automation_id    TEXT NOT NULL,
      slot_key         TEXT,
      trigger          TEXT NOT NULL,
      status           TEXT NOT NULL,
      actor            INTEGER,
      started_at       TEXT NOT NULL,
      finished_at      TEXT NOT NULL,
      duration_sec     REAL NOT NULL,
      message          TEXT NOT NULL,
      skip_reason      TEXT,
      n8n_execution_id TEXT,
      UNIQUE (automation_id, slot_key)
    );

    CREATE TABLE IF NOT EXISTS automation_assignments (
      automation_id TEXT NOT NULL,
      user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      assigned_at   TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (automation_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS automation_overrides (
      automation_id TEXT PRIMARY KEY,
      config_json   TEXT NOT NULL,
      updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- v0.4 Fase 2 — un registro por intento (incluye reintentos) de cada ejecución
    CREATE TABLE IF NOT EXISTS automation_run_attempts (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      automation_id    TEXT NOT NULL,
      slot_key         TEXT,
      trigger          TEXT NOT NULL,
      attempt_no       INTEGER NOT NULL,
      status           TEXT NOT NULL,
      started_at       TEXT NOT NULL,
      finished_at      TEXT NOT NULL,
      duration_sec     REAL NOT NULL,
      message          TEXT NOT NULL,
      n8n_execution_id TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_run_attempts_auto
      ON automation_run_attempts (automation_id, started_at);

    -- v0.4 Fase 2 — registro de notificaciones enviadas/simuladas (HU-G1)
    CREATE TABLE IF NOT EXISTS notification_events (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      automation_id TEXT NOT NULL,
      event         TEXT NOT NULL,
      channel       TEXT NOT NULL,
      target        TEXT NOT NULL,
      status        TEXT NOT NULL,
      detail        TEXT,
      message       TEXT,
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_notif_auto
      ON notification_events (automation_id, created_at);

    -- v0.4 Fase 2 — historial de versiones de la configuración (HU-J1)
    CREATE TABLE IF NOT EXISTS automation_versions (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      automation_id TEXT NOT NULL,
      config_json   TEXT NOT NULL,
      author        INTEGER,
      summary       TEXT,
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_versions_auto
      ON automation_versions (automation_id, created_at);

    -- v0.4 Fase 2 — permisos por automatización y rol (HU-I1)
    CREATE TABLE IF NOT EXISTS automation_permissions (
      automation_id TEXT NOT NULL,
      role          TEXT NOT NULL,
      can_view      INTEGER NOT NULL DEFAULT 0,
      can_run       INTEGER NOT NULL DEFAULT 0,
      can_edit      INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (automation_id, role)
    );
  `);
}

// ---- Hash de contraseñas (scrypt de node:crypto, sin dependencias nativas) ----

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

// ---- Seed (idempotente por email) ----

const DEMO_PASSWORD = "n8n2026";

const SEED: { name: string; email: string; role: Role }[] = [
  { name: "Elena Vargas", email: "coordinador@portal.dev", role: "coordinador" },
  { name: "Marcos Ruiz", email: "analista@portal.dev", role: "analista" },
  // Lucía es la operadora principal: el botón "Operador" del login entra con ella
  { name: "Lucía Ferrer", email: "operador1@portal.dev", role: "operador" },
  { name: "Diego Soto", email: "operador2@portal.dev", role: "operador" },
  { name: "Ana Paz", email: "operador3@portal.dev", role: "operador" },
  // Operador para el módulo "Topes Roaming" (id 6) — ejecuta las automatizaciones de topes.
  { name: "Nuevo Operador", email: "operador4@portal.dev", role: "operador" },
];

function seed(db: Database.Database) {
  const insert = db.prepare(
    "INSERT OR IGNORE INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)",
  );
  const hash = hashPassword(DEMO_PASSWORD);
  const tx = db.transaction(() => {
    for (const u of SEED) insert.run(u.name, u.email, hash, u.role);
  });
  tx();
}

// ---- Usuarios ----

export function toPublicUser(row: UserRow): PublicUser {
  return { id: row.id, name: row.name, email: row.email, role: row.role };
}

export function findUserByEmail(email: string): UserRow | null {
  const row = getDb()
    .prepare("SELECT * FROM users WHERE email = ?")
    .get(email.trim().toLowerCase()) as UserRow | undefined;
  return row ?? null;
}

export function findUserById(id: number): UserRow | null {
  const row = getDb()
    .prepare("SELECT * FROM users WHERE id = ?")
    .get(id) as UserRow | undefined;
  return row ?? null;
}

// Usuario seed de un rol para el acceso directo por botón.
// Coordinador y analista son únicos; de los operadores, el principal (id menor).
export function findPrimaryUserByRole(role: Role): UserRow | null {
  const row = getDb()
    .prepare(
      "SELECT * FROM users WHERE role = ? ORDER BY id ASC LIMIT 1",
    )
    .get(role) as UserRow | undefined;
  return row ?? null;
}

export function listUsers(): PublicUser[] {
  const rows = getDb()
    .prepare("SELECT * FROM users ORDER BY role ASC, id ASC")
    .all() as UserRow[];
  return rows.filter((r) => isRole(r.role)).map(toPublicUser);
}

// ---- Sesiones (tokens opacos, revocables) ----

export interface SessionRow {
  token: string;
  user_id: number;
  created_at: string;
  expires_at: string;
}

export function createSession(userId: number): string {
  const token = randomBytes(32).toString("hex");
  const expires = new Date(
    Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();
  getDb()
    .prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)")
    .run(token, userId, expires);
  return token;
}

export function findSessionUser(token: string): UserRow | null {
  const session = getDb()
    .prepare("SELECT * FROM sessions WHERE token = ?")
    .get(token) as SessionRow | undefined;
  if (!session) return null;
  if (Date.parse(session.expires_at) <= Date.now()) {
    deleteSession(token);
    return null;
  }
  return findUserById(session.user_id);
}

export function deleteSession(token: string): void {
  getDb().prepare("DELETE FROM sessions WHERE token = ?").run(token);
}

// ---- Ejecuciones de automatizaciones (v0.3) ----

export interface NewAutomationRun {
  automationId: string;
  slotKey: string | null;
  trigger: "scheduled" | "manual";
  status: string; // success | error | skipped | canceled
  actor: number | null; // userId en manual, null en system
  startedAt: string; // ISO
  finishedAt: string; // ISO
  durationSec: number;
  message: string;
  skipReason?: string;
  n8nExecutionId?: string;
}

export function recordAutomationRun(r: NewAutomationRun): void {
  getDb()
    .prepare(
      `INSERT OR IGNORE INTO automation_runs
        (automation_id, slot_key, trigger, status, actor, started_at, finished_at, duration_sec, message, skip_reason, n8n_execution_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      r.automationId,
      r.slotKey,
      r.trigger,
      r.status,
      r.actor,
      r.startedAt,
      r.finishedAt,
      r.durationSec,
      r.message,
      r.skipReason ?? null,
      r.n8nExecutionId ?? null,
    );
}

export interface NewAutomationAttempt {
  automationId: string;
  slotKey: string | null;
  trigger: "scheduled" | "manual";
  attemptNo: number;
  status: string; // success | error | timeout
  startedAt: string;
  finishedAt: string;
  durationSec: number;
  message: string;
  n8nExecutionId?: string;
}

/** Registra un intento individual (los reintentos dejan su propio rastro). */
export function recordAutomationAttempt(a: NewAutomationAttempt): void {
  getDb()
    .prepare(
      `INSERT INTO automation_run_attempts
        (automation_id, slot_key, trigger, attempt_no, status, started_at, finished_at, duration_sec, message, n8n_execution_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      a.automationId,
      a.slotKey,
      a.trigger,
      a.attemptNo,
      a.status,
      a.startedAt,
      a.finishedAt,
      a.durationSec,
      a.message,
      a.n8nExecutionId ?? null,
    );
}

export interface NewNotificationEvent {
  automationId: string;
  event: string;
  channel: string;
  target: string;
  status: string; // sent | simulated | error
  detail?: string;
  message: string;
}

/** Registra una notificación (enviada, simulada o con error) — HU-G1. */
export function recordNotificationEvent(e: NewNotificationEvent): void {
  getDb()
    .prepare(
      `INSERT INTO notification_events
        (automation_id, event, channel, target, status, detail, message)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      e.automationId,
      e.event,
      e.channel,
      e.target,
      e.status,
      e.detail ?? null,
      e.message,
    );
}

export interface NotificationEventRow {
  id: number;
  automation_id: string;
  event: string;
  channel: string;
  target: string;
  status: string;
  detail: string | null;
  message: string | null;
  created_at: string;
}

/** Notificaciones recientes (para depurar / mostrar en el portal). */
export function listNotificationEvents(limit = 100): NotificationEventRow[] {
  return getDb()
    .prepare("SELECT * FROM notification_events ORDER BY created_at DESC, id DESC LIMIT ?")
    .all(limit) as NotificationEventRow[];
}

export interface RunRow {
  id: number;
  automation_id: string;
  slot_key: string | null;
  trigger: string;
  status: string;
  actor: number | null;
  started_at: string;
  finished_at: string;
  duration_sec: number;
  message: string;
  skip_reason: string | null;
  n8n_execution_id: string | null;
}

/** Última ejecución "real" (success/error) para mostrar en la tarjeta. */
export function getLatestExecution(
  automationId: string,
): { startedAt: string; status: "success" | "error" } | null {
  const row = getDb()
    .prepare(
      `SELECT started_at, status FROM automation_runs
       WHERE automation_id = ? AND status IN ('success','error','timeout')
       ORDER BY started_at DESC, id DESC LIMIT 1`,
    )
    .get(automationId) as { started_at: string; status: string } | undefined;
  if (!row) return null;
  // Un timeout se muestra como error en la tarjeta.
  return { startedAt: row.started_at, status: row.status === "success" ? "success" : "error" };
}

/** Última ejecución exitosa (para prerrequisito de dependencia). */
export function getLatestSuccessfulRunAt(automationId: string): Date | null {
  const row = getDb()
    .prepare(
      `SELECT started_at FROM automation_runs
       WHERE automation_id = ? AND status = 'success'
       ORDER BY started_at DESC, id DESC LIMIT 1`,
    )
    .get(automationId) as { started_at: string } | undefined;
  return row ? new Date(row.started_at) : null;
}

/** Detalle de la última ejecución de una automatización (HU-E2: dataCondition / n8nState). */
export function getLatestRunDetail(
  automationId: string,
): { status: string; message: string; finishedAt: string } | null {
  const row = getDb()
    .prepare(
      `SELECT status, message, finished_at FROM automation_runs
       WHERE automation_id = ? AND status IN ('success','error','timeout')
       ORDER BY started_at DESC, id DESC LIMIT 1`,
    )
    .get(automationId) as
    | { status: string; message: string; finished_at: string }
    | undefined;
  return row ? { status: row.status, message: row.message, finishedAt: row.finished_at } : null;
}

/** Inicio de la corrida programada más reciente de una automatización (para catch-up). */
export function getLatestScheduledRunAt(automationId: string): Date | null {
  const row = getDb()
    .prepare(
      `SELECT started_at FROM automation_runs
       WHERE automation_id = ? AND trigger = 'scheduled'
       ORDER BY started_at DESC, id DESC LIMIT 1`,
    )
    .get(automationId) as { started_at: string } | undefined;
  return row ? new Date(row.started_at) : null;
}

/** slot_key más reciente (para la idempotencia de `isDue`). */
export function getLatestSlotKey(automationId: string): string | null {
  const row = getDb()
    .prepare(
      `SELECT slot_key FROM automation_runs
       WHERE automation_id = ? AND slot_key IS NOT NULL
       ORDER BY started_at DESC, id DESC LIMIT 1`,
    )
    .get(automationId) as { slot_key: string } | undefined;
  return row?.slot_key ?? null;
}

export function hasRunForSlot(automationId: string, slotKey: string): boolean {
  const row = getDb()
    .prepare(
      "SELECT 1 AS x FROM automation_runs WHERE automation_id = ? AND slot_key = ? LIMIT 1",
    )
    .get(automationId, slotKey);
  return !!row;
}

export function listRecentRuns(limit = 100): RunRow[] {
  return getDb()
    .prepare("SELECT * FROM automation_runs ORDER BY started_at DESC, id DESC LIMIT ?")
    .all(limit) as RunRow[];
}

export function countRuns(): number {
  const row = getDb().prepare("SELECT COUNT(*) AS n FROM automation_runs").get() as { n: number };
  return row.n;
}

/** Ejecuciones reales (success/error) de una automatización desde `sinceIso` (para cuota). */
export function countRunsSince(automationId: string, sinceIso: string): number {
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS n FROM automation_runs
       WHERE automation_id = ? AND status IN ('success','error','timeout') AND started_at >= ?`,
    )
    .get(automationId, sinceIso) as { n: number };
  return row.n;
}

/** Resumen de ejecuciones desde `sinceIso`: total y estado de la última (para "hoy"). */
export function getRunSummarySince(
  automationId: string,
  sinceIso: string,
): { count: number; lastStatus: string | null } {
  const rows = getDb()
    .prepare(
      `SELECT status FROM automation_runs
       WHERE automation_id = ? AND status IN ('success','error','timeout') AND started_at >= ?
       ORDER BY started_at DESC, id DESC`,
    )
    .all(automationId, sinceIso) as { status: string }[];
  return { count: rows.length, lastStatus: rows.length > 0 ? rows[0].status : null };
}

/**
 * Horas (Date) de las corridas **exitosas** de una automatización desde `sinceIso`.
 * Se usa para "programadas para hoy": una corrida manual exitosa a partir de la
 * hora del slot cuenta como cumplida (fix "EN CURSO" eterno — spec-trabajo-hoy HU-3).
 */
export function getSuccessRunsSince(automationId: string, sinceIso: string): Date[] {
  const rows = getDb()
    .prepare(
      `SELECT started_at FROM automation_runs
       WHERE automation_id = ? AND status = 'success' AND started_at >= ?
       ORDER BY started_at ASC`,
    )
    .all(automationId, sinceIso) as { started_at: string }[];
  return rows.map((r) => new Date(r.started_at));
}

export function countAssignments(): number {
  const row = getDb()
    .prepare("SELECT COUNT(*) AS n FROM automation_assignments")
    .get() as { n: number };
  return row.n;
}

// ---- Asignaciones automatización ↔ operador (v0.3) ----

export function getAssignedUserIds(automationId: string): number[] {
  const rows = getDb()
    .prepare("SELECT user_id FROM automation_assignments WHERE automation_id = ? ORDER BY user_id")
    .all(automationId) as { user_id: number }[];
  return rows.map((r) => r.user_id);
}

export function setAssignments(automationId: string, userIds: number[]): void {
  const db = getDb();
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM automation_assignments WHERE automation_id = ?").run(automationId);
    const insert = db.prepare(
      "INSERT OR IGNORE INTO automation_assignments (automation_id, user_id) VALUES (?, ?)",
    );
    for (const userId of userIds) insert.run(automationId, userId);
  });
  tx();
}

export function getAssignedAutomationIds(userId: number): Set<string> {
  const rows = getDb()
    .prepare("SELECT automation_id FROM automation_assignments WHERE user_id = ?")
    .all(userId) as { automation_id: string }[];
  return new Set(rows.map((r) => r.automation_id));
}

// ---- Overrides de configuración de automatizaciones (v0.3) ----
// La edición desde la UI NO toca el workflow de n8n: solo se guardan aquí
// los campos "envoltorio" que sobrescriben el seed.

export interface AutomationOverride {
  name?: string;
  description?: string;
  category?: string;
  enabled?: boolean;
  schedule?: unknown; // Schedule (validado en la API)
  prerequisites?: unknown; // Prerequisite[]
  prerequisiteMode?: unknown; // "all" | "any"
  prerequisiteTree?: unknown; // PrereqNode (árbol AND/OR) — HU-E1
  params?: unknown; // AutomationParam[] (constructor de formulario)
  executionPolicy?: unknown; // ExecutionPolicy (reintentos / timeout / concurrencia)
  onFailure?: unknown; // FailurePolicy (acción ante fallo) — HU-F4
  notifications?: unknown; // NotificationRule[] (HU-G1)
  n8n?: unknown; // { workflowId?, webhookUrl? } — vínculo con n8n (HU-H1)
}

export function getOverride(automationId: string): AutomationOverride | null {
  const row = getDb()
    .prepare("SELECT config_json FROM automation_overrides WHERE automation_id = ?")
    .get(automationId) as { config_json: string } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.config_json) as AutomationOverride;
  } catch {
    return null;
  }
}

// ---- Historial de versiones de configuración (HU-J1) ----

export interface AutomationVersionRow {
  id: number;
  automation_id: string;
  config_json: string;
  author: number | null;
  summary: string | null;
  created_at: string;
}

export function addAutomationVersion(v: {
  automationId: string;
  configJson: string;
  author: number | null;
  summary: string;
}): number {
  const res = getDb()
    .prepare(
      `INSERT INTO automation_versions (automation_id, config_json, author, summary)
       VALUES (?, ?, ?, ?)`,
    )
    .run(v.automationId, v.configJson, v.author, v.summary);
  return Number(res.lastInsertRowid);
}

export function listAutomationVersions(automationId: string): AutomationVersionRow[] {
  return getDb()
    .prepare(
      "SELECT * FROM automation_versions WHERE automation_id = ? ORDER BY created_at DESC, id DESC",
    )
    .all(automationId) as AutomationVersionRow[];
}

export function getAutomationVersion(id: number): AutomationVersionRow | null {
  const row = getDb()
    .prepare("SELECT * FROM automation_versions WHERE id = ?")
    .get(id) as AutomationVersionRow | undefined;
  return row ?? null;
}

// ---- Permisos por automatización y rol (HU-I1) ----

export interface AutomationPermissionRow {
  automation_id: string;
  role: Role;
  can_view: number;
  can_run: number;
  can_edit: number;
}

export function getAutomationPermissions(automationId: string): AutomationPermissionRow[] {
  return getDb()
    .prepare("SELECT * FROM automation_permissions WHERE automation_id = ? ORDER BY role")
    .all(automationId) as AutomationPermissionRow[];
}

export function getAllAutomationPermissions(): AutomationPermissionRow[] {
  return getDb()
    .prepare("SELECT * FROM automation_permissions")
    .all() as AutomationPermissionRow[];
}

/** Reemplaza la matriz de permisos de una automatización. Lista vacía = heredar defaults. */
export function setAutomationPermissions(
  automationId: string,
  perms: { role: Role; view: boolean; run: boolean; edit: boolean }[],
): void {
  const db = getDb();
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM automation_permissions WHERE automation_id = ?").run(automationId);
    const ins = db.prepare(
      `INSERT INTO automation_permissions (automation_id, role, can_view, can_run, can_edit)
       VALUES (?, ?, ?, ?, ?)`,
    );
    for (const p of perms) {
      ins.run(automationId, p.role, p.view ? 1 : 0, p.run ? 1 : 0, p.edit ? 1 : 0);
    }
  });
  tx();
}

export function upsertOverride(automationId: string, override: AutomationOverride): void {
  getDb()
    .prepare(
      `INSERT INTO automation_overrides (automation_id, config_json, updated_at)
       VALUES (?, ?, datetime('now'))
       ON CONFLICT(automation_id) DO UPDATE SET config_json = excluded.config_json, updated_at = datetime('now')`,
    )
    .run(automationId, JSON.stringify(override));
}
