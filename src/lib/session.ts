// Manejo de la cookie de sesión — SOLO SERVIDOR (route handlers).
// En Next 16 `cookies()` es async y .set/.delete solo funcionan en
// Route Handlers o Server Functions (verificado en node_modules/next/dist/docs).

import { cookies } from "next/headers";
import { findSessionUser, toPublicUser, type PublicUser, type UserRow } from "./db";

export const SESSION_COOKIE = "n8n_portal_session";
const SESSION_MAX_AGE = 7 * 24 * 60 * 60; // 7 días, en segundos

export async function setSessionCookie(token: string): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
    secure: process.env.NODE_ENV === "production",
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
}

// Usuario de la sesión actual (valida el token contra la BD) o null.
export async function getCurrentUser(): Promise<PublicUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const user: UserRow | null = findSessionUser(token);
  return user ? toPublicUser(user) : null;
}

// Token de la sesión actual (para logout) o null.
export async function getCurrentToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(SESSION_COOKIE)?.value ?? null;
}
