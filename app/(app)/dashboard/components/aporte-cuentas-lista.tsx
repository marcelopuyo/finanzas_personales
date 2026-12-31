"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { DataTable } from "@/components/ui/data-table";
import { BotonExportarPdf } from "@/components/ui/boton-exportar-pdf";
import { exportarTablaPdf } from "@/lib/exportar-pdf";
import { cn, numberToCurrency } from "@/lib/utils";
import type { AporteCuenta } from "../aportes-balance";

/**
 * **Listado del aporte por cuenta** — el panel que se ve debajo del carrusel de
 * Inicio cuando la tarjeta en foco es la de **Balance Actual** (2026-10-03).
 *
 * Una fila por **cuenta** (aporte o no al total) con su **saldo en la moneda de
 * esa cuenta** (2026-12-11) y el **% que aporta**, en el **mismo orden del CRUD
 * de cuentas** (`orden`, id — 2026-12-28, pedido del usuario). Las que no
 * aportan quedan en su lugar y rotuladas "No aporta".
 * El punto de color de cada fila es el **mismo de la barra** de la tarjeta ⇒ el
 * listado hace de leyenda; las cuentas que no están en la barra van sin punto.
 *
 * Reusa el estilo del listado de resultados mensuales / movimientos: filas
 * multilínea en mobile y tabla desde `sm`, dentro del recuadro `bg-card`.
 */
export function AporteCuentasLista({
  data,
  currency,
  onIrACuenta,
}: {
  data: AporteCuenta[];
  /** ISO de la moneda predeterminada (respaldo si la cuenta no trae la suya). */
  currency: string;
  /**
   * Tocar una fila **desplaza el carrusel** a la tarjeta de esa cuenta (pedido del
   * usuario, 2026-10-03). Si no se pasa, las filas no son interactivas.
   */
  onIrACuenta?: (cuentaId: number) => void;
}) {
  /** Saldo en la **moneda de la cuenta** (la predeterminada si no viene). */
  const monto = (c: AporteCuenta) =>
    numberToCurrency(c.saldoCuenta, c.monedaISO ?? currency);
  const aporte = (p: number) => `${p.toFixed(1).replace(/\.0$/, "")} %`;

  const exportarPdf = () => {
    if (data.length === 0) {
      toast.error("No hay datos para exportar");
      return;
    }
    try {
      exportarTablaPdf({
        titulo: "Saldos",
        columnas: [
          { header: "Cuenta" },
          { header: "Saldo", align: "right" },
          { header: "Aporte", align: "right" },
        ],
        filas: data.map((c) => [
          c.name,
          monto(c),
          c.aportaAlBalance ? aporte(c.percent) : "No aporta",
        ]),
        nombreArchivo: "saldos.pdf",
      });
    } catch (error) {
      console.error("No se pudo exportar los saldos", error);
      toast.error("No se pudo exportar a PDF");
    }
  };

  const titulo = (
    <h2 className="text-[15.5px] text-header">Saldos</h2>
  );
  const botonExportar = <BotonExportarPdf onClick={exportarPdf} />;

  const columns: ColumnDef<AporteCuenta>[] = [
    {
      accessorKey: "name",
      header: "Cuenta",
      cell: ({ row }) => (
        <span className="flex min-w-0 items-center gap-2">
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={
              row.original.color
                ? { backgroundColor: row.original.color }
                : undefined
            }
          />
          <span className="truncate text-card-foreground">
            {row.original.name}
          </span>
        </span>
      ),
    },
    {
      accessorKey: "value",
      header: "Saldo",
      meta: { align: "right" } as const,
      cell: ({ row }) => (
        <span
          className={cn(
            "font-medium tabular-nums",
            row.original.saldoCuenta < 0
              ? "text-danger"
              : "text-card-foreground"
          )}
        >
          {monto(row.original)}
        </span>
      ),
    },
    {
      accessorKey: "percent",
      header: "Aporte",
      meta: { align: "right" } as const,
      cell: ({ row }) => (
        <span className="tabular-nums text-subtitle">
          {row.original.aportaAlBalance
            ? aporte(row.original.percent)
            : "No aporta"}
        </span>
      ),
    },
  ];

  return (
    <>
      {data.length === 0 ? (
        <>
          <div className="overflow-hidden rounded-lg border border-border bg-card text-[13px] text-subtitle sm:hidden">
            <div className="border-b border-border px-3 py-2.5">
              <h2 className="text-[15.5px] text-header">Saldos</h2>
            </div>
            <div className="flex h-32 items-center justify-center">
              Sin datos disponibles
            </div>
          </div>
          <div className="hidden h-32 items-center justify-center rounded-lg border border-border bg-card text-[13px] text-subtitle sm:flex">
            Sin datos disponibles
          </div>
        </>
      ) : (
        <>
          {/* ── MOBILE (<sm): mismas filas que los movimientos ── */}
          <div className="sm:hidden">
            <div className="overflow-hidden rounded-lg border border-border bg-card">
              <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2.5">
                {titulo}
                {botonExportar}
              </div>
              <ul>
                {data.map((c) => {
                  const id = c.id;
                  const irA =
                    id != null && onIrACuenta
                      ? () => onIrACuenta(id)
                      : undefined;
                  return (
                    <li
                      key={c.id ?? c.name}
                      className="border-b border-border last:border-0"
                    >
                      <button
                        type="button"
                        onClick={irA}
                        className={cn(
                          "flex w-full items-center gap-2.5 px-3 py-2.5 text-left",
                          irA && "transition-colors hover:bg-muted/40"
                        )}
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={
                            c.color ? { backgroundColor: c.color } : undefined
                          }
                        />
                        <p className="min-w-0 flex-1 truncate text-[13px] font-medium leading-4.25 text-card-foreground">
                          {c.name}
                        </p>
                        <div className="shrink-0 text-right">
                          <p
                            className={cn(
                              "text-[15px] leading-4.75 tabular-nums",
                              c.saldoCuenta < 0
                                ? "text-danger"
                                : "text-card-foreground"
                            )}
                          >
                            {monto(c)}
                          </p>
                          <p className="text-[11px] leading-3.5 tabular-nums text-subtitle">
                            {c.aportaAlBalance
                              ? aporte(c.percent)
                              : "No aporta"}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>

          {/* ── Desde sm (640px): la tabla ── */}
          <div className="hidden sm:block">
            <div className="rounded-lg border border-border bg-card p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                {titulo}
                {botonExportar}
              </div>
              <DataTable
                columns={columns}
                data={data}
                pageSize={20}
                getRowId={(r) => String(r.id ?? r.name)}
                onRowClick={
                  onIrACuenta
                    ? (r) => {
                        if (r.id != null) onIrACuenta(r.id);
                      }
                    : undefined
                }
              />
            </div>
          </div>
        </>
      )}
    </>
  );
}
