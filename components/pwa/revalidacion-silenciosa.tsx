"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { SW_MSG } from "@/lib/pwa";
import { DASHBOARD_CACHE_REFRESH_EVENT } from "@/lib/dashboard-cache";
import { servidorResponde } from "@/lib/net";

/**
 * **Revalidación silenciosa del arranque instantáneo** (2026-12-11).
 *
 * Cuando el service worker sirve el documento desde la caché mientras la red se
 * revalida en segundo plano (`stale: true`), la pantalla ya se ve sin skeleton y
 * sin banner. Acá se pide el RSC actualizado con `router.refresh()`: Next
 * reemplaza los datos **sin desmontar la UI** (no vuelve a mostrar `loading.tsx`).
 *
 * Reglas (pedido del usuario):
 * - **No avisa nada**: ni banner ni toast. Solo actúa si hay red.
 * - Si el servidor no responde (red engañosa / app caída), no se refresca para
 *   no romper una pantalla que está funcionando con datos locales.
 * - El fallback offline real (`stale: false`) **no** refresca.
 * - **Con el candado puesto NO se refresca** (2026-12-12): la sesión puede estar
 *   vencida y el refresh redirigiría a /login, tirando el dashboard cacheado. Se
 *   hace apenas el candado se abre (evento `DASHBOARD_CACHE_REFRESH_EVENT`).
 */
export function RevalidacionSilenciosa() {
  const router = useRouter();
  const ya = useRef(false);
  const pendiente = useRef(false);

  useEffect(() => {
    const sw = navigator.serviceWorker;
    if (!sw) return;

    const candadoPuesto = () =>
      document.querySelector("[data-app-lock]") !== null;

    const revalidar = async (stale: boolean, forzar = false) => {
      if (!stale || ya.current) return;
      if (navigator.onLine === false) return;
      if (!forzar && candadoPuesto()) {
        pendiente.current = true;
        return;
      }
      ya.current = true;
      if (!(await servidorResponde())) {
        ya.current = false;
        return;
      }
      router.refresh();
    };

    const onMessage = (event: MessageEvent) => {
      const data = event.data as
        | { type?: string; value?: boolean; stale?: boolean }
        | undefined;
      if (data?.type !== SW_MSG.servedFromCache) return;
      void revalidar(data.value === true && data.stale === true);
    };

    const onDesbloqueo = () => {
      if (!pendiente.current) return;
      pendiente.current = false;
      // `forzar`: el candado se acaba de abrir, pero React puede no haber
      // desmontado el overlay todavía (el evento sale en el mismo tick).
      void revalidar(true, true);
    };

    sw.addEventListener("message", onMessage);
    window.addEventListener(DASHBOARD_CACHE_REFRESH_EVENT, onDesbloqueo);
    // El mensaje del SW puede llegar antes de que React monte: se pregunta al
    // arrancar (mismo canal que usaba el banner offline).
    sw.controller?.postMessage({ type: SW_MSG.amIFromCache });

    return () => {
      sw.removeEventListener("message", onMessage);
      window.removeEventListener(DASHBOARD_CACHE_REFRESH_EVENT, onDesbloqueo);
    };
  }, [router]);

  return null;
}
