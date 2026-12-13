import { In, MoreThan } from "typeorm";
import { getDb } from "../db";
import { requireUserId } from "../lib/auth";
import { CategoriaGasto } from "../entities/categoria-gasto.entity";
import { Gasto } from "../entities/gasto.entity";
import { Movimiento } from "../entities/movimiento.entity";
import { SIN_CATEGORIA, SIN_CUENTA } from "@/lib/filtros-dashboard";

// ============================================================
// Tipos de salida (coinciden con los Response DTOs del backend)
// ============================================================
export interface CategoriaGastoOut {
  id: number;
  nombre: string;
}

export interface GastoOut {
  id: string;
  descripcion: string | null;
  monto: number;
  saldo: number;
  fechaVencimiento: Date | null;
  fechaPago: Date | null;
  isPeriodico: boolean;
  categoria: { nombre: string } | null;
  /** Cuenta con la que se pagó el gasto (desde el Movimiento). */
  cuenta: string | null;
  /**
   * ISO de la moneda de esa cuenta (`null` sin pago o sin moneda). La UI lo
   * compara con la moneda predeterminada del usuario: si difieren, muestra el
   * **monto original** del pago junto al convertido (`monto`).
   */
  monedaCuentaISO: string | null;
  /**
   * Monto del pago real en la moneda de la cuenta (`montoCuentaMonedaOrigen`),
   * **sin convertir**. `null` si el gasto no tiene pago registrado.
   */
  montoMonedaCuenta: number | null;
}

// ============================================================
// Categorías de gasto
// ============================================================
export async function getAllCategoriasGasto(): Promise<CategoriaGastoOut[]> {
  const userId = await requireUserId();
  const ds = await getDb();
  const rows = await ds
    .getRepository(CategoriaGasto)
    .find({ where: { usuario: { id: userId }, eliminado: false } });
  return rows.map((r) => ({ id: r.id, nombre: r.nombre }));
}

export async function getCategoriaGastoById(
  id: number
): Promise<CategoriaGastoOut | null> {
  const userId = await requireUserId();
  const ds = await getDb();
  const r = await ds.getRepository(CategoriaGasto).findOne({
    where: { id, usuario: { id: userId }, eliminado: false },
  });
  return r ? { id: r.id, nombre: r.nombre } : null;
}

// ============================================================
// Gastos (relaciones categoria)
// ============================================================
function mapGasto(r: Gasto): GastoOut {
  return {
    id: r.id,
    descripcion: r.descripcion ?? null,
    monto: r.monto,
    saldo: r.saldo,
    fechaVencimiento: r.fechaVencimiento ?? null,
    fechaPago: r.fechaPago ?? null,
    isPeriodico: r.isPeriodico,
    categoria: r.categoria ? { nombre: r.categoria.nombre } : null,
    cuenta: null,
    monedaCuentaISO: null,
    montoMonedaCuenta: null,
  };
}

/** Pago del gasto: la cuenta que lo pagó y el monto en la moneda de esa cuenta. */
interface PagoCuentaOut {
  cuenta: string;
  /** ISO de la moneda de la cuenta; `null` si los pagos mezclan monedas. */
  monedaISO: string | null;
  /** Total pagado en la moneda de la cuenta; `null` si mezclan monedas. */
  monto: number | null;
}

/**
 * Resuelve la cuenta con la que se pagó cada gasto —y lo pagado en la moneda de
 * esa cuenta— en una sola consulta. Devuelve un mapa idGasto → pago.
 *
 * El **nombre** de la cuenta sigue el criterio anterior (queda el último
 * movimiento que devuelve la consulta). El **monto en moneda de la cuenta** se
 * suma sobre todos los pagos, pero solo se expone si TODOS están en la MISMA
 * moneda: si el gasto se pagó desde cuentas de monedas distintas no hay un
 * "monto original" único que mostrar (queda `null`).
 */
async function resolveCuentas(
  ds: Awaited<ReturnType<typeof getDb>>,
  gastoIds: string[]
): Promise<Map<string, PagoCuentaOut>> {
  if (gastoIds.length === 0) return new Map();
  const movimientos = await ds.getRepository(Movimiento).find({
    where: { gasto: { id: In(gastoIds) }, eliminado: false },
    relations: { cuenta: { moneda: true }, gasto: true },
  });
  // Acumulador por gasto: nombre de la última cuenta, monedas vistas y total.
  const acumulado = new Map<
    string,
    { cuenta: string; monedas: Set<string>; monto: number }
  >();
  for (const mov of movimientos) {
    if (!mov.gasto?.id || !mov.cuenta?.nombre) continue;
    const previo = acumulado.get(mov.gasto.id);
    const monedas = previo?.monedas ?? new Set<string>();
    monedas.add(mov.cuenta.moneda?.codigoISO ?? "");
    acumulado.set(mov.gasto.id, {
      cuenta: mov.cuenta.nombre,
      monedas,
      monto: (previo?.monto ?? 0) + Number(mov.montoCuentaMonedaOrigen),
    });
  }
  const map = new Map<string, PagoCuentaOut>();
  for (const [gastoId, pago] of acumulado) {
    // Exactamente una moneda conocida ⇒ el total está en esa moneda.
    const [monedaISO] = pago.monedas;
    const unica = pago.monedas.size === 1 && monedaISO !== "";
    map.set(gastoId, {
      cuenta: pago.cuenta,
      monedaISO: unica ? monedaISO : null,
      monto: unica ? pago.monto : null,
    });
  }
  return map;
}

function withCuenta(
  row: GastoOut,
  cuentaMap: Map<string, PagoCuentaOut>
): GastoOut {
  const pago = cuentaMap.get(row.id);
  return {
    ...row,
    cuenta: pago?.cuenta ?? null,
    monedaCuentaISO: pago?.monedaISO ?? null,
    montoMonedaCuenta: pago?.monto ?? null,
  };
}

export async function getAllGastos(): Promise<GastoOut[]> {
  const userId = await requireUserId();
  const ds = await getDb();
  const rows = await ds.getRepository(Gasto).find({
    where: { usuario: { id: userId }, eliminado: false },
    relations: { categoria: true },
    // Más recientes primero (por fecha de pago).
    order: { fechaPago: "DESC" },
  });
  const mapped = rows.map(mapGasto);
  const cuentas = await resolveCuentas(ds, mapped.map((g) => g.id));
  return mapped.map((g) => withCuenta(g, cuentas));
}

export async function getGastosPendientes(): Promise<GastoOut[]> {
  const userId = await requireUserId();
  const ds = await getDb();
  const rows = await ds.getRepository(Gasto).find({
    where: { usuario: { id: userId }, eliminado: false, saldo: MoreThan(0) },
    relations: { categoria: true },
  });
  const mapped = rows.map(mapGasto);
  const cuentas = await resolveCuentas(ds, mapped.map((g) => g.id));
  return mapped.map((g) => withCuenta(g, cuentas));
}

export async function getGastoById(id: string): Promise<GastoOut | null> {
  const userId = await requireUserId();
  const ds = await getDb();
  const r = await ds.getRepository(Gasto).findOne({
    where: { id, usuario: { id: userId }, eliminado: false },
    relations: { categoria: true },
  });
  if (!r) return null;
  const mapped = mapGasto(r);
  const cuentas = await resolveCuentas(ds, [mapped.id]);
  return withCuenta(mapped, cuentas);
}

/**
 * Busca descripciones de gastos guardados (no eliminados) que contengan el
 * término, devolviendo valores únicos. Se usa para autocompletar el campo
 * "Descripción" del Gasto Directo.
 */
export async function buscarDescripcionesGasto(
  termino: string
): Promise<string[]> {
  const userId = await requireUserId();
  const ds = await getDb();
  const rows = await ds
    .getRepository(Gasto)
    .createQueryBuilder("g")
    .select("g.descripcion", "descripcion")
    .where("g.descripcion LIKE :termino", { termino: `%${termino}%` })
    .andWhere("g.eliminado = :eliminado", { eliminado: false })
    .andWhere('g."usuarioId" = :userId', { userId })
    .andWhere("g.descripcion IS NOT NULL")
    .orderBy("g.descripcion", "ASC")
    .limit(50)
    .getRawMany();

  const unicos = new Set<string>();
  for (const r of rows) {
    const d = r?.descripcion;
    if (typeof d === "string" && d.trim().length > 0) unicos.add(d.trim());
  }
  return Array.from(unicos).slice(0, 8);
}

/** Último gasto con una descripción exacta (para precargar categoría y monto). */
export interface UltimoGastoOut {
  descripcion: string;
  categoriaId: number | null;
  categoriaNombre: string | null;
  /** Monto guardado tal cual (siempre en la MONEDA PREDETERMINADA del usuario). */
  monto: number;
}

/**
 * Gasto MÁS RECIENTE con esa descripción exacta (no eliminado, del usuario
 * autenticado). "Más reciente" = fechaPago DESC y, si está vacía, por
 * fechaVencimiento DESC (no hay columna de fecha de alta: la fecha de pago es
 * la que define el orden histórico de gastos).
 *
 * Lo usa el autocompletar del Gasto Directo al elegir una sugerencia.
 */
export async function getUltimoGastoPorDescripcion(
  descripcion: string,
  /**
   * Comparar sin distinguir mayúsculas. Se usa desde el dictado por voz: el
   * texto llega en minúsculas pero la descripción guardada suele estar
   * capitalizada ("supermercado" vs "Supermercado"). Sigue siendo una
   * comparación **exacta**, solo que insensible a mayúsculas.
   */
  sinMayusculas = false
): Promise<UltimoGastoOut | null> {
  const userId = await requireUserId();
  const ds = await getDb();
  const r = await ds
    .getRepository(Gasto)
    .createQueryBuilder("g")
    .leftJoinAndSelect("g.categoria", "categoria")
    .where(
      sinMayusculas
        ? "LOWER(g.descripcion) = LOWER(:descripcion)"
        : "g.descripcion = :descripcion",
      { descripcion }
    )
    .andWhere("g.eliminado = :eliminado", { eliminado: false })
    .andWhere('g."usuarioId" = :userId', { userId })
    .orderBy("g.fechaPago", "DESC", "NULLS LAST")
    .addOrderBy("g.fechaVencimiento", "DESC", "NULLS LAST")
    .getOne();
  if (!r) return null;
  return {
    descripcion: r.descripcion,
    categoriaId: r.categoria?.id ?? null,
    categoriaNombre: r.categoria?.nombre ?? null,
    monto: Number(r.monto),
  };
}

// ============================================================
// Listado paginado — pantalla "Todos los gastos" (`/gastos`)
// ============================================================

/** Una "tanda" de gastos (scroll infinito de `/gastos`). */
export interface GastosPagina {
  rows: GastoOut[];
  /** Total de gastos que cumplen la búsqueda (sin recortar). */
  total: number;
  /** Quedan gastos MÁS VIEJOS que el último de `rows`. */
  hayMas: boolean;
}

export interface GastosPaginaOpciones {
  offset?: number;
  limit?: number;
  /** Texto a buscar (descripción, categoría o cuenta de pago). */
  search?: string;
  /**
   * **Filtros del panel** (2026-10-03): el listado respeta los MISMOS filtros que
   * los gráficos —**menos las fechas**, que solo aplican a los gráficos—. Viajan
   * como los **nombres** que muestra la UI, incluido el rótulo "sin"
   * (`SIN_CATEGORIA` / `SIN_CUENTA`, ver `lib/filtros-dashboard.ts`).
   */
  categorias?: string[];
  cuentas?: string[];
}

/** Tope de filas por pedido: el tamaño de página lo propone el cliente. */
const MAX_GASTOS_LIMIT = 100;

/**
 * Ventana del listado de gastos (2026-09-30), para el **scroll infinito** de la
 * pantalla `/gastos` (el "Ver más gastos" del Detalle del dashboard).
 *
 * A diferencia del historial de una cuenta acá **no** hay saldos corridos ⇒ la
 * página se resuelve en la propia consulta (`skip`/`take`); el cliente nunca
 * recibe la lista completa de una. El join a `categoria` es **ManyToOne** (no
 * una colección), así que TypeORM no agrega `DISTINCT` y `skip`/`take` es seguro.
 *
 * - **Orden**: más recientes primero por `fechaPago` (`NULLS LAST`: los gastos
 *   sin pagar quedan al final) y, a igual fecha, por vencimiento.
 * - **`search`**: mismo alcance que tenía la búsqueda del Detalle del dashboard
 *   (descripción · categoría · **cuenta** con la que se pagó).
 */
export async function getGastosPaginado({
  offset = 0,
  limit = 20,
  search = "",
  categorias = [],
  cuentas: cuentasFiltro = [],
}: GastosPaginaOpciones = {}): Promise<GastosPagina> {
  const userId = await requireUserId();
  const ds = await getDb();

  const desde = Math.max(0, Math.floor(offset));
  const cuantos = Math.min(Math.max(1, Math.floor(limit)), MAX_GASTOS_LIMIT);
  // `%`, `_` y `\` del texto buscado se ESCAPAN: si no, actuarían como comodines.
  const q = search.trim().replace(/[\\%_]/g, (c) => `\\${c}`);

  const qb = ds
    .getRepository(Gasto)
    .createQueryBuilder("g")
    .leftJoinAndSelect("g.categoria", "categoria")
    .where("g.eliminado = :eliminado", { eliminado: false })
    .andWhere('g."usuarioId" = :userId', { userId })
    .orderBy("g.fechaPago", "DESC", "NULLS LAST")
    .addOrderBy("g.fechaVencimiento", "DESC", "NULLS LAST")
    .addOrderBy("g.id", "ASC");

  if (q) {
    qb.andWhere(
      `(g.descripcion ILIKE :q
        OR categoria.nombre ILIKE :q
        OR EXISTS (
             SELECT 1 FROM movimiento m
             JOIN cuenta cu ON cu.id = m."cuentaId"
            WHERE m."gastoId" = g.id AND m.eliminado = false
              AND cu.nombre ILIKE :q
           ))`,
      { q: `%${q}%` }
    );
  }

  // ── Filtros del panel (2026-10-03) ──
  // **Categoría**: por nombre; el rótulo "Sin categoría" matchea los gastos SIN
  // categoría (el `leftJoin` deja `categoria.nombre` en NULL).
  const cats = categorias.filter((c) => c !== SIN_CATEGORIA);
  if (cats.length && categorias.includes(SIN_CATEGORIA)) {
    qb.andWhere("(categoria.nombre IN (:...cats) OR categoria.nombre IS NULL)", {
      cats,
    });
  } else if (cats.length) {
    qb.andWhere("categoria.nombre IN (:...cats)", { cats });
  } else if (categorias.includes(SIN_CATEGORIA)) {
    qb.andWhere("categoria.nombre IS NULL");
  }

  // **Cuenta**: la del **pago** (el gasto guarda la cuenta en sus movimientos, no
  // en una columna). "Sin cuenta" = sin ningún movimiento de pago vivo.
  const ctas = cuentasFiltro.filter((c) => c !== SIN_CUENTA);
  const partes: string[] = [];
  const paramsCuenta: { ctas?: string[] } = {};
  if (ctas.length) {
    partes.push(
      `EXISTS (
         SELECT 1 FROM movimiento m
         JOIN cuenta cu ON cu.id = m."cuentaId"
        WHERE m."gastoId" = g.id AND m.eliminado = false AND cu.nombre IN (:...ctas)
       )`
    );
    paramsCuenta.ctas = ctas;
  }
  if (cuentasFiltro.includes(SIN_CUENTA)) {
    partes.push(
      `NOT EXISTS (
         SELECT 1 FROM movimiento m
        WHERE m."gastoId" = g.id AND m.eliminado = false
       )`
    );
  }
  if (partes.length) qb.andWhere(`(${partes.join(" OR ")})`, paramsCuenta);

  const [rows, total] = await qb.skip(desde).take(cuantos).getManyAndCount();
  const mapped = rows.map(mapGasto);
  const cuentas = await resolveCuentas(ds, mapped.map((g) => g.id));
  const conCuenta = mapped.map((g) => withCuenta(g, cuentas));

  return {
    rows: conCuenta,
    total,
    hayMas: desde + conCuenta.length < total,
  };
}

