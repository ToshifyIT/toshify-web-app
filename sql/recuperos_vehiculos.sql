-- sql/recuperos_vehiculos.sql
-- Recupero de vehículos (2026-12-01).
--
-- Cuando un conductor está en malos términos, Toshify va a buscar el auto. Flujo:
--
--   1. Programación: tipo "Recupero de vehículo" (vehículo en uso, sus conductores,
--      fecha y hora, y dónde está el auto: el domicilio de un conductor o una
--      dirección que se elige en el mapa). Mientras no se confirma, NO cambia nada:
--      el auto sigue En uso y la asignación sigue activa.
--   2. Enviar: crea el recupero pendiente (crear_recupero), que se ve en Asignaciones.
--   3. En Asignaciones, quien tenga permiso de editar Asignaciones:
--        - Confirmar (confirmar_recupero): cierra la asignación activa del auto, pasa
--          el auto a PKG ON (u otro estado que se elija), deja la observación en la
--          bitácora del vehículo y en la bitácora de seguimiento de los conductores
--          tildados, y guarda quién fue el responsable (Karen, Eugenia o Alejandro).
--        - Reprogramar (reprogramar_recupero): el mismo recupero pasa a otra fecha;
--          queda el historial con el motivo. No escribe nada en los conductores.
--        - Cancelar (cancelar_recupero): con motivo. No cambia nada más.
--
-- Cobro: lo maneja Administración (fecha de baja). Al confirmar, los conductores
-- quedan activos y sin asignación. La nota de cierre de la asignación es
-- "[RECUPERO dd/mm/aaaa] ...", que Facturación trata como cualquier devolución.
--
-- Reporte: la vista v_recuperos (un recupero por fila, con días y reprogramaciones).
--
-- Se puede correr más de una vez. Correrlo ANTES de publicar la versión de la app que
-- trae el recupero.

BEGIN;

-- ─────────────────────────────────────────────────────
-- 1. Programación: columnas del recupero
-- ─────────────────────────────────────────────────────
ALTER TABLE public.programaciones_onboarding
  ADD COLUMN IF NOT EXISTS recupero_vehiculo  boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS recupero_direccion text,
  ADD COLUMN IF NOT EXISTS recupero_lat       double precision,
  ADD COLUMN IF NOT EXISTS recupero_lng       double precision;

COMMENT ON COLUMN public.programaciones_onboarding.recupero_vehiculo
  IS 'true = la programación es un recupero de vehículo (tipo_asignacion recupero_vehiculo).';
COMMENT ON COLUMN public.programaciones_onboarding.recupero_direccion
  IS 'Dónde está el auto a recuperar (por defecto, el domicilio de un conductor).';

-- Si algún CHECK de la tabla enumera los tipos de asignación (lista que incluye
-- 'devolucion_vehiculo'), se le agrega 'recupero_vehiculo'. Si no hay ninguno, no hace nada.
DO $$
DECLARE
  r     record;
  v_def text;
BEGIN
  FOR r IN
    SELECT conname, pg_get_constraintdef(oid) AS def
      FROM pg_constraint
     WHERE conrelid = 'public.programaciones_onboarding'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%''devolucion_vehiculo''%'
       AND pg_get_constraintdef(oid) NOT LIKE '%''recupero_vehiculo''%'
  LOOP
    v_def := regexp_replace(
      r.def,
      '''devolucion_vehiculo''(::[a-z ]+)?',
      '''devolucion_vehiculo''\1, ''recupero_vehiculo''\1',
      'g'
    );
    EXECUTE format('ALTER TABLE public.programaciones_onboarding DROP CONSTRAINT %I', r.conname);
    EXECUTE format('ALTER TABLE public.programaciones_onboarding ADD CONSTRAINT %I %s', r.conname, v_def);
  END LOOP;
END $$;

-- ─────────────────────────────────────────────────────
-- 2. Responsables posibles del recupero
-- ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.recuperos_responsables (
  user_id uuid    PRIMARY KEY,
  nombre  text    NOT NULL,
  activo  boolean NOT NULL DEFAULT true
);

ALTER TABLE public.recuperos_responsables ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS recuperos_responsables_select ON public.recuperos_responsables;
CREATE POLICY recuperos_responsables_select ON public.recuperos_responsables
  FOR SELECT TO authenticated USING (true);

-- Carga inicial: Karen, Eugenia y Alejandro (usuarios de logística). Revisar con el
-- SELECT del final que sean las personas correctas; para sacar a alguien:
--   UPDATE recuperos_responsables SET activo = false WHERE nombre ILIKE 'Fulano%';
INSERT INTO public.recuperos_responsables (user_id, nombre)
SELECT up.id, up.full_name
  FROM public.user_profiles up
 WHERE up.full_name ILIKE 'Karen %'
    OR up.full_name ILIKE 'Eugenia %'
    OR up.full_name ILIKE 'Euge %'
    OR up.full_name ILIKE 'Alejandro %'
ON CONFLICT (user_id) DO NOTHING;

-- ─────────────────────────────────────────────────────
-- 3. Recuperos
-- ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.recuperos (
  id                         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  programacion_id            uuid        REFERENCES public.programaciones_onboarding(id) ON DELETE SET NULL,
  vehiculo_id                uuid        NOT NULL REFERENCES public.vehiculos(id),
  sede_id                    uuid,
  -- Conductores del auto al programar: [{ "id", "nombre", "turno": diurno|nocturno|cargo }]
  conductores                jsonb       NOT NULL DEFAULT '[]'::jsonb,
  -- Fecha vigente (cambia al reprogramar) y la primera que se programó
  fecha_programada           timestamptz NOT NULL,
  fecha_programada_original  timestamptz NOT NULL,
  direccion                  text,
  lat                        double precision,
  lng                        double precision,
  observaciones              text,
  estado                     text        NOT NULL DEFAULT 'pendiente'
                                         CHECK (estado IN ('pendiente', 'completado', 'cancelado')),
  programado_por             text,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  created_by                 uuid        DEFAULT auth.uid(),
  created_by_name            text,
  -- Confirmación
  fecha_recupero             timestamptz,
  responsable_id             uuid,
  responsable_nombre         text,
  estado_vehiculo_codigo     text,
  obs_vehiculo               text,
  obs_conductores            text,
  conductores_con_nota       uuid[]      NOT NULL DEFAULT '{}',
  asignaciones_cerradas      text[]      NOT NULL DEFAULT '{}',
  confirmado_at              timestamptz,
  confirmado_por             uuid,
  confirmado_por_nombre      text,
  -- Cancelación
  motivo_cancelacion         text,
  cancelado_at               timestamptz,
  cancelado_por              uuid,
  cancelado_por_nombre       text
);

CREATE INDEX IF NOT EXISTS recuperos_vehiculo ON public.recuperos (vehiculo_id, created_at DESC);
CREATE INDEX IF NOT EXISTS recuperos_estado ON public.recuperos (estado, fecha_programada);

-- Agregadas después de la primera versión (por eso ALTER: el archivo se puede volver a correr).
--   obs_por_conductor: la observación de cada conductor al confirmar [{ "id", "nombre", "nota" }]
--   direccion/lat/lng_recupero: dónde se encontró el auto, si no fue donde se programó
ALTER TABLE public.recuperos
  ADD COLUMN IF NOT EXISTS obs_por_conductor  jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS direccion_recupero text,
  ADD COLUMN IF NOT EXISTS lat_recupero       double precision,
  ADD COLUMN IF NOT EXISTS lng_recupero       double precision;
-- Una programación genera a lo sumo un recupero vigente
CREATE UNIQUE INDEX IF NOT EXISTS recuperos_programacion_vigente
  ON public.recuperos (programacion_id) WHERE programacion_id IS NOT NULL AND estado <> 'cancelado';

ALTER TABLE public.recuperos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS recuperos_select ON public.recuperos;
CREATE POLICY recuperos_select ON public.recuperos
  FOR SELECT TO authenticated USING (true);
-- Se escribe solo con las funciones de abajo (SECURITY DEFINER no hace falta: las
-- funciones corren con el usuario, así que necesitan estas políticas).
DROP POLICY IF EXISTS recuperos_insert ON public.recuperos;
CREATE POLICY recuperos_insert ON public.recuperos
  FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS recuperos_update ON public.recuperos;
CREATE POLICY recuperos_update ON public.recuperos
  FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- Historial de reprogramaciones (una fila por cada cambio de fecha)
CREATE TABLE IF NOT EXISTS public.recuperos_reprogramaciones (
  id                  bigserial   PRIMARY KEY,
  recupero_id         uuid        NOT NULL REFERENCES public.recuperos(id) ON DELETE CASCADE,
  fecha_anterior      timestamptz NOT NULL,
  fecha_nueva         timestamptz NOT NULL,
  direccion_anterior  text,
  direccion_nueva     text,
  motivo              text        NOT NULL CHECK (length(trim(motivo)) > 0),
  created_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid        DEFAULT auth.uid(),
  usuario_nombre      text
);

CREATE INDEX IF NOT EXISTS recuperos_reprogramaciones_recupero
  ON public.recuperos_reprogramaciones (recupero_id, created_at);

ALTER TABLE public.recuperos_reprogramaciones ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS recuperos_reprogramaciones_select ON public.recuperos_reprogramaciones;
CREATE POLICY recuperos_reprogramaciones_select ON public.recuperos_reprogramaciones
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS recuperos_reprogramaciones_insert ON public.recuperos_reprogramaciones;
CREATE POLICY recuperos_reprogramaciones_insert ON public.recuperos_reprogramaciones
  FOR INSERT TO authenticated WITH CHECK (created_by = auth.uid());

-- La nota de recupero en la bitácora del vehículo también queda como su "última nota"
CREATE OR REPLACE FUNCTION trg_vehiculos_notas_ultima()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.origen IN ('app', 'recupero') THEN
    UPDATE vehiculos SET notas = NEW.nota
     WHERE id = NEW.vehiculo_id AND notas IS DISTINCT FROM NEW.nota;
  END IF;
  RETURN NULL;
END;
$$;

-- Nombre del usuario logueado (para dejarlo en el recupero)
CREATE OR REPLACE FUNCTION recupero_usuario_nombre()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce((SELECT full_name FROM user_profiles WHERE id = auth.uid()), 'Sistema')
$$;

-- ─────────────────────────────────────────────────────
-- 4. Enviar la programación: crea el recupero pendiente
-- ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.crear_recupero(p_programacion_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  p            programaciones_onboarding%ROWTYPE;
  v_id         uuid;
  v_fecha      timestamptz;
  v_conds      jsonb := '[]'::jsonb;
  v_usuario    text := recupero_usuario_nombre();
BEGIN
  SELECT * INTO p FROM programaciones_onboarding WHERE id = p_programacion_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La programación ya no existe.';
  END IF;
  IF p.vehiculo_entregar_id IS NULL THEN
    RAISE EXCEPTION 'La programación no tiene vehículo.';
  END IF;

  -- Ya se había creado (un envío anterior se cortó): solo se completa la programación
  SELECT id INTO v_id FROM recuperos
   WHERE programacion_id = p_programacion_id AND estado <> 'cancelado'
   LIMIT 1;
  IF v_id IS NOT NULL THEN
    UPDATE programaciones_onboarding
       SET estado = 'completado', fecha_asignacion_creada = coalesce(fecha_asignacion_creada, now())
     WHERE id = p_programacion_id AND estado IS DISTINCT FROM 'completado';
    RETURN v_id;
  END IF;

  IF EXISTS (SELECT 1 FROM recuperos WHERE vehiculo_id = p.vehiculo_entregar_id AND estado = 'pendiente') THEN
    RAISE EXCEPTION 'Este vehículo ya tiene un recupero pendiente en Asignaciones: reprogramalo o cancelalo ahí.';
  END IF;

  IF nullif(trim(coalesce(p.recupero_direccion, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Falta la ubicación del vehículo: editá la programación y elegí dónde está el auto.';
  END IF;

  -- Conductores del auto según la programación
  IF p.modalidad = 'turno' THEN
    IF p.conductor_diurno_id IS NOT NULL OR nullif(trim(coalesce(p.conductor_diurno_nombre, '')), '') IS NOT NULL THEN
      v_conds := v_conds || jsonb_build_array(jsonb_build_object(
        'id', p.conductor_diurno_id, 'nombre', trim(coalesce(p.conductor_diurno_nombre, '')), 'turno', 'diurno'));
    END IF;
    IF p.conductor_nocturno_id IS NOT NULL OR nullif(trim(coalesce(p.conductor_nocturno_nombre, '')), '') IS NOT NULL THEN
      v_conds := v_conds || jsonb_build_array(jsonb_build_object(
        'id', p.conductor_nocturno_id, 'nombre', trim(coalesce(p.conductor_nocturno_nombre, '')), 'turno', 'nocturno'));
    END IF;
  ELSIF p.conductor_id IS NOT NULL OR nullif(trim(coalesce(p.conductor_nombre, '')), '') IS NOT NULL THEN
    v_conds := jsonb_build_array(jsonb_build_object(
      'id', p.conductor_id, 'nombre', trim(coalesce(p.conductor_nombre, '')), 'turno', 'cargo'));
  END IF;

  -- Fecha y hora de la cita, en hora Argentina
  IF p.fecha_cita IS NULL THEN
    v_fecha := now();
  ELSE
    v_fecha := (
      p.fecha_cita::date
      + coalesce(nullif(trim(coalesce(p.hora_cita::text, '')), '')::time, time '10:00')
    ) AT TIME ZONE 'America/Argentina/Buenos_Aires';
  END IF;

  INSERT INTO recuperos (
    programacion_id, vehiculo_id, sede_id, conductores,
    fecha_programada, fecha_programada_original,
    direccion, lat, lng, observaciones,
    programado_por, created_by_name
  ) VALUES (
    p.id, p.vehiculo_entregar_id, p.sede_id, v_conds,
    v_fecha, v_fecha,
    trim(p.recupero_direccion), p.recupero_lat, p.recupero_lng, nullif(trim(coalesce(p.observaciones, '')), ''),
    coalesce(p.created_by_name, v_usuario), v_usuario
  )
  RETURNING id INTO v_id;

  UPDATE programaciones_onboarding
     SET estado = 'completado', fecha_asignacion_creada = now()
   WHERE id = p.id;

  RETURN v_id;
END;
$$;

-- ─────────────────────────────────────────────────────
-- 5. Reprogramar: mismo recupero, otra fecha (y opcionalmente otra ubicación)
-- ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.reprogramar_recupero(
  p_recupero_id uuid,
  p_fecha_nueva timestamptz,
  p_motivo      text,
  p_direccion   text DEFAULT NULL,
  p_lat         double precision DEFAULT NULL,
  p_lng         double precision DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  r          recuperos%ROWTYPE;
  v_dir      text := nullif(trim(coalesce(p_direccion, '')), '');
BEGIN
  SELECT * INTO r FROM recuperos WHERE id = p_recupero_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El recupero ya no existe.';
  END IF;
  IF r.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'El recupero ya no está pendiente (está %).', r.estado;
  END IF;
  IF nullif(trim(coalesce(p_motivo, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Falta el motivo de la reprogramación.';
  END IF;
  IF p_fecha_nueva IS NULL THEN
    RAISE EXCEPTION 'Falta la nueva fecha.';
  END IF;

  INSERT INTO recuperos_reprogramaciones (
    recupero_id, fecha_anterior, fecha_nueva, direccion_anterior, direccion_nueva,
    motivo, created_by, usuario_nombre
  ) VALUES (
    r.id, r.fecha_programada, p_fecha_nueva, r.direccion,
    CASE WHEN v_dir IS NOT NULL AND v_dir IS DISTINCT FROM r.direccion THEN v_dir END,
    trim(p_motivo), auth.uid(), recupero_usuario_nombre()
  );

  UPDATE recuperos
     SET fecha_programada = p_fecha_nueva,
         direccion = coalesce(v_dir, direccion),
         lat = CASE WHEN v_dir IS NOT NULL THEN p_lat ELSE lat END,
         lng = CASE WHEN v_dir IS NOT NULL THEN p_lng ELSE lng END
   WHERE id = r.id;
END;
$$;

-- ─────────────────────────────────────────────────────
-- 6. Cancelar: con motivo, no cambia nada más
-- ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.cancelar_recupero(p_recupero_id uuid, p_motivo text)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  r recuperos%ROWTYPE;
BEGIN
  SELECT * INTO r FROM recuperos WHERE id = p_recupero_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El recupero ya no existe.';
  END IF;
  IF r.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'El recupero ya no está pendiente (está %).', r.estado;
  END IF;
  IF nullif(trim(coalesce(p_motivo, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Falta el motivo de la cancelación.';
  END IF;

  UPDATE recuperos
     SET estado = 'cancelado',
         motivo_cancelacion = trim(p_motivo),
         cancelado_at = now(),
         cancelado_por = auth.uid(),
         cancelado_por_nombre = recupero_usuario_nombre()
   WHERE id = r.id;
END;
$$;

-- ─────────────────────────────────────────────────────
-- 7. Confirmar: todo en una transacción (o se hace todo, o nada)
-- ─────────────────────────────────────────────────────
-- Primera versión: una sola observación para todos los conductores. Se reemplaza.
DROP FUNCTION IF EXISTS public.confirmar_recupero(uuid, uuid, text, text, text, uuid[], timestamptz);

-- p_notas: una observación por conductor, solo los tildados: [{ "conductor_id", "nota" }]
-- p_direccion/p_lat/p_lng: dónde se encontró el auto (NULL = donde estaba programado)
CREATE OR REPLACE FUNCTION public.confirmar_recupero(
  p_recupero_id     uuid,
  p_responsable_id  uuid,
  p_estado_codigo   text,
  p_obs_vehiculo    text,
  p_notas           jsonb,
  p_fecha           timestamptz DEFAULT NULL,
  p_direccion       text DEFAULT NULL,
  p_lat             double precision DEFAULT NULL,
  p_lng             double precision DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  r              recuperos%ROWTYPE;
  v_fecha        timestamptz := coalesce(p_fecha, now());
  v_dia          text;
  v_usuario      text := recupero_usuario_nombre();
  v_responsable  text;
  v_estado_id    uuid;
  v_patente      text;
  v_obs_veh      text := nullif(trim(coalesce(p_obs_vehiculo, '')), '');
  v_direccion    text := nullif(trim(coalesce(p_direccion, '')), '');
  v_validos      uuid[];
  v_conds        uuid[] := '{}';
  v_notas        jsonb := '[]'::jsonb;
  v_resumen      text;
  v_cerradas     text[] := '{}';
  v_cerrados     uuid[] := '{}';
  v_programadas  text[] := '{}';
  n              record;
  a              record;
BEGIN
  SELECT * INTO r FROM recuperos WHERE id = p_recupero_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El recupero ya no existe.';
  END IF;
  IF r.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'El recupero ya no está pendiente (está %).', r.estado;
  END IF;
  IF v_fecha > now() + interval '5 minutes' THEN
    RAISE EXCEPTION 'La fecha del recupero no puede ser futura.';
  END IF;

  SELECT nombre INTO v_responsable FROM recuperos_responsables
   WHERE user_id = p_responsable_id AND activo;
  IF v_responsable IS NULL THEN
    RAISE EXCEPTION 'Elegí quién fue el responsable del recupero.';
  END IF;

  SELECT id INTO v_estado_id FROM vehiculos_estados WHERE codigo = p_estado_codigo;
  IF v_estado_id IS NULL THEN
    RAISE EXCEPTION 'El estado del vehículo "%" no existe.', p_estado_codigo;
  END IF;
  IF p_estado_codigo <> 'PKG_ON_BASE' AND v_obs_veh IS NULL THEN
    RAISE EXCEPTION 'Si el vehículo no queda en PKG ON, contá en la observación del vehículo por qué.';
  END IF;

  -- Observaciones por conductor: cada uno tiene que ser del recupero y tener su nota
  SELECT coalesce(array_agg(DISTINCT (c->>'id')::uuid), '{}') INTO v_validos
    FROM jsonb_array_elements(r.conductores) c
   WHERE nullif(c->>'id', '') IS NOT NULL;

  FOR n IN
    SELECT (x->>'conductor_id')::uuid AS id,
           nullif(trim(coalesce(x->>'nota', '')), '') AS nota,
           (SELECT c->>'nombre' FROM jsonb_array_elements(r.conductores) c
             WHERE c->>'id' = x->>'conductor_id' LIMIT 1) AS nombre
      FROM jsonb_array_elements(coalesce(p_notas, '[]'::jsonb)) x
  LOOP
    IF n.id IS NULL OR NOT (n.id = ANY (v_validos)) THEN
      RAISE EXCEPTION 'Alguno de los conductores elegidos no es de este recupero.';
    END IF;
    IF n.id = ANY (v_conds) THEN
      CONTINUE;
    END IF;
    IF n.nota IS NULL THEN
      RAISE EXCEPTION 'Falta la observación de %.', coalesce(n.nombre, 'un conductor');
    END IF;
    v_conds := v_conds || n.id;
    v_notas := v_notas || jsonb_build_object('id', n.id, 'nombre', n.nombre, 'nota', n.nota);
  END LOOP;

  IF array_length(v_validos, 1) IS NOT NULL AND array_length(v_conds, 1) IS NULL THEN
    RAISE EXCEPTION 'Elegí al menos un conductor para dejarle la observación.';
  END IF;

  SELECT patente INTO v_patente FROM vehiculos WHERE id = r.vehiculo_id;
  v_dia := to_char(v_fecha AT TIME ZONE 'America/Argentina/Buenos_Aires', 'DD/MM/YYYY');

  -- 1. Cerrar la asignación activa del auto (nadie tiene el vehículo)
  FOR a IN
    SELECT id, codigo, notas FROM asignaciones
     WHERE vehiculo_id = r.vehiculo_id AND estado IN ('activa', 'activo')
     FOR UPDATE
  LOOP
    WITH cerrados AS (
      UPDATE asignaciones_conductores
         SET estado = 'completado', fecha_fin = v_fecha
       WHERE asignacion_id = a.id AND estado IN ('asignado', 'activo')
      RETURNING conductor_id
    )
    SELECT v_cerrados || coalesce(array_agg(conductor_id) FILTER (WHERE conductor_id IS NOT NULL), '{}')
      INTO v_cerrados FROM cerrados;

    UPDATE asignaciones
       SET estado = 'finalizada',
           fecha_fin = v_fecha,
           notas = concat_ws(E'\n', nullif(a.notas, ''),
                   format('[RECUPERO %s] Vehículo recuperado por Toshify (responsable: %s).', v_dia, v_responsable)),
           updated_by = v_usuario
     WHERE id = a.id;
    v_cerradas := v_cerradas || coalesce(a.codigo, a.id::text);
  END LOOP;

  -- 2. Estado del vehículo (el trigger de vehiculos_estado_historial guarda el motivo).
  --    Si todavía no se corrió sql/vehiculos_estado_historial.sql, va sin motivo.
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'vehiculos'
                AND column_name = 'motivo_cambio_estado') THEN
    EXECUTE 'UPDATE vehiculos SET estado_id = $1, motivo_cambio_estado = $2 WHERE id = $3'
      USING v_estado_id,
            concat_ws(' · ', format('Recupero del vehículo (responsable: %s)', v_responsable), v_obs_veh),
            r.vehiculo_id;
  ELSE
    UPDATE vehiculos SET estado_id = v_estado_id WHERE id = r.vehiculo_id;
  END IF;

  -- 3. Bitácora del vehículo: siempre queda la nota del recupero, con o sin observación
  INSERT INTO vehiculos_notas (vehiculo_id, nota, created_by, origen)
  VALUES (r.vehiculo_id,
          CASE WHEN v_obs_veh IS NULL
               THEN format('Recupero de vehículo %s (responsable: %s). Sin observaciones.', v_dia, v_responsable)
               ELSE format('Recupero de vehículo %s (responsable: %s): %s', v_dia, v_responsable, v_obs_veh)
          END,
          auth.uid(), 'recupero');

  -- 4. Bitácora de seguimiento: a cada conductor tildado, su propia observación
  FOR n IN SELECT (x->>'id')::uuid AS id, x->>'nota' AS nota FROM jsonb_array_elements(v_notas) x LOOP
    INSERT INTO conductores_notas_cobranza (conductor_id, nota, created_by, origen)
    VALUES (n.id,
            format('Recupero del vehículo %s el %s (responsable: %s): %s',
                   coalesce(v_patente, ''), v_dia, v_responsable, n.nota),
            auth.uid(), 'recupero');
  END LOOP;

  -- Texto para el reporte: "Nombre: nota", una por línea
  SELECT string_agg(format('%s: %s', coalesce(x->>'nombre', 'Conductor'), x->>'nota'), E'\n')
    INTO v_resumen FROM jsonb_array_elements(v_notas) x;

  -- 5. El recupero queda completado
  UPDATE recuperos
     SET estado = 'completado',
         fecha_recupero = v_fecha,
         responsable_id = p_responsable_id,
         responsable_nombre = v_responsable,
         estado_vehiculo_codigo = p_estado_codigo,
         obs_vehiculo = v_obs_veh,
         obs_conductores = v_resumen,
         obs_por_conductor = v_notas,
         conductores_con_nota = v_conds,
         direccion_recupero = coalesce(v_direccion, r.direccion),
         lat_recupero = CASE WHEN v_direccion IS NULL THEN r.lat ELSE p_lat END,
         lng_recupero = CASE WHEN v_direccion IS NULL THEN r.lng ELSE p_lng END,
         asignaciones_cerradas = v_cerradas,
         confirmado_at = now(),
         confirmado_por = auth.uid(),
         confirmado_por_nombre = v_usuario
   WHERE id = r.id;

  -- Asignaciones programadas a futuro del auto: no se tocan, se avisan
  SELECT coalesce(array_agg(coalesce(codigo, id::text)), '{}') INTO v_programadas
    FROM asignaciones WHERE vehiculo_id = r.vehiculo_id AND estado = 'programado';

  RETURN jsonb_build_object(
    'patente', v_patente,
    'cerradas', to_jsonb(v_cerradas),
    'conductores_cerrados', to_jsonb(v_cerrados),
    'programadas', to_jsonb(v_programadas)
  );
END;
$$;

-- ─────────────────────────────────────────────────────
-- 8. Cambiar el responsable después de confirmar
-- ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.cambiar_responsable_recupero(p_recupero_id uuid, p_responsable_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_nombre text;
BEGIN
  SELECT nombre INTO v_nombre FROM recuperos_responsables WHERE user_id = p_responsable_id AND activo;
  IF v_nombre IS NULL THEN
    RAISE EXCEPTION 'Ese responsable no está en la lista.';
  END IF;
  UPDATE recuperos
     SET responsable_id = p_responsable_id, responsable_nombre = v_nombre
   WHERE id = p_recupero_id AND estado = 'completado';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Solo se puede cambiar el responsable de un recupero confirmado.';
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.crear_recupero(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reprogramar_recupero(uuid, timestamptz, text, text, double precision, double precision) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancelar_recupero(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.confirmar_recupero(uuid, uuid, text, text, jsonb, timestamptz, text, double precision, double precision) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cambiar_responsable_recupero(uuid, uuid) TO authenticated;

-- ─────────────────────────────────────────────────────
-- 9. Reporte: un recupero por fila
-- ─────────────────────────────────────────────────────
CREATE OR REPLACE VIEW public.v_recuperos
WITH (security_invoker = true) AS
SELECT
  r.id,
  v.patente,
  r.estado,
  (SELECT string_agg(c->>'nombre', ', ') FROM jsonb_array_elements(r.conductores) c) AS conductores,
  r.direccion,
  r.created_at                AS programado_el,
  r.programado_por,
  r.fecha_programada_original,
  r.fecha_programada,
  (SELECT count(*) FROM recuperos_reprogramaciones x WHERE x.recupero_id = r.id) AS reprogramaciones,
  r.fecha_recupero,
  round((extract(epoch FROM (r.fecha_recupero - r.created_at)) / 86400.0)::numeric, 1) AS dias_hasta_recuperar,
  r.responsable_nombre,
  r.estado_vehiculo_codigo,
  r.obs_vehiculo,
  r.obs_conductores,
  r.motivo_cancelacion,
  r.sede_id,
  r.direccion_recupero
FROM recuperos r
JOIN vehiculos v ON v.id = r.vehiculo_id;

GRANT SELECT ON public.v_recuperos TO authenticated;

COMMIT;

-- Revisar que los responsables sean las personas correctas:
SELECT user_id, nombre, activo FROM public.recuperos_responsables ORDER BY nombre;
