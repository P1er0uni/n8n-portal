"use client";

// Equipo — lista de usuarios del portal, solo para el coordinador (HU-08).
// Estados: chequeando sesión → sin permiso (mensaje, no crash) →
// cargando equipo → error con reintentar → tabla.

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import { Logo } from "@/components/Logo";
import { me, logout, type SessionUser } from "@/lib/auth";
import { ROLE_LABEL, ROLE_RANK, can } from "@/lib/roles";
import type { PublicUser } from "@/lib/db-types";

const CELL = "border border-white/[0.12]";

export default function EquipoPage() {
  const router = useRouter();
  const [session, setSession] = useState<SessionUser | null>(null);
  const [checked, setChecked] = useState(false);
  const [users, setUsers] = useState<PublicUser[] | null>(null);
  const [loadError, setLoadError] = useState(false);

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

  const loadUsers = useCallback(async () => {
    setLoadError(false);
    setUsers(null);
    try {
      const response = await fetch("/api/users", { cache: "no-store" });
      if (!response.ok) {
        setLoadError(true);
        return;
      }
      const data = (await response.json()) as { users?: PublicUser[] };
      setUsers(Array.isArray(data.users) ? data.users : []);
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    // Solo el coordinador pide la lista; el servidor vuelve a chequearlo.
    if (checked && session && can(session.role, "view-team")) {
      void loadUsers();
    }
  }, [checked, session, loadUsers]);

  const handleLogout = async () => {
    await logout();
    router.replace("/login");
  };

  if (!checked || !session) {
    return (
      <main className="grid min-h-dvh flex-1 place-items-center">
        <LoaderCircle
          className="h-6 w-6 animate-spin text-haze"
          aria-label="Cargando"
        />
      </main>
    );
  }

  // Sin permiso: mensaje claro y salida, nunca un crash (HU-08)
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
            Solo el coordinador puede ver el equipo. Vuelve a tus
            automatizaciones o cierra sesión.
          </p>
          <Link
            href="/dashboard"
            className="mt-8 inline-flex w-fit cursor-pointer items-center rounded-full bg-frost px-6 py-3 text-[14px] font-medium text-obsidian transition-colors hover:bg-haze focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
          >
            <span aria-hidden="true">↖ </span>Ir al dashboard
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
              href="/logs"
              className="cursor-pointer text-[14px] font-medium text-haze underline-offset-4 transition-colors hover:text-frost hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
            >
              Registros <span aria-hidden="true">↗</span>
            </Link>
            <span className="hidden items-center gap-2 text-[13px] text-haze sm:flex">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-mint"
              />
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
          Equipo.
        </h1>
        <p className="mt-4 max-w-[60ch] text-[17px] leading-[1.62] text-haze">
          Usuarios del portal y su lugar en la jerarquía. En la próxima
          iteración, aquí delegarás tareas y seguirás avances.
        </p>

        {/* cargando */}
        {users === null && !loadError && (
          <p role="status" className="mt-10 flex items-center gap-3 text-[14px] text-haze">
            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
            Cargando equipo…
          </p>
        )}

        {/* error con salida: reintentar */}
        {loadError && (
          <div
            role="alert"
            className="mt-10 border border-white/[0.12] bg-pureblack px-6 py-10"
          >
            <p className="text-[15px] font-medium text-frost">
              <span aria-hidden="true">✗ </span>No se pudo cargar el equipo
            </p>
            <p className="mt-2 text-[13px] text-haze/70">
              Revisa tu conexión y vuelve a intentarlo.
            </p>
            <button
              type="button"
              onClick={loadUsers}
              className="mt-5 cursor-pointer rounded-full bg-frost px-5 py-2 text-[14px] font-medium text-obsidian transition-colors hover:bg-haze focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
            >
              Reintentar
            </button>
          </div>
        )}

        {/* tabla del equipo — lenguaje visual de la tabla de logs */}
        {users !== null && (
          <div className="mt-10 overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse bg-pureblack text-left">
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
                    <span className="sr-only">Miembro</span>
                  </th>
                  <th className={`${CELL} px-4 py-3`}>Nombre</th>
                  <th className={`${CELL} px-4 py-3`}>Correo</th>
                  <th className={`${CELL} px-4 py-3`}>Rol</th>
                  <th className={`${CELL} px-4 py-3`}>Rango</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => {
                  const isMe = user.id === session.id;
                  return (
                    <tr
                      key={user.id}
                      className="align-middle transition-colors hover:bg-white/[0.03]"
                    >
                      <td
                        className={`${CELL} whitespace-nowrap px-4 py-4 text-[12px] uppercase tracking-[0.08em] text-haze`}
                      >
                        <span aria-hidden="true">✦ </span>
                        {isMe ? "Tú" : "Miembro"}
                      </td>
                      <td className={`${CELL} px-4 py-4`}>
                        <p className="text-[14px] font-medium text-frost">
                          {user.name}
                        </p>
                      </td>
                      <td className={`${CELL} px-4 py-4`}>
                        <p className="max-w-[260px] truncate text-[13px] text-haze">
                          {user.email}
                        </p>
                      </td>
                      <td className={`${CELL} whitespace-nowrap px-4 py-4`}>
                        <span className="text-[13px] font-medium text-frost">
                          {ROLE_LABEL[user.role]}
                        </span>
                      </td>
                      <td
                        className={`${CELL} whitespace-nowrap px-4 py-4 text-[13px] tabular-nums text-haze`}
                      >
                        {ROLE_RANK[user.role]}{" "}
                        <span className="text-haze/50">
                          de 3{isMe ? " · tú" : ""}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {users.length === 0 && (
              <p role="status" className="mt-6 text-[14px] text-haze">
                Todavía no hay usuarios en el portal.
              </p>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
