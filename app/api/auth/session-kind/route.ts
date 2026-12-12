import { NextResponse } from "next/server";
import { getSessionKind } from "@/backend/src/lib/auth";
import { biometriaParaBloqueo } from "@/backend/src/queries/webauthn";

/**
 * Tipo de la sesión actual (`none` | `temporal` | `persistente`) **y** si este
 * dispositivo tiene una passkey del usuario para armar el candado.
 *
 * Lo usa `SessionGuard` en cada arranque: si la sesión es `temporal` y esta
 * pestaña/app no tiene el flag de sesión, esa cookie es una **sobra de un cierre
 * anterior** (iOS conserva las cookies de sesión). Sin passkey hay que cerrarla
 * para que vuelva a pedirse el ingreso; **con passkey no**, porque el candado
 * biométrico ya protege la reapertura y así la caché puede abrirse al instante.
 *
 * Es una ruta de `/api/auth/*` ⇒ pública para el proxy y la lee tanto el cliente
 * logueado como el que no.
 */
export async function GET() {
  const estado = await getSessionKind();
  // Con passkey en este equipo la app se abre SIEMPRE detrás del candado: la
  // sesión temporal ya no se tira al cerrar (antes se cerraba acá), porque el
  // candado es la barrera y así el arranque instantáneo funciona sin depender de
  // "mantener la sesión". Sin passkey se mantiene el comportamiento de siempre.
  const bloqueoBiometrico =
    estado === "none" ? false : await biometriaParaBloqueo();
  return NextResponse.json(
    { estado, bloqueoBiometrico },
    { headers: { "Cache-Control": "no-store" } }
  );
}
