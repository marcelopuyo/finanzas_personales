import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * **`montoPrestamoMonedaOrigen` en `movimiento`** — cobro/pago de préstamo
 * entre monedas distintas.
 *
 * `prestamo.saldo` está en la moneda del préstamo (la de la cuenta del
 * préstamo), pero la cuenta donde se cobra/paga puede estar en otra moneda:
 * `montoCuentaMonedaOrigen` guarda el delta en la moneda de la **cuenta** y
 * `monto` el equivalente en la moneda predeterminada del usuario. Sin el monto
 * en la moneda del préstamo, la reversión (`anularMovimiento`) tendría que
 * re-convertir con tasa histórica (drift de redondeo) para devolver
 * `prestamo.saldo`.
 *
 * 1. `movimiento.montoPrestamoMonedaOrigen` numeric(10,2) **nullable**.
 * 2. **Sin backfill**: las filas históricas quedan NULL ⇒ la reversión cae a
 *    `montoCuentaMonedaOrigen` (que era el mismo número, sin conversión).
 *
 * Rollback (down): borra la columna.
 */
export class AddMontoPrestamoMovimiento1790500000000
  implements MigrationInterface
{
  name = "AddMontoPrestamoMovimiento1790500000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "movimiento" ADD "montoPrestamoMonedaOrigen" numeric(10,2)`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "movimiento" DROP COLUMN "montoPrestamoMonedaOrigen"`
    );
  }
}
