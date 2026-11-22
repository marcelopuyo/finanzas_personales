import type { NextConfig } from "next";
import { execSync } from "node:child_process";
import pkg from "./package.json";

// ============================================================
// Versionado de la aplicación (2026-09-15)
// ------------------------------------------------------------
// Fuente única: `version` de package.json (SemVer) + el commit del deploy.
// Se inyectan como variables `env` de Next, que el bundler reemplaza por
// LITERALES: quedan disponibles igual en servidor y en cliente sin importar
// package.json al bundle. `lib/version.ts` las expone y `/version.json` las
// publica (lo usa el service worker para saber a qué build pertenecen sus
// cachés: ver `sincronizarBuild()` en public/sw.js).
//
// Al publicar un lote: subir `version` en package.json.
// (Los tags de git `vX.Y.Z` quedaron EN PAUSA: decisión del usuario, 2026-09-18.)
// ============================================================

/** Commit corto del deploy: en Vercel lo da el entorno; en local, git. */
function commitCorto(): string {
  const deVercel = process.env.VERCEL_GIT_COMMIT_SHA;
  if (deVercel) return deVercel.slice(0, 7);
  try {
    return execSync("git rev-parse --short HEAD", {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    return "local";
  }
}

const APP_VERSION = `v${pkg.version}`;
const APP_COMMIT = commitCorto();

const nextConfig: NextConfig = {
  reactCompiler: true,
  env: {
    NEXT_PUBLIC_APP_VERSION: APP_VERSION,
    NEXT_PUBLIC_APP_COMMIT: APP_COMMIT,
    /** Identifica al BUILD (versión + commit): lo usa el SW para invalidar caché. */
    NEXT_PUBLIC_APP_BUILD_ID: `${APP_VERSION}-${APP_COMMIT}`,
    NEXT_PUBLIC_APP_BUILT_AT: new Date().toISOString(),
  },
  // Paquetes nativos de servidor que no deben empaquetarse en el bundle
  serverExternalPackages: ["pg", "typeorm", "nodemailer"],
  experimental: {
    // Marca de la actualización de seguridad (2026-11-21, 16.4.3 → 16.4.6):
    // la pide `next upgrade --agent=security` para registrar que la app ya usa
    // la versión con los parches publicados.
    agentUpgrade: "security",
    // ⚠️ CRÍTICO para TypeORM en producción: Turbopack minifica los nombres de
    // clase y MUCHAS entidades quedan con el mismo nombre (ej. "i"), rompiendo
    // el `targetName` que TypeORM usa para ordenar dependencias al guardar
    // (errores "Entity metadata for s#X was not found" y "Cyclic dependency").
    // Con minify desactivado los nombres de clase se conservan y TypeORM
    // funciona estable en el bundle de producción.
    turbopackMinify: false,
    // Las secciones principales usan `<Link prefetch>` completo al abrir la app
    // y se conservan en el router del cliente. Escrituras/desbloqueo las invalidan;
    // el TTL largo evita consultar al servidor solo por navegar. Las demás rutas
    // mantienen el TTL dinámico existente.
    staleTimes: { dynamic: 30, static: 86400 },
    // Server Actions a través del TÚNEL de desarrollo (2026-09-26): el agente
    // de devtunnels reescribe el `Origin` a `localhost:3001` y agrega
    // `x-forwarded-host: <túnel>`; Next compara el host del `Origin` contra el
    // host de reenvío y, al no coincidir, ABORTA la acción por CSRF (500 en el
    // navegador: "does not match ... from a forwarded Server Actions request").
    // Acá se declara ese origen como confiable. SÓLO en desarrollo: en
    // producción la lista queda vacía y el chequeo sigue siendo estricto.
    ...(process.env.NODE_ENV === "development"
      ? {
          serverActions: {
            allowedOrigins: ["localhost:3001", "*.use.devtunnels.ms"],
          },
        }
      : {}),
  },
};

export default nextConfig;
