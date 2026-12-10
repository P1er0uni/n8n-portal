// Banda marquee (design.md — Marquee Band): divisor editorial a todo el
// ancho con el wordmark repetido y la estrella ✦ como separador.
// Decorativa: oculta a lectores de pantalla, quieta bajo reduced-motion.
export function Marquee({
  words,
  className = "",
}: {
  words: string[];
  className?: string;
}) {
  const phrase = words.map((word) => `${word} ✦`).join(" ");
  return (
    <div
      aria-hidden="true"
      className={`overflow-hidden border-y border-haze/15 py-5 ${className}`}
    >
      <div className="marquee-track flex w-max">
        {[0, 1].map((copy) => (
          <span
            key={copy}
            className="whitespace-nowrap pr-8 text-[clamp(40px,6vw,72px)] font-normal leading-none tracking-[-0.032em] text-frost"
          >
            {phrase}
          </span>
        ))}
      </div>
    </div>
  );
}
