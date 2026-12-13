import { Client } from "pg";

const c = new Client({
  host: process.env.PG_HOST,
  port: Number(process.env.PG_PORT),
  user: process.env.PG_USERNAME,
  password: process.env.PG_PASSWORD,
  database: process.env.PG_DATABASE,
});
await c.connect();

const sql = `
select g.id,
       g.descripcion,
       g.monto,
       g.saldo,
       md."codigoISO" as default_iso,
       (select count(*) from movimiento m
         where m."gastoId" = g.id and m.eliminado = false) as pagos,
       (select string_agg(distinct mo."codigoISO", ',')
          from movimiento m
          join cuenta cu on cu.id = m."cuentaId"
          join moneda mo on mo.id = cu."monedaId"
         where m."gastoId" = g.id and m.eliminado = false) as monedas_cuenta,
       (select sum(m."montoCuentaMonedaOrigen")
          from movimiento m
         where m."gastoId" = g.id and m.eliminado = false) as total_moneda_cuenta
  from gasto g
  join usuario u on u.id = g."usuarioId"
  left join moneda md on md.id = u."monedaPredeterminadaId"
 where g.eliminado = false
 order by g."fechaPago" desc nulls last
 limit 25;
`;

const { rows } = await c.query(sql);
for (const r of rows) {
  console.log(
    [
      r.descripcion ?? "(sin desc)",
      `monto=${r.monto}`,
      `saldo=${r.saldo}`,
      `default=${r.default_iso}`,
      `pagos=${r.pagos}`,
      `monedas=${r.monedas_cuenta ?? "-"}`,
      `totalCuenta=${r.total_moneda_cuenta ?? "-"}`,
    ].join(" | ")
  );
}
await c.end();
