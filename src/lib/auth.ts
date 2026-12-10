// Autenticación client-side contra la API del portal (v0.2).
// La sesión vive en una cookie httpOnly: este módulo nunca la toca,
// solo pregunta al servidor quién está en sesión.

import type { PublicUser } from "./db-types";
import { isRole, type Role } from "./roles";

// Reexportado para que las páginas muestren el usuario tipado
export type SessionUser = PublicUser;

// Clave de la sesión legacy (v0.1, localStorage). Se limpia una vez:
// migración idempotente de la sesión vieja.
const LEGACY_STORAGE_KEY = "n8n-portal-session";
let legacyCleaned = false;

function cleanLegacyStorage() {
  if (legacyCleaned) return;
  legacyCleaned = true;
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // almacenamiento no disponible (modo privado): nada que limpiar
  }
}

async function readUser(response: Response): Promise<SessionUser | null> {
  if (!response.ok) return null;
  try {
    const data = (await response.json()) as { user?: unknown };
    const user = data?.user;
    if (
      user &&
      typeof (user as SessionUser).id === "number" &&
      typeof (user as SessionUser).name === "string" &&
      typeof (user as SessionUser).email === "string" &&
      isRole((user as SessionUser).role)
    ) {
      return user as SessionUser;
    }
    return null;
  } catch {
    return null;
  }
}

// Inicio de sesión con correo y contraseña (formulario del login).
// null = credenciales incorrectas o error de red.
export async function login(
  email: string,
  password: string,
): Promise<SessionUser | null> {
  cleanLegacyStorage();
  try {
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    return await readUser(response);
  } catch {
    return null;
  }
}

// Acceso directo por rol (botones del login).
export async function loginRole(role: Role): Promise<SessionUser | null> {
  cleanLegacyStorage();
  try {
    const response = await fetch("/api/auth/login-role", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    });
    return await readUser(response);
  } catch {
    return null;
  }
}

// Usuario en sesión o null (401 / red caída).
export async function me(): Promise<SessionUser | null> {
  cleanLegacyStorage();
  try {
    const response = await fetch("/api/auth/me", { cache: "no-store" });
    return await readUser(response);
  } catch {
    return null;
  }
}

// Cierra la sesión en el servidor (revoca el token) y en el navegador.
export async function logout(): Promise<void> {
  try {
    await fetch("/api/auth/logout", { method: "POST" });
  } catch {
    // si la red falló, la cookie caduca sola; el token sigue revocable
  }
}
