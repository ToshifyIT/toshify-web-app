-- =====================================================
-- Facturación > envío de la semana a la hoja de Google de Cabify (2026-12-03)
-- =====================================================
-- Al cerrar el período, la app manda al servidor las filas de Cabify de cada grupo
-- (Grupo CG y 44 Dreams) y el servidor las escribe en la hoja del grupo con la cuenta
-- de servicio (server-cabify-hoja.js). Esta tabla guarda cada envío: así el servidor lo
-- termina aunque se cierre la pestaña, lo reintenta si se cortó, no carga dos veces la
-- misma semana y la app puede avisar si falló.
--
-- Una fila por período + grupo + hoja (la hoja de pruebas y la productiva no se mezclan).
-- La tabla solo la escribe el servidor (service role); los usuarios autenticados la leen.
--
-- Ejecutar en el SQL Editor de Supabase. Idempotente: se puede correr de nuevo.

BEGIN;

CREATE TABLE IF NOT EXISTS cabify_hoja_envios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  periodo_id UUID NOT NULL REFERENCES periodos_facturacion(id) ON DELETE CASCADE,
  -- 'CG' | '44D'
  grupo TEXT NOT NULL,
  -- ID de la hoja de Google donde se escribe
  hoja_id TEXT NOT NULL,
  anio INTEGER NOT NULL,
  semana INTEGER NOT NULL,
  -- 'pendiente' | 'enviando' | 'ok' | 'error'
  estado TEXT NOT NULL DEFAULT 'pendiente',
  -- Filas tal como van a la hoja (ya con la regla de negativos y DNI sin puntos)
  filas JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- Conductores que fueron en 0 y 0 porque el saldo a favor supera el contrato
  filas_revision JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- Rango escrito, por ejemplo "Semanal!A7874:K7883"
  rango TEXT,
  -- Nota del resultado: "Ya estaba cargada en la hoja", etc.
  nota TEXT,
  -- Mensaje para el usuario cuando falla
  error TEXT,
  -- true si el error puede resolverse solo reintentando (sin conexión, Google no respondió)
  reintentable BOOLEAN NOT NULL DEFAULT false,
  intentos INTEGER NOT NULL DEFAULT 0,
  solicitado_por UUID,
  solicitado_por_nombre TEXT,
  enviado_en TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cabify_hoja_envios_unico UNIQUE (periodo_id, grupo, hoja_id)
);

CREATE INDEX IF NOT EXISTS idx_cabify_hoja_envios_estado ON cabify_hoja_envios(estado);

ALTER TABLE cabify_hoja_envios ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cabify_hoja_envios_select_autenticados" ON cabify_hoja_envios;
CREATE POLICY "cabify_hoja_envios_select_autenticados"
  ON cabify_hoja_envios FOR SELECT
  TO authenticated
  USING (true);

-- Sin políticas de INSERT/UPDATE/DELETE: solo la service role (servidor) escribe.
REVOKE INSERT, UPDATE, DELETE ON cabify_hoja_envios FROM anon, authenticated;

COMMIT;
