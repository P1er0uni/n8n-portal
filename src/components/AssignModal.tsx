"use client";

import { useEffect, useState } from "react";
import type { AutomationView } from "@/lib/automation/types";

export interface OperatorOption {
  id: number;
  name: string;
}

// Modal del coordinador para asignar una automatización a operadores (§7.1).
export function AssignModal({
  automation,
  operators,
  onClose,
  onSave,
}: {
  automation: AutomationView;
  operators: OperatorOption[];
  onClose: () => void;
  onSave: (userIds: number[]) => Promise<void>;
}) {
  const [selected, setSelected] = useState<Set<number>>(
    () => new Set(automation.assignees.map((a) => a.id)),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const toggle = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave([...selected]);
    } catch {
      setError("No se pudo guardar la asignación. Inténtalo de nuevo.");
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center overscroll-contain bg-pureblack/80 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Asignar ${automation.name}`}
        className="w-full max-w-md border border-haze/20 bg-obsidian p-6 sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="mb-5 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[22px] font-medium tracking-[-0.02em] text-frost">
              Asignar automatización
            </h2>
            <p className="mt-1 text-[15px] text-haze">
              {automation.name} — elige los operadores responsables.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center text-haze transition-colors hover:text-frost focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </header>

        {operators.length === 0 ? (
          <p className="text-[14px] text-haze">No hay operadores disponibles.</p>
        ) : (
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">Operadores</legend>
            {operators.map((op) => (
              <label
                key={op.id}
                className="flex cursor-pointer items-center gap-3 border border-haze/20 px-4 py-3 text-[15px] text-frost transition-colors hover:border-haze/40 focus-within:border-mint"
              >
                <input
                  type="checkbox"
                  checked={selected.has(op.id)}
                  onChange={() => toggle(op.id)}
                  className="h-4 w-4 accent-mint"
                />
                {op.name}
              </label>
            ))}
          </fieldset>
        )}

        {error && (
          <p role="alert" className="mt-3 text-[13px] text-frost">
            <span aria-hidden="true">✗ </span>
            {error}
          </p>
        )}

        <footer className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-full border border-haze/30 px-5 py-2.5 text-[14px] font-medium text-frost underline-offset-4 transition-colors hover:border-haze/60 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="cursor-pointer rounded-full bg-frost px-5 py-2.5 text-[14px] font-medium text-obsidian transition-colors hover:bg-haze focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint disabled:opacity-60"
          >
            {saving ? "Guardando…" : "Guardar asignación"}
          </button>
        </footer>
      </div>
    </div>
  );
}
