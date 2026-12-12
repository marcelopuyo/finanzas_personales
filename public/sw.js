/*
 * Service worker de Finanzas Personales (PWA).
 *
 * ⚠️ Este archivo se sirve TAL CUAL desde `/sw.js` (vive en `public/`): no pasa
 * por el bundler, no lo ve TypeScript y no lo lintea ESLint (ver
 * `eslint.config.mjs`). Por eso los NOMBRES DE MENSAJE están duplicados respecto
 * de `lib/pwa.ts` — si cambiás uno, cambiá el otro.
 *
 * ℹ️ Versionado (2026-09-15): este SW NO lleva una versión propia. Sus cachés
 * tienen nombres FIJOS (`fp-assets` / `fp-data` / `fp-meta`) y la invalidación la
 * decide el `buildId` del deploy (versión + commit, que la app publica en
 * `/version.json` y avisa por mensaje): `sincronizarBuild()` descarta los
 * DOCUMENTOS de la versión anterior cuando el build cambia.
 *
 * Estrategia (decisiones 2026-09-14):
 * - ESTÁTICOS (`/_next/static/**`, `/icons/**`) → cache-first. Los chunks llevan
 *   hash, así que nunca se sirven viejos.
 * - NAVEGACIONES (documentos) → **stale-while-revalidate** cuando la app habilitó
 *   el "arranque instantáneo" (`fp:set-instant-open`: candado biométrico
 *   biométrico): se sirve el documento cacheado al instante y se revalida en
 *   segundo plano. Sin ese permiso, network-first SIN timeout (la caché entra
 *   solo cuando la red falla), como antes.
 * - `/api/**` y POST (Server Actions) → red siempre, nunca caché.
 * - Al abrir una sección principal se guardan sus cuatro documentos; luego se
 *   revalidan únicamente después de una escritura local o al desbloquear.
 * - La caché de documentos (`fp-data-*`) es HTML con montos y nombres del
 *   usuario: se BORRA ENTERA en el logout explícito (decisión 2026-09-15).
 *   ⚠️ NO se borra al caer en `/login` (ahí solo venció la sesión).
 * - Actualización: el SW nuevo queda en `waiting` hasta que el usuario acepta
 *   (la app muestra un toast con "Recargar"); al reabrir la app entra solo.
 */

const CACHE_PREFIX = "fp-";
// Nombres FIJOS: la invalidación ya no se hace renombrando cachés con una
// versión manual (que había que duplicar en `lib/pwa.ts`), sino comparando el
// `buildId` del deploy. Ver `sincronizarBuild()`.
const ASSET_CACHE = `${CACHE_PREFIX}assets`;
const DATA_CACHE = `${CACHE_PREFIX}data`;
const META_CACHE = `${CACHE_PREFIX}meta`;
/** Política de "arranque instantáneo" (sobrevive a los deploys). */
const POLICY_CACHE = `${CACHE_PREFIX}policy`;
/** Clave interna (en POLICY_CACHE) con `"1"`/`"0"`. */
const INSTANT_OPEN_KEY = "/__fp-instant-open__";
/** Clave interna (dentro de META_CACHE) con el buildId ya sincronizado. */
const BUILD_KEY = "/__fp-build__";
/** BuildId que publica el deploy. */
const VERSION_URL = "/version.json";

/** Estáticos que se precachean al instalar (no tienen datos del usuario). */
const PRECACHE = [
  "/offline",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/maskable-512.png",
  "/icon.png",
  "/apple-icon.png",
];

/**
 * Documentos de arranque: se precachean al instalar (con la sesión activa).
 * Si el servidor responde con un redirect (sesión vencida → /login) se descarta.
 */
const PRECACHE_DOCS = [
  "/dashboard",
  "/dashboard/gastos",
  "/dashboard/ingresos",
  "/dashboard/resultados",
];

/**
 * Tope de documentos cacheados (los más viejos se van descartando). Se cuentan
 * por URL completa, así que cada variante con filtros (`?estado=…`) es una
 * entrada: el tope cubre de sobra todas las pantallas de la app.
 */
const DOCS_LIMIT = 60;
/**
 * Si el documento de una ruta se guardó hace menos que esto, `cache-route` no lo
 * vuelve a pedir: acaba de guardarlo su propia navegación.
 */
const FRESH_MS = 10 * 1000;
/** Vencimiento de un documento cacheado: 15 días. */
const DOCS_TTL = 15 * 24 * 60 * 60 * 1000;
/** Ruta de la página que se muestra cuando no hay red ni documento cacheado. */
const OFFLINE_URL = "/offline";

// Mensajes (mismos valores que `SW_MSG` en `lib/pwa.ts`).
const MSG_SERVED_FROM_CACHE = "fp:served-from-cache";
const MSG_AM_I_FROM_CACHE = "fp:am-i-from-cache";
const MSG_CACHE_ROUTE = "fp:cache-route";
const MSG_BUILD = "fp:build";
const MSG_CLEAR_ALL_CACHES = "fp:clear-all-caches";
const MSG_SKIP_WAITING = "fp:skip-waiting";
const MSG_SET_INSTANT_OPEN = "fp:set-instant-open";
const MSG_CLEAR_DOCUMENTS = "fp:clear-documents";

/**
 * clientIds a los que se les sirvió el DOCUMENTO desde la caché.
 * Valor: `true` = servido al instante mientras se revalida (SWR);
 * `false` = fallback real sin conexión. La app pregunta al montar
 * (`MSG_AM_I_FROM_CACHE`) para revalidar en silencio solo en el primer caso.
 */
const servedFromCache = new Map();

/**
 * Cola de las operaciones que tocan la caché de DOCUMENTOS. El login manda
 * `clear-documents` (borra `fp-data`/`fp-meta`/`fp-policy`) y **enseguida**
 * `set-instant-open`; sin serializar, el borrado podía terminar después de la
 * escritura y dejar la política apagada hasta la próxima carga.
 */
let colaDocumentos = Promise.resolve();
function enColaDocumentos(tarea) {
  colaDocumentos = colaDocumentos.then(tarea, tarea);
  return colaDocumentos;
}

// ─────────────────────────────────────────────────────────────────────────────
// Ciclo de vida
// ─────────────────────────────────────────────────────────────────────────────

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      await sincronizarBuild(await buildIdDesplegado());
      await precache();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Borrar las cachés de versiones anteriores (solo las de esta app).
      const keep = [ASSET_CACHE, DATA_CACHE, META_CACHE, POLICY_CACHE];
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && !keep.includes(key))
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// Versionado del build
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Sincroniza el build del deploy.
 *
 * Si el `buildId` cambió (deploy nuevo), los DOCUMENTOS cacheados son snapshots
 * de la versión anterior: se descartan (`fp-data` + `fp-meta`) y se vuelve a
 * precachear la base del modo offline. Los ESTÁTICOS se conservan a propósito:
 * sus nombres llevan hash, así que nunca se sirven viejos y sirven de red de
 * seguridad offline.
 */
async function sincronizarBuild(buildId) {
  if (!buildId) return;

  const meta = await caches.open(META_CACHE);
  const guardado = await meta.match(BUILD_KEY);
  const anterior = guardado ? await guardado.text() : null;
  if (anterior === buildId) return;

  await Promise.all([caches.delete(DATA_CACHE), caches.delete(META_CACHE)]);
  // Los assets del OCR no llevan hash en el nombre: si no se borran, tras un
  // deploy el SW seguiría sirviendo el core/idioma de la versión anterior
  // (plan OCR §3.4). Los estáticos con hash, en cambio, se conservan.
  await borrarOcrDelCache();
  const metaNueva = await caches.open(META_CACHE);
  await metaNueva.put(BUILD_KEY, new Response(buildId));

  // En una instalación nueva (`anterior === null`) el precache lo hace `install`.
  if (anterior) await precache();
}

/** `buildId` publicado en `/version.json` ("sin-version" si no se pudo leer). */
async function buildIdDesplegado() {
  try {
    const response = await fetch(VERSION_URL, { cache: "no-store" });
    if (!response.ok) return "sin-version";
    const data = await response.json();
    return data && data.buildId ? String(data.buildId) : "sin-version";
  } catch {
    return "sin-version";
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Precarga
// ─────────────────────────────────────────────────────────────────────────────

async function precache() {
  // 1) Estáticos: una falla puntual no debe abortar la instalación.
  const assets = await caches.open(ASSET_CACHE);
  await Promise.all(
    PRECACHE.map(async (url) => {
      try {
        const response = await fetch(url, { cache: "reload" });
        if (!response.ok || response.redirected) return;
        const stored = response.clone();
        // La página de offline se sirve SIN red: hay que cachear también los
        // chunks/CSS/fuentes que referencia en su HTML. Si no, el HTML se ve
        // pero falla la hidratación (y con ella el botón Reintentar y la
        // auto-recuperación).
        const html = url === OFFLINE_URL ? await response.clone().text() : null;
        await assets.put(url, stored);
        if (html) await cacheDocumentAssets(html, assets);
      } catch {
        /* se reintenta en el próximo fetch */
      }
    })
  );

  // 2) Documentos de arranque (solo si no hubo redirect a /login).
  await Promise.all(
    PRECACHE_DOCS.map(async (url) => {
      try {
        const response = await fetch(url, { cache: "reload" });
        if (response.ok && response.type === "basic" && !response.redirected) {
          await storeDocument(url, response.clone());
        }
      } catch {
        /* sin sesión o sin red: no se precachea nada */
      }
    })
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Fetch
// ─────────────────────────────────────────────────────────────────────────────

/** Assets estáticos referenciados por un documento (`_next/static/...`). */
const ASSET_URL_RE = /\/_next\/static\/[^"'<>\s)\\]+/g;

/**
 * Cachea los assets que referencia un documento (chunks, CSS, fuentes).
 * Se usa con la página de offline, que tiene que funcionar con el servidor
 * caído: su HTML solo no alcanza, necesita sus chunks para hidratar.
 */
async function cacheDocumentAssets(html, cache) {
  const urls = new Set(html.match(ASSET_URL_RE) || []);
  await Promise.all(
    [...urls].map(async (url) => {
      try {
        if (await cache.match(url)) return;
        const response = await fetch(url, { cache: "reload" });
        if (response.ok && response.type === "basic") {
          await cache.put(url, response.clone());
        }
      } catch {
        /* un asset que falle no invalida el resto */
      }
    })
  );
}

self.addEventListener("fetch", (event) => {
  const request = event.request;

  // POST/PUT/DELETE (Server Actions) y todo lo que no sea GET: siempre a la red.
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // terceros → red
  if (url.pathname.startsWith("/api/")) return; // datos frescos siempre
  if (url.pathname === "/sw.js") return; // el propio SW no se cachea

  // Estáticos con hash / iconos → cache-first.
  // Los assets del OCR entran acá aunque NO lleven hash en el nombre: se
  // guardan la primera vez que se escanea (no en la instalación, que bajaría
  // ~16 MB de una) y así el escáner funciona sin conexión. Su invalidación por
  // deploy la hace `borrarOcrDelCache()` (ver `sincronizarBuild`).
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/ocr/")
  ) {
    event.respondWith(cacheFirst(event, request));
    return;
  }

  // Navegaciones (documentos) → SWR si la app lo habilitó; si no, network-first
  // con fallback a caché y a /offline.
  if (request.mode === "navigate") {
    event.respondWith(documentoConCacheInstantanea(event, request));
  }

  // Los payloads RSC de las navegaciones de cliente (`?_rsc=`) NO se cachean a
  // propósito: si se guardara un prefetch parcial, la navegación podría romperse.
  // Sin caché de RSC, offline Next cae a una navegación completa (MPA) y esa sí
  // la resuelve este SW desde la caché de documentos.
});

/**
 * Borra de `fp-assets` los assets del OCR (`/ocr/**`).
 *
 * Se llaman desde `sincronizarBuild()` cuando cambia el build: a diferencia de
 * `/_next/static/**`, estos archivos **no llevan hash** en el nombre, así que sin
 * este borrado el SW seguiría sirviendo el core o el idioma de la versión
 * anterior (plan OCR §3.4).
 */
async function borrarOcrDelCache() {
  try {
    const cache = await caches.open(ASSET_CACHE);
    const claves = await cache.keys();
    await Promise.all(
      claves
        .filter((peticion) => new URL(peticion.url).pathname.startsWith("/ocr/"))
        .map((peticion) => cache.delete(peticion))
    );
  } catch {
    /* si falla, el próximo fetch los volverá a pedir igual */
  }
}

/** Cache-first para estáticos: si está cacheado se sirve al instante. */
async function cacheFirst(event, request) {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response.ok && response.type === "basic") {
    event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
  }
  return response;
}

/** ¿El "arranque instantáneo" está habilitado en este dispositivo? */
async function instantOpenHabilitado() {
  try {
    const policy = await caches.open(POLICY_CACHE);
    const guardado = await policy.match(INSTANT_OPEN_KEY);
    return guardado ? (await guardado.text()) === "1" : false;
  } catch {
    return false;
  }
}

/** Guarda/actualiza la política de arranque instantáneo. */
async function setInstantOpen(enabled) {
  try {
    const policy = await caches.open(POLICY_CACHE);
    await policy.put(INSTANT_OPEN_KEY, new Response(enabled ? "1" : "0"));
  } catch {
    /* si falla, se sigue con network-first (la política por defecto es "no") */
  }
}

/** Fetch del documento + guardado en caché. `null` si no hubo respuesta. */
async function fetchDocumentoYGuardar(request) {
  let response;
  try {
    response = await fetch(request);
  } catch {
    return null;
  }
  if (response.ok && response.type === "basic" && !response.redirected) {
    try {
      // Un fallo al guardar NO debe tumbar la navegación: igual se sirve la red.
      await storeDocument(request, response.clone());
    } catch {
      /* se reintenta en la próxima navegación */
    }
  }
  return response;
}

/**
 * Navegación de documento.
 *
 * **Con arranque instantáneo habilitado** (candado biométrico
 * biométrico): devuelve YA el documento cacheado y deja corriendo el fetch real
 * (`event.waitUntil`) para refrescar `fp-data`. La página recibe `stale: true` y
 * pide el RSC actualizado en silencio (sin banner ni skeleton).
 *
 * **Sin ese permiso** (o sin documento cacheado): network-first SIN timeout como
 * siempre, con fallback a caché y a /offline.
 */
function documentoConCacheInstantanea(event, request) {
  const clientId = event.resultingClientId || event.clientId;

  /**
   * La red arranca apenas se decide si hay documento cacheado. ⚠️ **No** puede
   * arrancar antes: el guardado en segundo plano pisaría `fp-data` y
   * `readDocument` devolvería la respuesta NUEVA en vez de la vieja (medido con
   * un harness: el "documento cacheado" salía ya revalidado).
   *
   * `waitUntil` se registra de forma sincrónica con una promesa "disparador"
   * para que el SW viva hasta terminar de guardar, aunque la red se inicie
   * después de leer la caché.
   */
  let arrancarRed;
  const red = new Promise((resolve) => {
    arrancarRed = resolve;
  }).then(() => fetchDocumentoYGuardar(request));
  event.waitUntil(red.then(() => {}).catch(() => {}));

  return (async () => {
    let cached;
    try {
      if (await instantOpenHabilitado()) cached = await readDocument(request);
    } catch {
      /* sin caché legible: se resuelve por red */
    }
    arrancarRed();

    if (cached) {
      servedFromCache.set(clientId, true);
      notifyFromCache(clientId, true);
      return cached;
    }

    const response = await red;
    if (response) {
      servedFromCache.delete(clientId);
      return response;
    }

    // Sin red: la caché sigue disponible como modo lectura offline aunque el
    // arranque instantáneo no esté permitido (esa política solo evita mostrar
    // datos de una sesión temporal ya cerrada cuando SÍ hay red).
    cached = await readDocument(request);
    if (cached) {
      servedFromCache.set(clientId, false);
      notifyFromCache(clientId, false);
      return cached;
    }

    // Sin documento cacheado:
    // - Si lo pedido ES la página de offline, se sirve de la caché de estáticos
    //   (donde está precacheada). Sin este caso entraríamos en un BUCLE INFINITO
    //   de redirects: /offline también es una navegación que falla sin red.
    // - Si no, se redirige a /offline llevando la ruta pedida en `?from=` para
    //   poder volver sola a donde el usuario quería ir cuando regrese la red.
    const url = new URL(request.url);
    if (url.pathname === OFFLINE_URL) {
      const offlinePage = await caches.match(OFFLINE_URL, {
        cacheName: ASSET_CACHE,
      });
      if (offlinePage) return offlinePage;
      // Precarga incompleta: mejor un error explícito que un bucle.
      return new Response("Sin conexión", {
        status: 503,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }

    const target = `${url.pathname}${url.search}`;
    return Response.redirect(
      `${OFFLINE_URL}?from=${encodeURIComponent(target)}`,
      302
    );
  })();
}

/**
 * Avisa a UNA pestaña que su documento vino de la caché.
 * `stale: true` = servido al instante mientras la red se revalida en segundo
 * plano (el cliente refresca los datos en silencio); `false` = fallback offline.
 */
async function notifyFromCache(clientId, stale) {
  if (!clientId) return;
  try {
    const client = await self.clients.get(clientId);
    client?.postMessage({
      type: MSG_SERVED_FROM_CACHE,
      value: true,
      stale: Boolean(stale),
    });
  } catch {
    /* la pestaña ya no existe */
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Caché de documentos (con marca de tiempo en una caché aparte, para no tener
// que reconstruir las respuestas — rearmar un Response puede romper los headers
// de `content-encoding`/`content-length`).
// ─────────────────────────────────────────────────────────────────────────────

async function storeDocument(request, response) {
  const cache = await caches.open(DATA_CACHE);
  const meta = await caches.open(META_CACHE);
  await cache.put(request, response);
  await meta.put(request.url, new Response(String(Date.now())));
  await trimDocuments();
}

async function readDocument(request) {
  const cache = await caches.open(DATA_CACHE);
  const response = await cache.match(request);
  if (!response) return undefined;

  const at = await documentTimestamp(request.url);

  // Sin marca de tiempo (o vencido) se descarta: mejor /offline que datos viejos.
  if (!at || Date.now() - at > DOCS_TTL) {
    await cache.delete(request);
    const meta = await caches.open(META_CACHE);
    await meta.delete(request.url);
    return undefined;
  }

  return response;
}

/** Marca de tiempo (ms) del documento guardado para esa URL (0 = no hay). */
async function documentTimestamp(href) {
  const meta = await caches.open(META_CACHE);
  const stamp = await meta.match(href);
  const at = stamp ? Number(await stamp.text()) : 0;
  return Number.isFinite(at) ? at : 0;
}

/**
 * Guarda (o refresca) el documento de una ruta que la app está mostrando.
 *
 * Lo pide `RouteCache` al abrir las secciones o después de una invalidación.
 * El fetch lo hace el SW (mismo origen ⇒ manda la cookie de sesión), por eso
 * funciona aunque la navegación haya sido de cliente (RSC, sin petición de documento).
 */
async function cacheRoute(rawUrl, force = false) {
  if (typeof rawUrl !== "string" || !rawUrl.startsWith("/")) return;

  let url;
  try {
    url = new URL(rawUrl, self.location.origin);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;
  // `?sw=` es el interruptor de QA del registro, no una ruta real.
  url.searchParams.delete("sw");

  // Si su propia navegación lo acaba de guardar, no hace falta re-pedirlo.
  const at = await documentTimestamp(url.href);
  if (!force && at && Date.now() - at < FRESH_MS) return;

  const request = new Request(url.href, {
    credentials: "same-origin",
    cache: "no-store",
  });
  for (let intento = 0; intento < 3; intento++) {
    try {
      const response = await fetch(request.clone());
      if (response.ok && response.type === "basic" && !response.redirected) {
        await storeDocument(request, response.clone());
        return;
      }
      // Un redirect suele indicar que la sesión ya no es válida; no cachear ni
      // reintentar esa respuesta.
      if (response.redirected || response.status < 500) return;
    } catch {
      // Se conserva el documento anterior y se reintenta abajo.
    }
    if (intento < 2) {
      await new Promise((resolve) => setTimeout(resolve, 1000 * (intento + 1)));
    }
  }
}

/** Descarta documentos vencidos y, si sobran, los más viejos hasta DOCS_LIMIT. */
async function trimDocuments() {
  const cache = await caches.open(DATA_CACHE);
  const meta = await caches.open(META_CACHE);
  const keys = await cache.keys();

  const entries = [];
  for (const key of keys) {
    const stamp = await meta.match(key.url);
    const at = stamp ? Number(await stamp.text()) : 0;
    entries.push({ key, at: Number.isFinite(at) ? at : 0 });
  }

  const expired = entries.filter(
    (entry) => entry.at === 0 || Date.now() - entry.at > DOCS_TTL
  );
  for (const entry of expired) {
    await cache.delete(entry.key);
    await meta.delete(entry.key.url);
  }

  const alive = entries
    .filter((entry) => !expired.includes(entry))
    .sort((a, b) => a.at - b.at);

  for (const entry of alive.slice(0, Math.max(0, alive.length - DOCS_LIMIT))) {
    await cache.delete(entry.key);
    await meta.delete(entry.key.url);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Mensajes desde la app
// ─────────────────────────────────────────────────────────────────────────────

self.addEventListener("message", (event) => {
  const data = event.data || {};

  // El usuario aceptó la versión nueva: dejar de esperar → se activa ya.
  if (data.type === MSG_SKIP_WAITING) {
    self.skipWaiting();
    return;
  }

  // La app avisa qué pantalla está mostrando: se guarda/refresca su documento.
  if (data.type === MSG_CACHE_ROUTE) {
    event.waitUntil(cacheRoute(data.url, data.force === true));
    return;
  }

  // La app avisa si este dispositivo puede arrancar desde la caché al instante.
  if (data.type === MSG_SET_INSTANT_OPEN) {
    event.waitUntil(
      enColaDocumentos(() => setInstantOpen(data.enabled === true))
    );
    return;
  }

  // La app avisa su BUILD (más fresco y confiable que `/version.json`: es el que
  // realmente está corriendo). Si cambió, se descartan los documentos viejos.
  if (data.type === MSG_BUILD) {
    event.waitUntil(sincronizarBuild(data.buildId));
    return;
  }

  // Logout explícito: fuera TODO lo cacheado y se vuelve a precachear la base
  // del modo offline (página de offline + iconos, que no son datos del usuario).
  if (data.type === MSG_CLEAR_ALL_CACHES) {
    event.waitUntil(clearAllCaches());
    return;
  }

  // Login exitoso: fuera SOLO los documentos (y la política de arranque
  // instantáneo). Así nunca se sirven pantallas cacheadas de otro usuario.
  if (data.type === MSG_CLEAR_DOCUMENTS) {
    event.waitUntil(enColaDocumentos(clearDocuments));
    return;
  }

  // ¿Este documento vino de la caché? Lo pregunta el cliente al montar para
  // saber si tiene que revalidar en silencio (solo cuando `stale` es true).
  if (data.type === MSG_AM_I_FROM_CACHE) {
    const client = event.source;
    client?.postMessage({
      type: MSG_SERVED_FROM_CACHE,
      value: servedFromCache.has(client.id),
      stale: servedFromCache.get(client.id) === true,
    });
  }
});

/** Borra SOLO documentos cacheados + política (se usa al iniciar sesión). */
async function clearDocuments() {
  await Promise.all([
    caches.delete(DATA_CACHE),
    caches.delete(META_CACHE),
    caches.delete(POLICY_CACHE),
  ]);
  servedFromCache.clear();
}

/** Borra TODO el caché de la app y deja lista la base del modo offline. */
async function clearAllCaches() {
  const keys = await caches.keys();
  await Promise.all(
    keys
      .filter((key) => key.startsWith(CACHE_PREFIX))
      .map((key) => caches.delete(key))
  );
  servedFromCache.clear();
  // `/dashboard` no se precachea acá: al salir ya no hay sesión (el fetch
  // redirige a /login y se descarta solo).
  await precache();
}
