"use client";

import { useSyncExternalStore } from "react";
import { WifiOff } from "lucide-react";

/**
 * Banner "sin conexión" (PWA).
 *
 * Desde el **arranque instantáneo** (2026-12-11), el service worker puede servir
 * el documento desde la caché **estando online** para que la app abra al
 * instante: ese caso se revalida en silencio (`revalidacion-silenciosa.tsx`) y
 * **no muestra ningún aviso**. El banner queda reservado para cuando la app está
 * **realmente sin conexión**: `navigator.onLine === false`.
 *
 * Es un aviso PASIVO: no bloquea acciones (offline las escrituras fallan y el
 * error lo reporta el flujo normal de formularios).
 *
 * Va DENTRO del contenedor que scrollea (`PullToRefresh`) como primer hijo: al
 * ser `sticky` ocupa lugar en el flujo (empuja el contenido) y se queda fijo
 * justo debajo de la top bar, que es `fixed`.
 */

function subscribeOnline(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

const getOnlineSnapshot = () => navigator.onLine;
/** En el servidor se asume "hay conexión" (el banner es 100% cliente). */
const getServerOnlineSnapshot = () => true;

export function OfflineNotice() {
  const online = useSyncExternalStore(
    subscribeOnline,
    getOnlineSnapshot,
    getServerOnlineSnapshot
  );
  const offline = !online;

  if (!offline) return null;

  return (
    <div className="sticky top-[var(--app-top)] z-30 -mx-4 mb-3 border-b border-warning/30 bg-background px-4 py-2 lg:-mx-6 lg:px-6">
      <p className="flex items-center gap-2 text-[12px] font-medium text-warning">
        <WifiOff className="h-3.5 w-3.5 shrink-0" />
        Sin conexión · estás viendo una versión guardada
      </p>
      <p className="mt-0.5 pl-[22px] text-[11px] leading-snug text-subtitle">
        Solo lectura: no vas a poder guardar cambios hasta que se restablezca la
        conexión.
      </p>
    </div>
  );
}
