"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TouchEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { CuentaSlide } from "./cuenta-slide";
import { AporteCuentasLista } from "./aporte-cuentas-lista";
import { MovimientosCuentaClient } from "@/app/(app)/cuentas/[id]/movimientos-client";
import { calcularAportes } from "../aportes-balance";
import { getHistorialesPrimerasPaginasAction } from "@/backend/src/actions/historial-movimientos";
import type { HistorialPagina } from "@/backend/src/queries/movimientos";
import {
  PRIMERA_PAGINA_FILAS,
  guardarPrimeraPagina,
  leerPrimeraPagina,
  suscribirHistoriales,
} from "@/lib/historial-cuentas";
import type { DashboardData } from "../dashboard-data";
import { cn, numberToCurrency } from "@/lib/utils";
import { setTopbarScrolled } from "@/lib/topbar-scroll";
import { escucharPrimeraTarjetaInicio } from "@/lib/inicio-tabs";

/**
 * **Pantalla Inicio** (`/dashboard`) — banda (hero) + carrusel de cuentas
 * (2026-10-02, rama `rediseno-ui`).
 *
 * Rediseño pedido por el usuario a partir de una referencia de app bancaria:
 *
 * 1. **Banda a sangre** (`bg-muted`) que arranca en el borde superior y
 *    **contiene la top bar** ⇒ en el top no hay separación entre la barra y el
 *    resto (la barra se pinta **transparente** desde `components/layout/top-bar.tsx`
 *    y pasa a **translúcida con blur** al scrollear).
 * 2. **Carrusel full-width, 1 cuenta por vista, SIN *peek*** (decisión del
 *    usuario): cada slide trae el bloque completo —nombre + saldo + gráfico +
 *    acciones— y al deslizar cambia todo junto.
 * 3. **Dots** dentro de la banda, abajo de las acciones.
 * 4. Debajo de la banda, el **detalle de la tarjeta en foco**: el historial de la
 *    cuenta (`MovimientosCuentaClient` de `/cuentas/[id]`, con scroll infinito) o,
 *    si el foco es el resumen, el **aporte de cada cuenta al balance** (saldo + %,
 *    de mayor a menor — `aporte-cuentas-lista.tsx`).
 *
 * 🔑 La tarjeta en foco la define **solo el swipe** (se guarda en `sessionStorage`
 *    para volver a la misma cuenta tras remontar). La **primera** tarjeta es el
 *    **resumen (Balance Actual)**, con la **dona de aporte por cuenta** (decisión
 *    del usuario 2026-10-03: antes era la evolución de Resultados, que pasó al
 *    panel **Resultados** de la barra inferior).
 *
 * ⚠️ **Lazy "sticky"**: el gráfico se monta al acercarse el foco y, una vez
 * montado, **no se desmonta** (montar Recharts es lo caro ⇒ evita el skeleton al
 * volver a una tarjeta). El resto se premonta en segundo plano; solo los nunca
 * vistos reservan el alto con un `Skeleton` hasta acercarse.
 *
 * ⚠️ Se eliminaron los **FAB** de Inicio: las acciones viven **dentro de cada
 * slide** (mismas 3 del FAB "+" en las cuentas y `Gestionar cuentas` en el resumen).
 */
const PAGINA_VACIA: HistorialPagina = { rows: [], total: 0, hayMas: true };

/** Px de scroll a partir de los cuales la top bar se "despega" (translúcida). */
const UMBRAL_TOPBAR_PX = 8;

/**
 * Cuánto dura el "silencio" de la banda si **no** llega un toque nuevo (red de
 * seguridad para un dispositivo con mouse: que un `hover` no quede bloqueado).
 * Lo normal es que lo levante el toque siguiente.
 */
const SILENCIO_MAX_MS = 2000;

/**
 * **Zona muerta del dial de los dots** (px): cuánto tiene que apartarse el dedo del
 * punto que agarró para que el dial arranque. Es **chica a propósito**: el usuario
 * pidió que el gesto **se desencadene en el acto**, sin necesidad de salir de los
 * límites del control (los puntos miden ~6 px de alto). Dentro de la zona muerta no
 * se mueve nada y, si el dedo vuelve, el dial **se detiene**.
 */
const ZONA_MUERTA_DOTS_PX = 16;

/**
 * Tolerancia (px) del **hit test** del punto activo: el dial **sólo** se arma si el
 * dedo cae sobre el punto ancho/activo. Se agranda su caja a lo ancho (un dedo mide
 * ~10 mm) y se acepta cualquier Y de la fila de puntos.
 */
const TOLERANCIA_DOT_ACTIVO_PX = 20;

/**
 * Tolerancia vertical (px) del mismo hit test: la fila de puntos mide **~12 px** de
 * alto, así que sin esto habría que acertarle a una franja muy fina. 10 px no llega
 * a los rótulos de las acciones, que quedan más arriba.
 */
const TOLERANCIA_VERTICAL_DOTS_PX = 10;

/** Duración del "aterrizaje" de cada página del dial (ms). */
const DURACION_PASO_DOTS_MS = 180;

/** **Mini pausa** en cada página antes de encadenar la siguiente (ms). */
const PAUSA_PASO_DOTS_MS = 90;

/**
 * Vibración por página (ms). La **Vibration API** existe en **Android/Chrome**;
 * en **iOS Safari no existe** (y por lo tanto tampoco en la PWA del iPhone) ⇒
 * ahí el dial simplemente no vibra.
 */
const VIBRACION_DOTS_MS = 8;

/**
 * Eventos que **sólo** puede emitir un mouse (o iOS **emulándolo** después de un
 * toque). Mientras la banda está silenciada se cortan en la fase de captura: así no
 * llegan a Recharts y no pueden volver a encender el tooltip (2026-10-05).
 *
 * ⚠️ **No** se cortan `touch*` (son los reales: el gesto de la franja sigue andando) ni
 * `click`/`mousedown` (los botones de la tarjeta tienen que responder).
 */
const EVENTOS_EMULADOS = ["mousemove", "mouseover", "pointermove", "pointerover"];

/** `window` con `requestIdleCallback` (no está en todos los navegadores). */
type VentanaIdle = Window & {
  requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
};

/**
 * Ejecuta `fn` cuando el hilo principal queda libre, para no competir con el
 * primer pintado. Respaldo con `setTimeout` en navegadores sin
 * `requestIdleCallback` (p. ej. Safari).
 */
function alIdle(fn: () => void) {
  if (typeof window === "undefined") return;
  const ric = (window as VentanaIdle).requestIdleCallback;
  if (typeof ric === "function") ric(() => fn(), { timeout: 1500 });
  else setTimeout(fn, 200);
}

/**
 * Clave de `sessionStorage` con la **tarjeta en foco** (`"0"` = Balance,
 * 1..N = cuenta): es por pestaña y sobrevive al remontaje de la pantalla ⇒ al
 * volver del wizard el carrusel queda en la MISMA cuenta con la que se entró.
 */
const CLAVE_FOCO = "fp_inicio_foco";

/** Tarjeta guardada (`0` = Balance si no hay nada o si el storage está bloqueado). */
function leerFocoGuardado(): number {
  try {
    const n = Number(sessionStorage.getItem(CLAVE_FOCO));
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

/** Guarda la tarjeta en foco (mejor esfuerzo: si falla, no es crítico). */
function guardarFoco(indice: number) {
  try {
    sessionStorage.setItem(CLAVE_FOCO, String(indice));
  } catch {
    /* sin sessionStorage simplemente no se restaura */
  }
}

/**
 * **Clases de un punto del dial**. Viven acá (y no inline en el JSX) porque
 * durante el gesto los dots se pintan **a mano, sin re-render** (`pintarDots`).
 */
const claseDot = (activo: boolean) =>
  cn("block h-1.5 rounded-full", activo ? "w-4.5 bg-header" : "w-1.5 bg-border");

/**
 * Estado del **dial de los dots** (el gesto que se hace sobre el marcador de
 * puntos de Inicio). Vive en un `ref`: durante el gesto **no puede haber ni un
 * re-render** (§234/§255).
 */
type GestoDots = {
  /** Dónde apoyó el dedo (sobre el **punto activo**) = referencia de todo el gesto. */
  x: number;
  /** Apoyo vertical (para descartar el gesto vertical). */
  y: number;
  /** Último `clientX`: manda el **lado** en el que está el dedo respecto de `x`. */
  xUltimo: number;
  /** Página a la que apunta el dial **ahora** (la que se está aterrizando). */
  pagina: number;
  /** ¿Ya se salió de la zona muerta (el dial está armado)? */
  activo: boolean;
  /** El dedo se levantó: no se encadenan más pasos. */
  soltado: boolean;
  /** Hay un paso en curso (aterrizaje + mini pausa). */
  ocupado: boolean;
  /** rAF del aterrizaje en curso. */
  raf?: number;
  /** Timer de la mini pausa en curso. */
  pausa?: number;
};

/**
 * **Chevron del carrusel de Inicio** (2026-10-07): navega una tarjeta a la vez.
 *
 * 🔑 **Sólo se monta en desktop** (`hidden lg:flex` en su contenedor): en el celular
 * el carrusel se maneja con el dedo (swipe/flick), que es más natural que un botón
 * de 36 px. El que no tiene a dónde ir queda **apagado** (`disabled` + `opacity`),
 * nunca como un botón "muerto" que no hace nada.
 */
function ChevronTarjeta({
  dir,
  disabled,
  onClick,
}: {
  dir: 1 | -1;
  disabled: boolean;
  onClick: () => void;
}) {
  const Icono = dir === -1 ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={dir === -1 ? "Cuenta anterior" : "Cuenta siguiente"}
      className={cn(
        "pointer-events-auto flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card/70 text-value backdrop-blur transition-colors",
        disabled ? "cursor-default opacity-30" : "hover:bg-card"
      )}
    >
      <Icono className="h-5 w-5" />
    </button>
  );
}

interface InicioPanelProps {
  data: DashboardData;
  /**
   * Primera página del historial de las **2 primeras** cuentas, resuelta en el
   * server (así Inicio abre con datos y la vecina ya está lista). El resto se
   * precarga en segundo plano desde el cliente.
   */
  historialesIniciales: Record<number, HistorialPagina>;
}

export function InicioPanel({ data, historialesIniciales }: InicioPanelProps) {
  // Solo cuentas reales (las tarjetas sin `id` no tienen historial que mostrar).
  const cuentas = useMemo(
    () =>
      data.cuentas.filter(
        (c): c is DashboardData["cuentas"][number] & { id: number } =>
          c.id != null
      ),
    [data.cuentas]
  );
  /**
   * **Aporte de cada cuenta al Balance Actual** (en el mismo orden del CRUD de
   * cuentas): alimenta la **barra** de la tarjeta 0 y su **listado** de abajo.
   */
  const aportes = useMemo(() => calcularAportes(data.cuentas), [data.cuentas]);
  const [foco, setFoco] = useState(0);
  /**
   * Índice más alto cuyos **gráficos** deben estar montados. Crece con el foco (y
   * en segundo plano) y **nunca decrece**: una vez montado, el gráfico no se
   * desmonta, así volver a una tarjeta ya vista no vuelve a mostrar el skeleton.
   */
  const [montadosHasta, setMontadosHasta] = useState(1);
  const trackRef = useRef<HTMLDivElement | null>(null);
  /** **Banda** (hero) del carrusel: contiene los gráficos de **todas** las tarjetas. */
  const bandaRef = useRef<HTMLDivElement | null>(null);
  /**
   * ¿La banda está silenciada? Va en un **`ref`** a propósito (no estado): durante el
   * gesto **no puede haber ni un re-render**, porque atrasa los `touchmove` y el flick
   * deja de detectarse (pasó el 2026-10-05, cuando esto era `useState` + timers).
   */
  const silenciadoRef = useRef(false);
  /** Timer de la red de seguridad del silencio (se limpia al desmontar). */
  const finSilencioRef = useRef<number | undefined>(undefined);
  /** ¿Ya se intentó restaurar la tarjeta guardada? (una sola vez por montaje). */
  const restauradoRef = useRef(false);
  /**
   * Cuenta en foco, en un **ref**: la precarga no debe pedir la cuenta que el
   * listado ya está pidiendo por su cuenta (evita el pedido duplicado). Se
   * actualiza en el ref callback y en el scroll, no en el render.
   */
  const focoIdRef = useRef<number | null>(null);
  /** Desplazamiento programático del carrusel en curso (`irACuenta`). */
  const saltoRef = useRef(false);
  /**
   * **Arrastre en curso** de un flick sobre la franja del gráfico (§255): el carrusel
   * sigue el dedo a mano. Guarda la posición y la tarjeta de **origen** (la base para
   * decidir a dónde se aterriza). Va en un `ref` porque durante el gesto **no puede
   * haber ni un re-render** (ver `silenciadoRef`).
   */
  const arrastreRef = useRef<{ base: number; origen: number } | null>(null);
  /**
   * **Toque sobre los dots**: estado del dial (`null` = no hay gesto). Se guarda
   * hasta que el último paso aterriza, porque el motor del dial sigue vivo unos
   * milisegundos después de levantar el dedo.
   */
  const gestoDotsRef = useRef<GestoDots | null>(null);
  /** Contenedor de los dots: para pintarlos a mano durante el gesto. */
  const dotsRef = useRef<HTMLDivElement | null>(null);
  /** Timer del "ya se asentó el desplazamiento" (devuelve el `scroll-snap`, §255). */
  const snapRef = useRef<number | undefined>(undefined);
  /**
   * ¿Ya manda la caché de primeras páginas? Antes de hidratar se leen las props
   * del server (evita desajuste de hidratación); después manda solo la caché, así
   * una invalidación por mutación **no** revive la página vieja de las props.
   */
  const [listo, setListo] = useState(false);

  /**
   * Tarjetas del carrusel: la **0 es el Balance Actual** (siempre la primera, la
   * que se ve a la entrada) y de la 1 en adelante las cuentas.
   */
  const totalTarjetas = cuentas.length + 1;
  const indice = Math.min(foco, Math.max(0, totalTarjetas - 1));
  /** Cuenta en foco (`undefined` cuando la tarjeta en foco es la del balance). */
  const cuenta = indice === 0 ? undefined : cuentas[indice - 1];

  /** Re-render cuando cambia la caché de primeras páginas (precarga, fetch...). */
  const [, bump] = useState(0);
  useEffect(() => suscribirHistoriales(() => bump((n) => n + 1)), []);

  /**
   * Siembra la caché con las páginas que resolvió el server y enciende `listo`
   * (a partir de ahí la caché es la única fuente). Va diferido con `setTimeout`
   * para mantener los `setState` fuera del cuerpo del efecto
   * (`react-hooks/set-state-in-effect`, §114).
   */
  useEffect(() => {
    const t = setTimeout(() => {
      for (const [id, pagina] of Object.entries(historialesIniciales)) {
        guardarPrimeraPagina(Number(id), pagina);
      }
      setListo(true);
    }, 0);
    return () => clearTimeout(t);
  }, [historialesIniciales]);

  /**
   * Clave de la última precarga disparada: evita repetirla cuando el efecto
   * vuelve a correr con el mismo conjunto de cuentas (el doble montaje de
   * `StrictMode` en dev haría 2 llamadas idénticas).
   */
  const precargaClaveRef = useRef<string | null>(null);

  /**
   * Precarga en segundo plano la 1ª página de las cuentas que **falten**: ni las
   * 2 que ya sembró el server (`historialesIniciales`), ni la que está en foco
   * (el listado la pide por su cuenta), ni las que ya estén en caché. Todo en
   * **una sola** llamada, así el 3er swipe y siguientes abren con datos.
   */
  useEffect(() => {
    const faltantes = cuentas
      .map((c) => c.id)
      .filter(
        (id): id is number =>
          id != null &&
          id !== focoIdRef.current &&
          historialesIniciales[id] == null &&
          !leerPrimeraPagina(id)
      );
    if (faltantes.length === 0) return;
    const clave = faltantes.join(",");
    if (precargaClaveRef.current === clave) return;
    precargaClaveRef.current = clave;
    alIdle(() => {
      void (async () => {
        try {
          const paginas = await getHistorialesPrimerasPaginasAction(
            faltantes,
            PRIMERA_PAGINA_FILAS
          );
          // Se guardan SIEMPRE, aunque el efecto se haya limpiado mientras
          // viajaba el pedido (doble montaje de `StrictMode` en dev): la caché es
          // de módulo y el trabajo ya está hecho — lo que sigue es una mutación
          // de la caché, no un `setState`, así que no hay nada que cancelar.
          // Descartarlo dejaba la caché vacía y el listado volvía a pedir su
          // primera página al server al enfocar cada cuenta (medido 2026-10-03).
          for (const [id, pagina] of Object.entries(paginas)) {
            guardarPrimeraPagina(Number(id), pagina);
          }
        } catch {
          // Falla la precarga: se libera la clave para reintentar y el listado
          // pedirá su primera página al enfocarse.
          precargaClaveRef.current = null;
        }
      })();
    });
  }, [cuentas, historialesIniciales]);

  /**
   * Premontaje perezoso del resto de los gráficos, de a uno por vez y en tiempo
   * libre. Con `montadosHasta` como dependencia, cada ciclo avanza uno más.
   */
  useEffect(() => {
    if (montadosHasta >= totalTarjetas - 1) return;
    let cancelado = false;
    alIdle(() => {
      if (!cancelado) {
        setMontadosHasta((v) => Math.min(v + 1, totalTarjetas - 1));
      }
    });
    return () => {
      cancelado = true;
    };
  }, [montadosHasta, totalTarjetas]);

  /**
   * Ref del track del carrusel: guarda el nodo **y restaura la tarjeta en foco**
   * guardada en `sessionStorage`. Va en un **ref callback** (fase de commit) y no
   * en un efecto: `sessionStorage` no existe en el server (leerlo en el render
   * sería un desajuste de hidratación) y así el `scrollLeft` queda aplicado **antes
   * del primer pintado**.
   */
  const montarTrack = useCallback(
    (node: HTMLDivElement | null) => {
      trackRef.current = node;
      if (!node || restauradoRef.current) return;
      restauradoRef.current = true;
      const i = Math.min(leerFocoGuardado(), totalTarjetas - 1);
      focoIdRef.current = i === 0 ? null : cuentas[i - 1]?.id ?? null;
      if (i <= 0) return;
      node.scrollLeft = i * node.clientWidth;
      setFoco(i);
      setMontadosHasta((v) => Math.max(v, i + 1));
    },
    [totalTarjetas, cuentas]
  );

  /**
   * Índice enfocado a partir del scroll del carrusel. Cada slide ocupa el **100 %
   * del ancho** (sin *peek* y sin gap) ⇒ el paso es `clientWidth`.
   */
  /**
   * **Índice enfocado a partir del scroll** del carrusel. Cada slide ocupa el
   * **100 % del ancho** (sin *peek* y sin gap) ⇒ el paso es `clientWidth`.
   */
  const sincronizarIndice = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const paso = el.clientWidth || 1;
    const i = Math.max(
      0,
      Math.min(totalTarjetas - 1, Math.round(el.scrollLeft / paso))
    );
    focoIdRef.current = i === 0 ? null : cuentas[i - 1]?.id ?? null;
    if (i === foco) return;
    setFoco(i);
    setMontadosHasta((v) => Math.max(v, i + 1));
    guardarFoco(i);
  }, [cuentas, foco, totalTarjetas]);

  const onScroll = () => {
    // Desplazamiento programático en curso (ver `irACuenta`): el destino ya está
    // fijado ⇒ no se recalcula el foco con los pasos intermedios (evita que el
    // detalle de abajo se monte cuenta por cuenta durante la animación).
    //
    // También se ignora con el **dial de los dots** en curso: el aterrizaje lo
    // escribe a mano `darPasoDots` y el foco lo manda el dial (un re-render con el
    // dedo apoyado atrasa la secuencia táctil). Se mira el gesto y no sólo
    // `saltoRef` porque el `setTimeout` de 800 ms de un `irASlide` anterior puede
    // soltar `saltoRef` en medio de un dial nuevo.
    if (saltoRef.current || gestoDotsRef.current?.activo) return;
    sincronizarIndice();
  };

  /**
   * **Desplaza el carrusel a un slide** con animación y re-afina al aterrizar.
   * Lo usan el listado de aporte (`irACuenta`, abajo) y el **flick sobre la franja
   * del gráfico** (`desplazarTarjeta`): en los dos casos el destino es un índice.
   */
  const irASlide = useCallback(
    (destino: number) => {
      setFoco(destino);
      focoIdRef.current = destino === 0 ? null : cuentas[destino - 1]?.id ?? null;
      setMontadosHasta((v) => Math.max(v, destino + 1));
      guardarFoco(destino);
      const el = trackRef.current;
      if (!el) return;
      // Posición del slide (no `destino * clientWidth`): es exacta y no acumula
      // el redondeo del ancho.
      const slide = el.children[destino] as HTMLElement | undefined;
      el.scrollTo({
        left: slide ? slide.offsetLeft : destino * (el.clientWidth || 1),
        behavior: "smooth",
      });
      // Se ignora el `onScroll` hasta que la animación termina (o casi): si no,
      // los pasos intermedios re-montarían el detalle de cada cuenta.
      saltoRef.current = true;
      window.setTimeout(() => {
        // Hay un **arrastre nuevo** en curso (flick sobre la franja, §255): de esto se
        // encarga su propio `irASlide`. Tocar el estado acá sería React a mitad de
        // gesto, que es justo lo que rompe la detección del flick (§234).
        if (arrastreRef.current) return;
        saltoRef.current = false;
        // **Re-afinado**: al aterrizar, el detail de abajo cambia de alto y
        // puede aparecer/desaparecer la barra de scroll ⇒ el carrusel se angosta
        // **a mitad del desplazamiento** y la tarjeta queda corrida (~15 px por
        // tarjeta, medido el 2026-10-03 en un viewport de 390 px). Se corrige sin
        // animación, y **solo** si el desfase es chico: si el usuario ya se movió
        // por su cuenta, su gesto manda.
        const track = trackRef.current;
        const objetivo = track?.children[destino] as HTMLElement | undefined;
        if (track && objetivo) {
          const desfase =
            objetivo.getBoundingClientRect().left -
            track.getBoundingClientRect().left;
          if (
            Math.abs(desfase) > 1 &&
            Math.abs(desfase) < track.clientWidth / 2
          ) {
            track.scrollLeft += desfase;
          }
        }
        sincronizarIndice();
      }, 800);
    },
    [cuentas, sincronizarIndice]
  );

  /**
   * **Tocar una fila del listado de aporte** (tarjeta de *Balance Actual*)
   * desplaza el carrusel a la tarjeta de esa cuenta (pedido del usuario,
   * 2026-10-03): el detalle de abajo pasa a ser su historial de movimientos.
   */
  const irACuenta = useCallback(
    (cuentasId: number) => {
      const i = cuentas.findIndex((c) => c.id === cuentasId);
      if (i < 0) return;
      irASlide(i + 1);
    },
    [cuentas, irASlide]
  );

  /**
   * Tocar **Inicio** en la barra inferior **estando ya en Inicio** no navega (es
   * la misma ruta): la barra lo avisa por evento y el carrusel vuelve a la
   * tarjeta de *Balance Actual* (pedido del usuario, 2026-12-11).
   */
  useEffect(
    () => escucharPrimeraTarjetaInicio(() => irASlide(0)),
    [irASlide]
  );

  /**
   * Devuelve el **`scroll-snap`** que apagó el arrastre, recién cuando el desplazamiento
   * **se asienta**. 🔑 Restaurarlo antes **pierde el destino**: con el snap obligatorio
   * de vuelta y una animación en curso, el navegador re-snapea a la tarjeta **más
   * cercana** —que es la de la que veníamos— y el flick no llega a pasar (medido: el
   * carrusel volvía a la tarjeta de origen). Se sondea con un `setInterval` (no `rAF`)
   * porque sólo interesa la posición: dos lecturas iguales ⇒ se asentó.
   */
  const devolverSnapAlAsentarse = useCallback(() => {
    if (snapRef.current !== undefined) window.clearInterval(snapRef.current);
    let previo: number | null = null;
    snapRef.current = window.setInterval(() => {
      const el = trackRef.current;
      if (!el) return;
      // Hay un **arrastre nuevo** en curso: de devolverlo se encarga el suyo.
      if (arrastreRef.current) return;
      if (previo !== null && previo === el.scrollLeft) {
        el.style.scrollSnapType = "";
        window.clearInterval(snapRef.current);
        snapRef.current = undefined;
        return;
      }
      previo = el.scrollLeft;
    }, 90);
  }, []);

  /**
   * **Flick lateral sobre la franja del gráfico** (2026-10-05, ver
   * `use-flick-lateral.ts`). El gráfico toma el gesto lateral para scrubear el
   * tooltip (`touch-action: pan-y`), así que un deslizamiento **rápido** avisa acá
   * y el carrusel pasa de tarjeta, igual que al deslizar en el resto del
   * encabezado. El punto de partida se calcula desde el **scroll real** (no desde
   * `foco`): así no se desincroniza si el flick cae a mitad de una animación.
   *
   * Con un **arrastre en curso** (§255) la base es la tarjeta de **origen** del
   * gesto: el carrusel ya viene siguiendo el dedo y `scrollLeft` puede estar en
   * cualquier punto intermedio, así que un flick corto tiene que pasar **una**
   * tarjeta y no quedarse a mitad de camino.
   */
  const desplazarTarjeta = useCallback(
    (dir: 1 | -1) => {
      const el = trackRef.current;
      if (!el) return;
      const paso = el.clientWidth || 1;
      const arrastre = arrastreRef.current;
      arrastreRef.current = null;
      const actual = Math.round(el.scrollLeft / paso);
      const destino = Math.min(
        totalTarjetas - 1,
        Math.max(0, (arrastre?.origen ?? actual) + dir)
      );
      // Sin arrastre, un flick en el extremo no tiene a dónde ir. **Con** arrastre hay
      // que aterrizar siempre (aunque el destino sea el origen): el carrusel quedó a
      // mitad de camino y el snap está apagado.
      if (!arrastre && destino === actual) return;
      irASlide(destino);
      if (arrastre) devolverSnapAlAsentarse();
    },
    [devolverSnapAlAsentarse, irASlide, totalTarjetas]
  );

  /**
   * **La banda sigue el dedo** (§255). Llega en cada `touchmove` **con el flick ya
   * reconocido** (ver `use-flick-lateral.ts`), con el desplazamiento en px desde ese
   * punto.
   *
   * 🔑 Todo es **DOM**: `scrollLeft` a mano y el `scroll-snap` apagado mientras dura el
   * gesto. Con el snap **obligatorio** activo el navegador **revierte** cualquier
   * `scrollLeft` escrito a mano (medido: no movía nada), por eso se apaga acá y lo
   * devuelve `devolverSnapAlAsentarse` al aterrizar. El estado de React se toca recién
   * al resolver: durante el gesto, ni un re-render (§234) — y el `onScroll` que provocan
   * estas escrituras se ignora con `saltoRef`.
   */
  const arrastrarTarjeta = useCallback(
    (dx: number) => {
      const el = trackRef.current;
      if (!el) return;
      const paso = el.clientWidth || 1;
      if (!arrastreRef.current) {
        arrastreRef.current = {
          base: el.scrollLeft,
          origen: Math.round(el.scrollLeft / paso),
        };
        saltoRef.current = true;
        el.style.scrollSnapType = "none";
      }
      const max = (totalTarjetas - 1) * paso;
      el.scrollLeft = Math.min(max, Math.max(0, arrastreRef.current.base - dx));
    },
    [totalTarjetas]
  );

  /**
   * **Se soltó el dedo** después de un arrastre sobre la franja: se aterriza en la
   * tarjeta **más cercana**, igual que el snap nativo de afuera de la banda. Si el gesto
   * terminó siendo un flick, `desplazarTarjeta` ya resolvió y esto no hace nada.
   */
  const soltarArrastreTarjeta = useCallback(() => {
    const el = trackRef.current;
    const arrastre = arrastreRef.current;
    if (!el || !arrastre) return;
    arrastreRef.current = null;
    const paso = el.clientWidth || 1;
    irASlide(
      Math.min(totalTarjetas - 1, Math.max(0, Math.round(el.scrollLeft / paso)))
    );
    devolverSnapAlAsentarse();
  }, [devolverSnapAlAsentarse, irASlide, totalTarjetas]);

  /**
   * **Dial de los dots** (2026-10-29). El marcador de puntos vive **fuera** del
   * track del carrusel (no está dentro del `overflow-x-auto`), así que deslizar
   * encima no movía nada. Acá el gesto **no** imita al de la tarjeta (un flick = una
   * tarjeta): es **agarrar el dial por su punto activo y tirar**, como los puntos de
   * la pantalla de inicio de iOS (referencia que mandó el usuario en video).
   *
   * Reglas del gesto (pedido textual del usuario):
   * 1. **Sólo se arma si el dedo cae sobre el punto activo** (el ancho y de otro
   *    color). En cualquier otro lugar del control, el swipe no hace nada.
   * 2. **Se desencadena en el acto**: apenas el dedo sale de la **zona muerta**
   *    (`ZONA_MUERTA_DOTS_PX`, 16 px) hay que ver movimiento, **sin** necesidad de
   *    salir de los límites del control (los puntos miden ~6 px de alto).
   * 3. **Sigue solo**: mientras el dedo quede **a un lado** del punto que agarró, el
   *    dial encadena página tras página, con una **mini pausa** + **vibración** en
   *    cada una, hasta que el dedo se levanta, vuelve a la zona muerta o se llega a
   *    un extremo.
   *
   * 🔑 **Sentido invertido respecto del swipe de la tarjeta**: dedo a la
   * **izquierda** del punto ⇒ tarjeta **anterior** (`Balance ←`); a la **derecha**
   * ⇒ **siguiente**. El indicador se queda con el dedo y el contenido va al revés
   * (modelo de perilla).
   *
   * ⛔ **Nada de `scrollTo({ behavior: "smooth" })` ni de estado de React durante el
   * gesto.** Ese fue el bug del 2026-10-29 en prod: cada paso hacía un scroll
   * animado y el sistema cortaba la secuencia táctil (`touchcancel`) ⇒ se movía una
   * sola tarjeta y había que empezar de nuevo. El aterrizaje se anima **a mano con
   * `requestAnimationFrame`** escribiendo `scrollLeft` (la ruta de §255, que con el
   * dedo apoyado ya estaba probada en la franja del gráfico).
   */

  /** Pinta los dots para la página `activo` **sin React** (ver `GestoDots`). */
  const pintarDots = (activo: number) => {
    const cont = dotsRef.current;
    if (!cont) return;
    for (let i = 0; i < cont.children.length; i++) {
      (cont.children[i] as HTMLElement).className = claseDot(i === activo);
    }
  };

  /** Vibración por página, si el navegador la soporta (iOS no). */
  const vibrarDots = () => {
    if (typeof navigator.vibrate !== "function") return;
    try {
      navigator.vibrate(VIBRACION_DOTS_MS);
    } catch {
      /* sin soporte/permiso: el dial funciona igual */
    }
  };

  /**
   * **Cierra el dial**: deja el track clavado en `g.pagina`, devuelve el
   * `scroll-snap` y **recién ahí** mueve el foco de React (los dots y el detalle de
   * abajo), que es lo único que se re-renderiza en todo el gesto.
   */
  const asentarDots = (g: GestoDots) => {
    if (g.raf !== undefined) window.cancelAnimationFrame(g.raf);
    if (g.pausa !== undefined) window.clearTimeout(g.pausa);
    g.raf = undefined;
    g.pausa = undefined;
    g.ocupado = false;
    const el = trackRef.current;
    const slide = el?.children[g.pagina] as HTMLElement | undefined;
    if (el) {
      if (slide) el.scrollLeft = slide.offsetLeft;
      el.style.scrollSnapType = "";
    }
    pintarDots(g.pagina);
    if (gestoDotsRef.current === g) gestoDotsRef.current = null;
    irASlide(g.pagina);
  };

  /**
   * **Un paso del dial**: lleva el track a `destino` con **rAF** y, al aterrizar,
   * deja la **mini pausa** antes de encadenar el próximo. La vibración se dispara
   * al llegar, igual que el "click" de los puntos de iOS.
   */
  const darPasoDots = (g: GestoDots, destino: number) => {
    const el = trackRef.current;
    const slide = el?.children[destino] as HTMLElement | undefined;
    if (!el || !slide) return;
    g.ocupado = true;
    // Con el snap obligatorio el navegador **revierte** el `scrollLeft` escrito a
    // mano (§255): se apaga mientras dura el gesto y lo devuelve `asentarDots`.
    el.style.scrollSnapType = "none";
    const desde = el.scrollLeft;
    const hasta = slide.offsetLeft;
    // El reloj lo pone el primer cuadro del `rAF` (no `performance.now()` en el
    // cuerpo del componente: `react-hooks/purity` lo considera llamada impura).
    let inicio: number | null = null;
    const cuadro = (ahora: number) => {
      if (inicio === null) inicio = ahora;
      const avance = Math.min(1, (ahora - inicio) / DURACION_PASO_DOTS_MS);
      const suave = 1 - (1 - avance) * (1 - avance);
      el.scrollLeft = desde + (hasta - desde) * suave;
      if (avance < 1) {
        g.raf = window.requestAnimationFrame(cuadro);
        return;
      }
      g.raf = undefined;
      g.pagina = destino;
      pintarDots(destino);
      vibrarDots();
      g.pausa = window.setTimeout(() => {
        g.pausa = undefined;
        g.ocupado = false;
        if (g.soltado) asentarDots(g);
        else avanzarDots(g);
      }, PAUSA_PASO_DOTS_MS);
    };
    g.raf = window.requestAnimationFrame(cuadro);
  };

  /**
   * ¿El dedo pide otra página? Se avanza **de a una**: el ritmo lo marca la mini
   * pausa de `darPasoDots`.
   *
   * 🔑 Mientras el dedo **siga a un lado** del punto que agarró (fuera de la zona
   * muerta), el dial **sigue solo**: al terminar la mini pausa se vuelve a llamar a
   * esta función y pasa la página siguiente/anterior, hasta que el dedo se levanta,
   * vuelve a la zona muerta o se llega a un extremo.
   */
  const avanzarDots = (g: GestoDots) => {
    if (g.soltado || g.ocupado) return;
    const dx = g.xUltimo - g.x;
    if (Math.abs(dx) < ZONA_MUERTA_DOTS_PX) return;
    // Dedo a la **derecha** del punto ⇒ siguiente; a la **izquierda** ⇒ anterior.
    const destino = g.pagina + (dx > 0 ? 1 : -1);
    if (destino < 0 || destino > totalTarjetas - 1) return;
    darPasoDots(g, destino);
  };

  const alTocarDots = (e: TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    // Si el dial anterior quedó cerrando (su mini pausa o su aterrizaje), se cierra
    // ya: si no, dos motores escribirían `scrollLeft` a la vez.
    const previo = gestoDotsRef.current;
    if (previo) asentarDots(previo);
    gestoDotsRef.current = null;
    const cont = dotsRef.current;
    const activo = cont?.children[indice] as HTMLElement | undefined;
    if (!t || !cont || !activo) return;
    // **El dial sólo se arma si el dedo cae sobre el punto activo** (el ancho y de
    // otro color): en cualquier otro lugar del control el swipe **no** hace nada.
    const fila = cont.getBoundingClientRect();
    const caja = activo.getBoundingClientRect();
    const sobreActivo =
      t.clientX >= caja.left - TOLERANCIA_DOT_ACTIVO_PX &&
      t.clientX <= caja.right + TOLERANCIA_DOT_ACTIVO_PX;
    const enLaFila =
      t.clientY >= fila.top - TOLERANCIA_VERTICAL_DOTS_PX &&
      t.clientY <= fila.bottom + TOLERANCIA_VERTICAL_DOTS_PX;
    if (!sobreActivo || !enLaFila) return;
    gestoDotsRef.current = {
      x: t.clientX,
      y: t.clientY,
      xUltimo: t.clientX,
      pagina: indice,
      activo: false,
      soltado: false,
      ocupado: false,
    };
  };

  const alMoverDots = (e: TouchEvent<HTMLDivElement>) => {
    const g = gestoDotsRef.current;
    const t = e.touches[0];
    if (!g || !t || g.soltado) return;
    g.xUltimo = t.clientX;
    if (!g.activo) {
      const dx = t.clientX - g.x;
      const dy = t.clientY - g.y;
      // Se arma apenas el dedo sale de la zona muerta: **no** hay que salir del
      // control para que el dial reaccione. El gesto vertical sigue siendo el scroll
      // de la página.
      if (Math.abs(dx) < ZONA_MUERTA_DOTS_PX || Math.abs(dx) <= Math.abs(dy)) {
        return;
      }
      g.activo = true;
      // Con el dedo apoyado no puede haber re-render: el `onScroll` de nuestras
      // escrituras de `scrollLeft` no debe re-sincronizar el foco.
      saltoRef.current = true;
    }
    avanzarDots(g);
  };

  /** Se soltó el dedo (o el navegador se quedó con el gesto): no se encadena más. */
  const alTerminarDots = () => {
    const g = gestoDotsRef.current;
    if (!g || !g.activo) {
      gestoDotsRef.current = null;
      return;
    }
    g.soltado = true;
    // Si el aterrizaje ya terminó (sólo quedaba la mini pausa) se cierra en el acto.
    if (!g.ocupado || g.raf === undefined) asentarDots(g);
  };

  /**
   * **Silencia la banda** (2026-10-05): mientras lo esté, los eventos que **sólo**
   * puede emitir un mouse quedan cortados (ver el efecto de abajo), así que los
   * `mouse*`/`pointer*` **emulados** que iOS emite después de soltar el dedo **no
   * llegan a Recharts** y no pueden volver a encender el tooltip.
   *
   * 🔑 Es la banda entera (no sólo la tarjeta tocada: al hacer flick el carrusel queda
   * en **otra** tarjeta y esos eventos caen ahí) y es un **`ref`**: silenciar **no**
   * re-renderiza nada. Lo pide cada `CuentaSlide` al detectar el gesto rápido, al
   * confirmarse el flick y al soltar.
   */
  const silenciarBanda = useCallback(() => {
    silenciadoRef.current = true;
    if (finSilencioRef.current !== undefined) {
      window.clearTimeout(finSilencioRef.current);
    }
    // Red de seguridad: si no llega ningún toque nuevo, el silencio se levanta solo
    // (que un `hover` no quede bloqueado para siempre en un equipo con mouse).
    finSilencioRef.current = window.setTimeout(() => {
      silenciadoRef.current = false;
    }, SILENCIO_MAX_MS);
  }, []);

  /**
   * Un **solo** par de listeners para todo el panel (se monta una vez: nada que
   * agregar ni quitar durante los gestos):
   *
   * - `touchstart` (captura, pasivo) ⇒ **despierta** la banda. Un toque real es la
   *   señal de que el usuario vuelve a interactuar, y de paso el tooltip queda
   *   disponible para ese gesto.
   * - `EVENTOS_EMULADOS` ⇒ se **cortan** mientras la banda está silenciada.
   *
   * ⚠️ **No** se despierta con `mousedown`/`pointerdown` a propósito: iOS los emite
   * **emulados** después del toque y volverían a habilitar el tooltip pegado.
   */
  useEffect(() => {
    const raiz = bandaRef.current;
    if (!raiz) return;
    const alTocar = () => {
      silenciadoRef.current = false;
    };
    const tragar = (e: Event) => {
      if (silenciadoRef.current) e.stopPropagation();
    };
    raiz.addEventListener("touchstart", alTocar, { capture: true, passive: true });
    for (const tipo of EVENTOS_EMULADOS) {
      raiz.addEventListener(tipo, tragar, { capture: true });
    }
    return () => {
      raiz.removeEventListener("touchstart", alTocar, { capture: true });
      for (const tipo of EVENTOS_EMULADOS) {
        raiz.removeEventListener(tipo, tragar, { capture: true });
      }
    };
  }, []);

  useEffect(
    () => () => {
      if (finSilencioRef.current !== undefined) {
        window.clearTimeout(finSilencioRef.current);
      }
      if (snapRef.current !== undefined) {
        window.clearInterval(snapRef.current);
      }
      // El motor del dial puede quedar vivo unos ms después de soltar el dedo.
      const g = gestoDotsRef.current;
      if (g?.raf !== undefined) window.cancelAnimationFrame(g.raf);
      if (g?.pausa !== undefined) window.clearTimeout(g.pausa);
    },
    []
  );

  /**
   * **Top bar**: marca en el `<html>` si el contenido salió del tope (para que la
   * barra pase de transparente a translúcida — ver `globals.css`). Se escucha el
   * `scroll` del **`<main>` interno** (es quien scrollea; la ventana no) y se llama
   * al setter en cada evento (el toggle de `classList` es idempotente y barato).
   */
  useEffect(() => {
    const root = document.querySelector<HTMLElement>("main");
    if (!root) return;
    const onScroll = () => setTopbarScrolled(root.scrollTop > UMBRAL_TOPBAR_PX);
    onScroll();
    root.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      root.removeEventListener("scroll", onScroll);
      // Al salir de Inicio la barra vuelve a su estado transparente.
      setTopbarScrolled(false);
    };
  }, []);

  return (
    // A sangre: cancela el padding del `<main>` (px-4/lg:px-6 + pt-[--app-top])
    // para que la banda llegue hasta los bordes y hasta arriba de todo.
    //
    // ⚠️ `--app-top` está en px de **dispositivo** (tiene que coincidir con la
    // barra superior, que no se escala) y estas dos medidas viven **dentro** de la
    // capa de zoom ⇒ se dividen por `--fp-zoom` (zoom propio del contenido,
    // `components/layout/zoom-contenido.tsx`). Sin la división, con zoom 200 % la
    // banda dejaba 3.5rem de aire de más arriba.
    <div className="-mx-4 -mt-[calc(var(--app-top)/var(--fp-zoom,1))] lg:-mx-6">
      {/* ───────── BANDA (hero) ───────── */}
      {/* Sin `border-b`: el usuario pidió sacar la línea clara que se veía entre la
          banda y los datos de abajo. El corte lo marca el **tono** de la banda
          (`bg-muted`) contra el fondo de la página, no una línea. */}
      <div
        ref={bandaRef}
        data-inicio-hero=""
        className="relative bg-muted"
        style={{ paddingTop: "calc(var(--app-top) / var(--fp-zoom, 1))" }}
      >
        {/* Carrusel: full-width, una tarjeta por vista, snap sin peek ni gap. */}
        <div
          ref={montarTrack}
          onScroll={onScroll}
          className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <CuentaSlide
            titulo="Balance Actual"
            monto={numberToCurrency(data.balance, data.monedaPredeterminadaISO)}
            esBalance
            aporte={aportes}
            monedaISO={data.monedaPredeterminadaISO}
            conGrafico
          />
          {cuentas.map((c, i) => {
            const idx = i + 1;
            return (
              <CuentaSlide
                key={c.id}
                titulo={c.title}
                monto={c.value}
                esBalance={false}
                alFlick={desplazarTarjeta}
                alArrastrarFlick={arrastrarTarjeta}
                alSoltarArrastre={soltarArrastreTarjeta}
                alSilenciar={silenciarBanda}
                evolucion={(c.values ?? []).map((v, k) => ({
                  name: c.labels?.[k] ?? "",
                  value: v,
                }))}
                monedaISO={c.monedaISO ?? data.monedaPredeterminadaISO}
                cuentaId={c.id ?? undefined}
                conGrafico={idx <= montadosHasta}
              />
            );
          })}
        </div>

        {/* Chevrones del carrusel: **sólo desktop** (`hidden lg:flex`). En pantalla
            grande no hay swipe, así que se pasa de cuenta con estos dos botones, uno
            a cada lado, **alineados con los botones de acciones rápidas** del slide
            (2026-10-07). El contenedor es `pointer-events-none` (no tapa el gráfico ni
            los botones) y cada botón lo reactiva (`pointer-events-auto`).
            📏 `pb-[39.4px]`: medio botón (18 px) por debajo del centro de los
            círculos de acción, que están a 57,4 px del borde inferior de la banda
            (dots 24 px + rótulo 16,4 px + medio círculo 17 px). Se mide desde abajo
            —y no desde arriba— porque **todo lo que está arriba de las acciones es
            fijo** (título + monto + gráfico: 96 px de serie + chips del tooltip en
            línea, 142 px desde 2026-12-27); si cambia el alto del gráfico o el
            `leading` del rótulo de `AccionCirculo`, se re-mide acá. */}
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 hidden items-end justify-between px-2 pb-[39.4px] lg:flex lg:px-4"
          style={{ top: "calc(var(--app-top) / var(--fp-zoom, 1))" }}
        >
          <ChevronTarjeta
            dir={-1}
            disabled={indice === 0}
            onClick={() => desplazarTarjeta(-1)}
          />
          <ChevronTarjeta
            dir={1}
            disabled={indice >= totalTarjetas - 1}
            onClick={() => desplazarTarjeta(1)}
          />
        </div>

        {/* Dots: dentro de la banda, abajo de las acciones. En **monocromo** desde
            el 2026-10-03 (el activo era azul `--primary`: el usuario pidió sacar el
            azul de la barra y de este carrusel; el activo ahora es un blanco más
            ancho, igual que el tab activo de la barra inferior).
            `mt-3` (`12 px`, el doble de los 6 px que tenía) para despegarlos de los
            rótulos de las acciones — pedido del 2026-10-07.
            `touch-pan-y`: el gesto **horizontal** lo toma este control (el dial que
            pasa de tarjeta) y el vertical lo sigue tomando la página. */}
        <div
          ref={dotsRef}
          className="mt-3 flex touch-pan-y items-center justify-center gap-1.5 pb-1.5"
          onTouchStart={alTocarDots}
          onTouchMove={alMoverDots}
          onTouchEnd={alTerminarDots}
          onTouchCancel={alTerminarDots}
        >
          {Array.from({ length: totalTarjetas }).map((_, i) => (
            <i key={i} aria-hidden="true" className={claseDot(i === indice)} />
          ))}
        </div>
      </div>

      {/* ── Debajo de la banda: detalle de la tarjeta en foco ── */}
      <div className="px-4 pt-4 lg:px-6">
        {cuentas.length === 0 && (
          <p className="mb-3 rounded-2xl border border-border bg-card px-4 py-3 text-[13px] text-subtitle">
            No hay cuentas cargadas.
          </p>
        )}
        {indice === 0 ? (
          /* Foco = resumen: el aporte de cada cuenta al balance, de mayor a menor. */
          <AporteCuentasLista
            data={aportes}
            currency={data.monedaPredeterminadaISO}
            onIrACuenta={irACuenta}
          />
        ) : cuenta ? (
          <MovimientosCuentaClient
            key={cuenta.id}
            embebido
            cuenta={{
              id: cuenta.id!,
              nombre: cuenta.title,
              saldo: 0,
              monedaISO: cuenta.monedaISO ?? data.monedaPredeterminadaISO,
            }}
            primeraPagina={
              (listo
                ? leerPrimeraPagina(cuenta.id)
                : historialesIniciales[cuenta.id]) ?? PAGINA_VACIA
            }
            monedaPredeterminadaISO={data.monedaPredeterminadaISO}
          />
        ) : null}
      </div>
    </div>
  );
}
