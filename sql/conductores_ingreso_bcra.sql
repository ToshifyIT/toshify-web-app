-- =====================================================
-- Conductores: traza del BCRA al ingresar (2026-11-27)
-- =====================================================
-- Cada vez que un lead pasa a conductor (alta nueva o reingreso de uno que estaba de
-- baja) queda una fila con la foto de su situación en la Central de Deudores del BCRA
-- en ese momento. La consulta mensual de conductores (sql/conductores_bcra.sql) pisa
-- las columnas bcra_* del conductor; esta tabla no se pisa: es con lo que entró.
--
-- Si el lead estaba en rojo (Parámetros > Riesgo BCRA), la app pide aprobar una
-- excepción con el motivo antes de convertir. Queda en excepcion / excepcion_motivo,
-- y quién la aprobó y cuándo en aprobado_por / aprobado_por_nombre / aprobado_at
-- (es el usuario que hizo la conversión).
--
-- Sirve para medir más adelante, por nivel de ingreso, quién paga y quién no
-- (criterio acordado con E. Ritegno y S. Guarin, nov 2026).
--
-- Desde la app solo se agregan filas, no se editan ni se borran (es una traza).
-- Se puede ejecutar más de una vez.

BEGIN;

CREATE TABLE IF NOT EXISTS public.conductores_ingreso_bcra (
  id                    bigserial    PRIMARY KEY,
  conductor_id          uuid         NOT NULL REFERENCES public.conductores(id) ON DELETE CASCADE,
  lead_id               uuid         REFERENCES public.leads(id) ON DELETE SET NULL,
  sede_id               uuid,
  -- 'alta' (conductor nuevo) o 'reingreso' (estaba de baja y se reactivó)
  tipo                  text         NOT NULL CHECK (tipo IN ('alta', 'reingreso')),

  -- Foto del BCRA del lead al convertir (NULL si no estaba consultado)
  bcra_consultado_at    timestamptz,
  bcra_situacion        smallint,
  bcra_nivel            text         CHECK (bcra_nivel IN ('verde', 'amarillo', 'rojo')),
  bcra_nivel_motivo     text,
  bcra_deuda_total      numeric(14, 2),
  bcra_cheques          integer,
  bcra_cuil             text,
  bcra_detalle          jsonb,
  bcra_error            text,

  -- Excepción (solo si entró en rojo)
  excepcion             boolean      NOT NULL DEFAULT false,
  excepcion_motivo      text,
  aprobado_por          uuid,
  aprobado_por_nombre   text,
  aprobado_at           timestamptz,

  registrado_por        uuid         DEFAULT auth.uid(),
  registrado_por_nombre text,
  created_at            timestamptz  NOT NULL DEFAULT now(),

  CHECK (NOT excepcion OR length(trim(coalesce(excepcion_motivo, ''))) > 0)
);

CREATE INDEX IF NOT EXISTS conductores_ingreso_bcra_conductor
  ON public.conductores_ingreso_bcra (conductor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS conductores_ingreso_bcra_excepcion
  ON public.conductores_ingreso_bcra (created_at DESC) WHERE excepcion;

ALTER TABLE public.conductores_ingreso_bcra ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS conductores_ingreso_bcra_select ON public.conductores_ingreso_bcra;
CREATE POLICY conductores_ingreso_bcra_select ON public.conductores_ingreso_bcra
  FOR SELECT TO authenticated USING (true);

-- Solo agregar, y a nombre propio
DROP POLICY IF EXISTS conductores_ingreso_bcra_insert ON public.conductores_ingreso_bcra;
CREATE POLICY conductores_ingreso_bcra_insert ON public.conductores_ingreso_bcra
  FOR INSERT TO authenticated WITH CHECK (registrado_por = auth.uid());

-- Completa quién registró y, si hay excepción, quién la aprobó y cuándo
CREATE OR REPLACE FUNCTION public.trg_conductores_ingreso_bcra()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.registrado_por_nombre IS NULL AND NEW.registrado_por IS NOT NULL THEN
    SELECT full_name INTO NEW.registrado_por_nombre FROM user_profiles WHERE id = NEW.registrado_por;
  END IF;
  IF NEW.excepcion THEN
    NEW.excepcion_motivo := trim(NEW.excepcion_motivo);
    NEW.aprobado_por := NEW.registrado_por;
    NEW.aprobado_por_nombre := NEW.registrado_por_nombre;
    NEW.aprobado_at := now();
  ELSE
    NEW.excepcion_motivo := NULL;
    NEW.aprobado_por := NULL;
    NEW.aprobado_por_nombre := NULL;
    NEW.aprobado_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS conductores_ingreso_bcra_completar ON public.conductores_ingreso_bcra;
CREATE TRIGGER conductores_ingreso_bcra_completar
  BEFORE INSERT ON public.conductores_ingreso_bcra
  FOR EACH ROW EXECUTE FUNCTION public.trg_conductores_ingreso_bcra();

COMMIT;
