export interface Stat {
  label: string;
  value: number;
  /** El acento mint se reserva para actividad en curso (presupuesto del 2%) */
  accent?: boolean;
}

// Tira de estadísticas editorial: números grandes con caption en mayúsculas,
// separados por hairlines — sin cajas, sin sombras, sin chips de iconos.
export function StatStrip({ stats }: { stats: Stat[] }) {
  return (
    <div className="grid grid-cols-2 gap-y-10 lg:grid-cols-4">
      {stats.map((stat, index) => (
        <div
          key={stat.label}
          className={[
            index % 2 === 1
              ? "border-l border-haze/15 pl-6 lg:pl-8"
              : "",
            index >= 2
              ? "border-t border-haze/15 pt-8 lg:border-t-0 lg:pt-0"
              : "",
            index === 2 ? "lg:border-l lg:border-haze/15 lg:pl-8" : "",
          ].join(" ")}
        >
          <p
            className={`text-[clamp(36px,4.5vw,46px)] font-normal leading-none tracking-[-0.032em] ${
              stat.accent ? "text-mint" : "text-frost"
            }`}
          >
            {stat.value}
          </p>
          <p className="mt-3 text-[13px] font-medium uppercase tracking-[0.08em] text-haze">
            {stat.label}
          </p>
        </div>
      ))}
    </div>
  );
}
