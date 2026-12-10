"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { Logo } from "@/components/Logo";
import { Marquee } from "@/components/Marquee";
import { login, loginRole, me } from "@/lib/auth";
import { ROLES, ROLE_LABEL, type Role } from "@/lib/roles";

// Usuarios demo del seed (spec-usuarios.md §5). Contraseña única: n8n2026.
const DEMO_ACCOUNTS = [
  "coordinador@portal.dev",
  "analista@portal.dev",
  "operador1@portal.dev",
  "operador2@portal.dev",
  "operador3@portal.dev",
];
const DEMO_PASSWORD = "n8n2026";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // rol cuyo botón está creando la sesión (null = ninguno)
  const [roleLoading, setRoleLoading] = useState<Role | null>(null);
  const [roleError, setRoleError] = useState<string | null>(null);

  useEffect(() => {
    // si ya hay sesión, directo al dashboard
    let ignore = false;
    me().then((user) => {
      if (!ignore && user) router.replace("/dashboard");
    });
    return () => {
      ignore = true;
    };
  }, [router]);

  useEffect(() => {
    // El router de Next 16 conserva el estado de esta página al volver
    // (logout → login): los estados transitorios de un intento anterior
    // quedarían pegados ("Ingresando…" eterno). Se limpian al reactivar.
    setLoading(false);
    setRoleLoading(null);
    setRoleError(null);
    setError(null);
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const user = await login(email, password);
    if (user) {
      router.replace("/dashboard");
    } else {
      setError("Correo o contraseña incorrectos. Revisa tus credenciales.");
      setLoading(false);
    }
  };

  // Acceso directo: un clic por rol y el servidor crea la sesión
  const enterRole = async (role: Role) => {
    setRoleError(null);
    setRoleLoading(role);
    const user = await loginRole(role);
    if (user) {
      router.replace("/dashboard");
    } else {
      setRoleError(
        "No se pudo iniciar sesión con ese rol. Inténtalo de nuevo.",
      );
      setRoleLoading(null);
    }
  };

  const inputClass =
    "border border-haze/25 bg-transparent px-3 py-2.5 text-[16px] text-frost placeholder:text-haze/50 focus:border-mint focus:outline-none";

  return (
    <main className="relative flex min-h-dvh flex-1 flex-col">
      {/* barra superior mínima */}
      <div className="mx-auto flex w-full max-w-[1200px] items-center justify-between px-6 py-5">
        <Logo className="text-[16px]" />
        <span className="text-[13px] text-haze" translate="no">
          n8n
        </span>
      </div>

      {/* spread editorial */}
      <div className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col justify-center px-6 py-14">
        {/* señal mint — la única puntuación de color del lienzo */}
        <div aria-hidden="true" className="mb-8 h-[3px] w-12 bg-mint" />

        <h1 className="text-[clamp(40px,9.5vw,110px)] font-medium leading-[1.02] tracking-[-0.036em] text-frost">
          Portal de
          <br />
          Automatizaciones
        </h1>

        <div aria-hidden="true" className="mt-8 h-px w-full bg-haze/15" />

        <p className="mt-6 max-w-[62ch] text-[17px] leading-[1.62] text-haze">
          Dispara tus automatizaciones de n8n desde un solo lugar. Entra para
          ver el estado de tus workflows y ejecutarlos con una señal.
        </p>

        <form
          onSubmit={submit}
          className="mt-10 flex w-full max-w-md flex-col gap-5"
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor="email" className="text-[13px] font-medium text-haze">
              Correo electrónico
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              spellCheck={false}
              required
              className={inputClass}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="password"
              className="text-[13px] font-medium text-haze"
            >
              Contraseña
            </label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
              className={inputClass}
            />
          </div>

          {error && (
            <p role="alert" className="text-[14px] text-frost">
              <span aria-hidden="true">✗ </span>
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading || roleLoading !== null}
            className="mt-1 inline-flex cursor-pointer items-center justify-center gap-2 self-start rounded-full bg-frost px-6 py-3 text-[14px] font-medium text-obsidian transition-colors hover:bg-haze focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint disabled:opacity-60"
          >
            {loading && (
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
            )}
            {loading ? "Ingresando…" : "Iniciar sesión"}
          </button>
        </form>

        {/* acceso directo por rol — un clic, sin credenciales */}
        <div className="mt-10 w-full max-w-md">
          <div aria-hidden="true" className="h-px w-full bg-haze/15" />
          <h2 className="mt-6 text-[13px] font-medium uppercase tracking-[0.08em] text-haze">
            Acceso directo
          </h2>
          <p className="mt-1.5 text-[13px] leading-[1.56] text-haze/70">
            Entra con un clic con el usuario demo de cada rol. El botón
            Operador entra como Lucía Ferrer.
          </p>
          <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
            {ROLES.map((role) => {
              const busy = roleLoading === role;
              return (
                <button
                  key={role}
                  type="button"
                  onClick={() => enterRole(role)}
                  disabled={loading || roleLoading !== null}
                  className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-full border border-haze/30 px-5 py-2.5 text-[14px] font-medium text-frost transition-colors hover:border-mint hover:text-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint disabled:opacity-60 sm:flex-1"
                >
                  {busy ? (
                    <LoaderCircle
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <span aria-hidden="true" className="text-mint">✦</span>
                  )}
                  {busy ? "Ingresando…" : ROLE_LABEL[role]}
                </button>
              );
            })}
          </div>
          {roleError && (
            <p role="alert" className="mt-4 text-[14px] text-frost">
              <span aria-hidden="true">✗ </span>
              {roleError}
            </p>
          )}
        </div>

        <p className="mt-8 max-w-md text-[13px] leading-[1.56] text-haze/70">
          Cuentas demo (contraseña {DEMO_PASSWORD}):{" "}
          {DEMO_ACCOUNTS.join(" · ")}
        </p>
      </div>

      {/* banda marquee — divisor de firma del sistema */}
      <Marquee
        words={["Automatizaciones", "n8n", "Workflows", "Señales"]}
      />
    </main>
  );
}
