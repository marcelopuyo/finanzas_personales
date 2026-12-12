// PWA — constantes y utilidades compartidas entre el cliente y el service
// worker (`public/sw.js`).
//
// ⚠️ `public/sw.js` se sirve tal cual (no pasa por el bundler), así que NO puede
// importar este archivo: los nombres de los mensajes están DUPLICADOS ahí a
// propósito. Si cambiás uno, cambiá el otro.
//
// ℹ️ Desde el versionado (2026-09-15) el SW NO lleva una versión propia: sus
// cachés tienen nombres FIJOS (`fp-assets` / `fp-data` / `fp-meta`) y la
// invalidación la decide el `buildId` del deploy (`lib/version.ts` +
// `/version.json`, ver `sincronizarBuild()` en `public/sw.js`).

import { invalidarHistoriales } from "./historial-cuentas";

/** Ruta del service worker. Va en la raíz para poder controlar todo el sitio. */
export const PWA_SW_URL = "/sw.js";

/** Mensajes cliente ↔ service worker (mismos valores que en `public/sw.js`). */
export const SW_MSG = {
  /**
   * SW → pestañas: el documento servido vino de la caché. `stale: true` = se
   * sirvió **al instante** mientras la red se revalida en segundo plano (el
   * cliente pide el RSC actualizado sin mostrar nada); `stale: false` = fallback
   * real sin conexión.
   */
  servedFromCache: "fp:served-from-cache",
  /** Pestaña → SW: "¿este documento me lo serviste de la caché?". */
  amIFromCache: "fp:am-i-from-cache",
  /**
   * Pestaña → SW: ¿se puede servir el documento cacheado al instante?
   * Solo con **candado biométrico** (así el documento cacheado siempre se ve
   * detrás de la biometría y no queda expuesto si la sesión venció).
   */
  setInstantOpen: "fp:set-instant-open",
  /** Pestaña → SW: guardá/refrescá el documento de esta ruta (cada ingreso). */
  cacheRoute: "fp:cache-route",
  /** Pestaña → SW: el build que está corriendo la app (invalida caché si cambió). */
  build: "fp:build",
  /** Pestaña → SW: borrar TODO el caché (logout explícito). */
  clearAllCaches: "fp:clear-all-caches",
  /**
   * Pestaña → SW: borrar SOLO los documentos cacheados (y la política de
   * arranque instantáneo), sin tocar los assets. Se usa al **iniciar sesión**,
   * para que el arranque instantáneo nunca muestre pantallas cacheadas de otro
   * usuario (o de una sesión anterior) en este dispositivo.
   */
  clearDocuments: "fp:clear-documents",
  /** Pestaña → SW: el usuario aceptó la versión nueva (el SW deja de esperar). */
  skipWaiting: "fp:skip-waiting",
} as const;

/**
 * Habilita/deshabilita el **arranque instantáneo** en este dispositivo (lo lee
 * el SW antes de servir un documento). Se usa después del login: la pantalla de
 * acceso renderiza con `instantOpen=false` y, sin este aviso, la política
 * quedaría apagada hasta la próxima carga completa.
 */
export function marcarArranqueInstantaneo(enabled: boolean): void {
  if (typeof window === "undefined") return;
  navigator.serviceWorker?.controller?.postMessage({
    type: SW_MSG.setInstantOpen,
    enabled,
  });
}

/**
 * Borra la caché de **DOCUMENTOS** (HTML de pantallas + política de arranque
 * instantáneo) sin tocar los estáticos. Se llama al **iniciar sesión**: el
 * arranque instantáneo no debe poder mostrar pantallas de otro usuario que haya
 * usado el dispositivo antes.
 */
export async function limpiarDocumentosCache(): Promise<void> {
  if (typeof window === "undefined") return;
  invalidarHistoriales();
  try {
    if (typeof caches !== "undefined") {
      await Promise.all(
        ["fp-data", "fp-meta", "fp-policy"].map((nombre) => caches.delete(nombre))
      );
    }
  } catch {
    /* la limpieza nunca debe romper el login */
  }
  navigator.serviceWorker?.controller?.postMessage({
    type: SW_MSG.clearDocuments,
  });
}

/** ¿La app corre INSTALADA (standalone) en vez de en una pestaña del navegador? */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    // Propiedad legacy de iOS Safari.
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** ¿Es iOS/iPadOS? (iPadOS 13+ se identifica como Mac: se detecta por el touch). */
export function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  if (/iPad|iPhone|iPod/.test(navigator.userAgent)) return true;
  return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
}

/**
 * Borra TODO el caché de la app (documentos con datos + estáticos) y pide al
 * service worker que vuelva a precachear la base del modo offline (página de
 * offline + iconos + manifest, que no contienen datos del usuario).
 *
 * Se llama SOLO en el **logout explícito** (decisión del usuario, 2026-09-15):
 * cerrar sesión a mano debe dejar el dispositivo limpio. ⚠️ NO se llama al caer
 * en `/login`, porque ahí se borraría la caché de quien solo dejó vencer la
 * sesión y quiere poder abrir la app sin conexión.
 */
export async function clearAllCaches(): Promise<void> {
  if (typeof window === "undefined") return;
  // Caché en memoria de la 1ª página por cuenta (no pasa por el SW): se vacía
  // acá también para que un logout no deje datos del usuario en la pestaña.
  invalidarHistoriales();
  try {
    if (typeof caches !== "undefined") {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
  } catch {
    /* la limpieza nunca debe romper el logout */
  }
  // El SW además vuelve a precachear la base del modo offline.
  navigator.serviceWorker?.controller?.postMessage({
    type: SW_MSG.clearAllCaches,
  });
}
