-- =====================================================
-- Vehículos: una sola columna para la carpeta de documentos (2026-11-27)
-- =====================================================
-- La carpeta de Drive del vehículo queda solo en url_documentacion (la que se carga a mano en
-- el formulario, igual que en conductores). drive_folder_url es la vieja: la llenó la carga
-- inicial de noviembre de 2025 y hoy nada la escribe. Desde este cambio la pantalla usa solo
-- url_documentacion.
--   1) "[https://..." (corchete suelto adelante) -> se quita el corchete.
--   2) Lo que no es un link https (p. ej. "[]") -> NULL.
--   3) Sin url_documentacion y con drive_folder_url -> se copia drive_folder_url.
-- drive_folder_url NO se borra (vuelta atrás). Respaldo de ambas columnas en
-- backup_vehiculos_url_doc_20261127.
-- AG635FQ tiene dos carpetas distintas: queda la de url_documentacion (revisar a mano).

BEGIN;

CREATE TABLE backup_vehiculos_url_doc_20261127 AS
SELECT id, patente, url_documentacion, drive_folder_url, drive_folder_id, now() AS respaldado_en
FROM vehiculos;

-- 1) Corchete suelto adelante
UPDATE vehiculos
SET url_documentacion = substring(url_documentacion FROM 2)
WHERE url_documentacion ~ '^\[https://' AND url_documentacion !~ '\]$';

-- 2) Valores que no son un link
UPDATE vehiculos
SET url_documentacion = NULL
WHERE url_documentacion IS NOT NULL AND url_documentacion !~ '^https://';

-- 3) Copiar la carpeta vieja donde no hay otra
UPDATE vehiculos
SET url_documentacion = drive_folder_url
WHERE url_documentacion IS NULL AND drive_folder_url ~ '^https://';

-- Resultado
SELECT
  count(*) AS vehiculos,
  count(url_documentacion) AS con_carpeta,
  count(*) FILTER (WHERE url_documentacion IS NULL) AS sin_carpeta,
  count(*) FILTER (WHERE url_documentacion !~ '^https://') AS no_link
FROM vehiculos;

COMMIT;
