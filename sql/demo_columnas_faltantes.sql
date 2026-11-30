-- =====================================================
-- Demo: ponerle a demo.leads, demo.conductores y demo.sedes las columnas que tiene public (2026-11-28)
-- =====================================================
-- El esquema demo (ambiente de prueba) quedó atrás: sin estas columnas la conversión
-- lead -> conductor falla en modo prueba. Solo AGREGA columnas (mismo tipo y default que
-- public, sin constraints ni FKs); no toca datos ni el esquema public.
-- Al final completa el lead de prueba "PRUEBA SIN EMERGENCIA" (DNI 99000111) con lo que
-- antes no se podía cargar, dejando vacío a propósito el contacto de emergencia.

BEGIN;

ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS direccion_pais text;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS direccion_ciudad text;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS direccion_geocode_fecha timestamp with time zone;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS referido boolean;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS embajador_id uuid;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS fuente_pauta text;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS id_fuente text;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS lead_origen_id uuid;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS telefono_secundario text;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS guia text;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS correo_personal text;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS motivo_sin_monotributo text;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS tiene_licencia text;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS categoria_licencia text;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS categoria_licencia_otra text;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS fecha_categoria_licencia date;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS fecha_licencia_b1 date;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS fecha_licencia_d1 date;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS bcra_consultado_at timestamp with time zone;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS bcra_situacion smallint;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS bcra_deuda_total numeric(14,2);
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS bcra_cheques integer;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS bcra_nombre text;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS bcra_resumen text;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS bcra_detalle jsonb;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS bcra_error text;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS bcra_intentos smallint DEFAULT 0;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS bcra_cuil text;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS bcra_cuil_origen text;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS bcra_nivel text;
ALTER TABLE demo.conductores ADD COLUMN IF NOT EXISTS bcra_nivel_motivo text;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS dispuesto_a_sacar_d1 character varying(10);
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS id_fuente text;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS fuente_pauta text;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS direccion_pais text;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS direccion_ciudad text;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS cuenta_didi text;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS referido boolean;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS embajador_id uuid;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS telefono_secundario text;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS motivo_sin_monotributo text;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS categoria_licencia text;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS categoria_licencia_otra text;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS fecha_categoria_licencia date;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS fecha_licencia_b1 date;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS fecha_licencia_d1 date;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS bcra_consultado_at timestamp with time zone;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS bcra_situacion smallint;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS bcra_deuda_total numeric(14,2);
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS bcra_cheques integer;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS bcra_nombre text;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS bcra_resumen text;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS bcra_detalle jsonb;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS bcra_error text;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS bcra_intentos smallint DEFAULT 0;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS bcra_nivel text;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS bcra_nivel_motivo text;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS bcra_cuil text;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS bcra_cuil_origen text;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS verificacion_documentos jsonb;
ALTER TABLE demo.leads ADD COLUMN IF NOT EXISTS motivo_descarte text;
ALTER TABLE demo.sedes ADD COLUMN IF NOT EXISTS solo_admin boolean DEFAULT false;

-- Lead de prueba: lo que faltaba (el contacto de emergencia queda vacío)
UPDATE demo.leads
SET referido = false, categoria_licencia = 'D1', fecha_licencia_d1 = '2020-01-10',
    fecha_categoria_licencia = '2020-01-10'
WHERE id = '2fba3d83-88c2-4464-a83a-185bfcf2e3bf';

-- Resultado: columnas que siguen faltando en demo (tiene que dar 0 en las tres)
SELECT t AS tabla, count(p.column_name) FILTER (WHERE d.column_name IS NULL) AS faltan
FROM unnest(ARRAY['leads', 'conductores', 'sedes']) t
JOIN information_schema.columns p ON p.table_schema = 'public' AND p.table_name = t
LEFT JOIN information_schema.columns d ON d.table_schema = 'demo' AND d.table_name = t AND d.column_name = p.column_name
GROUP BY t;

COMMIT;

-- Que la API de Supabase (PostgREST) vea las columnas nuevas sin reiniciar
NOTIFY pgrst, 'reload schema';
