import {
  getBalanceActual,
  getCuentasConEvolucion,
  getPrestamosPendientesReporte,
  getEvolucionResultados,
} from "@/backend/src/queries/reportes";
import {
  getAllPeriodosTrabajo,
  getItemsPendientesCobro,
  type ItemPendienteOut,
  type LiquidacionOut,
} from "@/backend/src/queries/trabajos";
import {
  ingresosDelMesActual,
  ingresosEnRango,
} from "./ingresos-helpers";
import {
  aFuenteIngresos,
  tieneCobroReal,
  ymd,
} from "@/backend/src/lib/ingresos-trabajo";
import type { GastoOut } from "@/backend/src/queries/gastos";
import { getAllGastos } from "@/backend/src/queries/gastos";
import { getSessionUser } from "@/backend/src/lib/auth";
import { claveMesDesdeEtiqueta, ymDesdeEtiqueta } from "@/lib/mes-etiqueta";
import { numberToCurrency } from "@/lib/utils";

export interface DashboardData {
  balance: number;
  /** Código ISO de la moneda predeterminada del usuario (balance + sintéticas). */
  monedaPredeterminadaISO: string;
  cuentas: {
    id?: number;
    title: string;
    value: string;
    labels: string[];
    values: number[];
    /** Código ISO de la moneda de la cuenta (formatea los montos de la tarjeta). */
    monedaISO?: string;
    /** Nombre del tipo de cuenta (para el icono de la tarjeta). */
    tipo?: string;
    /**
     * Saldo de la cuenta **en la moneda predeterminada del usuario** (2026-10-02,
     * `rediseno-ui`): es la serie del **gráfico de barras "Aporte al balance"**
     * que se pinta debajo de la tarjeta *Balance Actual* de Inicio.
     */
    saldoPredeterminado: number;
    /**
     * ¿La cuenta suma al **Balance Actual**? (switch "Incluir en el balance
     * actual" del CRUD). El gráfico de barras solo muestra las que suman.
     */
    aportaAlBalance: boolean;
  }[];
  gastosResumen: {
    name: string;
    saldo: number;
    pagado: number;
  }[];
  gastosTotal: string;
  gastosSaldo: string;
  gastosDetalle: GastoOut[];
  /**
   * "Hoy" del **servidor** (`"YYYY-MM-DD"`): es solo el valor de la PRIMERA
   * pintada del panel *Gastos → Detalle* (tarjetas de los últimos 3 días). El
   * cliente lo recalcula con la fecha **local** del navegador tras el montaje
   * (mismo criterio que los badges "Mes actual"), así el HTML del server y la
   * hidratación coinciden.
   */
  hoyServidor: string;
  /**
   * Liquidaciones del usuario (con sus ítems). En el modelo nuevo **nacen
   * cobradas**; el **devengo** de cada ítem lo resuelve `lib/ingresos-trabajo`.
   */
  ingresosDetalle: LiquidacionOut[];
  /** Ítems pendientes de cobro (jornadas/tareas sin liquidar): tarjeta "Por cobrar". */
  itemsPendientes: ItemPendienteOut[];
  ingresosResumen: {
    name: string;
    value: number;
  }[];
  ingresosTotal: string;
  ingresosMesActual: string;
  /** Totales de préstamos pendientes por moneda (para el badge del gráfico).
   * Con el modelo de contraparte única es el **saldo neto**: Σ saldo(otorgado)
   * − Σ saldo(obtenido), convertido… no: cada moneda con su propio total (el
   * badge muestra el neto de esa moneda, puede ser negativo). */
  prestamosTotales: { currency: string; value: string }[];
  /** Datos del gráfico de préstamos: una fila por CONTRAPARTE; cada préstamo es
   * un segmento apilado (saldo firmado por sentido) y las monedas distintas
   * generan barras agrupadas con su propio eje. */
  prestamosChart: {
    data: Record<string, string | number>[];
    series: { key: string; detalle: string; currency: string; sentido: string }[];
  };
  /**
   * Serie del gráfico de **Resultados**: una fila por mes con las 3 cifras
   * (2026-10-09). `value` es el resultado neto (la serie principal) y
   * `ingresos`/`gastos` son las **secundarias** — las tres vienen alineadas del
   * backend (`getEvolucionResultados`), que es el mismo dato que lista
   * `ResultadosMensuales` (que sólo muestra `value`).
   * ⚠️ `gastos` va **en negativo** (el backend lo da como magnitud): así la línea
   * se dibuja **debajo del eje** y el gráfico queda espejado (ingresos arriba,
   * gastos abajo) — pedido del usuario, 2026-10-09.
   * ⚠️ Acá se ordenan **cronológicamente** (ver más abajo).
   */
  evolucionResultados: {
    name: string;
    value: number;
    ingresos: number;
    gastos: number;
    /**
     * **Resultado acumulado del mes desde el día 1 hasta el día actual**
     * (opción elegida por el usuario, 2026-12-06): cada mes se corta en el mismo
     * día que hoy ⇒ la línea punteada compara el ritmo de todos los meses.
     * Se calcula con el **mismo criterio** que `value` (ingresos devengados −
     * gastos por fecha de pago).
     */
    acumulado: number;
  }[];
}

export async function fetchDashboardData(): Promise<DashboardData> {
  const [
    balance,
    cuentasEvol,
    gastosTodos,
    prestamos,
    evolResultados,
    periodosTrabajo,
    itemsPendientes,
  ] = await Promise.all([
    getBalanceActual().catch(() => 0),
    getCuentasConEvolucion().catch(() => []),
    getAllGastos().catch(() => [] as GastoOut[]),
    getPrestamosPendientesReporte().catch(() => []),
    getEvolucionResultados().catch(() => []),
    getAllPeriodosTrabajo().catch(() => []),
    getItemsPendientesCobro().catch(() => []),
  ]);

  // Moneda predeterminada del usuario: se usa para formatear el balance actual
  // y las tarjetas sintéticas (Por cobrar/Actuales).
  const sessionUser = await getSessionUser();
  const monedaPredeterminadaISO =
    sessionUser?.monedaPredeterminada?.codigoISO ?? "USD";

  // --- Cuentas con evolución ---
  // `id` es opcional: las tarjetas sintéticas ("Por cobrar"/"Actuales")
  // se agregan en el cliente (dashboard-client.tsx) y no tienen cuenta real
  // detrás, así que no deben abrir el historial al hacer click.
  const cuentas: {
    id?: number;
    title: string;
    value: string;
    labels: string[];
    values: number[];
    /** Código ISO de la moneda de la cuenta (formatea los montos de la tarjeta). */
    monedaISO?: string;
    /** Nombre del tipo de cuenta (para el icono de la tarjeta). */
    tipo?: string;
    /** Saldo convertido a `monedaPredeterminadaISO` (barras del balance). */
    saldoPredeterminado: number;
    /** ¿Suma al balance actual? (switch del CRUD de cuentas). */
    aportaAlBalance: boolean;
  }[] = cuentasEvol.map((c) => ({
    id: c.id,
    title: c.nombreCuenta,
    value: numberToCurrency(c.saldoCuenta, c.monedaCodigoISO ?? "ARS"),
    labels: c.serieEjeX || [],
    values: c.valoresEjeX || [],
    monedaISO: c.monedaCodigoISO ?? "ARS",
    tipo: c.tipoNombre ?? undefined,
    saldoPredeterminado: c.saldoEnPredeterminada,
    aportaAlBalance: c.incluirEnBalance,
  }));

  // Las tarjetas sintéticas "Por cobrar"/"Actuales" se calculan en el cliente
  // (dashboard-client.tsx) tras el montaje: el "hoy" del navegador
  // es el día real del usuario, mientras que el servidor podría correr en otra
  // zona horaria (ej. Vercel en UTC) y desfasarse ±1 día de noche.

  // --- Gastos del mes en curso (FALLBACK SSR del badge "Mes actual") ---
  // Ya no existe el "período de gasto": se toman los gastos PAGADOS (con
  // fechaPago) del mes calendario del servidor. El cliente recalcula el badge
  // con su fecha local tras el montaje (dashboard-client.tsx).
  const hoyServ = new Date();
  const desdeMes = `${hoyServ.getFullYear()}-${String(hoyServ.getMonth() + 1).padStart(2, "0")}-01`;
  const hastaMes = `${hoyServ.getFullYear()}-${String(hoyServ.getMonth() + 1).padStart(2, "0")}-${String(hoyServ.getDate()).padStart(2, "0")}`;
  const gastosMes = gastosTodos.filter((g) => {
    if (!g.fechaPago) return false;
    const f = String(g.fechaPago).slice(0, 10);
    return f >= desdeMes && f <= hastaMes;
  });

  let montoTotalGastos = 0;
  let montoSaldoGastos = 0;
  const gastosResumen = (() => {
    const map = new Map<string, { saldo: number; pagado: number }>();
    for (const g of gastosMes) {
      const nombre = g.categoria?.nombre || "Sin categoría";
      const e = map.get(nombre) || { saldo: 0, pagado: 0 };
      e.saldo += g.saldo;
      e.pagado += g.monto - g.saldo;
      map.set(nombre, e);
      montoTotalGastos += g.monto;
      montoSaldoGastos += g.saldo;
    }
    return Array.from(map.entries()).map(([name, data]) => ({
      name,
      saldo: data.saldo,
      pagado: data.pagado,
    }));
  })();

  // --- Ingresos por trabajo (criterio ÚNICO **DEVENGADO**: los ítems por su
  // fecha —liquidados o pendientes— + prorrateo de fijo/horas_fijas) ---
  // ⚠️ Estos totales son solo el FALLBACK SSR; el dashboard los recalcula en el
  // cliente (dashboard-client.tsx) con la fecha local del navegador.
  const fuenteIngresos = aFuenteIngresos(periodosTrabajo, itemsPendientes);
  const ingresosTotales = ingresosEnRango(fuenteIngresos);
  const ingresosResumen = Array.from(ingresosTotales.porTrabajo.entries()).map(
    ([name, value]) => ({ name, value })
  );
  const totalIngresos = ingresosTotales.total;

  // --- Ingresos del mes actual (jornadas cuya fechaJornada cae en el mes en curso) ---
  // Suma montojornada + montopropina de todos los registros de jornadatrabajo
  // filtrados por el mes actual. ⚠️ Este valor es solo el FALLBACK SSR: se
  // calcula con `new Date()` del servidor (Vercel en UTC) y, en el límite de
  // mes, puede quedar ±1 día/mes adelantado respecto al usuario (ej. GMT-3 de
  // noche el 31 → el server ya está en el 1° → 0). El badge "Mes actual" del
  // dashboard lo recalcula el cliente tras el montaje con la fecha local del
  // navegador (dashboard-client.tsx), mismo patrón que las tarjetas sintéticas.
  // --- Ingresos del mes actual (FALLBACK SSR; el cliente lo recalcula) ---
  // ⚠️ Solo fallback de SSR: se calcula con el "hoy" del servidor (Vercel en
  // UTC) y en el límite de mes puede quedar ±1 día/mes adelantado al usuario
  // (ej. GMT-3 de noche el 31 → el server ya está en el 1° → 0). El badge "Mes
  // actual" del dashboard lo recalcula el cliente tras el montaje con la fecha
  // local del navegador (dashboard-client.tsx), mismo patrón que las tarjetas
  // sintéticas.
  const hoy = new Date();
  const hoyKeyMes = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(hoy.getDate()).padStart(2, "0")}`;
  const totalMesActual = ingresosDelMesActual(fuenteIngresos, hoyKeyMes);

  // "Hoy" del servidor: lo expone `hoyServidor` para la primera pintada.
  const hoyKey = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;

  // --- Tandas estimadas de cobro (plan-cobros-estimados.md, panel "Ingresos") ---
  // ⚠️ El reparto en ventanas ya **no** se calcula acá: desde el 2026-10-07 lo hace
  // `useVentanasCobro` en `TrabajoClient` (con la fecha **local** del navegador),
  // porque además de la fecha necesita los **ítems de cada ventana** para pintar una
  // fila por sección — antes esta estimación llegaba como prop y la lista juntaba
  // las dos ventanas en una sola fila.

  // --- Préstamos pendientes (gráfico DIVERGENTE) ---
  // Cada préstamo entra con su SALDO pendiente **firmado** según el sentido:
  // `otorgado` (yo presté) → positivo (me deben, hacia arriba);
  // `obtenido` (me prestaron) → negativo (yo debo, hacia abajo).
  // Las barras se agrupan por CONTRAPARTE y cada préstamo es un segmento
  // apilado; cada moneda distinta se dibuja como una barra con su propio eje.
  const prestamosPorPersona = new Map<
    string,
    Map<
      string,
      { detalle: string; monto: number; monedaISO: string; sentido: string }
    >
  >();
  prestamos.forEach((p) => {
    const nombre = p.personaContraparte?.nombre || "Sin nombre";
    const monedaISO = p.monedaISO ?? "ARS";
    const signo = p.sentido === "obtenido" ? -1 : 1;
    let persona = prestamosPorPersona.get(nombre);
    if (!persona) {
      persona = new Map();
      prestamosPorPersona.set(nombre, persona);
    }
    persona.set(`p-${p.id}`, {
      detalle: p.detalle || "Préstamo",
      monto: (p.saldo ?? 0) * signo,
      monedaISO,
      sentido: p.sentido,
    });
  });

  // Todas las claves de préstamo: cada fila de persona lleva la misma forma
  // (Recharts alinea las barras por dataKey, con 0 donde no hay préstamo).
  const todasLasClaves = new Set<string>();
  prestamosPorPersona.forEach((persona) =>
    persona.forEach((_v, k) => todasLasClaves.add(k))
  );

  const prestamosChartData: Record<string, string | number>[] = [];
  const prestamosChartSeries: {
    key: string;
    detalle: string;
    currency: string;
    sentido: string;
  }[] = [];
  prestamosPorPersona.forEach((persona, nombre) => {
    const row: Record<string, string | number> = { name: nombre };
    todasLasClaves.forEach((k) => {
      row[k] = persona.get(k)?.monto ?? 0;
    });
    prestamosChartData.push(row);
  });
  // Orden estable de series: por moneda y luego por detalle.
  const prestamosOrdenados: {
    key: string;
    detalle: string;
    currency: string;
    sentido: string;
  }[] = [];
  prestamosPorPersona.forEach((persona) =>
    persona.forEach((v, k) =>
      prestamosOrdenados.push({
        key: k,
        detalle: v.detalle,
        currency: v.monedaISO,
        sentido: v.sentido,
      })
    )
  );
  prestamosOrdenados.sort(
    (a, b) =>
      a.currency.localeCompare(b.currency) ||
      a.detalle.localeCompare(b.detalle)
  );
  prestamosChartSeries.push(...prestamosOrdenados);

  // Neto por moneda para el badge: Σ saldos firmados (otorgados − obtenidos).
  // Puede ser negativo (debés más de lo que te deben).
  const netoPorMoneda = new Map<string, number>();
  prestamos.forEach((p) => {
    const monedaISO = p.monedaISO ?? "ARS";
    const signo = p.sentido === "obtenido" ? -1 : 1;
    netoPorMoneda.set(
      monedaISO,
      (netoPorMoneda.get(monedaISO) || 0) + (p.saldo ?? 0) * signo
    );
  });
  const prestamosTotales = Array.from(netoPorMoneda.entries()).map(
    ([currency, total]) => ({
      currency,
      value: numberToCurrency(total, currency),
    })
  );

  // --- Evolución ---
  // La evolución de **Gastos** la agrupa el cliente por fecha de pago
  // (`gastos-agrupacion.ts`) y la de **Ingresos** también la calcula el cliente
  // desde la fuente devengado (`evolucionIngresosPorMes`): acá sólo queda
  // "Resultados", que es una serie del backend.

  // Evolución de resultados: usa el endpoint del backend getEvolucionResultados
  // (una fila por mes con ingresos, gastos y el neto ya alineados).
  // ⚠️ Se ordena **cronológicamente** con `claveMesDesdeEtiqueta`: el backend las
  // devuelve en orden de inserción (todos los meses con ingresos y, al final, los
  // que sólo tienen gastos) ⇒ el eje X quedaba fuera de orden. Los rótulos
  // (`"sep-2026"`) no son fechas parseables; ver `lib/mes-etiqueta.ts`.
  // 🔻 Los gastos se **invierten** acá (el backend los da como magnitud positiva):
  // la línea se dibuja **debajo del eje** y el gráfico queda espejado. El neto
  // (`value`) no cambia: el backend ya lo calcula como ingresos − gastos.
  //
  // 📈 **Acumulado hasta el día actual** (2026-12-06): cada mes se corta en el
  // MISMO día que hoy (ej.: si hoy es 6, todos los meses suman del 1 al 6) para
  // comparar el ritmo mes a mes. Usa las mismas fuentes que el resultado mensual
  // (`fuenteIngresos` + gastos por `fechaPago`) ⇒ no puede desalinearse.
  const diaCorte = String(hoy.getDate()).padStart(2, "0");
  const gastosEnRango = (desde: string, hasta: string) =>
    gastosTodos.reduce((acc, g) => {
      if (!g.fechaPago) return acc;
      const fecha = ymd(g.fechaPago);
      return fecha >= desde && fecha <= hasta ? acc + g.monto : acc;
    }, 0);

  const evolucionResultados = [...evolResultados]
    .sort((a, b) => claveMesDesdeEtiqueta(a.id) - claveMesDesdeEtiqueta(b.id))
    .map((e) => {
      const ym = ymDesdeEtiqueta(e.id);
      const desde = ym ? `${ym}-01` : null;
      const hasta = ym ? `${ym}-${diaCorte}` : null;
      const acumulado =
        desde && hasta
          ? ingresosEnRango(fuenteIngresos, desde, hasta).total -
            gastosEnRango(desde, hasta)
          : e.valor || 0;

      return {
        name: e.id,
        value: e.valor || 0,
        ingresos: e.ingresos || 0,
        gastos: -(e.gastos || 0),
        acumulado,
      };
    });

  return {
    balance,
    monedaPredeterminadaISO,
    hoyServidor: hoyKey,
    cuentas,
    gastosResumen,
    gastosTotal: numberToCurrency(montoTotalGastos, monedaPredeterminadaISO),
    gastosSaldo: numberToCurrency(montoSaldoGastos, monedaPredeterminadaISO),
    gastosDetalle: [...gastosTodos].sort((a, b) => {
      const fa = a.fechaPago ? new Date(a.fechaPago).getTime() : 0;
      const fb = b.fechaPago ? new Date(b.fechaPago).getTime() : 0;
      return fb - fa;
    }),
    ingresosDetalle: periodosTrabajo
      // Para el LISTADO del panel sólo las que tienen cobro real (en el modelo
      // nuevo la liquidación existe únicamente si hubo cobro, P1/P1.b). El
      // criterio de ingresos NO depende de esto: usa `periodosTrabajo` entero.
      .filter((p) => tieneCobroReal(p.fechaDeCobro))
      .sort(
        (a, b) =>
          new Date(b.fechaHasta).getTime() - new Date(a.fechaHasta).getTime()
      ),
    itemsPendientes,
    ingresosResumen,
    ingresosTotal: numberToCurrency(totalIngresos, monedaPredeterminadaISO),
    ingresosMesActual: numberToCurrency(totalMesActual, monedaPredeterminadaISO),
    prestamosTotales,
    prestamosChart: {
      data: prestamosChartData,
      series: prestamosChartSeries,
    },
    evolucionResultados,
  };
}
