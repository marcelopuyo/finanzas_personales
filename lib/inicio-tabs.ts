/**
 * **Tocar "Inicio" estando ya en Inicio** (2026-12-11).
 *
 * La barra inferior vive en el **layout** y el carrusel de Inicio en la
 * **página**. Cuando la ruta ya es `/dashboard`, el `Link` de la barra no navega,
 * así que no hay props ni estado que compartir para que el carrusel vuelva a la
 * primera tarjeta (*Balance Actual*). Se avisa con un **evento de `window`**, el
 * mismo criterio que `lib/topbar-scroll.ts`: no se depende de que un store de
 * módulo sea la misma instancia en los dos bundles.
 */
const EVENTO = "fp:inicio-primera-tarjeta";

/** Pide que el carrusel de Inicio vuelva a la primera tarjeta (Balance). */
export function pedirPrimeraTarjetaInicio(): void {
  window.dispatchEvent(new Event(EVENTO));
}

/** Escucha el pedido anterior y devuelve la baja. */
export function escucharPrimeraTarjetaInicio(fn: () => void): () => void {
  window.addEventListener(EVENTO, fn);
  return () => window.removeEventListener(EVENTO, fn);
}
