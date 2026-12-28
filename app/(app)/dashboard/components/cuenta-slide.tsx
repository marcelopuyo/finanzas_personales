"use client";

import { useEffect, useRef } from "react";
import { Settings2 } from "lucide-react";
import { AccionCirculo } from "./accion-circulo";
import { AporteBarra } from "./aporte-barra";
import { EvolutionChart } from "./line-chart";
import { useFlickLateral } from "./use-flick-lateral";
import { Skeleton } from "@/components/ui/skeleton";
import { usePrefetchNav } from "@/components/ui/nav-progress";
import type { AporteCuenta } from "../aportes-balance";
import {
  HREF_CUENTAS,
  accionesNuevoMovimiento,
} from "@/components/movimientos/fab-nuevo";

/**
 * **Slide del carrusel de Inicio** (2026-10-02, rama `rediseno-ui`).
 *
 * La banda superior de Inicio es un **carrusel full-width, 1 tarjeta por vista,
 * sin *peek*** (decisión del usuario): cada slide es el **bloque completo de una
 * cuenta** —nombre + saldo + **su gráfico** + **sus acciones**—, así al deslizar
 * cambia *todo junto* y se acaba el "salto" del gráfico que había cuando el
 * gráfico vivía fuera del carrusel.
 *
 * 🔑 **Sin recuadro**: el slide **no** es una tarjeta (nada de borde ni fondo
 * propio) — el fondo lo pone la **banda** (`bg-muted`, ver `inicio-panel.tsx`), y
 * el nombre + el saldo van **centrados**, estilo *hero*.
 *
 * Acciones: **las mismas que tenía el FAB** (`accionesNuevoMovimiento`, fuente
 * única) — 3 en las cuentas (**Gasto · Transferencia · Ajuste de cuenta**, con la
 * cuenta de ESE slide precargada en el wizard) y **1** en el resumen
 * (**Cuentas** → `/cruds/cuentas?origen=dashboard`). Son círculos
 * **semitransparentes** y más chicos que el FAB, como pidió el usuario.
 *
 * ⚠️ El gráfico **no** se monta siempre: el carrusel lo monta al acercarse el foco
 * y lo **deja montado** (`conGrafico`; una vez montado no se desmonta). Mientras
 * no corresponde, se reserva el alto con un `Skeleton`.
 */
interface CuentaSlideProps {
  /** Nombre de la cuenta o `"Balance Actual"`. */
  titulo: string;
  /** Saldo **ya formateado** (con su moneda). */
  monto: string;
  /** `true` = tarjeta de **resumen** (el Balance), la primera del carrusel. */
  esBalance: boolean;
  /** Serie del gráfico de línea: la evolución de la cuenta. No se usa si viene
      `donut` (la tarjeta de *Balance Actual* pinta la dona de aportes). */
  evolucion?: { name: string; value: number }[];
  /** **Aporte por cuenta** (solo la tarjeta de *Balance Actual*): si viene, el
      área del gráfico muestra la **barra apilada** en vez de la línea. */
  aporte?: AporteCuenta[];
  /** ISO 4217 (formatea el tooltip del gráfico). */
  monedaISO: string;
  /** Cuenta a precargar en el wizard (solo cuentas). */
  cuentaId?: number;
  /** ¿Montar el gráfico? (`true` solo en el foco ± 1). */
  conGrafico: boolean;
  /**
   * **Flick lateral sobre la franja del gráfico** (2026-10-05): el gráfico toma el
   * gesto lateral para scrubear el tooltip (`touch-action: pan-y`), así que un
   * deslizamiento **rápido** se le avisa acá para que el carrusel pase de tarjeta,
   * como al deslizar en el resto del encabezado. `1` = siguiente, `-1` = anterior.
   * Ver `use-flick-lateral.ts`.
   */
  alFlick?: (dir: 1 | -1) => void;
  /**
   * **Arrastre con el flick ya reconocido** (§255): llega en cada `touchmove` con el
   * desplazamiento en px **desde el punto de reconocimiento**, para que la banda **siga
   * el dedo** en vez de esperar al `touchend`.
   */
  alArrastrarFlick?: (dx: number) => void;
  /**
   * Se soltó el dedo (o se **canceló** el gesto): el carrusel **resuelve** el arrastre
   * y aterriza en una tarjeta. Se llama **después** de `alFlick`.
   */
  alSoltarArrastre?: () => void;
  /**
   * Avisa al carrusel que la **banda** tiene que quedar sin tooltips (bloquea los
   * eventos de mouse **emulados** que iOS emite después del toque). Se dispara apenas
   * el gesto viene rápido, al confirmarse el flick y **siempre al soltar**.
   *
   * Es un `ref` en el carrusel (no estado): durante el gesto **no puede haber ni un
   * re-render**, porque eso atrasa los `touchmove` y el flick deja de detectarse
   * (pasó el 2026-10-05).
   */
  alSilenciar?: () => void;
}

export function CuentaSlide({
  titulo,
  monto,
  esBalance,
  evolucion,
  aporte,
  monedaISO,
  cuentaId,
  conGrafico,
  alFlick,
  alArrastrarFlick,
  alSoltarArrastre,
  alSilenciar,
}: CuentaSlideProps) {
  const prefetch = usePrefetchNav();
  /** Franja del gráfico: sirve para tapar su tooltip al hacer un flick. */
  const franjaRef = useRef<HTMLDivElement | null>(null);
  /** Timers de apagado del punto activo del gráfico. */
  const timersRef = useRef<number[]>([]);
  /**
   * Red de seguridad **sólo para equipos con mouse** (híbridos): tras soltar, la franja
   * queda tapada hasta el **toque siguiente**, así que si no llega ninguno se destapa
   * sola pasado un rato largo — bien después de los `mouse*` **emulados** de iOS, que
   * es lo que hay que cubrir (§237).
   */
  const DESTAPADO_SEGURIDAD_MS = 4000;
  /** Timer de esa red de seguridad. */
  const finTapadoRef = useRef<number | undefined>(undefined);

  useEffect(
    () => () => {
      for (const t of timersRef.current) window.clearTimeout(t);
      if (finTapadoRef.current !== undefined) {
        window.clearTimeout(finTapadoRef.current);
      }
    },
    []
  );

  /**
   * Apaga el tooltip del gráfico. Es el mismo truco que usa
   * `useHideTooltipOnTouch`: Recharts limpia su estado de interacción con el
   * `mouseout` del `.recharts-wrapper` (sirve para que también se vaya el punto
   * activo de la serie).
   */
  const apagarTooltips = () => {
    const raiz = franjaRef.current;
    if (!raiz) return;
    for (const wrapper of raiz.querySelectorAll(".recharts-wrapper")) {
      wrapper.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    }
  };

  /**
   * Tapa el tooltip de esta franja con un **atributo de DOM** (la regla vive en
   * `globals.css`).
   *
   * 🔑 **Por qué CSS y no dejar de montar el `<Tooltip>`**: apagarlo por render (lo que
   * se hizo el 2026-10-05) obliga a un re-render **durante el gesto**, y eso atrasa los
   * `touchmove` ⇒ la velocidad medida cae por debajo del umbral y **el flick deja de
   * detectarse** (§234). Un atributo no re-renderiza nada y tapa igual lo que ya esté
   * activo.
   */
  const taparTooltip = () => {
    franjaRef.current?.setAttribute("data-sin-tooltip", "");
  };

  const destaparTooltip = () => {
    franjaRef.current?.removeAttribute("data-sin-tooltip");
  };

  /**
   * Dedo **recién apoyado**: se tapa el tooltip **de entrada**, antes de que Recharts
   * alcance a pintarlo (§237: en iOS los primeros `touchmove` se veían con el tooltip
   * a la vista, porque el tapado recién empezaba cuando la velocidad ya había cruzado
   * el umbral). Si el gesto resulta lento, `alGestoLento` lo vuelve a destapar.
   */
  const alEmpezarLaFranja = () => {
    if (finTapadoRef.current !== undefined) {
      window.clearTimeout(finTapadoRef.current);
      finTapadoRef.current = undefined;
    }
    taparTooltip();
  };

  /**
   * El gesto **no** fue un flick ⇒ es un *scrub* lento: el tooltip vuelve a mostrarse
   * con el dedo apoyado, como siempre.
   */
  const alGestoLento = () => {
    destaparTooltip();
  };

  /**
   * Gesto **ya rápido** (va a terminar en flick): viene de un gesto que hasta acá
   * parecía lento ⇒ se silencia la banda y se **vuelve a tapar** el tooltip. Todo es
   * DOM (`ref` + atributo): **ni un re-render**, que es la condición para que el flick
   * siga detectándose (§234).
   */
  const alGestoRapido = () => {
    alSilenciar?.();
    taparTooltip();
  };

  /**
   * Se soltó el dedo ⇒ la franja **queda tapada hasta el toque siguiente** (no por un
   * timer corto) y se apaga el estado de Recharts, así al destapar no reaparece nada.
   * La banda queda silenciada hasta el `touchstart` siguiente (ver `inicio-panel.tsx`).
   *
   * 🔑 Por qué **no** una ventana corta (los 900 ms que se usaban antes): en iOS los
   * `mouse*` **emulados** podían llegar más tarde que esa ventana y volvían a encender
   * el tooltip justo mientras la tarjeta se deslizaba (§237). El toque siguiente es la
   * señal inequívoca de que el usuario vuelve a interactuar.
   */
  const alSoltarLaFranja = () => {
    alSilenciar?.();
    apagarTooltips();
    taparTooltip();
    if (finTapadoRef.current !== undefined) {
      window.clearTimeout(finTapadoRef.current);
    }
    finTapadoRef.current = window.setTimeout(
      () => destaparTooltip(),
      DESTAPADO_SEGURIDAD_MS
    );
  };

  /**
   * Flick sobre la franja: lo mismo y, además, se vuelve a apagar el punto activo a los
   * 200 y 550 ms, mientras la tarjeta se desliza.
   */
  const alFlickDeLaFranja = (dir: 1 | -1) => {
    alGestoRapido();
    apagarTooltips();
    timersRef.current.push(
      window.setTimeout(apagarTooltips, 200),
      window.setTimeout(apagarTooltips, 550)
    );
    alFlick?.(dir);
  };

  const flick = useFlickLateral({
    alFlick: alFlickDeLaFranja,
    alEmpezar: alEmpezarLaFranja,
    alLento: alGestoLento,
    alRapido: alGestoRapido,
    alArrastrar: alArrastrarFlick,
    alSoltar: alSoltarLaFranja,
    alTerminar: alSoltarArrastre,
  });
  /**
   * Los gestos de flick se enganchan **sólo en la franja del gráfico**, que es
   * donde el gesto lateral está tomado (`pan-y`). En la barra de aporte de la
   * tarjeta de resumen el swipe nativo ya mueve el carrusel: engancharlos ahí
   * pasaría de tarjeta dos veces.
   */
  const gestosFlick =
    alFlick && conGrafico && !aporte
      ? {
          onTouchStart: flick.onTouchStart,
          onTouchMove: flick.onTouchMove,
          onTouchEnd: flick.onTouchEnd,
          onTouchCancel: flick.onTouchCancel,
        }
      : undefined;
  // El resumen no ofrece el registro (no hay cuenta que precargar): su acción es
  // gestionar las cuentas que lo componen.
  const acciones = esBalance ? [] : accionesNuevoMovimiento(cuentaId);

  return (
    <section className="w-full shrink-0 snap-start px-4 lg:px-6">
      {/* Rótulo: **solo el nombre** (sin icono), centrado y en el **mismo color que
          las demás tarjetas** (`text-value`), incluso en la del resumen (pedido del
          usuario). El color distintivo del resumen queda solo en su **monto**. */}
      <p className="text-center text-[12.5px] text-value">{titulo}</p>
      {/* El monto va **siempre en blanco**, igual que en las demás tarjetas (el
          resumen ya no se distingue por color: solo por su gráfico de barras y por
          tener una única acción). */}
      <p className="mt-0.5 text-center text-[28px] leading-8 tracking-tight text-value">
        {monto}
      </p>

      {/* Gráfico: más abajo del saldo (pedido del usuario) y en modo **mínimo**
          — solo la serie, sin rótulos de ejes ni líneas horizontales.
          ⚠️ El resumen muestra la **barra de aporte por cuenta** (decisión del
          usuario 2026-10-03, diseño C; antes era la evolución de Resultados y,
          por un rato, una dona); las cuentas, su propia evolución.
          📏 Alto **fijo en px** (no `%` ni `vh`): con `min(128px,16vh)` el 2026-10-03
          el gráfico no se pintó en el celular y la banda quedaba en más de media
          pantalla. 96 px deja la banda cómoda y la serie se lee bien; desde el
          2026-12-27 el `EvolutionChart` mide 142 px (96 de serie + 22/24 de los
          chips compactos del tooltip en línea, arriba y abajo). */}
      <div className="mt-3" ref={franjaRef} {...gestosFlick}>
        {!conGrafico ? (
          // ⚠️ El fondo de la banda es `bg-muted` y el skeleton por defecto también
          // ⇒ quedaba **invisible** y el hueco se leía como "gráfico roto". Con
          // `bg-card/40` se ve como un bloque en carga.
          <Skeleton className="h-24 rounded-xl bg-card/40" />
        ) : aporte ? (
          // Tarjeta de **Balance Actual**: la barra de aporte por cuenta.
          <AporteBarra data={aporte} height={96} />
        ) : (
          <EvolutionChart
            data={evolucion ?? []}
            color="var(--success)"
            area
            // 96 px de serie + 22/24 de los chips arriba/abajo (tooltip en línea
            // compacto, 2026-12-27): la serie conserva su alto y la banda crece
            // solo lo que ocupan los chips.
            height={142}
            currency={monedaISO}
            encabezado={null}
            sinRecuadro
            minimo
            sinScrollLateral
            tooltipEnLinea
            etiquetaPrincipal=""
          />
        )}
      </div>

      {/* Acciones (las del FAB + la del resumen), abajo del gráfico y DENTRO del
          carrusel: al deslizar viajan con la cuenta. El botón es el
          **compartido** `AccionCirculo` (mismo estilo que las acciones del panel
          de Ingresos). */}
      <div className="mt-1.5 flex justify-center gap-1">
        {esBalance ? (
          <AccionCirculo href={HREF_CUENTAS} icon={Settings2} label="Cuentas" />
        ) : (
          acciones.map((a) => (
            <AccionCirculo
              key={a.label}
              href={a.href}
              icon={a.icon}
              label={a.label}
              onPrefetch={() => prefetch(a.href)}
            />
          ))
        )}
      </div>
    </section>
  );
}
