"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import type { AutomationView, LastStatus } from "@/lib/automation/types";
import { GeometricIcon } from "@/components/GeometricIcon";
import { relativeTime } from "@/lib/format";

export type RunStatus = "running" | "success" | "error" | "canceled";

export interface RunState {
  status: RunStatus;
  pct: number;
  startedAt: number;
}

export interface LastRun {
  at: number;
  status: Exclude<LastStatus, "never">;
}

/** Resumen que respondió el workflow de n8n tras la ejecución. */
export interface RunDetalle {
  estado?: string;
  cantidad?: number;
  requiere_aprobacion?: boolean;
  propuesta_id?: number;
  mensaje?: string;
}

/** Estado de la decisión del operador sobre la propuesta generada. */
export interface DecisionState {
  phase: "none" | "deciding" | "approved" | "rejected" | "error";
  message?: string;
  /** Correo del técnico asignado ("Asignar a") cuando se aprobó. */
  asignado?: string;
}

/**
 * Sugerencias para "Asignar a": técnicos de soporte que pueden recibir el
 * correo de alerta (el operador puede escribir cualquier otro correo).
 */
export const TECNICOS_SOPORTE = [
  "soportecbio@claro.com.pe",
  "perezmigl@hitss.com",
  "perezrj@hitss.com",
  "jinga.hitss@claro.com.pe",
  "lmanta.hitss@claro.com.pe",
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const EASE: [number, number, number, number] = [0.23, 0.88, 0.26, 0.92];

// Una sola tarjeta persistente que anima su propio layout:
//  - inactiva: tarjeta 1x1 normal
//  - activa sin expandir: la MISMA tarjeta se desliza hasta la celda 1x1
//    (arriba-izquierda) porque el resto se oculta y el grid la reubica
//  - activa expandida: crece hasta ocupar todo el grid y revela el workflow
// Al ser el mismo nodo DOM durante toda la transición, framer-motion anima
// el desplazamiento (no un salto) y luego el crecimiento.
export function AutomationTile({
  automation,
  active = false,
  expanded = false,
  run,
  lastRun,
  detalle,
  decision,
  canAssign = false,
  mode = "configure",
  onExecute,
  onCancel,
  onClose,
  onAssign,
  onApprove,
  onReject,
}: {
  automation: AutomationView;
  active?: boolean;
  expanded?: boolean;
  run?: RunState;
  lastRun: LastRun | null;
  /** Resultado del análisis (ALERTADO / NO ALERTADO…) para la vista expandida. */
  detalle?: RunDetalle | null;
  /** Decisión del operador sobre la propuesta generada (aprobar / rechazar). */
  decision?: DecisionState;
  canAssign?: boolean;
  mode?: "execute" | "configure";
  onExecute?: (automation: AutomationView) => void;
  onCancel?: () => void;
  onClose?: () => void;
  onAssign?: (automation: AutomationView) => void;
  /** Aprueba la propuesta; `asignado` es el correo del técnico ("Asignar a"). */
  onApprove?: (automation: AutomationView, asignado?: string) => void;
  onReject?: (automation: AutomationView) => void;
}) {
  const open = active && expanded;
  const done = run?.status === "success";
  const pct = done ? 100 : (run?.pct ?? 0);
  const steps = automation.steps;
  const n = steps.length;

  // Paso "Asignar a" de la aprobación (local a la tarjeta): el correo del
  // técnico de soporte que recibirá la alerta. Se conserva entre reintentos.
  const [askAssign, setAskAssign] = useState(false);
  const [asignadoEmail, setAsignadoEmail] = useState("");
  const emailValido = EMAIL_RE.test(asignadoEmail.trim());
  const enviar = () => {
    const email = asignadoEmail.trim();
    if (EMAIL_RE.test(email)) onApprove?.(automation, email);
  };

  // Estado de la tarjeta: pendiente (blanca) / ejecutada (verde) / error (rojo)
  const status: "pending" | "success" | "error" = lastRun
    ? lastRun.status === "error"
      ? "error"
      : "success"
    : "pending";

  const surface = open
    ? "bg-frost"
    : status === "success"
      ? "bg-leaf"
      : status === "error"
        ? "bg-rose"
        : "bg-frost";

  // Sobre superficies teñidas (leaf/rose) el texto tenue necesita más
  // opacidad para mantener AA: /60 → 3.6:1 sobre rose (falla); /75 → 5.0:1.
  const tinted = !open && status !== "pending";
  const captionCls = tinted ? "text-obsidian/75" : "text-obsidian/60";
  const bodyCls = tinted ? "text-obsidian/80" : "text-obsidian/70";

  const lastLine = !lastRun
    ? "Sin ejecuciones"
    : `${lastRun.status === "success" ? "Exitosa" : "Con error"} ${relativeTime(
        lastRun.at,
      )}`;

  return (
    <motion.div
      layout
      transition={{ duration: 0.4, ease: EASE }}
      className={`relative border border-haze text-obsidian ${surface} ${
        open ? "col-span-full min-h-[540px] lg:min-h-[600px]" : "h-[320px]"
      }`}
    >
      {open ? (
        /* ---------- VISTA DETALLE (expandida) ---------- */
        <div className="flex h-full flex-col p-6 sm:p-8">
          <header className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-4">
              <GeometricIcon
                icon={automation.icon}
                className="h-12 w-12 shrink-0 text-obsidian sm:h-14 sm:w-14"
              />
              <div>
                <p className="text-[13px] font-medium uppercase tracking-[0.08em] text-obsidian/60">
                  {automation.category}
                </p>
                <h2 className="mt-1 text-[clamp(24px,3vw,34px)] font-medium leading-tight tracking-[-0.02em]">
                  {automation.name}
                </h2>
              </div>
            </div>
            <p className="shrink-0 pt-1 text-[13px] font-medium uppercase tracking-[0.08em] text-obsidian/60">
              {done ? "Completada" : "En ejecución"}
            </p>
          </header>

          <p className="mt-4 max-w-[70ch] text-[16px] leading-[1.6] text-obsidian/70">
            {automation.description}
          </p>

          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[13px] text-obsidian/70">
            <span>
              <span aria-hidden="true">{automation.isAutomatic ? "⟳" : "↗"}</span>{" "}
              {automation.scheduleLabel}
            </span>
            {automation.assignees.length > 0 && (
              <span>
                <span aria-hidden="true">◍ </span>Asignada a{" "}
                {automation.assignees.map((a) => a.name).join(", ")}
              </span>
            )}
            {automation.prerequisites.length > 0 && (
              <span>
                <span aria-hidden="true">⊘ </span>
                {automation.prerequisites.join(" · ")}
              </span>
            )}
          </div>

          <div className="mt-10 flex flex-1 flex-col justify-center">
            <p className="mb-8 text-[13px] font-medium uppercase tracking-[0.08em] text-obsidian/50">
              Flujo de ejecución
            </p>
            <div className="overflow-x-auto pb-1">
              <div
                className="grid min-w-[520px]"
                style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}
              >
                {steps.map((label, i) => {
                  const nodeDone = done || pct >= ((i + 1) / n) * 100;
                  const nodeActive = !nodeDone && pct >= (i / n) * 100;
                  const leftFilled = done || pct >= (i / n) * 100;
                  const rightFilled = done || pct >= ((i + 1) / n) * 100;
                  return (
                    <div key={label} className="flex flex-col items-center gap-3">
                      <div className="relative flex h-10 w-full items-center justify-center">
                        {i > 0 && (
                          <span
                            className={`absolute left-0 h-px w-1/2 ${
                              leftFilled ? "bg-mint" : "bg-haze"
                            }`}
                          />
                        )}
                        {i < n - 1 && (
                          <span
                            className={`absolute right-0 h-px w-1/2 ${
                              rightFilled ? "bg-mint" : "bg-haze"
                            }`}
                          />
                        )}
                        <motion.span
                          animate={{ scale: nodeActive ? 1.14 : 1 }}
                          transition={{ type: "spring", stiffness: 320, damping: 20 }}
                          className={`relative z-10 grid h-10 w-10 place-items-center rounded-full border-2 text-[14px] font-medium ${
                            nodeDone
                              ? "border-mint bg-mint text-obsidian"
                              : nodeActive
                                ? "border-mint bg-frost text-obsidian"
                                : "border-haze bg-frost text-obsidian/35"
                          }`}
                        >
                          {nodeDone ? <span aria-hidden="true">✓</span> : i + 1}
                        </motion.span>
                      </div>
                      <p
                        className={`text-center text-[13px] leading-tight ${
                          nodeDone || nodeActive
                            ? "text-obsidian"
                            : "text-obsidian/40"
                        }`}
                      >
                        {label}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* ---- Resultado del análisis y decisión del operador ---- */}
          {done && detalle && (
            <section
              aria-label="Resultado del análisis"
              className="mt-8 border border-haze/60 bg-obsidian/[0.04] p-5"
            >
              <div className="flex flex-wrap items-center gap-3">
                <span
                  className={`rounded-full px-3 py-1 text-[12px] font-semibold uppercase tracking-[0.06em] ${
                    detalle.estado === "ALERTADO"
                      ? "bg-rose text-obsidian"
                      : detalle.estado === "NO ALERTADO"
                        ? "bg-mint text-obsidian"
                        : "bg-obsidian text-frost"
                  }`}
                >
                  {detalle.estado ?? "Completada"}
                </span>
                {typeof detalle.cantidad === "number" && (
                  <span className="text-[14px] font-medium text-obsidian">
                    {detalle.cantidad} línea(s) afectada(s)
                  </span>
                )}
                {detalle.mensaje && (
                  <span className="min-w-0 flex-1 basis-full text-[13px] text-obsidian/70 sm:basis-auto">
                    {detalle.mensaje}
                  </span>
                )}
              </div>

              {detalle.requiere_aprobacion && detalle.propuesta_id && (
                <div className="mt-4">
                  {decision?.phase === "deciding" ? (
                    <p role="status" className="flex items-center gap-2 text-[14px] font-medium text-obsidian">
                      <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Enviando correo y creando tickets…
                    </p>
                  ) : decision?.phase === "approved" ? (
                    <p className="text-[14px] font-medium text-obsidian" role="status">
                      <span aria-hidden="true">✓ </span>
                      {decision.asignado ? (
                        <>
                          Correo enviado a{" "}
                          <span className="break-all">{decision.asignado}</span> · tickets creados
                        </>
                      ) : (
                        "Correo y tickets enviados"
                      )}
                    </p>
                  ) : decision?.phase === "rejected" ? (
                    <p className="text-[14px] font-medium text-obsidian" role="status">
                      <span aria-hidden="true">✓ </span>Registro guardado
                    </p>
                  ) : decision?.phase === "error" ? (
                    <div role="alert" className="flex flex-wrap items-center gap-3">
                      <p className="min-w-0 flex-1 text-[14px] text-obsidian">
                        <span aria-hidden="true">✗ </span>
                        {decision.message ?? "No se pudo completar la acción."}
                      </p>
                      <button
                        type="button"
                        onClick={enviar}
                        className="cursor-pointer rounded-full bg-obsidian px-4 py-2 text-[13px] font-medium text-frost transition-colors hover:bg-obsidian/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-obsidian"
                      >
                        Reintentar
                      </button>
                    </div>
                  ) : askAssign ? (
                    /* Paso 2: ¿a qué técnico se envía? ("Asignar a") */
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        enviar();
                      }}
                      className="flex flex-wrap items-end gap-3"
                    >
                      <div className="min-w-0 flex-1 basis-full sm:basis-64">
                        <label
                          htmlFor={`asignar-${automation.id}`}
                          className="mb-1 block text-[13px] font-medium text-obsidian/80"
                        >
                          Asignar a (correo del técnico de soporte)
                        </label>
                        <input
                          id={`asignar-${automation.id}`}
                          type="email"
                          required
                          autoComplete="off"
                          list={`tecnicos-${automation.id}`}
                          value={asignadoEmail}
                          onChange={(e) => setAsignadoEmail(e.target.value)}
                          placeholder="tecnico@claro.com.pe"
                          autoFocus
                          aria-describedby={`asignar-ayuda-${automation.id}`}
                          className="w-full border border-obsidian/30 bg-white px-3 py-2 text-[14px] text-obsidian placeholder:text-obsidian/40 focus:border-obsidian focus:outline-none"
                        />
                        <datalist id={`tecnicos-${automation.id}`}>
                          {TECNICOS_SOPORTE.map((correo) => (
                            <option key={correo} value={correo} />
                          ))}
                        </datalist>
                        <p
                          id={`asignar-ayuda-${automation.id}`}
                          className={`mt-1 text-[12px] ${
                            asignadoEmail && !emailValido
                              ? "text-obsidian"
                              : "text-obsidian/60"
                          }`}
                        >
                          {asignadoEmail && !emailValido
                            ? "Escribe un correo válido, p. ej. tecnico@claro.com.pe"
                            : "El correo de alerta se envía al técnico asignado, con copia a toda la lista de distribución."}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAskAssign(false)}
                        className="cursor-pointer rounded-full border border-obsidian/40 px-4 py-2 text-[13px] font-medium text-obsidian transition-colors hover:border-obsidian focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-obsidian"
                      >
                        Volver
                      </button>
                      <button
                        type="submit"
                        disabled={!emailValido}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-obsidian px-4 py-2 text-[13px] font-medium text-frost transition-colors hover:bg-obsidian/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-obsidian disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Enviar <span aria-hidden="true">↗</span>
                      </button>
                    </form>
                  ) : (
                    /* Paso 1: ¿se envía el correo de alerta? */
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="min-w-0 flex-1 text-[14px] text-obsidian/80">
                        Control ALERTADO. ¿Enviar el correo de alerta y crear los tickets?
                      </p>
                      <button
                        type="button"
                        onClick={() => onReject?.(automation)}
                        className="cursor-pointer rounded-full border border-obsidian/40 px-4 py-2 text-[13px] font-medium text-obsidian transition-colors hover:border-obsidian focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-obsidian"
                      >
                        No enviar
                      </button>
                      <button
                        type="button"
                        onClick={() => setAskAssign(true)}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-obsidian px-4 py-2 text-[13px] font-medium text-frost transition-colors hover:bg-obsidian/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-obsidian"
                      >
                        Sí, enviar <span aria-hidden="true">↗</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          <footer className="mt-8 flex items-center justify-between gap-4 border-t border-haze pt-5">
            <p className="text-[15px] font-medium text-obsidian" aria-live="polite">
              {done ? (
                <>
                  <span aria-hidden="true">✓ </span>Ejecución completada
                </>
              ) : (
                <>Ejecutando {pct}%</>
              )}
            </p>
            {done ? (
              <button
                type="button"
                onClick={onClose}
                className="cursor-pointer rounded-full border border-obsidian px-5 py-2.5 text-[14px] font-medium text-obsidian transition-colors hover:bg-obsidian hover:text-frost focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-obsidian"
              >
                Cerrar <span aria-hidden="true">↗</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onCancel}
                className="cursor-pointer rounded-full border border-obsidian/30 px-5 py-2.5 text-[14px] font-medium text-obsidian/70 transition-colors hover:border-obsidian/60 hover:text-obsidian focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-obsidian"
              >
                Cancelar <span aria-hidden="true">✕</span>
              </button>
            )}
          </footer>
        </div>
      ) : (
        /* ---------- TARJETA (1x1) ---------- */
        <div className="flex h-full flex-col gap-4 p-5">
          <header className="flex items-start justify-between gap-3">
            <GeometricIcon
              icon={automation.icon}
              className="h-11 w-11 shrink-0 text-obsidian"
            />
            <span
              className={`text-[13px] font-medium uppercase tracking-[0.08em] ${captionCls}`}
            >
              {automation.category}
            </span>
          </header>

          <div className="flex flex-col gap-2">
            <h3 className="text-[22px] font-medium leading-tight tracking-[-0.02em] text-obsidian">
              {automation.name}
            </h3>
            <p className={`line-clamp-2 text-[15px] leading-[1.56] ${bodyCls}`}>
              {automation.description}
            </p>
            <div className={`flex flex-col gap-0.5 text-[12px] leading-tight ${captionCls}`}>
              <span className="flex items-center gap-1">
                <span aria-hidden="true">{automation.isAutomatic ? "⟳" : "↗"}</span>
                <span className="truncate">{automation.scheduleLabel}</span>
              </span>
              {automation.assignees.length > 0 ? (
                <span className="truncate">
                  <span aria-hidden="true">◍ </span>
                  {automation.assignees.map((a) => a.name).join(", ")}
                </span>
              ) : automation.prerequisites.length > 0 ? (
                <span className="truncate" title={automation.prerequisites.join(" · ")}>
                  <span aria-hidden="true">⊘ </span>
                  {automation.prerequisites.join(" · ")}
                </span>
              ) : null}
            </div>
            {lastRun?.status === "success" && (
              <p className="text-[13px] font-medium text-obsidian">
                <span aria-hidden="true">✓ </span>Completada
              </p>
            )}
            {lastRun?.status === "error" && (
              <p className="text-[13px] font-medium text-obsidian">
                <span aria-hidden="true">✗ </span>Con error
              </p>
            )}
          </div>

          <footer className="mt-auto flex items-center justify-between gap-3 pt-1">
            <p
              className={`flex min-w-0 items-center gap-1.5 text-[13px] ${captionCls}`}
            >
              {lastRun && (
                <span aria-hidden="true">
                  {lastRun.status === "error" ? "✗" : "✓"}
                </span>
              )}
              <span className="truncate">{lastLine}</span>
            </p>
            <div className="flex shrink-0 items-center gap-2">
              {canAssign && mode === "configure" && (
                <button
                  type="button"
                  onClick={() => onAssign?.(automation)}
                  aria-label={`Asignar ${automation.name}`}
                  className="inline-flex cursor-pointer items-center gap-1 px-2 py-2 text-[13px] font-medium text-obsidian/70 underline-offset-4 hover:text-obsidian hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-obsidian"
                >
                  Asignar
                </button>
              )}
              {mode === "configure" ? (
                <Link
                  href={`/automations/${automation.id}?from=dashboard`}
                  aria-label={`Configurar ${automation.name}`}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 px-2 py-2 text-[15px] font-medium text-obsidian underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-obsidian"
                >
                  Configurar <span aria-hidden="true">↗</span>
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => onExecute?.(automation)}
                  aria-label={`Ejecutar ${automation.name}`}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 px-2 py-2 text-[15px] font-medium text-obsidian underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-obsidian"
                >
                  Ejecutar <span aria-hidden="true">↗</span>
                </button>
              )}
            </div>
          </footer>
        </div>
      )}
    </motion.div>
  );
}
