-- =====================================================
-- DiDi por día: km con viaje, horas con pasajero y patente (2026-12-01)
-- =====================================================
-- Salen de la sección «Viajes» de DiDi Fleet (un registro por viaje). El robot
-- (sync_didi_diario.py) suma, por conductor y día, los viajes FINALIZADOS (con hora de fin):
--   km_con_viaje     suma de la distancia origen -> destino del viaje (la que calcula DiDi para
--                    el pedido, no la medida por GPS)
--   horas_con_viaje  suma de la duración de los viajes (tasa de ocupación = horas_con_viaje /
--                    horas_en_linea, como en Cabify)
--   patente          la patente con la que hizo más viajes ese día
-- DiDi no da km sin viaje ni km conectado.
--
-- Idempotente: se puede correr de nuevo.

BEGIN;

ALTER TABLE didi_historico ADD COLUMN IF NOT EXISTS km_con_viaje NUMERIC(10, 1);
ALTER TABLE didi_historico ADD COLUMN IF NOT EXISTS horas_con_viaje NUMERIC(8, 2);
ALTER TABLE didi_historico ADD COLUMN IF NOT EXISTS patente TEXT;

COMMIT;

-- Que la API de Supabase (PostgREST) vea las columnas nuevas sin reiniciar
NOTIFY pgrst, 'reload schema';
