import type { ReactNode } from "react";
import type { AutomationIcon } from "@/lib/automations";

// Icono geométrico (design.md — Geometric Icon): contorno circular con
// trabajo de líneas interior, trazo fino, sin relleno. Es el motivo
// icónico del sistema — reemplaza cualquier chip de icono genérico.
const INNER: Record<AutomationIcon, ReactNode> = {
  report: <path d="M17 31v-6M24 31V17M31 31v-9" />,
  mail: (
    <>
      <path d="M15 19h18v10H15z" />
      <path d="M15 19l9 6 9-6" />
    </>
  ),
  database: (
    <>
      <path d="M15 17c0-2 4-3.5 9-3.5s9 1.5 9 3.5-4 3.5-9 3.5-9-1.5-9-3.5Z" />
      <path d="M15 17v14c0 2 4 3.5 9 3.5s9-1.5 9-3.5V17" />
    </>
  ),
  package: <path d="M24 15l9 9-9 9-9-9z" />,
  invoice: <path d="M16 20h16M16 25h16M16 30h9" />,
  clean: <path d="M17 17l14 14M31 17L17 31" />,
  // ---- ampliación v0.3 (catálogo de 50) ----
  calendar: (
    <>
      <path d="M16 18h16v13H16z" />
      <path d="M20 15v4M28 15v4" />
      <path d="M16 23h16" />
    </>
  ),
  users: (
    <>
      <circle cx="20" cy="21" r="3.5" />
      <path d="M14 32c0-3.6 2.7-6 6-6s6 2.4 6 6" />
      <path d="M28 18.5a3.2 3.2 0 0 1 0 6.3" />
      <path d="M29 26c2 .5 3 2.4 3 6" />
    </>
  ),
  shield: (
    <>
      <path d="M24 15l8 3v6c0 5-3.4 8.4-8 10-4.6-1.6-8-5-8-10v-6z" />
      <path d="M20.5 24l2.6 2.6 4.4-5.2" />
    </>
  ),
  bell: (
    <>
      <path d="M18 29h12c-1.5-1.8-2-3.3-2-6a4 4 0 0 0-8 0c0 2.7-.5 4.2-2 6z" />
      <path d="M22 32a2 2 0 0 0 4 0" />
    </>
  ),
  sync: (
    <>
      <path d="M18 23a6 6 0 0 1 10-2" />
      <path d="M28 16v5h-5" />
      <path d="M30 25a6 6 0 0 1-10 2" />
      <path d="M20 32v-5h5" />
    </>
  ),
  chart: (
    <>
      <path d="M16 16v16h16" />
      <path d="M19 27l4-4 3 3 5-6" />
    </>
  ),
};

export function GeometricIcon({
  icon,
  className,
}: {
  icon: AutomationIcon;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="24" cy="24" r="22" />
      {INNER[icon]}
    </svg>
  );
}
