// Marca (design.md — Logo Mark): wordmark peso 700 precedido por la
// estrella de 4 puntas ✦, la firma del sistema.
export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`font-bold tracking-[-0.02em] text-frost ${className}`}>
      <span aria-hidden="true">✦ </span>Portal
    </span>
  );
}
