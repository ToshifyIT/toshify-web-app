-- =====================================================
-- Facturación > actualización automática por conductor (2026-12-03)
-- =====================================================
-- En la semana ABIERTA, cuando a un conductor le entra algo nuevo (un pago, Cresium,
-- un movimiento de saldo, una penalidad, un ticket, un cambio de asignación...), la app
-- recalcula solo a ese conductor con el mismo cálculo de "Recalcular" y lo guarda con
-- esta función. El resto de la semana no se toca. "Recalcular" sigue igual (general).
--
-- Reglas:
--   * Solo períodos 'abierto' (nunca cerrados ni mientras alguien recalcula).
--   * No toca al conductor cuya factura ya tiene pagos de la factura (Cabify, DiDi, Pago).
--   * No pisa a un conductor que otro ya recalculó después de que empezamos
--     (p_calculado_desde): dos pantallas abiertas no se pisan.
--   * Deja los totales del período al día.
--
-- Ejecutar en el SQL Editor de Supabase. Idempotente: se puede correr de nuevo.

BEGIN;

CREATE OR REPLACE FUNCTION public.reemplazar_facturacion_conductores(
  p_periodo_id      uuid,
  p_conductor_ids   uuid[],
  p_calculado_desde timestamptz,
  p_facturaciones   jsonb,
  p_detalles        jsonb,
  p_ticket_ids      text[],
  p_exceso_ids      text[],
  p_cobro_ids       text[]
)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  v_estado   text;
  v_ids      uuid[];
  v_omitidos uuid[];
  v_facts    jsonb;
  v_dets     jsonb;
  v_guardadas integer := 0;
BEGIN
  -- Bloquea la fila del período: serializa con "Recalcular" y con otras pantallas
  SELECT estado INTO v_estado
  FROM periodos_facturacion
  WHERE id = p_periodo_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'El período % no existe', p_periodo_id;
  END IF;
  IF v_estado IS DISTINCT FROM 'abierto' THEN
    RETURN jsonb_build_object('guardadas', 0, 'omitido', 'periodo_no_abierto');
  END IF;

  -- Conductores que no se tocan: factura con pagos cargados, o ya recalculados por
  -- otro después de que empezó este cálculo
  SELECT coalesce(array_agg(DISTINCT fc.conductor_id), '{}') INTO v_omitidos
  FROM facturacion_conductores fc
  WHERE fc.periodo_id = p_periodo_id
    AND fc.conductor_id::text = ANY (p_conductor_ids::text[])
    AND (
      fc.created_at >= p_calculado_desde
      OR EXISTS (
        SELECT 1 FROM pagos_conductores pc
        WHERE pc.tipo_cobro = 'facturacion_semanal' AND pc.referencia_id::text = fc.id::text
      )
    );

  SELECT coalesce(array_agg(c), '{}') INTO v_ids
  FROM unnest(p_conductor_ids) AS c
  WHERE NOT (c = ANY (v_omitidos));

  IF array_length(v_ids, 1) IS NULL THEN
    RETURN jsonb_build_object('guardadas', 0, 'omitidos', to_jsonb(v_omitidos));
  END IF;

  -- Solo las filas de los conductores que sí se actualizan
  SELECT coalesce(jsonb_agg(f), '[]'::jsonb) INTO v_facts
  FROM jsonb_array_elements(coalesce(p_facturaciones, '[]'::jsonb)) AS f
  WHERE (f->>'conductor_id') = ANY (v_ids::text[]);

  SELECT coalesce(jsonb_agg(d), '[]'::jsonb) INTO v_dets
  FROM jsonb_array_elements(coalesce(p_detalles, '[]'::jsonb)) AS d
  WHERE (d->>'facturacion_id') IN (SELECT f->>'id' FROM jsonb_array_elements(v_facts) AS f);

  -- Resetear lo aplicado a estos conductores en este período
  UPDATE tickets_favor
  SET estado = 'aprobado', periodo_aplicado_id = NULL, fecha_aplicacion = NULL
  WHERE periodo_aplicado_id::text = p_periodo_id::text AND conductor_id::text = ANY (v_ids::text[]);

  UPDATE excesos_kilometraje
  SET aplicado = false, fecha_aplicacion = NULL
  WHERE periodo_id::text = p_periodo_id::text AND conductor_id::text = ANY (v_ids::text[]);

  UPDATE cobros_fraccionados
  SET periodo_facturado_id = NULL
  WHERE periodo_facturado_id::text = p_periodo_id::text AND conductor_id::text = ANY (v_ids::text[]);

  -- Borrar su facturación vieja
  DELETE FROM facturacion_detalle
  WHERE facturacion_id IN (
    SELECT id FROM facturacion_conductores
    WHERE periodo_id = p_periodo_id AND conductor_id::text = ANY (v_ids::text[])
  );
  DELETE FROM facturacion_conductores
  WHERE periodo_id = p_periodo_id AND conductor_id::text = ANY (v_ids::text[]);

  -- Insertar la nueva (un conductor sin fila nueva queda fuera de la semana, igual que
  -- con "Recalcular")
  IF jsonb_array_length(v_facts) > 0 THEN
    v_guardadas := public._insertar_filas_json('facturacion_conductores', v_facts);
    PERFORM public._insertar_filas_json('facturacion_detalle', v_dets);
  END IF;

  -- Marcar lo aplicado (solo de estos conductores)
  IF p_ticket_ids IS NOT NULL AND array_length(p_ticket_ids, 1) > 0 THEN
    UPDATE tickets_favor
    SET estado = 'aplicado', periodo_aplicado_id = p_periodo_id, fecha_aplicacion = now()
    WHERE id::text = ANY (p_ticket_ids) AND conductor_id::text = ANY (v_ids::text[]);
  END IF;

  IF p_exceso_ids IS NOT NULL AND array_length(p_exceso_ids, 1) > 0 THEN
    UPDATE excesos_kilometraje
    SET aplicado = true, fecha_aplicacion = now(), periodo_id = p_periodo_id
    WHERE id::text = ANY (p_exceso_ids) AND conductor_id::text = ANY (v_ids::text[]);
  END IF;

  IF p_cobro_ids IS NOT NULL AND array_length(p_cobro_ids, 1) > 0 THEN
    UPDATE cobros_fraccionados
    SET periodo_facturado_id = p_periodo_id
    WHERE id::text = ANY (p_cobro_ids) AND conductor_id::text = ANY (v_ids::text[]);
  END IF;

  -- Totales del período al día
  UPDATE periodos_facturacion p
  SET total_conductores = t.n,
      total_cargos = t.cargos,
      total_descuentos = t.descuentos,
      total_neto = t.cargos - t.descuentos,
      updated_at = now()
  FROM (
    SELECT count(*) AS n,
           coalesce(sum(subtotal_cargos), 0) AS cargos,
           coalesce(sum(subtotal_descuentos), 0) AS descuentos
    FROM facturacion_conductores
    WHERE periodo_id = p_periodo_id
  ) t
  WHERE p.id = p_periodo_id;

  RETURN jsonb_build_object(
    'guardadas', v_guardadas,
    'actualizados', to_jsonb(v_ids),
    'omitidos', to_jsonb(v_omitidos)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.reemplazar_facturacion_conductores(uuid, uuid[], timestamptz, jsonb, jsonb, text[], text[], text[]) TO authenticated;

COMMIT;

-- Para que PostgREST vea la función nueva sin reiniciar
NOTIFY pgrst, 'reload schema';
