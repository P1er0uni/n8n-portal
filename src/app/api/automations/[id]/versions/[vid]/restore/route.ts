// POST /api/automations/[id]/versions/[vid]/restore — restaura una versión (HU-J1).
// Solo coordinador. Aplica el snapshot como nuevo override y crea una versión nueva.

import {
  addAutomationVersion,
  getAutomationVersion,
  upsertOverride,
  type AutomationOverride,
} from "@/lib/db";
import {
  getAutomation,
  getAutomations,
  getEffectiveConfig,
  toView,
} from "@/lib/automation/registry";
import { getCurrentUser } from "@/lib/session";
import { canEditAutomation } from "@/lib/automation/permissions";
import { validateConfig } from "@/lib/automation/validate";
import type { AutomationConfig } from "@/lib/automation/types";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string; vid: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sin sesión" }, { status: 401 });

  const { id, vid } = await params;
  if (!getAutomation(id)) {
    return Response.json({ error: "Automatización no encontrada" }, { status: 404 });
  }
  if (!canEditAutomation(user, id)) {
    return Response.json({ error: "No tienes permiso sobre esta automatización" }, { status: 403 });
  }

  const row = getAutomationVersion(Number(vid));
  if (!row || row.automation_id !== id) {
    return Response.json({ error: "Versión no encontrada" }, { status: 404 });
  }

  let cfg: AutomationConfig;
  try {
    cfg = JSON.parse(row.config_json) as AutomationConfig;
  } catch {
    return Response.json({ error: "Versión corrupta" }, { status: 400 });
  }

  const override: AutomationOverride = {
    name: cfg.name,
    description: cfg.description,
    category: cfg.category,
    enabled: cfg.enabled,
    schedule: cfg.schedule,
    prerequisites: cfg.prerequisites,
    prerequisiteMode: cfg.prerequisiteMode,
    prerequisiteTree: cfg.prerequisiteTree,
    params: cfg.params,
    executionPolicy: cfg.executionPolicy,
    onFailure: cfg.onFailure,
    notifications: cfg.notifications,
    n8n: cfg.n8n,
  };

  const eff = getEffectiveConfig(id, override);
  const errors = eff
    ? validateConfig(eff, new Set(getAutomations().map((a) => a.id)))
    : ["No se pudo resolver la configuración."];
  if (errors.length > 0) {
    return Response.json({ error: "Versión inválida", details: errors }, { status: 400 });
  }

  upsertOverride(id, override);

  const after = getEffectiveConfig(id);
  if (after) {
    addAutomationVersion({
      automationId: id,
      configJson: JSON.stringify(after),
      author: user.id,
      summary: `Restaurada versión #${vid}`,
    });
  }

  const updated = getAutomation(id);
  return Response.json({ view: updated ? toView(updated, new Date()) : null });
}
