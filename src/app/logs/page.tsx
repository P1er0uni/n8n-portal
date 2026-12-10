"use client";

import {
  Fragment,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import { Logo } from "@/components/Logo";
import { me, logout, type SessionUser } from "@/lib/auth";
import { ROLE_LABEL } from "@/lib/roles";
import {
  subscribeLogs,
  getLogsSnapshot,
  getLogsServerSnapshot,
  type LogEntry,
  type LogStatus,
} from "@/lib/logs";
import { formatDateTime, formatDuration } from "@/lib/format";

const CELL = "border border-white/[0.12]";

function statusMeta(status: LogStatus): {
  label: string;
  glyph: string;
  cls: string;
} {
  switch (status) {
    case "success":
      return { label: "Exitosa", glyph: "✓", cls: "text-mint" };
    case "error":
      return { label: "Con error", glyph: "✗", cls: "text-error" };
    case "canceled":
      return { label: "Cancelada", glyph: "⊘", cls: "text-haze/60" };
    default:
      return { label: "En curso", glyph: "•", cls: "text-haze" };
  }
}

function triggerLabel(t: LogEntry["trigger"]): string {
  return t === "manual" ? "Manual" : "Automático";
}

function stepGlyph(status: LogEntry["steps"][number]["status"]) {
  if (status === "done") return <span className="text-mint">✓</span>;
  if (status === "error") return <span className="text-error">✗</span>;
  return <span className="text-haze/40">○</span>;
}

type Filter = "all" | "success" | "error";

export default function LogsPage() {
  const router = useRouter();
  // La sesión vive en una cookie httpOnly: se pregunta al servidor.
  const [session, setSession] = useState<SessionUser | null>(null);
  const [checked, setChecked] = useState(false);
  const logs = useSyncExternalStore(
    subscribeLogs,
    getLogsSnapshot,
    getLogsServerSnapshot,
  );
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");

  useEffect(() => {
    let ignore = false;
    me().then((user) => {
      if (ignore) return;
      if (user) {
        setSession(user);
        setChecked(true);
      } else {
        router.replace("/login");
      }
    });
    return () => {
      ignore = true;
    };
  }, [router]);

  const counts = useMemo(
    () => ({
      total: logs.length,
      success: logs.filter((l) => l.status === "success").length,
      error: logs.filter((l) => l.status === "error").length,
      canceled: logs.filter((l) => l.status === "canceled").length,
    }),
    [logs],
  );

  const filtered = useMemo(
    () =>
      logs.filter((l) =>
        filter === "all"
          ? true
          : filter === "success"
            ? l.status === "success"
            : l.status === "error",
      ),
    [logs, filter],
  );

  const handleLogout = async () => {
    await logout();
    router.replace("/login");
  };

  if (!session) {
    return (
      <main className="grid min-h-dvh flex-1 place-items-center">
        <LoaderCircle className="h-6 w-6 animate-spin text-haze" aria-label="Cargando" />
      </main>
    );
  }

  const FILTERS: { key: Filter; label: string; count: number }[] = [
    { key: "all", label: "Todas", count: counts.total },
    { key: "success", label: "Exitosas", count: counts.success },
    { key: "error", label: "Con error", count: counts.error },
  ];

  return (
    <div className="flex min-h-dvh flex-1 flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-frost focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-obsidian"
      >
        Saltar al contenido
      </a>

      <header className="sticky top-0 z-10 border-b border-haze/10 bg-obsidian/85 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center justify-between px-6">
          <Logo className="text-[16px]" />
          <div className="flex items-center gap-5">
            <Link
              href="/dashboard"
              className="cursor-pointer text-[14px] font-medium text-haze underline-offset-4 transition-colors hover:text-frost hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
            >
              <span aria-hidden="true">↖ </span>Automatizaciones
            </Link>
            {checked && session && (
              <span className="hidden items-center gap-2 text-[13px] text-haze sm:flex">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-mint"
                />
                {session.name} · {ROLE_LABEL[session.role]}
              </span>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="cursor-pointer rounded-full border border-haze/30 px-4 py-1.5 text-[14px] font-medium text-frost underline-offset-4 transition-colors hover:border-haze/60 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
            >
              Salir
            </button>
          </div>
        </div>
      </header>

      <main
        id="main"
        className="mx-auto w-full max-w-[1200px] flex-1 scroll-mt-20 px-6 pb-20 pt-14 sm:pt-16"
      >
        <div aria-hidden="true" className="mb-7 h-[3px] w-10 bg-mint" />
        <h1 className="text-[clamp(38px,6vw,54px)] font-medium leading-[1.05] tracking-[-0.032em] text-frost">
          Registros.
        </h1>
        <p className="mt-4 max-w-[60ch] text-[17px] leading-[1.62] text-haze">
          Historial de ejecuciones de tus automatizaciones.
        </p>

        <div className="mt-10 flex flex-wrap items-center gap-2">
          {FILTERS.map((f) => {
            const active = filter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                aria-pressed={active}
                className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint ${
                  active
                    ? "border-transparent bg-frost text-obsidian"
                    : "border-haze/30 text-haze hover:border-haze/60 hover:text-frost"
                }`}
              >
                {f.label}
                <span className={active ? "text-obsidian/50" : "text-haze/60"}>
                  {" "}
                  {f.count}
                </span>
              </button>
            );
          })}
          <span className="ml-auto text-[13px] text-haze/70">
            {counts.canceled} canceladas
          </span>
        </div>

        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-[1040px] border-collapse bg-pureblack text-left">
            <thead>
              <tr className="text-[11px] font-medium uppercase tracking-[0.12em] text-haze">
                {/* corner con código de barras (firma de la referencia) */}
                <th className={`${CELL} h-12 w-[92px] p-0`}>
                  <div
                    aria-hidden="true"
                    className="h-12 w-full"
                    style={{
                      backgroundImage:
                        "repeating-linear-gradient(90deg, rgba(255,255,255,0.8) 0 1px, transparent 1px 4px)",
                    }}
                  />
                  <span className="sr-only">Disparador</span>
                </th>
                <th className={`${CELL} px-4 py-3`}>Fecha y hora</th>
                <th className={`${CELL} px-4 py-3`}>Automatización</th>
                <th className={`${CELL} px-4 py-3`}>Estado</th>
                <th className={`${CELL} px-4 py-3`}>Duración</th>
                <th className={`${CELL} px-4 py-3`}>Mensaje</th>
                <th className={`${CELL} px-4 py-3 text-right`}>Detalle</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((log) => {
                const meta = statusMeta(log.status);
                const open = expandedId === log.id;
                return (
                  <Fragment key={log.id}>
                    <tr className="align-middle transition-colors hover:bg-white/[0.03]">
                      <td
                        className={`${CELL} whitespace-nowrap px-4 py-4 text-[12px] uppercase tracking-[0.08em] text-haze`}
                      >
                        <span aria-hidden="true">
                          {log.trigger === "manual" ? "↗" : "⟳"}{" "}
                        </span>
                        {triggerLabel(log.trigger)}
                      </td>
                      <td
                        className={`${CELL} whitespace-nowrap px-4 py-4 text-[13px] tabular-nums text-haze`}
                      >
                        {formatDateTime(log.startedAt)}
                      </td>
                      <td className={`${CELL} px-4 py-4`}>
                        <p className="text-[14px] font-medium text-frost">
                          {log.automationName}
                        </p>
                        <p className="text-[11px] uppercase tracking-[0.08em] text-haze/50">
                          {log.category}
                        </p>
                      </td>
                      <td className={`${CELL} whitespace-nowrap px-4 py-4`}>
                        <span className={`text-[13px] font-medium ${meta.cls}`}>
                          <span aria-hidden="true">{meta.glyph} </span>
                          {meta.label}
                        </span>
                      </td>
                      <td
                        className={`${CELL} whitespace-nowrap px-4 py-4 text-[13px] tabular-nums text-haze`}
                      >
                        {formatDuration(log.durationSec)}
                      </td>
                      <td className={`${CELL} px-4 py-4`}>
                        <div className="max-w-[280px] truncate text-[13px] text-haze">
                          {log.message}
                        </div>
                      </td>
                      <td className={`${CELL} px-4 py-4 text-right`}>
                        <button
                          type="button"
                          onClick={() => setExpandedId(open ? null : log.id)}
                          aria-expanded={open}
                          className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap text-[13px] font-medium text-mint underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
                        >
                          {open ? "Ocultar" : "Ver detalles"}
                          <span aria-hidden="true">{open ? "✕" : "↗"}</span>
                        </button>
                      </td>
                    </tr>

                    {open && (
                      <tr>
                        <td
                          colSpan={7}
                          className={`${CELL} bg-white/[0.03] px-6 py-6`}
                        >
                          <div className="grid gap-8 sm:grid-cols-2">
                            <dl className="flex flex-col gap-2.5 text-[13px]">
                              <div className="flex gap-2">
                                <dt className="w-32 shrink-0 text-haze/50">
                                  ID de ejecución
                                </dt>
                                <dd className="font-mono text-[12px] text-frost">
                                  {log.id}
                                </dd>
                              </div>
                              <div className="flex gap-2">
                                <dt className="w-32 shrink-0 text-haze/50">
                                  Disparador
                                </dt>
                                <dd className="text-frost">
                                  {triggerLabel(log.trigger)}
                                </dd>
                              </div>
                              <div className="flex gap-2">
                                <dt className="w-32 shrink-0 text-haze/50">
                                  Inicio
                                </dt>
                                <dd className="text-frost">
                                  {formatDateTime(log.startedAt)}
                                </dd>
                              </div>
                              <div className="flex gap-2">
                                <dt className="w-32 shrink-0 text-haze/50">
                                  Duración
                                </dt>
                                <dd className="tabular-nums text-frost">
                                  {formatDuration(log.durationSec)}
                                </dd>
                              </div>
                              <div className="flex gap-2">
                                <dt className="w-32 shrink-0 text-haze/50">
                                  Estado
                                </dt>
                                <dd className={`font-medium ${meta.cls}`}>
                                  <span aria-hidden="true">{meta.glyph} </span>
                                  {meta.label}
                                </dd>
                              </div>
                            </dl>

                            <div>
                              <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.12em] text-haze/50">
                                Parámetros de entrada
                              </p>
                              {Object.keys(log.params).length > 0 ? (
                                <ul className="flex flex-col gap-1 text-[13px]">
                                  {Object.entries(log.params).map(([k, v]) => (
                                    <li key={k} className="flex gap-2">
                                      <span className="text-haze/60">{k}:</span>
                                      <span className="text-frost">
                                        {v || "—"}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="text-[13px] text-haze/50">
                                  Sin parámetros
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="mt-6">
                            <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.12em] text-haze/50">
                              Pasos
                            </p>
                            <ol className="flex flex-col gap-1.5">
                              {log.steps.map((s) => (
                                <li
                                  key={s.label}
                                  className="flex items-center gap-2 text-[13px] text-haze"
                                >
                                  {stepGlyph(s.status)}
                                  {s.label}
                                </li>
                              ))}
                            </ol>
                          </div>

                          <div className="mt-6">
                            <p className="mb-1 text-[11px] font-medium uppercase tracking-[0.12em] text-haze/50">
                              Mensaje
                            </p>
                            <p className="max-w-[80ch] text-[14px] leading-relaxed text-haze">
                              {log.message}
                            </p>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>

          {filtered.length === 0 && (
            <p className="px-6 py-10 text-center text-[14px] text-haze/50">
              No hay registros con este filtro.
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
