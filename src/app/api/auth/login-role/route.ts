// POST /api/auth/login-role — acceso directo por rol (botones del login).
// Resuelve el usuario seed de ese rol; de los operadores, el principal.

import {
  createSession,
  findPrimaryUserByRole,
  toPublicUser,
} from "@/lib/db";
import { isRole } from "@/lib/roles";
import { setSessionCookie } from "@/lib/session";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Solicitud inválida" }, { status: 400 });
  }

  const role = (body as { role?: unknown })?.role;
  if (!isRole(role)) {
    return Response.json({ error: "Rol inválido" }, { status: 400 });
  }

  const user = findPrimaryUserByRole(role);
  if (!user) {
    return Response.json({ error: "No hay usuario para ese rol" }, { status: 500 });
  }

  const token = createSession(user.id);
  await setSessionCookie(token);
  return Response.json({ user: toPublicUser(user) });
}
