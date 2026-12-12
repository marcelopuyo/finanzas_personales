import type { DashboardData } from "./dashboard-data";
import { DONUT_PALETTE } from "./components/donut-chart";

/** Una cuenta del listado de Balance Actual, aporte o no al total. */
export interface AporteCuenta {
  /** Nombre de la cuenta (rótulo de la lista). */
  name: string;
  /** Id de la cuenta real (queda `undefined` en las tarjetas sintéticas). */
  id?: number;
  /** Saldo convertido a la **moneda predeterminada** (ordena y calcula el %). */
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
 * **Aporte de cada cuenta al Balance Actual** (2026-10-03) — alimenta el **donut**
 * de la tarjeta *Balance Actual* de Inicio y su **listado** de abajo.
 *
 * 🔑 Reglas (decisión del usuario):
 * - El listado muestra **todas** las cuentas (las que aportan y las que no); las
 *   que no aportan van **al final** y sin punto de color (2026-12-11).
 * - El **denominador del %** es la suma de las cuentas que **sí aportan**
 *   (`aportaAlBalance`), no el monto de la tarjeta: así los porcentajes suman
 *   100 % y el donut cierra. ⚠️ El Balance de la tarjeta **no** coincide con esa
 *   suma porque `getBalanceActual()` además **resta los gastos pendientes**
 *   (saldo > 0) y, si el usuario activó el switch, **suma el neto de préstamos**
 *   (mismo matiz que documentaba el gráfico de barras previo).
 * - Orden **de mayor a menor** saldo dentro de cada grupo.
 * - Color por **posición** entre las cuentas pintadas en la barra
 *   (`DONUT_PALETTE`), compartido barra ↔ listado.
 *
 * ℹ️ Dos saldos por cuenta: `value` (en la moneda **predeterminada**, convierte
 * todas a la misma ⇒ sirve para ordenar y repartir el %) y `saldoCuenta` (en la
 * **moneda de la cuenta**, que es el monto que muestra el listado, 2026-12-11).
 */
export function calcularAportes(
  cuentas: DashboardData["cuentas"]
): AporteCuenta[] {
  const ordenadas = cuentas
    .map((c) => ({
      name: c.title,
      id: c.id,
      value: c.saldoPredeterminado,
      saldoCuenta: c.saldoCuenta,
      monedaISO: c.monedaISO,
      aportaAlBalance: c.aportaAlBalance,
    }))
    .sort((a, b) => {
      // Las que aportan primero (son la leyenda de la barra); cada grupo, de
      // mayor a menor saldo.
      if (a.aportaAlBalance !== b.aportaAlBalance) {
        return a.aportaAlBalance ? -1 : 1;
      }
      return b.value - a.value;
    });

  const total = ordenadas
    .filter((c) => c.aportaAlBalance)
    .reduce((acc, c) => acc + c.value, 0);

  // La barra sólo pinta los aportes positivos (`aporte-barra.tsx`) ⇒ el color se
  // asigna a exactamente esas cuentas, en el mismo orden de la lista.
  let pintadas = 0;

  return ordenadas.map((c) => {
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
