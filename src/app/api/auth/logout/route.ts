// POST /api/auth/logout — destruye la sesión en el servidor y caduca la cookie.

import { deleteSession } from "@/lib/db";
import { clearSessionCookie, getCurrentToken } from "@/lib/session";

export async function POST() {
  const token = await getCurrentToken();
  if (token) deleteSession(token);
  await clearSessionCookie();
  return new Response(null, { status: 204 });
}
