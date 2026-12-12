// Usuario al que pertenece la caché de documentos de ESTE dispositivo.
//
// El service worker sirve el dashboard cacheado al instante, detrás del candado
// biométrico. Cuando la sesión venció, el candado permite **volver a entrar con
// la passkey** sin borrar la caché (así no aparece el skeleton). Para que eso no
// mezcle datos de dos usuarios, el id se guarda en `localStorage` en cada login y
// se compara con el que devuelve el servidor: si no coincide, se purga la caché.
//
// No es un secreto: es el `id` interno de la cuenta, y solo se usa en el cliente.

/** Clave de `localStorage`. */
export const USUARIO_DISPOSITIVO_KEY = "fp_usuario_cache";

/** id del usuario dueño de la caché (o `null` si no hay / storage bloqueado). */
export function leerUsuarioDeCache(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const valor = window.localStorage.getItem(USUARIO_DISPOSITIVO_KEY);
    const id = valor ? Number(valor) : NaN;
    return Number.isFinite(id) ? id : null;
  } catch {
    return null;
  }
}

/** Marca de quién es la caché que este dispositivo va a guardar. */
export function guardarUsuarioDeCache(userId: number): void {
  if (typeof window === "undefined" || !Number.isFinite(userId)) return;
  try {
    window.localStorage.setItem(USUARIO_DISPOSITIVO_KEY, String(userId));
  } catch {
    // Sin storage la app funciona igual: se purga la caché por las dudas.
  }
}

/** Se llama en el logout VOLUNTARIO (ahí también se borra el caché). */
export function olvidarUsuarioDeCache(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(USUARIO_DISPOSITIVO_KEY);
  } catch {
    /* sin storage no hay nada que borrar */
  }
}
