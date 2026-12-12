"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { SW_MSG } from "@/lib/pwa";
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
 */
export function RevalidacionSilenciosa() {
  const router = useRouter();
  const ya = useRef(false);

  useEffect(() => {
    const sw = navigator.serviceWorker;
    if (!sw) return;

    const revalidar = async (stale: boolean) => {
      if (!stale || ya.current) return;
      if (navigator.onLine === false) return;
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

    sw.addEventListener("message", onMessage);
    // El mensaje del SW puede llegar antes de que React monte: se pregunta al
    // arrancar (mismo canal que usaba el banner offline).
    sw.controller?.postMessage({ type: SW_MSG.amIFromCache });

    return () => sw.removeEventListener("message", onMessage);
  }, [router]);

  return null;
}
