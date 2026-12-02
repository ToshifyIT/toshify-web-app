-- =====================================================
-- Tope semanal B1: transferencias que cargó el servidor viejo después del primer arreglo
-- (revisado el 02/12/2026)
-- =====================================================
-- Hasta que se sube el código nuevo, el servidor sigue cargando las transferencias B1
-- enteras. Estas dos entraron después de sql/cresium_pagos_tope_b1_casos.sql:
--
--   JULIO DIEGO GIMENEZ   01/12  $135.777,70  semana 30/11-06/12, 7 días = $105.000, nada antes
--     → $105.000 "Transferencia bancaria - B1" + $30.777,70 "Transferencia bancaria"
--   BARBARA EMILIA MOREL  02/12  $77.575      semana 30/11-06/12, 7 días = $105.000, nada antes
--     → entra entera
--
-- Los saldos no cambian: solo se separa la línea. Idempotente.

BEGIN;

SELECT public.cresium_dividir_pago_b1('25e5bfb7-b59c-4919-b5ea-e1057f38fb74', 105000);

UPDATE public.cresium_movimientos
SET pago_monto_b1 = importe
WHERE pago_monto_b1 IS NULL
  AND id = 'a5c03e07-945f-42c2-96d6-cf3614cbce8c';

COMMIT;

-- Verificación
SELECT m.fecha, m.importe, m.pago_monto_b1,
       a.concepto AS linea_b1, a.monto AS monto_b1,
       r.concepto AS linea_resto, r.monto AS monto_resto
FROM public.cresium_movimientos m
LEFT JOIN public.abonos_conductores a ON a.id = m.pago_abono_id
LEFT JOIN public.abonos_conductores r ON r.id = m.pago_abono_resto_id
WHERE m.id IN ('25e5bfb7-b59c-4919-b5ea-e1057f38fb74', 'a5c03e07-945f-42c2-96d6-cf3614cbce8c')
ORDER BY m.fecha;

-- Para revisar si entraron más B1 enteras antes de subir el código (tiene que dar vacío):
-- SELECT m.id, m.fecha, m.importe FROM public.cresium_movimientos m
-- JOIN public.abonos_conductores a ON a.id = m.pago_abono_id
-- WHERE m.pago_monto_b1 IS NULL AND a.concepto = 'Transferencia bancaria - B1';
