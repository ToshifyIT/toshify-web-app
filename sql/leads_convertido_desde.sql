-- =====================================================
-- Leads: desde qué pantalla se convirtió a conductor (2026-11-30)
-- =====================================================
-- convertido_desde = 'leads' (módulo Leads) o 'programacion' (Programación > Convertir lead).
-- Lo escribe conversionLeadAConductor al convertir. Las conversiones anteriores quedan en NULL
-- (no se completan hacia atrás).
-- Correr ANTES de subir el front: la conversión escribe esta columna al marcar el lead como
-- Conductor y, si no existe, ese paso falla.

BEGIN;

ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS convertido_desde text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leads_convertido_desde_check') THEN
    ALTER TABLE public.leads ADD CONSTRAINT leads_convertido_desde_check
      CHECK (convertido_desde IN ('leads', 'programacion'));
  END IF;
END $$;

COMMENT ON COLUMN public.leads.convertido_desde IS
  'Pantalla desde donde se convirtió a conductor: leads | programacion. NULL = antes del 2026-11-30';

-- Mismo campo en el esquema de prueba (modo demo)
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS convertido_desde text;

COMMIT;

NOTIFY pgrst, 'reload schema';
