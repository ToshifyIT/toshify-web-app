-- =====================================================
-- Leads: "Documentos enviados" sin los 4 documentos -> "Documentos pendientes" (2026-11-30)
-- =====================================================
-- "Documentos enviados" = los 4 documentos en la carpeta (DNI, licencia, antecedentes y
-- certificado de domicilio), según la verificación del bot de documentos. Desde hoy el bot
-- devuelve a pendientes al que esté en enviados sin los 4, pero solo cuando la carpeta cambia;
-- esto corrige los que ya estaban así. Mismas reglas que el bot (estadoPorDocumentos):
-- no se tocan los cambios manuales (estado_manual_at) ni los convertidos/conductores.
-- Respaldo: backup_leads_enviados_a_pendientes_20261130.

BEGIN;

CREATE TABLE backup_leads_enviados_a_pendientes_20261130 AS
SELECT id, nombre_completo, estado_de_lead, verificacion_documentos, updated_at, now() AS respaldado_en
FROM leads
WHERE estado_de_lead = 'Documentos enviados'
  AND estado_manual_at IS NULL
  AND upper(coalesce(proceso, '')) NOT IN ('CONVERTIDO', 'CONDUCTOR')
  AND verificacion_documentos ? 'documentos'
  AND (SELECT count(*) FROM jsonb_each(verificacion_documentos->'documentos') d
       WHERE (d.value->>'encontrado')::boolean) < 4;

UPDATE leads l
SET estado_de_lead = 'Documentos pendientes',
    verificacion_documentos = l.verificacion_documentos || jsonb_build_object('estado_auto',
      jsonb_build_object('de', 'Documentos enviados', 'a', 'Documentos pendientes', 'fecha', now())),
    updated_at = now()
FROM backup_leads_enviados_a_pendientes_20261130 b
WHERE l.id = b.id;

SELECT b.nombre_completo, l.estado_de_lead
FROM backup_leads_enviados_a_pendientes_20261130 b JOIN leads l ON l.id = b.id
ORDER BY 1;

COMMIT;
