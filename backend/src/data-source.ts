import "reflect-metadata";
import { DataSource } from "typeorm";
import { Concepto } from "./entities/concepto.entity";
import { Persona } from "./entities/persona.entity";
import { Moneda } from "./entities/moneda.entity";
import { TipoCuenta } from "./entities/tipo-cuenta.entity";
import { Cuenta } from "./entities/cuenta.entity";
import { Cotizacion } from "./entities/cotizacion.entity";
import { HistoricoCuenta } from "./entities/historico-cuenta.entity";
import { Inflacion } from "./entities/inflacion.entity";
import { CategoriaGasto } from "./entities/categoria-gasto.entity";
import { Gasto } from "./entities/gasto.entity";
import { Tarjeta } from "./entities/tarjeta.entity";
import { PeriodoTarjeta } from "./entities/periodo-tarjeta.entity";
import { MovimientoTarjeta } from "./entities/movimiento-tarjeta.entity";
import { Trabajo } from "./entities/trabajo.entity";
import { Liquidacion } from "./entities/periodo-trabajo.entity";
import { JornadaTrabajo } from "./entities/jornada-trabajo.entity";
import { TareaTrabajo } from "./entities/tarea-trabajo.entity";
import { Prestamo } from "./entities/prestamo.entity";
import { Movimiento } from "./entities/movimiento.entity";
import { Usuario } from "./entities/usuario.entity";
import { WebauthnCredential } from "./entities/webauthn-credential.entity";
import { VozAlias } from "./entities/voz-alias.entity";
import { pgSslOption } from "./lib/pg-ssl";

// ============================================================
// DataSource de MIGRACIONES (PostgreSQL, mismas PG_* de `.env.local`).
// NO se usa en runtime: el runtime arma su propio DataSource en `db.ts`.
// Solo lo consume el CLI de TypeORM:
//   npm run migration:run | migration:revert | migration:show
//   npm run migration:generate -- backend/src/migrations/<Nombre>
// ============================================================

export const ENTITIES = [
  Concepto, Persona, Moneda, TipoCuenta, Cuenta, Cotizacion,
  HistoricoCuenta, Inflacion, CategoriaGasto, Gasto,
  Tarjeta, PeriodoTarjeta, MovimientoTarjeta,
  Trabajo, Liquidacion, JornadaTrabajo, TareaTrabajo, Prestamo, Movimiento,
  Usuario, WebauthnCredential,
  // Se mantiene registrada para que `migration:generate` no vea `voz_alias` como
  // tabla huérfana y proponga un DROP (el dictado está archivado; la tabla se conserva).
  VozAlias,
];

export const AppDataSource = new DataSource({
  type: "postgres",
  host: process.env.PG_HOST ?? "localhost",
  port: Number(process.env.PG_PORT ?? 5432),
  username: process.env.PG_USERNAME ?? "postgres",
  password: process.env.PG_PASSWORD ?? "",
  database: process.env.PG_DATABASE ?? "",
  // SSL condicional: requerido por proveedores cloud (Supabase/Neon) vía PG_SSL=true.
  ssl: pgSslOption(),
  synchronize: false,
  logging: ["error", "warn"],
  entities: ENTITIES,
  migrations: ["backend/src/migrations/**/*.ts"],
  migrationsTableName: "migrations",
});
