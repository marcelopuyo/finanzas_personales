import type { Metadata, Viewport } from "next";
import { Inter, Unbounded } from "next/font/google";
import { cookies } from "next/headers";
import "flag-icons/css/flag-icons.min.css";
import ThemeProvider from "@/components/layout/theme-provider";
import { ToasterProvider } from "@/components/layout/toaster";
import { SessionGuard } from "@/components/auth/session-guard";
import { SessionExpiredWatcher } from "@/components/auth/session-expired-watcher";
import { AppLock } from "@/components/auth/app-lock";
import { SwRegister } from "@/components/pwa/sw-register";
import { getSessionKind } from "@/backend/src/lib/auth";
import { biometriaParaBloqueo } from "@/backend/src/queries/webauthn";
import { THEME_COOKIE } from "@/lib/theme";
import { ZOOM_ACTIVO } from "@/lib/zoom-contenido";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-inter",
  display: "swap",
});

// Fuente del wordmark del logo ("finanzas") — Unbounded, elegida por el usuario (2026-08-09).
// Se expone como variable CSS para poder usarla también en Client Components.
const unbounded = Unbounded({
  subsets: ["latin"],
  weight: ["600"],
  variable: "--font-unbounded",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Finanzas Personales",
  description: "Gestión de finanzas personales",
  applicationName: "Finanzas",
  // PWA: permite abrir la app en modo standalone (oculta las barras del
  // navegador en iOS y Android). El manifest vive en /app/manifest.ts y Next
  // lo enlaza automáticamente como <link rel="manifest">.
  manifest: "/manifest.webmanifest",
  // iOS: emite `mobile-web-app-capable` (estándar) + `apple-mobile-web-app-capable`
  // (legacy), el nombre bajo el ícono (`apple-mobile-web-app-title`, hoy salía del
  // <title>) y la barra de estado translúcida, que es la que permite el borde a
  // borde controlado por safe-area (ver AppLayout/TopBar).
  appleWebApp: {
    capable: true,
    title: "Finanzas",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // ⚠️ CON EL ZOOM PROPIO ACTIVO (`ZOOM_ACTIVO` en `lib/zoom-contenido.ts`) se
  // capa el zoom del navegador: no hay CSS/HTML que exceptúe un elemento del pinch
  // nativo (escala TODO el visual viewport, barras incluidas) y además ese pinch es
  // el que dejaba la barra inferior despegada hasta reiniciar la app.
  // Con `maximum-scale=1` el navegador no zoomea y el zoom de la app (capa de
  // contenido, botones en «Más» y pinch propio) es el único que hay.
  // 🔧 Al apagar la feature, volver a `maximumScale: 5, userScalable: true`.
  maximumScale: ZOOM_ACTIVO ? 1 : 5,
  userScalable: !ZOOM_ACTIVO,
  // PWA standalone: el contenido ocupa también las áreas seguras (notch y barra
  // inferior). Sin esto iOS deja una banda muerta arriba; con esto, cada parte de
  // la chrome suma su `env(safe-area-inset-*)` (top bar, bottom bar, FAB).
  viewportFit: "cover",
  // Tema para la barra del navegador (Android) y el área de la barra de estado
  // en modo standalone (iOS), según el scheme del dispositivo.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f7f9" },
    { media: "(prefers-color-scheme: dark)", color: "#151517" },
  ],
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Leer la preferencia de tema desde la cookie en cada ingreso (server-side)
  const store = await cookies();
  const themeCookie = store.get(THEME_COOKIE)?.value;
  const isDark = themeCookie === "dark";

  // ¿Este dispositivo puede desbloquear con biometría? Gobierna el bloqueo de la
  // app al reanudar desde segundo plano (components/auth/app-lock.tsx): sin una
  // passkey del usuario en ESTE equipo el bloqueo no se arma.
  const bloqueoBiometrico = await biometriaParaBloqueo();
  // Cualquier sesión con passkey en este equipo se protege con biometría al
  // abrir/reanudar (decisión 2026-12-12): la sesión persistente evita el login,
  // pero no el candado. Sin passkey no se bloquea (no habría con qué desbloquear).
  const tipoSesion = await getSessionKind();

  return (
    <html
      lang="es"
      className={`${inter.variable} ${unbounded.variable} h-full antialiased${isDark ? " dark" : ""}`}
      suppressHydrationWarning
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var t = null;
                  var parts = document.cookie.split('; ');
                  for (var i = 0; i < parts.length; i++) {
                    if (parts[i].indexOf('theme=') === 0) {
                      t = decodeURIComponent(parts[i].substring(6));
                      break;
                    }
                  }
                  if (t === 'dark' || (!t && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
                    document.documentElement.classList.add('dark');
                  }
                  // Sin conexión: se avisa ANTES del primer paint para que el
                  // candado (que viene renderizado del servidor) no parpadee.
                  // Con esta clase, el CSS lo oculta: la app arranca en modo
                  // lectura (§96) sin ver ni un frame del cerrojo.
                  if (navigator.onLine === false) {
                    document.documentElement.classList.add('fp-sin-red');
                  }
                } catch(e) {}
              })();
            `,
          }}
        />
      </head>
      <body className="min-h-full bg-background font-sans">
        <ThemeProvider>
          <SessionGuard />
          {/* Sesión vencida en una Server Action: `Next` redirige al /login y la
              acción nunca corre, así que el usuario veía un error genérico. Este
              parche detecta el redirect y manda a /login con el aviso. */}
          <SessionExpiredWatcher />
          {/* Bloqueo de la app (mobile, con biometría activada): si el equipo
              puede desbloquear, el candado se renderiza ACÁ (en el servidor) y
              **antes del contenido a propósito**: así el primer paint al abrir la
              app ya es la pantalla de bloqueo y no se ve ni un frame del
              dashboard mientras llega el resto del HTML (streaming). Mientras la
              app está desbloqueada no dibuja nada. */}
          <AppLock habilitado={bloqueoBiometrico} />
          {/* PWA: registra el service worker (solo producción) y avisa cuando hay
              una versión nueva. También le pasa la política de arranque
              instantáneo: **solo con candado biométrico** (una sesión persistente
              sin passkey NO basta: al vencer la sesión se mostrarían datos
              cacheados sin pedir nada). Sin sesión (`/login`, `/register`) NO se
              manda nada, porque ahí no se puede saber si hay passkey y apagarla
              borraría la apertura instantánea. */}
          <SwRegister
            instantOpen={tipoSesion === "none" ? null : bloqueoBiometrico}
          />
          {children}
          <ToasterProvider />
        </ThemeProvider>
      </body>
    </html>
  );
}
