"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
  type ReactNode,
} from "react";
import { usePlotArea, useXAxisScale } from "recharts";
import { cn, etiquetaFechaTooltip, numberToCurrency } from "@/lib/utils";
import type { SerieTooltip } from "./chart-tooltip";

/**
 * **Tooltip en línea** (2026-12-27, pedido del usuario): la info no va en un
 * recuadro flotante pegado al cursor sino **repartida arriba y abajo** de una
 * línea vertical que marca el período activo, en "chips" centrados sobre ella
 * (estilo Apple Weather de la imagen de referencia).
 *
 * Lo usan todos los gráficos con tooltip del dashboard (salvo los donuts):
 * - **Ingresos** (dos series): arriba chip de `Ingresos · mes` + monto y abajo
 *   chip de `Acumulado` + monto.
 * - **Gastos / Resultados** (una serie): arriba el rótulo `Serie · mes` y abajo
 *   el monto (ver `reservaEnLinea`).
 * - **Inicio** (mini gráfico del carrusel): misma versión en `compacto`.
 * - **Préstamos**: ver `ChipsPrestamo` en `prestamos-chart.tsx` (reusa estos
 *   helpers con la columna de la contraparte).
 *
 * - Ambos centrados en la línea y acotados al ancho **visible** (con el scroll
 *   horizontal el área de dibujo es más ancha que la ventana: se usa el
 *   `scrollerRef` para no cortar los chips contra el borde visible).
 *
 * La geometría sale de los hooks públicos de recharts 3 (`usePlotArea` y
 * `useXAxisScale`), igual que `DecoracionPorMes` en `line-chart.tsx`.
 */

/**
 * Respiro que se reserva dentro del SVG, arriba y abajo del área de dibujo:
 * - `conSecundarias`: Ingresos (chip con rótulo + monto arriba y otro abajo).
 * - `unaSerie`: Gastos/Resultados (rótulo arriba y monto abajo, como la imagen).
 * - `compacta`: mini gráfico del carrusel de Inicio (96 px): versión chica.
 */
export const RESERVA_EN_LINEA = {
  conSecundarias: { arriba: 64, abajo: 60 },
  unaSerie: { arriba: 40, abajo: 46 },
  compacta: { arriba: 22, abajo: 24 },
} as const;

/** Respiro que corresponde a un gráfico con tooltip en línea. */
export function reservaEnLinea(cantidadDeSeries: number, compacto = false) {
  if (compacto) return RESERVA_EN_LINEA.compacta;
  return cantidadDeSeries > 1
    ? RESERVA_EN_LINEA.conSecundarias
    : RESERVA_EN_LINEA.unaSerie;
}

/**
 * Contenido del `<Tooltip>` de recharts: no dibuja nada; sólo avisa al chart
 * qué mes está activo (hover/tap). Con `null` el chart vuelve al mes por
 * defecto (el último).
 */
export function CapturaActivaEnLinea({
  active,
  payload,
  label,
  onActivo,
}: {
  active?: boolean;
  payload?: ReadonlyArray<unknown>;
  label?: string | number;
  onActivo: (nombre: string | null) => void;
}) {
  const nombre =
    active && payload?.length && label != null ? String(label) : null;

  useLayoutEffect(() => {
    onActivo(nombre);
  }, [nombre, onActivo]);

  return null;
}

/** Bloque HTML centrado sobre la línea, acotado al área visible del gráfico. */
export function BloqueEnLinea({
  x,
  plotX,
  plotW,
  limiteIzq,
  limiteDer,
  anclaje,
  children,
}: {
  x: number;
  plotX: number;
  plotW: number;
  /** Extremos (en coordenadas del SVG) donde el bloque puede quedar centrado. */
  limiteIzq: number;
  limiteDer: number;
  anclaje: "arriba" | "abajo";
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => setAncho(el.offsetWidth);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const mitad = Math.min(ancho / 2, plotW / 2);
  const centro =
    limiteDer - limiteIzq >= mitad * 2
      ? Math.min(Math.max(x, limiteIzq + mitad), limiteDer - mitad)
      : (limiteIzq + limiteDer) / 2;
  if (!Number.isFinite(centro)) return null;

  return (
    <div
      ref={ref}
      className={cn(
        "pointer-events-none absolute whitespace-nowrap",
        anclaje === "arriba" ? "top-1" : "bottom-1"
      )}
      style={{ left: centro - plotX, transform: "translateX(-50%)" }}
    >
      {children}
    </div>
  );
}

/** Punto de color que identifica a cada serie en los chips. */
export function PuntoColor({ color }: { color: string }) {
  return (
    <span
      className="h-1.5 w-1.5 shrink-0 rounded-full"
      style={{ background: color }}
    />
  );
}

/** Chip con la estética del tooltip en línea (`compacto` para los mini gráficos). */
export function ChipEnLinea({
  compacto = false,
  className,
  children,
}: {
  compacto?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-2 border border-border bg-muted",
        compacto
          ? "rounded-lg px-2 py-0.5 shadow-md"
          : "rounded-xl px-3 py-1.5 shadow-lg",
        className
      )}
    >
      {children}
    </div>
  );
}

/**
 * Línea vertical + chips arriba/abajo, todo dentro del SVG del chart para que
 * acompañe la escala del eje X (y el scroll horizontal cuando lo hay).
 */
export function ChipsEnLinea({
  data,
  series,
  seleccion,
  currency = "ARS",
  altoEjeX,
  scrollerRef,
  conScroll = false,
  compacto = false,
}: {
  data: { name: string; value: number }[];
  series: SerieTooltip[];
  /** Mes activo por hover/tap; `null` ⇒ el último mes de la serie. */
  seleccion: string | null;
  currency?: string;
  /** Alto del eje X (para ubicar el chip de abajo debajo de los rótulos). */
  altoEjeX: number;
  /** Contenedor con scroll horizontal (para acotar los chips a lo visible). */
  scrollerRef?: RefObject<HTMLDivElement | null>;
  /** El gráfico tiene scroll horizontal (hay que medir la ventana visible). */
  conScroll?: boolean;
  /** Versión chica de los chips para mini gráficos (Inicio). */
  compacto?: boolean;
}) {
  const plot = usePlotArea();
  const xScale = useXAxisScale();
  const [visible, setVisible] = useState<{
    left: number;
    right: number;
  } | null>(null);

  useEffect(() => {
    const el = conScroll ? scrollerRef?.current : null;
    if (!el) {
      setVisible(null);
      return;
    }
    const medir = () => {
      setVisible((prev) => {
        if (el.scrollWidth <= el.clientWidth + 1) {
          return prev === null ? prev : null;
        }
        const next = {
          left: el.scrollLeft,
          right: el.scrollLeft + el.clientWidth,
        };
        return prev && prev.left === next.left && prev.right === next.right
          ? prev
          : next;
      });
    };
    medir();
    el.addEventListener("scroll", medir, { passive: true });
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", medir);
      ro.disconnect();
    };
  }, [conScroll, scrollerRef]);

  if (!plot || !xScale || !data.length || plot.width <= 0) return null;

  const fila =
    (seleccion ? data.find((d) => d.name === seleccion) : undefined) ??
    data[data.length - 1];
  const x = xScale(fila.name);
  if (x === undefined || !Number.isFinite(x)) return null;

  // Con scroll horizontal: si el mes activo quedó fuera de la ventana visible,
  // los chips se ocultan (acompañan a la línea, no quedan pegados al borde).
  if (visible && (x < visible.left - 0.5 || x > visible.right + 0.5)) {
    return null;
  }
  const limiteIzq = visible ? Math.max(plot.x, visible.left) : plot.x;
  const limiteDer = visible
    ? Math.min(plot.x + plot.width, visible.right)
    : plot.x + plot.width;

  const principal = series[0];
  const secundarias = series.slice(1);
  const soloPrincipal = secundarias.length === 0;
  const reserva = reservaEnLinea(series.length, compacto);
  const valorDe = (dataKey: string) =>
    Number((fila as unknown as Record<string, unknown>)[dataKey]) || 0;
  const mes = etiquetaFechaTooltip(fila.name);
  const rotuloPrincipal = [principal.label, mes].filter(Boolean).join(" · ");
  const yEje = plot.y + plot.height;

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
        x={plot.x}
        y={0}
        width={plot.width}
        height={plot.y}
        pointerEvents="none"
      >
        <div className="relative h-full w-full">
          <BloqueEnLinea
            x={x}
            plotX={plot.x}
            plotW={plot.width}
            limiteIzq={limiteIzq}
            limiteDer={limiteDer}
            anclaje="abajo"
          >
            {soloPrincipal ? (
              // Una sola serie: arriba va el rótulo (serie · mes) y el monto va
              // abajo, como la imagen de referencia (período arriba, valor abajo).
              <ChipEnLinea compacto={compacto}>
                <PuntoColor color={principal.color} />
                <span
                  className={cn(
                    "font-medium leading-none text-subtitle",
                    compacto ? "text-[10px]" : "text-[11px]"
                  )}
                >
                  {rotuloPrincipal}
                </span>
              </ChipEnLinea>
            ) : (
              <ChipEnLinea compacto={compacto}>
                <PuntoColor color={principal.color} />
                <div className="flex flex-col items-start leading-none">
                  <span className="text-[10px] font-medium text-subtitle">
                    {rotuloPrincipal}
                  </span>
                  <span className="mt-1 text-[15px] font-semibold text-card-foreground tabular-nums">
                    {numberToCurrency(valorDe(principal.dataKey), currency)}
                  </span>
                </div>
              </ChipEnLinea>
            )}
          </BloqueEnLinea>
        </div>
      </foreignObject>

      <foreignObject
        x={plot.x}
        y={yEje + altoEjeX}
        width={plot.width}
        height={reserva.abajo}
        pointerEvents="none"
      >
        <div className="relative h-full w-full">
          <BloqueEnLinea
            x={x}
            plotX={plot.x}
            plotW={plot.width}
            limiteIzq={limiteIzq}
            limiteDer={limiteDer}
            anclaje="arriba"
          >
            {soloPrincipal ? (
              <ChipEnLinea compacto={compacto}>
                <PuntoColor color={principal.color} />
                <span
                  className={cn(
                    "font-semibold leading-none text-card-foreground tabular-nums",
                    compacto ? "text-[12px]" : "text-[15px]"
                  )}
                >
                  {numberToCurrency(valorDe(principal.dataKey), currency)}
                </span>
              </ChipEnLinea>
            ) : (
              <div className="flex flex-col items-start gap-1.5">
                {secundarias.map((s) => (
                  <ChipEnLinea key={s.dataKey} compacto={compacto}>
                    <PuntoColor color={s.color} />
                    <div className="flex flex-col items-start leading-none">
                      <span className="text-[10px] font-medium text-subtitle">
                        {s.label}
                      </span>
                      <span
                        className="mt-1 text-[15px] font-semibold tabular-nums"
                        style={{ color: s.color }}
                      >
                        {numberToCurrency(valorDe(s.dataKey), currency)}
                      </span>
                    </div>
                  </ChipEnLinea>
                ))}
              </div>
            )}
          </BloqueEnLinea>
        </div>
      </foreignObject>
    </>
  );
}
