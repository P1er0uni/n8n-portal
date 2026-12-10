"use client";

// Configurador de una automatización (solo coordinador).
// Edita el "envoltorio": nombre, descripción, categoría, activa/inactiva,
// periodicidad/manual, prerrequisitos, notificaciones y personas vinculadas.
// El workflow de n8n solo se VINCULA (workflowId/webhook); no se edita su contenido.

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import { Logo } from "@/components/Logo";
import { GeometricIcon } from "@/components/GeometricIcon";
import {
  DEFAULT_MATRIX,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_EVENTS,
  PERM_ROLES,
  normalizeExecutionPolicy,
  type AutomationParam,
  type AutomationView,
  type BackoffKind,
  type CatchUpPolicy,
  type ExecutionPolicy,
  type FailureAction,
  type FailurePolicy,
  type Frequency,
  type NotificationChannel,
  type NotificationEvent,
  type NotificationRule,
  type PermMatrix,
  type PrereqNode,
  type Prerequisite,
  type PrerequisiteMode,
  type RolePerm,
  type Schedule,
} from "@/lib/automation/types";
import { WEEKDAYS_ES } from "@/lib/automation/schedule";
import { flattenPrerequisiteTree } from "@/lib/automation/prerequisites";
import { me, logout, type SessionUser } from "@/lib/auth";
import { ROLE_LABEL, type Role } from "@/lib/roles";

const CATEGORIES = ["Reportes", "Comunicaciones", "Mantenimiento", "Sincronización", "Finanzas"];
const ROLES: Role[] = ["coordinador", "analista", "operador"];

const input =
  "w-full border border-haze/30 bg-white/[0.06] px-3 py-2 text-[14px] text-frost placeholder:text-haze/50 focus:border-mint focus:outline-none";

interface ConfigDTO {
  id: string;
  name: string;
  description: string;
  category: string;
  icon: AutomationView["icon"];
  enabled: boolean;
  schedule: Schedule;
  prerequisiteMode: PrerequisiteMode;
  prerequisites: Prerequisite[];
  prerequisiteTree?: PrereqNode;
  params: AutomationView["params"];
  executionPolicy?: ExecutionPolicy;
  onFailure?: FailurePolicy;
  notifications?: NotificationRule[];
  steps: string[];
  durationSec: number;
}
interface AutomationsResponse {
  view: AutomationView;
  config: ConfigDTO;
  n8n: { workflowId?: string; webhookUrl?: string };
  assignees: number[];
  operators: { id: number; name: string }[];
  canEdit?: boolean;
  permissions?: { custom: boolean; matrix: PermMatrix };
}

function defaultPrereq(type: Prerequisite["type"]): Prerequisite {
  switch (type) {
    case "dependency":
      return { type: "dependency", automationId: "", withinMinutes: undefined };
    case "minTime":
      return { type: "minTime", time: "00:00" };
    case "role":
      return { type: "role", roles: [] };
    case "dateWindow":
      return { type: "dateWindow", businessDaysOnly: true };
    case "maxTime":
      return { type: "maxTime", time: "23:59" };
    case "quota":
      return { type: "quota", max: 1, period: "day" };
    case "featureFlag":
      return { type: "featureFlag", key: "", expect: true };
    case "dataCondition":
      return {
        type: "dataCondition",
        automationId: "",
        field: "status",
        operator: "eq",
        value: "success",
      };
    case "n8nState":
      return { type: "n8nState", automationId: "", expect: "success" };
  }
}

const PREREQ_TYPE_OPTIONS: { value: Prerequisite["type"]; label: string }[] = [
  { value: "dependency", label: "Depende de otra automatización" },
  { value: "minTime", label: "No antes de una hora" },
  { value: "maxTime", label: "No después de una hora" },
  { value: "role", label: "Solo ciertos roles" },
  { value: "dateWindow", label: "Ventana de fechas / días hábiles" },
  { value: "quota", label: "Cuota por periodo" },
  { value: "featureFlag", label: "Feature flag (interruptor global)" },
  { value: "dataCondition", label: "Condición de datos de otra ejecución" },
  { value: "n8nState", label: "Estado de n8n de otra automatización" },
];

/** Campos de una condición concreta (reutilizado por la lista plana y el árbol). */
function ConditionFields({
  p,
  onChange,
  automationOptions,
}: {
  p: Prerequisite;
  onChange: (next: Prerequisite) => void;
  automationOptions: { id: string; name: string }[];
}) {
  const set = (patch: Record<string, unknown>) =>
    onChange({ ...p, ...patch } as unknown as Prerequisite);

  const automationSelect = (value: string, onPick: (id: string, name?: string) => void) => (
    <select
      aria-label="Automatización"
      value={value}
      onChange={(e) => {
        const opt = automationOptions.find((o) => o.id === e.target.value);
        onPick(e.target.value, opt?.name);
      }}
      className={`${input} w-auto`}
    >
      <option value="">— elegir automatización —</option>
      {automationOptions.map((o) => (
        <option key={o.id} value={o.id}>{o.name}</option>
      ))}
    </select>
  );

  return (
    <>
      {p.type === "dependency" && (
        <div className="flex flex-wrap items-center gap-3">
          {automationSelect(p.automationId, (id, name) =>
            set({ automationId: id, automationName: name }),
          )}
          <label className="flex items-center gap-2 text-[13px] text-haze">
            Ventana (min, opcional)
            <input
              type="number"
              min={0}
              value={p.withinMinutes ?? ""}
              onChange={(e) =>
                set({ withinMinutes: e.target.value ? Number(e.target.value) : undefined })
              }
              className={`${input} w-28`}
            />
          </label>
        </div>
      )}

      {p.type === "minTime" && (
        <label className="flex items-center gap-2 text-[13px] text-haze">
          No ejecutar antes de
          <input
            type="time"
            value={p.time}
            onChange={(e) => set({ time: e.target.value })}
            className={`${input} w-40`}
          />
        </label>
      )}

      {p.type === "role" && (
        <div className="flex flex-wrap items-center gap-4 text-[13px] text-haze">
          <span>Solo roles:</span>
          {ROLES.map((r) => (
            <label key={r} className="flex cursor-pointer items-center gap-2 text-frost">
              <input
                type="checkbox"
                checked={p.roles.includes(r)}
                onChange={() =>
                  set({
                    roles: p.roles.includes(r)
                      ? p.roles.filter((x) => x !== r)
                      : [...p.roles, r],
                  })
                }
                className="h-4 w-4 accent-mint"
              />
              {ROLE_LABEL[r]}
            </label>
          ))}
        </div>
      )}

      {p.type === "dateWindow" && (
        <div className="flex flex-wrap items-center gap-4 text-[13px] text-haze">
          <label className="flex cursor-pointer items-center gap-2 text-frost">
            <input
              type="checkbox"
              checked={!!p.businessDaysOnly}
              onChange={(e) => set({ businessDaysOnly: e.target.checked })}
              className="h-4 w-4 accent-mint"
            />
            Solo días hábiles
          </label>
          <label className="flex items-center gap-2">
            Desde
            <input
              type="date"
              value={p.from ?? ""}
              onChange={(e) => set({ from: e.target.value || undefined })}
              className={`${input} w-40`}
            />
          </label>
          <label className="flex items-center gap-2">
            Hasta
            <input
              type="date"
              value={p.to ?? ""}
              onChange={(e) => set({ to: e.target.value || undefined })}
              className={`${input} w-40`}
            />
          </label>
        </div>
      )}

      {p.type === "maxTime" && (
        <label className="flex items-center gap-2 text-[13px] text-haze">
          No ejecutar después de
          <input
            type="time"
            value={p.time}
            onChange={(e) => set({ time: e.target.value })}
            className={`${input} w-40`}
          />
        </label>
      )}

      {p.type === "quota" && (
        <div className="flex flex-wrap items-center gap-3 text-[13px] text-haze">
          <label className="flex items-center gap-2">
            Máximo
            <input
              type="number"
              min={1}
              value={p.max}
              onChange={(e) => set({ max: Math.max(1, Number(e.target.value)) })}
              className={`${input} w-24`}
            />
          </label>
          <label className="flex items-center gap-2">
            por
            <select
              value={p.period}
              onChange={(e) => set({ period: e.target.value as "day" | "week" })}
              className={`${input} w-auto`}
            >
              <option value="day">día</option>
              <option value="week">semana</option>
            </select>
          </label>
        </div>
      )}

      {p.type === "featureFlag" && (
        <div className="flex flex-wrap items-center gap-3 text-[13px] text-haze">
          <label className="flex items-center gap-2">
            Clave del flag
            <input
              value={p.key}
              onChange={(e) => set({ key: e.target.value })}
              placeholder="ej.: nueva-facturacion"
              className={`${input} w-56`}
            />
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-frost">
            <input
              type="checkbox"
              checked={p.expect !== false}
              onChange={(e) => set({ expect: e.target.checked })}
              className="h-4 w-4 accent-mint"
            />
            Debe estar activo
          </label>
        </div>
      )}

      {p.type === "dataCondition" && (
        <div className="flex flex-wrap items-center gap-3 text-[13px] text-haze">
          {automationSelect(p.automationId, (id, name) =>
            set({ automationId: id, automationName: name }),
          )}
          <label className="flex items-center gap-2">
            campo
            <select
              value={p.field}
              onChange={(e) => set({ field: e.target.value as "status" | "message" })}
              className={`${input} w-auto`}
            >
              <option value="status">estado</option>
              <option value="message">mensaje</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            <select
              value={p.operator}
              onChange={(e) =>
                set({ operator: e.target.value as "exists" | "eq" | "neq" | "contains" })
              }
              className={`${input} w-auto`}
            >
              <option value="exists">existe</option>
              <option value="eq">igual a</option>
              <option value="neq">distinto de</option>
              <option value="contains">contiene</option>
            </select>
            {p.operator !== "exists" && (
              <input
                value={p.value ?? ""}
                onChange={(e) => set({ value: e.target.value })}
                placeholder="valor"
                className={`${input} w-40`}
              />
            )}
          </label>
        </div>
      )}

      {p.type === "n8nState" && (
        <div className="flex flex-wrap items-center gap-3 text-[13px] text-haze">
          {automationSelect(p.automationId, (id, name) =>
            set({ automationId: id, automationName: name }),
          )}
          <label className="flex items-center gap-2">
            última ejecución
            <select
              value={p.expect}
              onChange={(e) => set({ expect: e.target.value as "success" | "error" | "timeout" })}
              className={`${input} w-auto`}
            >
              <option value="success">exitosa</option>
              <option value="error">con error</option>
              <option value="timeout">con timeout</option>
            </select>
          </label>
        </div>
      )}
    </>
  );
}

function PrerequisiteEditor({
  prerequisites,
  onChange,
  automationOptions,
}: {
  prerequisites: Prerequisite[];
  onChange: (next: Prerequisite[]) => void;
  automationOptions: { id: string; name: string }[];
}) {
  const update = (i: number, p: Prerequisite) => {
    const next = [...prerequisites];
    next[i] = p;
    onChange(next);
  };
  const remove = (i: number) => onChange(prerequisites.filter((_, idx) => idx !== i));
  const add = () => onChange([...prerequisites, defaultPrereq("dependency")]);

  return (
    <div className="flex flex-col gap-3">
      {prerequisites.length === 0 && (
        <p className="text-[13px] text-haze/60">Sin prerrequisitos.</p>
      )}
      {prerequisites.map((p, i) => (
        <div key={i} className="border border-haze/20 p-3">
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label={`Tipo de prerrequisito ${i + 1}`}
              value={p.type}
              onChange={(e) => update(i, defaultPrereq(e.target.value as Prerequisite["type"]))}
              className={`${input} w-auto`}
            >
              {PREREQ_TYPE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => remove(i)}
              className="ml-auto cursor-pointer text-[13px] font-medium text-error underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
            >
              Quitar
            </button>
          </div>
          <div className="mt-3">
            <ConditionFields p={p} onChange={(np) => update(i, np)} automationOptions={automationOptions} />
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={add}
        className="w-fit cursor-pointer rounded-full border border-haze/30 px-4 py-1.5 text-[13px] font-medium text-frost transition-colors hover:border-mint hover:text-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
      >
        + Añadir prerrequisito
      </button>
    </div>
  );
}

type PrereqGroupNodeUI = Extract<PrereqNode, { kind: "group" }>;

/** Editor de árbol AND/OR anidado (HU-E1). */
function PrereqGroupEditor({
  group,
  onChange,
  automationOptions,
  depth = 0,
}: {
  group: PrereqGroupNodeUI;
  onChange: (next: PrereqGroupNodeUI) => void;
  automationOptions: { id: string; name: string }[];
  depth?: number;
}) {
  const setChild = (i: number, child: PrereqNode) =>
    onChange({ ...group, children: group.children.map((c, idx) => (idx === i ? child : c)) });
  const removeChild = (i: number) =>
    onChange({ ...group, children: group.children.filter((_, idx) => idx !== i) });
  const addCondition = () =>
    onChange({
      ...group,
      children: [...group.children, { kind: "condition", condition: defaultPrereq("dependency") }],
    });
  const addGroup = () =>
    onChange({ ...group, children: [...group.children, { kind: "group", mode: "all", children: [] }] });

  return (
    <div className={depth === 0 ? "" : "border-l-2 border-mint/30 pl-3"}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[13px] text-haze">Se cumple si</span>
        <select
          aria-label="Modo del grupo"
          value={group.mode}
          onChange={(e) => onChange({ ...group, mode: e.target.value as PrerequisiteMode })}
          className={`${input} w-auto`}
        >
          <option value="all">Todas las condiciones (AND)</option>
          <option value="any">Al menos una (OR)</option>
        </select>
      </div>

      <div className="mt-3 flex flex-col gap-3">
        {group.children.length === 0 && (
          <p className="text-[13px] text-haze/60">Sin condiciones en este grupo.</p>
        )}
        {group.children.map((child, i) => (
          <div key={i} className="border border-haze/20 p-3">
            {child.kind === "condition" ? (
              <>
                <div className="flex flex-wrap items-center gap-3">
                  <select
                    aria-label={`Tipo de condición ${i + 1}`}
                    value={child.condition.type}
                    onChange={(e) =>
                      setChild(i, {
                        kind: "condition",
                        condition: defaultPrereq(e.target.value as Prerequisite["type"]),
                      })
                    }
                    className={`${input} w-auto`}
                  >
                    {PREREQ_TYPE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => removeChild(i)}
                    className="ml-auto cursor-pointer text-[13px] font-medium text-error underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
                  >
                    Quitar
                  </button>
                </div>
                <div className="mt-3">
                  <ConditionFields
                    p={child.condition}
                    onChange={(np) => setChild(i, { kind: "condition", condition: np })}
                    automationOptions={automationOptions}
                  />
                </div>
              </>
            ) : (
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[12px] uppercase tracking-[0.08em] text-haze/60">Subgrupo</span>
                  <button
                    type="button"
                    onClick={() => removeChild(i)}
                    className="cursor-pointer text-[13px] font-medium text-error underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
                  >
                    Quitar
                  </button>
                </div>
                <PrereqGroupEditor
                  group={child}
                  onChange={(g) => setChild(i, g)}
                  automationOptions={automationOptions}
                  depth={depth + 1}
                />
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={addCondition}
          className="w-fit cursor-pointer rounded-full border border-haze/30 px-4 py-1.5 text-[13px] font-medium text-frost transition-colors hover:border-mint hover:text-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
        >
          + Condición
        </button>
        <button
          type="button"
          onClick={addGroup}
          className="w-fit cursor-pointer rounded-full border border-haze/30 px-4 py-1.5 text-[13px] font-medium text-frost transition-colors hover:border-mint hover:text-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
        >
          + Subgrupo
        </button>
      </div>
    </div>
  );
}

function ParamSchemaEditor({
  params,
  onChange,
}: {
  params: AutomationParam[];
  onChange: (next: AutomationParam[]) => void;
}) {
  const update = (i: number, patch: Partial<AutomationParam>) =>
    onChange(params.map((p, idx) => (idx === i ? { ...p, ...patch } : p)));
  const remove = (i: number) => onChange(params.filter((_, idx) => idx !== i));
  const add = () =>
    onChange([
      ...params,
      { key: `campo_${params.length + 1}`, label: "", type: "text", required: false },
    ]);

  return (
    <div className="flex flex-col gap-3">
      {params.length === 0 && (
        <p className="text-[13px] text-haze/60">Sin parámetros (esta automatización no requiere datos).</p>
      )}
      {params.map((p, i) => (
        <div key={i} className="border border-haze/20 p-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] text-haze">Clave</span>
              <input value={p.key} onChange={(e) => update(i, { key: e.target.value })} className={input} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] text-haze">Etiqueta</span>
              <input value={p.label} onChange={(e) => update(i, { label: e.target.value })} className={input} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] text-haze">Tipo</span>
              <select
                value={p.type}
                onChange={(e) => {
                  const type = e.target.value as AutomationParam["type"];
                  update(i, {
                    type,
                    options: type === "select" ? p.options ?? [] : undefined,
                    defaultValue: type === "select" ? p.options?.[0] ?? "" : p.defaultValue,
                  });
                }}
                className={input}
              >
                <option value="text">Texto</option>
                <option value="date">Fecha</option>
                <option value="select">Lista (select)</option>
              </select>
            </label>
            <label className="flex items-center gap-2 pt-5 text-[13px] text-frost">
              <input type="checkbox" checked={p.required} onChange={(e) => update(i, { required: e.target.checked })} className="h-4 w-4 accent-mint" />
              Obligatorio
            </label>
            {p.type !== "select" ? (
              <>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-haze">Valor por defecto (opcional)</span>
                  <input value={p.defaultValue ?? ""} onChange={(e) => update(i, { defaultValue: e.target.value || undefined })} className={input} />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-haze">Placeholder (opcional)</span>
                  <input value={p.placeholder ?? ""} onChange={(e) => update(i, { placeholder: e.target.value || undefined })} className={input} />
                </label>
              </>
            ) : (
              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className="text-[12px] text-haze">Opciones (separadas por coma)</span>
                <input
                  value={(p.options ?? []).join(", ")}
                  onChange={(e) =>
                    update(i, { options: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })
                  }
                  className={input}
                  placeholder="Clientes, Prospectos, Suscriptores"
                />
              </label>
            )}
          </div>
          <button type="button" onClick={() => remove(i)} className="mt-3 cursor-pointer text-[13px] font-medium text-error underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint">
            Quitar
          </button>
        </div>
      ))}
      <button type="button" onClick={add} className="w-fit cursor-pointer rounded-full border border-haze/30 px-4 py-1.5 text-[13px] font-medium text-frost transition-colors hover:border-mint hover:text-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint">
        + Añadir parámetro
      </button>
    </div>
  );
}

const EVENT_LABEL_UI: Record<NotificationEvent, string> = {
  success: "Exitosa",
  error: "Con error",
  timeout: "Timeout",
  skipped: "Omitida",
};
const CHANNEL_LABEL_UI: Record<NotificationChannel, string> = {
  email: "Email",
  slack: "Slack",
  webhook: "Webhook",
};

function NotificationsEditor({
  notifications,
  onChange,
  automationId,
}: {
  notifications: NotificationRule[];
  onChange: (next: NotificationRule[]) => void;
  automationId: string;
}) {
  const update = (i: number, patch: Partial<NotificationRule>) =>
    onChange(notifications.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  const remove = (i: number) => onChange(notifications.filter((_, idx) => idx !== i));
  const add = () =>
    onChange([
      ...notifications,
      { event: "error", channel: "email", target: "", enabled: true },
    ]);

  const [testing, setTesting] = useState<number | null>(null);
  const [testResult, setTestResult] = useState<Record<number, string>>({});

  const test = async (i: number) => {
    setTesting(i);
    setTestResult((p) => ({ ...p, [i]: "" }));
    try {
      const res = await fetch(`/api/automations/${automationId}/notifications/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rule: notifications[i] }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        delivery?: { status: string; detail?: string };
      };
      if (!res.ok) {
        setTestResult((p) => ({ ...p, [i]: data.error ?? "No se pudo probar." }));
      } else if (data.delivery) {
        setTestResult((p) => ({
          ...p,
          [i]: `Resultado: ${data.delivery!.status}${
            data.delivery!.detail ? " · " + data.delivery!.detail : ""
          }`,
        }));
      } else {
        setTestResult((p) => ({ ...p, [i]: "Sin envío." }));
      }
    } catch {
      setTestResult((p) => ({ ...p, [i]: "Error de red." }));
    }
    setTesting(null);
  };

  return (
    <div className="flex flex-col gap-3">
      {notifications.length === 0 && (
        <p className="text-[13px] text-haze/60">Sin notificaciones configuradas.</p>
      )}
      {notifications.map((r, i) => {
        const targetType = r.channel === "email" ? "email" : "url";
        return (
          <div key={i} className="border border-haze/20 p-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                <span className="text-[12px] text-haze">Evento</span>
                <select
                  aria-label={`Evento de la notificación ${i + 1}`}
                  value={r.event}
                  onChange={(e) => update(i, { event: e.target.value as NotificationEvent })}
                  className={input}
                >
                  {NOTIFICATION_EVENTS.map((ev) => (
                    <option key={ev} value={ev}>
                      {EVENT_LABEL_UI[ev]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] text-haze">Canal</span>
                <select
                  aria-label={`Canal de la notificación ${i + 1}`}
                  value={r.channel}
                  onChange={(e) =>
                    update(i, { channel: e.target.value as NotificationChannel })
                  }
                  className={input}
                >
                  {NOTIFICATION_CHANNELS.map((ch) => (
                    <option key={ch} value={ch}>
                      {CHANNEL_LABEL_UI[ch]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className="text-[12px] text-haze">
                  {r.channel === "email"
                    ? "Correo destinatario"
                    : r.channel === "slack"
                      ? "URL del webhook de Slack"
                      : "URL del webhook"}
                </span>
                <input
                  type={targetType}
                  aria-label={`Destinatario de la notificación ${i + 1}`}
                  value={r.target}
                  onChange={(e) => update(i, { target: e.target.value })}
                  className={input}
                  placeholder={
                    r.channel === "email"
                      ? "equipo@empresa.com"
                      : "https://hooks.slack.com/services/…"
                  }
                />
              </label>
              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className="text-[12px] text-haze">
                  Plantilla (opcional) — variables: {"{{name}} {{status}} {{duration}} {{reason}}"}
                </span>
                <input
                  value={r.template ?? ""}
                  onChange={(e) => update(i, { template: e.target.value || undefined })}
                  className={input}
                  placeholder="Ej.: {{name}} terminó con estado {{status}} en {{duration}}s."
                />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-[13px] text-frost">
                <input
                  type="checkbox"
                  checked={r.enabled !== false}
                  onChange={(e) => update(i, { enabled: e.target.checked })}
                  className="h-4 w-4 accent-mint"
                />
                Activa
              </label>
              <button
                type="button"
                onClick={() => void test(i)}
                disabled={testing === i || !r.target.trim()}
                className="cursor-pointer rounded-full border border-haze/30 px-3 py-1 text-[13px] font-medium text-frost transition-colors hover:border-mint hover:text-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint disabled:cursor-not-allowed disabled:opacity-50"
              >
                {testing === i ? "Probando…" : "Probar"}
              </button>
              <button
                type="button"
                onClick={() => remove(i)}
                className="cursor-pointer text-[13px] font-medium text-error underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
              >
                Quitar
              </button>
              {testResult[i] && (
                <span role="status" className="text-[12px] text-haze">
                  {testResult[i]}
                </span>
              )}
            </div>
          </div>
        );
      })}
      <button
        type="button"
        onClick={add}
        className="w-fit cursor-pointer rounded-full border border-haze/30 px-4 py-1.5 text-[13px] font-medium text-frost transition-colors hover:border-mint hover:text-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
      >
        + Añadir notificación
      </button>
      <p className="text-[12px] text-haze/50">
        Email/Slack se envían si hay destino real; el correo requiere configurar
        <code className="mx-1 text-haze">PORTAL_MAIL_WEBHOOK</code>. Si no, queda registrado como simulado.
      </p>
    </div>
  );
}

function ConfigInner() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const searchParams = useSearchParams();
  // A dónde volver tras guardar: la pantalla de origen (catálogo o control)
  const backTo = searchParams?.get("from") === "control" ? "/control" : "/dashboard";

  const [session, setSession] = useState<SessionUser | null>(null);
  const [checked, setChecked] = useState(false);
  const [data, setData] = useState<AutomationsResponse | null>(null);
  const [allAutos, setAllAutos] = useState<{ id: string; name: string }[]>([]);
  const [loadError, setLoadError] = useState(false);

  // Form state
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [enabled, setEnabled] = useState(true);
  const [scheduleType, setScheduleType] = useState<"manual" | "recurring" | "interval">("manual");
  const [frequency, setFrequency] = useState<Frequency>("daily");
  const [timesText, setTimesText] = useState("08:00");
  const [catchUpPolicy, setCatchUpPolicy] = useState<CatchUpPolicy>("skip");
  const [graceMinutes, setGraceMinutes] = useState<number | "">("");
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([]);
  const [dayOfMonth, setDayOfMonth] = useState(1);
  const [everyMinutes, setEveryMinutes] = useState(30);
  const [validFrom, setValidFrom] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [prerequisites, setPrerequisites] = useState<Prerequisite[]>([]);
  const [prereqMode, setPrereqMode] = useState<PrerequisiteMode>("all");
  const [prereqAdvanced, setPrereqAdvanced] = useState(false);
  const [prereqTree, setPrereqTree] = useState<PrereqGroupNodeUI>({
    kind: "group",
    mode: "all",
    children: [],
  });
  const [paramSchema, setParamSchema] = useState<AutomationParam[]>([]);
  const [maxRetries, setMaxRetries] = useState(0);
  const [backoff, setBackoff] = useState<BackoffKind>("none");
  const [retryDelaySec, setRetryDelaySec] = useState(30);
  const [retryWindowSec, setRetryWindowSec] = useState<number | "">("");
  const [timeoutSec, setTimeoutSec] = useState<number | "">("");
  const [maxConcurrent, setMaxConcurrent] = useState<number | "">("");
  const [maxPerDay, setMaxPerDay] = useState<number | "">("");
  const [onOverflow, setOnOverflow] = useState<"reject" | "queue">("reject");
  const [failureAction, setFailureAction] = useState<FailureAction>("none");
  const [compensationId, setCompensationId] = useState("");
  const [failureChannel, setFailureChannel] = useState<NotificationChannel>("email");
  const [failureTarget, setFailureTarget] = useState("");
  const [notifications, setNotifications] = useState<NotificationRule[]>([]);
  const [workflowId, setWorkflowId] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [n8nTesting, setN8nTesting] = useState(false);
  const [n8nTest, setN8nTest] = useState("");
  const [versions, setVersions] = useState<
    { id: number; author: string; summary: string; createdAt: string }[]
  >([]);
  const [permCustom, setPermCustom] = useState(false);
  const [permMatrix, setPermMatrix] = useState<PermMatrix>(DEFAULT_MATRIX);
  const [assignees, setAssignees] = useState<Set<number>>(new Set());

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [executing, setExecuting] = useState(false);
  const [runMsg, setRunMsg] = useState("");

  const apply = useCallback((d: AutomationsResponse) => {
    setData(d);
    setName(d.config.name);
    setDescription(d.config.description);
    setCategory(d.config.category);
    setEnabled(d.config.enabled);
    const s = d.config.schedule;
    setValidFrom(s.type !== "manual" ? s.validFrom ?? "" : "");
    setValidUntil(s.type !== "manual" ? s.validUntil ?? "" : "");
    if (s.type === "interval") {
      setScheduleType("interval");
      setEveryMinutes(s.everyMinutes);
    } else if (s.type === "recurring") {
      setScheduleType("recurring");
      setFrequency(s.frequency);
      const times = s.times && s.times.length > 0 ? s.times : [s.atTime];
      setTimesText(times.join(", "));
      setCatchUpPolicy(s.catchUp?.policy ?? "skip");
      setGraceMinutes(s.catchUp?.graceMinutes ?? "");
      setDaysOfWeek(s.daysOfWeek ?? []);
      setDayOfMonth(s.dayOfMonth ?? 1);
    } else {
      setScheduleType("manual");
    }
    setPrerequisites(d.config.prerequisites ?? []);
    setPrereqMode(d.config.prerequisiteMode ?? "all");
    const tree = d.config.prerequisiteTree;
    if (tree) {
      setPrereqAdvanced(true);
      setPrereqTree(
        tree.kind === "group" ? tree : { kind: "group", mode: "all", children: [tree] },
      );
    } else {
      setPrereqAdvanced(false);
      setPrereqTree({
        kind: "group",
        mode: d.config.prerequisiteMode ?? "all",
        children: (d.config.prerequisites ?? []).map((c) => ({ kind: "condition", condition: c })),
      });
    }
    setParamSchema(d.config.params ?? []);
    const pol = normalizeExecutionPolicy(d.config.executionPolicy);
    setMaxRetries(pol.maxRetries);
    setBackoff(pol.backoff);
    setRetryDelaySec(pol.retryDelaySec);
    setRetryWindowSec(pol.retryWindowSec ?? "");
    setTimeoutSec(pol.timeoutSec ?? "");
    setMaxConcurrent(pol.maxConcurrent ?? "");
    setMaxPerDay(pol.maxPerDay ?? "");
    setOnOverflow(pol.onOverflow ?? "reject");
    const of = d.config.onFailure;
    setFailureAction(of?.action ?? "none");
    setCompensationId(of?.compensationAutomationId ?? "");
    setFailureChannel(of?.channel ?? "email");
    setFailureTarget(of?.target ?? "");
    setNotifications(d.config.notifications ?? []);
    setWorkflowId(d.n8n.workflowId ?? "");
    setWebhookUrl(d.n8n.webhookUrl ?? "");
    setPermCustom(d.permissions?.custom ?? false);
    setPermMatrix(d.permissions?.matrix ?? DEFAULT_MATRIX);
    setAssignees(new Set(d.assignees));
  }, []);

  useEffect(() => {
    let ignore = false;
    me().then((user) => {
      if (ignore) return;
      if (user) {
        setSession(user);
        setChecked(true);
      } else router.replace("/login");
    });
    return () => {
      ignore = true;
    };
  }, [router]);

  const load = useCallback(async () => {
    if (!id) return;
    setLoadError(false);
    try {
      const [rCfg, rList, rVer] = await Promise.all([
        fetch(`/api/automations/${id}/config`, { cache: "no-store" }),
        fetch("/api/automations", { cache: "no-store" }),
        fetch(`/api/automations/${id}/versions`, { cache: "no-store" }),
      ]);
      if (!rCfg.ok) {
        setLoadError(true);
        return;
      }
      const cfg = (await rCfg.json()) as AutomationsResponse;
      apply(cfg);
      if (rList.ok) {
        const l = (await rList.json()) as { automations?: AutomationView[] };
        setAllAutos((l.automations ?? []).map((a) => ({ id: a.id, name: a.name })));
      }
      if (rVer.ok) {
        const v = (await rVer.json()) as {
          versions?: { id: number; author: string; summary: string; createdAt: string }[];
        };
        setVersions(v.versions ?? []);
      }
    } catch {
      setLoadError(true);
    }
  }, [id, apply]);

  useEffect(() => {
    if (checked && session) void load();
  }, [checked, session, load]);

  const buildSchedule = (): Schedule => {
    const validity = {
      ...(validFrom ? { validFrom } : {}),
      ...(validUntil ? { validUntil } : {}),
    };
    if (scheduleType === "manual") return { type: "manual" };
    if (scheduleType === "interval") return { type: "interval", everyMinutes, ...validity };
    const parsedTimes = timesText
      .split(",")
      .map((t) => t.trim())
      .filter((t) => /^\d{2}:\d{2}$/.test(t));
    const effTimes = parsedTimes.length > 0 ? parsedTimes : ["08:00"];
    return {
      type: "recurring",
      frequency,
      atTime: effTimes[0],
      times: effTimes,
      ...(frequency === "weekly" ? { daysOfWeek } : {}),
      ...(frequency === "monthly" ? { dayOfMonth } : {}),
      ...validity,
      catchUp: {
        policy: catchUpPolicy,
        ...(graceMinutes === "" ? {} : { graceMinutes: Number(graceMinutes) }),
      },
    };
  };

  const buildExecutionPolicy = (): ExecutionPolicy => ({
    maxRetries,
    backoff,
    retryDelaySec: backoff === "none" ? 0 : Math.max(0, retryDelaySec),
    retryWindowSec:
      retryWindowSec === "" ? undefined : Math.max(0, Number(retryWindowSec)),
    timeoutSec: timeoutSec === "" ? undefined : Math.max(1, Number(timeoutSec)),
    maxConcurrent: maxConcurrent === "" ? undefined : Math.max(1, Number(maxConcurrent)),
    maxPerDay: maxPerDay === "" ? undefined : Math.max(1, Number(maxPerDay)),
    onOverflow,
  });

  const buildFailurePolicy = (): FailurePolicy => {
    switch (failureAction) {
      case "compensate":
        return { action: "compensate", compensationAutomationId: compensationId.trim() || undefined };
      case "notify":
        return {
          action: "notify",
          channel: failureChannel,
          target: failureTarget.trim() || undefined,
        };
      case "disable":
        return { action: "disable" };
      default:
        return { action: "none" };
    }
  };

  const save = async () => {
    if (!id) return;
    setSaving(true);
    setNotice("");
    try {
      const res = await fetch(`/api/automations/${id}/config`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          description,
          category,
          enabled,
          schedule: buildSchedule(),
          ...(prereqAdvanced
            ? {
                prerequisites: flattenPrerequisiteTree(prereqTree),
                prerequisiteMode: prereqTree.mode,
                prerequisiteTree: prereqTree,
              }
            : { prerequisites, prerequisiteMode: prereqMode, prerequisiteTree: null }),
          params: paramSchema,
          executionPolicy: buildExecutionPolicy(),
          onFailure: buildFailurePolicy(),
          notifications,
          n8n: {
            workflowId: workflowId.trim() || undefined,
            webhookUrl: webhookUrl.trim() || undefined,
          },
        }),
      });
      if (!res.ok) {
        const e = (await res.json().catch(() => ({}))) as {
          error?: string;
          details?: string[];
        };
        setNotice(
          e.details && e.details.length
            ? `${e.error ?? "Configuración inválida"}: ${e.details.join(" ")}`
            : e.error ?? "No se pudo guardar.",
        );
        setSaving(false);
        return;
      }
      await fetch(`/api/automations/${id}/assignees`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userIds: [...assignees] }),
      });
      // Volver a la pantalla anterior con los cambios ya persistidos
      window.location.assign(backTo);
      return;
    } catch {
      setNotice("No se pudo guardar (error de red).");
    }
    setSaving(false);
  };

  const testN8n = async () => {
    if (!id) return;
    setN8nTesting(true);
    setN8nTest("");
    try {
      const res = await fetch(`/api/automations/${id}/n8n/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workflowId: workflowId.trim() || undefined,
          webhookUrl: webhookUrl.trim() || undefined,
        }),
      });
      const d = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        mode?: string;
        detail?: string;
        error?: string;
      };
      if (!res.ok) setN8nTest(d.error ?? "No se pudo probar.");
      else setN8nTest(`${d.ok ? "✓" : "✗"} ${d.detail ?? d.mode ?? ""}`);
    } catch {
      setN8nTest("Error de red.");
    }
    setN8nTesting(false);
  };

  const restoreVersion = async (vid: number) => {
    if (!id) return;
    setSaving(true);
    setNotice("");
    try {
      const res = await fetch(`/api/automations/${id}/versions/${vid}/restore`, {
        method: "POST",
      });
      if (!res.ok) {
        const e = (await res.json().catch(() => ({}))) as { error?: string; details?: string[] };
        setNotice(
          e.details?.length ? `${e.error ?? "Error"}: ${e.details.join(" ")}` : e.error ?? "No se pudo restaurar.",
        );
        setSaving(false);
        return;
      }
      await load();
      setNotice(`Versión #${vid} restaurada.`);
    } catch {
      setNotice("Error de red al restaurar.");
    }
    setSaving(false);
  };

  const setRolePerm = (role: Role, patch: Partial<RolePerm>) =>
    setPermMatrix((prev) => ({ ...prev, [role]: { ...prev[role], ...patch } }));

  const savePermissions = async () => {
    if (!id) return;
    setSaving(true);
    setNotice("");
    try {
      const res = await fetch(`/api/automations/${id}/permissions`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ custom: permCustom, matrix: permMatrix }),
      });
      if (!res.ok) {
        const e = (await res.json().catch(() => ({}))) as { error?: string };
        setNotice(e.error ?? "No se pudieron guardar los permisos.");
        setSaving(false);
        return;
      }
      const d = (await res.json()) as { permissions?: { custom: boolean; matrix: PermMatrix } };
      if (d.permissions) {
        setPermCustom(d.permissions.custom);
        setPermMatrix(d.permissions.matrix);
      }
      setNotice("Permisos actualizados.");
    } catch {
      setNotice("Error de red al guardar permisos.");
    }
    setSaving(false);
  };

  const execute = async () => {
    if (!id) return;
    setExecuting(true);
    setRunMsg("");
    try {
      const res = await fetch(`/api/automations/${id}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ params: {} }),
      });
      const r = (await res.json().catch(() => ({}))) as {
        status?: string;
        message?: string;
        skipReason?: string;
        error?: string;
      };
      if (!res.ok) setRunMsg(r.error ?? "No se pudo ejecutar.");
      else if (r.status === "success") setRunMsg("✓ Ejecutada correctamente.");
      else if (r.status === "error" || r.status === "timeout")
        setRunMsg(`✗ ${r.message ?? "La ejecución falló."}`);
      else setRunMsg(`⊘ No ejecutada: ${r.skipReason ?? r.message ?? "prerrequisito"}`);
    } catch {
      setRunMsg("Error de red al ejecutar.");
    }
    setExecuting(false);
  };

  const handleLogout = async () => {
    await logout();
    router.replace("/login");
  };

  if (!checked || !session) {
    return (
      <main className="grid min-h-dvh flex-1 place-items-center">
        <LoaderCircle className="h-6 w-6 animate-spin text-haze" aria-label="Cargando" />
      </main>
    );
  }

  const readOnly =
    data?.canEdit !== undefined ? !data.canEdit : session.role !== "coordinador";

  return (
    <div className="flex min-h-dvh flex-1 flex-col">
      <header className="sticky top-0 z-10 border-b border-haze/10 bg-obsidian/85 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center justify-between px-6">
          <Logo className="text-[16px]" />
          <div className="flex items-center gap-5">
            <Link href="/dashboard" className="cursor-pointer text-[14px] font-medium text-haze underline-offset-4 hover:text-frost hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint">
              <span aria-hidden="true">↖ </span>Catálogo
            </Link>
            <Link href="/control" className="cursor-pointer text-[14px] font-medium text-haze underline-offset-4 hover:text-frost hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint">
              Control
            </Link>
            <span className="hidden items-center gap-2 text-[13px] text-haze md:flex">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-mint" />
              {session.name} · {ROLE_LABEL[session.role]}
            </span>
            <button type="button" onClick={handleLogout} className="cursor-pointer rounded-full border border-haze/30 px-4 py-1.5 text-[14px] font-medium text-frost underline-offset-4 hover:border-haze/60 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint">
              Salir
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1000px] flex-1 px-6 pb-24 pt-14">
        <div aria-hidden="true" className="mb-7 h-[3px] w-10 bg-mint" />

        {loadError && (
          <div role="alert" className="border border-white/[0.12] bg-pureblack px-6 py-10">
            <p className="text-[15px] font-medium text-frost"><span aria-hidden="true">✗ </span>No se pudo cargar la configuración</p>
            <button type="button" onClick={() => void load()} className="mt-4 cursor-pointer rounded-full bg-frost px-5 py-2 text-[14px] font-medium text-obsidian hover:bg-haze">Reintentar</button>
          </div>
        )}

        {!loadError && !data && (
          <p role="status" className="flex items-center gap-3 text-[14px] text-haze">
            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />Cargando…
          </p>
        )}

        {data && (
          <>
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                <GeometricIcon icon={data.config.icon} className="h-12 w-12 shrink-0 text-frost" />
                <div>
                  <p className="text-[12px] uppercase tracking-[0.08em] text-haze/60">
                    {readOnly ? "Configuración (solo lectura)" : "Configurar automatización"}
                  </p>
                  <h1 className="text-[clamp(28px,4vw,42px)] font-medium leading-tight tracking-[-0.03em] text-frost">{name || data.config.name}</h1>
                </div>
              </div>
              <span className={`rounded-full px-3 py-1 text-[12px] font-medium ${enabled ? "bg-mint text-obsidian" : "border border-haze/40 text-haze"}`}>
                {enabled ? "Activa" : "Inactiva"}
              </span>
            </div>

            {/* Estado + n8n */}
            <fieldset disabled={readOnly} className="m-0 min-w-0 border-0 p-0">
            <section className="mt-10 border-t border-haze/15 pt-8">
              <label className="flex cursor-pointer items-center gap-3 text-[15px] text-frost">
                <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="h-5 w-5 accent-mint" />
                Automatización activa <span className="text-[13px] text-haze/60">(el scheduler la ignora si está inactiva)</span>
              </label>
            </section>

            {/* Vínculo con n8n (HU-H1) */}
            <section className="mt-8 border-t border-haze/15 pt-8">
              <h2 className="mb-1 text-[18px] font-medium text-frost">Vínculo con n8n</h2>
              <p className="mb-4 text-[13px] text-haze/60">
                Elige qué workflow ejecuta esta automatización. Solo se vincula; no se edita el
                contenido del workflow.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-medium text-haze">Workflow ID (opcional)</span>
                  <input
                    value={workflowId}
                    onChange={(e) => setWorkflowId(e.target.value)}
                    className={input}
                    placeholder="Ej.: 42"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-medium text-haze">Webhook URL</span>
                  <input
                    type="url"
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    className={input}
                    placeholder="https://…/webhook/…"
                  />
                </label>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void testN8n()}
                  disabled={n8nTesting}
                  className="cursor-pointer rounded-full border border-haze/30 px-4 py-1.5 text-[13px] font-medium text-frost transition-colors hover:border-mint hover:text-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {n8nTesting ? "Probando…" : "Probar conexión"}
                </button>
                {n8nTest && (
                  <span role="status" className="text-[12px] text-haze">
                    {n8nTest}
                  </span>
                )}
              </div>
            </section>

            {/* Identidad */}
            <section className="mt-8 border-t border-haze/15 pt-8">
              <h2 className="mb-4 text-[18px] font-medium text-frost">Identidad</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-medium text-haze">Nombre</span>
                  <input value={name} onChange={(e) => setName(e.target.value)} className={input} />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-medium text-haze">Categoría</span>
                  <select value={category} onChange={(e) => setCategory(e.target.value)} className={input}>
                    {[...new Set([category, ...CATEGORIES])].map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1.5 sm:col-span-2">
                  <span className="text-[13px] font-medium text-haze">Descripción</span>
                  <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className={input} />
                </label>
              </div>
            </section>

            {/* Periodicidad */}
            <section className="mt-8 border-t border-haze/15 pt-8">
              <h2 className="mb-4 text-[18px] font-medium text-frost">Periodicidad</h2>
              <div className="flex flex-wrap items-center gap-3">
                <div role="group" aria-label="Tipo de ejecución" className="inline-flex border border-haze/30 p-0.5">
                  {(["manual", "interval", "recurring"] as const).map((t) => (
                    <button key={t} type="button" aria-pressed={scheduleType === t} onClick={() => setScheduleType(t)}
                      className={`cursor-pointer px-4 py-1.5 text-[13px] font-medium ${scheduleType === t ? "bg-frost text-obsidian" : "text-haze hover:text-frost"}`}>
                      {t === "manual" ? "Manual" : t === "interval" ? "Intervalo" : "Recurrente"}
                    </button>
                  ))}
                </div>
                {scheduleType === "recurring" && (
                  <>
                    <select aria-label="Frecuencia" value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)} className={`${input} w-auto`}>
                      <option value="daily">Diario</option>
                      <option value="weekly">Semanal</option>
                      <option value="monthly">Mensual</option>
                    </select>
                    <label className="flex flex-col gap-1 text-[13px] text-haze">
                      Horas (HH:MM, separadas por coma)
                      <input
                        value={timesText}
                        onChange={(e) => setTimesText(e.target.value)}
                        className={`${input} w-56`}
                        placeholder="08:00, 13:00, 18:00"
                      />
                    </label>
                    {frequency === "monthly" && (
                      <label className="flex items-center gap-2 text-[13px] text-haze">
                        Día del mes
                        <input type="number" min={1} max={31} value={dayOfMonth} onChange={(e) => setDayOfMonth(Math.min(31, Math.max(1, Number(e.target.value))))} className={`${input} w-24`} />
                      </label>
                    )}
                  </>
                )}
                {scheduleType === "interval" && (
                  <label className="flex items-center gap-2 text-[13px] text-haze">
                    Cada
                    <input type="number" min={1} value={everyMinutes} onChange={(e) => setEveryMinutes(Math.max(1, Number(e.target.value)))} className={`${input} w-24`} />
                    minutos
                  </label>
                )}
              </div>
              {scheduleType !== "manual" && (
                <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px] text-haze">
                  <span>Vigencia (opcional):</span>
                  <label className="flex items-center gap-2">
                    Desde
                    <input type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} className={`${input} w-40`} />
                  </label>
                  <label className="flex items-center gap-2">
                    Hasta
                    <input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} className={`${input} w-40`} />
                  </label>
                </div>
              )}
              {scheduleType === "recurring" && frequency === "weekly" && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {WEEKDAYS_ES.map((d, idx) => {
                    const on = daysOfWeek.includes(idx);
                    return (
                      <button key={d} type="button" aria-pressed={on}
                        onClick={() => setDaysOfWeek((prev) => (prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]))}
                        className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-[13px] font-medium ${on ? "border-transparent bg-mint text-obsidian" : "border-haze/30 text-haze hover:text-frost"}`}>
                        {d}
                      </button>
                    );
                  })}
                </div>
              )}
              {scheduleType === "recurring" && (
                <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px] text-haze">
                  <label className="flex items-center gap-2">
                    Ejecuciones perdidas
                    <select
                      aria-label="Política de ejecuciones perdidas"
                      value={catchUpPolicy}
                      onChange={(e) => setCatchUpPolicy(e.target.value as CatchUpPolicy)}
                      className={`${input} w-auto`}
                    >
                      <option value="skip">Descartar</option>
                      <option value="run-once">Ejecutar una vez</option>
                      <option value="catch-up">Recuperar todas</option>
                    </select>
                  </label>
                  <label className="flex items-center gap-2">
                    Gracia (min)
                    <input
                      type="number"
                      min={0}
                      value={graceMinutes}
                      onChange={(e) =>
                        setGraceMinutes(
                          e.target.value === "" ? "" : Math.max(0, Number(e.target.value)),
                        )
                      }
                      placeholder="—"
                      className={`${input} w-24`}
                    />
                  </label>
                </div>
              )}
            </section>

            {/* Prerrequisitos */}
            <section className="mt-8 border-t border-haze/15 pt-8">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-[18px] font-medium text-frost">Prerrequisitos</h2>
                <label className="flex cursor-pointer items-center gap-2 text-[13px] text-frost">
                  <input
                    type="checkbox"
                    checked={prereqAdvanced}
                    onChange={(e) => setPrereqAdvanced(e.target.checked)}
                    className="h-4 w-4 accent-mint"
                  />
                  Grupos AND/OR anidados
                </label>
              </div>
              {prereqAdvanced ? (
                <PrereqGroupEditor
                  group={prereqTree}
                  onChange={setPrereqTree}
                  automationOptions={allAutos.filter((a) => a.id !== id)}
                />
              ) : (
                <>
                  <div className="mb-3 flex items-center gap-2 text-[13px] text-haze">
                    Combinación
                    <select
                      value={prereqMode}
                      onChange={(e) => setPrereqMode(e.target.value as PrerequisiteMode)}
                      className={`${input} w-auto`}
                    >
                      <option value="all">Todas deben cumplirse</option>
                      <option value="any">Basta una</option>
                    </select>
                  </div>
                  <PrerequisiteEditor
                    prerequisites={prerequisites}
                    onChange={setPrerequisites}
                    automationOptions={allAutos.filter((a) => a.id !== id)}
                  />
                </>
              )}
            </section>

            {/* Política de ejecución (reintentos / timeout) — HU-F1 / HU-F2 */}
            <section className="mt-8 border-t border-haze/15 pt-8">
              <h2 className="mb-1 text-[18px] font-medium text-frost">Política de ejecución</h2>
              <p className="mb-4 text-[13px] text-haze/60">
                Reintentos automáticos ante errores y tiempo máximo por intento.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-medium text-haze">Reintentos ante error</span>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={maxRetries}
                    onChange={(e) =>
                      setMaxRetries(Math.min(10, Math.max(0, Math.trunc(Number(e.target.value) || 0))))
                    }
                    className={input}
                  />
                  <span className="text-[12px] text-haze/50">0 = sin reintentos (máx. 10).</span>
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-medium text-haze">Espera entre reintentos</span>
                  <select
                    value={backoff}
                    onChange={(e) => setBackoff(e.target.value as BackoffKind)}
                    disabled={maxRetries === 0}
                    className={`${input} disabled:opacity-50`}
                  >
                    <option value="none">Sin espera</option>
                    <option value="linear">Lineal</option>
                    <option value="exponential">Exponencial</option>
                  </select>
                </label>

                {maxRetries > 0 && backoff !== "none" && (
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[13px] font-medium text-haze">Espera base (segundos)</span>
                    <input
                      type="number"
                      min={0}
                      value={retryDelaySec}
                      onChange={(e) => setRetryDelaySec(Math.max(0, Number(e.target.value) || 0))}
                      className={input}
                    />
                    <span className="text-[12px] text-haze/50">
                      Lineal: base·n · Exponencial: base·2ⁿ.
                    </span>
                  </label>
                )}

                {maxRetries > 0 && (
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[13px] font-medium text-haze">
                      Ventana de reintentos (s, opcional)
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={retryWindowSec}
                      onChange={(e) =>
                        setRetryWindowSec(
                          e.target.value === "" ? "" : Math.max(0, Number(e.target.value)),
                        )
                      }
                      placeholder="Sin límite"
                      className={input}
                    />
                  </label>
                )}

                <label className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-medium text-haze">
                    Timeout por intento (s, opcional)
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={3600}
                    value={timeoutSec}
                    onChange={(e) =>
                      setTimeoutSec(
                        e.target.value === "" ? "" : Math.max(1, Number(e.target.value)),
                      )
                    }
                    placeholder="Sin límite"
                    className={input}
                  />
                  <span className="text-[12px] text-haze/50">
                    Al excederlo, el intento se marca como timeout.
                  </span>
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-medium text-haze">
                    Máx. ejecuciones simultáneas (opcional)
                  </span>
                  <input
                    type="number"
                    min={1}
                    value={maxConcurrent}
                    onChange={(e) =>
                      setMaxConcurrent(
                        e.target.value === "" ? "" : Math.max(1, Math.trunc(Number(e.target.value))),
                      )
                    }
                    placeholder="Sin límite"
                    className={input}
                  />
                  <span className="text-[12px] text-haze/50">
                    Si se alcanza, la ejecución se omite o espera según la política.
                  </span>
                </label>

                {maxConcurrent !== "" && (
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[13px] font-medium text-haze">Si está ocupado</span>
                    <select
                      value={onOverflow}
                      onChange={(e) => setOnOverflow(e.target.value as "reject" | "queue")}
                      className={input}
                    >
                      <option value="reject">Omitir la ejecución</option>
                      <option value="queue">Esperar turno</option>
                    </select>
                  </label>
                )}

                <label className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-medium text-haze">
                    Máx. ejecuciones por día (opcional)
                  </span>
                  <input
                    type="number"
                    min={1}
                    value={maxPerDay}
                    onChange={(e) =>
                      setMaxPerDay(
                        e.target.value === "" ? "" : Math.max(1, Math.trunc(Number(e.target.value))),
                      )
                    }
                    placeholder="Sin límite"
                    className={input}
                  />
                  <span className="text-[12px] text-haze/50">
                    Tope de ejecuciones de esta automatización en el día.
                  </span>
                </label>
              </div>
            </section>

            {/* Acción ante fallo (HU-F4) */}
            <section className="mt-8 border-t border-haze/15 pt-8">
              <h2 className="mb-1 text-[18px] font-medium text-frost">Acción ante fallo</h2>
              <p className="mb-4 text-[13px] text-haze/60">
                Qué hacer cuando una ejecución termina con error o timeout (además de los reintentos).
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-medium text-haze">Acción</span>
                  <select
                    value={failureAction}
                    onChange={(e) => setFailureAction(e.target.value as FailureAction)}
                    className={input}
                  >
                    <option value="none">Nada</option>
                    <option value="notify">Notificar</option>
                    <option value="disable">Desactivar la automatización</option>
                    <option value="compensate">Ejecutar una compensación</option>
                  </select>
                </label>

                {failureAction === "compensate" && (
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[13px] font-medium text-haze">Automatización de compensación</span>
                    <select
                      value={compensationId}
                      onChange={(e) => setCompensationId(e.target.value)}
                      className={input}
                    >
                      <option value="">— elegir automatización —</option>
                      {allAutos.filter((a) => a.id !== id).map((a) => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                    </select>
                  </label>
                )}

                {failureAction === "notify" && (
                  <>
                    <label className="flex flex-col gap-1.5">
                      <span className="text-[13px] font-medium text-haze">Canal</span>
                      <select
                        value={failureChannel}
                        onChange={(e) => setFailureChannel(e.target.value as NotificationChannel)}
                        className={input}
                      >
                        {NOTIFICATION_CHANNELS.map((ch) => (
                          <option key={ch} value={ch}>{CHANNEL_LABEL_UI[ch]}</option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1.5 sm:col-span-2">
                      <span className="text-[13px] font-medium text-haze">Destino</span>
                      <input
                        type={failureChannel === "email" ? "email" : "url"}
                        value={failureTarget}
                        onChange={(e) => setFailureTarget(e.target.value)}
                        placeholder={failureChannel === "email" ? "equipo@empresa.com" : "https://…"}
                        className={input}
                      />
                    </label>
                  </>
                )}
              </div>
            </section>

            {/* Notificaciones (HU-G1) */}
            <section className="mt-8 border-t border-haze/15 pt-8">
              <h2 className="mb-1 text-[18px] font-medium text-frost">Notificaciones</h2>
              <p className="mb-4 text-[13px] text-haze/60">
                Avisos por evento (éxito, error, timeout u omitida). Puedes enviarlos a email,
                Slack o un webhook. Usa “Probar” para validar el destino.
              </p>
              <NotificationsEditor
                notifications={notifications}
                onChange={setNotifications}
                automationId={id ?? ""}
              />
            </section>

            {/* Permisos por automatización (HU-I1) */}
            <section className="mt-8 border-t border-haze/15 pt-8">
              <h2 className="mb-1 text-[18px] font-medium text-frost">Permisos</h2>
              <p className="mb-4 text-[13px] text-haze/60">
                Quién puede ver, ejecutar y editar esta automatización.
              </p>
              {session.role !== "coordinador" ? (
                <p className="text-[13px] text-haze/60">
                  Solo el coordinador define permisos. Se aplican las reglas por defecto.
                </p>
              ) : (
                <div className="flex flex-col gap-3">
                  <label className="flex items-center gap-2 text-[13px] text-frost">
                    <input
                      type="checkbox"
                      checked={permCustom}
                      onChange={(e) => setPermCustom(e.target.checked)}
                      className="h-4 w-4 accent-mint"
                    />
                    Personalizar permisos por rol
                  </label>
                  {permCustom ? (
                    <>
                      <p className="text-[12px] text-haze/50">
                        El coordinador siempre conserva acceso completo.
                      </p>
                      <div className="overflow-x-auto">
                        <table className="w-full text-[13px]">
                          <thead>
                            <tr className="text-left text-haze">
                              <th scope="col" className="py-1 pr-3 font-medium">Rol</th>
                              <th scope="col" className="px-2 py-1 font-medium">Ver</th>
                              <th scope="col" className="px-2 py-1 font-medium">Ejecutar</th>
                              <th scope="col" className="px-2 py-1 font-medium">Editar</th>
                            </tr>
                          </thead>
                          <tbody>
                            {PERM_ROLES.filter((r) => r !== "coordinador").map((role) => (
                              <tr key={role} className="border-t border-haze/10">
                                <td className="py-1 pr-3 text-frost">{ROLE_LABEL[role]}</td>
                                {(["view", "run", "edit"] as const).map((k) => (
                                  <td key={k} className="px-2 py-1">
                                    <input
                                      type="checkbox"
                                      aria-label={`${ROLE_LABEL[role]}: ${k}`}
                                      checked={permMatrix[role][k]}
                                      onChange={(e) =>
                                        setRolePerm(role, { [k]: e.target.checked } as Partial<RolePerm>)
                                      }
                                      className="h-4 w-4 accent-mint"
                                    />
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  ) : (
                    <p className="text-[12px] text-haze/50">
                      Por defecto: analista ve/ejecuta; operador ve/ejecuta solo sus asignadas.
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void savePermissions()}
                      disabled={saving}
                      className="w-fit cursor-pointer rounded-full border border-haze/30 px-4 py-1.5 text-[13px] font-medium text-frost transition-colors hover:border-mint hover:text-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Guardar permisos
                    </button>
                    {notice && (
                      <span role="status" className="text-[12px] text-haze">
                        {notice}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Historial de versiones (HU-J1) */}
            <section className="mt-8 border-t border-haze/15 pt-8">
              <h2 className="mb-1 text-[18px] font-medium text-frost">Historial de versiones</h2>
              <p className="mb-4 text-[13px] text-haze/60">
                Cada guardado con cambios crea una versión restaurable.
              </p>
              {versions.length === 0 ? (
                <p className="text-[13px] text-haze/60">Sin versiones todavía.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {versions.map((v) => (
                    <li
                      key={v.id}
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 border border-haze/15 px-3 py-2"
                    >
                      <span className="text-[12px] font-medium text-mint">#{v.id}</span>
                      <span className="text-[13px] text-frost">{v.author}</span>
                      <span className="text-[12px] text-haze/50">
                        {new Date(v.createdAt.replace(" ", "T") + "Z").toLocaleString()}
                      </span>
                      <span className="text-[12px] text-haze/70">{v.summary}</span>
                      <button
                        type="button"
                        onClick={() => void restoreVersion(v.id)}
                        disabled={saving}
                        className="ml-auto cursor-pointer rounded-full border border-haze/30 px-3 py-1 text-[12px] font-medium text-frost transition-colors hover:border-mint hover:text-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Restaurar
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Parámetros (formulario de ejecución) */}
            <section className="mt-8 border-t border-haze/15 pt-8">
              <h2 className="mb-1 text-[18px] font-medium text-frost">Parámetros</h2>
              <p className="mb-4 text-[13px] text-haze/60">Datos que la automatización solicita al ejecutarse. Si no requiere datos, déjalo vacío.</p>
              <ParamSchemaEditor params={paramSchema} onChange={setParamSchema} />
            </section>

            {/* Personas vinculadas */}
            <section className="mt-8 border-t border-haze/15 pt-8">
              <h2 className="mb-4 text-[18px] font-medium text-frost">Personas vinculadas</h2>
              {data.operators.length === 0 ? (
                <p className="text-[13px] text-haze/60">No hay operadores.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {data.operators.map((op) => {
                    const on = assignees.has(op.id);
                    return (
                      <button key={op.id} type="button" aria-pressed={on}
                        onClick={() => setAssignees((prev) => { const n = new Set(prev); if (n.has(op.id)) n.delete(op.id); else n.add(op.id); return n; })}
                        className={`cursor-pointer rounded-full border px-4 py-1.5 text-[13px] font-medium ${on ? "border-transparent bg-mint text-obsidian" : "border-haze/30 text-haze hover:text-frost"}`}>
                        <span aria-hidden="true">{on ? "✓ " : "+ "}</span>{op.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            </fieldset>

            {/* Acciones */}
            <section className="mt-10 flex flex-wrap items-center gap-3 border-t border-haze/15 pt-8">
              {!readOnly && (
                <>
                  <button type="button" onClick={save} disabled={saving}
                    className="cursor-pointer rounded-full bg-frost px-6 py-2.5 text-[14px] font-medium text-obsidian hover:bg-haze disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint">
                    {saving ? "Guardando…" : "Guardar cambios"}
                  </button>
                  <button type="button" onClick={execute} disabled={executing || !enabled}
                    className="cursor-pointer rounded-full border border-haze/30 px-5 py-2.5 text-[14px] font-medium text-frost hover:border-mint hover:text-mint disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint">
                    {executing ? "Ejecutando…" : "Ejecutar ahora ↗"}
                  </button>
                </>
              )}
              {readOnly && (
                <span className="text-[13px] text-haze/70">Vista de solo lectura — solo el coordinador puede editar.</span>
              )}
              <Link href={backTo} className="cursor-pointer text-[14px] font-medium text-haze underline-offset-4 hover:text-frost hover:underline">
                ← Volver
              </Link>
            </section>

            <p aria-live="polite" className="mt-4 text-[14px] text-frost">{notice}</p>
            <p aria-live="polite" className="text-[14px] text-mint">{runMsg}</p>
          </>
        )}
      </main>
    </div>
  );
}

export default function AutomationsConfigPage() {
  return (
    <Suspense
      fallback={
        <main className="grid min-h-dvh flex-1 place-items-center">
          <LoaderCircle className="h-6 w-6 animate-spin text-haze" aria-label="Cargando" />
        </main>
      }
    >
      <ConfigInner />
    </Suspense>
  );
}
