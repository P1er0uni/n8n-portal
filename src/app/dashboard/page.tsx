"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { MotionConfig } from "framer-motion";
import { LoaderCircle, Search } from "lucide-react";
import { Logo } from "@/components/Logo";
import { StatStrip } from "@/components/StatStrip";
import { GeometricIcon } from "@/components/GeometricIcon";
import {
  AutomationTile,
  type DecisionState,
  type LastRun,
  type RunDetalle,
  type RunState,
} from "@/components/AutomationTile";
import { ParamModal } from "@/components/ParamModal";
import { AssignModal, type OperatorOption } from "@/components/AssignModal";
import type { AutomationView } from "@/lib/automation/types";
import { me, logout, type SessionUser } from "@/lib/auth";
import { ROLE_LABEL, can } from "@/lib/roles";
import { appendLog, createLogId } from "@/lib/logs";

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

interface RunApiResult {
  status: "success" | "error" | "timeout" | "skipped" | "canceled";
  message: string;
  skipReason?: string;
  detalle?: RunDetalle | null;
}

// ---- "Programadas para hoy" (dashboard del operador) ----
type TodayStatus = "pending" | "partial" | "completed" | "error";
interface TodayItem {
  id: string;
  name: string;
  description: string;
  category: string;
  icon: AutomationView["icon"];
  kind: "recurring" | "interval" | "manual";
  isAutomatic: boolean;
  scheduleLabel: string;
  times: { at: string; done: boolean }[];
  ranToday: number;
  lastTodayStatus: string | null;
  nextRunAt: string | null;
  prerequisites: string[];
  requiresParams: boolean;
  status: TodayStatus;
}
interface TodayResponse {
  date: string;
  items: TodayItem[];
  summary: { scheduled: number; pending: number; completed: number; errors: number };
}

// ---- "Mi semana" (dashboard del operador) — spec-trabajo-hoy HU-2 ----
type DayTab = "hoy" | "semana";
interface WeekItem {
  id: string;
  name: string;
  category: string;
  icon: AutomationView["icon"];
  scheduleLabel: string;
  times: string[];
  status?: TodayStatus;
}
interface WeekDay {
  date: string;
  weekday: string;
  dayLabel: string;
  isToday: boolean;
  items: WeekItem[];
}
interface WheneverItem {
  id: string;
  name: string;
  category: string;
  icon: AutomationView["icon"];
  scheduleLabel: string;
  status?: TodayStatus;
}
interface WeekResponse {
  date: string;
  days: WeekDay[];
  whenever: WheneverItem[];
  summary: { scheduled: number; pending: number; completed: number; errors: number };
}

// ---- "Le toca a tu equipo hoy" (dashboard del coordinador) — HU-4 ----
interface TeamItem {
  id: string;
  name: string;
  category: string;
  icon: AutomationView["icon"];
  scheduleLabel: string;
  times: { at: string; done: boolean }[];
  status: TodayStatus;
}
interface TeamMember {
  id: number;
  name: string;
  email: string;
  items: TeamItem[];
  summary: { scheduled: number; pending: number; completed: number; errors: number };
}
interface TeamResponse {
  date: string;
  members: TeamMember[];
  total: { scheduled: number; pending: number; completed: number; errors: number };
}

const TODAY_STATUS_LABEL: Record<TodayStatus, string> = {
  pending: "Pendiente",
  partial: "En curso",
  completed: "Completada",
  error: "Con error",
};

// Color de superficie de la tarjeta de trabajo según estado (HU-1):
// pendiente = blanca (frost), completada = verde (leaf), error = roja (rose).
const TODAY_SURFACE: Record<TodayStatus, string> = {
  pending: "bg-frost text-obsidian",
  partial: "bg-frost text-obsidian",
  completed: "bg-leaf text-obsidian",
  error: "bg-rose text-obsidian",
};

export default function DashboardPage() {
  const router = useRouter();
  const [session, setSession] = useState<SessionUser | null>(null);
  const [checked, setChecked] = useState(false);

  const [views, setViews] = useState<AutomationView[] | null>(null);
  const [viewsError, setViewsError] = useState(false);
  const [operators, setOperators] = useState<OperatorOption[]>([]);
  const [today, setToday] = useState<TodayResponse | null>(null);
  const [week, setWeek] = useState<WeekResponse | null>(null);
  const [dayTab, setDayTab] = useState<DayTab>("hoy");
  const [team, setTeam] = useState<TeamResponse | null>(null);
  const [openMember, setOpenMember] = useState<number | null>(null);

  const [order, setOrder] = useState<string[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const expandTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [runs, setRuns] = useState<Record<string, RunState>>({});
  const [lastRuns, setLastRuns] = useState<Record<string, LastRun>>({});
  // Resultado del análisis (ALERTADO/NO ALERTADO + propuesta a decidir) por id.
  const [detalles, setDetalles] = useState<Record<string, RunDetalle | null>>({});
  // Decisión del operador sobre la propuesta generada, por id.
  const [decisions, setDecisions] = useState<Record<string, DecisionState>>({});
  const [completedToday, setCompletedToday] = useState(3);
  const [modal, setModal] = useState<AutomationView | null>(null);
  const [assignTarget, setAssignTarget] = useState<AutomationView | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("all");
  const progressTimers = useRef<Record<string, ReturnType<typeof setInterval>>>({});
  const gridRef = useRef<HTMLDivElement>(null);

  // Sesión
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

  const loadViews = useCallback(async () => {
    setViewsError(false);
    try {
      const res = await fetch("/api/automations", { cache: "no-store" });
      if (!res.ok) {
        setViewsError(true);
        return;
      }
      const data = (await res.json()) as { automations?: AutomationView[] };
      const list = Array.isArray(data.automations) ? data.automations : [];
      setViews(list);
      setOrder((prev) => (prev.length === 0 ? list.map((a) => a.id) : prev));
    } catch {
      setViewsError(true);
    }
  }, []);

  // Cargar automatizaciones al tener sesión
  useEffect(() => {
    if (checked && session) void loadViews();
  }, [checked, session, loadViews]);

  const loadToday = useCallback(async () => {
    try {
      const res = await fetch("/api/automations/today", { cache: "no-store" });
      if (!res.ok) return;
      setToday((await res.json()) as TodayResponse);
    } catch {
      // silencioso: no bloquea el dashboard
    }
  }, []);

  const loadWeek = useCallback(async () => {
    try {
      const res = await fetch("/api/automations/week", { cache: "no-store" });
      if (!res.ok) return;
      setWeek((await res.json()) as WeekResponse);
    } catch {
      // silencioso: no bloquea el dashboard
    }
  }, []);

  const loadTeam = useCallback(async () => {
    try {
      const res = await fetch("/api/automations/team/today", { cache: "no-store" });
      if (!res.ok) return;
      setTeam((await res.json()) as TeamResponse);
    } catch {
      // silencioso: no bloquea el dashboard
    }
  }, []);

  // "Programadas para hoy" solo aplica al operador; equipo, al coordinador
  useEffect(() => {
    if (!checked || !session) return;
    if (session.role === "operador") {
      void loadToday();
      void loadWeek();
    } else if (session.role === "coordinador") {
      void loadTeam();
    }
  }, [checked, session, loadToday, loadWeek, loadTeam]);

  // Operadores (solo coordinador, para asignar)
  useEffect(() => {
    if (!checked || !session || session.role !== "coordinador") return;
    let ignore = false;
    fetch("/api/users", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { users?: { id: number; name: string; role: string }[] } | null) => {
        if (ignore || !data?.users) return;
        setOperators(
          data.users
            .filter((u) => u.role === "operador")
            .map((u) => ({ id: u.id, name: u.name })),
        );
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [checked, session]);

  const byId = useMemo(() => new Map((views ?? []).map((a) => [a.id, a])), [views]);

  const categories = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of views ?? []) map.set(a.category, (map.get(a.category) ?? 0) + 1);
    return [...map];
  }, [views]);

  // Centra la vista en el panel expandido
  useEffect(() => {
    if (!expanded || !activeId) return;
    const el = gridRef.current;
    if (!el) return;
    const timer = setTimeout(() => {
      const r = el.getBoundingClientRect();
      const target =
        window.scrollY + r.top + r.height / 2 - window.innerHeight / 2;
      window.scrollTo({ top: Math.max(0, target), behavior: "smooth" });
    }, 260);
    return () => clearTimeout(timer);
  }, [expanded, activeId]);

  const runningCount = useMemo(
    () => Object.values(runs).filter((r) => r.status === "running").length,
    [runs],
  );
  const failedToday = useMemo(
    () => Object.values(lastRuns).filter((r) => r.status === "error").length,
    [lastRuns],
  );

  const visibleOrder = useMemo(() => {
    const q = normalize(query.trim());
    return order.filter((id) => {
      const a = byId.get(id);
      if (!a) return false;
      if (category !== "all" && a.category !== category) return false;
      if (!q) return true;
      return normalize(`${a.name} ${a.description} ${a.category}`).includes(q);
    });
  }, [order, query, category, byId]);

  const clearTimer = (id: string) => {
    const t = progressTimers.current[id];
    if (t) {
      clearInterval(t);
      delete progressTimers.current[id];
    }
  };

  const collapse = () => {
    if (expandTimerRef.current) clearTimeout(expandTimerRef.current);
    setExpanded(false);
    setActiveId(null);
  };

  const startRun = (automation: AutomationView, params: Record<string, string>) => {
    const startedAt = Date.now();
    setModal(null);
    setActiveId(automation.id);
    setExpanded(false);
    if (expandTimerRef.current) clearTimeout(expandTimerRef.current);
    expandTimerRef.current = setTimeout(() => setExpanded(true), 380);
    setRuns((prev) => ({
      ...prev,
      [automation.id]: { status: "running", pct: 0, startedAt },
    }));
    // Nueva ejecución: limpia el resultado y la decisión anteriores.
    setDetalles((prev) => ({ ...prev, [automation.id]: null }));
    setDecisions((prev) => ({ ...prev, [automation.id]: { phase: "none" } }));

    // Barra cosmética mientras el servidor ejecuta (autoridad = servidor)
    clearTimer(automation.id);
    const dur = Math.max(1200, automation.durationSec * 1000);
    progressTimers.current[automation.id] = setInterval(() => {
      setRuns((prev) => {
        const cur = prev[automation.id];
        if (!cur || cur.status !== "running") return prev;
        const pct = Math.min(92, Math.round(((Date.now() - startedAt) / dur) * 100));
        return { ...prev, [automation.id]: { ...cur, pct } };
      });
    }, 120);

    const finalize = (result: RunApiResult) => {
      clearTimer(automation.id);
      if (result.status === "success") {
        setRuns((prev) => ({
          ...prev,
          [automation.id]: {
            ...(prev[automation.id] ?? { startedAt, pct: 100 }),
            status: "success",
            pct: 100,
          },
        }));
        setDetalles((prev) => ({ ...prev, [automation.id]: result.detalle ?? null }));
        setLastRuns((prev) => ({
          ...prev,
          [automation.id]: { at: Date.now(), status: "success" },
        }));
        setCompletedToday((c) => c + 1);
        setAnnouncement(`${automation.name} completada`);
        void loadToday();
        void loadWeek();
        appendLog({
          id: createLogId(),
          automationId: automation.id,
          automationName: automation.name,
          category: automation.category,
          trigger: "manual",
          status: "success",
          startedAt,
          durationSec: automation.durationSec,
          params,
          message: result.message || `${automation.name} completada`,
          steps: automation.steps.map((label) => ({ label, status: "done" })),
        });
      } else if (result.status === "error" || result.status === "timeout") {
        setRuns((prev) => {
          const next = { ...prev };
          delete next[automation.id];
          return next;
        });
        setLastRuns((prev) => ({
          ...prev,
          [automation.id]: { at: Date.now(), status: "error" },
        }));
        setAnnouncement(`${automation.name} con error: ${result.message}`);
        void loadToday();
        void loadWeek();
        collapse();
      } else {
        // skipped / canceled → no ejecutada
        setRuns((prev) => {
          const next = { ...prev };
          delete next[automation.id];
          return next;
        });
        setAnnouncement(
          `${automation.name} no se ejecutó: ${result.skipReason ?? result.message ?? "prerrequisito no cumplido"}`,
        );
        collapse();
      }
    };

    fetch(`/api/automations/${automation.id}/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ params }),
    })
      .then(async (res) => {
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          finalize({
            status: "skipped",
            message: data.error ?? "No se pudo ejecutar",
            skipReason: data.error ?? "No se pudo ejecutar",
          });
          return;
        }
        const data = (await res.json()) as RunApiResult;
        finalize(data);
      })
      .catch(() =>
        finalize({
          status: "skipped",
          message: "Error de red",
          skipReason: "Error de red al ejecutar",
        }),
      );
  };

  const cancelRun = (id: string) => {
    clearTimer(id);
    setRuns((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    collapse();
  };

  // Decisión del operador sobre la propuesta generada por la ejecución:
  // aprobar dispara la segunda parte en n8n (correos + tickets) con el técnico
  // asignado ("Asignar a") como destinatario; rechazar solo deja el registro.
  const decide = async (
    automation: AutomationView,
    accion: "APROBADO" | "RECHAZADO",
    asignado?: string,
  ) => {
    const detalle = detalles[automation.id];
    const propuestaId = detalle?.propuesta_id;
    if (!propuestaId) return;
    setDecisions((prev) => ({ ...prev, [automation.id]: { phase: "deciding" } }));
    try {
      const res = await fetch(`/api/propuestas/${propuestaId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accion, asignado }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        resultado?: { mensaje?: string };
      };
      if (!res.ok) {
        setDecisions((prev) => ({
          ...prev,
          [automation.id]: { phase: "error", message: data.error ?? "No se pudo completar la acción" },
        }));
        setAnnouncement(`${automation.name}: no se pudo ${accion === "APROBADO" ? "aprobar" : "rechazar"} la propuesta`);
        return;
      }
      if (accion === "APROBADO") {
        setDecisions((prev) => ({
          ...prev,
          [automation.id]: { phase: "approved", asignado },
        }));
        setAnnouncement(
          asignado
            ? `${automation.name}: correo enviado a ${asignado} y tickets creados`
            : `${automation.name}: correo y tickets enviados`,
        );
      } else {
        setDecisions((prev) => ({ ...prev, [automation.id]: { phase: "rejected" } }));
        setAnnouncement(`${automation.name}: registro guardado`);
      }
      void loadToday();
    } catch {
      setDecisions((prev) => ({
        ...prev,
        [automation.id]: { phase: "error", message: "Error de red al decidir la propuesta" },
      }));
      setAnnouncement(`${automation.name}: error de red al decidir la propuesta`);
    }
  };

  const execute = (automation: AutomationView) => {
    if (runs[automation.id]?.status === "running") return;
    if (automation.requiresParams) setModal(automation);
    else startRun(automation, {});
  };

  const closePanel = () => {
    const id = activeId;
    if (id) {
      clearTimer(id);
      setOrder((prev) => {
        const next = prev.filter((x) => x !== id);
        const oldIndex = prev.indexOf(id);
        const insertAt = oldIndex >= 0 ? (oldIndex + 1) % prev.length : 0;
        next.splice(insertAt, 0, id);
        return next;
      });
    }
    collapse();
  };

  const saveAssign = async (userIds: number[]) => {
    if (!assignTarget) return;
    const res = await fetch(`/api/automations/${assignTarget.id}/assignees`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userIds }),
    });
    if (!res.ok) throw new Error("assign failed");
    await loadViews();
    setAssignTarget(null);
  };

  const handleLogout = async () => {
    await logout();
    router.replace("/login");
  };

  if (!checked || !session) {
    return (
      <main className="grid min-h-dvh flex-1 place-items-center">
        <LoaderCircle className="h-6 w-6 animate-spin text-haze" aria-label="Cargando dashboard" />
      </main>
    );
  }

  const canAssign = session.role === "coordinador";
  const total = views?.length ?? 0;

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
            {can(session.role, "view-team") && (
              <>
                <Link
                  href="/control"
                  className="cursor-pointer text-[14px] font-medium text-haze underline-offset-4 transition-colors hover:text-frost hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
                >
                  Control <span aria-hidden="true">↗</span>
                </Link>
                <Link
                  href="/equipo"
                  className="cursor-pointer text-[14px] font-medium text-haze underline-offset-4 transition-colors hover:text-frost hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
                >
                  Equipo <span aria-hidden="true">↗</span>
                </Link>
              </>
            )}
            <Link
              href="/logs"
              className="cursor-pointer text-[14px] font-medium text-haze underline-offset-4 transition-colors hover:text-frost hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
            >
              Registros <span aria-hidden="true">↗</span>
            </Link>
            <span className="hidden items-center gap-2 text-[13px] text-haze sm:flex">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-mint" />
              {session.name} · {ROLE_LABEL[session.role]}
            </span>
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
          Hola de nuevo.
        </h1>
        <p className="mt-4 max-w-[60ch] text-[17px] leading-[1.62] text-haze">
          {session.role === "operador"
            ? "Estas son las automatizaciones que tenemos para hoy."
            : "Esto es lo que pasa con tus automatizaciones hoy."}
        </p>

        <div aria-hidden="true" className="mt-12 h-px bg-haze/15" />
        <section aria-label="Resumen del día" className="mt-10">
          <StatStrip
            stats={
              session.role === "operador" && today
                ? [
                    { label: "Programadas", value: today.summary.scheduled },
                    {
                      label: "Pendientes",
                      value: today.summary.pending,
                      accent: today.summary.pending > 0,
                    },
                    { label: "Completadas", value: today.summary.completed },
                    {
                      label: "Con error",
                      value: today.summary.errors,
                      accent: today.summary.errors > 0,
                    },
                  ]
                : session.role === "coordinador" && team
                  ? [
                      { label: "Programadas del equipo", value: team.total.scheduled },
                      {
                        label: "Pendientes",
                        value: team.total.pending,
                        accent: team.total.pending > 0,
                      },
                      { label: "Completadas", value: team.total.completed },
                      {
                        label: "Con error",
                        value: team.total.errors,
                        accent: team.total.errors > 0,
                      },
                    ]
                  : [
                    { label: "Automatizaciones", value: total },
                    { label: "En ejecución", value: runningCount, accent: runningCount > 0 },
                    { label: "Completadas hoy", value: completedToday },
                    { label: "Fallidas hoy", value: failedToday },
                  ]
            }
          />
        </section>

        {/* Mi trabajo — solo operador (Hoy / Semana, spec-trabajo-hoy) */}
        {session.role === "operador" && (
          <>
            <div aria-hidden="true" className="mt-14 h-px bg-haze/15" />
            <section aria-labelledby="hoy-title" className="mt-10">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-baseline gap-4">
                  <h2 id="hoy-title" className="text-[22px] font-medium tracking-[-0.02em] text-frost">
                    Mi trabajo
                  </h2>
                  {/* Pestañas Hoy / Semana */}
                  <div className="flex gap-2" role="tablist" aria-label="Vista del trabajo">
                    {(["hoy", "semana"] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        role="tab"
                        aria-selected={dayTab === t}
                        onClick={() => setDayTab(t)}
                        className={`cursor-pointer rounded-full px-4 py-1.5 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint ${
                          dayTab === t
                            ? "bg-frost text-obsidian"
                            : "border border-haze/30 text-haze hover:border-haze/60 hover:text-frost"
                        }`}
                      >
                        {t === "hoy" ? "Hoy" : "Semana"}
                      </button>
                    ))}
                  </div>
                </div>
                {today && (
                  <p className="text-[13px] capitalize text-haze/70">
                    {new Date(`${today.date}T00:00:00`).toLocaleDateString("es", {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                    })}
                  </p>
                )}
              </div>

              {dayTab === "hoy" ? (
                !today ? (
                  <p role="status" className="mt-6 flex items-center gap-2 text-[14px] text-haze">
                    <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Cargando tu día…
                  </p>
                ) : today.items.length === 0 ? (
                  <div
                    role="status"
                    className="mt-6 border border-white/[0.12] bg-pureblack px-6 py-10 text-center text-[14px] text-haze"
                  >
                    No tienes automatizaciones programadas para hoy.
                  </div>
                ) : (
                  <ul className="mt-6 flex flex-col gap-3">
                    {today.items.map((item) => {
                      const av = byId.get(item.id);
                      const running = runs[item.id]?.status === "running";
                      const surface = TODAY_SURFACE[item.status];
                      const done = item.status === "completed";
                      const failed = item.status === "error";
                      return (
                        <li
                          key={item.id}
                          className={`border border-haze p-4 sm:p-5 ${surface}`}
                        >
                          <div className="flex flex-wrap items-start gap-4">
                            <GeometricIcon
                              icon={item.icon}
                              className={`h-9 w-9 shrink-0 ${done ? "text-obsidian" : failed ? "text-obsidian" : "text-obsidian"}`}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                <h3 className="text-[17px] font-medium">{item.name}</h3>
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.06em] ${
                                    item.status === "pending" || item.status === "partial"
                                      ? "border border-obsidian/30 text-obsidian/80"
                                      : "bg-obsidian text-frost"
                                  }`}
                                >
                                  {running
                                    ? "Ejecutando…"
                                    : done
                                      ? "✓ Hecha"
                                      : failed
                                        ? "✗ Con error"
                                        : TODAY_STATUS_LABEL[item.status]}
                                </span>
                              </div>
                              <p className={`mt-1 text-[13px] ${done || failed ? "text-obsidian/75" : "text-obsidian/70"}`}>
                                {item.category} · <span aria-hidden="true">{item.isAutomatic ? "⟳" : "↗"}</span>{" "}
                                {item.scheduleLabel}
                              </p>

                              {item.times.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  {item.times.map((t) => (
                                    <span
                                      key={t.at}
                                      className={`rounded px-2 py-0.5 text-[12px] font-medium ${
                                        t.done
                                          ? "bg-obsidian text-frost"
                                          : "border border-obsidian/30 text-obsidian/80"
                                      }`}
                                    >
                                      <span aria-hidden="true">{t.done ? "✓ " : ""}</span>
                                      {t.at}
                                    </span>
                                  ))}
                                </div>
                              )}

                              {item.prerequisites.length > 0 && (
                                <p
                                  className={`mt-2 text-[12px] ${done || failed ? "text-obsidian/60" : "text-obsidian/60"}`}
                                  title={item.prerequisites.join(" · ")}
                                >
                                  <span aria-hidden="true">⊘ </span>
                                  {item.prerequisites.join(" · ")}
                                </p>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  if (av) execute(av);
                                }}
                                disabled={running || !av}
                                aria-label={`Ejecutar ${item.name}`}
                                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-obsidian/40 px-4 py-2 text-[14px] font-medium transition-colors hover:border-obsidian focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-obsidian disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {running ? "Ejecutando…" : "Ejecutar"} <span aria-hidden="true">↗</span>
                              </button>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )
              ) : !week ? (
                <p role="status" className="mt-6 flex items-center gap-2 text-[14px] text-haze">
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Cargando tu semana…
                </p>
              ) : (
                <div className="mt-6 flex flex-col gap-4">
                  {week.days.map((day) => (
                    <div
                      key={day.date}
                      className={`border p-4 sm:p-5 ${
                        day.isToday ? "border-mint/50 bg-pureblack" : "border-white/[0.12] bg-pureblack"
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <h3
                          className={`text-[15px] font-medium capitalize ${
                            day.isToday ? "text-mint" : "text-frost"
                          }`}
                        >
                          {day.weekday}{" "}
                          <span className="text-[13px] font-normal text-haze/70">{day.dayLabel}</span>
                          {day.isToday && (
                            <span className="ml-2 rounded-full bg-mint px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.06em] text-obsidian">
                              Hoy
                            </span>
                          )}
                        </h3>
                        {day.isToday && today && (
                          <span className="text-[12px] text-haze/70">
                            {today.summary.completed}/{today.summary.scheduled} hechas
                          </span>
                        )}
                      </div>
                      {day.items.length === 0 ? (
                        <p className="mt-3 text-[13px] text-haze/60">Nada programado.</p>
                      ) : (
                        <ul className="mt-3 flex flex-col gap-2">
                          {day.items.map((it) => (
                            <li
                              key={it.id}
                              className={`flex flex-wrap items-center gap-3 border p-3 ${
                                it.status
                                  ? TODAY_SURFACE[it.status]
                                  : "border-haze/20 bg-frost text-obsidian"
                              }`}
                            >
                              <GeometricIcon icon={it.icon} className="h-7 w-7 shrink-0" />
                              <span className="min-w-0 flex-1 truncate text-[14px] font-medium">
                                {it.name}
                              </span>
                              {it.status && (
                                <span
                                  aria-hidden="true"
                                  className={`text-[12px] font-medium ${
                                    it.status === "completed"
                                      ? "text-obsidian"
                                      : it.status === "error"
                                        ? "text-obsidian"
                                        : "text-obsidian/70"
                                  }`}
                                >
                                  {it.status === "completed" ? "✓" : it.status === "error" ? "✗" : "·"}
                                </span>
                              )}
                              <span className="flex shrink-0 gap-1">
                                {it.times.map((t) => (
                                  <span
                                    key={t}
                                    className="rounded bg-obsidian/10 px-1.5 py-0.5 text-[12px] font-medium"
                                  >
                                    {t}
                                  </span>
                                ))}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}

                  {week.whenever.length > 0 && (
                    <div className="border border-white/[0.12] bg-pureblack p-4 sm:p-5">
                      <h3 className="text-[15px] font-medium text-frost">
                        Cuando quieras{" "}
                        <span className="text-[13px] font-normal text-haze/70">
                          · manuales e intervalos
                        </span>
                      </h3>
                      <ul className="mt-3 flex flex-col gap-2">
                        {week.whenever.map((it) => (
                          <li
                            key={it.id}
                            className={`flex flex-wrap items-center gap-3 border border-haze/20 p-3 ${
                              it.status ? TODAY_SURFACE[it.status] : "bg-frost text-obsidian"
                            }`}
                          >
                            <GeometricIcon icon={it.icon} className="h-7 w-7 shrink-0" />
                            <span className="min-w-0 flex-1 truncate text-[14px] font-medium">
                              {it.name}
                            </span>
                            <span className="shrink-0 text-[12px] text-obsidian/60">
                              {it.scheduleLabel}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </section>
          </>
        )}

        {/* Le toca a tu equipo hoy — solo coordinador (spec-trabajo-hoy HU-4) */}
        {session.role === "coordinador" && (
          <>
            <div aria-hidden="true" className="mt-14 h-px bg-haze/15" />
            <section aria-labelledby="equipo-title" className="mt-10">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 id="equipo-title" className="text-[22px] font-medium tracking-[-0.02em] text-frost">
                  Le toca a tu equipo hoy
                </h2>
                {team && (
                  <p className="text-[13px] capitalize text-haze/70">
                    {new Date(`${team.date}T00:00:00`).toLocaleDateString("es", {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                    })}
                  </p>
                )}
              </div>

              {!team ? (
                <p role="status" className="mt-6 flex items-center gap-2 text-[14px] text-haze">
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Cargando al equipo…
                </p>
              ) : team.members.length === 0 ? (
                <div
                  role="status"
                  className="mt-6 border border-white/[0.12] bg-pureblack px-6 py-10 text-center text-[14px] text-haze"
                >
                  Ningún operador tiene automatizaciones asignadas.
                </div>
              ) : (
                <ul className="mt-6 flex flex-col gap-3">
                  {team.members.map((m) => {
                    const open = openMember === m.id;
                    const alDia =
                      m.summary.scheduled > 0 &&
                      m.summary.pending === 0 &&
                      m.summary.errors === 0;
                    return (
                      <li key={m.id} className="border border-white/[0.12] bg-pureblack">
                        <button
                          type="button"
                          onClick={() => setOpenMember(open ? null : m.id)}
                          aria-expanded={open}
                          className="flex w-full cursor-pointer flex-wrap items-center gap-4 p-4 text-left sm:p-5"
                        >
                          {/* Estado del operador (controles, HU-4) */}
                          <span
                            aria-hidden="true"
                            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                              m.summary.errors > 0
                                ? "bg-rose"
                                : alDia
                                  ? "bg-mint"
                                  : "bg-haze/50"
                            }`}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block text-[16px] font-medium text-frost">{m.name}</span>
                            <span className="block text-[13px] text-haze">
                              {m.summary.scheduled === 0
                                ? "Sin programadas hoy"
                                : alDia
                                  ? "✓ Todo al día"
                                  : `${m.summary.completed} de ${m.summary.scheduled} hechas${
                                      m.summary.errors > 0 ? ` · ${m.summary.errors} con error` : ""
                                    }`}
                            </span>
                          </span>
                          <span
                            aria-hidden="true"
                            className="shrink-0 text-[13px] text-haze"
                          >
                            {open ? "Ocultar ▲" : "Ver tareas ▼"}
                          </span>
                        </button>

                        {open && (
                          <div className="border-t border-white/[0.08] p-4 sm:p-5">
                            {m.items.length === 0 ? (
                              <p className="text-[13px] text-haze/70">
                                Nada programado para hoy (solo manuales asignadas).
                              </p>
                            ) : (
                              <ul className="flex flex-col gap-2">
                                {m.items.map((it) => (
                                  <li
                                    key={it.id}
                                    className={`flex flex-wrap items-center gap-3 border border-haze p-3 ${
                                      TODAY_SURFACE[it.status]
                                    }`}
                                  >
                                    <GeometricIcon icon={it.icon} className="h-7 w-7 shrink-0" />
                                    <span className="min-w-0 flex-1">
                                      <span className="block truncate text-[14px] font-medium">
                                        {it.name}
                                      </span>
                                      <span className="block text-[12px] text-obsidian/60">
                                        {it.category} · {it.scheduleLabel}
                                      </span>
                                    </span>
                                    <span className="flex shrink-0 gap-1">
                                      {it.times.map((t) => (
                                        <span
                                          key={t.at}
                                          className={`rounded px-1.5 py-0.5 text-[12px] font-medium ${
                                            t.done
                                              ? "bg-obsidian text-frost"
                                              : "border border-obsidian/30 text-obsidian/80"
                                          }`}
                                        >
                                          <span aria-hidden="true">{t.done ? "✓ " : ""}</span>
                                          {t.at}
                                        </span>
                                      ))}
                                    </span>
                                    <span
                                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.06em] ${
                                        it.status === "completed" || it.status === "error"
                                          ? "bg-obsidian text-frost"
                                          : "border border-obsidian/30 text-obsidian/70"
                                      }`}
                                    >
                                      {it.status === "completed"
                                        ? "✓ Hecha"
                                        : it.status === "error"
                                          ? "✗ Con error"
                                          : it.status === "partial"
                                            ? "En curso"
                                            : "Pendiente"}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}

        <div aria-hidden="true" className="mt-14 h-px bg-haze/15" />
        <section aria-label="Automatizaciones" className="mt-10">
          <h2 className="text-[22px] font-medium tracking-[-0.02em] text-frost">
            Automatizaciones
          </h2>

          <div className="mt-8 flex flex-wrap items-stretch gap-3">
            <div className="relative min-w-[220px] max-w-md flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-haze/60"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar por nombre, descripción o categoría…"
                aria-label="Buscar automatizaciones"
                className="w-full border border-white/[0.12] bg-pureblack py-2.5 pl-9 pr-3 text-[14px] text-frost placeholder:text-haze/50 focus:border-mint focus:outline-none"
              />
            </div>
            <div role="group" aria-label="Filtrar por categoría" className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={category === "all"}
                onClick={() => setCategory("all")}
                className={`cursor-pointer border border-white/[0.12] px-3.5 py-2 text-[12px] font-medium uppercase tracking-[0.08em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint ${
                  category === "all" ? "bg-frost text-obsidian" : "bg-pureblack text-haze hover:text-frost"
                }`}
              >
                Todas <span className={category === "all" ? "text-obsidian/50" : "text-haze/60"}>{total}</span>
              </button>
              {categories.map(([cat, count]) => {
                const active = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setCategory(active ? "all" : cat)}
                    className={`cursor-pointer border border-white/[0.12] px-3.5 py-2 text-[12px] font-medium uppercase tracking-[0.08em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint ${
                      active ? "bg-frost text-obsidian" : "bg-pureblack text-haze hover:text-frost"
                    }`}
                  >
                    {cat} <span className={active ? "text-obsidian/50" : "text-haze/60"}>{count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Estados de carga/error del catálogo */}
          {(views === null || viewsError) && (
            <div role="status" className="mt-10 border border-white/[0.12] bg-pureblack px-6 py-12 text-center">
              {viewsError ? (
                <>
                  <p className="text-[15px] font-medium text-frost">
                    <span aria-hidden="true">✗ </span>No se pudieron cargar las automatizaciones
                  </p>
                  <button
                    type="button"
                    onClick={() => void loadViews()}
                    className="mt-4 cursor-pointer rounded-full bg-frost px-5 py-2 text-[14px] font-medium text-obsidian hover:bg-haze focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
                  >
                    Reintentar
                  </button>
                </>
              ) : (
                <p className="flex items-center justify-center gap-3 text-[14px] text-haze">
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Cargando automatizaciones…
                </p>
              )}
            </div>
          )}

          {views !== null && !viewsError && (
            <div ref={gridRef} style={{ overflowAnchor: "none" }} className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <MotionConfig reducedMotion="user">
                {(activeId ? order.filter((id) => id === activeId) : visibleOrder).map((id) => {
                  const automation = byId.get(id);
                  if (!automation) return null;
                  const isActive = id === activeId;
                  return (
                    <AutomationTile
                      key={id}
                      automation={automation}
                      active={isActive}
                      expanded={isActive && expanded}
                      run={isActive ? runs[id] : undefined}
                      detalle={isActive ? (detalles[id] ?? null) : null}
                      decision={isActive ? (decisions[id] ?? { phase: "none" }) : undefined}
                      lastRun={
                        lastRuns[id] ??
                        (automation.lastRunAt
                          ? {
                              at: Date.parse(automation.lastRunAt),
                              status: automation.lastStatus === "error" ? "error" : "success",
                            }
                          : null)
                      }
                      canAssign={canAssign}
                      mode={session.role === "coordinador" ? "configure" : "execute"}
                      onExecute={execute}
                      onCancel={() => cancelRun(id)}
                      onClose={closePanel}
                      onAssign={setAssignTarget}
                      onApprove={(a, asignado) => void decide(a, "APROBADO", asignado)}
                      onReject={(a) => void decide(a, "RECHAZADO")}
                    />
                  );
                })}
              </MotionConfig>
            </div>
          )}

          {views !== null && !viewsError && !activeId && visibleOrder.length === 0 && (
            <div role="status" className="mt-6 border border-white/[0.12] bg-pureblack px-6 py-14 text-center">
              <p className="text-[15px] font-medium text-frost">
                <span aria-hidden="true">✕ </span>Sin coincidencias
              </p>
              <p className="mt-2 text-[13px] text-haze/70">
                Ninguna automatización coincide con tu búsqueda o filtro.
              </p>
            </div>
          )}
        </section>
      </main>

      {modal && (
        <ParamModal
          automation={modal}
          onClose={() => setModal(null)}
          onRun={(params) => startRun(modal, params)}
        />
      )}

      {assignTarget && (
        <AssignModal
          automation={assignTarget}
          operators={operators}
          onClose={() => setAssignTarget(null)}
          onSave={saveAssign}
        />
      )}

      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
