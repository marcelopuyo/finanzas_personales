"use client";

import type { ReactNode } from "react";
import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  useOffset,
  usePlotArea,
  useXAxisScale,
} from "recharts";
import { numberToCurrency } from "@/lib/utils";
import { fraseContraparte } from "@/lib/prestamos";
import { useHideTooltipOnTouch } from "./use-hide-tooltip-on-touch";
import {
  BloqueEnLinea,
  CapturaActivaEnLinea,
  ChipEnLinea,
  PuntoColor,
} from "./tooltip-en-linea";

export interface PrestamoSerie {
  /** dataKey de la serie (una por préstamo). */
  key: string;
  /** Campo `detalle` del préstamo (se muestra en el tooltip). */
  detalle: string;
  /** ISO de la moneda del préstamo (agrupa en barras independientes). */
  currency: string;
  /** Sentido: `otorgado` (me deben → verde, hacia arriba) ·
      `obtenido` (yo debo → rojo, hacia abajo). */
  sentido: string;
}

interface PrestamosChartProps {
  /** Título del panel. Opcional si se pasa `encabezado`. */
  title?: string;
  data: Record<string, string | number>[];
  series: PrestamoSerie[];
  height?: number;
  className?: string;
  badge?: ReactNode;
  /** Acción (menú) alineada a la derecha del encabezado del panel. */
  action?: ReactNode;
  /**
   * **Reemplaza TODO el encabezado del panel** (mismo criterio que
   * `line-chart.tsx`, 2026-10-01 · `rediseno-ui`). Con `null`, el panel no pinta
   * ningún encabezado.
   */
  encabezado?: ReactNode;
  /** Mantiene visible el tooltip tras tocar una barra en mobile. */
  tooltipPersistenteEnTap?: boolean;
}

/** Respiro arriba (chip con la contraparte) y alto de cada fila del chip de abajo. */
const RESERVA_PRESTAMOS_ARRIBA = 40;
/** Alto que ocupa cada préstamo en el chip de abajo (detalle + monto/dirección). */
const ALTO_FILA_PRESTAMO = 29;
/** Máximo de préstamos listados en el chip de abajo (el resto va como "+N más"). */
const MAX_FILAS_PRESTAMO = 4;

/**
 * Tooltip **en línea** del gráfico de préstamos (2026-12-27, mismo estilo que
 * el Histórico de Ingresos): línea vertical sobre la columna de la contraparte
 * activa y chips centrados sobre ella — arriba la contraparte, abajo cada
 * préstamo activo con su saldo (en valor absoluto, en la moneda del préstamo) y
 * la dirección (*te debe* / *le debés*).
 *
 * La geometría sale de los hooks públicos de recharts 3 (`usePlotArea`,
 * `useXAxisScale` y `useOffset`); la X es una escala de bandas ⇒ el centro de la
 * columna es `scale(nombre) + bandwidth / 2`.
 */
function ChipsPrestamo({
  data,
  series,
  seleccion,
  reservaAbajo,
}: {
  data: Record<string, string | number>[];
  series: PrestamoSerie[];
  /** Contraparte activa por hover/tap; `null` ⇒ la primera de la serie. */
  seleccion: string | null;
  reservaAbajo: number;
}) {
  const plot = usePlotArea();
  const xScale = useXAxisScale();
  const offset = useOffset();
  if (!plot || !xScale || !offset || !data.length) return null;

  const nombre =
    seleccion && data.some((d) => String(d.name) === seleccion)
      ? seleccion
      : String(data[0].name);
  const fila = data.find((d) => String(d.name) === nombre) ?? data[0];

  // La X es una escala de bandas: `position: "middle"` devuelve el centro de la
  // columna de la contraparte (con escala de puntos el segundo argumento se ignora).
  const x = xScale(nombre, { position: "middle" });
  if (x === undefined || !Number.isFinite(x)) return null;

  const items = series
    .map((s) => ({ ...s, monto: Math.abs(Number(fila[s.key]) || 0) }))
    .filter((it) => it.monto > 0);
  const visibles = items.slice(0, MAX_FILAS_PRESTAMO);
  const restantes = items.length - visibles.length;

  // Todo el ancho del chart (incluye los ejes Y): los chips pueden ser más
  // anchos que el área de dibujo sin quedar recortados por el foreignObject.
  const anchoChart = plot.x + plot.width + offset.right;
  const yEje = plot.y + plot.height;
  const altoEjeX = Math.max(0, offset.bottom - reservaAbajo);

  return (
    <>
      <line
        x1={x}
        y1={plot.y}
        x2={x}
        y2={yEje}
        stroke="var(--card-foreground)"
        strokeWidth={1}
        strokeOpacity={0.9}
        pointerEvents="none"
      />

      <foreignObject
        x={0}
        y={0}
        width={anchoChart}
        height={plot.y}
        pointerEvents="none"
      >
        <div className="relative h-full w-full">
          <BloqueEnLinea
            x={x}
            plotX={0}
            plotW={anchoChart}
            limiteIzq={0}
            limiteDer={anchoChart}
            anclaje="abajo"
          >
            <ChipEnLinea>
              <span className="max-w-[200px] truncate text-[11px] font-medium leading-none text-subtitle">
                {nombre}
              </span>
            </ChipEnLinea>
          </BloqueEnLinea>
        </div>
      </foreignObject>

      {items.length > 0 && (
        <foreignObject
          x={0}
          y={yEje + altoEjeX}
          width={anchoChart}
          height={reservaAbajo}
          pointerEvents="none"
        >
          <div className="relative h-full w-full">
            <BloqueEnLinea
              x={x}
              plotX={0}
              plotW={anchoChart}
              limiteIzq={0}
              limiteDer={anchoChart}
              anclaje="arriba"
            >
              <ChipEnLinea className="items-start">
                <div className="flex flex-col items-start gap-1 leading-none">
                  {visibles.map((it) => {
                    const color =
                      it.sentido === "obtenido"
                        ? "var(--danger)"
                        : "var(--success)";
                    return (
                      <div
                        key={it.key}
                        className="flex items-start gap-1.5 whitespace-nowrap"
                      >
                        <span className="mt-0.5">
                          <PuntoColor color={color} />
                        </span>
                        <div className="flex flex-col items-start leading-none">
                          <span className="max-w-[120px] truncate text-[10px] font-medium text-subtitle">
                            {it.detalle}
                          </span>
                          <span className="mt-0.5 flex items-center gap-1 whitespace-nowrap">
                            <span
                              className="text-[13px] font-semibold tabular-nums"
                              style={{ color }}
                            >
                              {numberToCurrency(it.monto, it.currency)}
                            </span>
                            <span className="text-[10px] text-subtitle">
                              · {fraseContraparte(it.sentido)}
                            </span>
                          </span>
                        </div>
                      </div>
                    );
                  })}
                  {restantes > 0 && (
                    <span className="pl-3 text-[10px] font-medium text-subtitle">
                      +{restantes} préstamo{restantes === 1 ? "" : "s"} más
                    </span>
                  )}
                </div>
              </ChipEnLinea>
            </BloqueEnLinea>
          </div>
        </foreignObject>
      )}
    </>
  );
}

/**
 * Gráfico de préstamos pendientes **divergente**: el eje X son las
 * CONTRAPARTES; por cada moneda distinta se dibuja una barra independiente
 * (agrupadas sobre la contraparte) y los préstamos de la misma contraparte y
 * moneda se apilan como segmentos.
 *
 * El **saldo pendiente** se grafica FIRMADO por el sentido: hacia ARRIBA y en
 * verde lo que ME DEBEN (otorgados), hacia ABAJO y en rojo lo que YO DEBO
 * (obtenidos) — con una línea de cero en el medio. Cada moneda tiene su PROPIO
 * eje Y con **dominio simétrico** (`[-max, max]`), así el cero queda siempre en
 * el medio y las dos zonas se leen igual en todas las monedas.
 *
 * 🧾 Tooltip **en línea** (2026-12-27): línea vertical sobre la columna activa
 * y chips arriba/abajo (ver `ChipsPrestamo`). Por defecto queda activa la
 * **primera** contraparte; el hover/tap mueve la línea. El espacio de los chips
 * se suma al `height` de la serie (esa prop es el alto del área de dibujo).
 */
export function PrestamosChart({
  title,
  data,
  series,
  height = 300,
  className = "",
  badge,
  action,
  encabezado,
  tooltipPersistenteEnTap = false,
}: PrestamosChartProps) {
  const touchReset = useHideTooltipOnTouch({
    mantenerTooltipEnTap: tooltipPersistenteEnTap,
  });
  /** Contraparte activa por hover/tap (`null` ⇒ la primera del gráfico). */
  const [seleccion, setSeleccion] = useState<string | null>(null);
  /**
   * Espacio reservado abajo para el chip de préstamos: depende de la CANTIDAD
   * de series (estático, no de la contraparte activa) para que las barras no
   * se muevan al mover el hover; admite hasta `MAX_FILAS_PRESTAMO` + "+N más".
   */
  const filasReserva =
    Math.min(series.length, MAX_FILAS_PRESTAMO) +
    (series.length > MAX_FILAS_PRESTAMO ? 1 : 0);
  const reservaAbajo =
    16 + ALTO_FILA_PRESTAMO * Math.max(1, filasReserva);
  const header =
    encabezado !== undefined ? (
      encabezado
    ) : (
    <div className="relative mb-4 pr-8">
      {/* El título + badges pueden ocupar varias líneas en mobile; el menú (⋮)
          se ancla SIEMPRE al ángulo superior derecho del panel. */}
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[16px] text-header">{title}</h3>
        {badge}
      </div>
      {/* Leyenda de las dos zonas del gráfico divergente (arriba/abajo). */}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-subtitle">
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-full"
            style={{ background: "var(--success)" }}
            aria-hidden="true"
          />
          me deben
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-full"
            style={{ background: "var(--danger)" }}
            aria-hidden="true"
          />
          yo debo
        </span>
      </div>
      {action && (
        <div className="absolute right-0 top-0 flex items-center">{action}</div>
      )}
    </div>
  );

  if (!data.length) {
    return (
      <div className={`rounded-lg border border-border bg-card p-5 ${className}`}>
        {header}
        <div className="flex h-64 items-center justify-center text-[13px] text-subtitle">
          Sin datos disponibles
        </div>
      </div>
    );
  }

  // Monedas presentes en los préstamos: un eje Y por moneda (orden alfabético,
  // la primera a la izquierda y el resto a la derecha).
  const currencies = Array.from(
    new Set(series.map((s) => s.currency))
  ).sort();

  // Máximo ABSOLUTO por moneda (sumando los segmentos del mismo signo de cada
  // contraparte): define el dominio SIMÉTRICO `[-max, max]` de cada eje. Así el
  // cero queda siempre en el medio, la línea de cero es una sola en pantalla y
  // las zonas "me deben" (arriba) / "yo debo" (abajo) se leen igual con
  // cualquier moneda.
  const maxAbsPorMoneda = new Map<string, number>();
  data.forEach((row) => {
    const positivos = new Map<string, number>();
    const negativos = new Map<string, number>();
    series.forEach((s) => {
      const v = Number(row[s.key] ?? 0);
      if (v > 0) {
        positivos.set(s.currency, (positivos.get(s.currency) ?? 0) + v);
      } else if (v < 0) {
        negativos.set(s.currency, (negativos.get(s.currency) ?? 0) + -v);
      }
    });
    [...positivos, ...negativos].forEach(([currency, v]) => {
      maxAbsPorMoneda.set(currency, Math.max(maxAbsPorMoneda.get(currency) ?? 0, v));
    });
  });

  return (
    <div
      onTouchStart={touchReset.onTouchStart}
      onTouchMoveCapture={touchReset.onTouchMoveCapture}
      onTouchEnd={touchReset.onTouchEnd}
      onTouchCancel={touchReset.onTouchCancel}
      className={`rounded-lg border border-border bg-card p-5 ${className}`}
    >
      {header}
      {/* El alto de la serie no cambia: los márgenes del tooltip en línea se
          suman al contenedor (el panel crece solo lo que ocupan los chips). */}
      <ResponsiveContainer
        width="100%"
        height={height + RESERVA_PRESTAMOS_ARRIBA + reservaAbajo}
      >
        <BarChart
          data={data}
          barGap={2}
          barCategoryGap="25%"
          margin={{
            top: RESERVA_PRESTAMOS_ARRIBA,
            right: 5,
            bottom: reservaAbajo,
            left: 5,
          }}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            vertical={false}
            stroke="var(--border)"
          />
          <XAxis
            dataKey="name"
            tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
            axisLine={false}
            tickLine={false}
          />
          {/* Un eje Y por moneda (cada moneda tiene su propia escala): la
              primera a la izquierda y el resto a la derecha. Dominio simétrico
              para que el cero quede en el medio. Los ticks van en valor
              ABSOLUTO (el signo lo da la zona del gráfico). */}
          {currencies.map((c, i) => (
            <YAxis
              key={c}
              yAxisId={c}
              orientation={i === 0 ? "left" : "right"}
              domain={[
                -(maxAbsPorMoneda.get(c) ?? 1),
                maxAbsPorMoneda.get(c) ?? 1,
              ]}
              tickFormatter={(v) => String(Math.abs(Number(v)))}
              tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
              axisLine={false}
              tickLine={false}
              width={52}
              label={{
                value: c,
                angle: -90,
                position: i === 0 ? "insideLeft" : "insideRight",
                offset: 10,
                style: {
                  fontSize: 11,
                  fill: "var(--muted-foreground)",
                  fontWeight: 400,
                },
              }}
            />
          ))}
          {/* Línea de cero: separa "me deben" (arriba) de "yo debo" (abajo). */}
          <ReferenceLine
            y={0}
            yAxisId={currencies[0]}
            stroke="var(--border)"
          />
          <Tooltip
            cursor={false}
            content={<CapturaActivaEnLinea onActivo={setSeleccion} />}
          />
          {series.map((s) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.detalle}
              yAxisId={s.currency}
              stackId={s.currency}
              // Verde lo que me deben (otorgado) · rojo lo que yo debo (obtenido).
              fill={s.sentido === "obtenido" ? "var(--danger)" : "var(--success)"}
              stroke="var(--card)"
              strokeWidth={2}
              radius={[0, 0, 0, 0]}
              activeBar={false}
              isAnimationActive={false}
            />
          ))}
          {/* Tooltip en línea: línea vertical en la columna + chips arriba/abajo. */}
          <ChipsPrestamo
            data={data}
            series={series}
            seleccion={seleccion}
            reservaAbajo={reservaAbajo}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
