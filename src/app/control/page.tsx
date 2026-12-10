"use client";

// Control del equipo — pantalla de ASIGNACIÓN (distinta del catálogo /dashboard).
// Tres diseños intercambiables: Matriz · Lista · Consola. Todos usan el sistema
// visual "Decide AI" (obsidian, mint, hairlines, 0px/pill, sin sombras).

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { LoaderCircle, Search } from "lucide-react";
import { Logo } from "@/components/Logo";
import { GeometricIcon } from "@/components/GeometricIcon";
import type { AutomationView } from "@/lib/automation/types";
import { me, logout, type SessionUser } from "@/lib/auth";
import { ROLE_LABEL, can } from "@/lib/roles";

type Design = "matrix" | "list" | "console";
type Op = { id: number; name: string };
type AssignMap = Record<string, number[]>;

const CELL = "border border-white/[0.12]";
const DESIGNS: { key: Design; label: string }[] = [
  { key: "matrix", label: "Matriz" },
  { key: "list", label: "Lista" },
  { key: "console", label: "Consola" },
];

const normalize = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function ScreenHeader({ session, onLogout }: { session: SessionUser; onLogout: () => void }) {
  return (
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
          <Link
            href="/equipo"
            className="cursor-pointer text-[14px] font-medium text-haze underline-offset-4 transition-colors hover:text-frost hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
          >
            Equipo
          </Link>
          <Link
            href="/logs"
            className="hidden cursor-pointer text-[14px] font-medium text-haze underline-offset-4 transition-colors hover:text-frost hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint sm:block"
          >
            Registros <span aria-hidden="true">↗</span>
          </Link>
          <span className="hidden items-center gap-2 text-[13px] text-haze md:flex">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-mint" />
            {session.name} · {ROLE_LABEL[session.role]}
          </span>
          <button
            type="button"
            onClick={onLogout}
            className="cursor-pointer rounded-full border border-haze/30 px-4 py-1.5 text-[14px] font-medium text-frost underline-offset-4 transition-colors hover:border-haze/60 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
          >
            Salir
          </button>
        </div>
      </div>
    </header>
  );
}

function DesignSwitch({ value, onChange }: { value: Design; onChange: (d: Design) => void }) {
  return (
    <div
      role="group"
      aria-label="Cambiar diseño de la vista de asignación"
      className="inline-flex border border-haze/20 p-0.5"
    >
      {DESIGNS.map((d) => {
        const active = value === d.key;
        return (
          <button
            key={d.key}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(d.key)}
            className={`cursor-pointer px-3.5 py-1.5 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint ${
              active ? "bg-frost text-obsidian" : "text-haze hover:text-frost"
            }`}
          >
            {d.label}
          </button>
        );
      })}
    </div>
  );
}

function OperatorSummary({
  ops,
  assignedCount,
  unassigned,
}: {
  ops: Op[];
  assignedCount: Record<number, number>;
  unassigned: number;
}) {
  return (
    <div className="flex flex-wrap items-stretch gap-px overflow-hidden border border-white/[0.12] bg-white/[0.12]">
      {ops.map((op) => (
        <div key={op.id} className="flex-1 basis-[140px] bg-pureblack px-4 py-3">
          <p className="text-[11px] uppercase tracking-[0.1em] text-haze/60">Operador</p>
          <p className="mt-1 text-[15px] font-medium text-frost">{op.name}</p>
          <p className="mt-0.5 text-[13px] tabular-nums text-mint">{assignedCount[op.id] ?? 0} asignadas</p>
        </div>
      ))}
      <div className="flex-1 basis-[140px] bg-pureblack px-4 py-3">
        <p className="text-[11px] uppercase tracking-[0.1em] text-haze/60">Sin asignar</p>
        <p className="mt-1 text-[15px] font-medium text-frost">—</p>
        <p className="mt-0.5 text-[13px] tabular-nums text-haze/70">{unassigned} automatizaciones</p>
      </div>
    </div>
  );
}

function SearchBar({ query, onQuery }: { query: string; onQuery: (v: string) => void }) {
  return (
    <div className="relative w-[240px] shrink-0">
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-haze/80"
        strokeWidth={1.5}
        aria-hidden="true"
      />
      <input
        type="search"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        placeholder="Buscar automatización…"
        aria-label="Buscar automatizaciones"
        className="h-11 w-full border border-haze/40 bg-white/[0.09] pl-9 pr-3 text-[14px] text-frost placeholder:text-haze/75 transition-colors hover:border-haze/60 focus:border-mint focus:outline-none"
      />
    </div>
  );
}

// ─────────────────────── Diseño A · Matriz ───────────────────────
function MatrixDesign({
  automations,
  ops,
  assignments,
  onToggle,
}: {
  automations: AutomationView[];
  ops: Op[];
  assignments: AssignMap;
  onToggle: (automationId: string, operatorId: number) => void;
}) {
  return (
    <div className="mt-6 overflow-x-auto">
      <table className="w-full min-w-[720px] border-collapse bg-pureblack text-left">
        <thead>
          <tr className="text-[11px] font-medium uppercase tracking-[0.12em] text-haze">
            <th className={`${CELL} px-4 py-3`}>Automatización</th>
            <th className={`${CELL} px-4 py-3`}>Horario</th>
            {ops.map((op) => (
              <th key={op.id} className={`${CELL} px-3 py-3 text-center`}>
                {op.name}
              </th>
            ))}
            <th className={`${CELL} px-3 py-3 text-center`}>Total</th>
            <th className={`${CELL} px-3 py-3 text-center`}>Acción</th>
          </tr>
        </thead>
        <tbody>
          {automations.map((a) => {
            const assigned = assignments[a.id] ?? [];
            return (
              <tr key={a.id} className="align-middle transition-colors hover:bg-white/[0.03]">
                <td className={`${CELL} px-4 py-3`}>
                  <div className="flex items-center gap-3">
                    <GeometricIcon icon={a.icon} className="h-8 w-8 shrink-0 text-haze" />
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-medium text-frost">{a.name}</p>
                      <p className="text-[11px] uppercase tracking-[0.06em] text-haze/50">{a.category}</p>
                    </div>
                  </div>
                </td>
                <td className={`${CELL} whitespace-nowrap px-4 py-3 text-[12px] text-haze`}>
                  <span aria-hidden="true">{a.isAutomatic ? "⟳" : "↗"} </span>
                  {a.scheduleLabel}
                </td>
                {ops.map((op) => {
                  const on = assigned.includes(op.id);
                  return (
                    <td key={op.id} className={`${CELL} px-3 py-3 text-center`}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        aria-label={`${on ? "Quitar" : "Asignar"} ${a.name} a ${op.name}`}
                        onClick={() => onToggle(a.id, op.id)}
                        className={`inline-grid h-6 w-6 place-items-center border text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint ${
                          on
                            ? "border-mint bg-mint text-obsidian"
                            : "border-haze/40 text-transparent hover:border-haze/70"
                        }`}
                      >
                        <span aria-hidden="true">✓</span>
                      </button>
                    </td>
                  );
                })}
                <td className={`${CELL} px-3 py-3 text-center text-[13px] tabular-nums text-haze`}>
                  {assigned.length || "—"}
                </td>
                <td className={`${CELL} whitespace-nowrap px-3 py-3 text-center`}>
                  <Link
                    href={`/automations/${a.id}?from=control`}
                    className="text-[13px] font-medium text-mint underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
                  >
                    Configurar
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ─────────────────────── Diseño B · Lista con pills ───────────────────────
function ListDesign({
  automations,
  ops,
  assignments,
  onToggle,
}: {
  automations: AutomationView[];
  ops: Op[];
  assignments: AssignMap;
  onToggle: (automationId: string, operatorId: number) => void;
}) {
  return (
    <ul className="mt-6 divide-y divide-haze/10 border-y border-haze/10">
      {automations.map((a) => {
        const assigned = assignments[a.id] ?? [];
        return (
          <li key={a.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:gap-5">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <GeometricIcon icon={a.icon} className="h-9 w-9 shrink-0 text-haze" />
              <div className="min-w-0">
                <p className="truncate text-[16px] font-medium text-frost">{a.name}</p>
                <p className="text-[12px] text-haze/70">
                  <span className="uppercase tracking-[0.06em]">{a.category}</span> ·{" "}
                  <span aria-hidden="true">{a.isAutomatic ? "⟳" : "↗"}</span> {a.scheduleLabel}
                </p>
              </div>
            </div>
            <div role="group" aria-label={`Operadores de ${a.name}`} className="flex flex-wrap gap-2">
              {ops.map((op) => {
                const on = assigned.includes(op.id);
                return (
                  <button
                    key={op.id}
                    type="button"
                    aria-pressed={on}
                    aria-label={`${on ? "Quitar" : "Asignar"} ${a.name} a ${op.name}`}
                    onClick={() => onToggle(a.id, op.id)}
                    className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint ${
                      on
                        ? "border-transparent bg-mint text-obsidian"
                        : "border-haze/30 text-haze hover:border-haze/60 hover:text-frost"
                    }`}
                  >
                    <span aria-hidden="true">{on ? "✓ " : "+ "}</span>
                    {op.name}
                  </button>
                );
              })}
            </div>
            <Link
              href={`/automations/${a.id}?from=control`}
              className="shrink-0 text-[13px] font-medium text-mint underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
            >
              Configurar
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

// ─────────────────────── Diseño C · Consola (master-detail) ───────────────────────
function ConsoleDesign({
  automations,
  ops,
  assignments,
  assignFilter,
  onToggle,
}: {
  automations: AutomationView[];
  ops: Op[];
  assignments: AssignMap;
  assignFilter: "all" | "assigned" | "unassigned";
  onToggle: (automationId: string, operatorId: number) => void;
}) {
  const [selectedOp, setSelectedOp] = useState<number | null>(ops[0]?.id ?? null);
  useEffect(() => {
    if (selectedOp === null && ops.length > 0) setSelectedOp(ops[0].id);
  }, [ops, selectedOp]);

  const op = ops.find((o) => o.id === selectedOp) ?? null;

  // En la Consola el filtro es relativo al operador elegido
  const visible = useMemo(
    () =>
      automations.filter((a) => {
        if (!op || assignFilter === "all") return true;
        const on = (assignments[a.id] ?? []).includes(op.id);
        return assignFilter === "assigned" ? on : !on;
      }),
    [automations, op, assignments, assignFilter],
  );
  const countFor = (opId: number) =>
    automations.filter((a) => (assignments[a.id] ?? []).includes(opId)).length;

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[300px_1fr]">
      {/* Panel izquierdo: operadores */}
      <div className="flex flex-col gap-2">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-haze/60">Operadores</p>
        <div role="group" aria-label="Elegir operador" className="flex flex-col gap-2">
          {ops.map((o) => {
            const active = o.id === selectedOp;
            const n = countFor(o.id);
            return (
              <button
                key={o.id}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedOp(o.id)}
                className={`flex cursor-pointer items-center justify-between gap-3 border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint ${
                  active
                    ? "border-mint bg-white/[0.04] text-frost"
                    : "border-haze/20 text-haze hover:border-haze/40 hover:text-frost"
                }`}
              >
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-medium">{o.name}</span>
                  <span className="block text-[12px] tabular-nums text-haze/60">{n} asignadas</span>
                </span>
                {active && <span aria-hidden="true" className="text-mint">▸</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Panel derecho: automatizaciones del operador elegido */}
      <div className="min-w-0">
        {op ? (
          <>
            <div className="flex items-baseline justify-between gap-4">
              <h3 className="text-[20px] font-medium tracking-[-0.02em] text-frost">
                {op.name}
              </h3>
              <p className="text-[13px] text-haze/70">
                {countFor(op.id)} de {automations.length} asignadas
              </p>
            </div>
            {visible.length === 0 && (
              <p role="status" className="mt-6 border border-white/[0.12] bg-pureblack px-6 py-10 text-center text-[14px] text-haze">
                No hay automatizaciones para este filtro.
              </p>
            )}
            <ul className="mt-4 divide-y divide-haze/10 border-y border-haze/10">
              {visible.map((a) => {
                const on = (assignments[a.id] ?? []).includes(op.id);
                return (
                  <li key={a.id} className="flex items-center gap-4 py-3">
                    <GeometricIcon icon={a.icon} className="h-8 w-8 shrink-0 text-haze" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-medium text-frost">{a.name}</p>
                      <p className="text-[12px] text-haze/60">
                        <span aria-hidden="true">{a.isAutomatic ? "⟳" : "↗"}</span> {a.scheduleLabel}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-pressed={on}
                      aria-label={`${on ? "Quitar" : "Asignar"} ${a.name} a ${op.name}`}
                      onClick={() => onToggle(a.id, op.id)}
                      className={`shrink-0 cursor-pointer rounded-full border px-4 py-1.5 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint ${
                        on
                          ? "border-transparent bg-mint text-obsidian"
                          : "border-haze/30 text-haze hover:border-haze/60 hover:text-frost"
                      }`}
                    >
                      {on ? "✓ Asignada" : "Asignar"}
                    </button>
                    <Link
                      href={`/automations/${a.id}?from=control`}
                      aria-label={`Configurar ${a.name}`}
                      className="shrink-0 text-[13px] font-medium text-mint underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
                    >
                      Configurar
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <p className="text-[14px] text-haze">No hay operadores.</p>
        )}
      </div>
    </div>
  );
}

export default function ControlPage() {
  const router = useRouter();
  const [session, setSession] = useState<SessionUser | null>(null);
  const [checked, setChecked] = useState(false);

  const [automations, setAutomations] = useState<AutomationView[] | null>(null);
  const [ops, setOps] = useState<Op[]>([]);
  const [assignments, setAssignments] = useState<AssignMap>({});
  const [loadError, setLoadError] = useState(false);
  const [notice, setNotice] = useState("");

  const [design, setDesign] = useState<Design>("console");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [assignFilter, setAssignFilter] = useState<"all" | "assigned" | "unassigned">("all");

  // Preferencia de diseño persistida
  useEffect(() => {
    try {
      const saved = localStorage.getItem("n8n-portal-control-design");
      if (saved === "matrix" || saved === "list" || saved === "console") setDesign(saved);
    } catch {
      /* sin almacenamiento */
    }
  }, []);
  const pickDesign = (d: Design) => {
    setDesign(d);
    try {
      localStorage.setItem("n8n-portal-control-design", d);
    } catch {
      /* sin almacenamiento */
    }
  };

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

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const [rAutos, rUsers] = await Promise.all([
        fetch("/api/automations", { cache: "no-store" }),
        fetch("/api/users", { cache: "no-store" }),
      ]);
      if (!rAutos.ok || !rUsers.ok) {
        setLoadError(true);
        return;
      }
      const autos = (await rAutos.json()) as { automations?: AutomationView[] };
      const users = (await rUsers.json()) as {
        users?: { id: number; name: string; role: string }[];
      };
      const list = autos.automations ?? [];
      setAutomations(list);
      setOps(
        (users.users ?? [])
          .filter((u) => u.role === "operador")
          .map((u) => ({ id: u.id, name: u.name })),
      );
      setAssignments(
        Object.fromEntries(list.map((a) => [a.id, a.assignees.map((x) => x.id)])),
      );
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    if (checked && session && session.role === "coordinador") void load();
  }, [checked, session, load]);

  const handleLogout = async () => {
    await logout();
    router.replace("/login");
  };

  const toggle = (automationId: string, operatorId: number) => {
    setNotice("");
    const current = assignments[automationId] ?? [];
    const next = current.includes(operatorId)
      ? current.filter((x) => x !== operatorId)
      : [...current, operatorId];
    setAssignments((prev) => ({ ...prev, [automationId]: next }));

    fetch(`/api/automations/${automationId}/assignees`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userIds: next }),
    })
      .then((res) => {
        if (!res.ok) throw new Error("fail");
        setNotice("Asignación guardada");
      })
      .catch(() => {
        setAssignments((prev) => ({ ...prev, [automationId]: current }));
        setNotice("No se pudo guardar la asignación. Se revirtió.");
      });
  };

  const categories = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of automations ?? []) map.set(a.category, (map.get(a.category) ?? 0) + 1);
    return [...map] as [string, number][];
  }, [automations]);

  // Filtro base: búsqueda + categoría (común a los 3 diseños)
  const base = useMemo(() => {
    const q = normalize(query.trim());
    return (automations ?? []).filter((a) => {
      if (category !== "all" && a.category !== category) return false;
      if (!q) return true;
      return normalize(`${a.name} ${a.description} ${a.category}`).includes(q);
    });
  }, [automations, query, category]);

  const isAssigned = useCallback(
    (id: string) => (assignments[id] ?? []).length > 0,
    [assignments],
  );

  // Matriz/Lista: filtro de asignación GLOBAL (tiene ≥1 operador)
  const forTable = useMemo(
    () =>
      base.filter((a) => {
        if (assignFilter === "all") return true;
        return assignFilter === "assigned" ? isAssigned(a.id) : !isAssigned(a.id);
      }),
    [base, assignFilter, isAssigned],
  );

  // Conteos del filtro (dentro del alcance búsqueda+categoría)
  const assignCounts = useMemo(() => {
    const assigned = base.filter((a) => isAssigned(a.id)).length;
    return { assigned, unassigned: base.length - assigned };
  }, [base, isAssigned]);

  const assignedCount = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const op of ops) {
      counts[op.id] = (automations ?? []).filter((a) =>
        (assignments[a.id] ?? []).includes(op.id),
      ).length;
    }
    return counts;
  }, [automations, assignments, ops]);

  const unassigned = useMemo(
    () => (automations ?? []).filter((a) => (assignments[a.id] ?? []).length === 0).length,
    [automations, assignments],
  );

  if (!checked || !session) {
    return (
      <main className="grid min-h-dvh flex-1 place-items-center">
        <LoaderCircle className="h-6 w-6 animate-spin text-haze" aria-label="Cargando" />
      </main>
    );
  }

  if (!can(session.role, "view-team")) {
    return (
      <div className="flex min-h-dvh flex-1 flex-col">
        <main className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col justify-center px-6 py-14">
          <div aria-hidden="true" className="mb-7 h-[3px] w-10 bg-mint" />
          <h1 className="text-[clamp(38px,6vw,54px)] font-medium leading-[1.05] tracking-[-0.032em] text-frost">
            Sin acceso.
          </h1>
          <p role="alert" className="mt-4 max-w-[60ch] text-[17px] leading-[1.62] text-haze">
            <span aria-hidden="true">✗ </span>
            Solo el coordinador puede gestionar las asignaciones del equipo.
          </p>
          <Link
            href="/dashboard"
            className="mt-8 inline-flex w-fit cursor-pointer items-center rounded-full bg-frost px-6 py-3 text-[14px] font-medium text-obsidian transition-colors hover:bg-haze focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
          >
            <span aria-hidden="true">↖ </span>Ir al catálogo
          </Link>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-1 flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-frost focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-obsidian"
      >
        Saltar al contenido
      </a>

      <ScreenHeader session={session} onLogout={handleLogout} />

      <main
        id="main"
        className="mx-auto w-full max-w-[1200px] flex-1 scroll-mt-20 px-6 pb-20 pt-14 sm:pt-16"
      >
        <div aria-hidden="true" className="mb-7 h-[3px] w-10 bg-mint" />
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <h1 className="text-[clamp(38px,6vw,54px)] font-medium leading-[1.05] tracking-[-0.032em] text-frost">
              Control del equipo.
            </h1>
            <p className="mt-4 max-w-[60ch] text-[17px] leading-[1.62] text-haze">
              Asigna cada automatización a uno o más operadores. El catálogo
              vive en Automatizaciones; aquí decides quién es responsable.
            </p>
          </div>
          <DesignSwitch value={design} onChange={pickDesign} />
        </div>

        {loadError && (
          <div role="alert" className="mt-10 border border-white/[0.12] bg-pureblack px-6 py-10">
            <p className="text-[15px] font-medium text-frost">
              <span aria-hidden="true">✗ </span>No se pudieron cargar los datos
            </p>
            <button
              type="button"
              onClick={() => void load()}
              className="mt-4 cursor-pointer rounded-full bg-frost px-5 py-2 text-[14px] font-medium text-obsidian hover:bg-haze focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
            >
              Reintentar
            </button>
          </div>
        )}

        {!loadError && automations === null && (
          <p role="status" className="mt-10 flex items-center gap-3 text-[14px] text-haze">
            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
            Cargando…
          </p>
        )}

        {!loadError && automations !== null && (
          <>
            <div className="mt-10">
              <OperatorSummary ops={ops} assignedCount={assignedCount} unassigned={unassigned} />
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-6">
              {/* Buscador */}
              <SearchBar query={query} onQuery={setQuery} />

              {/* Categoría (desplegable compacto, con conteos) */}
              <select
                aria-label="Filtrar por categoría"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="h-11 cursor-pointer border border-haze/40 bg-white/[0.09] px-3 pr-8 text-[13px] font-medium text-frost transition-colors hover:border-haze/60 focus:border-mint focus:outline-none"
              >
                <option value="all">Todas las categorías ({automations.length})</option>
                {categories.map(([cat, count]) => (
                  <option key={cat} value={cat}>
                    {cat} ({count})
                  </option>
                ))}
              </select>

              {/* Asignación */}
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-[11px] font-medium uppercase tracking-[0.1em] text-frost">
                  Asignación
                </span>
                <div
                  role="group"
                  aria-label="Filtrar por estado de asignación"
                  className="inline-flex h-11 items-stretch border border-haze/35 p-0.5"
                >
                  {(
                    [
                      { k: "all", label: "Todas", n: base.length },
                      { k: "assigned", label: "Asignadas", n: assignCounts.assigned },
                      { k: "unassigned", label: "Sin asignar", n: assignCounts.unassigned },
                    ] as { k: "all" | "assigned" | "unassigned"; label: string; n: number }[]
                  ).map((f) => {
                    const active = assignFilter === f.k;
                    return (
                      <button
                        key={f.k}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setAssignFilter(f.k)}
                        className={`flex cursor-pointer items-center gap-1.5 px-3 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint sm:px-5 ${
                          active ? "bg-frost text-obsidian" : "text-haze hover:text-frost"
                        }`}
                      >
                        {f.label}{" "}
                        <span className={active ? "text-obsidian/50" : "text-haze/60"}>{f.n}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {design === "console" ? (
              <ConsoleDesign
                automations={base}
                ops={ops}
                assignments={assignments}
                assignFilter={assignFilter}
                onToggle={toggle}
              />
            ) : forTable.length === 0 ? (
              <div role="status" className="mt-8 border border-white/[0.12] bg-pureblack px-6 py-14 text-center">
                <p className="text-[15px] font-medium text-frost">
                  <span aria-hidden="true">✕ </span>Sin coincidencias
                </p>
                <p className="mt-2 text-[13px] text-haze/70">
                  Ninguna automatización coincide con la búsqueda o el filtro.
                </p>
              </div>
            ) : design === "matrix" ? (
              <MatrixDesign automations={forTable} ops={ops} assignments={assignments} onToggle={toggle} />
            ) : (
              <ListDesign automations={forTable} ops={ops} assignments={assignments} onToggle={toggle} />
            )}
          </>
        )}

        <p aria-live="polite" className="sr-only">
          {notice}
        </p>
      </main>
    </div>
  );
}
