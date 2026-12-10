"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { AutomationView } from "@/lib/automation/types";

// Variante oscura de la tarjeta (design.md — Product Card, Dark Variant):
// fondo obsidian, hairline, 0px de radio, texto frost.
export function ParamModal({
  automation,
  onClose,
  onRun,
}: {
  automation: AutomationView;
  onClose: () => void;
  onRun: (params: Record<string, string>) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      automation.params.map((p) => [
        p.key,
        p.defaultValue ?? (p.type === "select" ? (p.options?.[0] ?? "") : ""),
      ]),
    ),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const firstInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    firstInputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    for (const p of automation.params) {
      if (p.required && !values[p.key]?.trim()) {
        nextErrors[p.key] = "Este campo es obligatorio";
      }
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length === 0) {
      onRun(values);
    }
  };

  const inputClass =
    "border border-haze/25 bg-transparent px-3 py-2.5 text-[16px] text-frost placeholder:text-haze/50 focus:border-mint focus:outline-none";

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center overscroll-contain bg-pureblack/80 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${automation.name} — parámetros`}
        className="w-full max-w-md border border-haze/20 bg-obsidian p-6 sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="mb-5 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[22px] font-medium tracking-[-0.02em] text-frost">
              {automation.name}
            </h2>
            <p className="mt-1 text-[15px] text-haze">
              Completa los parámetros antes de ejecutar.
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

        <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
          {automation.params.map((param, index) => {
            const error = errors[param.key];
            return (
              <div key={param.key} className="flex flex-col gap-1.5">
                <label
                  htmlFor={`param-${param.key}`}
                  className="text-[13px] font-medium text-haze"
                >
                  {param.label}
                  {param.required && (
                    <span className="ml-1 text-mint" aria-hidden="true">
                      *
                    </span>
                  )}
                </label>
                {param.type === "select" ? (
                  <select
                    id={`param-${param.key}`}
                    value={values[param.key] ?? ""}
                    onChange={(e) =>
                      setValues((v) => ({ ...v, [param.key]: e.target.value }))
                    }
                    className={`${inputClass} ${error ? "border-frost" : ""}`}
                  >
                    {param.options?.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={`param-${param.key}`}
                    ref={index === 0 ? firstInputRef : undefined}
                    type={param.type === "date" ? "date" : "text"}
                    value={values[param.key] ?? ""}
                    placeholder={param.placeholder}
                    onChange={(e) =>
                      setValues((v) => ({ ...v, [param.key]: e.target.value }))
                    }
                    aria-invalid={error ? true : undefined}
                    className={`${inputClass} ${error ? "border-frost" : ""}`}
                  />
                )}
                {error && (
                  <p className="text-[13px] text-frost" role="alert">
                    {error}
                  </p>
                )}
              </div>
            );
          })}

          <footer className="mt-2 flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-full border border-haze/30 px-5 py-2.5 text-[14px] font-medium text-frost underline-offset-4 transition-colors hover:border-haze/60 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="cursor-pointer rounded-full bg-frost px-5 py-2.5 text-[14px] font-medium text-obsidian transition-colors hover:bg-haze focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
            >
              Ejecutar ahora
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
