"use client";

import type { ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  LineChart,
  Line,
  Area,
  ComposedChart,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  usePlotArea,
  useXAxisScale,
  useYAxisScale,
} from "recharts";
import { ChartTooltip, type SerieTooltip } from "./chart-tooltip";
import {
  CapturaActivaEnLinea,
  ChipsEnLinea,
  reservaEnLinea,
} from "./tooltip-en-linea";
import { useHideTooltipOnTouch } from "./use-hide-tooltip-on-touch";
import { mesAnioCorto } from "@/lib/mes-etiqueta";
import { cn } from "@/lib/utils";

/** Una **serie secundaria** de `EvolutionChart` (comparación). */
export interface SerieSecundaria {
  /**
   * `dataKey` del dato extra de cada fila de `data` (además de `name` y
   * `value`), ej. `"ingresos"`. Recharts lo lee del objeto, por eso `data` no
   * necesita declararlo.
   */
  key: string;
  /** Rótulo de la serie en la leyenda y el tooltip. */
  label: string;
  /** Color del trazo (default `var(--muted-foreground)`). */
  color?: string;
  /** Trazo punteado, p. ej. `"6 4"` (default continuo). */
  dash?: string;
  /** Opacidad del trazo (default `0.55` para las comparaciones). */
  opacity?: number;
  /** Grosor del trazo (default `1.2`). */
  strokeWidth?: number;
  /**
   * Se pinta **encima** de la serie principal. Por defecto va debajo, con menos
   * jerarquía; la línea acumulada de Ingresos necesita quedar visible sobre el
   * sombreado.
   */
  encima?: boolean;
}

interface EvolutionChartProps {
  /** Título del panel. Opcional si se pasa `encabezado`. */
  title?: string;
  /** Filas del gráfico: `name` (eje X) + `value` (serie principal). */
  data: { name: string; value: number }[];
  color?: string;
  /** Px del área del gráfico (o `"100%"` para llenar un contenedor con alto). */
  height?: number | `${number}%`;
  className?: string;
  action?: ReactNode;
  badge?: ReactNode;
  area?: boolean;
  /** Código ISO para formatear el tooltip (default ARS). */
  currency?: string;
  /** Mantiene visible el tooltip después de tocar un punto en mobile. */
  tooltipPersistenteEnTap?: boolean;
  /**
   * **Reemplaza TODO el encabezado del panel** (2026-10-01, `rediseno-ui`): el
   * rediseño deja dentro del panel solo su **selector de pestañas**, y el título,
   * el badge, los Filtros y el ⋯ pasan a una **fila suelta arriba de la pantalla**
   * (`dashboard-client.tsx`). Con `null` el panel no pinta ningún encabezado.
   */
  encabezado?: ReactNode;
  /**
   * **Sin el recuadro del panel** (fondo, borde y padding): lo usa la **banda de
   * Inicio** (2026-10-02), donde el gráfico va a sangre sobre el hero.
   */
  sinRecuadro?: boolean;
  /**
   * **Modo mínimo** (banda de Inicio): deja **solo la serie** — sin rótulos de
   * los ejes X/Y ni líneas horizontales de grilla (el tooltip sigue andando).
   */
  minimo?: boolean;  /**
   * **El dedo sobre el gráfico NO arrastra el contenedor horizontal**
   * (`touch-action: pan-y`): lo usa la **banda de Inicio**, donde el pedido del
   * usuario (2026-10-03) es que el gesto lateral sobre el gráfico **scrubbee el
   * tooltip en vez de mover el carrusel**. El scroll vertical sigue normal.
   */
  sinScrollLateral?: boolean;
  /**
   * **Series secundarias** (2026-10-09, panel Resultados): por defecto se dibujan
   * con **menos jerarquía** que la principal — trazo fino y semitransparente,
   * **sin relleno** y **sin puntos** — y **debajo** de ella. Cada serie puede
   * cambiar grosor, opacidad, punteado (`dash`) y pintarse `encima`. Si el dato
   * viene **en negativo** (gastos), la línea se dibuja **bajo el eje**.
   * Con al menos una, el tooltip pasa a listar **una fila por serie** (la leyenda
   * se puede ocultar con `sinLeyenda`).
   */
  seriesSecundarias?: SerieSecundaria[];
  /**
   * Rótulo de la serie **principal** en la leyenda y el tooltip (default
   * `"Total"`). Sólo se usa cuando hay `seriesSecundarias`.
   */
  etiquetaPrincipal?: string;
  /**
   * **Oculta la leyenda** de las series secundarias (2026-12-07, Ingresos):
   * el usuario la quiere sin leyenda, sólo con el tooltip.
   */
  sinLeyenda?: boolean;
  /**
   * **Scroll horizontal a partir de N puntos** (2026-10-09): con **más puntos que
   * este umbral** el gráfico deja de comprimirse — se dibuja a `n × 56 px` dentro
   * de un contenedor que scrollea — y el **eje Y queda FIJO** a la izquierda (un
   * gráfico "regla" del ancho justo del eje, alineado con el que scrollea: mismo
   * alto de eje X y mismo **dominio**, que se calcula una vez para los dos).
   * Sin la prop el gráfico **no scrollea nunca** (sparklines de las tarjetas,
   * banda de Inicio).
   * ⚠️ Con scroll, el dedo **arrastra el gráfico** en horizontal (es lo que
   * permite moverse). `tooltipPersistenteEnTap` fija el tooltip con un toque;
   * el arrastre sigue reservado para navegar el historial.
   */
  scrollDesde?: number;
  /** Ancho reservado al eje Y, útil para compactarlo en gráficos concretos. */
  anchoEjeY?: number;
  /** Tamaño de fuente de las etiquetas del eje Y. */
  tamanoEjeY?: number;
  /**
   * **Valor de cada mes dibujado sobre el gráfico** (2026-10-31, panel
   * Resultados): un **separador vertical tenue** por mes (eje X → tope del área),
   * una **vertical punteada** del eje X hasta cada punto y un **badge con el
   * valor** encima del punto. Da la lectura "de un vistazo" sin abrir el tooltip.
   * ⚠️ Con esta prop, en pantallas chicas se ven **5 meses** en vez de 8
   * (`max-sm:[--meses-visibles:5]`): la columna pasa de ~36 px a ~50 px para que
   * los badges de meses consecutivos no se toquen.
   */
  valoresPorMes?: boolean;
  /**
   * **Tooltip en línea** (2026-12-27, Histórico de Ingresos): en vez del
   * recuadro flotante, la info se reparte **arriba y abajo** de una línea
   * vertical en dos chips centrados sobre ella (ver `tooltip-en-linea.tsx`).
   * Reserva espacio arriba/abajo dentro del SVG, así que conviene pasar un
   * `height` un poco mayor (340). Por defecto queda seleccionado el último mes
   * y el hover/tap mueve la línea; al salir vuelve al último.
   */
  tooltipEnLinea?: boolean;
}

/** Ancho del carril del **eje Y fijo** (los rótulos tipo `-250000` entran justos). */
const ANCHO_EJE_Y = 56;

/**
 * **Meses que entran en pantalla** cuando el gráfico scrollea (2026-10-10): el
 * ancho del gráfico se calcula como `n / 8` del ancho del contenedor ⇒ la columna
 * de cada mes mide **1/8 del viewport** y siempre se ven 8 (independiente del
 * tamaño del celular, y sin medir nada con JS).
 */
const MESES_VISIBLES = 8;

/**
 * Alto reservado por el **eje X**, igual en los DOS gráficos del scroll: si
 * difiriera, las áreas de dibujo no coincidirían y las líneas no caerían sobre
 * las líneas de la grilla. Son los 30 px de recharts + 4 para que la **segunda
 * línea** del rótulo en dos líneas (`TickMesAnio`) no se corte.
 */
const ALTO_EJE_X = 34;

/**
 * Rótulo del eje X **en dos líneas** (`mes` arriba, `año` abajo) para los gráficos
 * que **scrollean** (2026-10-10): con **8 columnas** visibles la banda mide ~34 px
 * en un celular y `"oct-26"` mide ~35 px ⇒ **no entra** y recharts escondía uno de
 * cada dos meses (se veían 4 rótulos para 8 meses). En dos líneas cada rótulo mide
 * ~21 px: entran los **8** (se fuerza con `interval={0}`) y el año sigue a la
 * vista. Cualquier etiqueta que no sea `mes-aaaa` se muestra en una línea.
 */
function TickMesAnio({
  x,
  y,
  payload,
}: {
  x?: number;
  y?: number;
  payload?: { value?: string | number };
}) {
  const valor = String(payload?.value ?? "");
  const partes = /^(\p{L}{3,4})-(\d{4})$/u.exec(valor);
  if (!partes) {
    return (
      <text x={x} y={y} dy={14} textAnchor="middle" fontSize={12} fill="var(--muted-foreground)">
        {valor}
      </text>
    );
  }
  return (
    <g transform={`translate(${x},${y})`}>
      <text x={0} dy={12} textAnchor="middle" fontSize={11} fill="var(--muted-foreground)">
        {partes[1]}
      </text>
      <text x={0} dy={23} textAnchor="middle" fontSize={9} fill="var(--muted-foreground)">
        {partes[2].slice(2)}
      </text>
    </g>
  );
}

/** Ancho aproximado del texto del badge a 10 px (los dígitos de Inter miden ~5,4 px). */
function anchoBadge(texto: string) {
  return Math.round(texto.length * 5.45 + 10);
}

/**
 * Sombra del área **hasta el eje X** (2026-10-31).
 *
 * El gradiente por defecto de `EvolutionChart` es `objectBoundingBox`: se mapea
 * al **bbox del path**, y con datos altos sobre un eje que arranca en 0 el
 * degradado se apaga ~25 % **antes** del eje (medido: y≈426 contra un eje en
 * y≈561) ⇒ la sombra "se corta" en una línea horizontal. Este gradiente va en
 * **`userSpaceOnUse`**, del tope del área de dibujo al eje, así el degradado
 * muere exactamente sobre el eje X.
 */
function SombraHastaEje({ color, id }: { color: string; id: string }) {
  const plot = usePlotArea();
  if (!plot) return null;
  return (
    <defs>
      <linearGradient
        id={id}
        gradientUnits="userSpaceOnUse"
        x1={0}
        y1={plot.y}
        x2={0}
        y2={plot.y + plot.height}
      >
        <stop offset="0%" stopColor={color} stopOpacity={0.4} />
        <stop offset="45%" stopColor={color} stopOpacity={0.26} />
        <stop offset="80%" stopColor={color} stopOpacity={0.12} />
        <stop offset="100%" stopColor={color} stopOpacity={0} />
      </linearGradient>
    </defs>
  );
}

/**
 * Valor del badge **sin símbolo de moneda** (2026-10-31): con el símbolo no entra
 * en una columna de ~50 px. Sin decimales si no hacen falta (`1.980`), con hasta
 * dos cuando los hay (`12,5`).
 */
function valorCorto(valor: number) {
  return valor.toLocaleString("es-AR", { maximumFractionDigits: 2 });
}

/**
 * **Decoración por mes** del gráfico (2026-10-31, panel Resultados).
 *
 * - `solo="separadores"`: una línea vertical tenue por mes, del eje X al **tope**
 *   del área de dibujo. Se pinta **antes** de las series para que quede detrás
 *   (misma jerarquía que la grilla).
 * - `solo="valores"`: la vertical **punteada** desde el eje X hasta cada punto y
 *   el **badge con el valor** encima del punto. Se pinta **después**, arriba de
 *   todo (si no, el área lo tapa).
 *
 * La geometría sale de los hooks públicos de recharts 3 (`usePlotArea` y las
 * escalas de los ejes). ⛔ No usar `Customized`: está deprecado en v3 y
 * desaparece en v4.
 */
function DecoracionPorMes({
  data,
  color,
  solo,
}: {
  data: { name: string; value: number }[];
  color: string;
  solo: "separadores" | "valores";
}) {
  const plot = usePlotArea();
  const xScale = useXAxisScale();
  const yScale = useYAxisScale();

  // Primer render: el chart todavía no midió ⇒ no hay geometría.
  if (!plot || !xScale) return null;

  /**
   * Eje X "real" = **la línea del cero**. Con datos negativos el dominio baja de
   * 0 y el borde del área de dibujo ya no es el eje: el tallo de cada mes tiene
   * que nacer en `y(0)` (con todo positivo coincide con el borde).
   */
  const base = yScale?.(0) ?? plot.y + plot.height;

  if (solo === "separadores") {
    return (
      <g aria-hidden>
        {data.map((d) => {
          const x = xScale(d.name);
          if (x === undefined) return null;
          return (
            <line
              key={`sep-${d.name}`}
              x1={x}
              y1={plot.y}
              x2={x}
              y2={base}
              stroke="var(--border)"
              strokeWidth={1}
              strokeDasharray="3 3"
              opacity={0.55}
            />
          );
        })}
      </g>
    );
  }

  if (!yScale) return null;

  const ALTO_BADGE = 16;
  /**
   * Aire entre el punto y el badge. **Positivos:** el badge va arriba de la
   * línea (por fuera del área sombreada). **Negativos:** va **debajo** del punto,
   * también por fuera del área (2026-10-31).
   */
  const SEPARACION_BADGE = 17;

  return (
    <g aria-hidden>
      {data.map((d) => {
        const x = xScale(d.name);
        const y = yScale(d.value);
        if (x === undefined || y === undefined) return null;

        const texto = valorCorto(d.value);
        const ancho = anchoBadge(texto);
        // El badge se mantiene **dentro del área de dibujo**: si no, el del
        // primer y el del último mes se salen y el SVG los recorta.
        const cx = Math.min(
          Math.max(x, plot.x + ancho / 2),
          plot.x + plot.width - ancho / 2
        );
        const negativo = d.value < 0;
        const cy = negativo
          ? Math.min(y + SEPARACION_BADGE, plot.y + plot.height - ALTO_BADGE / 2)
          : Math.max(y - SEPARACION_BADGE, plot.y + ALTO_BADGE / 2);

        return (
          <g key={`val-${d.name}`}>
            <line
              x1={x}
              y1={base}
              x2={x}
              y2={y}
              stroke={color}
              strokeWidth={1.2}
              strokeDasharray="2 3"
              strokeOpacity={0.38}
              strokeLinecap="round"
            />
            {/* Fondo y borde propios (`--chart-value-*`, no `--muted`/`--border`):
                el chip tiene que distinguirse del panel y del área sombreada en
                las DOS paletas. En oscuro es más claro que la tarjeta y el texto
                va en blanco pleno (2026-11-06, pedido del usuario). */}
            <rect
              x={cx - ancho / 2}
              y={cy - ALTO_BADGE / 2}
              width={ancho}
              height={ALTO_BADGE}
              rx={4}
              fill="var(--chart-value-bg)"
              stroke="var(--chart-value-border)"
            />
            <text
              x={cx}
              y={cy + 3.6}
              textAnchor="middle"
              fontSize={10}
              fontWeight={600}
              fill="var(--chart-value-fg)"
            >
              {texto}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/**
 * **Umbral que usan los paneles del dashboard** para pasar `scrollDesde`: desde
 * **13 meses** el gráfico ya no entra cómodo en un celular (8 columnas visibles ⇒
 * con 8 meses o menos el gráfico entra entero y **no** hay scroll).
 */
export const MESES_SCROLL = 12;

export function EvolutionChart({
  title,
  data,
  color = "var(--primary)",
  height = 300,
  className = "",
  action,
  badge,
  area = false,
  currency,
  tooltipPersistenteEnTap = false,
  encabezado,
  sinRecuadro = false,
  minimo = false,
  sinScrollLateral = false,
  seriesSecundarias,
  etiquetaPrincipal = "Total",
  sinLeyenda = false,
  scrollDesde,
  anchoEjeY = ANCHO_EJE_Y,
  tamanoEjeY = 12,
  valoresPorMes = false,
  tooltipEnLinea = false,
}: EvolutionChartProps) {
  /** Mes seleccionado por hover/tap para el tooltip en línea (`null` ⇒ último). */
  const [seleccionEnLinea, setSeleccionEnLinea] = useState<string | null>(null);
  /** Tooltip en línea activo (no aplica con `valoresPorMes`). */
  const tooltipEnLineaActivo = tooltipEnLinea && !valoresPorMes;
  /**
   * Respiro arriba/abajo reservado para los chips (mismo en los DOS charts):
   * una-serie en Gastos/Resultados y versión chica en modo mínimo (Inicio).
   */
  const reservaChips = reservaEnLinea(
    1 + (seriesSecundarias?.length ?? 0),
    minimo
  );
  const margenGrafico = tooltipEnLineaActivo
    ? {
        top: reservaChips.arriba,
        right: 0,
        bottom: reservaChips.abajo,
        left: 0,
      }
    : undefined;
  /** Wrapper: con `sinRecuadro` queda transparente (banda de Inicio). */
  const caja = sinRecuadro
    ? className
    : `rounded-lg border border-border bg-card p-5 ${className}`;

  /** **Scroll horizontal** activo: más puntos que el umbral y no es el modo mínimo. */
  const conScroll =
    !minimo && scrollDesde !== undefined && data.length > scrollDesde;

  /**
   * Tooltip al levantar el dedo en mobile (ver el hook). Va en toda la tarjeta
   * porque el encabezado (pestañas + ⋯) viaja dentro de ella.
   */
  const touchReset = useHideTooltipOnTouch({
    mantenerTooltipEnTap: tooltipPersistenteEnTap,
  });

  /**
   * 📌 **El gráfico abre por el final** (el mes actual a la derecha) cuando
   * scrollea (2026-10-10): si no, con 15 meses se veía primero **ago-2025** y el
   * mes en curso quedaba fuera de pantalla. Se re-ancla cuando cambia la cantidad
   * de puntos (filtros), **no** en cada render, para no pelear con el dedo del
   * usuario; el `requestAnimationFrame` cubre el primer pintado (donde el ancho
   * del contenedor todavía se está asentando).
   */
  const scrollerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!conScroll) return;
    const el = scrollerRef.current;
    if (!el) return;
    const alFinal = () => {
      el.scrollLeft = el.scrollWidth;
    };
    alFinal();
    const raf = requestAnimationFrame(alFinal);
    return () => cancelAnimationFrame(raf);
  }, [conScroll, data.length]);

  /**
   * 📈 **Dominio ajustado a los datos** (2026-10-03, bug reportado en prod): con el
   * dominio por defecto (`[0, auto]`) una serie de **saldos altos y con poca
   * variación** queda aplastada contra el borde superior —el caso real de las
   * cuentas: 2 puntos, 4.700 → 6.000 ⇒ la curva quedaba a 17px del techo de 128 y
   * el gráfico **se veía vacío**—. En el **modo mínimo** (banda de Inicio) se usa el
   * rango real con un 15% de aire, así la tendencia ocupa todo el alto.
   * ⚠️ Con todos los valores iguales (o uno solo) el rango sería 0 ⇒ se fuerza un
   * aire mínimo para que el eje no colapse.
   */
  const dominio = useMemo<[number, number] | undefined>(() => {
    if (!minimo || data.length === 0) return undefined;
    const valores = data.map((d) => d.value);
    const min = Math.min(...valores);
    const max = Math.max(...valores);
    const aire = (max - min) * 0.15 || Math.max(Math.abs(max) * 0.05, 1);
    return [min - aire, max + aire];
  }, [minimo, data]);

  /**
   * Con **1 a 3 puntos** no hay curva que leer (una recta entre 2 puntos casi no se
   * distingue del fondo): se dibujan los puntos para que la serie sea visible.
   */
  const mostrarPuntos = minimo && data.length <= 3;

  /** Series que hay que declarar en cada gráfico para que **compartan escala**. */
  const clavesDeSeries = ["value", ...(seriesSecundarias ?? []).map((s) => s.key)];

  /**
   * **Cuerpo del gráfico**: grilla, ejes, tooltip y series. Se usa en los DOS
   * gráficos del scroll (`ejeY: "oculto"` = el que scrollea, donde el eje va fijo
   * aparte) y en el de siempre. En el que scrollea el eje Y va **oculto** (`hide`):
   * no ocupa lugar, pero **fija la escala** — sin él recharts crearía su propio eje
   * por defecto y las escalas divergirían.
   */
  const cuerpo = (ejeY: "visible" | "oculto") => (
    <>
      {!minimo && (
        <CartesianGrid
          strokeDasharray="3 3"
          vertical={false}
          stroke="var(--border)"
        />
      )}
      {/* Separadores por mes: van ANTES de las series para quedar detrás del
          área, con el mismo criterio que la grilla horizontal. */}
      {valoresPorMes && !minimo && (
        <DecoracionPorMes data={data} color={color} solo="separadores" />
      )}
      <XAxis
        dataKey="name"
        hide={minimo}
        // En el scroll el alto del eje X se FIJA igual en los dos gráficos: si no,
        // las áreas de dibujo no coinciden y las líneas no caen sobre la grilla.
        // Con tooltip en línea también se fija (salvo en modo mínimo, que no
        // tiene eje): el chip de abajo se ubica justo debajo de los rótulos.
        height={
          conScroll || (tooltipEnLineaActivo && !minimo)
            ? ALTO_EJE_X
            : undefined
        }
        // 📆 Año a **2 dígitos** en los rótulos (`sep-2026` ⇒ `sep-26`, 2026-10-10):
        // con 15 meses el año completo se come el ancho de las columnas. Las
        // etiquetas que no son `mes-aaaa` (fechas ISO de las series diarias) pasan
        // igual. El **tooltip** y el listado conservan el año completo.
        tickFormatter={mesAnioCorto}
        // Con scroll, el rótulo va **en dos líneas** y se fuerzan TODOS los meses
        // (entran: ~21 px de ancho contra ~34 px de banda). Ver `TickMesAnio`.
        tick={
          conScroll
            ? <TickMesAnio />
            : { fontSize: 12, fill: "var(--muted-foreground)" }
        }
        interval={conScroll ? 0 : undefined}
        // Con `valoresPorMes` se deja aire a los lados: el badge del primer y del
        // último mes miden ~31 px y, sin padding, quedaban pegados al borde del
        // área de dibujo (se veían cortados, 2026-10-31). Con el tooltip en línea
        // también: el rótulo del mes en dos líneas no debe cortarse en los bordes.
        padding={
          valoresPorMes || (tooltipEnLineaActivo && !minimo)
            ? { left: 16, right: 16 }
            : undefined
        }
        axisLine={false}
        tickLine={false}
      />
      {ejeY === "visible" ? (
        <YAxis
          hide={minimo}
          // Con los ejes ocultos la serie toca los bordes: se le deja aire.
          padding={minimo ? { top: 12, bottom: 12 } : undefined}
          domain={dominio}
          width={anchoEjeY - 6}
          tick={{ fontSize: tamanoEjeY, fill: "var(--muted-foreground)" }}
          axisLine={false}
          tickLine={false}
        />
      ) : (
        <YAxis hide />
      )}
      {/* Con `valoresPorMes` no hay tooltip: los valores ya están en pantalla
          (2026-10-31, pedido del usuario). Con `tooltipEnLinea` el `<Tooltip>`
          sólo captura el mes activo (la info la pintan los chips de abajo) y la
          línea vertical la dibuja `ChipsEnLinea`. */}
      {!valoresPorMes &&
        (tooltipEnLineaActivo ? (
          <Tooltip
            content={<CapturaActivaEnLinea onActivo={setSeleccionEnLinea} />}
            cursor={false}
          />
        ) : (
          <Tooltip
            content={<ChartTooltip currency={currency} series={series} />}
          />
        ))}
      {/* Secundarias que van DEBAJO: en recharts el orden de los hijos es el
          orden de pintado ⇒ la principal (área o línea) queda por encima. Trazo
          fino y sin relleno: la jerarquía la marca el trazo, no el sombreado. */}
      {seriesSecundarias?.filter((s) => !s.encima).map(lineaSecundaria)}
      {area ? (
        <>
          {valoresPorMes ? (
            <SombraHastaEje color={color} id="evolutionAreaEje" />
          ) : (
            <defs>
              <linearGradient id="evolutionArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.35} />
                <stop offset="100%" stopColor={color} stopOpacity={0} />
              </linearGradient>
            </defs>
          )}
          <Area
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={2}
            fill={valoresPorMes ? "url(#evolutionAreaEje)" : "url(#evolutionArea)"}
            dot={mostrarPuntos ? { r: 2.5, fill: color } : false}
            isAnimationActive={false}
            activeDot={{ r: 4, fill: color }}
          />
        </>
      ) : (
        <Line
          type="monotone"
          dataKey="value"
          stroke={color}
          strokeWidth={2}
          dot={mostrarPuntos ? { r: 2.5, fill: color } : false}
          isAnimationActive={false}
          activeDot={{ r: 4, fill: color }}
        />
      )}
      {/* Secundarias destacadas (`encima`): se pintan después del área para que
          el sombreado no las tape. */}
      {seriesSecundarias?.filter((s) => s.encima).map(lineaSecundaria)}
      {/* Valores por mes: van DESPUÉS de las series para quedar por encima del
          área y de la línea (si van antes, el relleno los tapa). */}
      {valoresPorMes && (
        <DecoracionPorMes data={data} color={color} solo="valores" />
      )}
      {/* Tooltip en línea: línea vertical del mes activo + chips arriba/abajo. */}
      {tooltipEnLineaActivo && (
        <ChipsEnLinea
          data={data}
          series={
            series ?? [
              {
                dataKey: "value",
                label: etiquetaPrincipal,
                color,
                principal: true,
              },
            ]
          }
          seleccion={seleccionEnLinea}
          currency={currency}
          altoEjeX={minimo ? 0 : ALTO_EJE_X}
          scrollerRef={scrollerRef}
          conScroll={conScroll}
          compacto={minimo}
        />
      )}
    </>
  );

  /**
   * Trazo de las **secundarias**: fino y **semitransparente** (2026-10-09, pedido
   * del usuario) para que **destaquen menos** que la principal (`2 px`, opacidad
   * plena y con sombreado). Son los dos números que hay que tocar para subir o
   * bajarles el protagonismo.
   */
  const GROSOR_SECUNDARIA = 1.2;
  const OPACIDAD_SECUNDARIA = 0.55;

  /** Color de una serie secundaria (gris atenuado si no se indica). */
  const colorSecundaria = (s: SerieSecundaria) =>
    s.color ?? "var(--muted-foreground)";

  /** Serie secundaria: permite punteado, otro grosor/opacidad y pintarse arriba. */
  const lineaSecundaria = (s: SerieSecundaria) => (
    <Line
      key={s.key}
      type="monotone"
      dataKey={s.key}
      name={s.label}
      stroke={colorSecundaria(s)}
      strokeWidth={s.strokeWidth ?? GROSOR_SECUNDARIA}
      strokeOpacity={s.opacity ?? OPACIDAD_SECUNDARIA}
      strokeDasharray={s.dash}
      dot={false}
      isAnimationActive={false}
      activeDot={{
        r: 2.5,
        fill: colorSecundaria(s),
        stroke: "none",
        fillOpacity: 0.8,
      }}
    />
  );

  /**
   * Series para la **leyenda** y el **tooltip**: la principal (`value`) primero y
   * las secundarias después. `undefined` sin secundarias ⇒ el tooltip sigue
   * mostrando el total (comportamiento de siempre en Gastos/Ingresos).
   */
  const series: SerieTooltip[] | undefined = seriesSecundarias?.length
    ? [
        { dataKey: "value", label: etiquetaPrincipal, color, principal: true },
        ...seriesSecundarias.map((s) => ({
          dataKey: s.key,
          label: s.label,
          color: colorSecundaria(s),
        })),
      ]
    : undefined;
  const header =
    encabezado !== undefined ? (
      encabezado
    ) : (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      {/* En MOBILE este grupo ocupa todo el ancho del panel: así lo que se alinee
          a la derecha dentro del `badge` (hoy: el botón ⋯ del panel Gastos) queda
          pegado al borde superior derecho. En desktop vuelve a shrink-to-fit. */}
      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        <h3 className="text-[16px] text-header">{title}</h3>
        {badge}
      </div>
      {action && (
        // Mobile: el grupo ocupa todo el ancho del panel para que el botón ⋯
        // (que se pega al borde derecho con `ml-auto`) quede siempre en la
        // misma posición. En desktop vuelve a shrink-to-fit (a la derecha).
        <div className="flex w-full items-center gap-2 sm:w-auto">{action}</div>
      )}
    </div>
  );

  if (!data.length) {
    return (
      <div className={caja}>
        {header}
        <div
          className={`flex ${
            sinRecuadro ? "h-28" : "h-64"
          } items-center justify-center text-[13px] text-subtitle`}
        >
          Sin datos disponibles
        </div>
      </div>
    );
  }

  return (
    <div
      onTouchStart={touchReset.onTouchStart}
      onTouchMoveCapture={touchReset.onTouchMoveCapture}
      onTouchEnd={touchReset.onTouchEnd}
      onTouchCancel={touchReset.onTouchCancel}
      // Con `pan-y` el navegador no se queda con el gesto horizontal: el dedo
      // sobre el gráfico scrubbea el tooltip y NO mueve el carrusel de Inicio.
      style={sinScrollLateral ? { touchAction: "pan-y" } : undefined}
      className={caja}
    >
      {header}
      {/* Leyenda: sólo con series secundarias (una sola serie no necesita
          rótulo: el nombre lo da el panel). Los puntos son el mismo color del
          trazo y la serie principal va con más peso. */}
      {series && !sinLeyenda && (
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
          {series.map((s) => (
            <span
              key={s.dataKey}
              className={cn(
                "flex items-center gap-1.5 text-[11px]",
                s.principal ? "text-card-foreground" : "text-subtitle"
              )}
            >
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ background: s.color }}
              />
              {s.label}
            </span>
          ))}
        </div>
      )}
      {conScroll ? (
        <div className="flex">
          {/* ── Eje Y FIJO: sólo el eje, del ancho justo de sus rótulos ── */}
          <div className="shrink-0" style={{ width: anchoEjeY }}>
            <ResponsiveContainer width="100%" height={height}>
              <ComposedChart data={data} margin={margenGrafico}>
                {/* Reserva el MISMO alto de eje X que el gráfico que scrollea. */}
                <XAxis
                  dataKey="name"
                  height={ALTO_EJE_X}
                  tick={false}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  width={anchoEjeY - 6}
                  tick={{ fontSize: tamanoEjeY, fill: "var(--muted-foreground)" }}
                  axisLine={false}
                  tickLine={false}
                />
                {/*
                  ⚠️ Las MISMAS series que el gráfico que scrollea, pero
                  **invisibles**, por dos motivos medidos en el navegador:
                  1. recharts **no pinta un eje** que no tenga ninguna serie
                     asociada ⇒ sin esto el carril queda vacío;
                  2. el **dominio** de un eje se calcula con las series que declara
                     *ese* chart ⇒ declarando las mismas, los dos calculan la MISMA
                     escala y los rótulos caen justo sobre la grilla (sin fijar un
                     `domain` a mano, que dejaba rótulos impares tipo `-241500`).
                */}
                {clavesDeSeries.map((key) => (
                  <Line
                    key={key}
                    type="monotone"
                    dataKey={key}
                    stroke="transparent"
                    dot={false}
                    activeDot={false}
                    isAnimationActive={false}
                  />
                ))}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          {/* ── El gráfico: `n / 8` del ancho ⇒ 8 columnas visibles y scroll ── */}
          <div
            ref={scrollerRef}
            className="min-w-0 flex-1 overflow-x-auto"
            // `pan-x pan-y`: el gráfico se mueve en horizontal y la página sigue
            // scrolleando en vertical. Con tooltip persistente el tap lo fija y
            // el swipe queda libre para desplazar el historial.
            style={{ touchAction: "pan-x pan-y" }}
          >
            <div
              // Cada mes mide **1/8 del contenedor** (`MESES_VISIBLES`), así el
              // ancho visible es el mismo en cualquier pantalla y sin medir con JS.
              // Con `valoresPorMes` en pantallas chicas se ven **5** (columna de
              // ~50 px en vez de ~36) para que los badges de meses consecutivos no
              // se toquen (2026-10-31).
              // ⚠️ El `5` va **literal** en la clase: Tailwind lee el código como
              // texto y no resuelve `${…}`. Si cambia el número, cambialo acá y en
              // el `var(--meses-visibles, …)` de abajo.
              className={
                valoresPorMes ? "max-sm:[--meses-visibles:5]" : undefined
              }
              style={{
                width: `calc(100% * ${data.length} / var(--meses-visibles, ${MESES_VISIBLES}))`,
              }}
            >
              <ResponsiveContainer width="100%" height={height}>
                <ComposedChart data={data} margin={margenGrafico}>
                  {cuerpo("oculto")}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={height}>
          <ComposedChart data={data} margin={margenGrafico}>
            {cuerpo("visible")}
          </ComposedChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

interface MultiLineChartProps {
  title: string;
  data: { name: string; ingresos: number; gastos: number; resultado: number }[];
  height?: number;
  className?: string;
  action?: ReactNode;
  badge?: ReactNode;
}

export function MultiLineChart({
  title,
  data,
  height = 300,
  className = "",
  action,
  badge,
}: MultiLineChartProps) {
  // El tooltip se oculta al levantar el dedo en mobile (ver el hook).
  const touchReset = useHideTooltipOnTouch();
  const header = (
    <div className="mb-4 flex items-center justify-between">
      <div className="flex items-center gap-2">
        <h3 className="text-[16px] text-header">{title}</h3>
        {badge}
      </div>
      {action}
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

  return (
    <div
      onTouchStart={touchReset.onTouchStart}
      onTouchEnd={touchReset.onTouchEnd}
      onTouchCancel={touchReset.onTouchCancel}
      className={`rounded-lg border border-border bg-card p-5 ${className}`}
    >
      {header}
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={data}>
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
          <YAxis
            tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--card)",
              border: "1px solid var(--border)",
              borderRadius: "8px",
              fontSize: "13px",
              color: "var(--card-foreground)",
            }}
          />
          <Legend />
          <Line
            type="monotone"
            dataKey="ingresos"
            name="Ingresos"
            stroke="var(--success)"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4 }}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="gastos"
            name="Gastos"
            stroke="var(--danger)"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4 }}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="resultado"
            name="Resultado"
            stroke="var(--primary)"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
