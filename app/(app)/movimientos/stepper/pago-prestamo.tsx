"use client";

import { useEffect, useState } from "react";
import { useMovimientoStepper } from "./stepper-context";
import {
  StepShellFintech,
  HeroeFintech,
  BotonPrincipal,
  DateField,
  SelectField,
  NumberField,
} from "./ui";
import { simboloMoneda } from "@/lib/utils";
import { prestamoLabel } from "@/lib/prestamos";
import { convertirMontoParaUI } from "@/backend/src/actions/cotizaciones";
import { STEP_CONFIRMACION } from "./types";

export function PagoPrestamo() {
  const { data, handleSetData, navigateTo, options } = useMovimientoStepper();
  // El monto de la cuenta se autocomputa hasta que el usuario lo edita
  // manualmente (mismo comportamiento que en Transferencia).
  const [montoCuentaEditado, setMontoCuentaEditado] = useState(false);

  const prestamo = options.prestamos.find((p) => p.id === data.idPrestamo);
  // Moneda del PRÉSTAMO: la del monto principal (la deuda).
  const isoPrestamo = prestamo?.monedaISO ?? "";
  // Moneda de la cuenta elegida: la del monto que entra/sale de la cuenta.
  const isoCuenta =
    options.cuentas.find((c) => c.id === data.cuentaOrigen)?.moneda
      ?.codigoISO ?? "";
  // Misma moneda ⇒ UN solo monto. Monedas distintas ⇒ se agrega el monto en la
  // moneda de la cuenta, autocomputado por cotización (editable).
  const monedasDistintas =
    !!isoPrestamo && !!isoCuenta && isoPrestamo !== isoCuenta;
  const isoMontoPrincipal = isoPrestamo || isoCuenta;

  useEffect(() => {
    if (!prestamo || !isoCuenta || data.montoOrigen <= 0) return;
    // Misma moneda: el monto de la cuenta es el mismo número (sin API).
    if (!monedasDistintas) {
      handleSetData({ montoDestino: data.montoOrigen });
      return;
    }
    if (montoCuentaEditado) return;
    let cancelado = false;
    convertirMontoParaUI({
      monto: data.montoOrigen,
      origenCodigoISO: isoPrestamo,
      destinoCodigoISO: isoCuenta,
    })
      .then((r) => {
        if (!cancelado) handleSetData({ montoDestino: r.monto });
      })
      .catch(() => {
        /* deja el monto de la cuenta sin tocar */
      });
    return () => {
      cancelado = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    data.montoOrigen,
    data.idPrestamo,
    data.cuentaOrigen,
    monedasDistintas,
    montoCuentaEditado,
  ]);

  const isValid =
    !!data.idPrestamo &&
    data.cuentaOrigen > 0 &&
    data.montoOrigen > 0 &&
    (!monedasDistintas || data.montoDestino > 0);

  return (
    <StepShellFintech
      titulo="Pago de préstamo"
      step={2}
      total={3}
      heroe={
        <HeroeFintech
          etiqueta={`Monto a pagar${
            isoMontoPrincipal ? ` · ${isoMontoPrincipal}` : ""
          }`}
        >
          <NumberField
            hero
            heroPrefix={
              isoMontoPrincipal ? simboloMoneda(isoMontoPrincipal) : ""
            }
            label="Monto a pagar"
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
        {/* Préstamo a pagar en primer lugar: al seleccionarlo se autocompleta el
            monto con el saldo pendiente del préstamo (en SU moneda). */}
        <SelectField
          label="Préstamo a pagar"
          value={data.idPrestamo}
          onChange={(id) => {
            setMontoCuentaEditado(false);
            const prestamoElegido = options.prestamos.find((p) => p.id === id);
            handleSetData({
              idPrestamo: id,
              // Autocompleta el monto a pagar con el saldo del préstamo. Si se
              // deselecciona, se conserva el monto ya cargado.
              montoOrigen: prestamoElegido
                ? prestamoElegido.saldo
                : data.montoOrigen,
            });
          }}
          placeholder="Seleccionar préstamo..."
          options={options.prestamos.map((p) => ({
            value: p.id,
            label: prestamoLabel(p),
          }))}
        />

        <DateField
          label="Fecha"
          value={data.fecha}
          onChange={(v) => handleSetData({ fecha: v })}
        />

        <SelectField
          label="Cuenta"
          value={data.cuentaOrigen ? String(data.cuentaOrigen) : ""}
          onChange={(v) => {
            setMontoCuentaEditado(false);
            handleSetData({ cuentaOrigen: Number(v) });
          }}
          options={options.cuentas.map((c) => ({
            value: String(c.id),
            label: c.moneda ? `${c.nombre} (${c.moneda.codigoISO})` : c.nombre,
          }))}
        />

        {/* Solo si la cuenta está en otra moneda que el préstamo: el monto que
            realmente entra/sale de la cuenta (autocomputado por cotización). */}
        {monedasDistintas && (
          <NumberField
            label={`Monto en la cuenta (${isoCuenta})`}
            value={data.montoDestino}
            onChange={(v) => {
              setMontoCuentaEditado(true);
              handleSetData({ montoDestino: v });
            }}
          />
        )}
      </div>

      {monedasDistintas && (
        <p className="mt-3 text-[12px] text-subtitle">
          El préstamo está en {isoPrestamo} y la cuenta en {isoCuenta}. El monto
          en la cuenta se autocomputa con la cotización del día y podés editarlo.
        </p>
      )}
    </StepShellFintech>
  );
}
