// POST /api/automations/[id]/n8n/test — prueba el vínculo con n8n (HU-H1).
// Solo coordinador. Si hay webhook real hace un POST de prueba; si es el
// placeholder simula la conexión. No edita el workflow, solo verifica alcance.

import { getCurrentUser } from "@/lib/session";
import { getAutomation } from "@/lib/automation/registry";
import { canEditAutomation } from "@/lib/automation/permissions";

function isRealHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url) && !/tu-dominio\.dev|example\.com|localhost/i.test(url);
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sin sesión" }, { status: 401 });

  const { id } = await params;
  const automation = getAutomation(id);
  if (!automation) {
    return Response.json({ error: "Automatización no encontrada" }, { status: 404 });
  }
  if (!canEditAutomation(user, id)) {
    return Response.json({ error: "No tienes permiso sobre esta automatización" }, { status: 403 });
  }

  let body: { workflowId?: string; webhookUrl?: string } = {};
  try {
    body = (await request.json()) ?? {};
  } catch {
    // sin cuerpo: usar el vínculo guardado
  }

  const webhookUrl = (body.webhookUrl ?? automation.n8n.webhookUrl ?? "").trim();
  const workflowId = (body.workflowId ?? automation.n8n.workflowId ?? "").trim();

  if (!webhookUrl) {
    return Response.json({
      ok: false,
      mode: "none",
      detail: "No hay webhook configurado.",
      workflowId: workflowId || null,
    });
  }

  if (!isRealHttpUrl(webhookUrl)) {
    return Response.json({
      ok: true,
      mode: "simulated",
      detail: "Webhook placeholder: conexión simulada (no se hizo POST real).",
      workflowId: workflowId || null,
    });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "n8n-portal",
        test: true,
        automationId: automation.id,
        workflowId: workflowId || undefined,
      }),
      signal: controller.signal,
    });
    return Response.json({
      ok: res.ok,
      mode: "live",
      detail: res.ok ? `Respondió ${res.status}.` : `Respondió ${res.status}.`,
      status: res.status,
      workflowId: workflowId || null,
    });
  } catch (e) {
    return Response.json({
      ok: false,
      mode: "live",
      detail: controller.signal.aborted
        ? "Tiempo de espera agotado."
        : e instanceof Error
          ? e.message
          : "No se pudo contactar el webhook.",
      workflowId: workflowId || null,
    });
  } finally {
    clearTimeout(timer);
  }
}
