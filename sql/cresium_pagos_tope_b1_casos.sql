-- =====================================================
-- Tope semanal B1: arreglo de las transferencias ya cargadas (revisado el 01/12/2026)
-- =====================================================
-- Correr DESPUÉS de sql/cresium_pagos_tope_b1.sql.
--
-- Transferencias cargadas como "Transferencia bancaria - B1" desde el 26/11, revisadas una
-- por una contra el tope de su semana (días con turno dentro del período B1 × $15.000,
-- menos el efectivo B1 y las transferencias anteriores de esa semana):
--
--   MARTIN SEBASTIAN MARTINEZ   01/12  $380.115  semana 30/11-06/12, 7 días = $105.000
--     → $105.000 "Transferencia bancaria - B1" + $275.115 "Transferencia bancaria"
--   GUILLERMO B. TORRES GRAMAJO 26/11  $15.000   entra entera
--   GUILLERMO B. TORRES GRAMAJO 28/11  $30.000   entra entera
--   JUAN MANUEL PRUEBA (Pruebas) 26/11 $10.000   entra entera
--
-- El saldo de Martín no cambia (sigue sumando los $380.115): solo se separa la línea.
-- Idempotente: si ya se corrió, no cambia nada.

BEGIN;

SELECT public.cresium_dividir_pago_b1('5db5c508-f1da-46b3-9543-da88988e7e5e', 105000);

-- Las que entran enteras: se anota que cuentan enteras para B1
UPDATE public.cresium_movimientos
SET pago_monto_b1 = importe
WHERE pago_monto_b1 IS NULL
  AND id IN (
    '2b1e3104-6b88-4edf-b496-ded8240c404e',
    '6320bdaa-0a0b-4913-86ec-2f2efb669f89',
    '78250710-33ec-4ae1-ad6f-5596ddf9f5e2'
  );

COMMIT;

-- Verificación: Martín con dos líneas ($105.000 B1 + $275.115) y las otras enteras
SELECT m.fecha, m.importe, m.pago_monto_b1,
       a.concepto AS linea_b1, a.monto AS monto_b1,
       r.concepto AS linea_resto, r.monto AS monto_resto
FROM public.cresium_movimientos m
LEFT JOIN public.abonos_conductores a ON a.id = m.pago_abono_id
LEFT JOIN public.abonos_conductores r ON r.id = m.pago_abono_resto_id
WHERE m.id IN (
  '5db5c508-f1da-46b3-9543-da88988e7e5e',
  '2b1e3104-6b88-4edf-b496-ded8240c404e',
  '6320bdaa-0a0b-4913-86ec-2f2efb669f89',
  '78250710-33ec-4ae1-ad6f-5596ddf9f5e2'
)
ORDER BY m.fecha;
