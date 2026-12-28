"use client";

import { useId, useState } from "react";
import type { MouseEvent, TouchEvent } from "react";
import { etiquetaFechaTooltip, numberToCurrency } from "@/lib/utils";

interface SparkLineChartProps {
  data: number[];
  labels?: string[];
  variant?: "line" | "bar";
  /** Código ISO de la moneda de los valores (formatea el tooltip). */
  currency?: string;
}

interface TooltipState {
  /** X del punto activo en coordenadas del `viewBox` (para la línea vertical). */
  x: number;
  /** Centro horizontal del punto en pantalla (fixed, para los chips). */
  left: number;
  /** Borde superior e inferior del sparkline en pantalla (fixed). */
  top: number;
  bottom: number;
  label?: string;
  value: number;
}

export function SparkLineChart({
  data,
  labels,
  variant = "line",
  currency = "ARS",
}: SparkLineChartProps) {
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const gradientId = useId().replace(/:/g, "");

  if (!data || data.length === 0) return null;

  const width = 200;
  const height = 40;
  const padding = 2;

  /** Color de la serie (mismo que el trazo/relleno del sparkline). */
  const colorSerie = variant === "bar" ? "var(--primary)" : "var(--success)";

  const showTooltipAt = (
    e: MouseEvent<SVGElement> | TouchEvent<SVGElement>,
    index: number
  ) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const svgRect =
      e.currentTarget.ownerSVGElement?.getBoundingClientRect() ?? rect;
    const left = rect.left + rect.width / 2;
    setTooltip({
      x:
        svgRect.width > 0
          ? ((left - svgRect.left) / svgRect.width) * width
          : 0,
      left,
      top: svgRect.top,
      bottom: svgRect.bottom,
      label: labels?.[index],
      value: data[index],
    });
  };

  /**
   * Tooltip en línea compacto (2026-12-27, mismo estilo que el resto de los
   * gráficos): el rótulo (fecha) va en un chip **arriba** del sparkline y el
   * monto en otro **abajo**, centrados en el punto activo.
   */
  const tooltipNode = tooltip ? (
    <>
      {tooltip.label && (
        <div
          className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-full rounded-lg border border-border bg-muted px-2 py-0.5 text-[10px] font-medium leading-none text-subtitle shadow-md"
          style={{ left: tooltip.left, top: tooltip.top - 4 }}
        >
          {etiquetaFechaTooltip(tooltip.label)}
        </div>
      )}
      <div
        className="pointer-events-none fixed z-50 flex -translate-x-1/2 items-center gap-1.5 rounded-lg border border-border bg-muted px-2 py-0.5 shadow-md"
        style={{ left: tooltip.left, top: tooltip.bottom + 4 }}
      >
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ background: colorSerie }}
        />
        <span className="text-[12px] font-semibold leading-none text-card-foreground tabular-nums">
          {numberToCurrency(tooltip.value, currency)}
        </span>
      </div>
    </>
  ) : null;

  // Variante de barras (mini columnas proporcionales con tooltip por barra)
  if (variant === "bar") {
    const max = Math.max(...data);
    const usableWidth = width - padding * 2;
    const slot = usableWidth / data.length;
    const barWidth = Math.max(slot * 0.6, 1);
    const chartHeight = height - padding * 2;

    // Soporte táctil (móvil): al deslizar el dedo sobre las barras se muestra
    // el tooltip de la barra que queda debajo del dedo, igual que el hover en
    // desktop. El touchstart/move se manejan a nivel del <svg>.
    const handleBarTouch = (e: TouchEvent<SVGSVGElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const clientX = e.touches[0]?.clientX ?? 0;
      const frac = (clientX - rect.left) / rect.width;
      const index = Math.max(
        0,
        Math.min(data.length - 1, Math.floor(frac * data.length))
      );
      const barCenterX = padding + index * slot + slot / 2;
      setTooltip({
        x: barCenterX,
        left: rect.left + (barCenterX / width) * rect.width,
        top: rect.top,
        bottom: rect.bottom,
        label: labels?.[index],
        value: data[index],
      });
    };

    const bars = data.map((value, index) => {
      const barHeight = max > 0 ? (value / max) * chartHeight : 0;
      const x = padding + index * slot + (slot - barWidth) / 2;
      const y = height - padding - barHeight;
      return (
        <rect
          key={index}
          x={x}
          y={y}
          width={barWidth}
          height={barHeight}
          rx={Math.min(barWidth / 2, 2)}
          fill="var(--primary)"
          onMouseEnter={(e) => showTooltipAt(e, index)}
          onMouseLeave={() => setTooltip(null)}
        />
      );
    });

    return (
      <>
        {tooltipNode}
        {/* touch-action: pan-y → el scroll VERTICAL de la página sigue
            funcionando, pero el navegador NO toma el gesto horizontal como
            scroll de la grilla: los touchmove llegan al sparkline y el tooltip
            va mostrando cada barra/día mientras se desliza (mobile). */}
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-10 w-full overflow-visible"
          style={{ touchAction: "pan-y" }}
          preserveAspectRatio="none"
          onTouchStart={handleBarTouch}
          onTouchMove={handleBarTouch}
          onTouchEnd={() => setTooltip(null)}
        >
          {bars}
          {tooltip && (
            <line
              x1={tooltip.x}
              y1={0}
              x2={tooltip.x}
              y2={height}
              stroke="var(--card-foreground)"
              strokeWidth={1}
              strokeOpacity={0.9}
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />
          )}
        </svg>
      </>
    );
  }

  // Variante de línea: con un único punto dibuja una línea recta horizontal en
  // ese valor (caso "0 o 1 movimiento" en las tarjetas de cuenta); con 2+ puntos
  // traza la tendencia. Tooltip en todo el área.
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;

  const toY = (value: number) =>
    height -
    padding -
    ((value - min) / range) * (height - padding * 2);

  // Con un único punto: dos puntos virtuales a los extremos a la misma altura
  // -> polyline = línea recta horizontal en el valor del punto.
  const linePoints =
    data.length === 1
      ? [
          { x: padding, y: toY(data[0]) },
          { x: width - padding, y: toY(data[0]) },
        ]
      : data.map((value, index) => {
          const x =
            padding + (index / (data.length - 1)) * (width - padding * 2);
          const y = toY(value);
          return { x, y };
        });

  const points = linePoints.map((p) => `${p.x},${p.y}`).join(" ");

  // Relleno (área/sombra) bajo la línea, estilo los gráficos históricos: cierra
  // el contorno desde la línea hasta la base del gráfico con un gradiente
  // vertical (más opaco arriba → transparente abajo).
  const areaPath =
    `M ${linePoints[0].x},${linePoints[0].y}` +
    linePoints
      .slice(1)
      .map((p) => ` L ${p.x},${p.y}`)
      .join("") +
    ` L ${linePoints[linePoints.length - 1].x},${height}` +
    ` L ${linePoints[0].x},${height} Z`;

  // Soporta mouse (onMouseMove) y dedo en móvil (onTouchStart/onTouchMove): el
  // tooltip se actualiza según la posición horizontal sobre el gráfico.
  const handleMove = (
    e: MouseEvent<SVGSVGElement> | TouchEvent<SVGSVGElement>
  ) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clientX =
      "touches" in e ? (e.touches[0]?.clientX ?? 0) : e.clientX;
    const frac = (clientX - rect.left) / rect.width;
    const index = Math.max(
      0,
      Math.min(data.length - 1, Math.round(frac * (data.length - 1)))
    );
    // Con un único punto el tooltip se centra (no se apoya en el borde
    // izquierdo); en los demás casos sigue la posición horizontal del puntero.
    const point =
      data.length === 1
        ? { x: width / 2, y: linePoints[0].y }
        : linePoints[index];
    setTooltip({
      x: point.x,
      left: rect.left + (point.x / width) * rect.width,
      top: rect.top,
      bottom: rect.bottom,
      label: labels?.[index],
      value: data[index],
    });
  };

  return (
    <>
      {tooltipNode}
      {/* touch-action: pan-y → mismo criterio que la variante de barras: el
          scroll vertical de la página funciona, pero el gesto horizontal sobre
          el gráfico no se convierte en scroll de la grilla/tarjeta. */}
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-10 w-full overflow-visible"
        style={{ touchAction: "pan-y" }}
        preserveAspectRatio="none"
        onMouseMove={handleMove}
        onMouseLeave={() => setTooltip(null)}
        onTouchStart={handleMove}
        onTouchMove={handleMove}
        onTouchEnd={() => setTooltip(null)}
      >
        <defs>
          <linearGradient
            id={gradientId}
            x1="0"
            y1="0"
            x2="0"
            y2={height}
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="var(--success)" stopOpacity={0.35} />
            <stop offset="100%" stopColor="var(--success)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <path d={areaPath} fill={`url(#${gradientId})`} />
        <polyline
          points={points}
          fill="none"
          stroke="var(--success)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        {tooltip && (
          <line
            x1={tooltip.x}
            y1={0}
            x2={tooltip.x}
            y2={height}
            stroke="var(--card-foreground)"
            strokeWidth={1}
            strokeOpacity={0.9}
            vectorEffect="non-scaling-stroke"
            pointerEvents="none"
          />
        )}
      </svg>
    </>
  );
}
