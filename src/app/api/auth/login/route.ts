// POST /api/auth/login — inicio de sesión con correo y contraseña.
// Mensaje de error genérico: no revela si falló el correo o la contraseña.

import { createSession, findUserByEmail, toPublicUser, verifyPassword } from "@/lib/db";
import { setSessionCookie } from "@/lib/session";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Solicitud inválida" }, { status: 400 });
  }

  const email =
    typeof (body as { email?: unknown })?.email === "string"
      ? ((body as { email: string }).email as string).trim().toLowerCase()
      : "";
  const password =
    typeof (body as { password?: unknown })?.password === "string"
      ? (body as { password: string }).password
      : "";

  if (!email || !password) {
    return Response.json({ error: "Correo y contraseña requeridos" }, { status: 400 });
  }

  const user = findUserByEmail(email);
  if (!user || !verifyPassword(password, user.password_hash)) {
    return Response.json(
      { error: "Correo o contraseña incorrectos" },
      { status: 401 },
    );
  }

  const token = createSession(user.id);
  await setSessionCookie(token);
  return Response.json({ user: toPublicUser(user) });
}
