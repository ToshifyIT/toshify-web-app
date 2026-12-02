-- =====================================================
-- DiDi por día: didi_historico (2026-12-01)
-- =====================================================
-- Igual que cabify_historico: una fila por conductor de DiDi, día y sede. La carga el robot
-- DiDi Fleet del servidor (/opt/toshify-sync/didi-fleet/sync_didi_diario.py), que pide a DiDi
-- día por día hoy y los 2 días anteriores (DiDi carga los viajes con un día de atraso) y pisa
-- esos días. La pantalla Integraciones > DiDi arma la semana sumando los días; las tasas se
-- recalculan con los totales (no se suman ni se promedian).
-- didi_semanal queda para el «Importar informe» manual (el Excel de DiDi viene por semana).
-- Solo los días en que el conductor hizo algo (viajes, ganancia u horas en línea).
--
-- Idempotente: se puede correr de nuevo.

BEGIN;

CREATE TABLE IF NOT EXISTS didi_historico (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Sede de la cuenta de DiDi Fleet
  sede_id UUID NOT NULL REFERENCES sedes(id) ON DELETE CASCADE,
  -- Día (hora Argentina)
  fecha DATE NOT NULL,
  nombre_didi TEXT NOT NULL,
  nombre_norm TEXT NOT NULL,
  conductor_id UUID REFERENCES conductores(id) ON DELETE SET NULL,

  -- Informe de ganancias
  viajes_pagados INTEGER,
  ganancia_total NUMERIC(14, 2),
  ganancia_efectivo NUMERIC(14, 2),
  ganancia_tarjeta NUMERIC(14, 2),
  efectivo_conductor NUMERIC(14, 2),
  impuesto NUMERIC(14, 2),
  cargo_tag NUMERIC(14, 2),
  recompensas NUMERIC(14, 2),
  deduccion_plataforma NUMERIC(14, 2),

  -- Informe de viaje
  horas_en_linea NUMERIC(8, 2),
  viajes_asignados INTEGER,
  viajes_aceptados INTEGER,
  tasa_aceptacion NUMERIC(6, 2),
  viajes_finalizados INTEGER,
  tasa_finalizacion NUMERIC(6, 2),
  cancelados_pasajero INTEGER,
  cancelados_conductor INTEGER,
  cancelados_otros INTEGER,
  viajes_finalizados_pagados INTEGER,
  total_pagado_finalizados NUMERIC(14, 2),

  importado_por TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Una fila por conductor de DiDi, día y sede (el robot hace upsert con esta clave)
CREATE UNIQUE INDEX IF NOT EXISTS ux_didi_historico_conductor_fecha
  ON didi_historico(sede_id, fecha, nombre_norm);
CREATE INDEX IF NOT EXISTS idx_didi_historico_fecha ON didi_historico(fecha);
CREATE INDEX IF NOT EXISTS idx_didi_historico_conductor ON didi_historico(conductor_id);

-- Permisos: igual que didi_semanal (los autenticados leen; el robot escribe con service role)
ALTER TABLE didi_historico ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "didi_historico_autenticados" ON didi_historico;
CREATE POLICY "didi_historico_autenticados" ON didi_historico
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

REVOKE ALL ON didi_historico FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON didi_historico TO authenticated;

COMMIT;

-- Que la API de Supabase (PostgREST) vea la tabla nueva sin reiniciar
NOTIFY pgrst, 'reload schema';
