-- =====================================================
-- Vehículos: quitar las columnas viejas de la carpeta de Drive (2026-11-27)
-- =====================================================
-- La carpeta del vehículo quedó solo en url_documentacion
-- (sql/vehiculos_unificar_url_documentacion.sql). drive_folder_url y drive_folder_id ya no
-- los usa nada (pantalla, MCP, server.js ni bots). Sus datos quedaron respaldados en
-- backup_vehiculos_url_doc_20261127.
-- Correr DESPUÉS de subir el front que ya no las pide (si no, el listado de vehículos falla).

BEGIN;

-- El respaldo tiene que existir y tener todos los vehículos
DO $$
BEGIN
  IF to_regclass('public.backup_vehiculos_url_doc_20261127') IS NULL THEN
    RAISE EXCEPTION 'Falta el respaldo backup_vehiculos_url_doc_20261127';
  END IF;
  IF (SELECT count(*) FROM backup_vehiculos_url_doc_20261127) < (SELECT count(*) FROM vehiculos) THEN
    RAISE EXCEPTION 'El respaldo no tiene todos los vehículos';
  END IF;
END $$;

ALTER TABLE vehiculos DROP COLUMN IF EXISTS drive_folder_url;
ALTER TABLE vehiculos DROP COLUMN IF EXISTS drive_folder_id;

COMMIT;

-- Que la API de Supabase (PostgREST) deje de ver las columnas sin reiniciar
NOTIFY pgrst, 'reload schema';
