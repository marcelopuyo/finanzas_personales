import type { DashboardData } from "./dashboard-data";
import { DONUT_PALETTE } from "./components/donut-chart";

/** Una cuenta del listado de Balance Actual, aporte o no al total. */
export interface AporteCuenta {
  /** Nombre de la cuenta (rótulo de la lista). */
  name: string;
  /** Id de la cuenta real (queda `undefined` en las tarjetas sintéticas). */
  id?: number;
  /** Saldo convertido a la **moneda predeterminada** (lo usa el % sobre el total). */
  value: number;
  /** Saldo en la **moneda de la cuenta**: es el monto que muestra el listado. */
  saldoCuenta: number;
  /** ISO de la moneda de la cuenta (formatea `saldoCuenta`). */
  monedaISO?: string;
  /** Aporte sobre el **total de las cuentas que aportan** (0-100). */
  percent: number;
  /**
   * ¿Suma al Balance Actual? (`aportaAlBalance`, el switch "Incluir en el balance
   * actual" del CRUD de cuentas). Si no suma, `percent` queda en 0 y la lista lo
   * rotula "No aporta".
   */
  aportaAlBalance: boolean;
  /**
   * Color del segmento **en la barra de aporte**. Sólo existe si la cuenta está
   * pintada en la barra (suma al balance y su saldo es **positivo**): así la lista
   * hace de leyenda sin mostrar puntos de colores que la barra no tiene.
   */
  color?: string;
}

/**
 * **Aporte de cada cuenta al Balance Actual** (2026-10-03) — alimenta la **barra**
 * de la tarjeta *Balance Actual* de Inicio y su **listado** de abajo.
 *
 * 🔑 Reglas (decisión del usuario):
 * - El listado muestra **todas** las cuentas (las que aportan y las que no) en el
 *   **MISMO orden del CRUD de cuentas** (`orden`, id — 2026-12-28, pedido del
 *   usuario): `cuentas` ya llega ordenado así desde `getCuentasConEvolucion()` y
 *   acá **no se reordena**. Las que no aportan quedan en su lugar, sin punto de
 *   color y rotuladas «No aporta» (2026-12-11).
 * - El **denominador del %** es la suma de las cuentas que **sí aportan**
 *   (`aportaAlBalance`), no el monto de la tarjeta: así los porcentajes suman
 *   100 % y el donut cierra. ⚠️ El Balance de la tarjeta **no** coincide con esa
 *   suma porque `getBalanceActual()` además **resta los gastos pendientes**
 *   (saldo > 0) y, si el usuario activó el switch, **suma el neto de préstamos**
 *   (mismo matiz que documentaba el gráfico de barras previo).
 * - Color por **posición** entre las cuentas pintadas en la barra
 *   (`DONUT_PALETTE`), en ese mismo orden, compartido barra ↔ listado.
 *
 * ℹ️ Dos saldos por cuenta: `value` (en la moneda **predeterminada**, convierte
 * todas a la misma ⇒ sirve para repartir el %) y `saldoCuenta` (en la
 * **moneda de la cuenta**, que es el monto que muestra el listado, 2026-12-11).
 */
export function calcularAportes(
  cuentas: DashboardData["cuentas"]
): AporteCuenta[] {
  // ⚠️ Sin ordenar: se respeta el orden del CRUD de cuentas (`orden`, id) en el
  // que ya llega `cuentas` (lo fija `getCuentasConEvolucion`).
  const filas = cuentas.map((c) => ({
    name: c.title,
    id: c.id,
    value: c.saldoPredeterminado,
    saldoCuenta: c.saldoCuenta,
    monedaISO: c.monedaISO,
    aportaAlBalance: c.aportaAlBalance,
  }));

  const total = filas
    .filter((c) => c.aportaAlBalance)
    .reduce((acc, c) => acc + c.value, 0);

  // La barra sólo pinta los aportes positivos (`aporte-barra.tsx`) ⇒ el color se
  // asigna a exactamente esas cuentas, en el mismo orden de la lista.
  let pintadas = 0;

  return filas.map((c) => {
    const entraEnLaBarra = c.aportaAlBalance && c.value > 0;
    return {
      ...c,
      percent: c.aportaAlBalance && total > 0 ? (c.value / total) * 100 : 0,
      color: entraEnLaBarra
        ? DONUT_PALETTE[pintadas++ % DONUT_PALETTE.length]
        : undefined,
    };
  });
}
