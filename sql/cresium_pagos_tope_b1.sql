-- =====================================================
-- Cresium + Licencia B1: tope semanal (regla 2026-12-01)
-- =====================================================
-- Una transferencia de un conductor en B1 cuenta para B1 solo hasta lo que le falta adelantar
-- en la semana de la transferencia: días con turno de esa semana dentro de su período B1 ×
-- $15.000, menos lo que ya pagó a B1 esa semana (efectivo y transferencias anteriores).
-- Lo que sobra entra igual al saldo, como "Transferencia bancaria" común.
--
-- Ejemplo: semana completa ($105.000), ya pagó $30.000 y deposita $200.000:
--   $75.000 "Transferencia bancaria - B1" + $125.000 "Transferencia bancaria".
-- El saldo sube los $200.000 igual que antes: solo cambia cuánto se lleva la etiqueta B1.
--
-- Columnas nuevas en cresium_movimientos:
--   pago_monto_b1               parte del depósito que cuenta para B1 (0 = nada;
--                               null = cargado antes de esta regla, ver abajo)
--   pago_abono_resto_id         abono "Transferencia bancaria" con lo que sobró
--   pago_control_saldo_resto_id su movimiento en el historial (control_saldos)
--
-- Función cresium_dividir_pago_b1(movimiento, monto_b1): toma un depósito ya cargado entero
-- como "Transferencia bancaria - B1" y lo deja en dos líneas (B1 hasta el tope + el resto),
-- sin cambiar el saldo del conductor. La usan el servidor (server-cresium-pagos.js), Saldos >
-- Registrar Pago (transferenciasCresium.ts) y el arreglo de los casos ya cargados.
--
-- Ejecutar en el SQL Editor de Supabase ANTES de subir el código. Idempotente.

BEGIN;

ALTER TABLE public.cresium_movimientos
  ADD COLUMN IF NOT EXISTS pago_monto_b1 numeric(16, 2),
  ADD COLUMN IF NOT EXISTS pago_abono_resto_id uuid REFERENCES public.abonos_conductores(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS pago_control_saldo_resto_id uuid REFERENCES public.control_saldos(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.cresium_movimientos.pago_monto_b1 IS
  'Parte del depósito que cuenta para Licencia B1 (tope semanal). 0 = nada. null = cargado antes de la regla 2026-12-01.';
COMMENT ON COLUMN public.cresium_movimientos.pago_abono_resto_id IS
  'Abono "Transferencia bancaria" con lo que pasó el tope B1 de la semana.';
COMMENT ON COLUMN public.cresium_movimientos.pago_control_saldo_resto_id IS
  'Movimiento de control_saldos del abono con lo que pasó el tope B1.';

-- Depósitos ya cargados que no son B1: no cuentan nada para B1
UPDATE public.cresium_movimientos m
SET pago_monto_b1 = 0
FROM public.abonos_conductores a
WHERE a.id = m.pago_abono_id
  AND m.pago_monto_b1 IS NULL
  AND a.concepto IS DISTINCT FROM 'Transferencia bancaria - B1';

CREATE OR REPLACE FUNCTION public.cresium_dividir_pago_b1(p_movimiento_id uuid, p_monto_b1 numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  m        cresium_movimientos%ROWTYPE;
  a        abonos_conductores%ROWTYPE;
  cs       control_saldos%ROWTYPE;
  v_b1     numeric := round(coalesce(p_monto_b1, 0), 2);
  v_resto  numeric;
  v_abono_resto uuid;
  v_cs_resto    uuid;
  v_saldo_antes numeric;
BEGIN
  SELECT * INTO m FROM cresium_movimientos WHERE id = p_movimiento_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No existe el depósito %.', p_movimiento_id; END IF;
  IF m.pago_abono_id IS NULL THEN
    RAISE EXCEPTION 'El depósito % todavía no está cargado en un saldo.', p_movimiento_id;
  END IF;
  -- Ya dividido (o ya marcado): no se toca de nuevo
  IF m.pago_monto_b1 IS NOT NULL THEN
    RETURN jsonb_build_object('dividido', false, 'monto_b1', m.pago_monto_b1);
  END IF;

  SELECT * INTO a FROM abonos_conductores WHERE id = m.pago_abono_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El abono del depósito % ya no existe.', p_movimiento_id; END IF;
  IF a.concepto IS DISTINCT FROM 'Transferencia bancaria - B1' THEN
    RAISE EXCEPTION 'El depósito % no está cargado como Transferencia bancaria - B1.', p_movimiento_id;
  END IF;
  IF v_b1 < 0 THEN v_b1 := 0; END IF;
  -- Entra entero en B1: solo se anota
  IF v_b1 >= a.monto THEN
    UPDATE cresium_movimientos SET pago_monto_b1 = a.monto WHERE id = m.id;
    RETURN jsonb_build_object('dividido', false, 'monto_b1', a.monto);
  END IF;
  v_resto := round(a.monto - v_b1, 2);

  IF m.pago_control_saldo_id IS NOT NULL THEN
    SELECT * INTO cs FROM control_saldos WHERE id = m.pago_control_saldo_id FOR UPDATE;
  END IF;

  IF v_b1 = 0 THEN
    -- Nada para B1: la misma línea pasa a "Transferencia bancaria"
    UPDATE abonos_conductores SET concepto = 'Transferencia bancaria' WHERE id = a.id;
    IF cs.id IS NOT NULL THEN
      UPDATE control_saldos
      SET referencia = regexp_replace(referencia, '^Transferencia bancaria - B1', 'Transferencia bancaria'),
          updated_at = now()
      WHERE id = cs.id;
    END IF;
  ELSE
    -- B1 hasta el tope en la línea original + una línea nueva con el resto
    UPDATE abonos_conductores SET monto = v_b1 WHERE id = a.id;
    v_abono_resto := gen_random_uuid();
    INSERT INTO abonos_conductores
    SELECT (jsonb_populate_record(NULL::abonos_conductores,
      to_jsonb(a) || jsonb_build_object(
        'id', v_abono_resto, 'monto', v_resto, 'concepto', 'Transferencia bancaria',
        'created_at', a.created_at + interval '1 second'))).*;

    IF cs.id IS NOT NULL THEN
      -- El saldo después de las dos líneas es el mismo de antes: la línea B1 queda en el medio
      v_saldo_antes := round(coalesce(cs.saldo_pendiente, 0) - v_resto, 2);
      UPDATE control_saldos
      SET monto_movimiento = v_b1,
          saldo_pendiente  = v_saldo_antes,
          saldo_adeudado   = CASE WHEN v_saldo_antes < 0 THEN abs(v_saldo_antes) ELSE 0 END,
          saldo_a_favor    = CASE WHEN v_saldo_antes > 0 THEN v_saldo_antes ELSE 0 END,
          updated_at       = now()
      WHERE id = cs.id;
      v_cs_resto := gen_random_uuid();
      INSERT INTO control_saldos
      SELECT (jsonb_populate_record(NULL::control_saldos,
        to_jsonb(cs) || jsonb_build_object(
          'id', v_cs_resto, 'monto_movimiento', v_resto, 'saldo_previo', v_saldo_antes,
          'referencia', regexp_replace(cs.referencia, '^Transferencia bancaria - B1', 'Transferencia bancaria'),
          'created_at', cs.created_at + interval '1 second', 'updated_at', now()))).*;
    END IF;
  END IF;

  -- Registro B1 del depósito (enlazado a mano desde Saldos): cuenta solo la parte B1
  UPDATE promocion_b1_pagos
  SET monto = v_b1
  WHERE cresium_movimiento_id = m.id AND origen = 'cresium' AND anulado_at IS NULL;

  UPDATE cresium_movimientos
  SET pago_monto_b1 = v_b1,
      pago_abono_resto_id = v_abono_resto,
      pago_control_saldo_resto_id = v_cs_resto
  WHERE id = m.id;

  RETURN jsonb_build_object('dividido', true, 'monto_b1', v_b1, 'resto', v_resto);
END;
$$;

REVOKE ALL ON FUNCTION public.cresium_dividir_pago_b1(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cresium_dividir_pago_b1(uuid, numeric) TO authenticated, service_role;

COMMIT;

-- Verificación: tienen que salir las 3 columnas
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'cresium_movimientos'
  AND column_name IN ('pago_monto_b1', 'pago_abono_resto_id', 'pago_control_saldo_resto_id')
ORDER BY column_name;
