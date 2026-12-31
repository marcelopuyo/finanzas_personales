"use client";

import { FileDown } from "lucide-react";
import { NavSpinner } from "@/components/ui/nav-progress";
import { useTap } from "@/lib/tap";
import { cn } from "@/lib/utils";

/**
 * Botón circular con el icono de exportar a PDF para la esquina superior
 * derecha de un panel de listado. Va por `useTap` (en iOS el toque puede no
 * generar `click`, ver `lib/tap.ts`).
 */
export function BotonExportarPdf({
  onClick,
  cargando = false,
  disabled = false,
  label = "Exportar a PDF",
  className,
}: {
  onClick: () => void;
  /** Muestra un spinner y bloquea el botón mientras se prepara el PDF. */
  cargando?: boolean;
  disabled?: boolean;
  label?: string;
  className?: string;
}) {
  const tap = useTap(() => {
    if (!disabled && !cargando) onClick();
  });

  return (
    <button
      type="button"
      {...tap}
      disabled={disabled || cargando}
      aria-label={label}
      title={label}
      className={cn(
        "flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted/60 text-subtitle transition-colors hover:bg-muted hover:text-header disabled:opacity-50",
        className
      )}
    >
      {cargando ? (
        <NavSpinner className="text-subtitle" />
      ) : (
        <FileDown className="h-4 w-4" />
      )}
    </button>
  );
}
