"use client";

import { useMovimientoStepper } from "./stepper-context";
import {
  StepShellFintech,
  HeroeFintech,
  BotonPrincipal,
  DateField,
  Campo,
  SelectField,
  NumberField,
  inputCls,
} from "./ui";
import { STEP_CONFIRMACION } from "./types";
import { numberToCurrency, simboloMoneda } from "@/lib/utils";
import {
  motivoAjusteFinal,
  MOTIVO_AJUSTE_TEXTO_MAX,
} from "@/lib/motivos-ajuste";

export function AjusteCuenta() {
  const { data, handleSetData, navigateTo, options } = useMovimientoStepper();

  const isValid =
    data.cuentaOrigen > 0 &&
    data.montoOrigen !== 0;

  // Cuenta seleccionada y su moneda: el monto del ajuste se aplica DIRECTAMENTE
  // al saldo de esa cuenta (backend: `cuenta.saldo += data.monto`), así que el
  // feedback se muestra en la moneda de la cuenta.
  const cuenta = options.cuentas.find((c) => c.id === data.cuentaOrigen);
  const iso = cuenta?.moneda?.codigoISO ?? "ARS";
  const saldoActual = cuenta?.saldo ?? 0;
  const saldoAjustado = saldoActual + (data.montoOrigen || 0);

  return (
    <StepShellFintech
      titulo="Ajuste de cuenta"
      step={2}
      total={3}
      heroe={
        <HeroeFintech
          etiqueta={
            <>
              Monto{cuenta ? ` · ${iso}` : ""}
              <span className="mt-0.5 block text-[11px]">
                Positivo: ingreso · Negativo: egreso
              </span>
            </>
          }
        >
          <NumberField
            hero
            heroPrefix={cuenta ? simboloMoneda(iso) : ""}
            allowNegative
            label="Monto"
            value={data.montoOrigen}
            onChange={(v) => handleSetData({ montoOrigen: v })}
          />
        </HeroeFintech>
      }
      footer={
        <BotonPrincipal
          onClick={() => navigateTo(STEP_CONFIRMACION)}
          disabled={!isValid}
        >
          Siguiente
        </BotonPrincipal>
      }
    >
      <div className="space-y-4 rounded-xl border border-border bg-card p-4">
        <DateField
          label="Fecha"
          value={data.fecha}
          onChange={(v) => handleSetData({ fecha: v })}
        />

        <Campo label="Motivo (opcional)">
          <input
            type="text"
            value={data.motivo}
            onChange={(e) => handleSetData({ motivo: e.target.value })}
            maxLength={MOTIVO_AJUSTE_TEXTO_MAX}
            placeholder="Ej. Corrección de saldo"
            className={inputCls}
          />
          <p className="mt-1 text-[11px] text-subtitle">
            Se guardará como “{motivoAjusteFinal(data.motivo)}”.
          </p>
        </Campo>

        <SelectField
          label="Cuenta"
          value={data.cuentaOrigen ? String(data.cuentaOrigen) : ""}
          onChange={(v) => handleSetData({ cuentaOrigen: Number(v) })}
          options={options.cuentas.map((c) => ({
            value: String(c.id),
            label: c.moneda ? `${c.nombre} (${c.moneda.codigoISO})` : c.nombre,
          }))}
        />
      </div>

      {/* Feedback del ajuste: muestra el saldo actual de la cuenta y el saldo
          RESULTANTE tras aplicar el monto ingresado, para verificar que el
          importe es correcto. Se muestra al elegir la cuenta (en su moneda). */}
      {cuenta && (
        <div className="mt-4 rounded-xl border border-border bg-card px-4 py-3">
          <div className="flex items-center justify-between text-[13px]">
            <span className="text-subtitle">Saldo actual</span>
            <span className="font-medium text-card-foreground">
              {numberToCurrency(saldoActual, iso)}
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between border-t border-border pt-1.5 text-[13px]">
            <span className="text-subtitle">Saldo ajustado</span>
            <span className="tracking-tight text-value">
              {numberToCurrency(saldoAjustado, iso)}
            </span>
          </div>
        </div>
      )}
    </StepShellFintech>
  );
}
