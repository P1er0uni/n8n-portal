// PATCH /api/propuestas/[id] — aprueba o rechaza una propuesta.
// Al aprobar, dispara la ejecución del workflow del control (parte 2:
// correo + Remedy/Front simulado + marca EJECUTADO) y devuelve su resumen.
// Solo operador o coordinador.

import { getCurrentUser } from "@/lib/session";
import { decidePropuesta } from "@/lib/propuestas";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return Response.json({ error: "Sin sesión" }, { status: 401 });
  }
  if (user.role !== "operador" && user.role !== "coordinador") {
    return Response.json({ error: "No tienes permiso para decidir propuestas" }, { status: 403 });
  }

  const { id } = await params;
  const propuestaId = Number(id);
  if (!Number.isInteger(propuestaId) || propuestaId <= 0) {
    return Response.json({ error: "Id inválido" }, { status: 400 });
  }

  let body: { accion?: string; asignado?: string } = {};
  try {
    body = (await request.json()) ?? {};
  } catch {
    // sin cuerpo
  }
  if (body.accion !== "APROBADO" && body.accion !== "RECHAZADO") {
    return Response.json({ error: "accion debe ser APROBADO o RECHAZADO" }, { status: 400 });
  }
  // "Asignar a": correo del técnico de soporte que recibe la alerta (opcional
  // para no romper otros caminos, pero si viene debe ser un correo válido).
  const asignado = body.asignado?.trim() || undefined;
  if (asignado && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(asignado)) {
    return Response.json({ error: "asignado debe ser un correo válido" }, { status: 400 });
  }

  try {
    const result = await decidePropuesta(propuestaId, body.accion, user.name, asignado);
    if (!result.ok) {
      return Response.json({ error: result.error }, { status: 409 });
    }
    return Response.json({ ok: true, resultado: result.resultado ?? null });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "Error al decidir la propuesta" },
      { status: 502 },
    );
  }
}
