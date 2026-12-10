// Control de concurrencia en proceso (HU-F3) — SOLO SERVIDOR.
// Limita cuántas ejecuciones simultáneas de una misma automatización hay.
// El estado vive en memoria del proceso (suficiente para un portal single-node).
// Si en el futuro se escala a varias instancias, esto debería moverse a la BD.

const active = new Map<string, number>();

export function currentConcurrent(automationId: string): number {
  return active.get(automationId) ?? 0;
}

function increment(automationId: string): void {
  active.set(automationId, currentConcurrent(automationId) + 1);
}

export function release(automationId: string): void {
  const n = currentConcurrent(automationId);
  if (n <= 1) active.delete(automationId);
  else active.set(automationId, n - 1);
}

/**
 * Intenta reservar un hueco de concurrencia.
 * - `onOverflow = "reject"`: devuelve false al instante si está lleno.
 * - `onOverflow = "queue"`: espera (polling) hasta `timeoutMs`; false si no hay hueco.
 * Al adquirir, hay que llamar a `release()` al terminar.
 */
export async function acquire(
  automationId: string,
  limit: number,
  onOverflow: "reject" | "queue" = "reject",
  timeoutMs = 30_000,
): Promise<boolean> {
  if (!limit || limit <= 0) {
    increment(automationId);
    return true;
  }
  if (currentConcurrent(automationId) < limit) {
    increment(automationId);
    return true;
  }
  if (onOverflow === "reject") return false;

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 200));
    if (currentConcurrent(automationId) < limit) {
      increment(automationId);
      return true;
    }
  }
  return false;
}
