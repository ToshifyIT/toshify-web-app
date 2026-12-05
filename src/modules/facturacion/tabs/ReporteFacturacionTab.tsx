
/* eslint-disable @typescript-eslint/no-unused-vars */
import { useState, useEffect, useMemo, useRef, Fragment } from 'react'
import { useColumnasParejas } from '../../../hooks/useColumnasParejas'
import { supabase } from '../../../lib/supabase'
import { Alerta, avisar } from '../../../components/ui/alertas'
import { formatNombreCompleto } from '../../../utils/conductorUtils'
import { showError, showInfo, showSuccess, showWarning } from '../../../utils/toast'
import { tieneGncEnFecha, type GncHistorialEntry } from '../../../utils/gncHistorial'
import { evaluarCierre, timestampCierre, descuentoCierre, CIERRE_DEFAULTS, type ParamsCierre } from '../utils/cierreAsignacion'
import { construirSaldosAnteriores } from '../utils/saldoAnterior'
import { cargarSaldosAlCierre, cargarPagosManualesSemana, cargarOtrosMovimientosSemana, type OtrosMovimientosSemana, type PagosManualesSemana } from '../utils/saldoAlCierre'
import { acumularCuentaCabify, elegirCuentaCabify, type CuentasCabifyPorConductor } from '../utils/cuentaCabify'
import { cargarDesgloseFraccionamiento } from '../../../utils/aportesFraccionados'
import { cargarReglaToshipass, diasTrabajadosToshipass, cargarDevolucionesCambioTarifaEnPeriodo, CODIGO_TOSHIPASS, CODIGO_DEVOLUCION_GARANTIA, DESCRIPCION_DEVOLUCION_GARANTIA } from '../utils/toshipass'
import { cargarDiasDescuentoReferido, descripcionDescuentoReferido, DESCUENTO_REFERIDO_PORCENTAJE, esLineaDescuentoReferido } from '../utils/descuentoReferido'
import {
  cargarPromocionesSemana, descuentoPromoAlquiler, descuentoPromoToshipass, leerCalculoPromocion,
  esPagoPromocionB1, lineasPromocionConductor, REFERENCIA_PROMOCION, textoLineaB1Informativa, textoLineaPagoB1,
  textoLineaPromocion,
} from '../utils/promocionesFacturacion'
import type { DiaPromocion, LineaPromocion, PagoDiarioB1 } from '../utils/promocionesFacturacion'
import { cruzarPagosDidi, leerExcelDidi, palabrasNombreDidi, type CandidatoDidi, type MetodoCruceDidi, type NoCruzadoDidi } from '../utils/pagosDidi'
import { leerCorreoDidi } from '../utils/correoDidi'
import { etiquetaIvaLinea, ivaDeLinea, montoBruto, montoNeto } from '../../../utils/facturacionIva'
import { esFacturaA } from '../utils/tipoFactura'
import {
  Users,
  DollarSign,
  TrendingUp,
  TrendingDown,
  // Calendar,
  ChevronLeft,
  ChevronRight,
  Eye,
  X,
  Download,
  FileText,
  Loader2,
  // FileSpreadsheet,
  AlertCircle,
  AlertTriangle,
  Calculator,
  Edit2,
  Play,
  Banknote,
  Upload,
  Lock,
  Unlock,
  Info,
  Target,
  Zap,
  ZapOff,
  Ticket,
  Tag,
  RefreshCw,
} from 'lucide-react'
import { type ColumnDef, type Table } from '@tanstack/react-table'
import { DataTable } from '../../../components/ui/DataTable'
import { LoadingOverlay } from '../../../components/ui/LoadingOverlay'
import { AdaptiveTooltip } from '../../../components/ui/AdaptiveTooltip'
import { useAuth } from '../../../contexts/AuthContext'
import { usePermissions } from '../../../contexts/PermissionsContext'
import { useSede } from '../../../contexts/SedeContext'
import { formatCurrency, formatDate } from '../../../types/facturacion.types'
import { normalizeDni, normalizePatente, normalizeCuit } from '../../../utils/normalizeDocuments'
import { aplicarMovimientoSaldo, insertControlSaldo } from '../../../services/controlSaldosService'
import { syncKardexForPeriodo } from '../../../services/controlGarantiasService'
import {
  camposLockLiberado,
  lockVencidoAntesDe,
  lockHuerfano,
  lockVigente,
  minutosDesde,
  nuevoLockToken,
} from '../utils/periodoLock'
import { recalcGarantiasForConductors, recalcGarantiasForPeriodo } from '../../../services/garantiasService'
import { format, startOfWeek, endOfWeek, addWeeks, subWeeks, parseISO, startOfDay, differenceInCalendarDays, getISOWeek, getISOWeekYear } from 'date-fns'
import { es } from 'date-fns/locale'
import { useSearchParams } from 'react-router-dom'
import { RITPreviewTable, type RITPreviewRow } from '../components/RITPreviewTable'
import { DiscrepancyBadge } from '../../../components/ui/DiscrepancyBadge'
import logoToshifyUrl from '../../../assets/logo-toshify.png'
import { PatenteBadge } from '../../../components/ui/PatenteBadge'
import { LicenciaBadge } from '../../../components/ui/LicenciaBadge'
import { AppBadges } from '../../../components/ui/AppBadges'
import { TurnoBadge } from '../../../components/ui/TurnoBadge'
import { formatFecha, formatFechaHora } from '../../../utils/format'




// Pre-cargar logo como base64 para jsPDF (mejor calidad que URL directo)
let logoBase64: string | null = null
let logoAspectRatio = 3
const _logoPreload = new Image()
_logoPreload.src = logoToshifyUrl
_logoPreload.onload = () => {
  // A 600 px de ancho alcanza para el PDF (a resolución completa cada PDF pesaba ~80 MB)
  const escala = Math.min(1, 600 / (_logoPreload.naturalWidth || 600))
  const c = document.createElement('canvas')
  c.width = Math.round(_logoPreload.naturalWidth * escala)
  c.height = Math.round(_logoPreload.naturalHeight * escala)
  logoAspectRatio = c.width / c.height
  const ctx = c.getContext('2d')!
  ctx.drawImage(_logoPreload, 0, 0, c.width, c.height)
  logoBase64 = c.toDataURL('image/png')
}
import { FacturacionPreviewTable, type FacturacionPreviewRow, type ConceptoPendiente, type ConceptoNomina } from '../components/FacturacionPreviewTable'
import { CabifyPreviewTable, type CabifyPreviewRow } from '../components/CabifyPreviewTable'
import {
  ajustarNegativoCabify,
  armarEnvioSemanaCabify,
  contratoCabify,
  descargarExcelHojaCabify,
  enviarSemanaHojaCabify,
  estadoHojaCabify,
  leerPagosHojaCabify,
  montosCabifySemanaCerrada,
} from '../utils/hojaCabify'
import type { EstadoHojaCabify, GrupoHojaCabify } from '../utils/hojaCabify'
import { EmptyState } from '../../../components/ui/EstadosVista'
import { Spinner } from '../../../components/ui/LoadingOverlay'

import { hoyART } from '../../../utils/fechaArgentina'
import { rangoSemanaISOFechas, semanaISO, semanasDelAnio } from '../../../utils/semanaISO'
import { cargarAppsPagoSemana, type AppsPago } from '../../../services/appsPagoService'
import { quitarDiasPromocion } from '../../../utils/conceptoLabels'
import { clasePagoConductor, diaMesPago } from '../../../utils/textoPagoConductor'
import { ExcelColumnFilter } from '../../../components/ui/DataTable/ExcelColumnFilter'
// Promociones y descuentos de la semana de un conductor (columna "Promos/Desc."):
// descuento del referido (5% primera semana) y las promociones con código (PRM...),
// incluidos los pagos diarios de licencia B1. Factura guardada: sale de sus líneas;
// Vista Previa: de lo que calculó la vista previa.
const PREFIJO_DESCUENTO_REFERIDO = 'Descuento 5% primera semana'
function promosDescuentosDe(f: FacturacionConductor): { etiqueta: string; monto: number }[] {
  const items: { etiqueta: string; monto: number }[] = []
  const detalles = (f as { _detalles?: any[] })._detalles || []
  if (detalles.length > 0) {
    for (const d of detalles) {
      const monto = Math.abs(Number(d.total) || 0)
      if (monto <= 0) continue
      if (d.referencia_tipo === REFERENCIA_PROMOCION) {
        items.push({ etiqueta: textoLineaPromocion(d.concepto_codigo || '', d.concepto_descripcion || 'Promoción'), monto })
      } else if (String(d.concepto_descripcion || '').startsWith(PREFIJO_DESCUENTO_REFERIDO)) {
        items.push({ etiqueta: `Referido · ${d.concepto_descripcion}`, monto })
      }
    }
    return items
  }
  if ((f.monto_descuento_referido || 0) > 0) {
    items.push({ etiqueta: `Referido · ${descripcionDescuentoReferido(f.dias_descuento_referido || 0)}`, monto: f.monto_descuento_referido! })
  }
  for (const l of f.promo_lineas || []) {
    if (l.monto > 0) items.push({ etiqueta: textoLineaPromocion(l.codigo, l.descripcion), monto: l.monto })
  }
  return items
}

// Helper: parsear importe de multas_historico (formato argentino "$119.776,50" o US "$59,888.25")
function parseImporteMulta(val: string): number {
  let s = val.replace(/[$\s]/g, '')
  const lastDot = s.lastIndexOf('.')
  const lastComma = s.lastIndexOf(',')
  if (lastComma > lastDot) {
    // Formato argentino: puntos = miles, coma = decimal → "$119.776,50" → 119776.50
    s = s.replace(/\./g, '').replace(',', '.')
  } else {
    // Formato US: comas = miles, punto = decimal → "$59,888.25" → 59888.25
    s = s.replace(/,/g, '')
  }
  return parseFloat(s) || 0
}

// Helper: extraer fecha (yyyy-MM-dd) en timezone Argentina desde un timestamp
const ARG_TZ = 'America/Argentina/Buenos_Aires'
const argDateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: ARG_TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
function toArgDate(timestamp: string | null | undefined): string {
  if (!timestamp) return '-'
  // Strings date-only (YYYY-MM-DD) no tienen timezone: new Date('2026-03-28') los interpreta
  // como UTC midnight y al convertir a Argentina (UTC-3) genera '2026-03-27' (un día antes).
  // Devolverlos tal cual evita el desfase.
  if (/^\d{4}-\d{2}-\d{2}$/.test(timestamp)) return timestamp
  return argDateFmt.format(new Date(timestamp))
}
// Helper: extraer hora (0-23) en timezone Argentina desde un timestamp
const argHourFmt = new Intl.DateTimeFormat('en-US', { timeZone: ARG_TZ, hour: 'numeric', hour12: false })
function getArgHour(timestamp: string): number {
  return parseInt(argHourFmt.format(new Date(timestamp)))
}
// Helper: formatear hora HH:MM en timezone Argentina
const argTimeFmt = new Intl.DateTimeFormat('es-AR', { timeZone: ARG_TZ, hour: '2-digit', minute: '2-digit', hour12: false })
function toArgTime(timestamp: string): string {
  return argTimeFmt.format(new Date(timestamp))
}
// Reformatea "YYYY-MM-DD" a "DD/MM/YYYY" sin pasar por new Date() (evita doble shift de timezone)
function displayArgDate(d: string | null | undefined): string {
  if (!d || d === '-') return '-'
  const parts = d.split('-')
  if (parts.length !== 3) return d
  return `${parts[2]}/${parts[1]}/${parts[0]}`
}

// tieneGncEnFecha / GncHistorialEntry se movieron sin cambios a
// src/utils/gncHistorial.ts para poder reusarlos desde Asignaciones.

// Modalidad de cada codigo de alquiler. Antes esto era un ternario que solo
// contemplaba P001 y P013: TODO el resto caia en 'A Cargo', asi que P021
// (Turno Diurno tarifa nueva) se mostraba como "A Cargo".
const MODALIDAD_POR_CODIGO_ALQUILER: Record<string, string> = {
  P001: 'Turno Diurno',           P021: 'Turno Diurno',
  P013: 'Turno Nocturno',         P023: 'Turno Nocturno',
  P002: 'A Cargo',                P022: 'A Cargo',
  P014: 'Turno Diurno Sin GNC',   P024: 'Turno Diurno Sin GNC',
  P015: 'Turno Nocturno Sin GNC', P025: 'Turno Nocturno Sin GNC',
  P016: 'A Cargo Sin GNC',        P026: 'A Cargo Sin GNC',
}

/** Sufijo "(Tarifa Nueva)" / "(Tarifa Antigua)" -> "(Tarifa OCT-26)".
 *  El periodo sale de la descripcion del concepto en conceptos_nomina, no del
 *  texto guardado en facturacion_detalle: asi las semanas ya calculadas tambien
 *  muestran el periodo, sin necesidad de recalcular. Si el concepto no tiene
 *  periodo parseable, se deja la descripcion tal cual. */
function descripcionConPeriodo(desc: string, codigo: string, periodos: Map<string, string>): string {
  const periodo = periodos.get(codigo || '')
  if (!periodo) return desc || ''
  const base = (desc || '').replace(/\s*\((?:Tarifa\s+)?(?:Nueva|Antigua)\)\s*$/i, '').trim()
  return `${base} (Tarifa ${periodo})`
}

// P003 (Garantia): la descripcion almacenada arrastra el numero de cuota
// ("Cuota de Garantia 2", "Cuota de Garantia 2 de 4"). En Reportes/Facturacion se
// muestra solo el label base, igual que en el Portal del conductor (PortalPage.tsx).
// El numero de cuota sigue disponible en facturacion_conductores.cuota_garantia_numero.
// "Garantia completada" no termina en numero, por lo que se preserva intacto.
function descripcionSinNumeroCuota(desc: string, codigo: string | null | undefined): string {
  if (codigo !== 'P003') return desc || ''
  return (desc || '').replace(/\s+\d+(?:\s+de\s+\d+)?\s*$/i, '').trim()
}

/**
 * Filas de asignaciones_conductores que cuentan para facturar (filtro PostgREST).
 * Una fila cancelada SIN fecha de inicio es un conductor que nunca arrancó en esa asignación
 * (por ejemplo, se canceló el cambio de turno o de auto): no cuenta días. Antes tomaba la
 * fecha de inicio de la asignación y se le cobraba un día que no manejó (caso S47/2026,
 * AG304XD). Las canceladas con fecha de inicio (uso viejo, ene-mar 2026) siguen contando.
 */
const FILTRO_FILAS_CONDUCTOR_QUE_CUENTAN =
  'estado.in.(asignado,activo,activa,finalizado,finalizada,completado),' +
  'and(estado.in.(cancelado,cancelada),fecha_inicio.not.is.null)'

/**
 * Misma regla que el conteo de días: una asignación programada todavía no empezó, y una
 * finalizada o cancelada sin fecha de fin es un registro huérfano. Ninguna de las dos cuenta.
 */
function asignacionCuentaParaSemana(asig: { estado?: string | null; fecha_fin?: string | null }): boolean {
  const estado = (asig.estado || '').toLowerCase()
  if (['programado', 'programada'].includes(estado)) return false
  if (['finalizada', 'cancelada', 'finalizado', 'cancelado'].includes(estado) && !asig.fecha_fin) return false
  return true
}

/** Lo calculado de un conductor: la fila de facturacion_conductores y sus líneas. */
interface PendienteGuardar {
  nombre: string
  fila: { conductor_id: string } & Record<string, unknown>
  detalles: any[]
  ticketIds: string[]
  excesoIds: string[]
  cobroIds: string[]
}

/** Cuota semanal de garantía si no hay precio configurado. */
const GARANTIA_CUOTA_SEMANAL_DEFAULT = 50000

/**
 * Cuota semanal de garantía (P003). Usa el "Total por semana" configurado en Conceptos
 * (con IVA, si tuviera), igual que el Toshipass. Si no hay total semanal, precio diario × 7.
 * Antes el respaldo era 7143 × 7 = $50.001 y la Vista Previa podía diferir del recálculo.
 */
function cuotaSemanalGarantia(concepto?: { precio_semanal?: number | null; precio_final?: number | null; iva_porcentaje?: number | null } | null): number {
  const semanal = Number(concepto?.precio_semanal) || 0
  if (semanal > 0) return Math.round(semanal * (1 + (Number(concepto?.iva_porcentaje) || 0) / 100) * 100) / 100
  const diario = Number(concepto?.precio_final) || 0
  return diario > 0 ? Math.round(diario * 7) : GARANTIA_CUOTA_SEMANAL_DEFAULT
}

/**
 * Una cuota de cobro fraccionado se factura una sola vez: en el período donde quedó marcada
 * (periodo_facturado_id) o, si todavía no se facturó, en el primero que la tome. Si no se
 * paga, lo que falta viaja por el saldo y la cuota no se repite la semana siguiente.
 */
function cuotaFacturableEn(cuota: { periodo_facturado_id?: string | null }, periodoId: string | null | undefined): boolean {
  return !cuota.periodo_facturado_id || cuota.periodo_facturado_id === periodoId
}

/**
 * Filtro PostgREST "hasta la semana N del año A, incluidos los años anteriores".
 * Con `.lte('semana', N).eq('anio', A)` las cuotas pendientes del año anterior quedaban
 * afuera al pasar de la semana 52 a la 1.
 */
function hastaSemana(semana: number, anio: number): string {
  return `anio.lt.${anio},and(anio.eq.${anio},semana.lte.${semana})`
}

// Helper: tabla de cabify según sede (Bariloche usa tabla separada)
const SEDE_BARILOCHE_ID = 'f37193f7-5805-4d87-820d-c4521824860e'
function getCabifyTable(sedeId: string | null | undefined): string {
  return sedeId === SEDE_BARILOCHE_ID ? 'cabify_historico_bariloche' : 'cabify_historico'
}

// Tipos para datos de facturación generada
interface FacturacionConductor {
  id: string
  periodo_id: string
  conductor_id: string
  conductor_nombre: string
  conductor_dni: string
  conductor_cuit: string | null
  vehiculo_id: string | null
  vehiculo_patente: string | null
  tipo_alquiler: 'CARGO' | 'TURNO'
  turnos_base: number
  turnos_cobrados: number
  factor_proporcional: number
  subtotal_alquiler: number
  subtotal_garantia: number
  subtotal_cargos: number
  subtotal_descuentos: number
  subtotal_neto: number
  saldo_anterior: number
  dias_mora: number
  monto_mora: number
  total_a_pagar: number
  estado: string
  created_at: string
  // Datos de Cabify (Vista Previa)
  ganancia_cabify?: number
  cabify_tiene_registros?: boolean
  cubre_cuota?: boolean
  cuota_garantia_numero?: string // ej: "15/20"
  garantia_estado?: string // estado real de la garantia: 'completada' | 'en_curso' | 'pendiente' | ... (para distinguir N/A de COMPLETADA)
  garantia_acumulada?: number // suma de subtotal_garantia cobrado hasta este período (inclusive), para determinar COMPLETADA históricamente
  garantia_monto_total?: number // monto_total real del conductor en garantias_conductores (varía por conductor)
  garantia_ultima_cobro?: string | null // periodo_id de la última semana en que se cobró garantía
  garantia_es_periodo_completado?: boolean // true si este período es el último donde se cobró garantía (= semana de completado)
  // Datos detallados para RIT export (P005, P006, P007)
  monto_peajes?: number       // P005 - Peajes de Cabify
  monto_excesos?: number      // P006 - Excesos de KM
  km_exceso?: number          // KM de exceso
  monto_penalidades?: number  // P007 - Penalidades
  monto_toshipass?: number    // P027 - Toshipass (régimen tarifa nueva, en lugar de garantía)
  monto_devolucion_garantia?: number  // P028 - Devolución de garantía por cambio de tarifa (descuento)
  monto_descuento_referido?: number  // P004 - Descuento 5% primera semana del referido
  dias_descuento_referido?: number
  promo_lineas?: LineaPromocion[]  // Descuentos por promoción (Vista Previa), código PRM...
  promo_b1?: PagoDiarioB1 | null   // Promoción licencia B1: días con pago diario (no resta)
  _codigosPromocion?: string[]     // Códigos de promoción de la semana (chips de la grilla)
  monto_tickets_favor?: number  // Tickets a favor
  // Detalle de peajes para validar con Cabify
  peajes_detalle?: Array<{ fecha: string; monto: number }>
  // Detalle de penalidades para el modal
  penalidades_detalle?: Array<{
    monto: number
    detalle: string
    tipo: 'completa' | 'cuota'
    cuotaNum?: number
    totalCuotas?: number
    categoria?: string
  }>
  // Detalle de tickets a favor para el modal
  tickets_detalle?: Array<{
    monto: number
    detalle: string
  }>
  // Prorrateo desglosado por modalidad (Vista Previa)
  prorrateo_cargo_dias?: number
  prorrateo_cargo_monto?: number
  prorrateo_diurno_dias?: number
  prorrateo_diurno_monto?: number
  prorrateo_nocturno_dias?: number
  prorrateo_nocturno_monto?: number
  // Datos de pago registrado
  monto_cobrado?: number
  fecha_pago?: string | null
  // Estado de facturación semanal (Activo, Pausa, De baja)
  estado_billing?: 'Activo' | 'Pausa' | 'De baja'
  // Alquiler proyectado a semana completa (precio_unitario * 7)
  proyectado_alquiler?: number
  // Alerta: fecha_terminacion del conductor no coincide con fecha_fin de asignación
  fecha_baja_no_coincide?: boolean
  // Fecha de baja (YYYY-MM-DD) si el conductor está de baja; null si está activo
  fecha_baja?: string | null
  // Discrepancia de formato DNI entre conductores y cabify_historico
  dni_discrepancy?: { conductorRaw: string; cabifyRaw: string } | null
  // Alerta: conductor diurno con entrega nueva en la semana requiere prorrateo (incidencia a favor)
  alerta_prorrateo_ingreso?: {
    tipo: 'medio_turno' | 'dia_completo'
    hora_entrega: string
    fecha_entrega: string
    descuento_turnos: number
  } | null
  // GNC del vehículo asignado (leído de tabla vehiculos)
  tiene_gnc?: boolean
  // Telepase del vehículo asignado (si true, no se cobra P005)
  tiene_telepase?: boolean
  // Grupo de flota del vehículo asignado (leído de tabla vehiculos)
  grupo_flota?: string | null
  // Permiso de efectivo Cabify (leído de cabify_historico)
  permiso_efectivo?: 'Activado' | 'Desactivado' | null
  cabify_driver_id?: string | null
  cabify_company_id?: string | null
}

interface FacturacionDetalle {
  id: string
  facturacion_id: string
  concepto_codigo: string
  concepto_descripcion: string
  cantidad: number
  precio_unitario: number
  subtotal: number
  total: number
  es_descuento: boolean
  referencia_id: string | null
  referencia_tipo: string | null
  fecha_referencia?: string | null
  /** Texto libre; en las líneas de promoción, el desglose del cálculo (JSON). */
  descripcion?: string | null
}

// Tipo para excesos de km asociados a cada conductor
interface ExcesoKm {
  id: string
  conductor_id: string
  km_exceso: number
  monto_total: number
  aplicado: boolean
}

interface PeriodoFacturacion {
  id: string
  semana: number
  anio: number
  fecha_inicio: string
  fecha_fin: string
  estado: 'abierto' | 'cerrado' | 'procesando' | 'sin_generar'
  total_conductores: number
  total_cargos: number
  total_descuentos: number
  total_neto: number
  fecha_cierre: string | null
  sede_id: string | null
  // --- Candado de recálculo (ver sql/add_lock_periodos_facturacion.sql) ---
  procesando_desde?: string | null
  procesando_por?: string | null
  lock_token?: string | null
  procesando_actual?: number | null
  procesando_total?: number | null
}

// Función para obtener el inicio de semana en Argentina (lunes)
function getSemanaArgentina(date: Date) {
  const inicio = startOfWeek(date, { weekStartsOn: 1 }) // Lunes
  const fin = endOfWeek(date, { weekStartsOn: 1 }) // Domingo
  return { inicio, fin }
}

// Helper: upsert saldo en saldos_conductores (evita duplicar lógica insert/update)
/**
 * Movimientos del saldo que la factura NO tiene en cuenta y que un pago de esa factura no
 * debe borrar.
 *
 * El pago de una factura (Cabify, DiDi o el botón "Pago") escribe el saldo como
 * "lo que queda de la factura". La factura tomó el saldo del conductor al recalcularse, así
 * que lo que entró después (un pago en efectivo desde Saldos, un ajuste, una devolución) no
 * está ahí y se perdía. Caso real S44/2026: tres pagos en efectivo cargados después del
 * recálculo desaparecieron al importar Cabify y hubo que reponerlos con ajustes manuales.
 *
 * Cuenta los movimientos creados después del recálculo de la factura, o anotados en una
 * semana posterior a la de la factura (después del cierre, el efectivo va a la semana
 * siguiente). No cuenta los pagos de la propia factura ('pago', 'pago_cabify', 'pago_didi',
 * 'eliminacion_pago' y 'edicion_pago' anotados en la semana de la factura): esos ya están en
 * lo cobrado. Los pagos de una factura ANTERIOR cargados después del cálculo sí cuentan: la
 * factura tomó el saldo antes de ese pago. El efecto de cada movimiento es la
 * diferencia con el saldo del movimiento anterior, así sirve para pagos, ajustes y
 * devoluciones sin importar el signo.
 * Devuelve el monto a sumar al saldo (positivo = a favor del conductor).
 */
const MOVIMIENTOS_DE_LA_FACTURA = ['pago', 'pago_cabify', 'pago_didi', 'eliminacion_pago', 'edicion_pago', 'cierre_sin_pago']
async function movimientosPosterioresALaFactura(conductorId: string, facturacionId: string): Promise<number> {
  if (!facturacionId || facturacionId.startsWith('preview')) return 0
  const { data: fact, error: errFact } = await (supabase.from('facturacion_conductores') as any)
    .select('created_at, periodo:periodos_facturacion(semana, anio)')
    .eq('id', facturacionId)
    .maybeSingle()
  if (errFact) throw errFact
  if (!fact?.created_at || !fact.periodo) return 0
  const calculoMs = new Date(fact.created_at).getTime()
  const semanaFactura = Number(fact.periodo.anio) * 100 + Number(fact.periodo.semana)

  // Margen hacia atrás para tener el movimiento anterior al primero que cuenta
  const desde = new Date(calculoMs - 60 * 24 * 60 * 60 * 1000).toISOString()
  const { data: movs, error: errMovs } = await (supabase.from('control_saldos') as any)
    .select('tipo_movimiento, monto_movimiento, saldo_pendiente, semana, anio, created_at')
    .eq('conductor_id', conductorId)
    .gte('created_at', desde)
    .order('created_at', { ascending: true })
  if (errMovs) throw errMovs

  let total = 0
  const lista = (movs || []) as Array<{ tipo_movimiento: string; monto_movimiento: number | null; saldo_pendiente: number | null; semana: number | null; anio: number | null; created_at: string }>
  lista.forEach((m, i) => {
    const semanaMov = (Number(m.anio) || 0) * 100 + (Number(m.semana) || 0)
    // Pagos de esta misma factura: ya están en lo cobrado
    if (MOVIMIENTOS_DE_LA_FACTURA.includes(m.tipo_movimiento) && semanaMov === semanaFactura) return
    const posteriorAlCalculo = new Date(m.created_at).getTime() > calculoMs
    const semanaPosterior = semanaMov > semanaFactura
    if (!posteriorAlCalculo && !semanaPosterior) return
    const anterior = i > 0 ? lista[i - 1] : null
    const efecto = anterior
      ? (Number(m.saldo_pendiente) || 0) - (Number(anterior.saldo_pendiente) || 0)
      : (Number(m.monto_movimiento) || 0)
    total += efecto
  })
  return Math.round(total * 100) / 100
}

/**
 * Abono (auditoría en abonos_conductores) que corresponde a un pago de factura. Antes se
 * buscaba solo por conductor + monto y podía tocar el abono de otra semana con el mismo
 * importe; ahora también por el concepto/referencia del pago, el más reciente.
 */
async function buscarAbonoDelPago(conductorId: string, monto: number, referencia: string | null): Promise<string | null> {
  let query = (supabase.from('abonos_conductores') as any)
    .select('id')
    .eq('conductor_id', conductorId)
    .eq('tipo', 'abono')
    .eq('monto', monto)
  if (referencia) query = query.or(`concepto.eq.${JSON.stringify(referencia)},referencia.eq.${JSON.stringify(referencia)}`)
  const { data, error } = await query.order('fecha_abono', { ascending: false }).limit(1)
  if (error) throw error
  return (data && data[0]?.id) || null
}

/**
 * Suma `delta` al saldo del conductor sobre el valor real de la base, con control de
 * concurrencia. Si el conductor no tiene fila de saldo, no hace nada y devuelve null.
 */
async function sumarAlSaldoConductor(conductorId: string, delta: number): Promise<number | null> {
  const { data: saldo, error } = await (supabase.from('saldos_conductores') as any)
    .select('id').eq('conductor_id', conductorId).maybeSingle()
  if (error) throw error
  if (!saldo) return null
  return aplicarMovimientoSaldo({ saldoId: saldo.id, delta })
}

/** movimientosPosterioresALaFactura para varias filas (vista previa de pagos de apps). */
async function posterioresPorFacturacion(filas: Array<{ conductor_id: string; facturacion_id: string }>): Promise<Map<string, number>> {
  const m = new Map<string, number>()
  const validas = filas.filter(f => f.conductor_id && f.facturacion_id)
  for (let i = 0; i < validas.length; i += 10) {
    const lote = validas.slice(i, i + 10)
    const montos = await Promise.all(lote.map(f => movimientosPosterioresALaFactura(f.conductor_id, f.facturacion_id).catch(() => 0)))
    lote.forEach((f, j) => m.set(f.facturacion_id, montos[j]))
  }
  return m
}

async function upsertSaldoConductor(params: {
  conductorId: string
  conductorNombre: string
  conductorDni: string
  conductorCuit: string | null
  nuevoSaldo: number
  timestamp: string
  sedeId?: string | null
}) {
  const { conductorId, conductorNombre, conductorDni, conductorCuit, nuevoSaldo, timestamp, sedeId } = params
  const { data: saldoExistente } = await (supabase.from('saldos_conductores') as any)
    .select('id, saldo_actual')
    .eq('conductor_id', conductorId)
    .maybeSingle()

  if (saldoExistente) {
    const { error } = await (supabase.from('saldos_conductores') as any)
      .update({
        saldo_actual: nuevoSaldo,
        dias_mora: 0,
        ultima_actualizacion: timestamp
      })
      .eq('id', saldoExistente.id)
    if (error) throw error
  } else {
    const insertData: Record<string, unknown> = {
      conductor_id: conductorId,
      conductor_nombre: conductorNombre,
      conductor_dni: conductorDni,
      conductor_cuit: conductorCuit,
      saldo_actual: nuevoSaldo,
      dias_mora: 0,
      ultima_actualizacion: timestamp
    }
    if (sedeId) insertData.sede_id = sedeId
    const { error } = await (supabase.from('saldos_conductores') as any)
      .insert(insertData)
    if (error) throw error
  }
}



/**
 * Cobertura de Toshipass de un conductor en la semana. Mismo criterio que la garantía:
 * el cobro app de Cabify cubre primero el alquiler y lo que sobra cubre el Toshipass.
 * null = el conductor no tiene Toshipass esta semana.
 */
/**
 * Diferencias menores a $1 son redondeo (centavos de los precios diarios): para las
 * métricas cuentan como pagado / cubierto. Ej.: un saldo pendiente de $0,03 no "debe".
 */
const TOLERANCIA_PESOS = 1

function coberturaToshipass(f: { monto_toshipass?: number; subtotal_alquiler?: number; ganancia_cabify?: number }): 'cubrio' | 'no_cubrio' | 'sin_datos' | null {
  const toshipass = f.monto_toshipass || 0
  if (toshipass <= 0) return null
  const cobroApp = f.ganancia_cabify || 0
  if (cobroApp <= 0) return 'sin_datos'
  return cobroApp - (f.subtotal_alquiler || 0) >= toshipass - TOLERANCIA_PESOS ? 'cubrio' : 'no_cubrio'
}

// monto > 0 baja la deuda. esAjuste: ajuste manual del saldo (no es un pago del conductor).
interface PagoSemana { monto: number; ref: string; fecha: string | null; esAjuste?: boolean }

/** Estilos de las vistas previas de Pagos Cabify y Pagos DiDi. */
const PAGOS_APP_CSS = `
          .fact-preview-container { background: var(--bg-primary); border-radius: 8px; padding: 16px; }
          .fact-preview-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; padding-bottom: 12px; border-bottom: 1px solid var(--border-color); flex-wrap: wrap; gap: 12px; }
          .fact-preview-header-left { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
          .fact-preview-header-right { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
          .fact-preview-back-btn { display: flex; align-items: center; gap: 4px; padding: 6px 10px; background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 6px; color: var(--text-primary); font-size: 12px; cursor: pointer; }
          .fact-preview-back-btn:hover { background: var(--bg-tertiary); }
          .fact-preview-title h2 { margin: 0; font-size: 16px; font-weight: 600; color: var(--text-primary); }
          .fact-preview-subtitle { font-size: 11px; color: var(--text-secondary); }
          .fact-preview-stats-inline { display: flex; align-items: center; gap: 8px; margin-left: 12px; padding-left: 12px; border-left: 1px solid var(--border-color); flex-wrap: wrap; }
          .fact-stat-inline { display: flex; align-items: center; gap: 3px; padding: 4px 8px; background: var(--bg-secondary); border-radius: 4px; font-size: 11px; color: var(--text-secondary); white-space: nowrap; }
          .fact-stat-inline strong { color: var(--text-primary); }
          .cabify-pagos-highlight { background: rgba(124, 58, 237, 0.12) !important; }
          .cabify-pagos-highlight strong { color: #7C3AED !important; }
          .fact-preview-btn { display: flex; align-items: center; gap: 4px; padding: 8px 14px; border: none; border-radius: 6px; font-size: 12px; font-weight: 600; cursor: pointer; }
          .fact-preview-btn.sync { background: #7C3AED; color: white; }
          .fact-preview-btn:disabled { opacity: 0.6; cursor: not-allowed; }
          .fact-preview-table-wrapper { overflow: auto; border: 1px solid var(--border-color); border-radius: 6px; max-height: 65vh; }
          .fact-preview-table-wrapper::-webkit-scrollbar { height: 12px; width: 12px; }
          .fact-preview-table-wrapper::-webkit-scrollbar-track { background: var(--bg-tertiary); }
          .fact-preview-table-wrapper::-webkit-scrollbar-thumb { background: #7C3AED; border-radius: 6px; border: 2px solid var(--bg-tertiary); }
          .fact-preview-table-wrapper::-webkit-scrollbar-thumb:hover { background: #6D28D9; }
          .cabify-pagos-table { width: 100%; border-collapse: collapse; font-size: 12px; }
          .cabify-pagos-table th { padding: 10px 8px; text-align: left; background: var(--bg-secondary); border-bottom: 2px solid var(--border-color); font-weight: 600; color: var(--text-secondary); text-transform: uppercase; font-size: 10px; white-space: nowrap; position: sticky; top: 0; z-index: 1; }
          .cabify-pagos-table td { padding: 8px; border-bottom: 1px solid var(--border-color); color: var(--text-primary); white-space: nowrap; }
          .cabify-pagos-table tbody tr:hover { background: var(--bg-secondary); }
          .col-center { text-align: center; }
          .col-money { text-align: center; font-family: monospace; }
          .col-right { text-align: right; }
          .cabify-pagos-table th.col-money { text-align: center; }
          .col-nombre { max-width: 220px; overflow: hidden; text-overflow: ellipsis; font-weight: 500; }
          .cabify-pagos-col-th { background: rgba(124, 58, 237, 0.08) !important; border-left: 2px solid rgba(124, 58, 237, 0.25) !important; color: #7C3AED !important; }
          .cabify-pagos-col { background: rgba(124, 58, 237, 0.04); border-left: 2px solid rgba(124, 58, 237, 0.25); }
          .cabify-pagos-importe { font-weight: 700; color: #7C3AED; }
          .cabify-pagos-row-num { color: var(--text-muted); }
          .cabify-pagos-cobrado { color: #16a34a; }
          .cabify-pagos-muted { color: var(--text-muted); }
          .cabify-pagos-pagado { color: #16a34a; font-weight: 600; }
          .cabify-pagos-saldo { color: #DC2626; font-weight: 700; background: rgba(220, 38, 38, 0.08); border-radius: 4px; }
          .cabify-pagos-saldo-row { background: #fef2f2 !important; }
          .cabify-pagos-saldo-row:hover { background: #fee2e2 !important; }
          [data-theme="dark"] .cabify-pagos-saldo-row { background: rgba(220, 38, 38, 0.06) !important; }
          [data-theme="dark"] .cabify-pagos-saldo-row:hover { background: rgba(220, 38, 38, 0.12) !important; }
          [data-theme="dark"] .cabify-pagos-saldo { background: rgba(220, 38, 38, 0.15); }
          .totals-row { background: var(--bg-secondary) !important; font-weight: 600; }
          .totals-row td { border-top: 2px solid var(--border-color); position: sticky; bottom: 0; background: var(--bg-secondary); padding: 10px 8px; }
          .spinning { animation: spin 1s linear infinite; }
          @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
          [data-theme="dark"] .cabify-pagos-col-th { background: rgba(124, 58, 237, 0.15) !important; border-left-color: rgba(124, 58, 237, 0.4) !important; }
          [data-theme="dark"] .cabify-pagos-col { background: rgba(124, 58, 237, 0.08); }
          [data-theme="dark"] .cabify-pagos-highlight { background: rgba(124, 58, 237, 0.2) !important; }
          [data-theme="dark"] .cabify-pagos-highlight strong { color: #a78bfa !important; }
`

/** Fila de la vista previa de Pagos DiDi (Excel cruzado con la facturación). */
interface PagoDidiFila {
  conductor_id: string
  facturacion_id: string
  conductor_nombre: string
  conductor_dni: string
  conductor_cuit: string
  patente: string
  total_a_pagar: number
  monto_cobrado: number // ya cobrado de esta facturación (incluye el pago Cabify)
  monto_didi: number
  metodo: MetodoCruceDidi
  excel: string // nombre y celular tal como vienen en el Excel
  ya_registrado: boolean // ya tiene un "Pago DiDi" de esta semana: no se vuelve a registrar
  posteriores?: number // pagos/ajustes cargados después del cálculo de la factura (se suman al saldo)
}
/** Saldo anterior separado: saldo al cierre de la semana previa + pagos hechos en la semana. */
interface SaldoSeparado { saldoCierre: number; pagos: PagoSemana[]; totalPagos: number }

/**
 * saldo_anterior se toma del saldo del conductor al momento de recalcular, sin corte por
 * fecha: si pagó DURANTE la semana facturada, ese pago ya está adentro. Esto lo separa
 * (solo para mostrar; no cambia totales):
 *   saldoCierre (semana anterior) - pagos de la semana = saldo_anterior.
 * Pagos de la semana = pagos manuales/efectivo del kardex (control_saldos) desde el inicio
 * de la semana hasta el movimiento cuyo saldo es el que tomó la facturación. pago_cabify no
 * cuenta: liquida la semana anterior. Si en la semana se eliminó un pago no se separa.
 * Los ajustes manuales del saldo también se listan (esAjuste): su monto en el kardex va sin
 * signo, así que el efecto se toma de la diferencia con el movimiento anterior. Si no está
 * ese movimiento en la lista, no se separa.
 * Con saldo_anterior 0 también se separa: si pagó toda la deuda en la semana, se muestra
 * cuánto debía al cierre y los pagos que la dejaron en 0.
 * Solo se miran movimientos con semana hasta la facturada: un pago o ajuste de la semana
 * siguiente que deja el saldo en el mismo valor no es el corte ni un pago de esta semana.
 * `movsDesc`: movimientos del conductor, más recientes primero. Signos: saldo_anterior
 * positivo = deuda; saldo_pendiente del kardex positivo = a favor.
 */
function separarPagosSemana(
  saldoAnterior: number,
  movsDesc: Array<{ tipo_movimiento: string; saldo_pendiente: number | null; monto_movimiento: number | null; referencia: string | null; created_at: string; semana?: number | null; anio?: number | null }>,
  inicioSemanaMs: number,
  semanaFacturada: { semana: number; anio: number },
): SaldoSeparado | null {
  const centavos = (n: number) => Math.round(n * 100)
  const tope = semanaFacturada.anio * 100 + semanaFacturada.semana
  const hastaLaSemana = (m: { semana?: number | null; anio?: number | null }) =>
    m.semana == null || m.anio == null || m.anio * 100 + m.semana <= tope
  const corte = movsDesc.find(m => hastaLaSemana(m) && centavos(m.saldo_pendiente || 0) === centavos(-saldoAnterior))
  if (!corte) return null
  const finMs = new Date(corte.created_at).getTime()
  const enSemana = movsDesc.filter(m => {
    const t = new Date(m.created_at).getTime()
    return t >= inicioSemanaMs && t <= finMs && hastaLaSemana(m)
  })
  if (enSemana.some(m => m.tipo_movimiento === 'eliminacion_pago')) return null
  const pagos: PagoSemana[] = []
  for (const m of enSemana) {
    if (['pago_manual', 'pago_efectivo'].includes(m.tipo_movimiento) && (m.monto_movimiento || 0) > 0) {
      pagos.push({ monto: m.monto_movimiento || 0, ref: m.referencia || 'Pago en efectivo', fecha: m.created_at || null })
    } else if (m.tipo_movimiento === 'ajuste_manual') {
      const previo = movsDesc[movsDesc.indexOf(m) + 1]
      if (!previo) return null
      const efecto = (centavos(m.saldo_pendiente || 0) - centavos(previo.saldo_pendiente || 0)) / 100
      if (efecto !== 0) pagos.push({ monto: efecto, ref: m.referencia || 'Ajuste de saldo', fecha: m.created_at || null, esAjuste: true })
    }
  }
  pagos.reverse()
  if (pagos.length === 0) return null
  const totalPagos = Math.round(pagos.reduce((acc, p) => acc + p.monto, 0) * 100) / 100
  return { saldoCierre: Math.round((saldoAnterior + totalPagos) * 100) / 100, pagos, totalPagos }
}

/** Fecha y hora AR de un movimiento, para tooltips ("20/10/2026 11:00:00"). */
function fechaHoraAR(iso: string): string {
  return formatFechaHora(iso)
}

/** Ícono (i) con la explicación de una tarjeta de indicadores (al pasar el mouse). */
function StatInfo({ text }: { text: string }) {
  return (
    <AdaptiveTooltip content={text} width={240} variant="dark">
      <span className="fact-stat-info" aria-label={text}>
        <Info size={12} strokeWidth={2} />
      </span>
    </AdaptiveTooltip>
  )
}

/**
 * Filtro de las tarjetas "Cubrió Toshipass" / "No cubrió Toshipass" (mismo criterio
 * que sus contadores: "No cubrió" incluye a los que todavía no tienen cobro app).
 */
function pasaFiltroToshipass(f: Parameters<typeof coberturaToshipass>[0], filtro: string | null): boolean {
  if (filtro === 'toshipass_cubrio') return coberturaToshipass(f) === 'cubrio'
  if (filtro === 'toshipass_no_cubrio') {
    const c = coberturaToshipass(f)
    return c === 'no_cubrio' || c === 'sin_datos'
  }
  return true
}

function contarCoberturaToshipass(src: Array<Parameters<typeof coberturaToshipass>[0]>) {
  const estados = src.map(coberturaToshipass)
  return {
    toshipass_cubrio: estados.filter(e => e === 'cubrio').length,
    toshipass_no_cubrio: estados.filter(e => e === 'no_cubrio').length,
    toshipass_sin_datos: estados.filter(e => e === 'sin_datos').length,
  }
}

/**
 * Líneas del Preview Facturación (formato SiFactura) de una semana: una por línea de detalle
 * de cada conductor, en el orden de `facts`. La usan el preview y el Exportar de varias semanas.
 */
function armarFilasSiFactura({
  facts,
  detalles,
  fechaFin,
  emailMap,
  monotributoMap,
  ivaConceptoMap,
  conductoresConSaldosPendientes,
}: {
  facts: FacturacionConductor[]
  detalles: any[]
  fechaFin: string
  emailMap: Map<string, any>
  monotributoMap: Map<string, boolean>
  ivaConceptoMap: Map<string, number>
  conductoresConSaldosPendientes: Set<string>
}): FacturacionPreviewRow[] {
  // Fechas del período
  const fechaEmision = parseISO(fechaFin)
  const fechaVencimiento = addWeeks(parseISO(fechaFin), 1)

  // Función para crear fila SiFactura (para preview)
  const crearFilaPreview = (
    numero: number,
    fact: FacturacionConductor,
    total: number,
    codigoProducto: string,
    descripcionAdicional: string,
    facturacionId?: string,
    detalleId?: string
  ): FacturacionPreviewRow => {
    // Redondear total a 2 decimales para evitar errores de punto flotante
    total = Math.round(total * 100) / 100

    // Tipo de factura: A solo con monotributo y CUIT completo (ver utils/tipoFactura)
    const tieneCuit = esFacturaA(fact.conductor_cuit, monotributoMap.get(normalizeDni(fact.conductor_dni)))
    const tipoFactura = tieneCuit ? 'FACTURA_A' : 'FACTURA_B'
    const condicionIva = tieneCuit ? 'RESPONSABLE_INSCRIPTO' : 'CONSUMIDOR_FINAL'
    const email = emailMap.get(normalizeDni(fact.conductor_dni)) || ''

    // NUMERO CUIL = DNI, NUMERO DNI = CUIT
    const numeroCuil = fact.conductor_dni || ''
    const numeroDni = fact.conductor_cuit || ''

    // Determinar IVA según concepto (desde tabla conceptos_nomina)
    const ivaPctConcepto = ivaConceptoMap.get(codigoProducto) || 0
    const tieneIva = ivaPctConcepto > 0

    let netoGravado = 0
    let ivaAmount = 0
    let exento = 0
    let ivaPorcentaje = 'IVA_EXENTO'

    if (tieneIva) {
      netoGravado = Math.round((total / (1 + ivaPctConcepto / 100)) * 100) / 100
      ivaAmount = Math.round((total - netoGravado) * 100) / 100
      ivaPorcentaje = `IVA_${ivaPctConcepto}`
    } else {
      exento = total
    }

    // Validaciones
    let tieneError = false
    let errorMsg = ''
    if (!numeroCuil && !numeroDni) {
      tieneError = true
      errorMsg = 'Sin DNI ni CUIT'
    }

    return {
      numero,
      fechaEmision,
      fechaVencimiento,
      puntoVenta: 5,
      tipoFactura,
      tipoDocumento: tieneCuit ? 'CUIT' : 'DNI',
      numeroCuil,
      numeroDni,
      total,
      cobrado: 0,
      condicionIva,
      condicionVenta: 'CTA_CTE',
      razonSocial: fact.conductor_nombre,
      domicilio: '',
      codigoProducto,
      descripcionAdicional,
      email,
      nota: '',
      moneda: 'PES',
      tipoCambio: 1,
      netoGravado,
      ivaAmount,
      exento,
      totalRepetido: total,
      ivaPorcentaje,
      generarAsiento: 'SI',
      cuentaDebito: 4500007,
      cuentaCredito: 0,
      referencia: 'ND',
      check: '',
      conductorId: fact.conductor_id,
      tieneError,
      errorMsg,
      facturacionId,
      detalleId,
      tieneSaldosPendientes: conductoresConSaldosPendientes.has(fact.conductor_id),
      grupoFlota: fact.grupo_flota || null
    }
  }

  // Generar filas para preview
  const filasPreview: FacturacionPreviewRow[] = []
  let numeroFactura = 1

  // Agrupar detalles por facturacion_id — O(n) en vez de O(n×m) en el loop
  const detallesPorFacturacion = new Map<string, any[]>()
  ;(detalles as any[]).forEach((d: any) => {
    const id = d.facturacion_conductores?.id
    if (!id) return
    const arr = detallesPorFacturacion.get(id) || []
    arr.push(d)
    detallesPorFacturacion.set(id, arr)
  })

  // Procesar cada facturación
  for (const fact of facts) {
    const detallesConductor = detallesPorFacturacion.get(fact.id) || []

    if (detallesConductor.length > 0) {
      for (const det of detallesConductor) {
        if (det.total <= 0) continue

        // Promociones: en SiFactura van como descuento (P004, el producto que conoce el
        // sistema de facturación) con el código de la promoción en la descripción.
        // El pago diario de la licencia B1 no va: es un pago del conductor, no un descuento.
        if (det.referencia_tipo === REFERENCIA_PROMOCION) {
          if (esPagoPromocionB1(det.descripcion)) continue
          const filaPromo = crearFilaPreview(
            numeroFactura++,
            fact,
            det.total,
            'P004',
            textoLineaPromocion(det.concepto_codigo, det.concepto_descripcion || ''),
            fact.id,
            det.id
          )
          // El 10% del alquiler se proyecta junto con el alquiler (Proyectado ON)
          if (leerCalculoPromocion(det.descripcion)?.tipo === 'alquiler') filaPromo.promoAlquiler = true
          filasPreview.push(filaPromo)
          continue
        }

        let descripcionAdicional = ''
        if (det.concepto_codigo === 'P001') {
          descripcionAdicional = 'Alquiler Turno Diurno'
        } else if (det.concepto_codigo === 'P002') {
          descripcionAdicional = 'Alquiler a Cargo'
        } else if (det.concepto_codigo === 'P013') {
          descripcionAdicional = 'Alquiler Turno Nocturno'
        } else if (det.concepto_codigo === 'P014') {
          descripcionAdicional = 'Alquiler Turno Diurno Sin GNC'
        } else if (det.concepto_codigo === 'P015') {
          descripcionAdicional = 'Alquiler Turno Nocturno Sin GNC'
        } else if (det.concepto_codigo === 'P016') {
          descripcionAdicional = 'Alquiler a Cargo Sin GNC'
        } else if (det.concepto_codigo === 'P003') {
          descripcionAdicional = `Cuota de Garantía ${(fact.cuota_garantia_numero || '1').toString().split(' de ')[0]}`
        } else if (det.concepto_codigo === 'P005') {
          descripcionAdicional = 'Peajes'
        } else if (det.concepto_codigo === 'P006') {
          descripcionAdicional = det.concepto_descripcion || 'Exceso de Kilometraje'
        } else if (det.concepto_codigo === 'P007') {
          descripcionAdicional = det.concepto_descripcion || 'Penalidades'
        } else if (det.concepto_codigo === 'P004') {
          descripcionAdicional = det.concepto_descripcion || 'Descuento a Favor'
        } else if (det.concepto_descripcion) {
          descripcionAdicional = det.concepto_descripcion
        }

        filasPreview.push(crearFilaPreview(
          numeroFactura++,
          fact,
          det.total,
          det.concepto_codigo,
          descripcionAdicional,
          fact.id,
          det.id
        ))
      }
    } else {
      // Sin detalles, crear filas basadas en subtotales (sin IDs de detalle)
      if (fact.subtotal_alquiler > 0) {
        const tieneGncFallback = fact.tiene_gnc !== false
        const codigoAlquiler = fact.tipo_alquiler === 'CARGO'
          ? (tieneGncFallback ? 'P002' : 'P016')
          : (tieneGncFallback ? 'P001' : 'P014')
        const descAlquiler = fact.tipo_alquiler === 'CARGO'
          ? (tieneGncFallback ? 'Alquiler a Cargo' : 'Alquiler a Cargo Sin GNC')
          : (tieneGncFallback ? 'Alquiler Turno Diurno' : 'Alquiler Turno Diurno Sin GNC')
        filasPreview.push(crearFilaPreview(
          numeroFactura++,
          fact,
          fact.subtotal_alquiler,
          codigoAlquiler,
          descAlquiler,
          fact.id
        ))
      }

      if (fact.subtotal_garantia > 0) {
        filasPreview.push(crearFilaPreview(
          numeroFactura++,
          fact,
          fact.subtotal_garantia,
          'P003',
          `Cuota de Garantía ${(fact.cuota_garantia_numero || '1').toString().split(' de ')[0]}`,
          fact.id
        ))
      }
    }
  }

  return filasPreview
}

/**
 * Líneas del Preview Facturación de otra semana ya generada (guardada en la base), para el
 * Exportar de varias semanas. null si esa semana no tiene facturación en la sede.
 */
async function cargarFilasSiFacturaDeSemana(
  semana: number,
  anio: number,
  sedeId: string | null,
  ivaConceptoMap: Map<string, number>,
): Promise<FacturacionPreviewRow[] | null> {
  let qPeriodo = (supabase.from('periodos_facturacion') as any)
    .select('id, fecha_fin')
    .eq('semana', semana)
    .eq('anio', anio)
  if (sedeId) qPeriodo = qPeriodo.eq('sede_id', sedeId)
  const { data: periodos, error: errPeriodo } = await qPeriodo.limit(1)
  if (errPeriodo) throw errPeriodo
  const per = (periodos || [])[0] as { id: string; fecha_fin: string } | undefined
  if (!per) return null

  const { data: factsData, error: errFacts } = await (supabase.from('facturacion_conductores') as any)
    .select('*')
    .eq('periodo_id', per.id)
  if (errFacts) throw errFacts
  const facts = ((factsData || []) as FacturacionConductor[])
    .sort((a, b) => (a.conductor_nombre || '').localeCompare(b.conductor_nombre || ''))
  if (facts.length === 0) return null

  // Grupo de flota por la patente (para el filtro de grupo del preview)
  const patentes = [...new Set(facts.map(f => f.vehiculo_patente).filter(Boolean))]
  if (patentes.length > 0) {
    const { data: vehiculos } = await (supabase.from('vehiculos') as any)
      .select('patente, grupo_flota')
      .in('patente', patentes)
    const grupoPorPatente = new Map(((vehiculos || []) as Array<{ patente: string; grupo_flota: string | null }>)
      .map(v => [v.patente, v.grupo_flota]))
    for (const f of facts) {
      if (f.vehiculo_patente && grupoPorPatente.has(f.vehiculo_patente)) {
        f.grupo_flota = grupoPorPatente.get(f.vehiculo_patente) || null
      }
    }
  }

  // Líneas de detalle de la semana (de a 1000)
  const detalles: any[] = []
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await supabase
      .from('facturacion_detalle')
      .select(`
        *,
        facturacion_conductores!inner(
          id, conductor_id, conductor_nombre, conductor_dni, conductor_cuit,
          vehiculo_patente, tipo_alquiler, periodo_id, turnos_cobrados
        )
      `)
      .eq('facturacion_conductores.periodo_id', per.id)
      .order('id')
      .range(desde, desde + 999)
    if (error) throw error
    detalles.push(...(data || []))
    if (!data || data.length < 1000) break
  }

  // Email y monotributo de los conductores de la sede
  const dnis = [...new Set(facts.map(f => f.conductor_dni).filter(Boolean))]
  let qConductores = supabase.from('conductores').select('numero_dni, email, monotributo').in('numero_dni', dnis)
  if (sedeId) qConductores = qConductores.eq('sede_id', sedeId)
  const { data: conductoresData } = await qConductores
  const emailMap = new Map((conductoresData || []).map((c: any) => [normalizeDni(c.numero_dni), c.email]))
  const monotributoMap = new Map((conductoresData || []).map((c: any) => [normalizeDni(c.numero_dni), c.monotributo === true]))

  return armarFilasSiFactura({
    facts,
    detalles,
    fechaFin: per.fecha_fin,
    emailMap,
    monotributoMap,
    ivaConceptoMap,
    conductoresConSaldosPendientes: new Set(),
  })
}

/**
 * Excel de Pagos Cabify / Pagos DiDi que parece el de la semana anterior (cargado por error):
 * casi todos los conductores tienen el mismo monto que el pago de esa app registrado la semana
 * pasada, o (Cabify) la columna "Semana Fact." dice la semana anterior.
 */
interface AvisoPagosRepetidos {
  app: 'Cabify' | 'DiDi'
  semanaAnterior: number
  anioAnterior: number
  comparables: number // conductores del archivo que también cobraron por esa app la semana anterior
  iguales: number // de esos, con el mismo monto
  ejemplos: Array<{ nombre: string; monto: number }>
  semanaArchivo: number | null // Cabify: "Semana Fact." del archivo cuando es la semana anterior
}

/** Con este porcentaje de montos iguales se avisa (lo normal es menos de la mitad). */
const UMBRAL_PAGOS_REPETIDOS = 0.8

/** Botón para subir el Excel de pagos Cabify. Oculto: los pagos se traen de la hoja de Cabify. */
const MOSTRAR_SUBIDA_EXCEL_CABIFY = false

/** Botón para subir el Excel de pagos DiDi. Oculto: los pagos se traen del correo de DiDi. */
const MOSTRAR_SUBIDA_EXCEL_DIDI = false

export function ReporteFacturacionTab() {
  const { profile } = useAuth()
  const { isAdmin } = usePermissions()
  const { sedeActualId, sedeUsuario, loading: sedeLoading } = useSede()
  // Indicadores en filas parejas (vista previa y reporte nunca se ven a la vez)
  const statsReporte = useColumnasParejas<HTMLDivElement>(140)

  // Ref para auto-recalcular después de crear un nuevo período
  const autoRecalcularRef = useRef(false)
  const [generando, setGenerando] = useState(false)

  // Estados principales
  const [facturaciones, setFacturaciones] = useState<FacturacionConductor[]>([])
  const [periodo, setPeriodo] = useState<PeriodoFacturacion | null>(null)
  const [periodoAnteriorCerrado, setPeriodoAnteriorCerrado] = useState(true) // Si la semana anterior está cerrada
  // Pagos Cabify cargados (Excel formato Cabify) — Map<conductor_id, monto_pagado>
  // Solo se popula cuando el período está cerrado y hay registros en pagos_conductores
  const [pagosCabifyMap, setPagosCabifyMap] = useState<Map<string, number>>(new Map())
  // Parte de pagosCabifyMap que vino de DiDi (pagosCabifyMap suma Cabify + DiDi)
  const [pagosDidiMap, setPagosDidiMap] = useState<Map<string, number>>(new Map())
  // Pagos de facturación de la semana que NO apuntan a ninguna facturación
  // actual del período (quedaron huérfanos, ej. Pagos Cabify procesados con la
  // pantalla desactualizada después de un recálculo). Solo se muestran como
  // aviso: no se suman a lo cobrado ni a ningún total.
  const [pagosSinVincular, setPagosSinVincular] = useState<Array<{
    id: string; conductor_id: string; conductor_nombre: string | null; monto: number; referencia: string | null
  }>>([])
  const [excesos, setExcesos] = useState<ExcesoKm[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingDetalle, setLoadingDetalle] = useState(false)

  // Vista Previa - cálculo on-the-fly sin guardar en BD
  const [modoVistaPrevia, setModoVistaPrevia] = useState(false)
  const [vistaPreviaData, setVistaPreviaData] = useState<FacturacionConductor[]>([])
  const [loadingVistaPrevia, setLoadingVistaPrevia] = useState(false)
  const [buscarConductor, setBuscarConductor] = useState('')

  // Estado de semana seleccionada. Va en la URL (?semana=49&anio=2026) para que al
  // recargar o compartir el enlace se vea la misma semana.
  const [searchParams, setSearchParams] = useSearchParams()
  const [semanaActual, setSemanaActual] = useState(() => {
    const hoy = new Date()
    const semanaUrl = Number(searchParams.get('semana'))
    const anioUrl = Number(searchParams.get('anio'))
    if (Number.isInteger(semanaUrl) && Number.isInteger(anioUrl) && anioUrl >= 2020 &&
        semanaUrl >= 1 && semanaUrl <= semanasDelAnio(anioUrl)) {
      const desdeUrl = getSemanaArgentina(rangoSemanaISOFechas(semanaUrl, anioUrl).inicio)
      if (desdeUrl.inicio <= hoy) return desdeUrl // una semana futura no se puede ver
    }
    return getSemanaArgentina(hoy)
  })

  // Filtros rápidos de alertas (toggle)
  const [filtroAlerta, setFiltroAlerta] = useState<'ingreso' | 'sin_gnc' | 'toshipass_cubrio' | 'toshipass_no_cubrio' | null>(null)

  // Filtros de la tabla (2026-11-17): empresa y app van en el filtro de la columna
  // Conductor, efectivo en el de Acciones. Arriba quedan solo los avisos.
  // Dentro de cada grupo se suman (OR); entre grupos se combinan (AND).
  const [filtroEmpresa, setFiltroEmpresa] = useState<string[]>([])
  const [filtroApp, setFiltroApp] = useState<Array<'cabify' | 'didi'>>([])
  // Licencia del conductor (B1 / D1) y turno (diurno / nocturno / a cargo), también en el
  // filtro de la columna Conductor
  const [filtroLicencia, setFiltroLicencia] = useState<string[]>([])
  const [filtroTurno, setFiltroTurno] = useState<string[]>([])
  /** Turnos de la semana, como los íconos de la tabla (sol / luna / 24 h) */
  const turnosDe = (f: object): string[] => {
    const o = f as { tipo_alquiler?: string | null; prorrateo_diurno_dias?: number | null; prorrateo_nocturno_dias?: number | null }
    if (o.tipo_alquiler === 'CARGO') return ['cargo']
    return [
      ...((o.prorrateo_diurno_dias || 0) > 0 ? ['diurno'] : []),
      ...((o.prorrateo_nocturno_dias || 0) > 0 ? ['nocturno'] : []),
    ]
  }
  const [filtroEfectivo, setFiltroEfectivo] = useState<string[]>([])
  // Tarifa (ENE-26 / OCT-26) y promo van en el filtro de la columna Alq.
  // Promo: 'con' / 'sin' o un código puntual (PRM01).
  const [filtroTarifa, setFiltroTarifa] = useState<string[]>([])
  const [filtroPromo, setFiltroPromo] = useState<string[]>([])
  const tarifasDe = (f: object): string[] => {
    const codigos: string[] = (f as { _codigosAlquiler?: string[] })._codigosAlquiler || []
    return [...new Set(codigos.map(c => periodoPorCodigo.get(c)).filter(Boolean) as string[])]
  }
  const promosDe = (f: object): string[] => (f as { _codigosPromocion?: string[] })._codigosPromocion || []
  const pasaFiltrosTabla = (f: { conductor_id: string; grupo_flota?: string | null; permiso_efectivo?: string | null }) => {
    if (filtroTarifa.length > 0 && !tarifasDe(f).some(t => filtroTarifa.includes(t))) return false
    if (filtroPromo.length > 0) {
      const promos = promosDe(f)
      const pasa = filtroPromo.some(v =>
        v === 'con' ? promos.length > 0 : v === 'sin' ? promos.length === 0 : promos.includes(v))
      if (!pasa) return false
    }
    if (!pasaGruposConductor(f)) return false
    if (filtroEfectivo.length > 0 && !filtroEfectivo.includes(f.permiso_efectivo || '')) return false
    return true
  }
  /** Empresa, app, licencia y turno (los grupos del filtro de la columna Conductor) */
  const pasaGruposConductor = (f: { conductor_id: string; grupo_flota?: string | null }) => {
    if (filtroEmpresa.length > 0 && !filtroEmpresa.includes(f.grupo_flota || '')) return false
    if (filtroApp.length > 0) {
      const apps = appsPorConductor.get(f.conductor_id)
      if (!apps || !filtroApp.some(a => apps[a])) return false
    }
    if (filtroLicencia.length > 0 && !filtroLicencia.includes(licenciaPorConductor.get(f.conductor_id)?.categoria || '')) return false
    if (filtroTurno.length > 0 && !turnosDe(f).some(t => filtroTurno.includes(t))) return false
    return true
  }
  // Mapa de grupo ganador por DNI (vista previa) - ref para compartir entre funciones
  const grupoFlotaGanadorVPRef = useRef<Map<string, string | null>>(new Map())

  // Modal de desglose de días
  const [showDiasModal, setShowDiasModal] = useState(false)

  const [diasModalData, setDiasModalData] = useState<{
    conductorId: string
    conductorNombre: string
    conductorDni: string
    /** true si el conductor ya venia con un vehiculo al empezar la semana: entonces
     *  no hubo entrega, solo un cambio de asignacion, y no corresponde el descuento
     *  por hora de entrega. Lo calcula cargarDesgloseDias con el MISMO criterio que
     *  Vista Previa y Recalculo, para que la pantalla no contradiga a la factura. */
    veniaConVehiculo: boolean
    totalDias: number
    dias: {
      fecha: string
      diaSemana: string
      horario: string
      trabajado: boolean
      postBaja?: boolean
      gnc?: boolean
      tipoTarifa?: 'antigua' | 'nueva'
      /** Regla de cierre de asignación aplicada ese día */
      /** Vehículo fuera de servicio ese día. `descuento` es lo que se descuenta de verdad
       *  (tope: 1 turno por día sumando el descuento por hora de entrega); `descuentoRegla`
       *  es lo que correspondía sin el tope. */
      cierre?: { hora: string; tipo: 'nocturno' | 'diurno' | 'cargo'; descuento: number; descuentoRegla: number }
    }[]
    historial: {
      fechaInicio: string
      fechaFin: string
      padreEstado: string
      conductorEstado?: string
      horario: string
      dias: number
      nota: string
      horaEntrega?: string
      nuevaEnSemana?: boolean
      patente?: string
      tieneGnc?: boolean
      grupoFlota?: string | null
    }[]
    devolucion?: {
      fecha_programada: string | null
      fecha_devolucion: string | null
      estado: string
      ultimo_dia_cobro: string | null
      observaciones: string | null
      fecha_baja: string | null
    } | null
    fechaBaja?: string | null   // fecha_terminacion del conductor (baja), aunque no haya devolución
    preciosPorCodigo?: Record<string, number>
  } | null>(null)
  const [loadingDias, setLoadingDias] = useState(false)

  // Modal de historial de asignaciones (completo, todas las asignaciones del conductor)
  const [showHistorialModal, setShowHistorialModal] = useState(false)
  const [loadingHistorial, setLoadingHistorial] = useState(false)
  const [historialModalData, setHistorialModalData] = useState<{
    conductorNombre: string
    conductorDni: string
    asignaciones: {
      id: string
      vehiculoPatente: string
      horario: string
      estado: string
      padreEstado: string
      fechaInicio: string
      fechaFin: string | null
      modalidad: string
      grupoFlota?: string | null
    }[]
  } | null>(null)

  // Popup cobro app Cabify
  const [cobroAppPopup, setCobroAppPopup] = useState<{
    nombre: string
    cobroApp: number
    alquiler: number
    garantia: number
    tieneRegistroCabify: boolean
  } | null>(null)

  // Modal de detalle
  const [showDetalle, setShowDetalle] = useState(false)
  const [detalleFacturacion, setDetalleFacturacion] = useState<FacturacionConductor | null>(null)
  const [detalleItems, setDetalleItems] = useState<FacturacionDetalle[]>([])
  const [exportingPdf, setExportingPdf] = useState(false)
  const [detallePagos, setDetallePagos] = useState<{
    id: string
    monto: number
    referencia: string | null
    semana: number
    anio: number
    fecha_pago: string
    tipo_cobro: string
  }[]>([])

  // Desglose del saldo anterior: saldo previo + pago manual/efectivo = resultado.
  // Solo display; se lee del kardex (control_saldos). No afecta cálculos.
  // Desglose visual del saldo anterior del modal de detalle.
  //   saldoPrevio: saldo antes de los pagos listados (positivo = deuda, negativo = a favor).
  //   cierreSemana: si viene, saldoPrevio es el saldo al cierre de esa semana y `pagos`
  //   son los pagos hechos DURANTE la semana facturada (no son saldo anterior).
  const [detalleSaldoBreakdown, setDetalleSaldoBreakdown] = useState<{
    saldoPrevio: number
    pagos: PagoSemana[]
    resultado: number
    cierreSemana: number | null
    // Deuda que pasó a cuotas (P010) en esta semana: se resta del saldo anterior.
    fraccionamiento?: { monto: number; cuotas: number; fecha: string } | null
  } | null>(null)



  // Memoized filtered detalle items to avoid recalculation on each render
  const detalleCargos = useMemo(() => detalleItems.filter(d => !d.es_descuento && d.total !== 0), [detalleItems])
  const detalleDescuentos = useMemo(() => detalleItems.filter(d => d.es_descuento && d.total !== 0), [detalleItems])
  // Códigos de las promociones de la factura (chips). La línea en $0 del pago diario B1
  // (sin pagos en la semana) no se muestra en el detalle ni en el PDF.
  // El de los pagos diarios B1 (PRM02) tampoco se muestra como chip (solo visual).
  const detallePromociones = useMemo(() => {
    const lineas = detalleItems.filter(d => d.referencia_tipo === REFERENCIA_PROMOCION && !esPagoPromocionB1(d.descripcion))
    return { codigos: [...new Set(lineas.map(d => d.concepto_codigo).filter(Boolean))] }
  }, [detalleItems])

  // Conceptos faltantes: peajes y saldo que no están como items pero deben mostrarse
  // Si tiene telepase, peajes = 0, no se cobra, no se muestra, no existe
  const conceptosFaltantes = useMemo(() => {
    if (!detalleFacturacion) return { peajes: 0, saldo: 0 }
    const tieneItemPeajes = detalleItems.some(d => d.concepto_codigo === 'P005')
    const tieneItemSaldo = detalleItems.some(d => d.concepto_codigo === 'SALDO')
    const tieneTelepase = detalleFacturacion.tiene_telepase === true
    return {
      peajes: (!tieneItemPeajes && !tieneTelepase) ? (detalleFacturacion.monto_peajes || 0) : 0,
      saldo: !tieneItemSaldo ? (detalleFacturacion.saldo_anterior || 0) : 0,
    }
  }, [detalleFacturacion, detalleItems])

  // Total real: usar el mismo total_a_pagar que muestra la tabla
  const totalRealDetalle = useMemo(() => {
    if (!detalleFacturacion) return 0
    return detalleFacturacion.total_a_pagar
  }, [detalleFacturacion])

  // Table instance and filters
  const [tableInstance, setTableInstance] = useState<Table<FacturacionConductor> | null>(null)
  const [exportingExcel, setExportingExcel] = useState(false)
  // Filtros de tipo/estado removidos - no agregaban valor

  // Filtros Excel por columna
  const [conductorFilter, setConductorFilter] = useState<string[]>([])
  const [tipoFilter] = useState<string[]>([])
  const [patenteFilter] = useState<string[]>([])
  const [openColumnFilter, setOpenColumnFilter] = useState<string | null>(null)

  // RIT Preview mode
  const [showRITPreview, setShowRITPreview] = useState(false)
  const [ritPreviewData, setRitPreviewData] = useState<RITPreviewRow[]>([])
  const [loadingRITPreview, setLoadingRITPreview] = useState(false)

  // Recalcular período abierto
  const [recalculando, setRecalculando] = useState(false)
  const [recalculandoProgreso, setRecalculandoProgreso] = useState({ actual: 0, total: 0, nombre: '' })
  // Llave de la ejecución en curso (fencing token). Toda escritura de cierre
  // exige coincidencia, para que un proceso zombie que despierta tarde no
  // libere ni pise la corrida de otra persona.
  const lockTokenRef = useRef<string | null>(null)
  const [desbloqueando, setDesbloqueando] = useState(false)

  // Cerrar período
  const [cerrando, setCerrando] = useState(false)
  // Período (id) que se recalculó completo en esta sesión. Cerrar Período exige
  // haber recalculado antes (pedido 2026-10-22); un recálculo incompleto o con error no cuenta.
  const [periodoRecalculadoId, setPeriodoRecalculadoId] = useState<string | null>(null)

  // Exportar SiFactura
  const [exportingSiFactura, setExportingSiFactura] = useState(false)

  // Exportar Facturación Cabify
  const [exportingCabify, setExportingCabify] = useState(false)

  // Cabify Preview mode
  const [showCabifyPreview, setShowCabifyPreview] = useState(false)
  const [cabifyPreviewData, setCabifyPreviewData] = useState<CabifyPreviewRow[]>([])
  const [loadingCabifyPreview, setLoadingCabifyPreview] = useState(false)

  // SiFactura Preview mode
  const [showSiFacturaPreview, setShowSiFacturaPreview] = useState(false)
  const [siFacturaPreviewData, setSiFacturaPreviewData] = useState<FacturacionPreviewRow[]>([])
  const [loadingSiFacturaPreview, setLoadingSiFacturaPreview] = useState(false)

  const [conceptosPendientes, setConceptosPendientes] = useState<ConceptoPendiente[]>([])
  const [conceptosNomina, setConceptosNomina] = useState<ConceptoNomina[]>([])
  // % de IVA por codigo de concepto. NO todos son 21% (P003 Garantia esta al 0%),
  // por eso el desglose de cada linea usa la tasa de su propio concepto.
  const ivaPorCodigo = useMemo(
    () => new Map((conceptosNomina || []).map((c: any) => [c.codigo, Number(c.iva_porcentaje) || 0])),
    [conceptosNomina]
  )
  // Periodo de cada concepto, tomado del sufijo de su descripcion
  // ("ALQUILER DE VEHICULO DIURNO ENE-26" -> "ENE-26"). Mismo criterio que
  // tarifaConceptos.extraerPeriodo en el modulo de onboarding.
  const periodoPorCodigo = useMemo(() => {
    const mapa = new Map<string, string>()
    for (const c of (conceptosNomina || []) as any[]) {
      const ultima = String(c.descripcion || '').trim().split(/\s+/).pop() || ''
      if (/^[A-Za-zÁÉÍÓÚÑ]{3}-\d{2}$/.test(ultima)) mapa.set(c.codigo, ultima.toUpperCase())
    }
    return mapa
  }, [conceptosNomina])

  // Parámetros de la regla de cierre de asignación (ver utils/cierreAsignacion.ts)
  const [paramsCierre, setParamsCierre] = useState<ParamsCierre>(CIERRE_DEFAULTS)

  // Parámetros de descuento por hora de entrega
  const [horasCorteTurno, setHorasCorteTurno] = useState({
    diurno: 12,        // Hora corte diurno (si entrega >= esta hora, descuento completo)
    cargo: 14,         // Hora corte a cargo (si entrega >= esta hora, descuento medio turno)
    descDiurnoAntes: 0.5,   // Descuento medio turno si entrega diurna antes del corte
    descDiurnoDespues: 1,   // Descuento si entrega después del corte diurno
    descCargoDespues: 0.5,  // Descuento si entrega después del corte cargo
  })

  // Cargar Pagos Cabify (desde Excel)
  const [showCabifyPagosPreview, setShowCabifyPagosPreview] = useState(false)
  const [cabifyPagosData, setCabifyPagosData] = useState<{
    conductor_nombre: string
    conductor_dni: string
    patente: string
    importe_contrato: number
    disponible: number       // Col P - disponible para descontar
    importe_descontar: number // Col Q - lo que se descuenta
    saldo_adeudado: number   // Col R - lo que queda
    total_a_pagar: number    // de facturacion_conductores
    facturacion_id: string
    conductor_id: string
    conductor_cuit: string
    monto_cobrado: number    // ya cobrado previamente
    posteriores?: number     // pagos/ajustes cargados después del cálculo de la factura (se suman al saldo)
  }[]>([])
  const [loadingCabifyPagos, setLoadingCabifyPagos] = useState(false)
  const [procesandoCabifyPagos, setProcesandoCabifyPagos] = useState(false)
  const cabifyFileInputRef = useRef<HTMLInputElement>(null)

  // Cargar Pagos DiDi (Excel de retenciones de DiDi, ver utils/pagosDidi.ts)
  const [showDidiPagosPreview, setShowDidiPagosPreview] = useState(false)
  const [didiPagosData, setDidiPagosData] = useState<PagoDidiFila[]>([])
  const [didiNoCruzados, setDidiNoCruzados] = useState<NoCruzadoDidi[]>([])
  const [didiIgnoradas, setDidiIgnoradas] = useState(0)
  const [loadingDidiPagos, setLoadingDidiPagos] = useState(false)
  const [procesandoDidiPagos, setProcesandoDidiPagos] = useState(false)
  const didiFileInputRef = useRef<HTMLInputElement>(null)

  // Aviso "igual a la semana anterior" de la vista previa de Pagos Cabify / DiDi. Mientras
  // esté, Confirmar Pagos abre el aviso para decidir: "Cargar igualmente" o "Cancelar carga".
  const [avisoPagosRepetidos, setAvisoPagosRepetidos] = useState<AvisoPagosRepetidos | null>(null)

  // Default: semana actual (inicializada en useState)

  // Cargar facturaciones cuando cambia la semana
  useEffect(() => {
    // Esperar a que el contexto de sede termine de cargar para evitar race condition
    // (sedeActualId empieza null y luego cambia al valor real de localStorage)
    if (sedeLoading) return
    // Resetear modo vista previa al cambiar de semana
    setModoVistaPrevia(false)
    setVistaPreviaData([])
    setBuscarConductor('')
    cargarFacturacion()
  }, [semanaActual, sedeActualId, sedeLoading, sedeUsuario?.id])

  // Saldo anterior separado por conductor (cierre semana previa + pagos de esta semana),
  // para la columna "Saldo Ant." y los Excel. Solo visual: no cambia saldo_anterior.
  const [saldosSeparados, setSaldosSeparados] = useState<Map<string, SaldoSeparado>>(new Map())
  useEffect(() => {
    let cancelado = false
    // Todos: también los de saldo 0, que pueden haber pagado toda la deuda en la semana
    const conSaldo = facturaciones
    if (conSaldo.length === 0) {
      setSaldosSeparados(new Map())
      return
    }
    const inicioSemana = new Date(`${format(semanaActual.inicio, 'yyyy-MM-dd')}T00:00:00-03:00`)
    const semanaFacturada = { semana: getISOWeek(semanaActual.inicio), anio: getISOWeekYear(semanaActual.inicio) }
    const ids = [...new Set(conSaldo.map(f => f.conductor_id))]
    void (async () => {
      try {
        // Solo hacen falta los movimientos desde el inicio de la semana: si el saldo que
        // tomó la facturación es de antes, no hay pagos de la semana que separar.
        const movs: any[] = []
        for (let k = 0; k < ids.length; k += 200) {
          const { data, error } = await (supabase.from('control_saldos') as any)
            .select('conductor_id, tipo_movimiento, saldo_pendiente, monto_movimiento, referencia, created_at, semana, anio')
            .in('conductor_id', ids.slice(k, k + 200))
            .gte('created_at', inicioSemana.toISOString())
            .order('created_at', { ascending: false })
          if (error) throw error
          movs.push(...(data || []))
        }
        const porConductor = new Map<string, any[]>()
        for (const m of movs) {
          const lista = porConductor.get(m.conductor_id)
          if (lista) lista.push(m)
          else porConductor.set(m.conductor_id, [m])
        }
        const resultado = new Map<string, SaldoSeparado>()
        for (const f of conSaldo) {
          const sep = separarPagosSemana(f.saldo_anterior, porConductor.get(f.conductor_id) || [], inicioSemana.getTime(), semanaFacturada)
          if (sep) resultado.set(f.conductor_id, sep)
        }
        if (!cancelado) setSaldosSeparados(resultado)
      } catch (error) {
        console.error('Error separando pagos de la semana:', error)
        if (!cancelado) setSaldosSeparados(new Map())
      }
    })()
    return () => { cancelado = true }
  }, [facturaciones, semanaActual])

  // Saldo de cada conductor al cierre de la semana anterior, con la misma regla que Saldos
  // (histórico por semana cerrada). Para el modal Importe Generado: deuda al cierre, menos lo
  // pagado en esta semana, igual al saldo que entró en la factura.
  const [cierreSemanaAnterior, setCierreSemanaAnterior] = useState<{ semana: number; mapa: Map<string, number> } | null>(null)
  useEffect(() => {
    let cancelado = false
    setCierreSemanaAnterior(null)
    const ids = [...new Set([...facturaciones, ...vistaPreviaData].map(f => f.conductor_id))]
    if (ids.length === 0) return
    const anterior = subWeeks(semanaActual.inicio, 1)
    const semana = getISOWeek(anterior)
    cargarSaldosAlCierre(ids, semana, getISOWeekYear(anterior))
      .then(mapa => { if (!cancelado) setCierreSemanaAnterior({ semana, mapa }) })
      .catch(error => console.error('Error cargando el saldo al cierre de la semana anterior:', error))
    return () => { cancelado = true }
  }, [facturaciones, vistaPreviaData, semanaActual])

  // Pagos cargados a mano con la semana mirada (efectivo, transferencias, DiDi a mano).
  // Para el modal Importe Generado: cuentan como cobrado de la semana.
  // Y los ajustes, cancelaciones de fraccionado y demás movimientos de la semana que cambian
  // la deuda sin ser cargo de la factura ni cobro (suman o restan al total a cobrar).
  const [pagosManualesSemana, setPagosManualesSemana] = useState<Map<string, PagosManualesSemana> | null>(null)
  const [otrosMovimientosSemana, setOtrosMovimientosSemana] = useState<Map<string, OtrosMovimientosSemana> | null>(null)
  useEffect(() => {
    let cancelado = false
    setPagosManualesSemana(null)
    setOtrosMovimientosSemana(null)
    const ids = [...new Set([...facturaciones, ...vistaPreviaData].map(f => f.conductor_id))]
    if (ids.length === 0) return
    const semana = getISOWeek(semanaActual.inicio)
    const anio = getISOWeekYear(semanaActual.inicio)
    Promise.all([cargarPagosManualesSemana(ids, semana, anio), cargarOtrosMovimientosSemana(ids, semana, anio)])
      .then(([pagos, otros]) => {
        if (cancelado) return
        setPagosManualesSemana(pagos)
        setOtrosMovimientosSemana(otros)
      })
      .catch(error => console.error('Error cargando los movimientos de la semana:', error))
    return () => { cancelado = true }
  }, [facturaciones, vistaPreviaData, semanaActual])

  // Importe Generado de la semana (tarjeta y modal).
  // Total a cobrar = cargos de la semana - descuentos + deuda al cierre de la semana anterior
  // - saldo a favor al cierre de la semana anterior + ajustes y otros movimientos de la semana.
  // Cobrado = efectivo y transferencias cargados con esta semana + Cabify y DiDi de esta semana
  // (llegan después del cierre, pero son de esta semana).
  // Se parte de la deuda al cierre y no del saldo que entró en la factura porque el efectivo
  // pagado antes de calcular la factura ya bajó ese saldo: contarlo como cobrado sería
  // contarlo dos veces. Mientras el cierre no cargó, se usa el saldo de la factura sin efectivo.
  const resumenCobroSemana = (lista: FacturacionConductor[]) => {
    const cierre = cierreSemanaAnterior
    const manuales = pagosManualesSemana
    const otrosMov = otrosMovimientosSemana
    const conCierre = !!cierre && !!manuales && !!otrosMov
    const filas = lista.map(f => {
      const alquiler = f.subtotal_alquiler || 0
      const garantia = f.subtotal_garantia || 0
      const toshipass = f.monto_toshipass || 0
      // Incidencias, multas y demás cargos, menos los descuentos (incidencias y tickets a favor,
      // promociones). Puede quedar negativo si los descuentos superan a los cargos extra.
      const extra = Math.max(0, (f.subtotal_cargos || 0) - alquiler - garantia - toshipass) -
        (f.subtotal_descuentos || 0)
      // Saldo con el que arrancó la semana: deuda o saldo a favor (este último resta)
      const saldoInicio = conCierre ? -(cierre.mapa.get(f.conductor_id) ?? 0) : (f.saldo_anterior || 0)
      const deuda = Math.max(0, saldoInicio)
      const favor = Math.max(0, -saldoInicio)
      const manual = conCierre ? manuales.get(f.conductor_id) : undefined
      const didiExcel = pagosDidiMap.get(f.conductor_id) || 0
      const cabify = (pagosCabifyMap.get(f.conductor_id) || 0) - didiExcel
      const didi = didiExcel + (manual?.didi || 0)
      const efectivo = manual?.efectivo || 0
      const otroMov = conCierre ? otrosMov.get(f.conductor_id) : undefined
      const otros = otroMov?.efecto || 0
      const debe = alquiler + garantia + toshipass + extra + deuda - favor + otros
      return { f, alquiler, garantia, toshipass, extra, deuda, favor, otros, otrosCantidad: otroMov?.cantidad || 0,
        cabify, didi, efectivo, debe,
        cobrado: cabify + didi + efectivo, pagosManuales: manual?.cantidad || 0 }
    })
    const sumar = (k: 'alquiler' | 'garantia' | 'toshipass' | 'extra' | 'deuda' | 'favor' | 'otros' | 'otrosCantidad' | 'cabify' | 'didi' | 'efectivo' | 'debe' | 'cobrado' | 'pagosManuales') =>
      filas.reduce((s, x) => s + x[k], 0)
    const total = sumar('debe')
    const cobrado = sumar('cobrado')
    return {
      filas, conCierre, semanaCierre: cierre?.semana ?? null,
      alquiler: sumar('alquiler'), garantia: sumar('garantia'), toshipass: sumar('toshipass'),
      extra: sumar('extra'), deuda: sumar('deuda'), conDeuda: filas.filter(x => x.deuda > 0).length,
      favor: sumar('favor'), conFavor: filas.filter(x => x.favor > 0).length,
      otros: sumar('otros'), otrosCantidad: sumar('otrosCantidad'),
      cabify: sumar('cabify'), didi: sumar('didi'), efectivo: sumar('efectivo'),
      pagosManuales: sumar('pagosManuales'), total, cobrado,
      porcentaje: total > 0 ? Math.round((cobrado / total) * 100) : 0,
      hayPagosApps: pagosCabifyMap.size > 0,
    }
  }

  // Apps con las que pagó cada conductor (etiquetas "Cabify" / "DiDi" bajo el nombre).
  // Solo visual. La regla está en appsPagoService (la misma del Panel de conductores).
  const [appsPorConductor, setAppsPorConductor] = useState<Map<string, AppsPago>>(new Map())
  useEffect(() => {
    let cancelado = false
    if (facturaciones.length === 0 || modoVistaPrevia) {
      setAppsPorConductor(new Map())
      return
    }
    const ids = facturaciones.map(f => f.conductor_id)
    cargarAppsPagoSemana(format(semanaActual.inicio, 'yyyy-MM-dd'), ids)
      .then(resultado => { if (!cancelado) setAppsPorConductor(resultado) })
      .catch(error => {
        console.error('Error cargando pagos por app:', error)
        if (!cancelado) setAppsPorConductor(new Map())
      })
    return () => { cancelado = true }
  }, [facturaciones, semanaActual, modoVistaPrevia])

  // Categoría de licencia actual de cada conductor (chip B1 / D1 / Otros bajo el nombre).
  // Solo visual: no cambia ningún cálculo.
  const [licenciaPorConductor, setLicenciaPorConductor] = useState<Map<string, { categoria: string | null; otra: string | null }>>(new Map())
  useEffect(() => {
    let cancelado = false
    const ids = [...new Set((modoVistaPrevia ? vistaPreviaData : facturaciones).map(f => f.conductor_id).filter(Boolean))]
    if (ids.length === 0) {
      setLicenciaPorConductor(new Map())
      return
    }
    ;(async () => {
      const mapa = new Map<string, { categoria: string | null; otra: string | null }>()
      for (let i = 0; i < ids.length; i += 200) {
        const { data, error } = await (supabase.from('conductores') as any)
          .select('id, categoria_licencia, categoria_licencia_otra')
          .in('id', ids.slice(i, i + 200))
        if (error) throw error
        for (const c of (data || []) as any[]) mapa.set(c.id, { categoria: c.categoria_licencia, otra: c.categoria_licencia_otra })
      }
      if (!cancelado) setLicenciaPorConductor(mapa)
    })().catch(error => {
      console.error('Error cargando licencias de conductores:', error)
      if (!cancelado) setLicenciaPorConductor(new Map())
    })
    return () => { cancelado = true }
  }, [facturaciones, vistaPreviaData, modoVistaPrevia])

  // Cargar conceptos de nómina y parámetros de descuento al montar
  useEffect(() => {
    async function cargarConceptos() {
      const { data } = await supabase
        .from('conceptos_nomina')
        .select('id, codigo, descripcion, tipo, es_variable, iva_porcentaje, precio_base, precio_final')
        .eq('activo', true)
        .order('codigo')

      if (data) {
        setConceptosNomina(data as ConceptoNomina[])
      }
    }
    async function cargarParametrosDescuento() {
      const claves = [
        'hora_corte_diurno', 'hora_corte_cargo',
        'descuento_diurno_antes', 'descuento_diurno_despues',
        'descuento_cargo_despues',
        'hora_corte_cierre_diurno', 'descuento_diurno_cierre', 'descuento_cargo_cierre',
      ]
      const { data } = await supabase
        .from('parametros_sistema')
        .select('clave, valor')
        .eq('modulo', 'facturacion')
        .in('clave', claves)

      // Auto-crear parámetros faltantes si no existen
      const defaults: Record<string, { valor: string; tipo: string; descripcion: string }> = {
        hora_corte_diurno: { valor: '12', tipo: 'number', descripcion: 'Hora corte entrega diurno. Si entrega >= esta hora, descuento turno completo' },
        hora_corte_cargo: { valor: '14', tipo: 'number', descripcion: 'Hora corte entrega a cargo. Si entrega >= esta hora, descuento medio turno' },
        descuento_diurno_antes: { valor: '0.5', tipo: 'number', descripcion: 'Descuento (turnos) si entrega diurna antes del corte (medio turno)' },
        descuento_diurno_despues: { valor: '1', tipo: 'number', descripcion: 'Descuento (turnos) si entrega diurna despues del corte' },
        descuento_cargo_despues: { valor: '0.5', tipo: 'number', descripcion: 'Descuento (turnos) si entrega a cargo despues del corte' },
        hora_corte_cierre_diurno: { valor: String(CIERRE_DEFAULTS.horaCorteDiurno), tipo: 'number', descripcion: 'Vehiculo fuera de servicio: si se cierra antes de esta hora, al diurno se le descuenta (ver descuento_diurno_cierre)' },
        descuento_diurno_cierre: { valor: String(CIERRE_DEFAULTS.descuentoDiurno), tipo: 'number', descripcion: 'Vehiculo fuera de servicio: descuento (turnos) al diurno si se cierra antes del corte' },
        descuento_cargo_cierre: { valor: String(CIERRE_DEFAULTS.descuentoCargo), tipo: 'number', descripcion: 'Vehiculo fuera de servicio: descuento (turnos) al conductor a cargo' },
      }
      const existentes = new Set((data || []).map((p: any) => p.clave))
      const faltantes = claves.filter(c => !existentes.has(c))
      if (faltantes.length > 0) {
        const inserts = faltantes.map(clave => ({
          modulo: 'facturacion',
          clave,
          valor: defaults[clave].valor,
          tipo: defaults[clave].tipo,
          descripcion: defaults[clave].descripcion,
          activo: true,
        }))
        await supabase.from('parametros_sistema').insert(inserts)
      }

      // Leer valores (incluidos los recién creados)
      const params: Record<string, string> = {}
      if (data) data.forEach((p: any) => { params[p.clave] = p.valor })
      // Completar con defaults para los recién creados
      faltantes.forEach(c => { params[c] = defaults[c].valor })

      setHorasCorteTurno(prev => ({
        diurno: params.hora_corte_diurno ? parseInt(params.hora_corte_diurno) : prev.diurno,
        cargo: params.hora_corte_cargo ? parseInt(params.hora_corte_cargo) : prev.cargo,
        descDiurnoAntes: params.descuento_diurno_antes != null ? parseFloat(params.descuento_diurno_antes) : prev.descDiurnoAntes,
        descDiurnoDespues: params.descuento_diurno_despues != null ? parseFloat(params.descuento_diurno_despues) : prev.descDiurnoDespues,
        descCargoDespues: params.descuento_cargo_despues != null ? parseFloat(params.descuento_cargo_despues) : prev.descCargoDespues,
      }))
      const horaCorteCierreDiurno = Number.parseInt(params.hora_corte_cierre_diurno ?? '', 10)
      const descDiurnoCierre = Number.parseFloat(params.descuento_diurno_cierre ?? '')
      const descCargoCierre = Number.parseFloat(params.descuento_cargo_cierre ?? '')
      setParamsCierre({
        horaCorteDiurno: Number.isFinite(horaCorteCierreDiurno) ? horaCorteCierreDiurno : CIERRE_DEFAULTS.horaCorteDiurno,
        descuentoDiurno: Number.isFinite(descDiurnoCierre) ? descDiurnoCierre : CIERRE_DEFAULTS.descuentoDiurno,
        descuentoCargo: Number.isFinite(descCargoCierre) ? descCargoCierre : CIERRE_DEFAULTS.descuentoCargo,
      })
    }
    cargarConceptos()
    cargarParametrosDescuento()
  }, [])

  // Realtime: actualizar badge GNC cuando cambia en tabla vehiculos
  useEffect(() => {
    const channel = supabase
      .channel('vehiculos-gnc-changes')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'vehiculos' }, (payload) => {
        const updated = payload.new as { patente?: string; gnc?: boolean }
        if (updated.patente == null) return
        const patente = updated.patente
        const gnc = updated.gnc === true

        setVistaPreviaData(prev => prev.map(f =>
          f.vehiculo_patente === patente ? { ...f, tiene_gnc: gnc } : f
        ))
        setFacturaciones(prev => prev.map(f =>
          f.vehiculo_patente === patente ? { ...f, tiene_gnc: gnc } : f
        ))
      })
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [])

  // Cerrar dropdown de filtro al hacer click fuera
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest('.dt-filter-dropdown') || target?.closest('.dt-filter-btn')) return
      if (openColumnFilter) setOpenColumnFilter(null)
    }
    document.addEventListener('click', handleClickOutside)
    return () => document.removeEventListener('click', handleClickOutside)
  }, [openColumnFilter])

  // Datos para filtros (usar facturaciones o vistaPreviaData según modo)
  const datosParaFiltros = modoVistaPrevia ? vistaPreviaData : facturaciones

  // Listas de valores únicos para filtros Excel
  // Solo los que cumplen lo marcado de Empresa, App, Licencia y Turno (con Diurno marcado no
  // aparecen nocturnos). Los nombres ya elegidos se muestran igual, para poder destildarlos.
  const conductoresUnicos = useMemo(() =>
    [...new Set([
      ...datosParaFiltros.filter(pasaGruposConductor).map(f => f.conductor_nombre),
      ...conductorFilter,
    ].filter(Boolean))].sort() as string[]
    // pasaGruposConductor depende de estos filtros y mapas
    // eslint-disable-next-line react-hooks/exhaustive-deps
  , [datosParaFiltros, filtroEmpresa, filtroApp, filtroLicencia, filtroTurno, appsPorConductor, licenciaPorConductor, conductorFilter])
  const empresasUnicas = useMemo(() =>
    [...new Set(datosParaFiltros.map(f => f.grupo_flota || '').filter(Boolean))].sort() as string[]
  , [datosParaFiltros])
  const opcionesFiltroAlquiler = useMemo(() => {
    const tarifas = new Set<string>()
    const promos = new Set<string>()
    datosParaFiltros.forEach(f => {
      tarifasDe(f).forEach(t => tarifas.add(t))
      promosDe(f).forEach(c => promos.add(c))
    })
    return [
      ...[...tarifas].sort().map(t => ({ value: `tarifa:${t}`, label: `Tarifa · ${t}` })),
      { value: 'promo:con', label: 'Promo · Con promo' },
      { value: 'promo:sin', label: 'Promo · Sin promo' },
      ...[...promos].sort().map(c => ({ value: `promo:${c}`, label: `Promo · ${c}` })),
    ]
    // tarifasDe depende de periodoPorCodigo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datosParaFiltros, periodoPorCodigo])
  // Valores con prefijo para distinguir empresa / app / nombre dentro del mismo filtro
  const opcionesFiltroConductor = useMemo(() => [
    ...empresasUnicas.map(e => ({ value: `empresa:${e}`, label: `Empresa · ${e}` })),
    { value: 'app:cabify', label: 'App · Cabify' },
    { value: 'app:didi', label: 'App · DiDi' },
    { value: 'licencia:B1', label: 'Licencia · B1' },
    { value: 'licencia:D1', label: 'Licencia · D1' },
    { value: 'turno:diurno', label: 'Turno · Diurno' },
    { value: 'turno:nocturno', label: 'Turno · Nocturno' },
    { value: 'turno:cargo', label: 'Turno · A cargo (24 h)' },
    ...conductoresUnicos,
  ], [empresasUnicas, conductoresUnicos])

  // Cargar desglose de días para un conductor específico
  async function cargarDesgloseDias(conductorId: string, conductorNombre: string, conductorDni: string, _turnosCobrados: number) {
    setShowDiasModal(true)
    setLoadingDias(true)
    setDiasModalData(null)

    // En Vista Previa los IDs vienen con prefijo 'preview-'
    const realConductorId = conductorId.startsWith('preview-') ? conductorId.replace('preview-', '') : conductorId

    try {
      const fechaInicio = periodo?.fecha_inicio || format(semanaActual.inicio, 'yyyy-MM-dd')
      const fechaFin = periodo?.fecha_fin || format(semanaActual.fin, 'yyyy-MM-dd')
      const semanaInicio = parseISO(fechaInicio)
      const semanaFin = parseISO(fechaFin)

      // Si el período está ABIERTO (vista previa / en curso), contar solo hasta hoy.
      // Si está CERRADO, mostrar la semana completa. Esto es independiente del ID:
      // después de Recalcular el ID deja de ser 'preview-' pero el período sigue abierto
      // y debe seguir mostrando solo lo transcurrido.
      const periodoAbierto = (periodo?.estado || 'abierto').toLowerCase() !== 'cerrado'
      let limiteConteo: Date
      if (periodoAbierto) {
        const hoyArgStr = argDateFmt.format(new Date())
        const hoyDesglose = parseISO(hoyArgStr + 'T00:00:00')
        limiteConteo = hoyDesglose < semanaFin ? hoyDesglose : semanaFin
      } else {
        limiteConteo = semanaFin
      }

      const [{ data: asignacionesCond }, { data: conductorDesglose }, { data: devolucionProgData }, { data: gncHistorialDesglose }] = await Promise.all([
        (supabase
          .from('asignaciones_conductores') as any)
          .select(`
            id, conductor_id, horario, fecha_inicio, fecha_fin, estado, tipo_tarifa,
            asignaciones!inner(id, horario, estado, fecha_inicio, fecha_fin, vehiculo_id, tipo_tarifa, notas, vehiculos(patente, gnc, grupo_flota, updated_at))
          `)
          .eq('conductor_id', realConductorId)
          .or(FILTRO_FILAS_CONDUCTOR_QUE_CUENTAN),
        supabase.from('conductores').select('fecha_terminacion').eq('id', realConductorId).maybeSingle(),
        // Buscar devolucion en programaciones_onboarding (donde se guarda ultimo_dia_cobro)
        (supabase as any)
          .from('programaciones_onboarding')
          .select('fecha_cita, estado, ultimo_dia_cobro, observaciones, devolucion_vehiculo')
          .eq('devolucion_vehiculo', true)
          .or(`conductor_id.eq.${realConductorId},conductor_diurno_id.eq.${realConductorId},conductor_nocturno_id.eq.${realConductorId}`)
          .order('created_at', { ascending: false })
          .limit(1),
        // Historial GNC de vehículos asignados a este conductor
        (async () => {
          const { data: acsForGnc } = await (supabase.from('asignaciones_conductores') as any)
            .select('asignaciones!inner(vehiculo_id)')
            .eq('conductor_id', realConductorId)
            .in('estado', ['asignado', 'activo', 'activa', 'finalizado', 'finalizada', 'completado'])
          const vids = [...new Set((acsForGnc || []).map((a: any) => a.asignaciones?.vehiculo_id).filter(Boolean))]
          if (vids.length === 0) return { data: [] }
          return (supabase.from('vehiculos_gnc_historial') as any)
            .select('vehiculo_id, accion, fecha')
            .in('vehiculo_id', vids)
            .order('fecha', { ascending: false })
        })()
      ])

      // Tope por fecha_terminacion del conductor
      const fechaTermDesglose = conductorDesglose?.fecha_terminacion ? parseISO(conductorDesglose.fecha_terminacion) : null
      // Verificar si la devolución indica ultimo_dia_cobro='fecha_baja' o 'sin_cobro'
      const devProgDesglose = devolucionProgData && devolucionProgData.length > 0 ? devolucionProgData[0] : null
      const usarFechaBajaDesglose = devProgDesglose?.ultimo_dia_cobro === 'fecha_baja'
      const sinCobroDesglose = devProgDesglose?.ultimo_dia_cobro === 'sin_cobro'

      // Mapa historial GNC para desglose
      const gncHistorialMapDesglose = new Map<string, GncHistorialEntry[]>()
      for (const h of (gncHistorialDesglose || []) as GncHistorialEntry[]) {
        if (!gncHistorialMapDesglose.has(h.vehiculo_id)) gncHistorialMapDesglose.set(h.vehiculo_id, [])
        gncHistorialMapDesglose.get(h.vehiculo_id)!.push(h)
      }

      // Set de fechas que estaban en el rango de asignación pero se excluyeron por fecha de baja
      const diasPostBaja = new Set<string>()

      // Construir un Set de fechas cubiertas con su horario
      const diasNombres = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
      // fecha -> horario + gnc del vehiculo + tarifa vigente ese dia (antigua/nueva).
      // La tarifa se guarda por dia porque un conductor puede tener, dentro de la misma
      // semana, dias con tarifa antigua y dias con tarifa nueva (cambio de asignacion).
      const diasCubiertos = new Map<string, { horario: string; gnc: boolean; tipoTarifa: 'antigua' | 'nueva' }>()
      const historial: { fechaInicio: string; fechaFin: string; padreEstado: string; conductorEstado?: string; horario: string; dias: number; nota: string; horaEntrega?: string; nuevaEnSemana?: boolean; patente?: string; tieneGnc?: boolean; grupoFlota?: string | null }[] = []

      // Pre-scan: fechas de inicio efectivo de las asignaciones de este conductor.
      // Sirve para aplicar la misma regla de empalme que usan Vista Previa y Recalculo:
      // si otra asignacion EMPIEZA el dia en que esta TERMINA, ese dia cuenta para la nueva.
      // Sin esto el desglose repartia los dias distinto que la factura (el dia del empalme
      // se lo quedaba la asignacion que llegara primero, y la consulta no tiene ORDER BY).
      const fechasInicioAsigDesglose = new Set<string>()
      // Vehículo fuera de servicio (utils/cierreAsignacion.ts): fecha yyyy-MM-dd -> detalle para mostrar
      const cierresDesglose = new Map<string, { hora: string; tipo: 'nocturno' | 'diurno' | 'cargo'; descuento: number; descuentoRegla: number }>()
      // Descuentos de diurno / a cargo: se aplican al final, solo si ese día se cobra
      const pendientesCierreDes = new Map<string, { fecha: string; hora: string; tipo: 'diurno' | 'cargo'; descuento: number }>()
      // Ademas: el conductor ya venia con un vehiculo al empezar la semana. Es el
      // MISMO criterio que usan Vista Previa y Recalculo para eximir del descuento
      // por hora de entrega: un tramo que empezo ANTES de la semana y llega hasta el
      // primer dia o mas alla significa que no hubo entrega, solo un cambio de
      // asignacion. El desglose antes derivaba esto de `dias > 0` del historial, y
      // como la regla de empalme deja al tramo saliente en 0 dias, no lo veia y
      // mostraba un descuento que la factura no cobraba.
      let veniaConVehiculoDesglose = false
      for (const ac of (asignacionesCond || []) as any[]) {
        const asignacion = ac.asignaciones
        if (!asignacion) continue
        const estadoPadrePre = (asignacion.estado || '').toLowerCase()
        if (['programado', 'programada'].includes(estadoPadrePre)) continue
        if (['finalizada', 'cancelada', 'finalizado', 'cancelado'].includes(estadoPadrePre) && !asignacion.fecha_fin) continue
        if (!ac.fecha_inicio && !asignacion.fecha_inicio) continue
        const cIniPre = ac.fecha_inicio ? parseISO(toArgDate(ac.fecha_inicio)) : null
        const pIniPre = asignacion.fecha_inicio ? parseISO(toArgDate(asignacion.fecha_inicio)) : null
        const inicioEfectivoPre = cIniPre && pIniPre ? (cIniPre > pIniPre ? cIniPre : pIniPre) : (cIniPre || pIniPre)
        if (inicioEfectivoPre) fechasInicioAsigDesglose.add(format(inicioEfectivoPre, 'yyyy-MM-dd'))

        const cFinPre = ac.fecha_fin ? parseISO(toArgDate(ac.fecha_fin)) : null
        const pFinPre = asignacion.fecha_fin ? parseISO(toArgDate(asignacion.fecha_fin)) : null
        const finEfectivoPre = cFinPre && pFinPre ? (cFinPre < pFinPre ? cFinPre : pFinPre) : (cFinPre || pFinPre)
        if (inicioEfectivoPre && inicioEfectivoPre < semanaInicio && (!finEfectivoPre || finEfectivoPre >= semanaInicio)) {
          veniaConVehiculoDesglose = true
        }
      }

      for (const ac of (asignacionesCond || []) as any[]) {
        const asignacion = ac.asignaciones
        if (!asignacion) continue
        const patenteAsig = asignacion.vehiculos?.patente || ''

        const estadoPadre = (asignacion.estado || '').toLowerCase()
        const horarioRawDias = (ac.horario || asignacion.horario || '-').toLowerCase().trim()
        const horario = horarioRawDias === 'todo_dia' ? 'CARGO'
          : horarioRawDias === 'diurno' || horarioRawDias === 'd' ? 'DIURNO'
          : horarioRawDias === 'nocturno' || horarioRawDias === 'n' ? 'NOCTURNO'
          : horarioRawDias === 'turno' ? 'TURNO'
          : horarioRawDias.toUpperCase()
        const acInicioStr = ac.fecha_inicio ? toArgDate(ac.fecha_inicio) : 'NULL'
        // Mostrar fecha_fin del conductor si la tiene, sino la del padre (consistente con conteo de días)
        const acFinRaw = ac.fecha_fin || asignacion.fecha_fin || null
        const padreFinRaw = asignacion.fecha_fin || null
        const fechaFinMostrar = acFinRaw && padreFinRaw
          ? (acFinRaw < padreFinRaw ? acFinRaw : padreFinRaw)
          : (acFinRaw || padreFinRaw)
        const acFinStr = fechaFinMostrar ? toArgDate(fechaFinMostrar) : 'NULL'

        // Skip PROGRAMADO — asignación no ha iniciado, no cuenta para facturación
        if (['programado', 'programada'].includes(estadoPadre)) {
          historial.push({ fechaInicio: acInicioStr, fechaFin: acFinStr, padreEstado: estadoPadre, horario, dias: 0, nota: 'Programada (no iniciada)', patente: patenteAsig })
          continue
        }

        if (['finalizada', 'cancelada', 'finalizado', 'cancelado'].includes(estadoPadre) && !asignacion.fecha_fin) {
          historial.push({ fechaInicio: acInicioStr, fechaFin: acFinStr, padreEstado: estadoPadre, horario, dias: 0, nota: 'Huérfano (padre sin fecha_fin)', patente: patenteAsig })
          continue
        }
        // Skip huérfano sin fecha_inicio
        if (!ac.fecha_inicio && !asignacion.fecha_inicio) {
          historial.push({ fechaInicio: acInicioStr, fechaFin: acFinStr, padreEstado: estadoPadre, horario, dias: 0, nota: 'Huérfano (sin fecha_inicio)', patente: patenteAsig })
          continue
        }

        // Normalizar fechas a timezone Argentina para conteo correcto de días
        // Inicio: usar la fecha MÁS TARDÍA entre conductor y padre (Entrega Real)
        const conductorInicioD = ac.fecha_inicio ? parseISO(toArgDate(ac.fecha_inicio)) : null
        const padreInicioD = asignacion.fecha_inicio ? parseISO(toArgDate(asignacion.fecha_inicio)) : null
        const acInicio = conductorInicioD && padreInicioD
          ? (conductorInicioD > padreInicioD ? conductorInicioD : padreInicioD)
          : (conductorInicioD || padreInicioD || semanaInicio)
        // Fin: usar el MENOR entre fecha_fin del conductor y fecha_fin del padre
        // Si el conductor se dio de baja antes que termine la asignación padre,
        // solo se cuentan días hasta su propia fecha_fin
        const conductorFinD = ac.fecha_fin ? parseISO(toArgDate(ac.fecha_fin)) : null
        const padreFinD = asignacion.fecha_fin ? parseISO(toArgDate(asignacion.fecha_fin)) : null
        const acFin = conductorFinD && padreFinD
          ? (conductorFinD < padreFinD ? conductorFinD : padreFinD)
          : (conductorFinD || padreFinD || semanaFin)

        if (acFin < semanaInicio || acInicio > limiteConteo) {
          historial.push({ fechaInicio: acInicioStr, fechaFin: acFinStr, padreEstado: estadoPadre, horario, dias: 0, nota: 'Fuera de rango', patente: patenteAsig })
          continue
        }

        const efectivoInicio = acInicio < semanaInicio ? semanaInicio : acInicio
        const efectivoFinOriginal = acFin > limiteConteo ? limiteConteo : acFin
        let efectivoFin = efectivoFinOriginal
        // Aplicar fecha_terminacion como tope si el conductor tiene devolución con ultimo_dia_cobro='fecha_baja'
        if (fechaTermDesglose && usarFechaBajaDesglose && efectivoFin > fechaTermDesglose && acInicio <= fechaTermDesglose) {
          efectivoFin = fechaTermDesglose
          // Rastrear días excluidos por baja (entre fecha_baja+1 y fin original de asignación)
          const cursorBaja = new Date(fechaTermDesglose)
          cursorBaja.setDate(cursorBaja.getDate() + 1)
          while (cursorBaja <= efectivoFinOriginal) {
            diasPostBaja.add(format(cursorBaja, 'yyyy-MM-dd'))
            cursorBaja.setDate(cursorBaja.getDate() + 1)
          }
        }
        // Marcar visualmente días post-baja basándose en padre.fecha_fin (fecha devolución real)
        // Aplica cuando min(conductor,padre) ya recortó acFin pero el padre extiende más allá de fecha_baja
        if (fechaTermDesglose && usarFechaBajaDesglose && padreFinD && padreFinD > fechaTermDesglose && acInicio <= fechaTermDesglose) {
          const cursorPostBaja = new Date(fechaTermDesglose)
          cursorPostBaja.setDate(cursorPostBaja.getDate() + 1)
          const limitePostBaja = padreFinD > limiteConteo ? limiteConteo : padreFinD
          while (cursorPostBaja <= limitePostBaja) {
            diasPostBaja.add(format(cursorPostBaja, 'yyyy-MM-dd'))
            cursorPostBaja.setDate(cursorPostBaja.getDate() + 1)
          }
        }
        let diasContados = 0

        // Si la devolución tiene ultimo_dia_cobro='sin_cobro', no contar ningún día
        if (sinCobroDesglose) {
          historial.push({ fechaInicio: acInicioStr, fechaFin: acFinStr, padreEstado: estadoPadre, conductorEstado: ac.estado || '', horario, dias: 0, nota: 'Sin cobro (devolución)', patente: patenteAsig, tieneGnc: asignacion.vehiculos?.gnc === true, grupoFlota: asignacion.vehiculos?.grupo_flota || null })
          continue
        }

        const vehiculoGncActualDesglose = asignacion.vehiculos?.gnc === true
        const vehiculoIdDesglose = asignacion.vehiculo_id
        const modalidadGncDesglose: 'CARGO' | 'TURNO_DIURNO' | 'TURNO_NOCTURNO' =
          horario === 'CARGO' ? 'CARGO' : horario === 'NOCTURNO' ? 'TURNO_NOCTURNO' : 'TURNO_DIURNO'
        // Regla de empalme (igual que Vista Previa y Recalculo): si otra asignacion del
        // mismo conductor empieza el dia en que esta termina, ese dia cuenta para la nueva.
        // La guarda compara contra el inicio REAL (acInicio), no contra efectivoInicio, que
        // viene recortado al inicio de semana; asi una asignacion que empezo antes de la
        // semana no se confunde con una que realmente dura un solo dia.
        if (fechasInicioAsigDesglose.size > 0) {
          const finKeyDes = format(efectivoFin, 'yyyy-MM-dd')
          const inicioKeyDes = format(acInicio, 'yyyy-MM-dd')
          if (fechasInicioAsigDesglose.has(finKeyDes) && finKeyDes !== inicioKeyDes) {
            const nuevoFinDes = new Date(efectivoFin)
            nuevoFinDes.setDate(nuevoFinDes.getDate() - 1)
            efectivoFin = nuevoFinDes
          }
        }

        // Vehículo fuera de servicio (utils/cierreAsignacion.ts), mismo criterio que Vista Previa y Recalculo
        const cierreDes = evaluarCierre(timestampCierre(ac.fecha_fin, asignacion.fecha_fin), asignacion.notas)
        if (cierreDes) {
          if (modalidadGncDesglose === 'TURNO_NOCTURNO') {
            // Sin auto para su turno: no se cobra ese día. Si recibió otro auto ese día, el
            // empalme ya movió el día a la asignación nueva y efectivoFin no es el cierre.
            if (format(efectivoFin, 'yyyy-MM-dd') === cierreDes.fecha) {
              const finSinCierreDes = new Date(efectivoFin)
              finSinCierreDes.setDate(finSinCierreDes.getDate() - 1)
              efectivoFin = finSinCierreDes
              cierresDesglose.set(cierreDes.fecha, { hora: cierreDes.hora, tipo: 'nocturno', descuento: 1, descuentoRegla: 1 })
            }
          } else {
            const descDes = descuentoCierre(modalidadGncDesglose, cierreDes, paramsCierre)
            const tipoDes = modalidadGncDesglose === 'CARGO' ? 'cargo' : 'diurno'
            if (descDes > 0) pendientesCierreDes.set(`${cierreDes.fecha}|${tipoDes}`, { fecha: cierreDes.fecha, hora: cierreDes.hora, tipo: tipoDes, descuento: descDes })
          }
        }

        // Misma precedencia que el motor de facturacion: primero el conductor, luego el padre.
        const tipoTarifaDesglose: 'antigua' | 'nueva' =
          ((ac.tipo_tarifa || asignacion.tipo_tarifa) === 'nueva') ? 'nueva' : 'antigua'
        const cursorAc = new Date(efectivoInicio)
        while (cursorAc <= efectivoFin) {
          const key = format(cursorAc, 'yyyy-MM-dd')
          if (!diasCubiertos.has(key)) {
            const gncEsteDiaDesglose = tieneGncEnFecha(vehiculoIdDesglose, key, modalidadGncDesglose, gncHistorialMapDesglose, vehiculoGncActualDesglose)
            diasCubiertos.set(key, { horario, gnc: gncEsteDiaDesglose, tipoTarifa: tipoTarifaDesglose })
            diasContados++
          }
          cursorAc.setDate(cursorAc.getDate() + 1)
        }
        // Extraer hora de entrega real del timestamp original (asignacion.fecha_inicio = entrega real)
        // No usar ac.fecha_inicio como fallback: si no hay entrega real, no hay hora conocida
        const rawTimestampEntrega = asignacion.fecha_inicio || ''
        const horaEntrega = rawTimestampEntrega ? toArgTime(rawTimestampEntrega) : undefined

        historial.push({ fechaInicio: acInicioStr, fechaFin: acFinStr, padreEstado: estadoPadre, conductorEstado: ac.estado || '', horario, dias: diasContados, nota: diasContados > 0 ? `${format(efectivoInicio, 'dd/MM')} → ${format(efectivoFin, 'dd/MM')}` : 'Días ya cubiertos', horaEntrega, nuevaEnSemana: acInicio >= semanaInicio, patente: patenteAsig, tieneGnc: asignacion.vehiculos?.gnc === true, grupoFlota: asignacion.vehiculos?.grupo_flota || null })
      }

      // Generar los 7 días de la semana con su estado
      // Solo días hasta hoy se marcan como trabajados, futuros quedan como pendientes
      // Días excluidos por fecha de baja se marcan como postBaja (rojo)
      const diasSemana: { fecha: string; diaSemana: string; horario: string; trabajado: boolean; postBaja?: boolean; gnc?: boolean; tipoTarifa?: 'antigua' | 'nueva'; cierre?: { hora: string; tipo: 'nocturno' | 'diurno' | 'cargo'; descuento: number; descuentoRegla: number } }[] = []
      const cursor = new Date(semanaInicio)
      while (cursor <= semanaFin) {
        const key = format(cursor, 'yyyy-MM-dd')
        const cubierto = diasCubiertos.get(key)
        const esPostBaja = diasPostBaja.has(key)
        diasSemana.push({
          fecha: format(cursor, 'dd/MM/yyyy'),
          diaSemana: diasNombres[cursor.getDay()],
          horario: cubierto?.horario || (esPostBaja ? 'BAJA' : '-'),
          trabajado: !!cubierto,
          postBaja: esPostBaja,
          gnc: cubierto?.gnc,
          tipoTarifa: cubierto?.tipoTarifa,
          cierre: cierresDesglose.get(key), // nocturno; diurno / a cargo se completan más abajo
        })
        cursor.setDate(cursor.getDate() + 1)
      }

      // Filtrar historial: solo asignaciones que aportan días o están vigentes
      const historialFiltrado = historial.filter(h => {
        const estado = h.padreEstado.toLowerCase()
        if (estado.includes('program') || estado.includes('cancel')) return false
        if (h.dias === 0 && h.nota !== 'Días ya cubiertos' && h.nota !== 'Sin cobro (devolución)') return false
        return true
      })

      // Ordenar: vigentes primero, luego descendente por fechaInicio
      historialFiltrado.sort((a, b) => {
        const aVigente = !a.fechaFin || a.fechaFin === 'NULL'
        const bVigente = !b.fechaFin || b.fechaFin === 'NULL'
        if (aVigente && !bVigente) return -1
        if (!aVigente && bVigente) return 1
        return b.fechaInicio.localeCompare(a.fechaInicio)
      })

      // Resolver devolucion del conductor (desde programaciones_onboarding)
      const devProg = devolucionProgData && devolucionProgData.length > 0 ? devolucionProgData[0] : null
      // Obtener fecha de devolución real desde la fecha_fin de la asignación (no de la cita programada)
      const fechaDevolucionReal = (() => {
        let maxFin = ''
        for (const ac of (asignacionesCond || []) as any[]) {
          const asig = ac.asignaciones
          const fin = asig?.fecha_fin || ac.fecha_fin || ''
          if (fin && fin > maxFin) maxFin = fin
        }
        return maxFin || null
      })()

      const devolucionInfo = devProg
        ? {
            fecha_programada: devProg.fecha_cita || null,
            fecha_devolucion: fechaDevolucionReal,
            estado: devProg.estado || 'pendiente',
            ultimo_dia_cobro: devProg.ultimo_dia_cobro || null,
            observaciones: devProg.observaciones || null,
            fecha_baja: conductorDesglose?.fecha_terminacion || null,
          }
        : null

      // Cargar precios de conceptos de alquiler para mostrar precio real por día
      const { data: conceptosPreciosDias } = await supabase
        .from('conceptos_nomina')
        .select('codigo, precio_final')
        .eq('activo', true)
        .in('codigo', ['P001', 'P002', 'P013', 'P014', 'P015', 'P016', 'P021', 'P022', 'P023', 'P024', 'P025', 'P026'])
      const preciosPorCodigoDias: Record<string, number> = {}
      ;(conceptosPreciosDias || []).forEach((c: any) => {
        preciosPorCodigoDias[c.codigo] = c.precio_final || 0
      })

      // Descuento por hora de entrega (misma lógica de siempre, solo se calcula antes para
      // poder topear el descuento por vehículo fuera de servicio del mismo día).
      const descuentoEntregaDesglose = (() => {
        // Calcular descuento por hora de entrega directamente desde el historial.
        // El descuento castiga una ENTREGA tardia; si el conductor ya venia con un
        // vehiculo al empezar la semana no hubo entrega, solo un cambio de asignacion,
        // y no corresponde descontar. Se usa el mismo criterio que Vista Previa y
        // Recalculo (`veniaConVehiculoDesglose`) para que la pantalla y la factura
        // digan siempre lo mismo.
        if (veniaConVehiculoDesglose) return 0
        const primeraConEntrega = [...historialFiltrado].sort((a, b) => a.fechaInicio.localeCompare(b.fechaInicio)).find(h => h.horaEntrega && h.dias > 0 && h.nuevaEnSemana)
        if (!primeraConEntrega || !primeraConEntrega.horaEntrega) return 0
        const hora = parseInt(primeraConEntrega.horaEntrega.split(':')[0])
        const modalidad = primeraConEntrega.horario
        if (modalidad === 'DIURNO' || modalidad === 'TURNO_DIURNO') {
          return hora >= horasCorteTurno.diurno ? horasCorteTurno.descDiurnoDespues : horasCorteTurno.descDiurnoAntes
        } else if (modalidad === 'CARGO') {
          return hora >= horasCorteTurno.cargo ? horasCorteTurno.descCargoDespues : 0
        }
        return 0
      })()
      const primeraConEntregaDes = veniaConVehiculoDesglose
        ? undefined
        : [...historialFiltrado].sort((a, b) => a.fechaInicio.localeCompare(b.fechaInicio)).find(h => h.horaEntrega && h.dias > 0 && h.nuevaEnSemana)
      const fechaEntregaDes = descuentoEntregaDesglose > 0 ? primeraConEntregaDes?.fechaInicio : undefined

      // Vehículo fuera de servicio (diurno / a cargo): solo si ese día se cobra, y con tope de
      // 1 turno por día sumando el descuento por hora de entrega de ese mismo día.
      const pendientesPorFechaDes = new Map<string, { hora: string; tipo: 'diurno' | 'cargo'; descuento: number }>()
      for (const pend of pendientesCierreDes.values()) {
        if (!diasCubiertos.has(pend.fecha)) continue
        const previo = pendientesPorFechaDes.get(pend.fecha)
        pendientesPorFechaDes.set(pend.fecha, { hora: pend.hora, tipo: previo?.tipo || pend.tipo, descuento: (previo?.descuento || 0) + pend.descuento })
      }
      let descuentoCierreDesglose = 0
      for (const [fechaCierre, pend] of pendientesPorFechaDes) {
        const yaDescontado = fechaEntregaDes === fechaCierre ? descuentoEntregaDesglose : 0
        const aplicado = Math.min(pend.descuento, Math.max(0, 1 - yaDescontado))
        descuentoCierreDesglose += aplicado
        cierresDesglose.set(fechaCierre, { hora: pend.hora, tipo: pend.tipo, descuento: aplicado, descuentoRegla: pend.descuento })
      }
      for (const dia of diasSemana) {
        const [dd, mm, yyyy] = dia.fecha.split('/')
        const cierreDia = cierresDesglose.get(`${yyyy}-${mm}-${dd}`)
        if (cierreDia) dia.cierre = cierreDia
      }

      setDiasModalData({
        conductorId: realConductorId,
        conductorNombre,
        conductorDni,
        preciosPorCodigo: preciosPorCodigoDias,
        veniaConVehiculo: veniaConVehiculoDesglose,
        totalDias: Math.max(0, Math.min(7, diasCubiertos.size) - descuentoCierreDesglose - descuentoEntregaDesglose),
        dias: diasSemana,
        historial: historialFiltrado,
        devolucion: devolucionInfo,
        fechaBaja: conductorDesglose?.fecha_terminacion || null,
      })
    } catch (errorCapturado) {
      console.error('[Facturación] No se pudo cargar el desglose de días:', errorCapturado)
      showError('Error', 'No se pudo cargar el desglose de días')
      setShowDiasModal(false)
    } finally {
      setLoadingDias(false)
    }
  }

  // Cargar historial completo de asignaciones para un conductor
  async function cargarHistorialAsignaciones(conductorId: string, conductorNombre: string, conductorDni: string) {
    setShowHistorialModal(true)
    setLoadingHistorial(true)
    setHistorialModalData(null)

    const realConductorId = conductorId.startsWith('preview-') ? conductorId.replace('preview-', '') : conductorId

    try {
      const { data: asignacionesCond } = await (supabase
        .from('asignaciones_conductores') as any)
        .select(`
          id, conductor_id, horario, fecha_inicio, fecha_fin, estado,
          asignaciones!inner(id, horario, estado, fecha_inicio, fecha_fin, modalidad,
            vehiculos(patente, grupo_flota)
          )
        `)
        .eq('conductor_id', realConductorId)
        .order('fecha_inicio', { ascending: false, nullsFirst: false })

      const asignaciones: {
        id: string
        vehiculoPatente: string
        horario: string
        estado: string
        padreEstado: string
        fechaInicio: string
        fechaFin: string | null
        modalidad: string
        grupoFlota?: string | null
      }[] = []

      for (const ac of (asignacionesCond || []) as any[]) {
        const padre = ac.asignaciones
        if (!padre) continue

        // Usar la fecha MÁS TARDÍA entre conductor y padre (Entrega Real)
        const conductorInicioH = ac.fecha_inicio ? toArgDate(ac.fecha_inicio) : null
        const padreInicioH = padre.fecha_inicio ? toArgDate(padre.fecha_inicio) : null
        const acInicio = conductorInicioH && padreInicioH
          ? (conductorInicioH > padreInicioH ? ac.fecha_inicio : padre.fecha_inicio)
          : (ac.fecha_inicio || padre.fecha_inicio || null)
        const acFin = ac.fecha_fin || padre.fecha_fin || null

        // Traducir horario crudo a label legible
        const horarioRaw = (ac.horario || padre.horario || '-').toLowerCase().trim()
        const horarioLabel = horarioRaw === 'todo_dia' ? 'CARGO'
          : horarioRaw === 'diurno' || horarioRaw === 'd' ? 'DIURNO'
          : horarioRaw === 'nocturno' || horarioRaw === 'n' ? 'NOCTURNO'
          : horarioRaw === 'turno' ? 'TURNO'
          : horarioRaw.toUpperCase()

        asignaciones.push({
          id: ac.id,
          vehiculoPatente: padre.vehiculos?.patente || '-',
          horario: horarioLabel,
          estado: ac.estado || '-',
          padreEstado: padre.estado || '-',
          fechaInicio: toArgDate(acInicio),
          fechaFin: acFin ? toArgDate(acFin) : null,
          modalidad: padre.modalidad || padre.horario || '-',
          grupoFlota: padre.vehiculos?.grupo_flota || null,
        })
      }

      // Deduplicar por patente + fechas + horario (registros duplicados en la DB)
      const seen = new Set<string>()
      const asignacionesDedup = asignaciones.filter(a => {
        const key = `${a.vehiculoPatente}|${a.fechaInicio}|${a.fechaFin}|${a.horario}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })

      // Ordenar por fecha_inicio descendente (más reciente primero)
      asignacionesDedup.sort((a, b) => {
        if (a.fechaInicio === '-') return 1
        if (b.fechaInicio === '-') return -1
        return b.fechaInicio.localeCompare(a.fechaInicio)
      })

      setHistorialModalData({
        conductorNombre,
        conductorDni,
        asignaciones: asignacionesDedup,
      })
    } catch (errorCapturado) {
      console.error('[Facturación] No se pudo cargar el historial de asignaciones:', errorCapturado)
      showError('Error', 'No se pudo cargar el historial de asignaciones')
      setShowHistorialModal(false)
    } finally {
      setLoadingHistorial(false)
    }
  }

  async function cargarFacturacion(opciones: { silencioso?: boolean } = {}) {
    // silencioso: recarga sin spinner (actualización automática por conductor)
    if (!opciones.silencioso) {
      setLoading(true)
      setPagosSinVincular([])
    }
    try {
      const semana = getISOWeek(semanaActual.inicio)
      const anio = getISOWeekYear(semanaActual.inicio)

      // 0. Verificar si la semana ANTERIOR tiene período cerrado
      const semanaAnt = getISOWeek(subWeeks(semanaActual.inicio, 1))
      const anioAnt = getISOWeekYear(subWeeks(semanaActual.inicio, 1))
      // Cada sede tiene su período. Con "Todas" se usa la sede del usuario (nunca Pruebas
      // mezclada con Buenos Aires ni dos períodos para la misma semana).
      const sedeFacturacion = sedeActualId || sedeUsuario?.id || null
      let qAnt = supabase
        .from('periodos_facturacion')
        .select('id, estado')
        .eq('semana', semanaAnt)
        .eq('anio', anioAnt)
      if (sedeFacturacion) qAnt = qAnt.eq('sede_id', sedeFacturacion)

      // 1. Buscar el período para esta semana (en paralelo con el de la semana anterior)
      let qPeriodo = supabase
        .from('periodos_facturacion')
        .select('*')
        .eq('semana', semana)
        .eq('anio', anio)
      if (sedeFacturacion) qPeriodo = qPeriodo.eq('sede_id', sedeFacturacion)
      const [{ data: periodoAnt }, { data: periodoDataDb, error: errPeriodo }] =
        await Promise.all([qAnt.single(), qPeriodo.single()])

      // La semana anterior está cerrada si: tiene período con estado 'cerrado', es semana 1, o no existe período anterior (sede nueva)
      const anteriorCerrado = semana === 1 || !periodoAnt || (periodoAnt?.estado === 'cerrado')
      setPeriodoAnteriorCerrado(anteriorCerrado)

      if (errPeriodo && errPeriodo.code !== 'PGRST116') {
        throw errPeriodo
      }

      // Sin período generado: VISTA PREVIA = el mismo cálculo del recálculo, sin guardar nada
      // (calcularFacturacionSemana con simular). Se arma un período "en memoria" y la pantalla
      // se carga igual que una semana guardada, así lo que se ve es lo que se va a facturar.
      let periodoData: any = periodoDataDb
      let simulacion: { filas: any[]; detalles: any[] } | null = null
      if (!periodoData) {
        setPeriodo(null)
        setFacturaciones([])
        setModoVistaPrevia(true)
        setLoadingVistaPrevia(true)
        const fechaInicioVP = format(semanaActual.inicio, 'yyyy-MM-dd')
        const fechaFinVP = format(semanaActual.fin, 'yyyy-MM-dd')
        const sedeVP = sedeActualId || sedeUsuario?.id || null
        const calculo = await calcularFacturacionSemana({
          periodoId: null, fechaInicio: fechaInicioVP, fechaFin: fechaFinVP,
          semanaNum: semana, anioNum: anio, sedeDelPeriodo: sedeVP,
          simular: true, latido: () => {},
        })
        const pendientes = calculo.sinConductores ? [] : calculo.pendientesGuardar
        const ahora = new Date().toISOString()
        const filas = pendientes.map(pg => ({
          ...pg.fila,
          id: `preview-${pg.fila.conductor_id}`,
          periodo_id: null,
          created_at: ahora,
          updated_at: ahora,
        }))
        const detalles = pendientes.flatMap((pg, idx) =>
          pg.detalles.map((d: any, j: number) => ({ ...d, id: `preview-${pg.fila.conductor_id}-${j}`, facturacion_id: filas[idx].id }))
        )
        simulacion = { filas, detalles }
        periodoData = {
          id: null, semana, anio, fecha_inicio: fechaInicioVP, fecha_fin: fechaFinVP,
          sede_id: sedeVP, estado: 'abierto', updated_at: null,
        }
      }

      // ═══ AUTO-CURACIÓN DE CANDADOS HUÉRFANOS ═══
      // Si el período quedó en 'procesando' por una ejecución que murió
      // (F5, cierre de pestaña, suspensión del equipo, corte de red) nadie
      // lo va a liberar. Pasado el TTL lo devolvemos a 'abierto' solo.
      // Ojo: si el candado es de ESTA pestaña y sigue corriendo, no se toca.
      if (!simulacion && lockHuerfano(periodoData as any) && (periodoData as any).lock_token !== lockTokenRef.current) {
        const { data: liberado } = await (supabase.from('periodos_facturacion') as any)
          .update({
            estado: 'abierto',
            ...camposLockLiberado(),
            updated_at: new Date().toISOString()
          })
          .eq('id', (periodoData as any).id)
          .eq('estado', 'procesando')
          .lt('procesando_desde', lockVencidoAntesDe())
          .select()
          .maybeSingle()

        if (liberado) {
          console.warn(
            `[facturacion] Candado huérfano liberado automáticamente ` +
            `(período ${(periodoData as any).semana}/${(periodoData as any).anio}, ` +
            `tomado por ${(periodoData as any).procesando_por || 'desconocido'} ` +
            `hace ${Math.round(minutosDesde((periodoData as any).procesando_desde))} min)`
          )
          Object.assign(periodoData as any, liberado)
        }
      }

      if (!simulacion) {
        setPeriodo(periodoData as PeriodoFacturacion)
        periodoUpdatedAtCargaRef.current = (periodoData as any).updated_at ?? null
        setModoVistaPrevia(false) // Hay período generado, no mostrar vista previa
      }

      // 2. Cargar facturaciones de conductores para este período
      // JOIN con tabla conductores para obtener nombre actualizado
      let facturacionesData: any[] | null
      if (simulacion) {
        // Vista Previa: las filas calculadas en memoria + los datos actuales del conductor
        const idsSim = simulacion.filas.map((f: any) => f.conductor_id)
        const conductoresSim = new Map<string, any>()
        for (let i = 0; i < idsSim.length; i += 200) {
          const { data, error } = await (supabase.from('conductores') as any)
            .select('id, nombres, apellidos, estado_id, fecha_terminacion')
            .in('id', idsSim.slice(i, i + 200))
          if (error) throw error
          for (const c of (data || []) as any[]) conductoresSim.set(c.id, c)
        }
        facturacionesData = simulacion.filas.map((f: any) => ({ ...f, conductor: conductoresSim.get(f.conductor_id) || null }))
      } else {
        const { data, error: errFact } = await (supabase
          .from('facturacion_conductores') as any)
           .select(`
            *,
            conductor:conductores!conductor_id(nombres, apellidos, estado_id, fecha_terminacion)
          `)
          .eq('periodo_id', (periodoData as any).id)
        if (errFact) throw errFact
        facturacionesData = data
      }

      // ID del estado "Activo" para conductores
      const ESTADO_ACTIVO_ID_LOAD = '57e9de5f-e6fc-4ff7-8d14-cf8e13e9dbe2'
      const fechaFinPeriodoLoad = parseISO((periodoData as any).fecha_fin)

      // Cargar asignaciones para determinar si tienen asignación al cierre de la semana y horario
      const conductorIdsLoad = (facturacionesData || []).map((f: any) => f.conductor_id).filter(Boolean)
      const hayConductores = conductorIdsLoad.length > 0
      const sinFilas = Promise.resolve({ data: [] as any[] })
      const fechaFinActualLoad = (periodoData as any).fecha_fin as string
      const periodoIdActualLoad = (periodoData as any).id as string

      // Rendimiento (2026-11-25): todo lo que solo depende del período y de sus conductores
      // se pide de una vez, en paralelo. Antes eran ~10 tandas una detrás de otra.
      // Cabify, pagos y detalle se arrancan acá y se esperan más abajo, donde se usan.
      const periodoInicio = (periodoData as any).fecha_inicio
      const periodoFin = (periodoData as any).fecha_fin
      const peajesInicioSemAnt = format(subWeeks(parseISO(periodoInicio), 1), 'yyyy-MM-dd')
      const peajesFinSemAnt = format(subWeeks(parseISO(periodoFin), 1), 'yyyy-MM-dd')
      // Obtener datos de Cabify incluyendo cobro_app para barras de cobertura
      // + mapeo de hash CABIFY_xxx → DNI real (Cabify a veces devuelve el DNI hasheado)
      // + licencias de conductores para fallback de match cuando hash no está mapeado
      const cabifyTable = getCabifyTable((periodoData as any).sede_id || sedeActualId)
      const cabifyPromesa = Promise.all([
        supabase.from(cabifyTable)
          .select('dni, licencia, nombre, apellido, cobro_app, cabify_driver_id, cabify_company_id, permiso_efectivo, fecha_inicio, viajes_finalizados, horas_conectadas')
          .gte('fecha_inicio', periodoInicio + 'T00:00:00')
          .lte('fecha_inicio', periodoFin + 'T23:59:59'),
        supabase.from(cabifyTable)
          .select('dni, licencia, nombre, apellido, peajes, fecha_inicio, cabify_driver_id, cabify_company_id')
          .gte('fecha_inicio', peajesInicioSemAnt + 'T00:00:00')
          .lte('fecha_inicio', peajesFinSemAnt + 'T23:59:59'),
        supabase.from('cabify_dni_mapeo').select('cabify_hash, dni_real'),
        hayConductores
          ? (supabase.from('conductores') as any)
              .select('id, numero_dni, numero_cuit, numero_licencia, nombres, apellidos')
              .in('id', conductorIdsLoad)
          : sinFilas,
        // Identidad Cabify reciente (30 días previos al período): fallback para el botón
        // de efectivo (rayito) cuando el conductor no tiene registros esta semana
        supabase.from(cabifyTable)
          .select('dni, licencia, nombre, apellido, cabify_driver_id, cabify_company_id, permiso_efectivo, fecha_inicio, viajes_finalizados, horas_conectadas')
          .gte('fecha_inicio', format(subWeeks(parseISO(periodoInicio), 4), 'yyyy-MM-dd') + 'T00:00:00')
          .lt('fecha_inicio', periodoInicio + 'T00:00:00')
          .order('fecha_inicio', { ascending: false })
          .limit(5000),
      ])
      cabifyPromesa.catch(() => {})
      // Pagos, detalle y excesos de un período guardado (en Vista Previa se arman más abajo)
      const facIdsLoad = (facturacionesData || []).map((f: any) => f.id)
      const codigosAlquiler = ['P001', 'P002', 'P013', 'P014', 'P015', 'P016', 'P021', 'P022', 'P023', 'P024', 'P025', 'P026']
      const pagosDetallePromesa = simulacion ? null : Promise.all([
        (supabase.from('pagos_conductores') as any)
          .select('referencia_id, monto, fecha_pago')
          .eq('tipo_cobro', 'facturacion_semanal')
          .in('referencia_id', facIdsLoad),
        (supabase.from('facturacion_detalle') as any)
          .select('facturacion_id, concepto_codigo, concepto_descripcion, total, es_descuento, referencia_tipo, descripcion')
          .in('facturacion_id', facIdsLoad),
        (supabase.from('excesos_kilometraje') as any)
          .select('id, conductor_id, km_exceso, monto_total, aplicado')
          .eq('periodo_id', periodoIdActualLoad),
        (supabase.from('facturacion_detalle') as any)
          .select('facturacion_id, precio_unitario, concepto_codigo')
          .in('facturacion_id', facIdsLoad)
          .in('concepto_codigo', codigosAlquiler),
      ])
      pagosDetallePromesa?.catch(() => {})

      const [
        { data: asignacionesLoad },
        // Estado REAL de la garantia por conductor (garantias_conductores).
        // facturacion_conductores NO persiste este estado, asi que lo cruzamos aca para
        // que la columna "Gar." distinga COMPLETADA del resto.
        { data: garantiasLoad },
        // IDs de todos los períodos hasta este (inclusive) por fecha_fin
        { data: periodosHastaLoad },
        // Todos los cobros de garantía de estos conductores (sin filtro de fecha). De acá
        // salen el acumulado hasta este período y si tiene cobros en períodos POSTERIORES.
        { data: garantiaHistGlobalLoad },
      ] = await Promise.all([
        hayConductores ? (supabase
          .from('asignaciones_conductores') as any)
          .select('conductor_id, horario, fecha_inicio, fecha_fin, asignaciones!inner(estado, horario, fecha_inicio, fecha_fin, vehiculos(patente, grupo_flota))')
          .in('conductor_id', conductorIdsLoad)
          .or(FILTRO_FILAS_CONDUCTOR_QUE_CUENTAN)
        : sinFilas,
        hayConductores ? (supabase
          .from('garantias_conductores') as any)
          .select('conductor_id, estado, monto_total')
          .in('conductor_id', conductorIdsLoad)
        : sinFilas,
        (supabase
          .from('periodos_facturacion') as any)
          .select('id, semana, anio')
          .lte('fecha_fin', fechaFinActualLoad),
        hayConductores ? (supabase
          .from('facturacion_conductores') as any)
          .select('conductor_id, subtotal_garantia, periodo_id')
          .in('conductor_id', conductorIdsLoad)
          .gt('subtotal_garantia', 0)
        : sinFilas,
      ])
      const garantiaEstadoMapLoad = new Map<string, string>(
        (garantiasLoad || []).map((g: any) => [g.conductor_id, g.estado])
      )
      const garantiaMontoTotalMapLoad = new Map<string, number>(
        (garantiasLoad || []).map((g: any) => [g.conductor_id, Number(g.monto_total) || 1_000_000])
      )

      // Acumulado histórico de garantía por conductor HASTA este período (inclusive).
      // facturacion_conductores NO tiene semana/anio directamente, se filtra por periodo_id
      // usando fecha_fin del período actual como referencia.
      const periodoIdsHastaLoad = ((periodosHastaLoad || []) as any[]).map((p: any) => p.id)
      const periodoIdsHastaSet = new Set(periodoIdsHastaLoad)
      const periodoSemanaAnioMap = new Map<string, { semana: number; anio: number }>(
        ((periodosHastaLoad || []) as any[]).map((p: any) => [p.id, { semana: Number(p.semana), anio: Number(p.anio) }])
      )
      // Los cobros hasta este período: los del historial completo cuyo período está en la lista
      const garantiaHistLoad = ((garantiaHistGlobalLoad || []) as any[])
        .filter((f: any) => periodoIdsHastaSet.has(f.periodo_id))

      // Cobros en períodos POSTERIORES al visualizado. Si los tiene, el período actual NO es
      // el período de completado real (aunque sea el último cobro dentro del rango visualizado).
      const conductoresConCobrosFuturos = new Set<string>()
      for (const f of (garantiaHistGlobalLoad || []) as any[]) {
        if (f.conductor_id && !periodoIdsHastaSet.has(f.periodo_id)) {
          conductoresConCobrosFuturos.add(f.conductor_id)
        }
      }

      const garantiaAcumuladaMapLoad = new Map<string, number>()
      // Último periodo_id en que se cobró garantía dentro del rango visualizado
      const garantiaUltimaCobroMapLoad = new Map<string, string>() // conductor_id → periodo_id
      for (const f of (garantiaHistLoad || []) as any[]) {
        garantiaAcumuladaMapLoad.set(f.conductor_id, (garantiaAcumuladaMapLoad.get(f.conductor_id) || 0) + (Number(f.subtotal_garantia) || 0))
        // El último período en el que se cobró es el más reciente (mayor fecha_fin dentro de los filtrados)
        // Como el array puede venir en cualquier orden, guardamos el periodo_id y comparamos por semana/anio
        const prevPeriodoId = garantiaUltimaCobroMapLoad.get(f.conductor_id)
        if (!prevPeriodoId) {
          garantiaUltimaCobroMapLoad.set(f.conductor_id, f.periodo_id)
        } else {
          const prev = periodoSemanaAnioMap.get(prevPeriodoId)
          const curr = periodoSemanaAnioMap.get(f.periodo_id)
          if (curr && prev && (curr.anio > prev.anio || (curr.anio === prev.anio && curr.semana > prev.semana))) {
            garantiaUltimaCobroMapLoad.set(f.conductor_id, f.periodo_id)
          }
        }
      }

      // Calcular grupo_flota GANADOR por conductor en la semana
      // Regla: GRUPO CG es el grupo "base", cualquier otro tiene prioridad.
      // 1. Juntar todos los grupos con sus fechas de asignación
      // 2. Descartar GRUPO CG si hay otros grupos disponibles
      // 3. Entre los restantes, tomar el más reciente por fecha de inicio de asignación
      // 4. Si solo hay GRUPO CG, queda GRUPO CG
      const esGrupoCG = (g: string) => g.includes('GRUPO CG')
      const fechaInicioPeriodoLoad = parseISO((periodoData as any).fecha_inicio)
      const fechaFinPeriodoLoadGrupo = parseISO((periodoData as any).fecha_fin)
      // Acumular todas las opciones de grupo por conductor con su fecha
      const grupoFlotaCandidatos = new Map<string, Array<{ grupo: string; fechaInicio: Date }>>()
      for (const ac of (asignacionesLoad || []) as any[]) {
        const condId = ac.conductor_id
        if (!condId) continue
        const asig = ac.asignaciones
        if (!asig || !asignacionCuentaParaSemana(asig)) continue
        const acInicio = ac.fecha_inicio ? parseISO(toArgDate(ac.fecha_inicio)) : (asig.fecha_inicio ? parseISO(toArgDate(asig.fecha_inicio)) : null)
        const acFin = ac.fecha_fin ? parseISO(toArgDate(ac.fecha_fin)) : (asig.fecha_fin ? parseISO(toArgDate(asig.fecha_fin)) : new Date('2099-12-31'))
        if (!acInicio) continue
        if (acFin < fechaInicioPeriodoLoad || acInicio > fechaFinPeriodoLoadGrupo) continue
        const grupo = asig.vehiculos?.grupo_flota || null
        if (!grupo) continue
        if (!grupoFlotaCandidatos.has(condId)) grupoFlotaCandidatos.set(condId, [])
        grupoFlotaCandidatos.get(condId)!.push({ grupo, fechaInicio: acInicio })
      }
      // Resolver ganador por conductor
      const grupoFlotaGanadorMap = new Map<string, string | null>()
      for (const [condId, candidatos] of grupoFlotaCandidatos) {
        // Filtrar los que NO son GRUPO CG
        const noGrupoCG = candidatos.filter(c => !esGrupoCG(c.grupo))
        // Si hay opciones que no son GRUPO CG, tomar la más reciente de esas
        // Si no, tomar la más reciente de GRUPO CG
        const lista = noGrupoCG.length > 0 ? noGrupoCG : candidatos
        lista.sort((a, b) => b.fechaInicio.getTime() - a.fechaInicio.getTime())
        grupoFlotaGanadorMap.set(condId, lista[0].grupo)
      }

      const conductoresConAsignacionAlCierreLoad = new Set<string>()
      // Calcular horario (diurno/nocturno) por conductor para períodos guardados
      const horarioMapLoad = new Map<string, { diurno: number; nocturno: number; cargo: number }>()
      // Rastrear fecha_fin más tardía de asignación por conductor
      const maxAsigFinLoad = new Map<string, string>()
      // Rastrear primera fecha de inicio de asignación por conductor (para proyectado)
      const primeraFechaInicioLoad = new Map<string, Date>()
      ;(asignacionesLoad || []).forEach((ac: any) => {
        const asignacion = ac.asignaciones
        if (!asignacion) return
        const estadoPadre = (asignacion.estado || '').toLowerCase()
        if (['programado', 'programada', 'cancelado', 'cancelada'].includes(estadoPadre)) return
        const acFin = ac.fecha_fin ? parseISO(toArgDate(ac.fecha_fin)) : null
        const asigFin = asignacion.fecha_fin ? parseISO(toArgDate(asignacion.fecha_fin)) : null
        const finEfectivo = acFin || asigFin
        if (!finEfectivo || finEfectivo >= fechaFinPeriodoLoad) {
          conductoresConAsignacionAlCierreLoad.add(ac.conductor_id)
        }

        // Calcular overlap con el período para determinar horario
        const periodoInicioLoad = parseISO((periodoData as any).fecha_inicio)
        const acInicioLoad = ac.fecha_inicio ? parseISO(toArgDate(ac.fecha_inicio))
          : (asignacion.fecha_inicio ? parseISO(toArgDate(asignacion.fecha_inicio)) : periodoInicioLoad)
        const acFinLoad = ac.fecha_fin ? parseISO(toArgDate(ac.fecha_fin))
          : (asignacion.fecha_fin ? parseISO(toArgDate(asignacion.fecha_fin)) : fechaFinPeriodoLoad)
        const efInicio = acInicioLoad < periodoInicioLoad ? periodoInicioLoad : acInicioLoad
        const efFin = acFinLoad > fechaFinPeriodoLoad ? fechaFinPeriodoLoad : acFinLoad
        const diasOverlap = Math.max(0, Math.ceil((efFin.getTime() - efInicio.getTime()) / (1000 * 60 * 60 * 24)) + 1)
        if (diasOverlap <= 0) return

        // Rastrear la primera fecha de inicio para el proyectado
        const existingFirst = primeraFechaInicioLoad.get(ac.conductor_id)
        if (!existingFirst || efInicio < existingFirst) {
          primeraFechaInicioLoad.set(ac.conductor_id, efInicio)
        }

        // Rastrear la fecha_fin más tardía de la asignación
        const finRealStrLoad = toArgDate(ac.fecha_fin || asignacion.fecha_fin || '')
        if (finRealStrLoad && finRealStrLoad > (maxAsigFinLoad.get(ac.conductor_id) || '')) {
          maxAsigFinLoad.set(ac.conductor_id, finRealStrLoad)
        }

        if (!horarioMapLoad.has(ac.conductor_id)) {
          horarioMapLoad.set(ac.conductor_id, { diurno: 0, nocturno: 0, cargo: 0 })
        }
        const h = horarioMapLoad.get(ac.conductor_id)!
        const modalidadPadre = asignacion.horario // 'turno' o 'todo_dia'
        const horarioCond = (ac.horario || '').toLowerCase().trim()
        if (modalidadPadre === 'todo_dia' || horarioCond === 'todo_dia') {
          h.cargo += diasOverlap
        } else if (modalidadPadre === 'turno') {
          if (horarioCond === 'nocturno' || horarioCond === 'n') h.nocturno += diasOverlap
          else h.diurno += diasOverlap
        } else {
          h.cargo += diasOverlap
        }
      })

      // Usar nombre de tabla conductores en formato "Nombres Apellidos"
      let facturacionesTransformadas = (facturacionesData || []).map((f: any) => {
        const conductorEstadoId = f.conductor?.estado_id
        // Priorizar estado_id: si el conductor está ACTIVO, no importa fecha_terminacion vieja
        const esDeBajaLoad = conductorEstadoId !== ESTADO_ACTIVO_ID_LOAD
        const tieneAsignacionCierreLoad = conductoresConAsignacionAlCierreLoad.has(f.conductor_id)
        const estadoBilling = esDeBajaLoad ? 'De baja'
          : ((f.turnos_cobrados >= 7 || tieneAsignacionCierreLoad) ? 'Activo' : 'Pausa')
        const horarioInfo = horarioMapLoad.get(f.conductor_id)
        // Detectar si fecha_terminacion no coincide con fecha_fin de asignación
        // Solo aplica si el conductor está de baja — si está ACTIVO, fecha_terminacion es residuo.
        const ftStrLoad = f.conductor?.fecha_terminacion ? f.conductor.fecha_terminacion.substring(0, 10) : null
        const maxFinAsigLoad = maxAsigFinLoad.get(f.conductor_id)
        const fechaBajaNoCoincideLoad = esDeBajaLoad && !!(ftStrLoad && maxFinAsigLoad && ftStrLoad !== maxFinAsigLoad)
        return {
          ...f,
          conductor_nombre: f.conductor
            ? `${f.conductor.nombres || ''} ${f.conductor.apellidos || ''}`.trim()
            : f.conductor_nombre || '',
          estado_billing: estadoBilling,
          fecha_baja_no_coincide: fechaBajaNoCoincideLoad,
          fecha_baja: esDeBajaLoad ? ftStrLoad : null,
          garantia_estado: garantiaEstadoMapLoad.get(f.conductor_id) || undefined,
          garantia_acumulada: garantiaAcumuladaMapLoad.get(f.conductor_id) || 0,
          garantia_monto_total: garantiaMontoTotalMapLoad.get(f.conductor_id) || 1_000_000,
          garantia_ultima_cobro: garantiaUltimaCobroMapLoad.get(f.conductor_id) || null, // periodo_id de la última semana cobrada
          // true solo si: este período es el último donde se cobró Y no hay cobros en períodos posteriores.
          // Evita marcar como "completado" un período intermedio cuando el real cobro final es posterior.
          garantia_es_periodo_completado: !conductoresConCobrosFuturos.has(f.conductor_id)
            && garantiaUltimaCobroMapLoad.get(f.conductor_id) === periodoIdActualLoad,
          prorrateo_diurno_dias: f.prorrateo_diurno_dias ?? (horarioInfo?.diurno || 0),
          prorrateo_nocturno_dias: f.prorrateo_nocturno_dias ?? (horarioInfo?.nocturno || 0),
          prorrateo_cargo_dias: f.prorrateo_cargo_dias ?? (horarioInfo?.cargo || 0),
        }
      })

      // 2.5 Ganancias de Cabify (semana actual) y peajes (semana ANTERIOR): pedidas arriba
      const [
        { data: cabifyGanancias },
        { data: cabifyPeajes },
        { data: dniMapeoData },
        { data: conductoresLicData },
        { data: cabifyHistoricoReciente },
      ] = await cabifyPromesa

      // Mapa de hash Cabify → DNI real (configurado manualmente en cabify_dni_mapeo)
      const cabifyHashMapCarga = new Map<string, string>(
        (dniMapeoData || []).map((m: any) => [m.cabify_hash, m.dni_real])
      )

      // Helper: resolver el DNI real a partir del valor que viene en cabify_historico.
      // Si es hash CABIFY_xxx, intenta traducirlo vía cabify_dni_mapeo;
      // si no hay traducción, devuelve null para que el caller intente fallback por licencia/nombre.
      const resolverDniCabify = (raw: string | null | undefined): string | null => {
        if (!raw) return null
        const s = String(raw)
        if (s.startsWith('CABIFY_')) {
          const real = cabifyHashMapCarga.get(s)
          return real || null
        }
        return s
      }

      // Mapas auxiliares: claves de match de los conductores del período.
      // Licencia mínima 7 dígitos (DNI/licencia argentina) — evita falsos positivos con "B1 D1" → "11".
      const conductorDniSet = new Set<string>()
      const conductorCuitSet = new Set<string>()
      const licenciaToDniLocal = new Map<string, string>()
      const nombreToDniLocal = new Map<string, string>()
      ;(conductoresLicData || []).forEach((c: any) => {
        const dni = String(c.numero_dni || '').trim()
        if (!dni) return
        conductorDniSet.add(normalizeDni(dni))
        const cuitNorm = normalizeCuit(c.numero_cuit)
        if (cuitNorm) conductorCuitSet.add(cuitNorm)
        const lic = String(c.numero_licencia || '').replace(/\D/g, '').trim()
        if (lic.length >= 7 && !licenciaToDniLocal.has(lic)) {
          licenciaToDniLocal.set(lic, normalizeDni(dni))
        }
        const nombreNorm = `${c.nombres || ''} ${c.apellidos || ''}`
          .normalize('NFD').replace(/[̀-ͯ]/g, '')
          .toUpperCase().replace(/\s+/g, ' ').trim()
        if (nombreNorm && !nombreToDniLocal.has(nombreNorm)) nombreToDniLocal.set(nombreNorm, normalizeDni(dni))
      })

      // Resolver a qué conductor pertenece un registro Cabify con la regla de match:
      // prioridad DNI → CUIT → licencia → nombre; con que UNA clave cruce, hay match.
      // Devuelve el DNI normalizado bajo el que se agrupa el registro.
      // Si no cruza con ningún conductor del período, mantiene su propio DNI real
      // (comportamiento previo) o null si tampoco tiene DNI resoluble.
      const resolverConductorCabify = (c: any): string | null => {
        const dniReal = resolverDniCabify(c.dni)
        if (dniReal) {
          const norm = normalizeDni(dniReal)
          if (conductorDniSet.has(norm) || conductorCuitSet.has(norm)) return norm
        }
        if (c.licencia) {
          const licNorm = String(c.licencia).replace(/\D/g, '').trim()
          if (licNorm.length >= 7) {
            const porLic = licenciaToDniLocal.get(licNorm)
            if (porLic) return porLic
          }
        }
        if (c.nombre && c.apellido) {
          const nombreNorm = `${c.nombre} ${c.apellido}`
            .normalize('NFD').replace(/[̀-ͯ]/g, '')
            .toUpperCase().replace(/\s+/g, ' ').trim()
          const porNombre = nombreToDniLocal.get(nombreNorm)
          if (porNombre) return porNombre
        }
        return dniReal ? normalizeDni(dniReal) : null
      }

      // Agrupar cobro_app por DNI (semana actual) - lo que Cabify cobra al conductor
      const cobroAppPorDni = new Map<string, number>()
      const dnisConRegistroCabify = new Set<string>()
      // Cuentas Cabify de cada conductor (período + 4 semanas previas). Si tiene más de
      // una, el botón de efectivo usa la que está funcionando (utils/cuentaCabify).
      const cuentasCabify: CuentasCabifyPorConductor = new Map()
      const acumularCuenta = (dniNorm: string, c: any) => {
        const dniReal = resolverDniCabify(c.dni)
        acumularCuentaCabify(cuentasCabify, dniNorm, c, !!dniReal && normalizeDni(dniReal) === dniNorm)
      }
      ;(cabifyGanancias || []).forEach((c: any) => {
        // Match con la regla completa: DNI → CUIT → licencia → nombre (resolverConductorCabify)
        const dniNorm = resolverConductorCabify(c)
        if (!dniNorm) return

        dnisConRegistroCabify.add(dniNorm)
        cobroAppPorDni.set(dniNorm, (cobroAppPorDni.get(dniNorm) || 0) + (parseFloat(c.cobro_app) || 0))
        acumularCuenta(dniNorm, c)
      })

      // Agrupar peajes por DNI (semana anterior) - incluir todos los días del rango
      const peajesPorDni = new Map<string, number>()
      const peajesDetalleMap = new Map<string, Array<{ fecha: string; monto: number }>>()
      ;(cabifyPeajes || []).forEach((c: any) => {
        const dniNorm = resolverConductorCabify(c)
        if (!dniNorm) return
        const monto = parseFloat(String(c.peajes)) || 0
        if (monto > 0) {
          peajesPorDni.set(dniNorm, (peajesPorDni.get(dniNorm) || 0) + monto)
        }
        // Guardar detalle por fecha para popup (todos los días, incluyendo $0)
        const fecha = c.fecha_inicio ? c.fecha_inicio.split('T')[0] : 's/f'
        if (!peajesDetalleMap.has(dniNorm)) peajesDetalleMap.set(dniNorm, [])
        peajesDetalleMap.get(dniNorm)!.push({ fecha, monto })
      })

      // Identidad Cabify histórica (4 semanas previas): para que el botón de efectivo (rayito)
      // aparezca aunque el conductor no tenga registros esta semana, y para saber qué cuenta
      // tuvo actividad. Solo aporta driver_id/company/permiso — no toca montos ni cobertura.
      ;(cabifyHistoricoReciente || []).forEach((c: any) => {
        const dniNorm = resolverConductorCabify(c)
        if (dniNorm) acumularCuenta(dniNorm, c)
      })

      // Agregar cobro_app de Cabify a cada facturación (para barras de cobertura)
      // Lookup acepta DNI o CUIT (a veces el operador carga CUIT en el campo DNI)
      facturacionesTransformadas = facturacionesTransformadas.map((f: any) => {
        const dniNorm = normalizeDni(f.conductor_dni)
        const cuitNorm = normalizeCuit(f.conductor_cuit)
        // Probar DNI primero, fallback a CUIT
        const cobroApp = (dniNorm && cobroAppPorDni.get(dniNorm))
          || (cuitNorm && cobroAppPorDni.get(cuitNorm))
          || 0
        const cuotaFija = f.subtotal_alquiler + f.subtotal_garantia
        const efectivoInfo = (dniNorm && elegirCuentaCabify(cuentasCabify.get(dniNorm)))
          || (cuitNorm && elegirCuentaCabify(cuentasCabify.get(cuitNorm)))
          || null
        return {
          ...f,
          ganancia_cabify: cobroApp,
          cabify_tiene_registros: (dniNorm && dnisConRegistroCabify.has(dniNorm)) || (cuitNorm && dnisConRegistroCabify.has(cuitNorm)) || false,
          cubre_cuota: cobroApp >= cuotaFija,
          permiso_efectivo: efectivoInfo?.permiso_efectivo || null,
          cabify_driver_id: efectivoInfo?.cabify_driver_id || null,
          cabify_company_id: efectivoInfo?.cabify_company_id || null,
        }
      })

      // 2.6 + 2.7 + 3. Pagos, detalles y excesos (pedidos arriba, en paralelo)
      const [
        { data: pagosData },
        { data: detallesData },
        { data: excesosData },
        { data: alquilerDetalleData },
      ] = simulacion
        // Vista Previa: el detalle es el calculado en memoria; todavía no hay pagos
        ? await (async () => {
          const conductorIdsSim = facturacionesTransformadas.map((f: any) => f.conductor_id).filter(Boolean)
          const { data: excesosSim } = conductorIdsSim.length > 0
            ? await (supabase.from('excesos_kilometraje') as any)
              .select('id, conductor_id, km_exceso, monto_total, aplicado')
              .in('conductor_id', conductorIdsSim)
              .eq('aplicado', false)
            : { data: [] }
          const codigosAlquilerSim = ['P001', 'P002', 'P013', 'P014', 'P015', 'P016', 'P021', 'P022', 'P023', 'P024', 'P025', 'P026']
          return [
            { data: [] },
            { data: simulacion.detalles },
            { data: excesosSim || [] },
            { data: simulacion.detalles.filter((d: any) => codigosAlquilerSim.includes(d.concepto_codigo)) },
          ]
        })()
        : await pagosDetallePromesa!

      // Agrupar pagos por referencia_id (puede haber pagos parciales)
      const pagosMap = new Map<string, { monto: number; fecha_pago: string | null }>()
      ;(pagosData || []).forEach((p: any) => {
        const existing = pagosMap.get(p.referencia_id)
        if (existing) {
          existing.monto += parseFloat(p.monto) || 0
          if (p.fecha_pago) existing.fecha_pago = p.fecha_pago
        } else {
          pagosMap.set(p.referencia_id, {
            monto: parseFloat(p.monto) || 0,
            fecha_pago: p.fecha_pago || null,
          })
        }
      })

      // Codigos de alquiler efectivamente cobrados en la semana, por facturacion.
      // De ahi sale la tarifa que se muestra en la grilla: si en la semana hubo
      // cambio de tarifa, la factura tiene dos lineas y se listan las dos.
      const codigosAlquilerMap = new Map<string, string[]>()
      ;(alquilerDetalleData || []).forEach((d: any) => {
        if (!d.concepto_codigo) return
        const actuales = codigosAlquilerMap.get(d.facturacion_id) || []
        if (!actuales.includes(d.concepto_codigo)) actuales.push(d.concepto_codigo)
        codigosAlquilerMap.set(d.facturacion_id, actuales)
      })

      // Códigos de promoción de la factura (líneas con referencia_tipo = 'promocion'): el
      // código queda como estaba al calcular, aunque después se edite en Parámetros.
      // El de los pagos diarios B1 (PRM02) no se muestra como chip (solo visual).
      const codigosPromocionMap = new Map<string, string[]>()
      ;(detallesData || []).forEach((d: any) => {
        if (d.referencia_tipo !== REFERENCIA_PROMOCION || !d.concepto_codigo) return
        if (esPagoPromocionB1(d.descripcion) || textoLineaB1Informativa(d.concepto_descripcion)) return
        const actuales = codigosPromocionMap.get(d.facturacion_id) || []
        if (!actuales.includes(d.concepto_codigo)) actuales.push(d.concepto_codigo)
        codigosPromocionMap.set(d.facturacion_id, actuales)
      })

      // Agrupar detalles raw por facturacion_id (para popup de stats)
      const detallesRawMap = new Map<string, any[]>()
      ;(detallesData || []).forEach((d: any) => {
        if (!detallesRawMap.has(d.facturacion_id)) detallesRawMap.set(d.facturacion_id, [])
        detallesRawMap.get(d.facturacion_id)!.push(d)
      })

      // Agrupar por facturacion_id
      const detallesMap = new Map<string, {
        monto_peajes: number; monto_penalidades: number; penalidades_count: number;
        penalidades_detalle: Array<{ monto: number; detalle: string }>;
        monto_tickets: number; tickets_detalle: Array<{ monto: number; detalle: string }>;
        monto_toshipass: number;
      }>()
      ;(detallesData || []).forEach((d: any) => {
        if (!detallesMap.has(d.facturacion_id)) {
          detallesMap.set(d.facturacion_id, {
            monto_peajes: 0, monto_penalidades: 0, penalidades_count: 0, penalidades_detalle: [],
            monto_tickets: 0, tickets_detalle: [], monto_toshipass: 0,
          })
        }
        const entry = detallesMap.get(d.facturacion_id)!
        if (d.concepto_codigo === 'P004' && esLineaDescuentoReferido(d.concepto_descripcion)) {
          // Descuento del referido: va en la columna Promos/Desc., no en Tickets Fav.
        } else if (d.concepto_codigo === 'P004') {
          entry.monto_tickets += Math.abs(parseFloat(d.total) || 0)
          entry.tickets_detalle.push({ monto: Math.abs(parseFloat(d.total) || 0), detalle: d.concepto_descripcion || 'Ticket' })
        } else if (d.concepto_codigo === 'P005') {
          entry.monto_peajes += parseFloat(d.total) || 0
        } else if (d.concepto_codigo === CODIGO_TOSHIPASS) {
          entry.monto_toshipass += parseFloat(d.total) || 0
        } else if (d.concepto_codigo === 'P006' || d.concepto_codigo === 'P007') {
          entry.monto_penalidades += parseFloat(d.total) || 0
          entry.penalidades_count += 1
          entry.penalidades_detalle.push({ monto: parseFloat(d.total) || 0, detalle: d.concepto_descripcion || 'Penalidad' })
        }
      })

      // Agregar monto_cobrado + detalles a cada facturación
      facturacionesTransformadas = facturacionesTransformadas.map((f: any) => {
        const pago = pagosMap.get(f.id)
        const detalle = detallesMap.get(f.id)
        // Fallback: si no hay P005 en facturacion_detalle, buscar en cabify_historico por DNI o CUIT (normalizado)
        const dniNormPeaje = normalizeDni(f.conductor_dni)
        const cuitNormPeaje = normalizeCuit(f.conductor_cuit)
        const peajesDetalle = detalle?.monto_peajes || 0
        const peajesCabify = (dniNormPeaje && peajesPorDni.get(dniNormPeaje))
          || (cuitNormPeaje && peajesPorDni.get(cuitNormPeaje))
          || 0
        const peajesDetalleList = (dniNormPeaje && peajesDetalleMap.get(dniNormPeaje))
          || (cuitNormPeaje && peajesDetalleMap.get(cuitNormPeaje))
          || []
        return {
          ...f,
          monto_cobrado: pago?.monto || 0,
          fecha_pago: pago?.fecha_pago || null,
          monto_peajes: peajesDetalle > 0 ? peajesDetalle : peajesCabify,
          peajes_detalle: peajesDetalleList,
          monto_penalidades: detalle?.monto_penalidades || 0,
          penalidades_detalle: detalle?.penalidades_detalle || [],
          monto_tickets_favor: detalle?.monto_tickets || 0,
          tickets_detalle: detalle?.tickets_detalle || [],
          monto_toshipass: detalle?.monto_toshipass || 0,
          _detalles: detallesRawMap.get(f.id) || [],
          _codigosAlquiler: codigosAlquilerMap.get(f.id) || [],
          _codigosPromocion: codigosPromocionMap.get(f.id) || [],
        }
      })

      // Proyectado = precio_unitario × días de asignación (desde inicio hasta domingo)
      // Usar primeraFechaInicioLoad calculada desde las asignaciones reales
      const puMap = new Map<string, number>()
      ;(alquilerDetalleData || []).forEach((d: any) => {
        const pu = Number(d.precio_unitario) || 0
        if (pu > 0) puMap.set(d.facturacion_id, pu)
      })

      // Proyectado = lo cobrado + precio_diario × días que faltan hasta el domingo
      // (desde el día en que se calculó la facturación; tope: días desde la primera asignación)
      // Si conductor de baja o en pausa: PROY = ALQ (sin proyeccion)
      // Si diasRaw = 0: PROY = 0
      facturacionesTransformadas = facturacionesTransformadas.map((f: any) => {
        const pu = puMap.get(f.id) || 0
        const alquiler = f.subtotal_alquiler || 0
        const diasRaw = f.turnos_cobrados || 0

        // Si no hay precio unitario, usar alquiler tal cual
        if (pu <= 0) return { ...f, proyectado_alquiler: alquiler, _diasProyectados: diasRaw }

        // Si conductor de baja o en pausa (sin asignación al cierre): PROY = ALQ.
        // La facturación ya se cortó, no hay días por delante que proyectar.
        if (f.estado_billing !== 'Activo') {
          return { ...f, proyectado_alquiler: alquiler, _diasProyectados: diasRaw }
        }

        // Si 0 dias trabajados: PROY = 0
        if (diasRaw <= 0) return { ...f, proyectado_alquiler: 0, _diasProyectados: 0 }

        // Tope: días calendario desde la primera asignación de la semana hasta el domingo
        const primeraFecha = primeraFechaInicioLoad.get(f.conductor_id)
        let diasCalendario = 7
        if (primeraFecha) {
          diasCalendario = Math.min(7, Math.max(1,
            Math.round((fechaFinPeriodoLoad.getTime() - primeraFecha.getTime()) / (1000 * 60 * 60 * 24)) + 1
          ))
        }

        // Proyectado = lo cobrado + precio diario × días que faltan desde el día en que se
        // calculó la facturación hasta el domingo. Así se respetan los descuentos ya aplicados
        // (medio turno por hora de entrega, vehículo fuera de servicio) y el que empezó a
        // mitad de semana suma solo los días que le quedan.
        const fechaCalculo = f.updated_at ? parseISO(toArgDate(f.updated_at)) : startOfDay(new Date())
        const diasRestantes = Math.max(0, differenceInCalendarDays(fechaFinPeriodoLoad, fechaCalculo))
        const diasProyectados = Math.min(diasCalendario, diasRaw + diasRestantes)
        if (diasRaw >= diasProyectados) {
          return { ...f, proyectado_alquiler: alquiler, _diasProyectados: diasRaw }
        }
        const precioDiario = pu > 0 ? pu : alquiler / diasRaw
        const proyectado = alquiler + precioDiario * (diasProyectados - diasRaw)
        return { ...f, proyectado_alquiler: Math.round(proyectado * 100) / 100, _diasProyectados: diasProyectados }
      })

      // Excluir conductores con 0 días y sin penalidades (igual que en Vista Previa).
      // Excepción: los dados de baja se muestran aunque queden en 0 días netos, porque
      // pueden haber tenido un día que se descontó (ej. entrega fuera de turno el día de
      // la baja). El recálculo solo les crea factura si tuvieron actividad real.
      facturacionesTransformadas = facturacionesTransformadas.filter((f: any) => {
        const diasTotales = f.turnos_cobrados || 0
        const tienePenalidades = (f.monto_penalidades || 0) !== 0
        const esDeBaja = f.estado_billing === 'De baja'
        return diasTotales > 0 || tienePenalidades || esDeBaja
      })

      // Ordenar por nombre
      facturacionesTransformadas.sort((a: any, b: any) =>
        (a.conductor_nombre || '').localeCompare(b.conductor_nombre || '')
      )

      // Pagos Cabify/DiDi del período cerrado y pagos sin vincular: se piden ya, en paralelo
      // con los datos de los vehículos (se usan al final). Ver los comentarios de abajo.
      const esPeriodoCerrado = ((periodoData as any).estado || '').toLowerCase() === 'cerrado'
      const semRef = `S${(periodoData as any).semana}/${(periodoData as any).anio}`
      const factIdsPeriodo = facturacionesTransformadas.map((f: any) => f.id).filter(Boolean)
      const conductorIdsPeriodo = [...new Set(facturacionesTransformadas.map((f: any) => f.conductor_id).filter(Boolean))]
      const pagosCabifyPromesa = !simulacion && esPeriodoCerrado
        ? Promise.all(Array.from({ length: Math.ceil(factIdsPeriodo.length / 200) }, (_, k) =>
            (supabase.from('pagos_conductores') as any)
              .select('conductor_id, monto, referencia')
              .eq('tipo_cobro', 'facturacion_semanal')
              .in('referencia_id', factIdsPeriodo.slice(k * 200, k * 200 + 200))
              // Cabify y DiDi: los dos cuentan como cobrado de la semana
              .or(`referencia.ilike.Pago Cabify ${semRef}*,referencia.ilike.Pago DiDi ${semRef}*`)))
        : null
      pagosCabifyPromesa?.catch(() => {})
      const pagosSinVincularPromesa = !simulacion && conductorIdsPeriodo.length > 0
        ? (supabase.from('pagos_conductores') as any)
            .select('id, conductor_id, conductor_nombre, referencia_id, monto, referencia')
            .eq('tipo_cobro', 'facturacion_semanal')
            .in('conductor_id', conductorIdsPeriodo)
            .ilike('referencia', `%S${(periodoData as any).semana}/${(periodoData as any).anio}%`)
        : null
      ;(pagosSinVincularPromesa as Promise<unknown> | null)?.then(() => {}, () => {})

      // Cruzar patentes con tabla vehiculos para obtener flags actuales (GNC/Telepase)
      const patentesUnicasLoad = [...new Set(facturacionesTransformadas.map((f: any) => f.vehiculo_patente).filter(Boolean))]
      if (patentesUnicasLoad.length > 0) {
        const { data: vehiculosFlagsLoad } = await supabase
          .from('vehiculos')
          .select('patente, gnc, telepase, grupo_flota')
          .in('patente', patentesUnicasLoad)
        if (vehiculosFlagsLoad) {
          const flagsMapLoad = new Map(
            vehiculosFlagsLoad.map((v: any) => [v.patente, { gnc: v.gnc === true, telepase: v.telepase === true, grupo_flota: v.grupo_flota || null }]),
          )
          facturacionesTransformadas = facturacionesTransformadas.map((f: any) => {
            if (!f.vehiculo_patente || !flagsMapLoad.has(f.vehiculo_patente)) {
              // Aun si no tiene patente actual, podemos tener grupo ganador por asignaciones de la semana
              const grupoGanadorSinPat = grupoFlotaGanadorMap.get(f.conductor_id) || null
              return grupoGanadorSinPat ? { ...f, grupo_flota: grupoGanadorSinPat } : f
            }
            const flags = flagsMapLoad.get(f.vehiculo_patente)!
            // Prioridad: si el conductor tuvo 44 DREAMS en la semana, usar 44 DREAMS aunque la patente actual sea otra
            const grupoFinal = grupoFlotaGanadorMap.get(f.conductor_id) || flags.grupo_flota
            return {
              ...f,
              tiene_gnc: flags.gnc,
              tiene_telepase: flags.telepase,
              grupo_flota: grupoFinal,
              monto_peajes: flags.telepase ? 0 : Number(f.monto_peajes || 0),
            }
          })
        }
      }

      setExcesos((excesosData || []) as ExcesoKm[])
      if (simulacion) {
        // Vista Previa: se muestra lo calculado; no hay pagos ni pagos sin vincular todavía
        grupoFlotaGanadorVPRef.current = new Map(
          (facturacionesTransformadas as any[]).map((f: any) => [f.conductor_dni, f.grupo_flota || null])
        )
        setVistaPreviaData(facturacionesTransformadas as FacturacionConductor[])
        setPagosCabifyMap(new Map())
        setPagosDidiMap(new Map())
        setPagosSinVincular([])
        return
      }
      setFacturaciones(facturacionesTransformadas as FacturacionConductor[])

      // Si el período está cerrado, cargar los pagos Cabify del Excel (tabla pagos_conductores)
      // para alimentar el nuevo indicador "Importe Generado"
      if (pagosCabifyPromesa) {
        // Primero se cierra la semana y después llega el Cabify/DiDi de ESA semana. La columna
        // `semana` del pago es la del día en que se cargó (la semana siguiente), así que no
        // sirve: se buscan los pagos que apuntan a las facturas de este período y cuya
        // referencia lleva esta semana ("Pago Cabify S46/2026").
        const pagosData: Array<{ conductor_id: string; monto: number; referencia: string | null }> = []
        for (const { data } of await pagosCabifyPromesa) {
          pagosData.push(...((data || []) as Array<{ conductor_id: string; monto: number; referencia: string | null }>))
        }
        const mapa = new Map<string, number>()
        const mapaDidi = new Map<string, number>()
        for (const p of pagosData) {
          mapa.set(p.conductor_id, (mapa.get(p.conductor_id) || 0) + Number(p.monto || 0))
          if (/^Pago DiDi/i.test(p.referencia || '')) {
            mapaDidi.set(p.conductor_id, (mapaDidi.get(p.conductor_id) || 0) + Number(p.monto || 0))
          }
        }
        setPagosCabifyMap(mapa)
        setPagosDidiMap(mapaDidi)
      } else {
        setPagosCabifyMap(new Map())
        setPagosDidiMap(new Map())
      }

      // Pagos sin vincular (ver estado pagosSinVincular). Se identifican por la
      // referencia, que lleva la semana del período ("Pago Cabify S40/2026"):
      // la columna `semana` de pagos_conductores es la del día del pago, no la
      // de la facturación, así que no sirve para esto. Se acota a los
      // conductores de este período para no mezclar otras sedes.
      try {
        if (pagosSinVincularPromesa) {
          const idsActuales = new Set(facturacionesTransformadas.map((f: any) => String(f.id)))
          const { data: pagosPeriodo } = await pagosSinVincularPromesa
          setPagosSinVincular(((pagosPeriodo || []) as any[])
            .filter(pg => !idsActuales.has(String(pg.referencia_id)))
            .map(pg => ({
              id: pg.id,
              conductor_id: pg.conductor_id,
              conductor_nombre: pg.conductor_nombre ?? null,
              monto: Number(pg.monto) || 0,
              referencia: pg.referencia ?? null,
            })))
        }
      } catch {
        // Solo es un aviso: si falla la consulta no se muestra.
      }

    } catch (errorCapturado) {
      console.error('[Facturación] No se pudo cargar la facturación:', errorCapturado)
      showError('Error', 'No se pudo cargar la facturación')
    } finally {
      setLoading(false)
      setLoadingVistaPrevia(false)
    }
  }

  // Función pública para recalcular
  function cargarVistaPrevia() {
    // Vista Previa = recálculo simulado + la misma carga que una semana guardada
    cargarFacturacion()
  }

  // Generar nuevo período (crea el registro en BD y luego recalcula automáticamente)
  async function generarNuevoPeriodo() {
    if (periodo) return // Ya existe un período

    const semana = getISOWeek(semanaActual.inicio)
    const anio = getISOWeekYear(semanaActual.inicio)
    const fechaInicio = format(semanaActual.inicio, 'yyyy-MM-dd')
    const fechaFin = format(semanaActual.fin, 'yyyy-MM-dd')

    const result = await Alerta.fire({
      title: `<span style="font-size: 18px; font-weight: 600;">Generar Facturación</span>`,
      html: `
        <div style="text-align: left; font-size: 13px;">
          <div style="background: #F3F4F6; padding: 10px 12px; border-radius: 6px; margin-bottom: 12px;">
            <div style="font-weight: 600; color: #111827;">Semana ${semana} - ${anio}</div>
            <div style="color: #6B7280; font-size: 12px; margin-top: 2px;">
              ${format(semanaActual.inicio, 'dd/MM/yyyy', { locale: es })} al ${format(semanaActual.fin, 'dd/MM/yyyy', { locale: es })}
            </div>
          </div>
          <div style="color: #374151; font-size: 12px;">Este proceso creará el período y calculará todos los conceptos de facturación.</div>
        </div>
      `,
      icon: 'question',
      iconColor: '#ff0033',
      showCancelButton: true,
      confirmButtonText: 'Generar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#ff0033',
      cancelButtonColor: '#6B7280',
      width: 380,
    })

    if (!result.isConfirmed) return

    setGenerando(true)
    try {
      // 1. Crear el período en BD como 'abierto'.
      //    Antes se creaba directamente en 'procesando', pero eso dejaba un
      //    candado tomado por nadie: si el auto-recálculo de abajo no llegaba
      //    a ejecutarse, el período nacía trabado. Ahora el candado lo toma
      //    recalcularPeriodoAbierto() de forma atómica, como corresponde.
      const { data: nuevoPeriodo, error: errPeriodo } = await (supabase
        .from('periodos_facturacion') as any)
        .insert({
          semana,
          anio,
          fecha_inicio: fechaInicio,
          fecha_fin: fechaFin,
          estado: 'abierto',
          created_by_name: profile?.full_name || 'Sistema',
          sede_id: sedeActualId || sedeUsuario?.id,
        })
        .select()
        .single()

      if (errPeriodo) throw errPeriodo

      // 2. Setear el período en state y marcar flag para auto-recalcular
      setPeriodo(nuevoPeriodo as PeriodoFacturacion)
      setModoVistaPrevia(false)
      autoRecalcularRef.current = true
      // El useEffect de abajo detectará el cambio y llamará recalcularPeriodoAbierto()
    } catch (errorCapturado) {
      console.error('[Facturación] No se pudo crear el período de facturación:', errorCapturado)
      showError('Error', 'No se pudo crear el período de facturación')
      setGenerando(false)
    }
  }

  // Auto-recalcular después de crear un nuevo período
  useEffect(() => {
    // El período ahora nace 'abierto' (el candado lo toma recalcularPeriodoAbierto),
    // así que el disparador es únicamente el flag, no el estado.
    if (autoRecalcularRef.current && periodo) {
      autoRecalcularRef.current = false
      setGenerando(false)
      // Llamar recalcularPeriodoAbierto sin confirmación (ya se confirmó en generarNuevoPeriodo)
      recalcularPeriodoAbierto(true)
    }
  }, [periodo])

  // ═══════════════════════════════════════════════════════════════════
  // SINCRONIZACIÓN DEL CANDADO
  // ═══════════════════════════════════════════════════════════════════

  // Espejos en ref: los usan callbacks de realtime/listeners, que capturarían
  // valores viejos si leyeran el state directamente.
  const recalculandoRef = useRef(false)
  const periodoEstadoRef = useRef<string | undefined>(undefined)
  // `updated_at` del período con el que se cargó la facturación en pantalla.
  // Cada recálculo lo actualiza; si al cerrar la base trae otro valor, la
  // pantalla quedó desactualizada (alguien recalculó en otra sesión).
  const periodoUpdatedAtCargaRef = useRef<string | null>(null)
  useEffect(() => { recalculandoRef.current = recalculando }, [recalculando])
  useEffect(() => { periodoEstadoRef.current = periodo?.estado }, [periodo?.estado])

  // Aviso antes de recargar/cerrar mientras se recalcula: un F5 a mitad de
  // proceso dejaba el candado tomado y el módulo trabado.
  useEffect(() => {
    if (!recalculando) return
    const avisar = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', avisar)
    return () => window.removeEventListener('beforeunload', avisar)
  }, [recalculando])

  // Realtime sobre el período (con polling de respaldo).
  // Resuelve el caso inverso al candado huérfano: que el recálculo YA haya
  // terminado bien en la base y la pantalla siguiera girando porque nadie
  // volvía a consultar. También muestra en vivo el avance del otro usuario.
  useEffect(() => {
    const pid = periodo?.id
    if (!pid) return

    let respaldo: ReturnType<typeof setInterval> | null = null
    // Al salir de la pantalla (o cambiar de período) se cierra el canal, y ese
    // cierre llega acá como 'CLOSED'. Sin esta marca arrancaba el polling de
    // respaldo después del desmontaje y nadie lo apagaba: cada visita a
    // Facturación dejaba una consulta cada 5 s andando hasta recargar la página.
    let cerrado = false

    const aplicarFila = (fila: any) => {
      if (cerrado || !fila) return
      const estadoPrevio = periodoEstadoRef.current
      setPeriodo(prev => (prev && prev.id === fila.id ? { ...prev, ...fila } : prev))
      periodoEstadoRef.current = fila.estado
      // El candado se soltó y no fuimos nosotros: recargar la grilla, porque
      // los importes que hay en pantalla quedaron viejos.
      if (estadoPrevio === 'procesando' && fila.estado !== 'procesando' && !recalculandoRef.current) {
        void cargarFacturacion()
      }
    }

    const releerPeriodo = async () => {
      const { data } = await (supabase.from('periodos_facturacion') as any)
        .select('*').eq('id', pid).maybeSingle()
      aplicarFila(data)
    }

    const canal = supabase
      .channel(`periodo-facturacion-${pid}`)
      .on(
        'postgres_changes' as any,
        { event: 'UPDATE', schema: 'public', table: 'periodos_facturacion', filter: `id=eq.${pid}` },
        (payload: any) => aplicarFila(payload.new)
      )
      .subscribe((status: string) => {
        if (cerrado) return
        if (status === 'SUBSCRIBED') {
          if (respaldo) { clearInterval(respaldo); respaldo = null }
        } else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) {
          // Realtime no disponible en esta instancia: polling cada 5 s.
          if (!respaldo) respaldo = setInterval(() => { void releerPeriodo() }, 5000)
        }
      })

    return () => {
      // Primero la marca: removeChannel avisa 'CLOSED' al callback de arriba.
      cerrado = true
      if (respaldo) { clearInterval(respaldo); respaldo = null }
      void supabase.removeChannel(canal)
    }
  }, [periodo?.id])

  // Al volver a la pestaña, releer el período si figura en 'procesando'.
  // Cubre el caso de realtime caído mientras la pestaña estaba en background.
  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState !== 'visible') return
      if (periodoEstadoRef.current !== 'procesando') return
      if (recalculandoRef.current) return
      void cargarFacturacion()
    }
    document.addEventListener('visibilitychange', alVolver)
    window.addEventListener('focus', alVolver)
    return () => {
      document.removeEventListener('visibilitychange', alVolver)
      window.removeEventListener('focus', alVolver)
    }
  }, [])

  // Recalcular período abierto - REGENERACIÓN COMPLETA desde cero (misma lógica que PeriodosTab)
  /**
   * Cálculo de la facturación de una semana (el mismo para el recálculo y para la Vista
   * Previa). Devuelve, por conductor, la fila de facturacion_conductores y sus líneas de
   * detalle, sin guardar nada. Con simular = true no escribe NADA en la base (Vista Previa):
   * no limpia el kardex ni crea garantías.
   */
  async function calcularFacturacionSemana(ctx: {
    periodoId: string | null
    fechaInicio: string
    fechaFin: string
    semanaNum: number
    anioNum: number
    sedeDelPeriodo: string | null | undefined
    simular: boolean
    latido: (actual: number, total: number) => void
    // Solo estos conductores (por DNI): actualización automática de una fila, sin tocar al resto
    soloDnis?: Set<string>
  }): Promise<
    | { sinConductores: true }
    | { sinConductores: false; pendientesGuardar: PendienteGuardar[]; totalCargosGlobal: number; totalDescuentosGlobal: number }
  > {
    const { periodoId, fechaInicio, fechaFin, semanaNum, anioNum, sedeDelPeriodo, simular, latido, soloDnis } = ctx
    // 3. Cargar conductores desde asignaciones que se solapan con la semana + penalidades pendientes
    const conductoresControl: { numero_dni: string; estado: string; patente: string; modalidad: string; valor_alquiler: number | null; tiene_gnc: boolean; tiene_telepase: boolean }[] = []
    const dnisAgregadosRecalc = new Set<string>()
    const dnisConPenalidadesRecalc = new Set<string>()

    // 3a. Conductores con asignaciones activas/finalizadas que se solapan con la semana
    {
      const { data: asignacionesSemanaRecalc } = await (supabase
        .from('asignaciones_conductores') as any)
        .select(`
          conductor_id, horario, fecha_inicio, fecha_fin, estado,
          asignaciones!inner(horario, estado, fecha_fin, vehiculo_id, vehiculos(patente, gnc, telepase, updated_at)),
          conductores!inner(numero_dni, sede_id)
        `)
        .or(FILTRO_FILAS_CONDUCTOR_QUE_CUENTAN)
        .order('fecha_inicio', { ascending: false })

      const semInicioRecalc = parseISO(fechaInicio)
      const semFinRecalc = parseISO(fechaFin)

      for (const ac of (asignacionesSemanaRecalc || []) as any[]) {
        const cond = ac.conductores
        const asig = ac.asignaciones
        if (!cond || !asig) continue
        if (sedeDelPeriodo && cond.sede_id !== sedeDelPeriodo) continue

        // Skip PROGRAMADO y huérfanos
        const estadoPadreRecExtra = (asig.estado || '').toLowerCase()
        if (['programado', 'programada'].includes(estadoPadreRecExtra)) continue
        if (['finalizada', 'cancelada', 'finalizado', 'cancelado'].includes(estadoPadreRecExtra) && !asig.fecha_fin) continue
        if (!ac.fecha_inicio && !asig.fecha_inicio) continue

        // Verificar solapamiento con la semana (normalizar sin hora)
        const acInicioRecExtra = ac.fecha_inicio ? parseISO(toArgDate(ac.fecha_inicio)) : new Date('2020-01-01')
        const acFinRecExtra = ac.fecha_fin ? parseISO(toArgDate(ac.fecha_fin))
          : (asig.fecha_fin ? parseISO(toArgDate(asig.fecha_fin)) : new Date('2099-12-31'))
        if (acFinRecExtra < semInicioRecalc || acInicioRecExtra > semFinRecalc) continue

        if (!dnisAgregadosRecalc.has(cond.numero_dni)) {
          dnisAgregadosRecalc.add(cond.numero_dni)
          const modalidad = (asig.horario || '') === 'todo_dia' ? 'CARGO' : 'TURNO'
          conductoresControl.push({
            numero_dni: cond.numero_dni,
            estado: 'Activo',
            patente: asig.vehiculos?.patente || '',
            modalidad,
            valor_alquiler: null,
            tiene_gnc: asig.vehiculos?.gnc === true,
            tiene_telepase: asig.vehiculos?.telepase === true,
          })
        }
      }
    }

    // 3b. Conductores con penalidades aplicadas (aprobadas desde incidencias) en la semana
    {
      const { data: penalidadesPendientesRecalc } = await (supabase
        .from('penalidades') as any)
        .select('conductor_id, conductores!inner(id, numero_dni, sede_id)')
        .eq('semana_aplicacion', semanaNum)
        .eq('anio_aplicacion', anioNum)
        .eq('aplicado', true)
        .neq('rechazado', true)

      // Para conductores SIN asignacion en la semana (ej. de baja con multa pendiente),
      // tomamos patente + grupo de flota + modalidad de su ULTIMA asignacion, para que
      // la fila muestre de que auto/grupo venia (informativo; no afecta el cobro).
      const condIdsPenalidad = [...new Set(
        (penalidadesPendientesRecalc || [])
          .map((p: any) => p.conductores?.id)
          .filter(Boolean)
      )] as string[]

      const ultimaAsigPorConductor = new Map<string, { patente: string; modalidad: string }>()
      if (condIdsPenalidad.length > 0) {
        const { data: asigsPenalidad } = await (supabase
          .from('asignaciones_conductores') as any)
          .select('conductor_id, fecha_inicio, fecha_fin, asignaciones!inner(horario, vehiculos(patente))')
          .in('conductor_id', condIdsPenalidad)
          .order('fecha_inicio', { ascending: false })
        // Primera por conductor = la mas reciente (ya viene ordenado desc)
        for (const ac of (asigsPenalidad || []) as any[]) {
          if (ultimaAsigPorConductor.has(ac.conductor_id)) continue
          const patente = ac.asignaciones?.vehiculos?.patente || ''
          const modalidad = (ac.asignaciones?.horario || '') === 'todo_dia' ? 'CARGO' : 'TURNO'
          ultimaAsigPorConductor.set(ac.conductor_id, { patente, modalidad })
        }
      }

      for (const p of (penalidadesPendientesRecalc || []) as any[]) {
        const cond = p.conductores
        if (!cond || !cond.numero_dni) continue
        if (sedeDelPeriodo && cond.sede_id !== sedeDelPeriodo) continue
        if (dnisAgregadosRecalc.has(cond.numero_dni)) continue
        dnisAgregadosRecalc.add(cond.numero_dni)
        dnisConPenalidadesRecalc.add(cond.numero_dni)
          // Patente + modalidad de la ultima asignacion (grupo_flota se resuelve por patente)
          const ultima = ultimaAsigPorConductor.get(cond.id)
          conductoresControl.push({
            numero_dni: cond.numero_dni,
            estado: 'Activo',
            patente: ultima?.patente || '',
            modalidad: ultima?.modalidad || 'TURNO',
            valor_alquiler: null,
            tiene_gnc: true,
            tiene_telepase: false,
          })
      }
    }

    if (soloDnis) {
      const elegidos = conductoresControl.filter(c => soloDnis.has(c.numero_dni))
      conductoresControl.length = 0
      conductoresControl.push(...elegidos)
    }

    if (!conductoresControl || conductoresControl.length === 0) {
      return { sinConductores: true as const }
    }

    // Obtener datos de conductores desde tabla conductores
    // FILTRAR por sede del período para obtener solo conductores de esta sede
    const dnisControl = conductoresControl.map((c: any) => c.numero_dni)
    let qConductoresRecalc = supabase
      .from('conductores')
      .select('id, nombres, apellidos, numero_dni, numero_cuit, estado_id, fecha_terminacion')
      .in('numero_dni', dnisControl)
    if (sedeDelPeriodo) qConductoresRecalc = qConductoresRecalc.eq('sede_id', sedeDelPeriodo)
    const { data: conductoresData } = await qConductoresRecalc

    const conductoresMap = new Map((conductoresData || []).map((c: any) => [c.numero_dni, c]))
    const conductorIdsTemp = (conductoresData || []).map((c: any) => c.id)

    // Cargar asignaciones_conductores para calcular días reales por modalidad
    const { data: asignacionesConductoresRecalc } = await (supabase
      .from('asignaciones_conductores') as any)
      .select(`
        id, conductor_id, horario, fecha_inicio, fecha_fin, estado, tipo_tarifa,
        asignaciones!inner(id, horario, estado, fecha_inicio, fecha_fin, vehiculo_id, tipo_tarifa, notas, vehiculos(gnc, updated_at))
      `)
      .in('conductor_id', conductorIdsTemp)
      .or(FILTRO_FILAS_CONDUCTOR_QUE_CUENTAN)

    // Cargar historial GNC de vehículos para evaluar por fecha
    const vehiculoIdsRecalc = new Set<string>()
    for (const ac of (asignacionesConductoresRecalc || []) as any[]) {
      const vid = ac.asignaciones?.vehiculo_id
      if (vid) vehiculoIdsRecalc.add(vid)
    }
    const { data: gncHistorialRecalc } = vehiculoIdsRecalc.size > 0
      ? await (supabase.from('vehiculos_gnc_historial') as any)
          .select('vehiculo_id, accion, fecha')
          .in('vehiculo_id', [...vehiculoIdsRecalc])
          .order('fecha', { ascending: false })
      : { data: [] }
    const gncHistorialMapRecalc = new Map<string, GncHistorialEntry[]>()
    for (const h of (gncHistorialRecalc || []) as GncHistorialEntry[]) {
      if (!gncHistorialMapRecalc.has(h.vehiculo_id)) gncHistorialMapRecalc.set(h.vehiculo_id, [])
      gncHistorialMapRecalc.get(h.vehiculo_id)!.push(h)
    }

    // Rastrear la fecha_fin más tardía de asignaciones por conductor
    const maxAsigFinRecalc = new Map<string, string>()
    // Rastrear primera fecha efectiva de asignación por conductor (para proyectado)
    const primeraFechaRecalc = new Map<string, Date>()

    // Calcular días reales por conductor por modalidad+GNC
    // Cada combinación modalidad+GNC genera una línea de alquiler separada
    interface ProrrateoRecalc {
      CARGO: number; TURNO_DIURNO: number; TURNO_NOCTURNO: number;
      CARGO_SIN_GNC: number; TURNO_DIURNO_SIN_GNC: number; TURNO_NOCTURNO_SIN_GNC: number;
    }
    const prorrateoRecalcMap = new Map<string, ProrrateoRecalc>()
    // Tarifa dual: contador paralelo con los dias que pertenecen a asignaciones
    // con tipo_tarifa='nueva' (subconjunto de los contadores principales).
    const diasTarifaNuevaRecalcMap = new Map<string, ProrrateoRecalc>()
    conductorIdsTemp.forEach((id: string) => {
      prorrateoRecalcMap.set(id, { CARGO: 0, TURNO_DIURNO: 0, TURNO_NOCTURNO: 0, CARGO_SIN_GNC: 0, TURNO_DIURNO_SIN_GNC: 0, TURNO_NOCTURNO_SIN_GNC: 0 })
      diasTarifaNuevaRecalcMap.set(id, { CARGO: 0, TURNO_DIURNO: 0, TURNO_NOCTURNO: 0, CARGO_SIN_GNC: 0, TURNO_DIURNO_SIN_GNC: 0, TURNO_NOCTURNO_SIN_GNC: 0 })
    })

    // Set de fechas ya contadas por conductor para deduplicar registros duplicados
    const diasContadosRecalc = new Map<string, Set<string>>()
    conductorIdsTemp.forEach((id: string) => diasContadosRecalc.set(id, new Set()))
    // Tarifa de cada día contado (para el descuento del referido, utils/descuentoReferido.ts)
    const tarifaDiaRecalc = new Map<string, Map<string, { modalidad: 'DIURNO' | 'NOCTURNO' | 'CARGO'; gnc: boolean; tarifa: 'antigua' | 'nueva' }>>()

    const fechaInicioSemanaRecalc = parseISO(fechaInicio)
    // Recalcular capa los días hasta HOY en timezone Argentina (no del navegador)
    const hoyRecalc = parseISO(argDateFmt.format(new Date()) + 'T00:00:00')
    const finSemanaRecalc = parseISO(fechaFin)
    const fechaFinSemanaRecalc = hoyRecalc < finSemanaRecalc ? hoyRecalc : finSemanaRecalc

    // Map de conductor_id → fecha_terminacion (tope de días para conductores de baja)
    const fechaTerminacionMap = new Map<string, Date>()
    for (const [, c] of conductoresMap) {
      if (c.fecha_terminacion) {
        fechaTerminacionMap.set(c.id, parseISO(c.fecha_terminacion))
      }
    }

    // Cargar devoluciones con fecha_baja (requiere fecha_terminacion) y sin_cobro (independiente)
    const conductoresConFechaBajaRecalc = new Set<string>()
    const conductoresSinCobroRecalc = new Set<string>()
    const conductoresConTermRecalc = [...fechaTerminacionMap.keys()]
    // fecha_baja: solo aplica a conductores con fecha_terminacion
    if (conductoresConTermRecalc.length > 0) {
      const { data: devolucionesFechaBajaRecalc } = await (supabase as any)
        .from('programaciones_onboarding')
        .select('conductor_id, conductor_diurno_id, conductor_nocturno_id')
        .eq('devolucion_vehiculo', true)
        .eq('ultimo_dia_cobro', 'fecha_baja')
      for (const d of (devolucionesFechaBajaRecalc || []) as any[]) {
        const ids = [d.conductor_id, d.conductor_diurno_id, d.conductor_nocturno_id].filter(Boolean)
        for (const id of ids) {
          if (conductoresConTermRecalc.includes(id)) conductoresConFechaBajaRecalc.add(id)
        }
      }
    }
    // sin_cobro: buscar para TODOS los conductores del periodo
    const conductorIdsRecalc = [...conductoresMap.values()].map((c: any) => c.id)
    if (conductorIdsRecalc.length > 0) {
      const { data: devolucionesSinCobroRecalc } = await (supabase as any)
        .from('programaciones_onboarding')
        .select('conductor_id, conductor_diurno_id, conductor_nocturno_id')
        .eq('devolucion_vehiculo', true)
        .eq('ultimo_dia_cobro', 'sin_cobro')
      for (const d of (devolucionesSinCobroRecalc || []) as any[]) {
        const ids = [d.conductor_id, d.conductor_diurno_id, d.conductor_nocturno_id].filter(Boolean)
        for (const id of ids) {
          if (conductorIdsRecalc.includes(id)) conductoresSinCobroRecalc.add(id)
        }
      }
    }

    // Descuentos por hora de entrega (misma lógica que Vista Previa)
    const descuentosPorHoraRecalc = new Map<string, { descuento: number; modalidad: string }>()
    // Aviso de "ingreso con descuento por hora de entrega" (se muestra en la grilla)
    const alertaIngresoRecalc = new Map<string, { tipo: 'medio_turno' | 'dia_completo'; hora_entrega: string; fecha_entrega: string; descuento_turnos: number }>()
    // Vehículo fuera de servicio (utils/cierreAsignacion.ts): descuentos de diurno / a cargo.
    // Se juntan durante el recorrido y se aplican al final, solo si ese día se cobra.
    const pendientesCierreRecalc = new Map<string, { conductorId: string; fecha: string; modalidad: 'TURNO_DIURNO' | 'CARGO'; descuento: number }>()
    const descuentosCierreRecalc = new Map<string, { TURNO_DIURNO: number; CARGO: number }>()
    // Fecha (yyyy-MM-dd) del descuento por hora de entrega, para el tope de 1 turno por día
    const fechaDescEntregaRecalc = new Map<string, string>()

    // Pre-scan: detectar conductores que ya tenían asignación activa ANTES de esta semana
    // Si un conductor ya estaba trabajando (cambio de vehículo), NO se le aplica descuento por hora de entrega
    const conductoresConAsignacionPreviaRecalc = new Set<string>()
    // Set de fechas_inicio de asignaciones por conductor — para resolver overlap en día de entrega
    // Regla: si asig A termina el día X y asig B empieza el día X (del mismo conductor), el día X cuenta para B
    const fechasInicioAsigRecalc = new Map<string, Set<string>>()
    for (const ac of (asignacionesConductoresRecalc || []) as any[]) {
      const asignacion = ac.asignaciones
      if (!asignacion) continue
      const estadoPadre = (asignacion.estado || '').toLowerCase()
      if (['programado', 'programada'].includes(estadoPadre)) continue
      if (['finalizada', 'cancelada', 'finalizado', 'cancelado'].includes(estadoPadre) && !asignacion.fecha_fin) continue
      if (!ac.fecha_inicio && !asignacion.fecha_inicio) continue
      const cIni = ac.fecha_inicio ? parseISO(toArgDate(ac.fecha_inicio)) : null
      const pIni = asignacion.fecha_inicio ? parseISO(toArgDate(asignacion.fecha_inicio)) : null
      const inicioEfectivo = cIni && pIni ? (cIni > pIni ? cIni : pIni) : (cIni || pIni)
      // Un tramo cuenta como "asignación previa" (y exime del descuento por hora de entrega)
      // si empezo antes de la semana y llega HASTA el primer dia o mas alla. Mismo criterio
      // que en Vista Previa: en el turno seguido (entrega y recibe el mismo lunes) el
      // conductor no perdio medio turno, solo cambio de vehiculo -> no corresponde descontar.
      const cFinPrev = ac.fecha_fin ? parseISO(toArgDate(ac.fecha_fin)) : null
      const pFinPrev = asignacion.fecha_fin ? parseISO(toArgDate(asignacion.fecha_fin)) : null
      const finEfectivoPrev = cFinPrev && pFinPrev ? (cFinPrev < pFinPrev ? cFinPrev : pFinPrev) : (cFinPrev || pFinPrev)
      if (inicioEfectivo && inicioEfectivo < fechaInicioSemanaRecalc && (!finEfectivoPrev || finEfectivoPrev >= fechaInicioSemanaRecalc)) {
        conductoresConAsignacionPreviaRecalc.add(ac.conductor_id)
      }
      if (inicioEfectivo) {
        const setFechas = fechasInicioAsigRecalc.get(ac.conductor_id) || new Set<string>()
        setFechas.add(format(inicioEfectivo, 'yyyy-MM-dd'))
        fechasInicioAsigRecalc.set(ac.conductor_id, setFechas)
      }
    }

    for (const ac of (asignacionesConductoresRecalc || []) as any[]) {
      const asignacion = ac.asignaciones
      if (!asignacion) continue

      // Skip PROGRAMADO — asignación no ha iniciado, no cuenta para facturación
      const estadoPadre = (asignacion.estado || '').toLowerCase()
      if (['programado', 'programada'].includes(estadoPadre)) continue
      // Skip orphan: padre finalizado/cancelado sin fecha_fin
      if (['finalizada', 'cancelada', 'finalizado', 'cancelado'].includes(estadoPadre) && !asignacion.fecha_fin) continue
      // Skip huérfano sin fecha_inicio (ni conductor ni padre)
      if (!ac.fecha_inicio && !asignacion.fecha_inicio) continue

      // Inicio: usar la fecha MÁS TARDÍA entre conductor y padre (Entrega Real)
      // para no cobrar antes de que el vehículo fuera realmente entregado
      const conductorInicioR = ac.fecha_inicio ? parseISO(toArgDate(ac.fecha_inicio)) : null
      const padreInicioR = asignacion.fecha_inicio ? parseISO(toArgDate(asignacion.fecha_inicio)) : null
      const acInicio = conductorInicioR && padreInicioR
        ? (conductorInicioR > padreInicioR ? conductorInicioR : padreInicioR)
        : (conductorInicioR || padreInicioR || fechaInicioSemanaRecalc)
      // Fin: usar el MENOR entre fecha_fin del conductor y fecha_fin del padre
      const conductorFinR = ac.fecha_fin ? parseISO(toArgDate(ac.fecha_fin)) : null
      const padreFinR = asignacion.fecha_fin ? parseISO(toArgDate(asignacion.fecha_fin)) : null
      const acFin = conductorFinR && padreFinR
        ? (conductorFinR < padreFinR ? conductorFinR : padreFinR)
        : (conductorFinR || padreFinR || fechaFinSemanaRecalc)

      if (acFin < fechaInicioSemanaRecalc || acInicio > fechaFinSemanaRecalc) continue

      const efectivoInicio = acInicio < fechaInicioSemanaRecalc ? fechaInicioSemanaRecalc : acInicio
      let efectivoFin = acFin > fechaFinSemanaRecalc ? fechaFinSemanaRecalc : acFin

      // Rastrear primera fecha efectiva (para proyectado)
      const existingPF = primeraFechaRecalc.get(ac.conductor_id)
      if (!existingPF || efectivoInicio < existingPF) {
        primeraFechaRecalc.set(ac.conductor_id, efectivoInicio)
      }

      // Regla: si otra asignación del mismo conductor EMPIEZA el día en que esta TERMINA,
      // ese día cuenta para la nueva. Recortamos efectivoFin en 1 día.
      const fechasInicioSetR = fechasInicioAsigRecalc.get(ac.conductor_id)
      if (fechasInicioSetR) {
        const finKeyR = format(efectivoFin, 'yyyy-MM-dd')
        // FIX: mismo criterio que en Vista Previa — comparar contra el inicio REAL
        // (acInicio), no contra efectivoInicio (recortado al inicio de semana).
        const inicioKeyR = format(acInicio, 'yyyy-MM-dd')
        if (fechasInicioSetR.has(finKeyR) && finKeyR !== inicioKeyR) {
          const nuevoFinR = new Date(efectivoFin)
          nuevoFinR.setDate(nuevoFinR.getDate() - 1)
          efectivoFin = nuevoFinR
        }
      }

      const esSinCobroRecalc = conductoresSinCobroRecalc.has(ac.conductor_id)

      // Aplicar fecha_terminacion como tope si el conductor tiene devolución con ultimo_dia_cobro='fecha_baja'
      const fechaTermRecalc = fechaTerminacionMap.get(ac.conductor_id)
      if (fechaTermRecalc && conductoresConFechaBajaRecalc.has(ac.conductor_id) && efectivoFin > fechaTermRecalc && acInicio <= fechaTermRecalc) {
        efectivoFin = fechaTermRecalc
      }
      const prorrateo = prorrateoRecalcMap.get(ac.conductor_id)
      if (!prorrateo) continue

      const modalidadAsignacion = asignacion.horario
      const horarioLower = (ac.horario || '').toLowerCase().trim()
      const vehiculoGncActual = asignacion.vehiculos?.gnc === true
      const vehiculoIdR = asignacion.vehiculo_id

      // Determinar modalidad para regla GNC
      const modalidadGnc: 'CARGO' | 'TURNO_DIURNO' | 'TURNO_NOCTURNO' =
        (modalidadAsignacion === 'todo_dia' || horarioLower === 'todo_dia') ? 'CARGO'
        : (modalidadAsignacion === 'turno' && (horarioLower === 'nocturno' || horarioLower === 'n')) ? 'TURNO_NOCTURNO'
        : 'TURNO_DIURNO'

      // Vehículo fuera de servicio (utils/cierreAsignacion.ts), mismo criterio que Vista Previa
      const cierreR = evaluarCierre(timestampCierre(ac.fecha_fin, asignacion.fecha_fin), asignacion.notas)
      if (cierreR) {
        if (modalidadGnc === 'TURNO_NOCTURNO') {
          if (format(efectivoFin, 'yyyy-MM-dd') === cierreR.fecha) {
            const finSinCierreR = new Date(efectivoFin)
            finSinCierreR.setDate(finSinCierreR.getDate() - 1)
            efectivoFin = finSinCierreR
          }
        } else {
          const descR = descuentoCierre(modalidadGnc, cierreR, paramsCierre)
          if (descR > 0) pendientesCierreRecalc.set(`${ac.conductor_id}|${cierreR.fecha}|${modalidadGnc}`, { conductorId: ac.conductor_id, fecha: cierreR.fecha, modalidad: modalidadGnc, descuento: descR })
        }
      }

      // Contar días deduplicando por fecha (evita doble conteo con registros duplicados)
      // Si es sin_cobro, no contar ningún día pero dejar pasar al conductor
      const fechasContadasR = diasContadosRecalc.get(ac.conductor_id)!
      if (!esSinCobroRecalc) {
        const cursorR = new Date(efectivoInicio)
        while (cursorR <= efectivoFin) {
          const key = format(cursorR, 'yyyy-MM-dd')
          if (!fechasContadasR.has(key)) {
            fechasContadasR.add(key)
            // Evaluar GNC por fecha usando historial
            const gncEsteDia = tieneGncEnFecha(vehiculoIdR, key, modalidadGnc, gncHistorialMapRecalc, vehiculoGncActual)
            // Tarifa dual: si la asignacion es tarifa nueva, contar tambien en el mapa paralelo
            const bucketNuevaR = ((ac.tipo_tarifa || asignacion.tipo_tarifa) === 'nueva') ? diasTarifaNuevaRecalcMap.get(ac.conductor_id) : undefined
            if (modalidadGnc === 'CARGO') {
              if (gncEsteDia) { prorrateo.CARGO++; if (bucketNuevaR) bucketNuevaR.CARGO++ } else { prorrateo.CARGO_SIN_GNC++; if (bucketNuevaR) bucketNuevaR.CARGO_SIN_GNC++ }
            } else if (modalidadGnc === 'TURNO_NOCTURNO') {
              if (gncEsteDia) { prorrateo.TURNO_NOCTURNO++; if (bucketNuevaR) bucketNuevaR.TURNO_NOCTURNO++ } else { prorrateo.TURNO_NOCTURNO_SIN_GNC++; if (bucketNuevaR) bucketNuevaR.TURNO_NOCTURNO_SIN_GNC++ }
            } else {
              if (gncEsteDia) { prorrateo.TURNO_DIURNO++; if (bucketNuevaR) bucketNuevaR.TURNO_DIURNO++ } else { prorrateo.TURNO_DIURNO_SIN_GNC++; if (bucketNuevaR) bucketNuevaR.TURNO_DIURNO_SIN_GNC++ }
            }
            const tarifasDia = tarifaDiaRecalc.get(ac.conductor_id) || new Map()
            tarifasDia.set(key, {
              modalidad: modalidadGnc === 'CARGO' ? 'CARGO' : modalidadGnc === 'TURNO_NOCTURNO' ? 'NOCTURNO' : 'DIURNO',
              gnc: gncEsteDia,
              tarifa: bucketNuevaR ? 'nueva' : 'antigua',
            })
            tarifaDiaRecalc.set(ac.conductor_id, tarifasDia)
          }
          cursorR.setDate(cursorR.getDate() + 1)
        }
      }

      const teniaDescEntregaR = descuentosPorHoraRecalc.has(ac.conductor_id)

      // Detectar descuento por hora de entrega (mismas reglas que Vista Previa)
      const modalidadDescR = (modalidadAsignacion === 'todo_dia' || horarioLower === 'todo_dia')
        ? 'CARGO'
        : (modalidadAsignacion === 'turno' && (horarioLower === 'nocturno' || horarioLower === 'n'))
          ? 'TURNO_NOCTURNO'
          : 'TURNO_DIURNO'
      if ((modalidadDescR === 'TURNO_DIURNO' || modalidadDescR === 'CARGO') && acInicio >= fechaInicioSemanaRecalc && !descuentosPorHoraRecalc.has(ac.conductor_id) && !conductoresConAsignacionPreviaRecalc.has(ac.conductor_id)) {
        // Solo usar fecha_inicio del padre (entrega real) — no el fallback del conductor
        const rawTs = asignacion.fecha_inicio
        if (rawTs) {
          const horaR = getArgHour(rawTs)
          const avisoIngreso = (tipo: 'medio_turno' | 'dia_completo', descuento: number) =>
            alertaIngresoRecalc.set(ac.conductor_id, { tipo, hora_entrega: toArgTime(rawTs), fecha_entrega: displayArgDate(toArgDate(rawTs)), descuento_turnos: descuento })
          if (modalidadDescR === 'TURNO_DIURNO') {
            if (horaR >= horasCorteTurno.diurno) {
              descuentosPorHoraRecalc.set(ac.conductor_id, { descuento: horasCorteTurno.descDiurnoDespues, modalidad: 'TURNO_DIURNO' })
              avisoIngreso('dia_completo', horasCorteTurno.descDiurnoDespues)
            } else {
              descuentosPorHoraRecalc.set(ac.conductor_id, { descuento: horasCorteTurno.descDiurnoAntes, modalidad: 'TURNO_DIURNO' })
              avisoIngreso('medio_turno', horasCorteTurno.descDiurnoAntes)
            }
          } else if (modalidadDescR === 'CARGO' && horaR >= horasCorteTurno.cargo) {
            descuentosPorHoraRecalc.set(ac.conductor_id, { descuento: horasCorteTurno.descCargoDespues, modalidad: 'CARGO' })
            avisoIngreso('medio_turno', horasCorteTurno.descCargoDespues)
          }
        }
      }

      if (!teniaDescEntregaR && descuentosPorHoraRecalc.has(ac.conductor_id) && asignacion.fecha_inicio) {
        fechaDescEntregaRecalc.set(ac.conductor_id, toArgDate(asignacion.fecha_inicio))
      }

      // Rastrear fecha_fin más tardía de asignación
      const finRealStrR = toArgDate(ac.fecha_fin || asignacion.fecha_fin || '')
      if (finRealStrR && finRealStrR > (maxAsigFinRecalc.get(ac.conductor_id) || '')) {
        maxAsigFinRecalc.set(ac.conductor_id, finRealStrR)
      }
    }

    // Vehículo fuera de servicio: descuento solo si ese día se cobra (con esta asignación o la
    // de reemplazo), con tope de 1 turno por día sumando el descuento por hora de entrega.
    const descontadoPorDiaR = new Map<string, number>()
    for (const p of pendientesCierreRecalc.values()) {
      if (!diasContadosRecalc.get(p.conductorId)?.has(p.fecha)) continue
      const claveDia = `${p.conductorId}|${p.fecha}`
      let yaDescontado = descontadoPorDiaR.get(claveDia)
      if (yaDescontado === undefined) {
        yaDescontado = fechaDescEntregaRecalc.get(p.conductorId) === p.fecha ? (descuentosPorHoraRecalc.get(p.conductorId)?.descuento || 0) : 0
      }
      const aplicado = Math.min(p.descuento, Math.max(0, 1 - yaDescontado))
      descontadoPorDiaR.set(claveDia, yaDescontado + aplicado)
      if (aplicado <= 0) continue
      const acumulado = descuentosCierreRecalc.get(p.conductorId) || { TURNO_DIURNO: 0, CARGO: 0 }
      acumulado[p.modalidad] += aplicado
      descuentosCierreRecalc.set(p.conductorId, acumulado)
    }

    // Determinar conductores con asignación activa al cierre de la semana
    const conductoresConAsignacionAlCierreRecalc = new Set<string>()
    // Toshipass: con alguna asignación sin fecha de fin = no devolvió el auto
    const conductoresConAsignacionAbiertaRecalc = new Set<string>()
    ;(asignacionesConductoresRecalc || []).forEach((ac: any) => {
      const asignacion = ac.asignaciones
      if (!asignacion) return
      const estadoPadreR = (asignacion.estado || '').toLowerCase()
      if (['programado', 'programada', 'cancelado', 'cancelada'].includes(estadoPadreR)) return
      const acFinR = ac.fecha_fin ? parseISO(toArgDate(ac.fecha_fin)) : null
      const asigFinR = asignacion.fecha_fin ? parseISO(toArgDate(asignacion.fecha_fin)) : null
      if (!acFinR && !asigFinR) conductoresConAsignacionAbiertaRecalc.add(ac.conductor_id)
      const finEfectivoR = acFinR || asigFinR
      if (!finEfectivoR || finEfectivoR >= fechaFinSemanaRecalc) {
        conductoresConAsignacionAlCierreRecalc.add(ac.conductor_id)
      }
    })

    // Procesar conductores: solo los que tienen al menos 1 día real en la semana
    const ESTADO_ACTIVO_ID_RECALC = '57e9de5f-e6fc-4ff7-8d14-cf8e13e9dbe2'
    const conductoresProcesados: {
      conductor_id: string; conductor_nombre: string; conductor_dni: string | null;
      conductor_cuit: string | null; vehiculo_patente: string | null;
      tiene_gnc: boolean;
      tiene_telepase: boolean;
      dias_turno_diurno: number; dias_turno_diurno_sin_gnc: number;
      dias_turno_nocturno: number; dias_turno_nocturno_sin_gnc: number;
      dias_cargo: number; dias_cargo_sin_gnc: number;
      tarifa_nueva_dias: { CARGO: number; TURNO_DIURNO: number; TURNO_NOCTURNO: number; CARGO_SIN_GNC: number; TURNO_DIURNO_SIN_GNC: number; TURNO_NOCTURNO_SIN_GNC: number };
      total_dias: number;
      estado_billing: 'Activo' | 'Pausa' | 'De baja';
      fecha_baja_no_coincide?: boolean;
    }[] = []
    const dnisYaProcesados = new Set<string>()

    for (const control of conductoresControl) {
      if (dnisYaProcesados.has(control.numero_dni)) continue
      dnisYaProcesados.add(control.numero_dni)

      const conductorData = conductoresMap.get(control.numero_dni)
      if (!conductorData) continue

      const prorrateo = prorrateoRecalcMap.get(conductorData.id) || { CARGO: 0, TURNO_DIURNO: 0, TURNO_NOCTURNO: 0, CARGO_SIN_GNC: 0, TURNO_DIURNO_SIN_GNC: 0, TURNO_NOCTURNO_SIN_GNC: 0 }
      const totalDiasBrutos = Math.min(7, prorrateo.CARGO + prorrateo.TURNO_DIURNO + prorrateo.TURNO_NOCTURNO + prorrateo.CARGO_SIN_GNC + prorrateo.TURNO_DIURNO_SIN_GNC + prorrateo.TURNO_NOCTURNO_SIN_GNC)
      // Descuento por hora de entrega: restar turnos descontados
      const descInfoRecalc = descuentosPorHoraRecalc.get(conductorData.id)
      const descuentoRecalc = descInfoRecalc?.descuento || 0
      // Vehículo fuera de servicio: medio turno al diurno / a cargo (no puede superar los días contados)
      const descCierreInfoR = descuentosCierreRecalc.get(conductorData.id)
      const descCierreDiurnoR = Math.min(descCierreInfoR?.TURNO_DIURNO || 0, prorrateo.TURNO_DIURNO + prorrateo.TURNO_DIURNO_SIN_GNC)
      const descCierreCargoR = Math.min(descCierreInfoR?.CARGO || 0, prorrateo.CARGO + prorrateo.CARGO_SIN_GNC)
      const totalDias = Math.max(0, totalDiasBrutos - descuentoRecalc - descCierreDiurnoR - descCierreCargoR)

      // Ajustar días por modalidad restando el descuento de la modalidad correspondiente
      // El descuento se aplica a la variante con GNC primero, luego sin GNC
      let diasDiurnoAjustados = prorrateo.TURNO_DIURNO
      let diasDiurnoSinGncAjustados = prorrateo.TURNO_DIURNO_SIN_GNC
      const diasNocturnoAjustados = prorrateo.TURNO_NOCTURNO
      const diasNocturnoSinGncAjustados = prorrateo.TURNO_NOCTURNO_SIN_GNC
      let diasCargoAjustados = prorrateo.CARGO
      let diasCargoSinGncAjustados = prorrateo.CARGO_SIN_GNC
      if (descInfoRecalc) {
        let descRestante = descInfoRecalc.descuento
        if (descInfoRecalc.modalidad === 'TURNO_DIURNO') {
          const descGnc = Math.min(descRestante, diasDiurnoAjustados)
          diasDiurnoAjustados = Math.max(0, diasDiurnoAjustados - descGnc)
          descRestante -= descGnc
          if (descRestante > 0) diasDiurnoSinGncAjustados = Math.max(0, diasDiurnoSinGncAjustados - descRestante)
        } else if (descInfoRecalc.modalidad === 'CARGO') {
          const descGnc = Math.min(descRestante, diasCargoAjustados)
          diasCargoAjustados = Math.max(0, diasCargoAjustados - descGnc)
          descRestante -= descGnc
          if (descRestante > 0) diasCargoSinGncAjustados = Math.max(0, diasCargoSinGncAjustados - descRestante)
        }
      }
      // Igual que el descuento por hora de entrega: primero la variante con GNC, luego sin GNC
      if (descCierreDiurnoR > 0) {
        let restante = descCierreDiurnoR
        const conGnc = Math.min(restante, diasDiurnoAjustados)
        diasDiurnoAjustados = Math.max(0, diasDiurnoAjustados - conGnc)
        restante -= conGnc
        if (restante > 0) diasDiurnoSinGncAjustados = Math.max(0, diasDiurnoSinGncAjustados - restante)
      }
      if (descCierreCargoR > 0) {
        let restante = descCierreCargoR
        const conGnc = Math.min(restante, diasCargoAjustados)
        diasCargoAjustados = Math.max(0, diasCargoAjustados - conGnc)
        restante -= conGnc
        if (restante > 0) diasCargoSinGncAjustados = Math.max(0, diasCargoSinGncAjustados - restante)
      }

      // Excluir solo a los que NO tuvieron ningún día en la semana (nunca asignados).
      // Si tuvo días brutos pero el neto quedó en 0 por descuento (ej. entrega fuera de
      // turno), se mantiene visible con total_dias = 0. SALVO regla previa: penalidades
      // pendientes o devolución sin_cobro también quedan.
      if (totalDiasBrutos === 0 && !dnisConPenalidadesRecalc.has(control.numero_dni) && !conductoresSinCobroRecalc.has(conductorData.id)) continue

      // Priorizar estado_id: si el conductor está ACTIVO, no importa fecha_terminacion vieja
      const esDeBaja = conductorData.estado_id !== ESTADO_ACTIVO_ID_RECALC
      const tieneAsignacionCierreRecalc = conductoresConAsignacionAlCierreRecalc.has(conductorData.id)
      const estadoBilling: 'Activo' | 'Pausa' | 'De baja' = esDeBaja
        ? 'De baja'
        : ((totalDias >= 7 || tieneAsignacionCierreRecalc) ? 'Activo' : 'Pausa')

      // Detectar si fecha_terminacion no coincide con fecha_fin de asignación
      // Solo aplica si el conductor está de baja — si está ACTIVO, fecha_terminacion es residuo.
      const maxFinAsigR = maxAsigFinRecalc.get(conductorData.id)
      const ftStrR = conductorData.fecha_terminacion ? conductorData.fecha_terminacion.substring(0, 10) : null
      const fechaBajaNoCoincide = esDeBaja && !!(ftStrR && maxFinAsigR && ftStrR !== maxFinAsigR)

      conductoresProcesados.push({
        conductor_id: conductorData.id,
        conductor_nombre: `${conductorData.nombres || ''} ${conductorData.apellidos || ''}`.trim(),
        conductor_dni: conductorData.numero_dni,
        conductor_cuit: conductorData.numero_cuit,
        vehiculo_patente: control.patente || null,
        tiene_gnc: control.tiene_gnc === true,
        tiene_telepase: control.tiene_telepase,
        dias_turno_diurno: diasDiurnoAjustados,
        dias_turno_diurno_sin_gnc: diasDiurnoSinGncAjustados,
        dias_turno_nocturno: diasNocturnoAjustados,
        dias_turno_nocturno_sin_gnc: diasNocturnoSinGncAjustados,
        dias_cargo: diasCargoAjustados,
        dias_cargo_sin_gnc: diasCargoSinGncAjustados,
        tarifa_nueva_dias: diasTarifaNuevaRecalcMap.get(conductorData.id) || { CARGO: 0, TURNO_DIURNO: 0, TURNO_NOCTURNO: 0, CARGO_SIN_GNC: 0, TURNO_DIURNO_SIN_GNC: 0, TURNO_NOCTURNO_SIN_GNC: 0 },
        total_dias: totalDias,
        estado_billing: estadoBilling,
        fecha_baja_no_coincide: fechaBajaNoCoincide,
      })
    }

    const conductorIds = conductoresProcesados.map(c => c.conductor_id)
    // Régimen Toshipass (tarifa nueva desde el corte): pagan Toshipass en lugar de garantía.
    // Incluye conductores nuevos y cambios de tarifa (desde la semana del cambio).
    // Devoluciones de garantía por cambio de tarifa registradas en esta semana (P028, descuento)
    // Referidos: días de esta semana dentro de su primera semana (descuento 5%)
    // 4. Conceptos (precios actuales) y flags de vehículo por patente (snapshot al recalcular)
    // Son independientes entre sí: se piden juntas.
    const patentesRecalc = [...new Set(conductoresProcesados.map(c => c.vehiculo_patente).filter(Boolean))] as string[]
    // Promociones activas (Parámetros > Promociones): días con 10% y días con B1
    const [reglaToshipass, devolucionesGarantia, diasDescuentoReferido, promocionesRecalc, { data: conceptos }, { data: vehiculosFlagsRecalc }] = await Promise.all([
      cargarReglaToshipass(conductorIds, { inicio: fechaInicio, fin: fechaFin }),
      cargarDevolucionesCambioTarifaEnPeriodo(conductorIds, { inicio: fechaInicio, fin: fechaFin }),
      cargarDiasDescuentoReferido(conductorIds, { inicio: fechaInicio, fin: fechaFin }),
      cargarPromocionesSemana(conductorIds, { inicio: fechaInicio, fin: fechaFin }),
      supabase.from('conceptos_nomina').select('*').eq('activo', true),
      patentesRecalc.length > 0
        ? supabase.from('vehiculos').select('patente, gnc, telepase').in('patente', patentesRecalc)
        : Promise.resolve({ data: [] as Array<{ patente: string; gnc: boolean | null; telepase: boolean | null }> }),
    ])

    // Precios DIARIOS (precio_final con IVA = precio real ingresado)
    const conceptosPorCodigo = new Map<string, any>()
    for (const c of ((conceptos || []) as any[])) {
      if (c.codigo) conceptosPorCodigo.set(c.codigo, c)
    }
    const preciosActuales: Record<string, number> = {
      'P001': conceptosPorCodigo.get('P001')?.precio_final || 42714,
      'P002': conceptosPorCodigo.get('P002')?.precio_final || 75429,
      'P003': conceptosPorCodigo.get('P003')?.precio_final || 7143,
      'P013': conceptosPorCodigo.get('P013')?.precio_final || 32714,
      'P014': conceptosPorCodigo.get('P014')?.precio_final || 35571,
      'P015': conceptosPorCodigo.get('P015')?.precio_final || 27000,
      'P016': conceptosPorCodigo.get('P016')?.precio_final || 62571,
      // Tarifa dual: espejos de tarifa nueva. Fallback = precio del codigo antiguo
      // equivalente para nunca facturar $0 si el concepto nuevo aun no esta cargado.
      'P021': conceptosPorCodigo.get('P021')?.precio_final || conceptosPorCodigo.get('P001')?.precio_final || 42714,
      'P022': conceptosPorCodigo.get('P022')?.precio_final || conceptosPorCodigo.get('P002')?.precio_final || 75429,
      'P023': conceptosPorCodigo.get('P023')?.precio_final || conceptosPorCodigo.get('P013')?.precio_final || 32714,
      'P024': conceptosPorCodigo.get('P024')?.precio_final || conceptosPorCodigo.get('P014')?.precio_final || 35571,
      'P025': conceptosPorCodigo.get('P025')?.precio_final || conceptosPorCodigo.get('P015')?.precio_final || 27000,
      'P026': conceptosPorCodigo.get('P026')?.precio_final || conceptosPorCodigo.get('P016')?.precio_final || 62571,
    }

    // Flags de vehículo por patente (snapshot al momento de recalcular)
    const flagsVehiculoMap = new Map<string, { gnc: boolean; telepase: boolean }>()
    ;(vehiculosFlagsRecalc || []).forEach((v: any) => {
      flagsVehiculoMap.set(v.patente, { gnc: v.gnc === true, telepase: v.telepase === true })
    })

    // Precios diarios para alquiler por modalidad + GNC
    const getCodigoAlquiler = (modalidad: 'DIURNO' | 'NOCTURNO' | 'CARGO', tieneGnc: boolean, tipoTarifa: 'antigua' | 'nueva' = 'antigua'): string => {
      const codigosTarifaNueva: Record<string, string> = {
        P001: 'P021', P002: 'P022', P013: 'P023', P014: 'P024', P015: 'P025', P016: 'P026'
      }
      let codigo: string
      if (modalidad === 'CARGO') codigo = tieneGnc ? 'P002' : 'P016'
      else if (modalidad === 'NOCTURNO') codigo = tieneGnc ? 'P013' : 'P015'
      else codigo = tieneGnc ? 'P001' : 'P014'
      return tipoTarifa === 'nueva' ? codigosTarifaNueva[codigo] : codigo
    }
    // Garantía: precio en conceptos_nomina es DIARIO, multiplicar por 7 para obtener cuota semanal
    const cuotaGarantia = cuotaSemanalGarantia(conceptosPorCodigo.get('P003'))

    // 4b. Limpiar entradas regularizado anteriores de este período (idempotencia del recálculo)
    // Esto evita que un recálculo previo deje una entrada regularizado que infle el saldo_anterior
    if (!simular && conductorIds.length > 0) {
      await (supabase.from('control_saldos') as any)
        .delete()
        .in('conductor_id', conductorIds)
        .eq('semana', semanaNum)
        .eq('anio', anioNum)
        .eq('tipo_movimiento', 'regularizado')
    }

    // 5. Obtener datos adicionales en paralelo
    // NOTA: multas_historico DESACTIVADO temporalmente — reactivar cuando se defina el flujo
    const MULTAS_HABILITADAS = false
    const [penalidadesRes, ticketsRes, saldosRes, excesosRes, cabifyRes, garantiasRes, cobrosRes, multasRes, dniMapeoResRecalc, garantiaHistorialRecalcRes] = await Promise.all([
      (supabase.from('penalidades') as any).select('*, tipos_cobro_descuento(categoria, es_a_favor, nombre), incidencias(descripcion)').in('conductor_id', conductorIds).eq('semana_aplicacion', semanaNum).eq('anio_aplicacion', anioNum).eq('aplicado', true).eq('fraccionado', false).neq('rechazado', true),
      // Aprobados + los ya aplicados a ESTE período (se vuelven a aplicar al guardar)
      (supabase.from('tickets_favor') as any).select('*').in('conductor_id', conductorIds).or(periodoId ? `estado.eq.aprobado,periodo_aplicado_id.eq.${periodoId}` : 'estado.eq.aprobado'),
      // Saldos: leer último saldo del kardex (control_saldos) incluyendo pagos de la misma semana
      (supabase.from('control_saldos') as any)
        .select('conductor_id, saldo_pendiente, semana, anio, tipo_movimiento, created_at')
        .in('conductor_id', conductorIds)
        .or(`anio.lt.${anioNum},and(anio.eq.${anioNum},semana.lte.${semanaNum})`)
        // El saldo es el del ÚLTIMO movimiento cargado (por fecha de carga), no el de la semana
        // más alta: un Pago Cabify de la semana anterior importado después de un pago en
        // efectivo de esta semana es el saldo vigente (ya incluye ese efectivo).
        .order('created_at', { ascending: false }),
      // Sin aplicar + los ya aplicados a ESTE período (se vuelven a aplicar al guardar)
      (supabase.from('excesos_kilometraje') as any).select('*').in('conductor_id', conductorIds).or(periodoId ? `aplicado.eq.false,periodo_id.eq.${periodoId}` : 'aplicado.eq.false'),
      // Peajes de la SEMANA ANTERIOR
      (() => {
        const peajesInicio = format(subWeeks(parseISO(fechaInicio), 1), 'yyyy-MM-dd')
        const peajesFin = format(subWeeks(parseISO(fechaFin), 1), 'yyyy-MM-dd')
        return supabase.from(getCabifyTable(sedeDelPeriodo)).select('dni, peajes').gte('fecha_inicio', peajesInicio + 'T00:00:00').lte('fecha_inicio', peajesFin + 'T23:59:59')
      })(),
      (supabase.from('garantias_conductores') as any).select('*').in('conductor_id', conductorIds),
      (supabase.from('cobros_fraccionados') as any).select('*').in('conductor_id', conductorIds).or(hastaSemana(semanaNum, anioNum)).neq('estado', 'cancelada_por_baja'),
      // Multas: se consulta pero solo se usa si MULTAS_HABILITADAS = true
      MULTAS_HABILITADAS
        ? (supabase.from('multas_historico') as any).select('patente, importe, fecha_infraccion').is('deleted_at', null).gte('fecha_infraccion', fechaInicio).lte('fecha_infraccion', fechaFin)
        : Promise.resolve({ data: [] }),
      supabase.from('cabify_dni_mapeo').select('cabify_hash, dni_real'),
      // Acumulado real de garantía facturada por conductor (fuente de verdad para stop billing).
      // Solo períodos ANTERIORES a esta semana: la cuota de esta semana se suma aparte, y los
      // períodos posteriores (si se recalcula una semana vieja) no deben bajar esta cuota.
      (supabase.from('facturacion_conductores') as any)
        .select('conductor_id, subtotal_garantia, periodo:periodos_facturacion!inner(fecha_fin)')
        .in('conductor_id', conductorIds)
        .gt('subtotal_garantia', 0)
        .lt('periodo.fecha_fin', fechaInicio),
    ])

    // Mapa acumulado de garantía facturada por conductor
    const garantiaAcumuladaRecalc = new Map<string, number>()
    for (const f of (garantiaHistorialRecalcRes.data || []) as any[]) {
      garantiaAcumuladaRecalc.set(f.conductor_id, (garantiaAcumuladaRecalc.get(f.conductor_id) || 0) + (Number(f.subtotal_garantia) || 0))
    }

    // 5b. Cargar penalidades_cuotas (cuotas de penalidades fraccionadas) hasta esta semana + pagos para cruzar
    const [penalidadesCuotasResult, pagosCuotasRecalcRes, todasCuotasPenIdsRes] = await Promise.all([
      (supabase
        .from('penalidades_cuotas') as any)
        .select('*, penalidad:penalidades!inner(id, conductor_id, detalle, cantidad_cuotas, aplicado, tipos_cobro_descuento(categoria, es_a_favor, nombre))')
        .eq('semana', semanaNum)
        .eq('anio', anioNum)
        .eq('penalidad.aplicado', true)
        .neq('estado', 'cancelada_por_baja'),
      // Pagos registrados para cruzar (penalidad_cuota + cobro_fraccionado)
      (supabase
        .from('pagos_conductores') as any)
        .select('referencia_id')
        .in('tipo_cobro', ['penalidad_cuota', 'cobro_fraccionado']),
      // TODOS los penalidad_id que tienen cuotas (pagadas o no) — para excluir de penalidades completas
      (supabase
        .from('penalidades_cuotas') as any)
        .select('penalidad_id')
        .neq('estado', 'cancelada_por_baja')
    ])

    const cuotasPagadasRecalcIds = new Set(
      (pagosCuotasRecalcRes.data || []).map((p: any) => p.referencia_id).filter(Boolean)
    )

    // Set para O(1) en lugar de O(n) con .includes()
    const conductorIdsSet = new Set<string>(conductorIds)

    // Filtrar por año correcto (o sin año), conductores del período, y excluir cuotas pagadas (aplicado=true O en pagos_conductores)
    const penalidadesCuotas = (penalidadesCuotasResult.data || []).filter((pc: any) =>
      (!pc.anio || pc.anio <= anioNum) &&
      pc.penalidad?.conductor_id &&
      conductorIdsSet.has(pc.penalidad.conductor_id) &&
      pc.aplicado !== true &&
      !cuotasPagadasRecalcIds.has(pc.id)
    )

    // TODAS las penalidades que tienen cuotas (pagadas o pendientes) — excluir del cálculo completo
    // Si una penalidad tiene cuotas, SOLO se cobra por cuotas, NUNCA el monto completo
    const penIdsConCuotas = new Set(
      (todasCuotasPenIdsRes.data || []).map((pc: any) => pc.penalidad_id).filter(Boolean)
    )

    const penalidades = penalidadesRes.data || []
    const tickets = ticketsRes.data || []
    const saldos = saldosRes.data || []
    const excesosArr = excesosRes.data || []
    const garantias = garantiasRes.data || []
    // Cobros fraccionados: excluir los ya aplicados (cerrados en períodos anteriores)
    // y los que ya tienen un pago registrado en pagos_conductores.
    // Cuotas sin pagar que no se facturaron en OTRO período: una cuota se factura una sola
    // vez; si no se paga, lo que falta viaja por el saldo (no se repite la semana siguiente).
    const cobros = (cobrosRes.data || []).filter((c: any) =>
      c.aplicado !== true && !cuotasPagadasRecalcIds.has(c.id) &&
      (!c.periodo_facturado_id || c.periodo_facturado_id === periodoId)
    )

    // ─── O(1) lookup Maps — construidos una vez, usados en el loop por conductor ───
    // Antes: cada iteración hacía .find()/.filter() sobre el array completo → O(n²)
    // Ahora: lookup en O(1) por conductor_id → O(n) total
    const garantiasMapById = new Map<string, any>(
      (garantias as any[]).map((g: any) => [g.conductor_id, g])
    )

    // Auto-crear garantias_conductores para conductores TURNO que no tienen registro aún.
    // Esto evita que el sistema cobre P003 sin dejar rastro en garantias_conductores.
    // Los de régimen Toshipass no tienen garantía: no se les crea registro.
    const conductoresSinGarantia = conductoresProcesados.filter(
      (c) => !garantiasMapById.has(c.conductor_id) && !reglaToshipass.conductores.has(c.conductor_id)
    )
    if (conductoresSinGarantia.length > 0) {
      const nuevasGarantias = conductoresSinGarantia.map((c) => ({
        conductor_id: c.conductor_id,
        conductor_nombre: c.conductor_nombre,
        // Tipo predominante de la semana (antes siempre 'TURNO', aunque fuera a cargo)
        tipo_alquiler: (c.dias_cargo + c.dias_cargo_sin_gnc) >
          (c.dias_turno_diurno + c.dias_turno_diurno_sin_gnc + c.dias_turno_nocturno + c.dias_turno_nocturno_sin_gnc)
          ? 'CARGO' : 'TURNO',
        monto_total: 1000000,
        monto_cuota_semanal: cuotaGarantia,
        cuotas_totales: 20,
        monto_pagado: 0,
        monto_realmente_pagado: 0,
        cuotas_pagadas: 0,
        estado: 'en_curso',
        semana_inicio: semanaNum,
        anio_inicio: anioNum,
      }))
      // Al simular (Vista Previa) no se crea nada: se usa la garantía nueva en memoria
      const { data: insertadas } = simular
        ? { data: nuevasGarantias }
        : await (supabase.from('garantias_conductores') as any)
          .insert(nuevasGarantias)
          .select()
      for (const g of (insertadas || [])) {
        garantiasMapById.set(g.conductor_id, g)
      }
    }

    const penalidadesGrouped = new Map<string, any[]>()
    ;(penalidades as any[]).forEach((p: any) => {
      const arr = penalidadesGrouped.get(p.conductor_id) || []
      arr.push(p)
      penalidadesGrouped.set(p.conductor_id, arr)
    })
    const ticketsGrouped = new Map<string, any[]>()
    ;(tickets as any[]).forEach((t: any) => {
      const arr = ticketsGrouped.get(t.conductor_id) || []
      arr.push(t)
      ticketsGrouped.set(t.conductor_id, arr)
    })
    const excesosGrouped = new Map<string, any[]>()
    ;(excesosArr as any[]).forEach((e: any) => {
      const arr = excesosGrouped.get(e.conductor_id) || []
      arr.push(e)
      excesosGrouped.set(e.conductor_id, arr)
    })
    const cobrosGrouped = new Map<string, any[]>()
    ;(cobros as any[]).forEach((c: any) => {
      const arr = cobrosGrouped.get(c.conductor_id) || []
      arr.push(c)
      cobrosGrouped.set(c.conductor_id, arr)
    })
    const cuotasGrouped = new Map<string, any[]>()
    ;(penalidadesCuotas as any[]).forEach((pc: any) => {
      const cid = pc.penalidad?.conductor_id
      if (!cid) return
      const arr = cuotasGrouped.get(cid) || []
      arr.push(pc)
      cuotasGrouped.set(cid, arr)
    })
    // Saldo acumulado por conductor (fuente: último registro de control_saldos de semanas anteriores).
    // Ignora la deuda que ya pasó a un fraccionamiento de saldo (ver utils/saldoAnterior).
    const saldosMapById = construirSaldosAnteriores(saldos as any[], (cobrosRes.data || []) as any[])
    // ─────────────────────────────────────────────────────────────────────────────

    // Mapa de CABIFY_hash → DNI real para resolver hashes de Cabify
    const cabifyHashMapRecalc = new Map<string, string>(
      (dniMapeoResRecalc.data || []).map((m: any) => [m.cabify_hash, m.dni_real])
    )

    // Mapear peajes por DNI (normalizado) - incluir todos los días del rango
    const peajesMap = new Map<string, number>()
    const peajesDetalleMapRecalc = new Map<string, Array<{ fecha: string; monto: number }>>()
    ;((cabifyRes.data || []) as any[]).forEach((r: any) => {
      if (!r.dni) return
      let dniKey = String(r.dni)
      if (dniKey.startsWith('CABIFY_')) {
        const resolved = cabifyHashMapRecalc.get(dniKey)
        if (resolved) dniKey = resolved
        else return // Hash desconocido, skip
      }
      const dniNorm = normalizeDni(dniKey)
      const peajes = parseFloat(String(r.peajes)) || 0
      if (peajes > 0) {
        peajesMap.set(dniNorm, (peajesMap.get(dniNorm) || 0) + peajes)
      }
      // Guardar detalle por fecha para popup (todos los días, incluyendo $0)
      const fecha = r.fecha_inicio ? r.fecha_inicio.split('T')[0] : 's/f'
      if (!peajesDetalleMapRecalc.has(dniNorm)) peajesDetalleMapRecalc.set(dniNorm, [])
      peajesDetalleMapRecalc.get(dniNorm)!.push({ fecha, monto: peajes })
    })

    // Mapear multas por patente
    const multasMap = new Map<string, { monto: number; cantidad: number }>()
    ;((multasRes.data || []) as any[]).forEach((m: any) => {
      if (m.patente) {
        const p = normalizePatente(m.patente)
        const actual = multasMap.get(p) || { monto: 0, cantidad: 0 }
        const importe = typeof m.importe === 'string' ? parseImporteMulta(m.importe) : parseFloat(m.importe) || 0
        multasMap.set(p, { monto: actual.monto + importe, cantidad: actual.cantidad + 1 })
      }
    })

    // 6. Procesar cada conductor - CREAR facturacion_conductores + facturacion_detalle
    let totalCargosGlobal = 0
    let totalDescuentosGlobal = 0
    if (!simular && !soloDnis) setRecalculandoProgreso({ actual: 0, total: conductoresProcesados.length, nombre: '' })
    // Lo calculado de cada conductor; se guarda todo junto en el paso 6b
    const pendientesGuardar: PendienteGuardar[] = []

    for (const conductor of conductoresProcesados) {
      const flagsVeh = conductor.vehiculo_patente ? flagsVehiculoMap.get(conductor.vehiculo_patente) : undefined
      const tieneTelepaseVehiculo = flagsVeh ? flagsVeh.telepase : conductor.tiene_telepase

      // Calcular alquiler con precio diario × días
      let alquilerTotal = 0
      const detallesAlquiler: { codigo: string; descripcion: string; dias: number; monto: number }[] = []

      // Generar líneas de alquiler separadas por modalidad+GNC
      // Cada combinación de modalidad y flag GNC genera su propia línea con su precio
      const lineasAlquiler: { modalidad: 'DIURNO' | 'NOCTURNO' | 'CARGO'; gnc: boolean; dias: number }[] = [
        { modalidad: 'DIURNO', gnc: true, dias: conductor.dias_turno_diurno },
        { modalidad: 'DIURNO', gnc: false, dias: conductor.dias_turno_diurno_sin_gnc },
        { modalidad: 'NOCTURNO', gnc: true, dias: conductor.dias_turno_nocturno },
        { modalidad: 'NOCTURNO', gnc: false, dias: conductor.dias_turno_nocturno_sin_gnc },
        { modalidad: 'CARGO', gnc: true, dias: conductor.dias_cargo },
        { modalidad: 'CARGO', gnc: false, dias: conductor.dias_cargo_sin_gnc },
      ]
      const labelModalidad: Record<string, string> = {
        DIURNO: 'Alquiler Turno Diurno',
        NOCTURNO: 'Alquiler Turno Nocturno',
        CARGO: 'Alquiler a Cargo',
      }
      for (const linea of lineasAlquiler) {
        if (linea.dias <= 0) continue
        // Tarifa dual: separar los dias de esta linea entre tarifa antigua y nueva.
        // Los descuentos por hora de entrega consumen primero los dias de tarifa antigua.
        const keyTarifaN = linea.modalidad === 'CARGO' ? (linea.gnc ? 'CARGO' : 'CARGO_SIN_GNC')
          : linea.modalidad === 'NOCTURNO' ? (linea.gnc ? 'TURNO_NOCTURNO' : 'TURNO_NOCTURNO_SIN_GNC')
          : (linea.gnc ? 'TURNO_DIURNO' : 'TURNO_DIURNO_SIN_GNC')
        const diasNuevaRaw = (conductor.tarifa_nueva_dias as any)?.[keyTarifaN] || 0
        const diasNueva = Math.min(linea.dias, diasNuevaRaw)
        const diasAntigua = linea.dias - diasNueva
        const partesTarifa: { dias: number; tarifa: 'antigua' | 'nueva' }[] = []
        if (diasAntigua > 0) partesTarifa.push({ dias: diasAntigua, tarifa: 'antigua' })
        if (diasNueva > 0) partesTarifa.push({ dias: diasNueva, tarifa: 'nueva' })
        for (const parte of partesTarifa) {
          const codigo = getCodigoAlquiler(linea.modalidad, linea.gnc, parte.tarifa)
          const precio = preciosActuales[codigo] || 0
          // FIX 2026-05-19: preservar 2 decimales (ej: 5.5 * 62571.43 = 344142.865 → 344142.87)
          const monto = Math.round(precio * parte.dias * 100) / 100
          alquilerTotal += monto
          detallesAlquiler.push({
            codigo,
            descripcion: (linea.gnc ? labelModalidad[linea.modalidad] : `${labelModalidad[linea.modalidad]} Sin GNC`) + (parte.tarifa === 'nueva' ? ' (Tarifa Nueva)' : ''),
            dias: parte.dias, monto
          })
        }
      }

      // precio_final ya incluye IVA - no se agrega de nuevo

      // Garantía - valor fijo semanal (no proporcional a días trabajados)
      // Si tiene 0 días (entró solo por penalidades), no cobrar garantía
      // Si garantía completada o cuotas completas, cobrar $0
      const factorProporcional = conductor.total_dias / 7
      // Toshipass (conductor nuevo): reemplaza a la garantía. Monto semanal fijo si trabajó
      // al menos un día (el día de la devolución final no cuenta). Ver utils/toshipass.ts
      const esToshipass = reglaToshipass.conductores.has(conductor.conductor_id)
      const diasTrabajadosTP = esToshipass
        ? diasTrabajadosToshipass(
          diasContadosRecalc.get(conductor.conductor_id),
          maxAsigFinRecalc.get(conductor.conductor_id),
          conductoresConAsignacionAbiertaRecalc.has(conductor.conductor_id),
        )
        : 0
      const montoToshipass = esToshipass && diasTrabajadosTP > 0 ? reglaToshipass.cuotaSemanal : 0
      const garantiaConductor = garantiasMapById.get(conductor.conductor_id)
      const montoTotalGarantia = garantiaConductor?.monto_total || 1000000
      // Acumulado real: incluye la base histórica ya pagada ANTES de que facturación tomara
      // el control (monto_realmente_pagado = base + todo lo facturado). Antes solo se contaba
      // la suma de subtotal_garantia de este módulo, por lo que se seguía cobrando la cuota
      // pasado el objetivo (ej: conductores que ya venían pagando garantía por otra vía).
      // El período actual ya fue borrado arriba, así que acumuladoFacturadoRecalc es lo previo.
      const acumuladoFacturadoRecalc = garantiaAcumuladaRecalc.get(conductor.conductor_id) || 0
      const acumuladoRealRecalc = Math.max(acumuladoFacturadoRecalc, garantiaConductor?.monto_realmente_pagado || 0)
      const garantiaCompletada = garantiaConductor?.estado === 'completada' || acumuladoRealRecalc >= montoTotalGarantia
      const cuotaNormalRecalc = garantiaConductor?.monto_cuota_semanal || cuotaGarantia
      const pendienteRecalc = montoTotalGarantia - acumuladoRealRecalc
      const cuotaGarantiaProporcional = Math.round((esToshipass || conductor.total_dias === 0 || garantiaCompletada
        ? 0
        : Math.min(cuotaNormalRecalc, Math.max(0, pendienteRecalc))) * 100) / 100
      const cuotaActual = garantiaCompletada ? 0 : (garantiaConductor?.cuotas_pagadas || 0) + 1

      // Penalidades - segmentar por categoría de tipo_cobro_descuento
      // Excluir penalidades fraccionadas: por ID en penalidades_cuotas O por cantidad_cuotas > 1
      const pensConductor = (penalidadesGrouped.get(conductor.conductor_id) || []).filter((p: any) =>
        !penIdsConCuotas.has(p.id) &&
        !(p.cantidad_cuotas && p.cantidad_cuotas > 1)
      )
      const pensP004 = pensConductor.filter((p: any) => p.tipos_cobro_descuento?.categoria === 'P004')
      const pensP006 = pensConductor.filter((p: any) => p.tipos_cobro_descuento?.categoria === 'P006')
      const pensP007 = pensConductor.filter((p: any) => p.tipos_cobro_descuento?.categoria === 'P007')
      // NULL categoria = pendiente, se excluye del cálculo
      const totalPenP004 = pensP004.reduce((sum: number, p: any) => sum + (p.monto || 0), 0) // descuento
      const totalPenP006 = pensP006.reduce((sum: number, p: any) => sum + (p.monto || 0), 0) // cargo
      const totalPenP007 = pensP007.reduce((sum: number, p: any) => sum + (p.monto || 0), 0) // cargo
      const totalPenalidades = totalPenP006 + totalPenP007 // solo cargos

      // Tickets (descuentos)
      const ticketsConductor = ticketsGrouped.get(conductor.conductor_id) || []
      const totalTickets = ticketsConductor.reduce((sum: number, t: any) => sum + (t.monto || 0), 0)

      // Excesos (P006) - no aplica si tiene 0 días
      const excesosConductor = excesosGrouped.get(conductor.conductor_id) || []
      const totalExcesos = conductor.total_dias === 0 ? 0 : excesosConductor.reduce((sum: number, e: any) => sum + (e.monto_total || 0), 0)

      // Peajes (P005)
      // Si el vehículo tiene telepase habilitado, NO cobrar P005.
      // Si Cabify reporta peajes para el conductor, se cobran sin importar los días del período
      // (un conductor puede tener 0 turnos en la semana pero sí haber generado peajes en Cabify).
      const totalPeajes = tieneTelepaseVehiculo
        ? 0
        : (conductor.conductor_dni ? (peajesMap.get(normalizeDni(conductor.conductor_dni)) || 0) : 0)

      // Cobros fraccionados (P010) - calcular monto real de la cuota
      const cobrosConductor = cobrosGrouped.get(conductor.conductor_id) || []
      // Usar monto_cuota solo si es razonable (menor que monto_total), sino calcular desde monto_total/total_cuotas
      const calcularMontoCuota = (c: any) => {
        const mt = c.monto_total || 0
        const mc = c.monto_cuota || 0
        const tc = c.total_cuotas || 1
        // Si monto_cuota es mayor o igual a monto_total, está mal — recalcular
        return (mc > 0 && mc < mt) ? mc : Math.ceil(mt / tc)
      }
      const totalCobros = cobrosConductor.reduce((sum: number, c: any) => sum + calcularMontoCuota(c), 0)

      // Penalidades cuotas (cuotas de penalidades fraccionadas no pagadas hasta esta semana)
      const cuotasConductor = cuotasGrouped.get(conductor.conductor_id) || []
      const totalCuotasPenalidades = cuotasConductor.reduce((sum: number, pc: any) => sum + (pc.monto_cuota || 0), 0)

      // Multas (P008)
      const patenteNorm = normalizePatente(conductor.vehiculo_patente)
      // Multas: desactivado temporalmente (MULTAS_HABILITADAS = false)
      const multasVehiculo = MULTAS_HABILITADAS ? multasMap.get(patenteNorm) : undefined
      const montoMultas = multasVehiculo?.monto || 0
      const cantidadMultas = multasVehiculo?.cantidad || 0

      // Saldo anterior: se LEE del tab Saldos (solo lectura, no se escribe de vuelta).
      // Se arrastra SIEMPRE (trabaje o no esa semana): es deuda previa, no un cargo
      // de la semana. Antes se forzaba a 0 con "total_dias === 0 ? 0 :", lo que hacía
      // que los conductores de baja (0 días) perdieran la deuda arrastrada.
      const saldoConductor = saldosMapById.get(conductor.conductor_id)
      const saldoAnteriorRaw = -(saldoConductor?.saldo_actual || 0)
      const saldoAnterior = Math.abs(saldoAnteriorRaw) < 0.01 ? 0 : Math.round(saldoAnteriorRaw * 100) / 100
      const diasMora = 0
      const montoMora = 0

      // Totales (montoMultas será 0 mientras MULTAS_HABILITADAS = false)
      const subtotalCargos = alquilerTotal + cuotaGarantiaProporcional + montoToshipass + totalPenalidades + totalExcesos + totalPeajes + montoMultas + totalCobros + totalCuotasPenalidades
      // Devolución de garantía por cambio de tarifa: crédito que resta del total (P028)
      const montoDevolucionGarantia = devolucionesGarantia.get(conductor.conductor_id) || 0
      // Referido: 5% del alquiler de cada día de su primera semana (P004). Sobre lo que se
      // cobró ese día: si hubo medio turno (entrega o vehículo fuera de servicio), sobre esa mitad.
      let montoDescuentoReferido = 0
      let diasDescuentoReferidoConductor = 0
      for (const fecha of diasDescuentoReferido.get(conductor.conductor_id) || []) {
        const tarifaDia = tarifaDiaRecalc.get(conductor.conductor_id)?.get(fecha)
        if (!tarifaDia) continue // ese día no se cobra en esta semana
        const descontadoDia = descontadoPorDiaR.get(`${conductor.conductor_id}|${fecha}`)
          ?? (fechaDescEntregaRecalc.get(conductor.conductor_id) === fecha ? (descuentosPorHoraRecalc.get(conductor.conductor_id)?.descuento || 0) : 0)
        const fraccionCobrada = Math.max(0, 1 - descontadoDia)
        if (fraccionCobrada <= 0) continue
        const precioDia = preciosActuales[getCodigoAlquiler(tarifaDia.modalidad, tarifaDia.gnc, tarifaDia.tarifa)] || 0
        montoDescuentoReferido += precioDia * fraccionCobrada * DESCUENTO_REFERIDO_PORCENTAJE
        diasDescuentoReferidoConductor++
      }
      montoDescuentoReferido = Math.round(montoDescuentoReferido * 100) / 100
      // Promoción del 10% (utils/promocionesFacturacion.ts): misma base que el referido
      const diasPromoRecalc: DiaPromocion[] = []
      const diasPromo10Recalc = promocionesRecalc.diasDescuento10.get(conductor.conductor_id)
      for (const fecha of diasPromo10Recalc || []) {
        const tarifaDia = tarifaDiaRecalc.get(conductor.conductor_id)?.get(fecha)
        if (!tarifaDia) continue
        const descontadoDia = descontadoPorDiaR.get(`${conductor.conductor_id}|${fecha}`)
          ?? (fechaDescEntregaRecalc.get(conductor.conductor_id) === fecha ? (descuentosPorHoraRecalc.get(conductor.conductor_id)?.descuento || 0) : 0)
        const codigoDia = getCodigoAlquiler(tarifaDia.modalidad, tarifaDia.gnc, tarifaDia.tarifa)
        diasPromoRecalc.push({ fecha, codigo: codigoDia, precio: preciosActuales[codigoDia] || 0, fraccion: Math.max(0, 1 - descontadoDia) })
      }
      const promoRecalc = lineasPromocionConductor(
        promocionesRecalc, conductor.conductor_id,
        descuentoPromoAlquiler(diasPromoRecalc),
        descuentoPromoToshipass(montoToshipass, diasPromo10Recalc, diasContadosRecalc.get(conductor.conductor_id)),
      )
      const montoDescuentoPromo = promoRecalc.lineas.reduce((sum, l) => sum + l.monto, 0)
      const subtotalDescuentos = totalTickets + totalPenP004 + montoDevolucionGarantia + montoDescuentoReferido + montoDescuentoPromo
      const subtotalNeto = subtotalCargos - subtotalDescuentos
      const totalAPagarRaw = subtotalNeto + saldoAnterior
      const totalAPagar = Math.abs(totalAPagarRaw) < 0.01 ? 0 : Math.round(totalAPagarRaw * 100) / 100

      totalCargosGlobal += subtotalCargos
      totalDescuentosGlobal += subtotalDescuentos

      const diasTurnoTotal = conductor.dias_turno_diurno + conductor.dias_turno_diurno_sin_gnc + conductor.dias_turno_nocturno + conductor.dias_turno_nocturno_sin_gnc
      const diasCargoTotal = conductor.dias_cargo + conductor.dias_cargo_sin_gnc
      const tipoAlquilerPrincipal = diasCargoTotal >= diasTurnoTotal ? 'CARGO' : 'TURNO'

      // Calcular proyectado_alquiler (misma lógica que cargarFacturacion post-load)
      let proyectadoAlquiler = alquilerTotal
      if (conductor.total_dias > 0 && alquilerTotal > 0) {
        // De baja o en pausa: la facturación ya se cortó, no se proyecta
        if (conductor.estado_billing !== 'Activo') {
          proyectadoAlquiler = alquilerTotal
        } else {
          const primeraFechaR = primeraFechaRecalc.get(conductor.conductor_id)
          const descuentoR = descuentosPorHoraRecalc.get(conductor.conductor_id)?.descuento || 0
          let diasCalendarioR = 7
          if (primeraFechaR) {
            diasCalendarioR = Math.min(7, Math.max(1,
              Math.round((finSemanaRecalc.getTime() - primeraFechaR.getTime()) / (1000 * 60 * 60 * 24)) + 1
            ))
          }
          const diasProyectadosR = Math.max(1, diasCalendarioR - descuentoR)
          if (conductor.total_dias < diasProyectadosR) {
            const precioDiarioR = alquilerTotal / conductor.total_dias
            proyectadoAlquiler = Math.round(precioDiarioR * diasProyectadosR)
          }
        }
      } else {
        proyectadoAlquiler = 0
      }

      // Fila de facturacion_conductores: se guarda en bloque después del bucle (6b)
      const filaFacturacion = {
        periodo_id: periodoId,
        conductor_id: conductor.conductor_id,
        conductor_nombre: conductor.conductor_nombre,
        conductor_dni: conductor.conductor_dni,
        conductor_cuit: conductor.conductor_cuit,
        // Solo para la pantalla (Vista Previa): no son columnas, la función que guarda las ignora
        alerta_prorrateo_ingreso: alertaIngresoRecalc.get(conductor.conductor_id) || null,
        prorrateo_cargo_dias: conductor.dias_cargo + conductor.dias_cargo_sin_gnc,
        prorrateo_diurno_dias: conductor.dias_turno_diurno + conductor.dias_turno_diurno_sin_gnc,
        prorrateo_nocturno_dias: conductor.dias_turno_nocturno + conductor.dias_turno_nocturno_sin_gnc,
        vehiculo_id: null,
        vehiculo_patente: conductor.vehiculo_patente,
        tipo_alquiler: tipoAlquilerPrincipal,
        turnos_base: 7,
        turnos_cobrados: conductor.total_dias,
        factor_proporcional: factorProporcional,
        subtotal_alquiler: alquilerTotal,
        proyectado_alquiler: proyectadoAlquiler,
        subtotal_garantia: cuotaGarantiaProporcional,
        subtotal_cargos: subtotalCargos,
        subtotal_descuentos: subtotalDescuentos,
        subtotal_neto: subtotalNeto,
        saldo_anterior: saldoAnterior,
        dias_mora: diasMora,
        monto_mora: montoMora,
        total_a_pagar: totalAPagar,
        estado: 'calculado'
      }

      // ═══ BATCH: Recopilar todos los detalles en un array, insertar de una sola vez ═══
      const todosDetalles: any[] = []
      const ticketIdsAplicar: string[] = []
      const excesoIdsAplicar: string[] = []
      const cobroIdsAplicar: string[] = []

      // Alquiler detalles (P001/P002/P013 con GNC, P014/P015/P016 sin GNC)
      // precio_unitario = precio DIARIO (precio_final de conceptos_nomina ya es diario)
      for (const detalle of detallesAlquiler) {
        const precioUnitario = preciosActuales[detalle.codigo] || (detalle.dias > 0 ? (detalle.monto / detalle.dias) : detalle.monto)
        todosDetalles.push({
          concepto_codigo: detalle.codigo,
          concepto_descripcion: detalle.descripcion, cantidad: detalle.dias,
          precio_unitario: precioUnitario, subtotal: detalle.monto, total: detalle.monto, es_descuento: false
        })
      }

      // P004 - Descuento 5% primera semana del referido
      if (montoDescuentoReferido > 0) {
        todosDetalles.push({
          concepto_codigo: 'P004',
          concepto_descripcion: descripcionDescuentoReferido(diasDescuentoReferidoConductor),
          cantidad: 1, precio_unitario: montoDescuentoReferido,
          subtotal: montoDescuentoReferido, total: montoDescuentoReferido, es_descuento: true
        })
      }

      // Promociones: descuento con el código visible de la promoción (PRM...). El código
      // queda guardado tal cual en la factura aunque después se edite en Parámetros.
      for (const linea of promoRecalc.lineas) {
        todosDetalles.push({
          concepto_codigo: linea.codigo, concepto_descripcion: linea.descripcion,
          cantidad: 1, precio_unitario: linea.monto, subtotal: linea.monto, total: linea.monto, es_descuento: true,
          referencia_id: linea.promocionId, referencia_tipo: REFERENCIA_PROMOCION,
          descripcion: JSON.stringify(linea.calculo)
        })
      }
      // Promoción licencia B1: línea informativa en $0 (pago diario como saldo a favor)
      if (promoRecalc.b1) {
        todosDetalles.push({
          concepto_codigo: promoRecalc.b1.codigo, concepto_descripcion: promoRecalc.b1.descripcion,
          cantidad: promoRecalc.b1.dias, precio_unitario: 0, subtotal: 0, total: 0, es_descuento: false,
          referencia_id: promoRecalc.b1.promocionId, referencia_tipo: REFERENCIA_PROMOCION,
          descripcion: JSON.stringify(promoRecalc.b1.calculo)
        })
      }

      // P028 - Devolución de garantía por cambio de tarifa (descuento)
      if (montoDevolucionGarantia > 0) {
        todosDetalles.push({
          concepto_codigo: CODIGO_DEVOLUCION_GARANTIA, concepto_descripcion: DESCRIPCION_DEVOLUCION_GARANTIA,
          cantidad: 1, precio_unitario: montoDevolucionGarantia,
          subtotal: montoDevolucionGarantia, total: montoDevolucionGarantia, es_descuento: true
        })
      }

      if (esToshipass) {
        // P027 - Toshipass (en lugar de la garantía)
        if (montoToshipass > 0) {
          todosDetalles.push({
            concepto_codigo: CODIGO_TOSHIPASS, concepto_descripcion: 'Toshipass',
            cantidad: 1, precio_unitario: montoToshipass,
            subtotal: montoToshipass, total: montoToshipass, es_descuento: false
          })
        }
      } else {
        // P003 - Garantía
        const descripcionGarantia = garantiaCompletada
          ? 'Garantía completada'
          : `Cuota de Garantía ${cuotaActual}`
        todosDetalles.push({
          concepto_codigo: 'P003', concepto_descripcion: descripcionGarantia,
          cantidad: 1, precio_unitario: cuotaGarantiaProporcional,
          subtotal: cuotaGarantiaProporcional, total: cuotaGarantiaProporcional, es_descuento: false
        })
      }

      // Penalidades segmentadas por categoría (P004 descuento, P006 cargo, P007 cargo)
      const gruposPenalidades: { pens: any[]; codigo: string; esDescuento: boolean }[] = [
        { pens: pensP004, codigo: 'P004', esDescuento: true },
        { pens: pensP006, codigo: 'P006', esDescuento: false },
        { pens: pensP007, codigo: 'P007', esDescuento: false },
      ]
      for (const grupo of gruposPenalidades) {
        for (const pen of grupo.pens) {
          const tipoNombre = (pen as any).tipos_cobro_descuento?.nombre || 'Sin detalle'
          const incDescSave = (pen as any).incidencias?.descripcion
          const detalleCompleto = incDescSave ? `${tipoNombre} - ${incDescSave}` : tipoNombre
          const descripcion = grupo.codigo === 'P004'
            ? `Descuento a Favor: ${detalleCompleto}`
            : grupo.codigo === 'P006'
              ? `Exceso KM: ${detalleCompleto}`
              : `Cargo: ${detalleCompleto}`
          todosDetalles.push({
            concepto_codigo: grupo.codigo,
            concepto_descripcion: descripcion,
            cantidad: 1, precio_unitario: (pen as any).monto,
            subtotal: (pen as any).monto, total: (pen as any).monto, es_descuento: grupo.esDescuento,
            referencia_id: (pen as any).id, referencia_tipo: 'penalidad'
          })
        }
      }

      // P004 - Tickets a Favor (descuentos)
      for (const ticket of ticketsConductor) {
        todosDetalles.push({
          concepto_codigo: 'P004',
          concepto_descripcion: (ticket as any).descripcion
            ? `${(ticket as any).tipo || 'Ticket'} – ${(ticket as any).descripcion}`
            : `${(ticket as any).tipo || 'Ticket'}`,
          cantidad: 1, precio_unitario: (ticket as any).monto,
          subtotal: (ticket as any).monto, total: (ticket as any).monto, es_descuento: true,
          referencia_id: (ticket as any).id, referencia_tipo: 'ticket'
        })
        ticketIdsAplicar.push((ticket as any).id)
      }

      // P006 - Excesos de kilometraje
      for (const exceso of excesosConductor) {
        todosDetalles.push({
          concepto_codigo: 'P006',
          concepto_descripcion: `Exceso KM: ${(exceso as any).km_exceso || 0} km`,
          cantidad: 1, precio_unitario: (exceso as any).monto_base || 0,
          iva_porcentaje: (exceso as any).iva_porcentaje || 21,
          iva_monto: (exceso as any).iva_monto || 0,
          subtotal: (exceso as any).monto_base || 0,
          total: (exceso as any).monto_total || 0, es_descuento: false,
          referencia_id: (exceso as any).id, referencia_tipo: 'exceso_km'
        })
        excesoIdsAplicar.push((exceso as any).id)
      }

      // P005 - Peajes de Cabify
      if (totalPeajes > 0) {
        todosDetalles.push({
          concepto_codigo: 'P005', concepto_descripcion: 'Peajes',
          cantidad: 1, precio_unitario: totalPeajes,
          subtotal: totalPeajes, total: totalPeajes, es_descuento: false,
          referencia_tipo: 'cabify_peajes'
        })
      }

      // P008 - Multas de tránsito
      if (montoMultas > 0) {
        todosDetalles.push({
          concepto_codigo: 'P008',
          concepto_descripcion: `Multas de Tránsito (${cantidadMultas})`,
          cantidad: cantidadMultas, precio_unitario: Math.round((montoMultas / cantidadMultas) * 100) / 100,
          subtotal: montoMultas, total: montoMultas, es_descuento: false,
          referencia_tipo: 'multa_transito'
        })
      }

      // P009 - Mora
      if (montoMora > 0) {
        todosDetalles.push({
          concepto_codigo: 'P009',
          concepto_descripcion: `Mora (${diasMora} días al 1%)`,
          cantidad: diasMora, precio_unitario: Math.round(saldoAnterior * 0.01 * 100) / 100,
          subtotal: montoMora, total: montoMora, es_descuento: false
        })
      }

      // P010 - Cobros fraccionados (plan de pagos)
      for (const cobro of cobrosConductor) {
        const montoCuotaReal = calcularMontoCuota(cobro)
        const descripcionCobro = (cobro as any).descripcion || `Cuota ${(cobro as any).numero_cuota} de ${(cobro as any).total_cuotas}`
        todosDetalles.push({
          concepto_codigo: 'P010', concepto_descripcion: descripcionCobro,
          cantidad: 1, precio_unitario: montoCuotaReal,
          subtotal: montoCuotaReal, total: montoCuotaReal, es_descuento: false,
          referencia_id: (cobro as any).id, referencia_tipo: 'cobro_fraccionado'
        })
        cobroIdsAplicar.push((cobro as any).id)
      }

      // Penalidades cuotas (cuotas de penalidades fraccionadas no pagadas hasta esta semana)
      for (const cuota of cuotasConductor) {
        const penPadre = cuota.penalidad
        const categoria = penPadre?.tipos_cobro_descuento?.categoria || 'P007'
        const esDescuento = penPadre?.tipos_cobro_descuento?.es_a_favor === true
        const tipoNombre = penPadre?.tipos_cobro_descuento?.nombre || penPadre?.detalle || 'Penalidad fraccionada'
        const descripcionCuota = `Cuota ${cuota.numero_cuota} - ${tipoNombre} (Total: ${penPadre?.cantidad_cuotas || '?'} cuotas)`
        todosDetalles.push({
          concepto_codigo: esDescuento ? 'P004' : categoria,
          concepto_descripcion: descripcionCuota,
          cantidad: 1, precio_unitario: cuota.monto_cuota,
          subtotal: cuota.monto_cuota, total: cuota.monto_cuota, es_descuento: esDescuento,
          referencia_id: cuota.id, referencia_tipo: 'penalidad_cuota'
        })
        // NO marcar como aplicado — eso se hace cuando se PAGA, no cuando se factura
      }

      // cobros_fraccionados: NO se marcan como aplicados (pagados) aquí; eso es al PAGAR.
      // Sí se marcan como facturados en este período (periodo_facturado_id) al guardar.

      // El kardex (control_saldos) + saldos_conductores se materializan al CERRAR
      // el período (cerrarPeriodo), no aquí. Durante recalcular el período sigue
      // abierto y el total_a_pagar es un preview en curso.

      pendientesGuardar.push({
        nombre: conductor.conductor_nombre || 'Sin nombre',
        fila: filaFacturacion,
        detalles: todosDetalles,
        ticketIds: ticketIdsAplicar,
        excesoIds: excesoIdsAplicar,
        cobroIds: cobroIdsAplicar,
      })
      latido(pendientesGuardar.length, conductoresProcesados.length)
    }

    return { sinConductores: false as const, pendientesGuardar, totalCargosGlobal, totalDescuentosGlobal }
  }

  // ═══════════════════════════════════════════════════════════════════
  // ACTUALIZACIÓN AUTOMÁTICA POR CONDUCTOR (semana abierta)
  // ═══════════════════════════════════════════════════════════════════
  // Cuando a un conductor le entra algo después de su último cálculo (pago, Cresium,
  // movimiento de saldo, penalidad, ticket, cuota, exceso de km, cambio de asignación),
  // se recalcula solo su fila con el mismo cálculo de "Recalcular", sin avisos.
  // "Recalcular" sigue siendo el general. Las semanas cerradas no se tocan.
  const autoActualizandoRef = useRef(false)
  // Falta instalar la función en la base: no se vuelve a intentar en esta sesión
  const autoSinFuncionRef = useRef(false)
  // conductor_id -> último cambio ya procesado (para no repetir el mismo cambio)
  const cambiosProcesadosRef = useRef(new Map<string, string>())

  async function detectarConductoresConCambios(per: PeriodoFacturacion) {
    const { data: facts, error } = await (supabase.from('facturacion_conductores') as any)
      .select('conductor_id, conductor_dni, created_at')
      .eq('periodo_id', per.id)
    if (error) throw error
    const filas = ((facts || []) as Array<{ conductor_id: string | null; conductor_dni: string | null; created_at: string }>)
      .filter(f => f.conductor_id)
    if (filas.length === 0) return []

    const calculadoEn = new Map(filas.map(f => [f.conductor_id as string, f.created_at]))
    const dniPorId = new Map(filas.map(f => [f.conductor_id as string, f.conductor_dni || '']))
    const desde = filas.reduce((m, f) => (f.created_at < m ? f.created_at : m), filas[0].created_at)
    const ids = [...calculadoEn.keys()]

    // conductor_id -> fecha del último cambio
    const ultimo = new Map<string, string>()
    const anotar = (id: string | null | undefined, fecha: string | null | undefined) => {
      if (!id || !fecha) return
      const previo = ultimo.get(id)
      if (!previo || fecha > previo) ultimo.set(id, fecha)
    }

    const fuentes: Array<{ tabla: string; fecha: 'created_at' | 'updated_at'; filtro?: (q: any) => any }> = [
      { tabla: 'control_saldos', fecha: 'created_at', filtro: q => q.neq('tipo_movimiento', 'regularizado') },
      { tabla: 'pagos_conductores', fecha: 'created_at' },
      { tabla: 'tickets_favor', fecha: 'updated_at' },
      { tabla: 'cobros_fraccionados', fecha: 'updated_at' },
      { tabla: 'excesos_kilometraje', fecha: 'created_at' },
      { tabla: 'asignaciones_conductores', fecha: 'updated_at' },
    ]
    const consultas: Promise<void>[] = []
    for (const fuente of fuentes) {
      for (let i = 0; i < ids.length; i += 200) {
        const lote = ids.slice(i, i + 200)
        consultas.push((async () => {
          let q = (supabase.from(fuente.tabla) as any)
            .select(`conductor_id, ${fuente.fecha}`)
            .in('conductor_id', lote)
            .gt(fuente.fecha, desde)
          if (fuente.filtro) q = fuente.filtro(q)
          const { data, error: err } = await q
          if (err) throw err
          for (const r of (data || []) as any[]) anotar(r.conductor_id, r[fuente.fecha])
        })())
      }
    }

    // Penalidades de la semana (también de conductores que todavía no tienen fila)
    consultas.push((async () => {
      const { data, error: err } = await (supabase.from('penalidades') as any)
        .select('conductor_id, updated_at, conductores(numero_dni)')
        .eq('semana_aplicacion', per.semana)
        .eq('anio_aplicacion', per.anio)
        .gt('updated_at', desde)
      if (err) throw err
      for (const r of (data || []) as any[]) {
        anotar(r.conductor_id, r.updated_at)
        if (r.conductor_id && !dniPorId.has(r.conductor_id) && r.conductores?.numero_dni) {
          dniPorId.set(r.conductor_id, r.conductores.numero_dni)
        }
      }
    })())

    // Asignaciones nuevas o cambiadas en la semana (conductores que todavía no tienen fila)
    consultas.push((async () => {
      let q = (supabase.from('asignaciones_conductores') as any)
        .select('conductor_id, updated_at, conductores!inner(numero_dni, sede_id)')
        .gt('updated_at', desde)
        .lte('fecha_inicio', `${per.fecha_fin}T23:59:59`)
        .or(`fecha_fin.is.null,fecha_fin.gte.${per.fecha_inicio}`)
      const sede = per.sede_id || sedeActualId
      if (sede) q = q.eq('conductores.sede_id', sede)
      const { data, error: err } = await q
      if (err) throw err
      for (const r of (data || []) as any[]) {
        anotar(r.conductor_id, r.updated_at)
        if (r.conductor_id && !dniPorId.has(r.conductor_id) && r.conductores?.numero_dni) {
          dniPorId.set(r.conductor_id, r.conductores.numero_dni)
        }
      }
    })())

    await Promise.all(consultas)

    const cambios: Array<{ conductorId: string; dni: string; ultimo: string }> = []
    for (const [conductorId, fecha] of ultimo) {
      const dni = dniPorId.get(conductorId)
      if (!dni) continue
      const calculado = calculadoEn.get(conductorId)
      if (calculado && fecha <= calculado) continue
      const procesado = cambiosProcesadosRef.current.get(conductorId)
      if (procesado && fecha <= procesado) continue
      cambios.push({ conductorId, dni, ultimo: fecha })
    }
    return cambios
  }

  async function actualizarConductoresConCambios() {
    const per = periodo
    if (!per || per.estado !== 'abierto' || modoVistaPrevia) return
    if (loading || recalculando || cerrando || lockVigente(per)) return
    if (autoActualizandoRef.current || autoSinFuncionRef.current) return
    autoActualizandoRef.current = true
    try {
      const cambios = await detectarConductoresConCambios(per)
      if (cambios.length === 0) return

      const calculadoDesde = new Date().toISOString()
      const calculo = await calcularFacturacionSemana({
        periodoId: per.id,
        fechaInicio: per.fecha_inicio,
        fechaFin: per.fecha_fin,
        semanaNum: per.semana,
        anioNum: per.anio,
        sedeDelPeriodo: per.sede_id || sedeActualId,
        simular: false,
        latido: () => {},
        soloDnis: new Set(cambios.map(c => c.dni)),
      })
      const pendientes = calculo.sinConductores ? [] : calculo.pendientesGuardar

      // Cada conductor conserva el id de su facturación (los vínculos siguen apuntando a ella)
      const conductorIds = [...new Set([
        ...cambios.map(c => c.conductorId),
        ...pendientes.map(pg => pg.fila.conductor_id),
      ])]
      const { data: actuales, error: errActuales } = await (supabase.from('facturacion_conductores') as any)
        .select('id, conductor_id')
        .eq('periodo_id', per.id)
        .in('conductor_id', conductorIds)
      if (errActuales) throw errActuales
      const idPorConductor = new Map(((actuales || []) as Array<{ id: string; conductor_id: string }>)
        .map(f => [f.conductor_id, f.id]))
      const facturaciones = pendientes.map(pg => ({
        ...pg.fila,
        id: idPorConductor.get(pg.fila.conductor_id) || crypto.randomUUID(),
      }))
      const detalles = pendientes.flatMap((pg, idx) =>
        pg.detalles.map(d => ({ ...d, facturacion_id: facturaciones[idx].id }))
      )

      const { data: resultado, error } = await (supabase.rpc as any)('reemplazar_facturacion_conductores', {
        p_periodo_id: per.id,
        p_conductor_ids: conductorIds,
        p_calculado_desde: calculadoDesde,
        p_facturaciones: facturaciones,
        p_detalles: detalles,
        p_ticket_ids: pendientes.flatMap(pg => pg.ticketIds),
        p_exceso_ids: pendientes.flatMap(pg => pg.excesoIds),
        p_cobro_ids: pendientes.flatMap(pg => pg.cobroIds),
      })
      if (error) {
        if (error.code === 'PGRST202' || String(error.message || '').includes('reemplazar_facturacion_conductores')) {
          autoSinFuncionRef.current = true
          console.warn('[Facturación] Falta instalar sql/recalculo_facturacion_conductor.sql: no hay actualización automática por conductor')
          return
        }
        throw error
      }

      for (const c of cambios) cambiosProcesadosRef.current.set(c.conductorId, c.ultimo)

      const actualizados = ((resultado as { actualizados?: string[] } | null)?.actualizados) || []
      if (actualizados.length > 0) {
        await syncKardexForPeriodo(per.id)
        await recalcGarantiasForConductors(actualizados)
        await cargarFacturacion({ silencioso: true })
      }
    } catch (errorCapturado) {
      console.error('[Facturación] No se pudo actualizar automáticamente a los conductores con cambios:', errorCapturado)
    } finally {
      autoActualizandoRef.current = false
    }
  }

  // Revisa al abrir la semana, cada minuto y al volver a la pestaña
  const actualizarConCambiosRef = useRef<() => void>(() => {})
  useEffect(() => {
    actualizarConCambiosRef.current = () => { void actualizarConductoresConCambios() }
  })
  useEffect(() => {
    if (!periodo?.id || periodo.estado !== 'abierto' || modoVistaPrevia || loading) return
    const revisar = () => {
      if (document.visibilityState === 'visible') actualizarConCambiosRef.current()
    }
    const primera = setTimeout(revisar, 1000)
    const intervalo = setInterval(revisar, 60_000)
    window.addEventListener('focus', revisar)
    return () => {
      clearTimeout(primera)
      clearInterval(intervalo)
      window.removeEventListener('focus', revisar)
    }
  }, [periodo?.id, periodo?.estado, modoVistaPrevia, loading])

  async function recalcularPeriodoAbierto(skipConfirm = false) {
    if (!periodo || (periodo.estado !== 'abierto' && periodo.estado !== 'procesando')) {
      showError('Error', 'Solo se puede recalcular un período abierto')
      return
    }

    // Semana con pagos de la factura cargados (Cabify, DiDi o "Pago"): no se recalcula.
    // El recálculo vuelve a tomar el saldo anterior, que ya trae esos pagos (la deuda se
    // contaría dos veces), y borra las facturas a las que apuntan los pagos. Para corregir:
    // eliminar esos pagos (devuelven el saldo), recalcular y volver a cargarlos.
    {
      const { data: factsPeriodo, error: errFacts } = await (supabase.from('facturacion_conductores') as any)
        .select('id, conductor_nombre')
        .eq('periodo_id', periodo.id)
      if (errFacts) {
        showError('Error', 'No se pudo verificar si la semana tiene pagos cargados')
        return
      }
      const nombrePorFact = new Map<string, string>(
        ((factsPeriodo || []) as Array<{ id: string; conductor_nombre: string }>).map(f => [f.id, f.conductor_nombre])
      )
      const ids = [...nombrePorFact.keys()]
      const conPagos = new Set<string>()
      for (let i = 0; i < ids.length; i += 200) {
        const { data: pagos, error: errPagos } = await (supabase.from('pagos_conductores') as any)
          .select('referencia_id')
          .eq('tipo_cobro', 'facturacion_semanal')
          .in('referencia_id', ids.slice(i, i + 200))
        if (errPagos) {
          showError('Error', 'No se pudo verificar si la semana tiene pagos cargados')
          return
        }
        for (const pg of (pagos || []) as Array<{ referencia_id: string }>) conPagos.add(String(pg.referencia_id))
      }
      if (conPagos.size > 0) {
        // La factura queda como estaba al cerrarse (no se recalcula): se puede volver a cerrar
        setPeriodoRecalculadoId(periodo.id)
        const nombres = [...conPagos].map(id => nombrePorFact.get(id) || 'Conductor').sort()
        if (skipConfirm) {
          // Recálculo automático al abrir la semana: se saltea sin interrumpir
          console.warn(`[Recalcular] Semana ${periodo.semana}/${periodo.anio} con pagos cargados: no se recalcula`)
          return
        }
        const lista = nombres.slice(0, 10).map(n => `<li>${n}</li>`).join('')
        const resto = nombres.length > 10 ? `<li>… y ${nombres.length - 10} más</li>` : ''
        await Alerta.fire({
          icon: 'warning',
          title: 'No se puede recalcular',
          html: `<div style="text-align:left;font-size:13px;">
            <p style="margin:0 0 8px 0">La semana tiene pagos de la factura cargados (Cabify, DiDi o manuales). Recalcular contaría dos veces la deuda.</p>
            <p style="margin:0 0 4px 0">Conductores con pagos:</p>
            <ul style="margin:0 0 8px 18px;padding:0">${lista}${resto}</ul>
            <p style="margin:0;color:#6B7280;font-size:12px">La semana se puede cerrar tal como está. Para recalcular, primero eliminá esos pagos desde el detalle de cada conductor y después volvé a cargarlos.</p>
          </div>`,
          confirmButtonText: 'Entendido',
          confirmButtonColor: '#7C3AED',
        })
        return
      }
    }

    // Si otra persona tiene el candado y sigue vigente, no hay nada que hacer.
    // (La adquisición atómica de más abajo lo volvería a comprobar igual, pero
    //  así evitamos mostrarle el diálogo de confirmación al pedo.)
    if (lockVigente(periodo) && periodo.lock_token !== lockTokenRef.current) {
      Alerta.fire(
        'Recálculo en curso',
        `${periodo.procesando_por || 'Otro usuario'} está recalculando este período ` +
        `(comenzó hace ${Math.max(1, Math.round(minutosDesde(periodo.procesando_desde)))} min). ` +
        `Esperá a que termine para evitar duplicar el cálculo.`,
        'info'
      )
      await cargarFacturacion()
      return
    }

    // Si el candado está vencido, el recálculo pasa a ser un "forzar": hay que
    // avisar explícitamente, porque quizá el otro proceso sigue vivo pero lento.
    if (lockHuerfano(periodo) && periodo.lock_token !== lockTokenRef.current) {
      const forzar = await Alerta.fire({
        title: '¿Forzar recálculo?',
        html:
          `<p>El período figura como <strong>procesando</strong> desde hace ` +
          `${Math.round(minutosDesde(periodo.procesando_desde))} minutos` +
          `${periodo.procesando_por ? ` (${periodo.procesando_por})` : ''}.</p>` +
          `<p>Lo más probable es que esa ejecución se haya interrumpido.</p>` +
          `<p style="color:#b91c1c;"><small>Si el otro proceso siguiera activo, ` +
          `forzar puede duplicar el cálculo.</small></p>`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'Sí, forzar',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#f59e0b'
      })
      if (!forzar.isConfirmed) return
      skipConfirm = true // ya confirmó acá, no preguntar dos veces
    }

    if (!skipConfirm) {
      const confirmResult = await Alerta.fire({
        title: '¿Recalcular facturación?',
        html: `
          <p>Esto <strong>eliminará y regenerará TODA la facturación</strong> del período:</p>
          <ul style="text-align:left; margin-top:10px;">
            <li>Alquiler (P001/P002/P013/P014/P015/P016)</li>
            <li>Garantía (P003)</li>
            <li>Tickets a favor (P004)</li>
            <li>Peajes Cabify (P005)</li>
            <li>Excesos de KM (P006)</li>
            <li>Penalidades (P007)</li>
            <li>Multas de Tránsito (P008)</li>
            <li>Mora (P009)</li>
            <li>Repuestos/Daños (P010)</li>
            <li>Publicidad Cabify (P011)</li>
            <li>Publicidad Tablet (P012)</li>
          </ul>
          <p style="margin-top:10px; color:#b91c1c;"><small>No cierre ni refresque la página durante el proceso.</small></p>
        `,
        icon: 'question',
        showCancelButton: true,
        confirmButtonText: 'Sí, recalcular',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: 'var(--color-primary)'
      })

      if (!confirmResult.isConfirmed) return
    }

    setRecalculando(true)
    // conductor_id -> id de su facturación ANTES del recálculo. El paso 2 borra
    // la facturación y el upsert la recrea con id nuevo; con este mapa se
    // reasignan después los pagos ya registrados (ver reasignarPagosTrasRecalculo).
    const factViejaPorConductor = new Map<string, string>()
    try {
      const fechaInicio = periodo.fecha_inicio
      const fechaFin = periodo.fecha_fin
      const semanaNum = periodo.semana
      const anioNum = periodo.anio
      const periodoId = periodo.id
      const sedeDelPeriodo = periodo.sede_id || sedeActualId

      // ═══ 0. TOMAR EL CANDADO (UPDATE condicional atómico) ═══
      // La condición vive en la BD, no en JavaScript. Si dos personas
      // clickean con medio segundo de diferencia, Postgres serializa los
      // UPDATE sobre la fila: el segundo reevalúa el WHERE contra la versión
      // ya commiteada, ve 'procesando' reciente y afecta 0 filas.
      // Un "leo y después escribo" desde el cliente dejaría una ventana de
      // carrera en la que ambos leen 'abierto' y ambos borran la facturación.
      const miToken = nuevoLockToken()
      const camposCandado = {
        estado: 'procesando',
        procesando_desde: new Date().toISOString(),
        procesando_por: profile?.full_name || 'Desconocido',
        lock_token: miToken,
        procesando_actual: 0,
        procesando_total: 0,
        updated_at: new Date().toISOString()
      }

      // NO usar .or(): PostgREST trata `,` `.` `:` como reservados dentro de
      // or=(...) y el timestamp ISO rompe el parseo -> el UPDATE afectaba 0
      // filas aunque el periodo estuviera libre. Se hacen dos UPDATE condicionales
      // separados; cada uno sigue siendo atomico, que es lo que da la exclusion.
      //   1) candado libre  -> estado = 'abierto'
      //   2) candado vencido -> procesando_desde mas viejo que el TTL
      let { data: candado, error: errorCandado } = await (supabase.from('periodos_facturacion') as any)
        .update(camposCandado)
        .eq('id', periodoId)
        .eq('estado', 'abierto')
        .select()
        .maybeSingle()

      if (!candado && !errorCandado) {
        const reintento = await (supabase.from('periodos_facturacion') as any)
          .update(camposCandado)
          .eq('id', periodoId)
          .lt('procesando_desde', lockVencidoAntesDe())
          .select()
          .maybeSingle()
        candado = reintento.data
        errorCandado = reintento.error
      }

      // Un error de la BD (permisos, filtro mal armado, red) NO es lo mismo que
      // perder la carrera contra otro usuario: mostrarlo tal cual, si no cualquier
      // falla se disfraza de "otro usuario tomo el periodo" y es indiagnosticable.
      if (errorCandado) {
        await cargarFacturacion()
        showError('No se pudo iniciar el recálculo', `La base rechazó la operación: ${errorCandado.message || errorCandado}`)
        return
      }

      if (!candado) {
        // Diagnostico: 0 filas sin error significa que el WHERE no matcheo.
        // Loguear que se envio exactamente, para poder comparar contra la BD.
        console.warn('[candado] UPDATE afecto 0 filas', {
          periodoId,
          estadoEnMemoria: periodo.estado,
          lockTokenEnMemoria: (periodo as any).lock_token,
          procesandoDesdeEnMemoria: (periodo as any).procesando_desde,
        })
        // Perdimos la carrera: alguien lo tomó en el intervalo.
        await cargarFacturacion()
        Alerta.fire(
          'Recálculo en curso',
          'Otro usuario tomó el período justo antes. No se ejecutó ningún cambio.',
          'info'
        )
        return
      }

      lockTokenRef.current = miToken
      setPeriodo(prev => prev ? { ...prev, ...(candado as any) } : prev)

      // Señal de vida del candado: se refresca durante TODO el recálculo (antes solo al
      // guardar; si el cálculo pasaba los 10 minutos otro usuario podía tomar el período).
      let ultimoLatido = Date.now()
      let progresoLatido = { actual: 0, total: 0 }
      const latido = (forzar = false) => {
        if (!forzar && Date.now() - ultimoLatido < 30_000) return
        ultimoLatido = Date.now()
        // Sin await: es telemetría (mantiene vivo el candado y publica el progreso).
        void (supabase.from('periodos_facturacion') as any)
          .update({
            procesando_desde: new Date().toISOString(),
            procesando_actual: progresoLatido.actual,
            procesando_total: progresoLatido.total,
          })
          .eq('id', periodoId)
          .eq('lock_token', miToken)
      }

      // 1-2. La facturación vieja NO se toca hasta el final: se calcula todo en memoria y
      // se reemplaza en un solo paso dentro de la base (reemplazar_facturacion_periodo, ver
      // sql/recalculo_facturacion_atomico.sql). Si algo falla en el medio, el período queda
      // como estaba. Los tickets y excesos aplicados a este período, y las cuotas facturadas
      // en él, se vuelven a tomar en el cálculo (la función los resetea y los vuelve a marcar).
      // Penalidades: NO se resetean — las aplica otra persona desde incidencias.
      const { data: factExistentes, error: errFactExistentes } = await supabase
        .from('facturacion_conductores')
        .select('id, conductor_id')
        .eq('periodo_id', periodoId)
      if (errFactExistentes) throw errFactExistentes

      for (const f of (factExistentes || []) as Array<{ id: string; conductor_id: string | null }>) {
        if (f.conductor_id) factViejaPorConductor.set(f.conductor_id, f.id)
      }

      /** Reemplaza la facturación del período en una sola transacción. */
      const reemplazarFacturacion = async (params: {
        facturaciones: Array<Record<string, unknown>>
        detalles: Array<Record<string, unknown>>
        ticketIds: string[]
        excesoIds: string[]
        cobroIds: string[]
      }): Promise<number> => {
        const { data, error } = await (supabase as any).rpc('reemplazar_facturacion_periodo', {
          p_periodo_id: periodoId,
          p_lock_token: miToken,
          p_facturaciones: params.facturaciones,
          p_detalles: params.detalles,
          p_ticket_ids: params.ticketIds,
          p_exceso_ids: params.excesoIds,
          p_cobro_ids: params.cobroIds,
        })
        if (error) {
          if (String(error.message || '').includes('candado_perdido')) {
            throw new Error('Este recálculo perdió el candado del período y otra ejecución tomó el control. No se cambió nada.')
          }
          if (error.code === 'PGRST202' || String(error.message || '').includes('reemplazar_facturacion_periodo')) {
            throw new Error('Falta instalar en la base la función reemplazar_facturacion_periodo (sql/recalculo_facturacion_atomico.sql). No se cambió nada.')
          }
          throw error
        }
        return Number(data) || 0
      }

      const calculo = await calcularFacturacionSemana({
        periodoId, fechaInicio, fechaFin, semanaNum, anioNum, sedeDelPeriodo,
        simular: false,
        latido: (actual, total) => { progresoLatido = { actual, total }; latido() },
      })
      if (calculo.sinConductores) {
        // Salida temprana: la semana queda sin facturación (se reemplaza por nada, en un
        // solo paso) y se suelta el candado (con la llave)
        await reemplazarFacturacion({ facturaciones: [], detalles: [], ticketIds: [], excesoIds: [], cobroIds: [] })
        await (supabase.from('periodos_facturacion') as any)
          .update({
            estado: 'abierto',
            total_conductores: 0,
            ...camposLockLiberado(),
            updated_at: new Date().toISOString()
          })
          .eq('id', periodoId)
          .eq('lock_token', miToken)
        await cargarFacturacion()
        Alerta.fire('Aviso', 'No hay conductores con asignaciones ni penalidades en esta semana', 'warning')
        return
      }
      const { pendientesGuardar, totalCargosGlobal, totalDescuentosGlobal } = calculo
      let conductoresProcesadosCount = 0

      // 6b. GUARDAR: todo junto, en una sola transacción dentro de la base
      // (reemplazar_facturacion_periodo). Resetea lo aplicado al período, borra la
      // facturación vieja, inserta la nueva y marca tickets, excesos y cuotas. Si falla,
      // el período queda como estaba. Cada conductor conserva el id de su facturación
      // anterior, así los pagos ya registrados siguen apuntando a ella.
      setRecalculandoProgreso({ actual: pendientesGuardar.length, total: pendientesGuardar.length, nombre: 'Guardando facturaciones...' })
      progresoLatido = { actual: pendientesGuardar.length, total: pendientesGuardar.length }
      latido(true)
      const facturacionesGuardar = pendientesGuardar.map(pg => ({
        ...pg.fila,
        id: factViejaPorConductor.get(pg.fila.conductor_id) || crypto.randomUUID(),
      }))
      const detallesGuardar = pendientesGuardar.flatMap((pg, idx) =>
        pg.detalles.map(d => ({ ...d, facturacion_id: facturacionesGuardar[idx].id }))
      )
      conductoresProcesadosCount = await reemplazarFacturacion({
        facturaciones: facturacionesGuardar,
        detalles: detallesGuardar,
        ticketIds: pendientesGuardar.flatMap(pg => pg.ticketIds),
        excesoIds: pendientesGuardar.flatMap(pg => pg.excesoIds),
        cobroIds: pendientesGuardar.flatMap(pg => pg.cobroIds),
      })

      // 7. Validar que se guardó al menos un conductor
      if (conductoresProcesadosCount === 0 && pendientesGuardar.length > 0) {
        throw new Error('La base no guardó ninguna facturación. No se cambió nada del período.')
      }

      // 7b. Reasignar los pagos ya registrados a las facturaciones nuevas.
      const reasignacion = await reasignarPagosTrasRecalculo(periodoId, factViejaPorConductor)
      const avisoPagos = reasignacion.error
        ? `No se pudieron reasignar los pagos ya registrados (${reasignacion.error}). Revisar el aviso de pagos sin vincular.`
        : reasignacion.sinDestino > 0
          ? `${reasignacion.sinDestino} pago(s) registrados quedaron sin facturación: el conductor ya no está en esta semana.`
          : ''

      // 8. Actualizar totales del período y LIBERAR EL CANDADO
      //    El .eq('lock_token') es imprescindible: si nuestra ejecución quedó
      //    zombie (equipo suspendido), venció y otra persona tomó el período,
      //    esta escritura afecta 0 filas y no le pisa los totales ni le suelta
      //    el candado. Sin la llave, un proceso dormido puede corromper el
      //    trabajo del que vino después.
      const { data: cerrado } = await (supabase.from('periodos_facturacion') as any)
        .update({
          estado: 'abierto',
          total_conductores: conductoresProcesadosCount,
          total_cargos: totalCargosGlobal,
          total_descuentos: totalDescuentosGlobal,
          total_neto: totalCargosGlobal - totalDescuentosGlobal,
          ...camposLockLiberado(),
          updated_at: new Date().toISOString()
        })
        .eq('id', periodoId)
        .eq('lock_token', miToken)
        .select()
        .maybeSingle()

      if (!cerrado) {
        // Perdimos el candado a mitad de camino (vencido y tomado por otro).
        await cargarFacturacion()
        Alerta.fire(
          'Recálculo descartado',
          'Este recálculo perdió el candado del período (probablemente por una interrupción larga) ' +
          'y otra ejecución tomó el control. No se sobrescribieron los totales.',
          'warning'
        )
        return
      }

      // 9. Sincronizar kardex de garantías (actualiza montos si cambiaron)
      await syncKardexForPeriodo(periodoId)

      // 10. Recalcular garantías maestras (actualiza monto_realmente_pagado)
      await recalcGarantiasForPeriodo(periodoId)

      // 11. Recargar datos
      await cargarFacturacion()

      // El guardado es todo o nada: si llegó acá, se guardaron todas las facturaciones.
      if (avisoPagos) {
        setPeriodoRecalculadoId(periodoId)
        Alerta.fire('Recálculo completado con pagos a revisar',
          `${conductoresProcesadosCount} conductores regenerados. ${avisoPagos}`,
          'warning')
      } else {
        setPeriodoRecalculadoId(periodoId)
        showSuccess('Recálculo completado',
          `${conductoresProcesadosCount} conductores regenerados desde cero` +
          (reasignacion.reasignados > 0 ? ` · ${reasignacion.reasignados} pago(s) conservados` : ''))
      }

    } catch (error: any) {
      setPeriodoRecalculadoId(null)
      // Recuperar estado en caso de error: liberar el candado con nuestra llave
      await (supabase.from('periodos_facturacion') as any)
        .update({
          estado: 'abierto',
          ...camposLockLiberado(),
          updated_at: new Date().toISOString()
        })
        .eq('id', periodo.id)
        .eq('lock_token', lockTokenRef.current)
      setPeriodo(prev => prev ? { ...prev, estado: 'abierto' as const } : prev)
      showError('Error', error?.message || 'No se pudo recalcular el período')
      // El guardado es una sola transacción: si falló, el período quedó como estaba. Si falló
      // DESPUÉS de guardar (reasignar pagos o totales), se reintenta la reasignación de pagos
      // (best-effort; los que no tengan destino quedan en el aviso de pagos sin vincular).
      if (factViejaPorConductor.size > 0) {
        await reasignarPagosTrasRecalculo(periodo.id, factViejaPorConductor)
      }
      await cargarFacturacion()
    } finally {
      lockTokenRef.current = null
      setRecalculando(false)
      setRecalculandoProgreso({ actual: 0, total: 0, nombre: '' })
    }
  }

  /**
   * Reasigna los pagos de facturación (pagos_conductores, tipo
   * 'facturacion_semanal') que apuntaban a la facturación borrada por el
   * recálculo hacia la facturación nueva del mismo conductor, y vuelve a marcar
   * 'pagado' con la misma regla que al registrar o eliminar un pago (lo cobrado
   * cubre el total). Hay una sola facturación por conductor y período (upsert
   * con onConflict periodo_id,conductor_id), así que el destino es unívoco.
   * Si el conductor ya no está en la semana, su pago queda sin destino.
   */
  async function reasignarPagosTrasRecalculo(
    periodoId: string,
    factViejaPorConductor: Map<string, string>
  ): Promise<{ reasignados: number; sinDestino: number; error?: string }> {
    if (factViejaPorConductor.size === 0) return { reasignados: 0, sinDestino: 0 }
    try {
      const conductorPorFactVieja = new Map<string, string>()
      factViejaPorConductor.forEach((factId, conductorId) => conductorPorFactVieja.set(String(factId), conductorId))

      const { data: pagos, error: errPagos } = await (supabase.from('pagos_conductores') as any)
        .select('id, referencia_id')
        .eq('tipo_cobro', 'facturacion_semanal')
        .in('referencia_id', [...conductorPorFactVieja.keys()])
      if (errPagos) throw errPagos
      if (!pagos || pagos.length === 0) return { reasignados: 0, sinDestino: 0 }

      const { data: nuevas, error: errNuevas } = await (supabase.from('facturacion_conductores') as any)
        .select('id, conductor_id, total_a_pagar')
        .eq('periodo_id', periodoId)
      if (errNuevas) throw errNuevas
      const nuevaPorConductor = new Map<string, { id: string; total_a_pagar: number }>()
      for (const f of (nuevas || []) as Array<{ id: string; conductor_id: string; total_a_pagar: number }>) {
        nuevaPorConductor.set(f.conductor_id, f)
      }

      const pagosPorNueva = new Map<string, string[]>()
      let sinDestino = 0
      for (const pg of pagos as Array<{ id: string; referencia_id: string }>) {
        const conductorId = conductorPorFactVieja.get(String(pg.referencia_id))
        const nueva = conductorId ? nuevaPorConductor.get(conductorId) : undefined
        if (!nueva) { sinDestino++; continue }
        const lista = pagosPorNueva.get(nueva.id) || []
        lista.push(pg.id)
        pagosPorNueva.set(nueva.id, lista)
      }

      // Una actualización por facturación nueva, todas a la vez
      let reasignados = 0
      const resultados = await Promise.all([...pagosPorNueva].map(async ([nuevaId, pagoIds]) => {
        const { error } = await (supabase.from('pagos_conductores') as any)
          .update({ referencia_id: nuevaId })
          .in('id', pagoIds)
        if (!error) reasignados += pagoIds.length
        return error
      }))
      const errorReasignar = resultados.find(Boolean)
      if (errorReasignar) throw errorReasignar

      // Estado 'pagado' si lo cobrado cubre el total (misma regla que el resto del módulo)
      const idsNuevas = [...pagosPorNueva.keys()]
      if (idsNuevas.length > 0) {
        const { data: cobrados } = await (supabase.from('pagos_conductores') as any)
          .select('referencia_id, monto')
          .eq('tipo_cobro', 'facturacion_semanal')
          .in('referencia_id', idsNuevas)
        const cobradoPorFact = new Map<string, number>()
        for (const c of (cobrados || []) as Array<{ referencia_id: string; monto: number }>) {
          cobradoPorFact.set(String(c.referencia_id), (cobradoPorFact.get(String(c.referencia_id)) || 0) + (Number(c.monto) || 0))
        }
        const totalPorFact = new Map<string, number>()
        nuevaPorConductor.forEach(f => totalPorFact.set(f.id, Number(f.total_a_pagar) || 0))
        const pagadas = idsNuevas.filter(id => (cobradoPorFact.get(id) || 0) >= (totalPorFact.get(id) ?? Infinity))
        if (pagadas.length > 0) {
          await (supabase.from('facturacion_conductores') as any)
            .update({ estado: 'pagado' })
            .in('id', pagadas)
        }
      }

      return { reasignados, sinDestino }
    } catch (e: any) {
      return { reasignados: 0, sinDestino: 0, error: e?.message || 'error desconocido' }
    }
  }

  /**
   * Verifica contra la base que la facturación usada para registrar pagos siga
   * siendo la vigente: que cada facturación exista, que su total no haya
   * cambiado y que lo ya cobrado sea lo que se ve en pantalla. Si la pantalla
   * quedó desactualizada (ej. alguien recalculó el período en otra pestaña),
   * los ids en memoria ya no existen y los pagos quedarían huérfanos.
   */
  async function verificarFacturacionVigente(
    pagos: Array<{ facturacion_id: string; total_a_pagar: number; monto_cobrado: number; conductor_nombre: string }>
  ): Promise<{ ok: true } | { ok: false; titulo: string; conductores: string[] }> {
    const conFact = pagos.filter(pg => pg.facturacion_id)
    if (conFact.length === 0) return { ok: true }
    const ids = [...new Set(conFact.map(pg => pg.facturacion_id))]
    const [factRes, pagosRes] = await Promise.all([
      (supabase.from('facturacion_conductores') as any)
        .select('id, total_a_pagar')
        .in('id', ids),
      (supabase.from('pagos_conductores') as any)
        .select('referencia_id, monto')
        .eq('tipo_cobro', 'facturacion_semanal')
        .in('referencia_id', ids),
    ])
    if (factRes.error || pagosRes.error) {
      return { ok: false, titulo: 'No se pudo verificar la facturación contra la base de datos. Intentá de nuevo.', conductores: [] }
    }
    const totalPorId = new Map<string, number>()
    for (const f of (factRes.data || []) as Array<{ id: string; total_a_pagar: number }>) {
      totalPorId.set(String(f.id), Number(f.total_a_pagar) || 0)
    }
    const cobradoPorId = new Map<string, number>()
    for (const c of (pagosRes.data || []) as Array<{ referencia_id: string; monto: number }>) {
      cobradoPorId.set(String(c.referencia_id), (cobradoPorId.get(String(c.referencia_id)) || 0) + (Number(c.monto) || 0))
    }
    const cambiados = conFact
      .filter(pg => {
        const total = totalPorId.get(pg.facturacion_id)
        if (total === undefined) return true // la facturación ya no existe
        if (Math.abs(total - pg.total_a_pagar) >= 0.01) return true
        return Math.abs((cobradoPorId.get(pg.facturacion_id) || 0) - (pg.monto_cobrado || 0)) >= 0.01
      })
      .map(pg => pg.conductor_nombre)
    if (cambiados.length > 0) {
      return { ok: false, titulo: 'La facturación cambió desde que se cargó la pantalla.', conductores: cambiados }
    }
    return { ok: true }
  }

  // Liberar manualmente un candado huérfano (botón "Desbloquear" del banner).
  // Es exactamente el UPDATE que antes había que correr a mano en la base.
  async function desbloquearPeriodo() {
    if (!periodo) return

    const confirm = await Alerta.fire({
      title: '¿Desbloquear período?',
      html:
        `<p>El período quedó marcado como <strong>procesando</strong> desde hace ` +
        `${Math.round(minutosDesde(periodo.procesando_desde))} minutos` +
        `${periodo.procesando_por ? ` (${periodo.procesando_por})` : ''}.</p>` +
        `<p>Desbloquearlo lo devuelve a <strong>abierto</strong> para poder recalcularlo.</p>` +
        `<p style="color:#b91c1c;"><small>La facturación puede haber quedado incompleta: ` +
        `conviene recalcular después de desbloquear.</small></p>`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Sí, desbloquear',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#f59e0b'
    })
    if (!confirm.isConfirmed) return

    setDesbloqueando(true)
    try {
      await (supabase.from('periodos_facturacion') as any)
        .update({
          estado: 'abierto',
          ...camposLockLiberado(),
          updated_at: new Date().toISOString()
        })
        .eq('id', periodo.id)
        .eq('estado', 'procesando')
      lockTokenRef.current = null
      await cargarFacturacion()
      showSuccess('Período desbloqueado', 'Ya podés volver a recalcular')
    } catch (error: any) {
      showError('Error', error?.message || 'No se pudo desbloquear el período')
    } finally {
      setDesbloqueando(false)
    }
  }

  // Cerrar período - copia conductores a la semana siguiente
  /* ---------------- Envío de la semana a la hoja de Cabify (al cerrar) ---------------- */
  // Al cerrar, las filas de Cabify de cada grupo se mandan al servidor (server-cabify-hoja.js),
  // que las escribe en la hoja de Google del grupo aunque se cierre esta pestaña. Si algo
  // falla, queda un aviso "Hoja Cabify" junto a Prev. Cabify: al tocarlo se ve el detalle y
  // se puede volver a realizar el envío (no duplica: lo que ya quedó cargado no se reescribe).
  const periodoVisibleRef = useRef<string | null>(null)
  periodoVisibleRef.current = periodo?.id ?? null
  const avisoHojaCabifyMostradoRef = useRef<string | null>(null)
  type ProblemaHojaCabify = { grupo: string; detalle: string }
  const [hojaCabifyAviso, setHojaCabifyAviso] = useState<{
    periodoId: string
    enviando: boolean
    problemas: ProblemaHojaCabify[]
  } | null>(null)

  /** Arma las filas de Cabify de la semana cerrada (facturación en pantalla) y las manda al servidor. */
  async function enviarSemanaAHojaCabify(per: PeriodoFacturacion): Promise<{ ok: boolean; motivo?: string; desactivado?: boolean; revision: string[] }> {
    const facturas = facturaciones.filter(f => f.periodo_id === per.id)
    if (facturas.length === 0) {
      return { ok: false, motivo: 'No se encontró la facturación de la semana en pantalla. Recargá la página y reintentá.', revision: [] }
    }
    const dnis = [...new Set(facturas.map(f => f.conductor_dni).filter(Boolean))]
    const sedeEmails = per.sede_id || sedeActualId
    let qEmails = supabase.from('conductores').select('numero_dni, email').in('numero_dni', dnis)
    if (sedeEmails) qEmails = qEmails.eq('sede_id', sedeEmails)
    const { data: emailsData, error: errEmails } = await qEmails
    if (errEmails) return { ok: false, motivo: `No se pudieron leer los emails de los conductores: ${errEmails.message}`, revision: [] }
    const emailPorDni = new Map<string, string>(
      ((emailsData || []) as Array<{ numero_dni: string; email: string | null }>)
        .map(c => [normalizeDni(c.numero_dni), c.email || '']),
    )
    const { grupos, revision } = armarEnvioSemanaCabify(facturas, emailPorDni)
    const r = await enviarSemanaHojaCabify({
      periodoId: per.id,
      anio: per.anio,
      semana: per.semana,
      fechaInicio: per.fecha_inicio,
      fechaFin: per.fecha_fin,
      solicitante: profile?.full_name || undefined,
      grupos,
      revision,
    })
    return { ...r, revision: [...(revision.CG || []), ...(revision['44D'] || [])] }
  }

  /** Deja el aviso junto a Prev. Cabify y lo anuncia con un toast (una vez por semana abierta). */
  function marcarProblemaHojaCabify(per: PeriodoFacturacion, problemas: ProblemaHojaCabify[]) {
    setHojaCabifyAviso({ periodoId: per.id, enviando: false, problemas })
    if (avisoHojaCabifyMostradoRef.current === per.id) return
    avisoHojaCabifyMostradoRef.current = per.id
    showWarning(
      `Hoja de Cabify: semana ${per.semana}/${per.anio} sin cargar`,
      'Tocá "Hoja Cabify" junto a Prev. Cabify para ver el detalle y volver a realizar el envío.',
    )
  }

  /** Manda la semana y sigue el envío; actualiza el aviso junto a Prev. Cabify. */
  async function realizarEnvioHojaCabify(per: PeriodoFacturacion, opciones: { manual: boolean }) {
    setHojaCabifyAviso({ periodoId: per.id, enviando: true, problemas: [] })
    const envio = await enviarSemanaAHojaCabify(per)
    if (!envio.ok) {
      if (opciones.manual) avisoHojaCabifyMostradoRef.current = null
      marcarProblemaHojaCabify(per, [{ grupo: 'Envío', detalle: envio.motivo || 'No se pudo enviar' }])
      return
    }
    // El servidor todavía no tiene las hojas configuradas: no hay envío ni aviso
    if (envio.desactivado) {
      setHojaCabifyAviso(null)
      return
    }
    if (envio.revision.length > 0) {
      showWarning(
        'Hoja de Cabify: filas a revisar',
        `Van en $0 porque el saldo a favor supera el contrato: ${envio.revision.join(', ')}. Ajustalas a mano en la hoja.`,
      )
    }
    await vigilarEnvioHojaCabify(per, opciones)
  }

  /** Detalle del problema (se abre desde el aviso "Hoja Cabify") con el botón para reintentar. */
  async function verProblemaHojaCabify(per: PeriodoFacturacion, problemas: ProblemaHojaCabify[]) {
    const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
    const resultado = await Alerta.fire({
      icon: 'warning',
      title: `Hoja de Cabify · Semana ${per.semana}/${per.anio}`,
      html: `<div style="text-align:left;font-size:13px;line-height:1.5">
        <ul style="margin:0 0 8px 18px;padding:0">${problemas.map(p => `<li style="margin-bottom:6px"><strong>${esc(p.grupo)}:</strong> ${esc(p.detalle)}</li>`).join('')}</ul>
        <p style="margin:0;color:#6B7280;font-size:12px">Al volver a realizar el envío solo se carga lo que falta: lo que ya quedó en la hoja no se duplica.</p>
      </div>`,
      showCancelButton: true,
      confirmButtonText: 'Volver a realizar envío Cabify',
      cancelButtonText: 'Cerrar',
      confirmButtonColor: '#7C3AED',
    })
    if (!resultado.isConfirmed) return
    await realizarEnvioHojaCabify(per, { manual: true })
  }

  /** Problemas del envío según el estado del servidor (vacío si está bien o en curso). */
  function problemasHojaCabify(estado: EstadoHojaCabify): Array<{ grupo: string; detalle: string }> {
    return (estado.grupos || []).flatMap((g) => {
      if (g.estado === 'error') return [{ grupo: g.nombre, detalle: g.error || 'Falló el envío.' }]
      if (g.estado === 'sin_envio' && estado.reclamar) {
        return [{ grupo: g.nombre, detalle: 'No se envió al cerrar la semana (puede que se haya cortado la conexión).' }]
      }
      return []
    })
  }

  /** Sigue el envío mientras esta semana esté en pantalla; deja el aviso si falla. */
  async function vigilarEnvioHojaCabify(per: PeriodoFacturacion, opciones: { manual: boolean }) {
    for (let i = 0; i < 20; i++) {
      await new Promise(r => setTimeout(r, 6000))
      if (periodoVisibleRef.current !== per.id) return
      const estado = await estadoHojaCabify(per.id)
      if (!estado.ok || !estado.grupos) continue
      if (estado.grupos.some(g => g.estado === 'pendiente' || g.estado === 'enviando')) continue
      const lista = problemasHojaCabify(estado)
      if (lista.length > 0) {
        if (opciones.manual) avisoHojaCabifyMostradoRef.current = null
        marcarProblemaHojaCabify(per, lista)
      } else {
        setHojaCabifyAviso(null)
        if (opciones.manual) showSuccess('Hoja de Cabify cargada', `Semana ${per.semana}/${per.anio} enviada a las hojas de los grupos.`)
      }
      return
    }
    // Sigue en curso: el servidor lo termina solo; el aviso se actualiza al volver a abrir la semana.
    setHojaCabifyAviso(prev => (prev?.periodoId === per.id && prev.enviando ? null : prev))
  }

  // Al abrir una semana cerrada: si el envío a la hoja de Cabify falló (o no llegó a salir),
  // queda el aviso "Hoja Cabify" junto a Prev. Cabify.
  useEffect(() => {
    const per = periodo
    if (!per || (per.estado || '').toLowerCase() !== 'cerrado' || modoVistaPrevia) {
      setHojaCabifyAviso(null)
      return
    }
    if (!facturaciones.some(f => f.periodo_id === per.id)) return
    if (hojaCabifyAviso?.periodoId === per.id) return
    setHojaCabifyAviso(null)
    let cancelado = false
    void (async () => {
      const estado = await estadoHojaCabify(per.id)
      if (cancelado || !estado.ok) return
      if (estado.grupos?.some(g => g.estado === 'pendiente' || g.estado === 'enviando')) {
        setHojaCabifyAviso({ periodoId: per.id, enviando: true, problemas: [] })
        void vigilarEnvioHojaCabify(per, { manual: false })
        return
      }
      const lista = problemasHojaCabify(estado)
      if (lista.length > 0) marcarProblemaHojaCabify(per, lista)
    })()
    return () => { cancelado = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodo?.id, periodo?.estado, facturaciones, modoVistaPrevia])

  async function cerrarPeriodo() {
    if (!periodo || periodo.estado !== 'abierto') {
      showError('Error', 'Solo se puede cerrar un período abierto')
      return
    }

    // Paso 1: el período tiene que haberse recalculado completo en esta sesión
    if (periodoRecalculadoId !== periodo.id) {
      Alerta.fire('Primero recalculá', 'Para cerrar el período primero tocá <strong>Recalcular</strong> y esperá a que termine sin errores.', 'info')
      return
    }

    // Paso 2: Confirmación final
    const result = await Alerta.fire({
      title: 'Cerrar Período',
      html: `
        <p>¿Cerrar el período <strong>Semana ${periodo.semana} - ${periodo.anio}</strong>?</p>
        <p style="color: #ff0033; margin-top: 10px;">Esta acción bloqueará las ediciones del período.</p>
      `,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ff0033',
      confirmButtonText: 'Sí, cerrar',
      cancelButtonText: 'Cancelar'
    })

    if (!result.isConfirmed) return

    setCerrando(true)
    try {
      // Verificar que la facturación en pantalla sea la vigente: si el período
      // se recalculó (en otra pestaña o por otro usuario) después de cargar
      // esta pantalla, no se cierra. Se recarga y se pide revisar de nuevo.
      const { data: periodoBD, error: errPeriodoBD } = await (supabase
        .from('periodos_facturacion') as any)
        .select('estado, updated_at')
        .eq('id', periodo.id)
        .maybeSingle()
      if (errPeriodoBD) throw errPeriodoBD
      if (!periodoBD) throw new Error('No se encontró el período en la base de datos')

      const tsCarga = periodoUpdatedAtCargaRef.current ? new Date(periodoUpdatedAtCargaRef.current).getTime() : 0
      const tsBD = periodoBD.updated_at ? new Date(periodoBD.updated_at).getTime() : 0
      const recalculadoDespues = tsBD !== tsCarga
      const yaNoAbierto = periodoBD.estado !== 'abierto'

      if (recalculadoDespues || yaNoAbierto) {
        await cargarFacturacion()
        await Alerta.fire({
          icon: 'warning',
          title: 'No se cerró el período',
          html: yaNoAbierto
            ? `<p>El período ya no está abierto (estado actual: <strong>${periodoBD.estado}</strong>). Otra persona lo modificó mientras esta pantalla estaba abierta.</p>
               <p style="margin-top:8px;color:#6B7280;font-size:12px">Se recargó la facturación.</p>`
            : `<p>La facturación de este período se <strong>recalculó después</strong> de que se abrió esta pantalla` +
              (periodoBD.updated_at ? ` (último recálculo: <strong>${formatFechaHora(periodoBD.updated_at)}</strong>)` : '') +
              `.</p><p style="margin-top:8px">Se recargó la facturación con los datos actuales: revisá los importes y volvé a cerrar el período.</p>`,
          confirmButtonText: 'Entendido',
          confirmButtonColor: '#f59e0b',
        })
        return
      }

      // El cierre cambia el estado a 'cerrado' y, a las facturas que no tienen NINGÚN pago
      // registrado, les pasa la deuda al saldo (ver pasarDeudaSinPagoAlSaldo). Las que ya
      // tienen pago (Cabify, DiDi o manual) no se tocan: su saldo ya lo movió el pago.
      const { error } = await (supabase
        .from('periodos_facturacion') as any)
        .update({
          estado: 'cerrado',
          fecha_cierre: new Date().toISOString(),
          cerrado_por_name: profile?.full_name || 'Sistema'
        })
        .eq('id', periodo.id)

      if (error) throw error

      // Facturas sin ningún pago: la deuda de la semana pasa al saldo (si no, la semana
      // siguiente no se cobraba). Se registra como un pago de $0 "Cierre sin pago": así el
      // pago real que llegue después (Cabify de esta semana) se descuenta bien y la semana
      // queda bloqueada para recalcular, como cualquier semana con pagos.
      const deuda = await pasarDeudaSinPagoAlSaldo(periodo)
      if (deuda.errores.length > 0) {
        await Alerta.fire({
          icon: 'warning',
          title: 'Período cerrado con avisos',
          html: `<div style="text-align:left;font-size:13px;">
            <p style="margin:0 0 8px 0">No se pudo pasar al saldo la deuda de ${deuda.errores.length} conductor(es) sin pago:</p>
            <ul style="margin:0 0 8px 18px;padding:0">${deuda.errores.slice(0, 10).map(e => `<li>${e}</li>`).join('')}</ul>
            <p style="margin:0;color:#6B7280;font-size:12px">Se puede registrar un pago de $0 a mano desde el detalle de cada conductor.</p>
          </div>`,
          confirmButtonText: 'Entendido',
        })
      }

      showSuccess('Período Cerrado', deuda.pasados > 0 ? `${deuda.pasados} conductor(es) sin pago: su deuda pasó al saldo` : undefined)

      // Semana cerrada: se manda a la hoja de Cabify de cada grupo. Desde que el servidor la
      // recibe, la termina él aunque se cierre esta pestaña. Solo se avisa si algo falla.
      const periodoCerrado: PeriodoFacturacion = { ...periodo, estado: 'cerrado' }
      void realizarEnvioHojaCabify(periodoCerrado, { manual: false })

      // Actualizar estado local
      setPeriodo(prev => prev ? {
        ...prev,
        estado: 'cerrado' as const,
        fecha_cierre: new Date().toISOString(),
        cerrado_por_name: profile?.full_name || 'Sistema'
      } : prev)

    } catch (error: any) {
      showError('Error', error.message || 'No se pudo cerrar el período')
    } finally {
      setCerrando(false)
    }
  }

  /**
   * F13: al cerrar la semana, las facturas que no tienen NINGÚN pago registrado pasan su
   * deuda (o saldo a favor) al saldo del conductor. Se registra como un pago de $0
   * ("Cierre S{n}/{año}"; antes "Cierre sin pago") con el mismo cálculo que un pago de app: así el pago real
   * que llegue después se descuenta bien (el movimiento cuenta como de la propia factura) y
   * la semana queda bloqueada para recalcular como cualquier semana con pagos.
   */
  async function pasarDeudaSinPagoAlSaldo(per: { id: string; semana: number; anio: number }): Promise<{ pasados: number; errores: string[] }> {
    const errores: string[] = []
    let pasados = 0
    const { data: facturas, error: errFacturas } = await (supabase.from('facturacion_conductores') as any)
      .select('id, conductor_id, conductor_nombre, conductor_dni, conductor_cuit, total_a_pagar')
      .eq('periodo_id', per.id)
    if (errFacturas) return { pasados, errores: [`No se pudieron leer las facturas: ${errFacturas.message}`] }
    const lista = (facturas || []) as Array<{ id: string; conductor_id: string; conductor_nombre: string; conductor_dni: string; conductor_cuit: string | null; total_a_pagar: number }>
    const conPago = new Set<string>()
    for (let i = 0; i < lista.length; i += 200) {
      const { data, error } = await (supabase.from('pagos_conductores') as any)
        .select('referencia_id')
        .eq('tipo_cobro', 'facturacion_semanal')
        .in('referencia_id', lista.slice(i, i + 200).map(f => f.id))
      if (error) return { pasados, errores: [`No se pudieron leer los pagos: ${error.message}`] }
      for (const pg of (data || []) as Array<{ referencia_id: string }>) conPago.add(String(pg.referencia_id))
    }
    const hoy = new Date()
    const { semana: semanaHoy, anio: anioHoy } = semanaISO(hoyART())
    const referencia = `Cierre S${per.semana}/${per.anio}`
    for (const f of lista) {
      if (conPago.has(f.id) || !f.conductor_id) continue
      try {
        const { error: errPago } = await (supabase.from('pagos_conductores') as any).insert({
          conductor_id: f.conductor_id,
          tipo_cobro: 'facturacion_semanal',
          referencia_id: f.id,
          referencia_tabla: 'facturacion_conductores',
          numero_cuota: null,
          monto: 0,
          fecha_pago: hoy.toISOString(),
          referencia,
          semana: semanaHoy,
          anio: anioHoy,
          conductor_nombre: f.conductor_nombre,
          created_by_name: profile?.full_name || 'Sistema',
        })
        if (errPago) throw errPago
        const posteriores = await movimientosPosterioresALaFactura(f.conductor_id, f.id)
        const saldoCrudo = -(Number(f.total_a_pagar) || 0) + posteriores
        const nuevoSaldo = Math.abs(saldoCrudo) < 1 ? 0 : Math.round(saldoCrudo * 100) / 100
        await upsertSaldoConductor({
          conductorId: f.conductor_id,
          conductorNombre: f.conductor_nombre,
          conductorDni: f.conductor_dni,
          conductorCuit: f.conductor_cuit || null,
          nuevoSaldo,
          timestamp: hoy.toISOString(),
          sedeId: sedeActualId || sedeUsuario?.id,
        })
        await insertControlSaldo({
          conductorId: f.conductor_id,
          semana: per.semana,
          anio: per.anio,
          tipoMovimiento: 'cierre_sin_pago',
          montoMovimiento: 0,
          saldoPendiente: nuevoSaldo,
          referencia,
          userName: profile?.full_name,
        })
        pasados++
      } catch (errorCapturado: any) {
        console.error('[Facturación] No se pudo pasar la deuda al saldo:', f.conductor_nombre, errorCapturado)
        errores.push(`${f.conductor_nombre}: ${errorCapturado?.message || 'error desconocido'}`)
      }
    }
    return { pasados, errores }
  }

  // Reabrir período cerrado (solo admin)
  async function reabrirPeriodo() {
    if (!periodo || periodo.estado !== 'cerrado') return

    const result = await Alerta.fire({
      title: 'Reabrir Período',
      html: `
        <p>¿Reabrir el período <strong>Semana ${periodo.semana} - ${periodo.anio}</strong>?</p>
        <p style="color: #f59e0b; margin-top: 10px;">Esto permitirá editar y recalcular el período nuevamente.</p>
      `,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#f59e0b',
      confirmButtonText: 'Sí, reabrir',
      cancelButtonText: 'Cancelar'
    })

    if (!result.isConfirmed) return

    try {
      const { error } = await (supabase
        .from('periodos_facturacion') as any)
        .update({
          estado: 'abierto',
          fecha_cierre: null,
          cerrado_por_name: null
        })
        .eq('id', periodo.id)

      if (error) throw error

      setPeriodo(prev => prev ? {
        ...prev,
        estado: 'abierto' as const,
        fecha_cierre: null,
        cerrado_por_name: null
      } : prev)

      showSuccess('Período Reabierto', `Semana ${periodo.semana}/${periodo.anio} está abierta nuevamente`)
    } catch (error: any) {
      showError('Error', error.message || 'No se pudo reabrir el período')
    }
  }

  // Toggle efectivo Cabify (activar/desactivar)
  async function toggleEfectivoCabify(facturacion: FacturacionConductor) {
    const { cabify_driver_id, cabify_company_id, permiso_efectivo, conductor_nombre } = facturacion
    if (!cabify_driver_id || !cabify_company_id) {
      showError('Error', 'Este conductor no tiene datos de Cabify asociados')
      return
    }

    const nuevaAccion = permiso_efectivo === 'Activado' ? 'desactivar' : 'activar'
    const confirm = await Alerta.fire({
      title: `${nuevaAccion === 'desactivar' ? 'Desactivar' : 'Activar'} efectivo`,
      html: `¿Seguro que deseas <b>${nuevaAccion}</b> el efectivo de <b>${conductor_nombre}</b> en Cabify?`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: nuevaAccion === 'desactivar' ? 'Sí, desactivar' : 'Sí, activar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: nuevaAccion === 'desactivar' ? '#dc2626' : '#16a34a',
    })
    if (!confirm.isConfirmed) return

    try {
      Alerta.fire({ title: `${nuevaAccion === 'desactivar' ? 'Desactivando' : 'Activando'} efectivo...`, allowOutsideClick: false, didOpen: () => Alerta.showLoading() })

      const { data: { session: sesionEfectivo } } = await supabase.auth.getSession()
      const resp = await fetch('/api/cabify-efectivo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${sesionEfectivo?.access_token || ''}` },
        body: JSON.stringify({
          cabify_driver_id,
          cabify_company_id,
          accion: nuevaAccion,
          conductor_dni: facturacion.conductor_dni,
          conductor_nombre: conductor_nombre,
          alquiler: facturacion.subtotal_alquiler,
          garantia: facturacion.subtotal_garantia,
          cobro_app: facturacion.ganancia_cabify || 0,
        }),
      })

      const data = await resp.json()
      if (!resp.ok) throw new Error(data.error || 'Error al cambiar efectivo en Cabify')

      // Actualizar estado local
      const nuevoPermiso = data.enabled ? 'Activado' : 'Desactivado'
      if (modoVistaPrevia) {
        setVistaPreviaData(prev => prev.map(f =>
          f.conductor_id === facturacion.conductor_id ? { ...f, permiso_efectivo: nuevoPermiso as 'Activado' | 'Desactivado' } : f
        ))
      } else {
        setFacturaciones(prev => prev.map(f =>
          f.conductor_id === facturacion.conductor_id ? { ...f, permiso_efectivo: nuevoPermiso as 'Activado' | 'Desactivado' } : f
        ))
      }

      await Alerta.fire({
        icon: 'success',
        title: `Efectivo ${data.enabled ? 'activado' : 'desactivado'}`,
        text: `Se ${data.enabled ? 'activó' : 'desactivó'} el efectivo de ${conductor_nombre}`,
        timer: 2500,
        showConfirmButton: false,
        didOpen: () => { Alerta.hideLoading() },
      })
    } catch (error: any) {
      await Alerta.fire({ icon: 'error', title: 'Error', text: `No se pudo ${nuevaAccion} el efectivo: ${error.message}` })
    }
  }

  // Ver detalle de facturación
  async function verDetalle(facturacion: FacturacionConductor) {
    setLoadingDetalle(true)
    setShowDetalle(true)
    setDetalleFacturacion(facturacion)
    setDetalleSaldoBreakdown(null)
    // Releer los conceptos (IVA y periodo de cada uno): si se editaron en Conceptos de
    // Facturacion con esta pantalla abierta, el detalle los muestra al dia sin recargar.
    void supabase
      .from('conceptos_nomina')
      .select('id, codigo, descripcion, tipo, es_variable, iva_porcentaje, precio_base, precio_final')
      .eq('activo', true)
      .order('codigo')
      .then(({ data }) => { if (data) setConceptosNomina(data as ConceptoNomina[]) })

    // Vista Previa: las líneas son las del recálculo simulado (las mismas que se guardarían)
    const esSimulado = facturacion.id.startsWith('preview-')


    // Modo normal: cargar desde BD
    try {
      // Cargar detalles de la facturación
      const { data: detalles, error } = esSimulado
        ? {
          data: [...(((facturacion as any)._detalles || []) as FacturacionDetalle[])].sort((x, y) =>
            Number(x.es_descuento) - Number(y.es_descuento) || String(x.concepto_codigo).localeCompare(String(y.concepto_codigo))),
          error: null,
        }
        : await supabase
          .from('facturacion_detalle')
          .select('*')
          .eq('facturacion_id', facturacion.id)
          .order('es_descuento')
          .order('concepto_codigo')

      if (error) throw error

      // Enriquecer detalles de penalidades con fecha de registro
      const detallesTyped = (detalles || []) as FacturacionDetalle[]
      const penReferenciaIds = detallesTyped
        .filter(d => d.referencia_id && d.referencia_tipo === 'penalidad')
        .map(d => d.referencia_id!)
      const cuotaReferenciaIds = detallesTyped
        .filter(d => d.referencia_id && d.referencia_tipo === 'penalidad_cuota')
        .map(d => d.referencia_id!)

      // Cargar fechas de penalidades y cuotas en paralelo
      const [penFechasRes, cuotaFechasRes] = await Promise.all([
        penReferenciaIds.length > 0
          ? supabase.from('penalidades').select('id, fecha, created_at').in('id', penReferenciaIds)
          : { data: [] },
        cuotaReferenciaIds.length > 0
          ? supabase.from('penalidades_cuotas').select('id, created_at').in('id', cuotaReferenciaIds)
          : { data: [] },
      ])

      const penFechaMap = new Map(((penFechasRes.data || []) as any[]).map((p: any) => [p.id, p.fecha || p.created_at]))
      const cuotaFechaMap = new Map(((cuotaFechasRes.data || []) as any[]).map((c: any) => [c.id, c.created_at]))

      detallesTyped.forEach(d => {
        if (d.referencia_id && d.referencia_tipo === 'penalidad') {
          d.fecha_referencia = penFechaMap.get(d.referencia_id) || null
        } else if (d.referencia_id && d.referencia_tipo === 'penalidad_cuota') {
          d.fecha_referencia = cuotaFechaMap.get(d.referencia_id) || null
        }
      })

      setDetalleItems(detallesTyped)

      // Cargar pagos registrados para esta facturación
      const { data: pagos } = await (supabase.from('pagos_conductores') as any)
        .select('id, monto, referencia, semana, anio, fecha_pago, tipo_cobro')
        .eq('referencia_id', facturacion.id)
        .eq('tipo_cobro', 'facturacion_semanal')
        .order('fecha_pago', { ascending: false })
      setDetallePagos(pagos || [])

      // Desglose del saldo anterior desde el kardex (control_saldos). Solo es visual:
      // no modifica totales ni la facturación.
      // saldo_anterior se toma del saldo del conductor al momento de recalcular, sin corte
      // por fecha: si el conductor pagó DURANTE la semana facturada, ese pago ya está
      // adentro. Para no mostrarlo como "saldo anterior" se separa:
      //   saldo al cierre de la semana anterior + pagos de esta semana = saldo_anterior.
      try {
        const saldoAnt = facturacion.saldo_anterior || 0
        // Si en esta semana se cobra la cuota 1 de un fraccionamiento de saldo, se muestra
        // de dónde salió: cierre anterior - pagos - deuda fraccionada = saldo anterior.
        const desgloseFrac = await cargarDesgloseFraccionamiento(facturacion.conductor_id, saldoAnt, detallesTyped)
        if (desgloseFrac) {
          setDetalleSaldoBreakdown({
            saldoPrevio: desgloseFrac.saldoCierre,
            pagos: desgloseFrac.pagos,
            resultado: -saldoAnt,
            cierreSemana: desgloseFrac.cierreSemana,
            fraccionamiento: desgloseFrac.fraccionamiento,
          })
        } else {
          const { data: movs } = await (supabase.from('control_saldos') as any)
            .select('tipo_movimiento, saldo_adeudado, saldo_a_favor, saldo_pendiente, monto_movimiento, referencia, created_at, semana, anio')
            .eq('conductor_id', facturacion.conductor_id)
            .order('created_at', { ascending: false })
            .limit(30)
          // El saldo_pendiente del kardex tiene signo invertido respecto a saldo_anterior
          // (a favor = positivo en kardex, negativo en facturación).
          const objetivo = -saldoAnt
          const centavos = (n: number) => Math.round(n * 100)
          const lista = (movs || []) as any[]

          // a) Pagos hechos durante la semana facturada: se muestran aparte del saldo anterior.
          const inicioSemana = new Date(`${format(semanaActual.inicio, 'yyyy-MM-dd')}T00:00:00-03:00`).getTime()
          const separado = separarPagosSemana(saldoAnt, lista, inicioSemana, {
            semana: getISOWeek(semanaActual.inicio),
            anio: getISOWeekYear(semanaActual.inicio),
          })
          if (separado) {
            setDetalleSaldoBreakdown({
              saldoPrevio: separado.saldoCierre,
              pagos: separado.pagos,
              resultado: objetivo,
              cierreSemana: getISOWeek(subWeeks(semanaActual.inicio, 1)),
            })
          } else if (saldoAnt !== 0) {
            // b) Sin pagos en la semana: el pago manual que dejó el saldo (de antes de la semana).
            const tiposManuales = ['pago_manual', 'pago_efectivo', 'ajuste_manual']
            const match = lista.find(m =>
              centavos(m.saldo_pendiente || 0) === centavos(objetivo) &&
              (m.monto_movimiento || 0) > 0 &&
              tiposManuales.includes(m.tipo_movimiento)
            )
            if (match) {
              const pago = match.monto_movimiento || 0
              const resultado = match.saldo_pendiente || 0
              // saldo previo = lo que debía ANTES del pago = pago - resultado.
              // Nota: no se usa match.saldo_adeudado porque en el kardex ese campo es
              // el saldo que quedó DESPUÉS del movimiento (no el previo), lo que hacía
              // que en pagos parciales el desglose no reflejara la resta. pago - resultado
              // reconstruye bien la deuda previa en todos los casos (parcial, exacto, a favor).
              setDetalleSaldoBreakdown({
                saldoPrevio: pago - resultado,
                pagos: [{ monto: pago, ref: match.referencia || 'Pago en efectivo', fecha: match.created_at || null }],
                resultado,
                cierreSemana: null,
              })
            }
          }
        }
      } catch {
        // Si falla la lectura del desglose, se mantiene la vista simple (sin romper el modal).
        setDetalleSaldoBreakdown(null)
      }
    } catch (errorCapturado) {
      console.error('[Facturación] No se pudo cargar el detalle:', errorCapturado)
      showError('Error', 'No se pudo cargar el detalle')
      setShowDetalle(false)
    } finally {
      setLoadingDetalle(false)
    }
  }

  // ==========================================
  // ELIMINAR PAGO REGISTRADO
  // ==========================================
  async function eliminarPago(pagoId: string, monto: number, conductorId: string, facturacionId: string) {
    const confirm = await Alerta.fire({
      title: 'Eliminar Pago',
      html: `<p style="font-size:13px;">Se eliminará el pago de <strong>${formatCurrency(monto)}</strong> y se revertirá el saldo.</p>`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Eliminar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#dc2626',
    })
    if (!confirm.isConfirmed) return

    try {
      // Referencia del pago (para encontrar su abono, no el de otra semana con igual monto)
      const { data: pagoRow } = await (supabase.from('pagos_conductores') as any)
        .select('referencia').eq('id', pagoId).maybeSingle()
      const referenciaPago: string | null = pagoRow?.referencia || null

      // 1. Eliminar el pago
      const { error: errPago } = await (supabase.from('pagos_conductores') as any)
        .delete().eq('id', pagoId)
      if (errPago) throw errPago

      // 2. Revertir saldo (restar el monto del pago) sobre el saldo real de la base
      const nuevoSaldoElim = (await sumarAlSaldoConductor(conductorId, -monto)) ?? -monto

      // 2b. Registrar movimiento en kardex (control_saldos)
      const semanaElim = periodo?.semana || getISOWeek(semanaActual.inicio)
      const anioElim = periodo?.anio || getISOWeekYear(semanaActual.inicio)
      await insertControlSaldo({
        conductorId,
        semana: semanaElim,
        anio: anioElim,
        tipoMovimiento: 'eliminacion_pago',
        montoMovimiento: monto,
        saldoPendiente: nuevoSaldoElim,
        referencia: `Eliminacion pago S${semanaElim}/${anioElim}`,
        userName: profile?.full_name,
      })

      // 3. Eliminar el abono de este pago
      const abonoId = await buscarAbonoDelPago(conductorId, monto, referenciaPago)
      if (abonoId) {
        const { error: errAbono } = await (supabase.from('abonos_conductores') as any).delete().eq('id', abonoId)
        if (errAbono) console.error('No se pudo eliminar el abono del pago:', errAbono)
      }

      // 4. Recalcular estado: verificar si queda algún pago que cubra el total
      const { data: pagosRestantes } = await (supabase.from('pagos_conductores') as any)
        .select('monto').eq('referencia_id', facturacionId).eq('tipo_cobro', 'facturacion_semanal')
      const totalCobrado = (pagosRestantes || []).reduce((s: number, p: { monto: number }) => s + p.monto, 0)
      const { data: factData } = await (supabase.from('facturacion_conductores') as any)
        .select('total_a_pagar').eq('id', facturacionId).single()
      const totalAPagar = Number(factData?.total_a_pagar) || 0

      const nuevoEstado = totalCobrado >= totalAPagar ? 'pagado' : 'cerrado'
      await (supabase.from('facturacion_conductores') as any)
        .update({ estado: nuevoEstado }).eq('id', facturacionId)

      showSuccess('Pago Eliminado', `Se eliminó el pago de ${formatCurrency(monto)}`)
      // Recargar datos
      await cargarFacturacion()
      setShowDetalle(false)
      setDetalleFacturacion(null)
      setDetalleItems([])
      setDetallePagos([])
    } catch (error: any) {
      showError('Error', error.message || 'No se pudo eliminar el pago')
    }
  }

  // ==========================================
  // VER DETALLE DE PENALIDAD (sub-modal)
  // ==========================================
  async function verDetallePenalidad(referenciaId: string, referenciaTipo: string) {
    // Helper: resolver nombre de usuario por ID (usa created_by_name o busca en user_profiles)
    async function resolverNombreUsuario(createdByName: string | null | undefined, createdById: string | null | undefined): Promise<string> {
      if (createdByName) return createdByName
      if (!createdById) return '-'
      const { data: perfil } = await supabase.from('user_profiles').select('full_name, email').eq('id', createdById).single()
      return perfil?.full_name || perfil?.email || '-'
    }

    try {
      if (referenciaTipo === 'penalidad') {
        const { data: pen } = await (supabase.from('penalidades') as any)
          .select('*, tipos_cobro_descuento(nombre, categoria), conductores(nombres, apellidos)')
          .eq('id', referenciaId)
          .single()
        if (!pen) { showError('Error', 'No se encontró la penalidad'); return }

        const creadoPorNombre = await resolverNombreUsuario(pen.created_by_name, pen.created_by)

        // Buscar quién aplicó: buscar en facturacion_detalle → facturacion_conductores → periodos_facturacion
        let aplicadoPorNombre = '-'
        let fechaAplicacionReal = pen.fecha_aplicacion || null
        {
          const { data: detRef } = await (supabase.from('facturacion_detalle') as any)
            .select('facturacion_conductores!inner(periodo_id, periodos_facturacion:periodos_facturacion!inner(cerrado_por_name, fecha_cierre))')
            .eq('referencia_id', pen.id)
            .eq('referencia_tipo', 'penalidad')
            .limit(1)
          const periodoInfo = (detRef as any)?.[0]?.facturacion_conductores?.periodos_facturacion
          if (periodoInfo) {
            aplicadoPorNombre = periodoInfo.cerrado_por_name || '-'
            if (!fechaAplicacionReal && periodoInfo.fecha_cierre) {
              fechaAplicacionReal = periodoInfo.fecha_cierre
            }
          }
        }

        const fechaReg = pen.fecha ? format(parseISO(pen.fecha), 'dd/MM/yyyy') : '-'
        const fechaCreacion = pen.created_at ? formatFechaHora(pen.created_at) : '-'
        const aplicadoSiNo = pen.aplicado ? 'Sí' : 'No'
        const fechaAplicacionStr = fechaAplicacionReal ? formatFechaHora(fechaAplicacionReal) : null
        const tipoNombre = pen.tipos_cobro_descuento?.nombre || 'Sin tipo'
        const categoria = pen.tipos_cobro_descuento?.categoria || '-'
        const conductorNombre = pen.conductores
          ? `${pen.conductores.nombres || ''} ${pen.conductores.apellidos || ''}`.trim()
          : pen.conductor_nombre || '-'

        await Alerta.fire({
          title: 'Detalle de Penalidad',
          html: `
            <div style="text-align:left; font-size:13px; line-height:1.8">
              <div style="display:grid; grid-template-columns:130px 1fr; gap:4px 12px">
                <strong>Conductor:</strong> <span>${conductorNombre}</span>
                <strong>Tipo:</strong> <span>${tipoNombre} <span style="color:#888; font-size:11px">(${categoria})</span></span>
                <strong>Monto:</strong> <span style="font-weight:600; color:#ff0033">${formatCurrency(pen.monto || 0)}</span>
                <strong>Fecha evento:</strong> <span>${fechaReg}</span>
                <strong>Vehículo:</strong> <span>${pen.vehiculo_patente || '-'}</span>
                <strong>Turno:</strong> <span>${pen.turno || '-'}</span>
                ${pen.fraccionado ? `<strong>Fraccionado:</strong> <span>Sí (${pen.cantidad_cuotas || '?'} cuotas)</span>` : ''}
              </div>
              <hr style="margin:10px 0; border:none; border-top:1px solid #e5e7eb">
              <div style="display:grid; grid-template-columns:130px 1fr; gap:4px 12px">
                <strong>Registrado:</strong> <span>${fechaCreacion}</span>
                <strong>Registrado por:</strong> <span>${creadoPorNombre}</span>
                <strong>Aplicado:</strong> <span>${aplicadoSiNo}${fechaAplicacionStr ? ` (${fechaAplicacionStr})` : ''}</span>
                ${pen.aplicado ? `<strong>Aplicado por:</strong> <span>${aplicadoPorNombre}</span>` : ''}
              </div>
              ${pen.observaciones ? `<hr style="margin:10px 0; border:none; border-top:1px solid #e5e7eb"><strong>Observaciones:</strong><div style="margin-top:4px; padding:8px; background:#f9fafb; border-radius:6px; font-size:12px">${pen.observaciones}</div>` : ''}
              ${pen.detalle ? `<div style="margin-top:6px"><strong>Detalle:</strong><div style="margin-top:4px; padding:8px; background:#f9fafb; border-radius:6px; font-size:12px">${pen.detalle}</div></div>` : ''}
              ${pen.nota_administrativa ? `<div style="margin-top:6px"><strong>Nota administrativa:</strong><div style="margin-top:4px; padding:8px; background:#fff3cd; border-radius:6px; font-size:12px">${pen.nota_administrativa}</div></div>` : ''}
            </div>
          `,
          width: 500,
          confirmButtonText: 'Cerrar',
          confirmButtonColor: '#ff0033',
          customClass: { popup: 'fact-modal', title: 'fact-modal-title' }
        })
      } else if (referenciaTipo === 'penalidad_cuota') {
        const { data: cuota } = await (supabase.from('penalidades_cuotas') as any)
          .select('*, penalidad:penalidades(*, tipos_cobro_descuento(nombre, categoria), conductores(nombres, apellidos))')
          .eq('id', referenciaId)
          .single()
        if (!cuota?.penalidad) { showError('Error', 'No se encontró la cuota'); return }
        const pen = cuota.penalidad

        const creadoPorNombre = await resolverNombreUsuario(pen.created_by_name, pen.created_by)

        const fechaReg = pen.fecha ? format(parseISO(pen.fecha), 'dd/MM/yyyy') : '-'
        const fechaCreacion = pen.created_at ? formatFechaHora(pen.created_at) : '-'
        const tipoNombre = pen.tipos_cobro_descuento?.nombre || 'Sin tipo'
        const conductorNombre = pen.conductores
          ? `${pen.conductores.nombres || ''} ${pen.conductores.apellidos || ''}`.trim()
          : pen.conductor_nombre || '-'

        await Alerta.fire({
          title: 'Detalle de Cuota',
          html: `
            <div style="text-align:left; font-size:13px; line-height:1.8">
              <div style="padding:8px 12px; background:rgba(255,0,51,0.05); border-radius:6px; margin-bottom:10px; font-weight:600">
                Cuota ${cuota.numero_cuota} de ${pen.cantidad_cuotas || '?'} — ${formatCurrency(cuota.monto_cuota)}
              </div>
              <div style="display:grid; grid-template-columns:130px 1fr; gap:4px 12px">
                <strong>Conductor:</strong> <span>${conductorNombre}</span>
                <strong>Tipo:</strong> <span>${tipoNombre}</span>
                <strong>Monto total:</strong> <span style="font-weight:600">${formatCurrency(pen.monto || 0)}</span>
                <strong>Fecha evento:</strong> <span>${fechaReg}</span>
                <strong>Registrado:</strong> <span>${fechaCreacion}</span>
                <strong>Registrado por:</strong> <span>${creadoPorNombre}</span>
              </div>
              ${pen.observaciones ? `<hr style="margin:10px 0; border:none; border-top:1px solid #e5e7eb"><strong>Observaciones:</strong><div style="margin-top:4px; padding:8px; background:#f9fafb; border-radius:6px; font-size:12px">${pen.observaciones}</div>` : ''}
            </div>
          `,
          width: 500,
          confirmButtonText: 'Cerrar',
          confirmButtonColor: '#ff0033',
          customClass: { popup: 'fact-modal', title: 'fact-modal-title' }
        })
      }
    } catch (error: any) {
      showError('Error', error.message || 'No se pudo cargar el detalle')
    }
  }

  // ==========================================
  // VER DETALLE GENÉRICO DE ÍTEM DE FACTURACIÓN
  // ==========================================
  /**
   * Cómo se calculó una línea de promoción (desglose guardado en `descripcion` al calcular):
   * datos de la promoción, base día por día, porcentaje, monto y su efecto en el total.
   */
  function htmlCalculoPromocion(item: FacturacionDetalle): string {
    const esc = (t: string) => t.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
    const fecha = (f: string | null | undefined) => (f ? f.slice(0, 10).split('-').reverse().join('/') : '-')
    const pct = (n: number) => `${Math.round(n * 1000) / 10}%`
    const grid = (filas: Array<[string, string]>) => `
      <div style="display:grid; grid-template-columns:150px 1fr; gap:2px 12px; font-size:13px; line-height:1.8">
        ${filas.map(([k, v]) => `<strong>${k}</strong><span>${v}</span>`).join('')}
      </div>`
    const th = (t: string, der = false) =>
      `<th style="padding:5px 8px;font-size:10px;color:#6b7280;text-align:${der ? 'right' : 'left'};border-bottom:1px solid #e5e7eb">${t}</th>`
    const td = (t: string, der = false, extra = '') =>
      `<td style="padding:5px 8px;font-size:12px;border-bottom:1px solid #f3f4f6;text-align:${der ? 'right' : 'left'};${der ? 'font-family:monospace;' : ''}${extra}">${t}</td>`

    const calculo = leerCalculoPromocion(item.descripcion)
    // Licencia B1 no es una promoción: se muestra como "Licencia B1" (no con el código PRM02)
    const esB1 = calculo?.tipo === 'b1'
    const textoB1 = textoLineaB1Informativa(item.concepto_descripcion)
    const cabecera = grid([
      ['Código:', `<span style="font-weight:700;color:#b91c1c">${esc(esB1 ? 'Licencia B1' : item.concepto_codigo)}</span>`],
      ['Concepto:', esc(textoB1 ? textoB1.replace(/^Licencia B1 - /, '') : quitarDiasPromocion(item.concepto_descripcion))],
    ])
    if (!calculo) {
      return `${cabecera}
        <div style="margin-top:12px;padding:10px 12px;border-radius:8px;background:#fffbeb;color:#92400e;font-size:12px">
          Este descuento se calculó antes de que se guardara el desglose. Recalculá la semana para ver de dónde sale el monto.
        </div>`
    }

    const ingreso = calculo.ingreso
      ? `${fecha(calculo.ingreso.fecha)} (${calculo.ingreso.esReingreso ? 'reingreso' : 'primer día trabajado'})`
      : '-'
    // Licencia B1: solo el resumen de la semana (la habilitación se ve en Facturación > Licencia B1).
    // Promociones: lo justo para entender el monto (pedido 2026-11-26): vigencia, ingreso del
    // conductor y la cuenta. El nombre ya está en el concepto y los totales en la factura.
    let html = esB1 ? cabecera : `${cabecera}
      <div style="margin-top:10px">
      ${grid([
        ['Vigencia:', `${fecha(calculo.promocion.desde)} al ${fecha(calculo.promocion.hasta)}`],
        ['Ingreso del conductor:', ingreso],
      ])}
      </div>`
    const resultado = `<strong style="color:#059669">-${formatCurrency(calculo.monto)}</strong>`

    if (calculo.tipo === 'alquiler') {
      const dias = calculo.dias || []
      const base = dias.reduce((sum, d) => sum + d.precio * d.fraccion, 0)
      // Todos los días iguales (mismo concepto, precio y turno completo): una sola cuenta.
      // Si cambian (medio turno, otra tarifa), la tabla día por día.
      const iguales = dias.length > 0 && dias.every(d => d.fraccion === 1 && d.codigo === dias[0].codigo && d.precio === dias[0].precio)
      if (iguales) {
        html += grid([
          ['Cálculo:', `${dias.length} ${dias.length === 1 ? 'día' : 'días'} × ${formatCurrency(dias[0].precio)} = ${formatCurrency(base)} × ${pct(calculo.porcentaje)} = ${resultado}`],
        ])
      } else {
        const filas = dias.map(d => {
          const tarifa = periodoPorCodigo.get(d.codigo)
          const concepto = `${d.codigo} ${MODALIDAD_POR_CODIGO_ALQUILER[d.codigo] || ''}${tarifa ? ` (${tarifa})` : ''}${d.fraccion === 1 ? '' : ` · ${pct(d.fraccion)} del día`}`
          return `<tr>${td(fecha(d.fecha))}${td(esc(concepto))}${td(formatCurrency(d.precio * d.fraccion), true)}${td(`-${formatCurrency(d.descuento)}`, true, 'color:#059669;font-weight:600;')}</tr>`
        }).join('')
        html += `
        <div style="max-height:220px;overflow-y:auto;margin-top:8px">
          <table style="width:100%;border-collapse:collapse">
            <thead><tr>${th('Fecha')}${th('Concepto')}${th('Base', true)}${th(pct(calculo.porcentaje), true)}</tr></thead>
            <tbody>${filas}</tbody>
          </table>
        </div>
        ${grid([['Cálculo:', `${formatCurrency(base)} × ${pct(calculo.porcentaje)} = ${resultado}`]])}`
      }
    } else if (calculo.tipo === 'toshipass') {
      const diasPromo = calculo.diasPromo || 0
      const diasCobrados = calculo.diasCobrados || 0
      // Toda la semana en la promoción: solo el %. Si no, en proporción a los días.
      const proporcional = diasCobrados > 0 && diasPromo !== diasCobrados
      html += grid([
        ['Cálculo:', proporcional
          ? `${formatCurrency(calculo.base || 0)} × ${pct(calculo.porcentaje)} × ${diasPromo} de ${diasCobrados} días = ${resultado}`
          : `${formatCurrency(calculo.base || 0)} × ${pct(calculo.porcentaje)} = ${resultado}`],
      ])
    } else {
      const diasB1 = [...(calculo.diasB1 || [])].sort()
      const pagos = calculo.pagos || []
      const aPagar = diasB1.length * (calculo.pagoDiario || 0)
      const falta = Math.max(0, aPagar - calculo.monto)
      const rangoDias = diasB1.length === 0
        ? '-'
        : diasB1.length === 1
          ? fecha(diasB1[0])
          : `${fecha(diasB1[0]).slice(0, 5)} al ${fecha(diasB1[diasB1.length - 1]).slice(0, 5)}`
      // Un renglón por pago: "25/11 · $ 30.000 · transferencia de Fulano"
      const listaPagos = pagos.map(p => {
        const medio = p.origen === 'manual' ? 'efectivo' : 'transferencia'
        return `<div>${fecha(p.fecha).slice(0, 5)} · ${formatCurrency(p.monto)} · ${medio}${p.pagador ? ` de ${esc(p.pagador)}` : ''}</div>`
      }).join('')
      html += `
        <div style="margin-top:12px">
        ${grid([
          ['Días con B1:', `${diasB1.length} (${rangoDias})`],
          ['A adelantar:', `${diasB1.length} × ${formatCurrency(calculo.pagoDiario || 0)} = ${formatCurrency(aPagar)}`],
          ['Adelantado:', `<strong style="color:#059669">${formatCurrency(calculo.monto)}</strong>`],
          ['Faltó:', falta > 0 ? `<strong style="color:#d97706">${formatCurrency(falta)}</strong>` : '-'],
          ...(pagos.length ? [['Pagos:', listaPagos] as [string, string]] : []),
        ])}
        </div>
        <div style="font-size:11px;color:#6b7280;margin-top:8px">Solo informativo: los pagos B1 entran al saldo como cualquier pago. Esta línea no cambia el total.</div>`
    }

    return html
  }

  async function verDetalleItem(item: FacturacionDetalle) {
    if (item.referencia_tipo === REFERENCIA_PROMOCION) {
      // Pago diario Licencia B1: tabla de pagos con más columnas
      const esPagoB1 = esPagoPromocionB1(item.descripcion)
      await Alerta.fire({
        title: esPagoB1 ? 'Pagos Licencia B1' : 'Detalle de la Promoción',
        html: `<div style="text-align:left">${htmlCalculoPromocion(item)}</div>`,
        width: esPagoB1 ? 820 : 640,
        confirmButtonText: 'Cerrar',
        confirmButtonColor: '#ff0033',
        customClass: { popup: 'fact-modal', title: 'fact-modal-title' }
      })
      return
    }
    const codigo = item.concepto_codigo
    const desc = descripcionSinNumeroCuota(descripcionConPeriodo(item.concepto_descripcion, codigo, periodoPorCodigo), codigo)
    const qty = item.cantidad
    const unitario = item.precio_unitario
    const total = item.total

    // Desglose básico que siempre se muestra. Cantidad y precio unitario solo si hay más de
    // una unidad (alquiler por días, etc.): en ToshiPass, garantía y demás conceptos de una
    // sola unidad no dicen nada. Con IVA, el neto y el IVA como en las filas de la factura.
    const ivaItem = ivaDeLinea(item, ivaPorCodigo)
    // Alquiler: los días y el valor por día van abajo ("Días cobrados" / "Valor por día")
    const codigosAlquilerDetalle = ['P001', 'P002', 'P013', 'P014', 'P015', 'P016', 'P021', 'P022', 'P023', 'P024', 'P025', 'P026']
    const htmlBasico = `
      <div style="display:grid; grid-template-columns:120px 1fr; gap:4px 12px; font-size:13px; line-height:1.8">
        <strong>Código:</strong> <span>${codigo}</span>
        <strong>Concepto:</strong> <span>${desc}</span>
        ${qty !== 1 && !codigosAlquilerDetalle.includes(codigo) ? `<strong>Cantidad:</strong> <span>${qty}</span>
        <strong>Precio unit.:</strong> <span>${formatCurrency(unitario)}</span>` : ''}
        ${ivaItem.porcentaje > 0 ? `<strong>Neto:</strong> <span>${formatCurrency(montoNeto(item, ivaPorCodigo))}</span>
        <strong>IVA ${ivaItem.porcentaje}%:</strong> <span>${formatCurrency(ivaItem.monto)}</span>` : ''}
        <strong>Total:</strong> <span style="font-weight:700; color:#ff0033">${formatCurrency(total)}</span>
      </div>
    `

    let htmlExtra = ''
    let titleExtra = 'Detalle del Concepto'

    try {
      // P003 - Garantía: buscar progreso de cuotas
      if (codigo === 'P003' && detalleFacturacion) {
        titleExtra = 'Detalle de Garantía'
        const { data: garantia } = await (supabase.from('garantias') as any)
          .select('monto_total, monto_pagado, cantidad_cuotas, monto_cuota, estado, created_at')
          .eq('conductor_id', detalleFacturacion.conductor_id)
          .order('created_at', { ascending: false })
          .limit(1)
          .single()
        if (garantia) {
          const pagado = garantia.monto_pagado || 0
          const totalG = garantia.monto_total || 0
          const pct = totalG > 0 ? Math.round((pagado / totalG) * 100) : 0
          const estado = garantia.estado === 'completada' ? '<span style="color:#10b981;font-weight:600">Completada</span>' : '<span style="color:#f59e0b;font-weight:600">En curso</span>'
          htmlExtra = `
            <hr style="margin:10px 0; border:none; border-top:1px solid #e5e7eb">
            <div style="display:grid; grid-template-columns:120px 1fr; gap:4px 12px; font-size:13px; line-height:1.8">
              <strong>Monto total:</strong> <span>${formatCurrency(totalG)}</span>
              <strong>Pagado:</strong> <span>${formatCurrency(pagado)} (${pct}%)</span>
              <strong>Cuotas:</strong> <span>${garantia.cantidad_cuotas || '-'} x ${formatCurrency(garantia.monto_cuota || 0)}</span>
              <strong>Estado:</strong> ${estado}
            </div>
            <div style="margin-top:8px; height:8px; background:#e5e7eb; border-radius:4px; overflow:hidden">
              <div style="width:${pct}%; height:100%; background:${pct >= 100 ? '#10b981' : '#7C3AED'}; border-radius:4px"></div>
            </div>
          `
        }
      }

      // P005 - Peajes: mostrar detalle de peajes individuales
      if (codigo === 'P005' && detalleFacturacion) {
        titleExtra = 'Detalle de Peajes'
        const peajesDetalle = detalleFacturacion.peajes_detalle
        if (peajesDetalle && peajesDetalle.length > 0) {
          const rows = [...peajesDetalle].sort((a, b) => (a.fecha || '').localeCompare(b.fecha || '')).map(p => {
            const fecha = p.fecha ? formatFecha(p.fecha) : '-'
            return `<tr><td style="padding:4px 8px;font-size:12px;border-bottom:1px solid #e5e7eb">${fecha}</td><td style="padding:4px 8px;font-size:12px;border-bottom:1px solid #e5e7eb;text-align:right;font-family:monospace;font-weight:600">${formatCurrency(p.monto)}</td></tr>`
          }).join('')
          htmlExtra = `
            <hr style="margin:10px 0; border:none; border-top:1px solid #e5e7eb">
            <div style="font-size:11px;font-weight:600;color:#666;margin-bottom:6px">${peajesDetalle.length} peaje${peajesDetalle.length > 1 ? 's' : ''} (semana anterior)</div>
            <div style="max-height:200px;overflow-y:auto">
              <table style="width:100%;border-collapse:collapse">
                <thead><tr style="background:#f9fafb"><th style="padding:4px 8px;font-size:10px;text-align:left;color:#666">Fecha</th><th style="padding:4px 8px;font-size:10px;text-align:right;color:#666">Monto</th></tr></thead>
                <tbody>${rows}</tbody>
              </table>
            </div>
          `
        }
      }

      // P001/P002/P013 - Alquiler: mostrar desglose por días
      if (['P001', 'P002', 'P013', 'P014', 'P015', 'P016', 'P021', 'P022', 'P023', 'P024', 'P025', 'P026'].includes(codigo) && detalleFacturacion) {
        titleExtra = 'Detalle de Alquiler'
        const tipoLabel = MODALIDAD_POR_CODIGO_ALQUILER[codigo] || 'A Cargo'
        const periodoTarifa = periodoPorCodigo.get(codigo)
        htmlExtra = `
          <hr style="margin:10px 0; border:none; border-top:1px solid #e5e7eb">
          <div style="display:grid; grid-template-columns:120px 1fr; gap:4px 12px; font-size:13px; line-height:1.8">
            <strong>Modalidad:</strong> <span>${tipoLabel}</span>
            ${periodoTarifa ? `<strong>Tarifa:</strong> <span>${periodoTarifa}</span>` : ''}
            <strong>Días cobrados:</strong> <span>${qty} de 7</span>
            <strong>Valor por día:</strong> <span>${formatCurrency(unitario)}</span>
          </div>
        `
      }

      // P006 - Exceso KM
      if (codigo === 'P006') {
        titleExtra = 'Detalle de Exceso de KM'
      }

      // P004 - Tickets a favor
      if (codigo === 'P004' && item.referencia_id) {
        titleExtra = 'Detalle de Ticket a Favor'
        const { data: ticket } = await (supabase.from('tickets_favor') as any)
          .select('monto, descripcion, estado, created_at, tipo')
          .eq('id', item.referencia_id)
          .single()
        if (ticket) {
          htmlExtra = `
            <hr style="margin:10px 0; border:none; border-top:1px solid #e5e7eb">
            <div style="display:grid; grid-template-columns:120px 1fr; gap:4px 12px; font-size:13px; line-height:1.8">
              <strong>Tipo:</strong> <span>${ticket.tipo || '-'}</span>
              <strong>Descripción:</strong> <span>${ticket.descripcion || '-'}</span>
              <strong>Monto:</strong> <span style="color:#059669;font-weight:600">${formatCurrency(ticket.monto || 0)}</span>
              <strong>Estado:</strong> <span>${ticket.estado || '-'}</span>
              ${ticket.created_at ? `<strong>Creado:</strong> <span>${formatFechaHora(ticket.created_at)}</span>` : ''}
            </div>
          `
        }
      }
    } catch {
      // Si falla la consulta extra, solo mostrar el básico
    }

    await Alerta.fire({
      title: titleExtra,
      html: `<div style="text-align:left">${htmlBasico}${htmlExtra}</div>`,
      width: 480,
      confirmButtonText: 'Cerrar',
      confirmButtonColor: '#ff0033',
      customClass: { popup: 'fact-modal', title: 'fact-modal-title' }
    })
  }

  // ==========================================
  // VER DETALLE DE MULTAS DE TRÁNSITO
  // ==========================================
  async function verDetalleMultas(patente: string, fechaInicio: string, fechaFin: string) {
    try {
      const { data: multas, error } = await (supabase.from('multas_historico') as any)
        .select('importe, fecha_infraccion, lugar, detalle')
        .eq('patente', patente)
        .gte('fecha_infraccion', fechaInicio)
        .lte('fecha_infraccion', fechaFin + 'T23:59:59')
        .order('fecha_infraccion', { ascending: true })

      if (error) throw error
      if (!multas || multas.length === 0) {
        Alerta.fire('Sin multas', `No se encontraron multas para ${patente} en el período`, 'info')
        return
      }

      const rows = multas.map((m: any) => {
        const fecha = m.fecha_infraccion ? formatFechaHora(m.fecha_infraccion) : '-'
        const monto = parseImporteMulta(typeof m.importe === 'string' ? m.importe : String(m.importe || 0))
        return `
          <tr>
            <td style="padding:4px 8px; font-size:12px; border-bottom:1px solid #e5e7eb">${fecha}</td>
            <td style="padding:4px 8px; font-size:12px; border-bottom:1px solid #e5e7eb; font-weight:600; font-family:monospace; text-align:right">${formatCurrency(monto)}</td>
            <td style="padding:4px 8px; font-size:12px; border-bottom:1px solid #e5e7eb">${m.lugar || '-'}</td>
            <td style="padding:4px 8px; font-size:11px; border-bottom:1px solid #e5e7eb; color:#666; max-width:180px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap">${m.detalle || '-'}</td>
          </tr>`
      }).join('')

      const totalMonto = multas.reduce((sum: number, m: any) => {
        return sum + parseImporteMulta(typeof m.importe === 'string' ? m.importe : String(m.importe || 0))
      }, 0)

      await Alerta.fire({
        title: 'Multas de Tránsito',
        html: `
          <div style="text-align:left; font-size:13px">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; padding:8px 12px; background:rgba(255,0,51,0.05); border-radius:6px">
              <span><strong>Patente:</strong> ${patente}</span>
              <span><strong>${multas.length}</strong> multa${multas.length > 1 ? 's' : ''} — <strong style="color:#ff0033">${formatCurrency(totalMonto)}</strong></span>
            </div>
            <div style="max-height:300px; overflow-y:auto">
              <table style="width:100%; border-collapse:collapse">
                <thead>
                  <tr style="background:#f9fafb">
                    <th style="padding:6px 8px; font-size:10px; text-transform:uppercase; text-align:left; color:#666">Fecha</th>
                    <th style="padding:6px 8px; font-size:10px; text-transform:uppercase; text-align:right; color:#666">Monto</th>
                    <th style="padding:6px 8px; font-size:10px; text-transform:uppercase; text-align:left; color:#666">Lugar</th>
                    <th style="padding:6px 8px; font-size:10px; text-transform:uppercase; text-align:left; color:#666">Detalle</th>
                  </tr>
                </thead>
                <tbody>${rows}</tbody>
              </table>
            </div>
          </div>
        `,
        width: 650,
        confirmButtonText: 'Cerrar',
        confirmButtonColor: '#ff0033',
        customClass: { popup: 'fact-modal', title: 'fact-modal-title' }
      })
    } catch (error: any) {
      showError('Error', error.message || 'No se pudo cargar las multas')
    }
  }

  // ==========================================
  // EDITAR MONTO DE PAGO REGISTRADO
  // ==========================================
  async function editarMontoPago(pagoId: string, montoActual: number, conductorId: string, facturacionId: string) {
    const { value: nuevoMonto } = await Alerta.fire({
      title: 'Editar Monto',
      input: 'number',
      inputValue: montoActual,
      inputLabel: `Monto actual: ${formatCurrency(montoActual)}`,
      inputAttributes: { step: '0.01', min: '0.01' },
      showCancelButton: true,
      confirmButtonText: 'Guardar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#7C3AED',
      preConfirm: (val) => {
        if (!val || parseFloat(val) <= 0) {
          Alerta.showValidationMessage('Ingrese un monto válido')
          return false
        }
        return parseFloat(val)
      }
    })
    if (!nuevoMonto) return

    const diferencia = nuevoMonto - montoActual

    try {
      const { data: pagoRow } = await (supabase.from('pagos_conductores') as any)
        .select('referencia').eq('id', pagoId).maybeSingle()
      const referenciaPago: string | null = pagoRow?.referencia || null

      // 1. Actualizar monto del pago
      const { error: errPago } = await (supabase.from('pagos_conductores') as any)
        .update({ monto: nuevoMonto }).eq('id', pagoId)
      if (errPago) throw errPago

      // 2. Ajustar saldo (sumar la diferencia) sobre el saldo real de la base
      const nuevoSaldoEdit = (await sumarAlSaldoConductor(conductorId, diferencia)) ?? diferencia

      // 2b. Registrar movimiento en kardex (control_saldos)
      const semanaEdit = periodo?.semana || getISOWeek(semanaActual.inicio)
      const anioEdit = periodo?.anio || getISOWeekYear(semanaActual.inicio)
      await insertControlSaldo({
        conductorId,
        semana: semanaEdit,
        anio: anioEdit,
        tipoMovimiento: 'edicion_pago',
        montoMovimiento: diferencia,
        saldoPendiente: nuevoSaldoEdit,
        referencia: `Edicion pago S${semanaEdit}/${anioEdit} (${formatCurrency(montoActual)} -> ${formatCurrency(nuevoMonto)})`,
        userName: profile?.full_name,
      })

      // 3. Actualizar el abono de este pago
      const abonoId = await buscarAbonoDelPago(conductorId, montoActual, referenciaPago)
      if (abonoId) {
        const { error: errAbono } = await (supabase.from('abonos_conductores') as any)
          .update({ monto: nuevoMonto }).eq('id', abonoId)
        if (errAbono) console.error('No se pudo actualizar el abono del pago:', errAbono)
      }

      // 4. Recalcular estado
      const { data: pagosRestantes } = await (supabase.from('pagos_conductores') as any)
        .select('monto').eq('referencia_id', facturacionId).eq('tipo_cobro', 'facturacion_semanal')
      const totalCobrado = (pagosRestantes || []).reduce((s: number, p: { monto: number }) => s + p.monto, 0)
      const { data: factData } = await (supabase.from('facturacion_conductores') as any)
        .select('total_a_pagar').eq('id', facturacionId).single()
      const totalAPagar = Number(factData?.total_a_pagar) || 0

      const nuevoEstado = totalCobrado >= totalAPagar ? 'pagado' : 'cerrado'
      await (supabase.from('facturacion_conductores') as any)
        .update({ estado: nuevoEstado }).eq('id', facturacionId)

      showSuccess('Pago Editado', `Monto actualizado a ${formatCurrency(nuevoMonto)}`)
      await cargarFacturacion()
      setShowDetalle(false)
      setDetalleFacturacion(null)
      setDetalleItems([])
      setDetallePagos([])
    } catch (error: any) {
      showError('Error', error.message || 'No se pudo editar el pago')
    }
  }

  // ==========================================
  // REGISTRAR PAGO DE FACTURACIÓN SEMANAL
  // ==========================================
  async function registrarPagoFacturacion(facturacion: FacturacionConductor) {
    const semanaNum = periodo?.semana || getISOWeek(semanaActual.inicio)
    const anioNum = periodo?.anio || getISOWeekYear(semanaActual.inicio)

    const { semana: semanaHoy, anio: anioHoy } = semanaISO(hoyART())

    // Cargar conceptos individuales de facturacion_detalle
    const { data: detalles } = await supabase
      .from('facturacion_detalle')
      .select('*')
      .eq('facturacion_id', facturacion.id)
      .order('es_descuento')
      .order('concepto_codigo')

    // Labels para códigos de concepto
    const conceptoLabels: Record<string, string> = {
      'P001': 'Alquiler a Cargo', 'P002': 'Alquiler Turno', 'P003': 'Cuota de Garantía',
      'P004': 'Tickets/Descuentos', 'P005': 'Peajes', 'P006': 'Exceso KM',
      'P007': 'Penalidades', 'P008': 'Multas de Tránsito', 'P009': 'Mora', 'P010': 'Plan de Pagos',
      'P013': 'Alquiler NOCTURNO', 'P014': 'Alquiler TURNO s/GNC', 'P015': 'Alquiler NOCTURNO s/GNC', 'P016': 'Alquiler CARGO s/GNC',
    }

    const formatDesc = (codigo: string, desc: string) => {
      // Línea informativa de Licencia B1: "Licencia B1 - Pago diario: ..."
      const textoB1 = textoLineaB1Informativa(desc)
      if (textoB1) return textoB1
      const label = conceptoLabels[codigo]
      if (!label) return desc
      if (desc.includes('Alquiler') || desc.includes('Garantía') || desc.includes('Peaje') ||
          desc.includes('Ticket') || desc.includes('Exceso') || desc.includes('Penalidad') ||
          desc.includes('Multa') || desc.includes('Mora') || desc.includes('Cuota') ||
          desc.includes('Comisión') || desc.includes('Descuento')) return desc
      return desc ? `${label} (${desc})` : label
    }

    // Construir HTML de conceptos con checkboxes
    const cargos = (detalles || []).filter((d: { es_descuento: boolean }) => !d.es_descuento)
    const descuentos = (detalles || []).filter((d: { es_descuento: boolean }) => d.es_descuento)

    // Estilo base para indicadores
    const indStyle = 'width:18px;height:18px;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;font-size:11px;font-weight:bold;flex-shrink:0;'

    let conceptosHtml = ''
    for (const det of cargos) {
      const d = det as { id: string; concepto_codigo: string; concepto_descripcion: string; total: number; es_descuento: boolean }
      conceptosHtml += `
        <div class="pago-row" data-monto="${d.total}" data-type="cargo" style="display:flex;align-items:center;gap:8px;padding:4px 0;">
          <span class="pago-ind" style="${indStyle}background:#16a34a;color:white;">✓</span>
          <span style="flex:1;font-size:12px;">${formatDesc(d.concepto_codigo, d.concepto_descripcion)}</span>
          <span style="font-size:12px;font-weight:600;">${formatCurrency(d.total)}</span>
        </div>`
    }
    for (const det of descuentos) {
      const d = det as { id: string; concepto_codigo: string; concepto_descripcion: string; total: number; es_descuento: boolean }
      conceptosHtml += `
        <div class="pago-row" data-monto="${d.total}" data-type="descuento" style="display:flex;align-items:center;gap:8px;padding:4px 0;">
          <span class="pago-ind" style="${indStyle}background:#16a34a;color:white;">✓</span>
          <span style="flex:1;font-size:12px;color:#16a34a;">${formatDesc(d.concepto_codigo, d.concepto_descripcion)}</span>
          <span style="font-size:12px;font-weight:600;color:#16a34a;">-${formatCurrency(d.total)}</span>
        </div>`
    }

    // Saldo anterior y mora: NO se muestran en facturación (se manejan en tab Saldos)
    const saldoHtml = ''
    const moraHtml = ''

    const totalAbsoluto = Number(facturacion.total_a_pagar) || 0
    const yaCobrado = facturacion.monto_cobrado || 0
    const montoPendiente = Math.max(0, totalAbsoluto - yaCobrado)

    let semanaOptionsHtml = ''
    for (let s = 1; s <= semanasDelAnio(anioHoy); s++) {
      const selected = s === semanaHoy ? 'selected' : ''
      semanaOptionsHtml += `<option value="${s}" ${selected}>${s}</option>`
    }

    const { value: formValues } = await Alerta.fire({
      title: '<span style="font-size: 16px; font-weight: 600;">Registrar Pago Semanal</span>',
      html: `
        <div style="text-align: left; font-size: 13px;">
          <div style="background: #F3F4F6; padding: 10px 12px; border-radius: 6px; margin-bottom: 12px;">
            <div style="font-weight: 600; color: #111827;">${facturacion.conductor_nombre}</div>
            <div style="display: flex; gap: 12px; margin-top: 4px;">
              <span style="color: #6B7280; font-size: 12px;">DNI: <strong style="color: #374151;">${facturacion.conductor_dni || '-'}</strong></span>
              <span style="color: #6B7280; font-size: 12px;">Semana: <strong style="color: #374151;">S${semanaNum}/${anioNum}</strong></span>
            </div>
          </div>
          <div style="margin-bottom: 12px;">
            <label style="font-size: 12px; font-weight: 600; color: #374151; display: block; margin-bottom: 6px;">Detalle de conceptos:</label>
            <div id="swal-conceptos" style="padding: 6px 8px; background: white; border-radius: 4px; border: 1px solid #E5E7EB; max-height: 200px; overflow-y: auto;">
              ${conceptosHtml}
              ${moraHtml}
              ${saldoHtml}
            </div>
            <div style="display: flex; justify-content: space-between; font-weight: 700; font-size: 13px; margin-top: 6px; padding: 6px 8px; background: #F3F4F6; border-radius: 4px;">
               <span>TOTAL:</span>
               <span>${formatCurrency(totalAbsoluto)}</span>
            </div>
            ${yaCobrado > 0 ? `
            <div style="display: flex; justify-content: space-between; font-size: 12px; margin-top: 4px; padding: 6px 8px; background: #F0FDF4; border-radius: 4px; border: 1px solid #BBF7D0;">
              <span style="color: #166534; font-weight: 600;">Ya cobrado:</span>
              <span style="color: #16a34a; font-weight: 700;">${formatCurrency(yaCobrado)}</span>
            </div>
            <div style="display: flex; justify-content: space-between; font-size: 12px; margin-top: 4px; padding: 6px 8px; background: #FEF2F2; border-radius: 4px; border: 1px solid #FECACA;">
              <span style="color: #991B1B; font-weight: 600;">Resta cobrar:</span>
              <span style="color: #dc2626; font-weight: 700;">${formatCurrency(montoPendiente)}</span>
            </div>` : ''}
           </div>
           <div style="margin-bottom: 12px;">
             <label style="display: block; font-size: 12px; color: #374151; margin-bottom: 4px;">Monto a pagar:</label>
             <input id="swal-monto" type="number" class="swal2-input" style="font-size: 14px; margin: 0; width: 100%;" value="${montoPendiente.toFixed(2)}">
          </div>
          <div id="swal-saldo-pendiente-row" style="display: none; padding: 6px 8px; background: #FEF2F2; border-radius: 4px; margin-bottom: 12px; border: 1px solid #FECACA;">
            <div style="display: flex; justify-content: space-between; font-weight: 600; font-size: 12px;">
              <span style="color: #991B1B;">Saldo pendiente (se genera como deuda):</span>
              <span id="swal-saldo-pendiente" style="color: #dc2626;">$0</span>
            </div>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px;">
            <div>
              <label style="display: block; font-size: 12px; color: #374151; margin-bottom: 4px;">Semana pago:</label>
              <select id="swal-semana" class="swal2-select" style="width: 100%; font-size: 14px;">
                ${semanaOptionsHtml}
              </select>
            </div>
            <div>
              <label style="display: block; font-size: 12px; color: #374151; margin-bottom: 4px;">Año:</label>
              <select id="swal-anio" class="swal2-select" style="width: 100%; font-size: 14px;">
                <option value="2025">2025</option>
                <option value="${anioHoy}" selected>${anioHoy}</option>
              </select>
            </div>
          </div>
          <div>
            <label style="display: block; font-size: 12px; color: #374151; margin-bottom: 4px;">Referencia (opcional):</label>
            <input id="swal-ref" type="text" class="swal2-input" style="font-size: 14px; margin: 0; width: 100%;" placeholder="Ej: Transferencia, Efectivo, Recibo #123">
          </div>
        </div>
      `,
      focusConfirm: false,
      showCancelButton: true,
      confirmButtonText: 'Registrar Pago',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#16a34a',
      width: 480,
      didOpen: () => {
        const montoInput = document.getElementById('swal-monto') as HTMLInputElement
        const saldoRow = document.getElementById('swal-saldo-pendiente-row') as HTMLElement
        const saldoEl = document.getElementById('swal-saldo-pendiente') as HTMLElement
        const totalFull = montoPendiente

        const updateIndicators = () => {
          const montoVal = parseFloat(montoInput?.value) || 0
          let restante = montoVal
          const rows = document.querySelectorAll('.pago-row') as NodeListOf<HTMLElement>

          rows.forEach(row => {
            const amount = parseFloat(row.dataset.monto || '0')
            const type = row.dataset.type
            const ind = row.querySelector('.pago-ind') as HTMLElement
            if (!ind) return

            if (type === 'descuento') {
              ind.textContent = '✓'
              ind.style.background = '#16a34a'
              ind.style.color = 'white'
              restante += amount
              return
            }

            if (restante >= amount) {
              ind.textContent = '✓'
              ind.style.background = '#16a34a'
              ind.style.color = 'white'
              restante -= amount
            } else if (restante > 0) {
              ind.textContent = '—'
              ind.style.background = '#f59e0b'
              ind.style.color = 'white'
              restante = 0
            } else {
              ind.textContent = '✗'
              ind.style.background = '#e5e7eb'
              ind.style.color = '#9ca3af'
            }
          })

          const pendiente = totalFull - montoVal
          if (pendiente > 0) {
            saldoRow.style.display = 'block'
            saldoEl.textContent = formatCurrency(pendiente)
          } else {
            saldoRow.style.display = 'none'
          }
        }

        montoInput?.addEventListener('input', updateIndicators)
        updateIndicators()
      },
      preConfirm: () => {
        const semana = parseInt((document.getElementById('swal-semana') as HTMLSelectElement).value)
        const anio = parseInt((document.getElementById('swal-anio') as HTMLSelectElement).value)
        const monto = (document.getElementById('swal-monto') as HTMLInputElement).value
        const referencia = (document.getElementById('swal-ref') as HTMLInputElement).value
        if (!monto || parseFloat(monto) <= 0) {
          Alerta.showValidationMessage('Ingrese un monto válido')
          return false
        }
        return { monto: parseFloat(monto), referencia, semana, anio }
      }
    })

    if (!formValues) return

    try {
      // 1. Registrar pago en pagos_conductores
      const { error: errorPago } = await (supabase.from('pagos_conductores') as any)
        .insert({
          conductor_id: facturacion.conductor_id,
          tipo_cobro: 'facturacion_semanal',
          referencia_id: facturacion.id,
          referencia_tabla: 'facturacion_conductores',
          numero_cuota: null,
          monto: formValues.monto,
          fecha_pago: new Date().toISOString(),
          referencia: formValues.referencia || null,
          semana: formValues.semana,
          anio: formValues.anio,
          conductor_nombre: facturacion.conductor_nombre,
          created_by_name: profile?.full_name || 'Sistema'
        })

      if (errorPago) throw errorPago

      // 2. Actualizar saldo_actual en saldos_conductores
      // total_a_pagar ya incluye el saldo anterior, así que el nuevo saldo
      // es simplemente lo que queda sin pagar (negativo = deuda, 0 = saldado)
      const pendienteAntesPago = totalAbsoluto - yaCobrado
      // + pagos en efectivo, ajustes, etc. cargados después del cálculo de la factura (no se pierden)
      const posterioresManual = await movimientosPosterioresALaFactura(facturacion.conductor_id, facturacion.id)
      const saldoCrudoManual = -(pendienteAntesPago - formValues.monto) + posterioresManual
      const nuevoSaldo = Math.abs(saldoCrudoManual) < 1 ? 0 : saldoCrudoManual

      await upsertSaldoConductor({
        conductorId: facturacion.conductor_id,
        conductorNombre: facturacion.conductor_nombre,
        conductorDni: facturacion.conductor_dni,
        conductorCuit: facturacion.conductor_cuit || null,
        nuevoSaldo,
        timestamp: new Date().toISOString(),
        sedeId: sedeActualId || sedeUsuario?.id,
      })

      // 2b. Registrar movimiento en kardex (control_saldos)
      await insertControlSaldo({
        conductorId: facturacion.conductor_id,
        semana: semanaNum,
        anio: anioNum,
        tipoMovimiento: 'pago',
        montoMovimiento: formValues.monto,
        saldoPendiente: nuevoSaldo,
        referencia: `Pago facturacion S${semanaNum}/${anioNum}`,
        userName: profile?.full_name,
      })

      // 3. Registrar en abonos_conductores como audit trail
      await (supabase.from('abonos_conductores') as any).insert({
        conductor_id: facturacion.conductor_id,
        tipo: 'abono',
        monto: formValues.monto,
        concepto: `Pago facturación S${semanaNum}/${anioNum}`,
        referencia: formValues.referencia || null,
        semana: formValues.semana,
        anio: formValues.anio,
        fecha_abono: new Date().toISOString()
      })

      // 4. Si el total cobrado (previo + este pago) cubre el total, marcar como pagada
      if ((yaCobrado + formValues.monto) >= totalAbsoluto && !facturacion.id.startsWith('preview-')) {
        await (supabase.from('facturacion_conductores') as any)
          .update({ estado: 'pagado' })
          .eq('id', facturacion.id)
      }

      // 5. Registrar pagos individuales para cobros_fraccionados y penalidades_cuotas
      // Recorrer conceptos en orden y marcar como pagados los que cubre el monto
      const todosDetalles = detalles || []
      let restantePago = formValues.monto
      for (const det of todosDetalles) {
        const d = det as { referencia_id: string | null; referencia_tipo: string | null; total: number; es_descuento: boolean; concepto_descripcion: string }
        if (!d.referencia_id) continue
        if (d.referencia_tipo !== 'cobro_fraccionado' && d.referencia_tipo !== 'penalidad_cuota') continue

        if (d.es_descuento) {
          restantePago += d.total
          continue
        }

        if (restantePago >= d.total) {
          restantePago -= d.total
          const tipoCobro = d.referencia_tipo === 'cobro_fraccionado' ? 'cobro_fraccionado' : 'penalidad_cuota'
          const refTabla = d.referencia_tipo === 'cobro_fraccionado' ? 'cobros_fraccionados' : 'penalidades_cuotas'

          // Registrar pago individual
          await (supabase.from('pagos_conductores') as any)
            .insert({
              conductor_id: facturacion.conductor_id,
              tipo_cobro: tipoCobro,
              referencia_id: d.referencia_id,
              referencia_tabla: refTabla,
              numero_cuota: null,
              monto: d.total,
              fecha_pago: new Date().toISOString(),
              referencia: `Pago via facturación S${semanaNum}/${anioNum}`,
              semana: formValues.semana,
              anio: formValues.anio,
              conductor_nombre: facturacion.conductor_nombre
            })

          // Marcar como aplicado en la tabla origen
          await (supabase.from(refTabla) as any)
            .update({ aplicado: true })
            .eq('id', d.referencia_id)
        } else {
          break
        }
      }

      showSuccess('Pago Registrado', `${facturacion.conductor_nombre} - ${formatCurrency(formValues.monto)}`)

      // Recargar datos para reflejar el pago en la tabla principal
      await cargarFacturacion()
      // Cerrar modal de detalle si está abierto
      setShowDetalle(false)
      setDetalleFacturacion(null)
      setDetalleItems([])
    } catch (error: any) {
      showError('Error', error.message || 'No se pudo registrar el pago')
    }
  }

  // ==========================================
  // CARGAR PAGOS CABIFY DESDE EXCEL
  // ==========================================
  async function handleCabifyFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const XLSX = await import('xlsx')
    const file = e.target.files?.[0]
    if (!file) return
    // Reset input para poder subir el mismo archivo de nuevo
    e.target.value = ''

    setLoadingCabifyPagos(true)
    try {
      const arrayBuffer = await file.arrayBuffer()
      const workbook = XLSX.read(arrayBuffer, { type: 'array' })

      // Buscar la hoja que coincida con la semana actual del período
      const semBuscar = periodo?.semana || getISOWeek(semanaActual.inicio)
      let sheetName = workbook.SheetNames[0]
      // 1) Buscar por nombre de hoja que contenga "semana X"
      const hojaMatch = workbook.SheetNames.find((n: string) =>
        n.toLowerCase().includes(`semana ${semBuscar}`) || n.toLowerCase().includes(`semana${semBuscar}`)
      )
      if (hojaMatch) {
        sheetName = hojaMatch
      } else {
        // 2) Buscar hoja cuya col B (semana) tenga el número de semana buscado
        for (const sn of workbook.SheetNames) {
          const tempRows = XLSX.utils.sheet_to_json<any[]>(workbook.Sheets[sn], { header: 1, defval: '' })
          if (tempRows.length > 1 && Number(tempRows[1][1]) === semBuscar) {
            sheetName = sn
            break
          }
        }
      }

      const sheet = workbook.Sheets[sheetName]
      // Leer como array de arrays (raw) para acceder por índice de columna
      const rows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, defval: '' })

      // ─────────────────────────────────────────────────────────────────────
      // VALIDACIÓN DE ESTRUCTURA DEL ARCHIVO (formato Cabify)
      // Validación por contenido: la columna DNI (H) debe tener DNIs reales.
      // Si no, el archivo no es del formato Cabify y se aborta.
      // ─────────────────────────────────────────────────────────────────────
      const COL_DNI_IDX = 7        // Col H
      const COL_IMPORTE_CONTRATO_IDX = 8  // Col I
      const COL_DESCONTAR_IDX = 16 // Col Q

      if (rows.length === 0) {
        await Alerta.fire({
          icon: 'error',
          title: 'Archivo vacío',
          html: `<div style="text-align:left;font-size:13px;">La hoja <strong>${sheetName}</strong> no contiene filas. Verificá que el archivo sea el correcto.</div>`,
          confirmButtonText: 'Entendido',
        })
        return
      }

      // ─────────────────────────────────────────────────────────────────────
      // VALIDACIÓN ESTRICTA DEL HEADER (estructura del archivo Cabify)
      // El archivo debe tener exactamente estas 19 columnas (A–S) en este orden.
      // Comparación tolerante: ignora mayúsculas/minúsculas, acentos y espacios extras.
      // Se permiten columnas adicionales después de la S (no se rechazan).
      // ─────────────────────────────────────────────────────────────────────
      const HEADER_ESPERADO: string[] = [
        'Año',                                      // A
        'Semana Fact.',                             // B
        'Fecha Inicial',                            // C
        'Fecha Final',                              // D
        'Conductor',                                // E
        'Email',                                    // F
        'Patente',                                  // G
        'DNI',                                      // H
        'Importe Contrato',                         // I
        'EXCEDENTES',                               // J
        '#DO',                                      // K
        'Horas de conexion',                        // L
        'Importe Generado',                         // M
        'Importe Generado (con bonos)',             // N
        'Generado efectivo',                        // O
        'Disponible para descontar',                // P
        'Importe Descontado / Total a Pagar',       // Q
        'Saldo Adeudado',                           // R
        'Fecha de pago',                            // S
      ]
      const normalizarHeader = (s: any): string =>
        String(s ?? '')
          .normalize('NFD').replace(/\p{Diacritic}/gu, '')
          .toLowerCase()
          .replace(/\s+/g, ' ')
          .trim()
      const headerActual = (rows[0] || []).slice(0, HEADER_ESPERADO.length)
      const erroresHeader: Array<{ letra: string; esperado: string; recibido: string }> = []
      for (let i = 0; i < HEADER_ESPERADO.length; i++) {
        const recibido = normalizarHeader(headerActual[i])
        const esperado = normalizarHeader(HEADER_ESPERADO[i])
        if (recibido !== esperado) {
          const letra = String.fromCharCode(65 + i)
          erroresHeader.push({
            letra,
            esperado: HEADER_ESPERADO[i],
            recibido: headerActual[i] ? String(headerActual[i]) : '(vacío o faltante)',
          })
        }
      }

      if (erroresHeader.length > 0) {
        const filasError = erroresHeader.map(e =>
          `<tr><td style="padding:4px 8px;font-weight:600;color:#dc2626;">${e.letra}</td><td style="padding:4px 8px;">${e.esperado}</td><td style="padding:4px 8px;color:#6b7280;">${e.recibido}</td></tr>`,
        ).join('')
        await Alerta.fire({
          icon: 'error',
          title: 'Estructura del archivo incorrecta',
          html: `
            <div style="text-align:left;font-size:13px;">
              <p style="margin:0 0 10px 0;">
                El archivo no tiene las columnas esperadas en el orden correcto.
                <br/>Se detectaron <strong>${erroresHeader.length}</strong> columnas con problemas:
              </p>
              <table style="width:100%;border-collapse:collapse;font-size:12px;margin-top:8px;">
                <thead>
                  <tr style="background:#f3f4f6;">
                    <th style="padding:6px 8px;text-align:left;">Col</th>
                    <th style="padding:6px 8px;text-align:left;">Se esperaba</th>
                    <th style="padding:6px 8px;text-align:left;">Se encontró</th>
                  </tr>
                </thead>
                <tbody>${filasError}</tbody>
              </table>
              <p style="margin:14px 0 0 0;font-size:12px;color:#6b7280;">
                Verificá que el archivo Cabify tenga las 19 columnas (A–S) en el orden esperado.
                Hoja leída: <strong>${sheetName}</strong>.
              </p>
            </div>
          `,
          confirmButtonText: 'Entendido',
          width: 720,
        })
        return
      }

      // Contar filas con DNI válido (entre fila 1 y N) y filas con datos en general
      const dataRows = rows.slice(1)
      let filasConDni = 0
      let filasConContenido = 0
      let filasConImporteValido = 0
      for (const row of dataRows) {
        const tieneAlgo = (row || []).some((c: any) => String(c || '').trim() !== '')
        if (tieneAlgo) filasConContenido++
        const dniRaw = String(row?.[COL_DNI_IDX] || '').trim()
        const dniNorm = normalizeDni(dniRaw)
        // DNI válido: solo dígitos, entre 7 y 12 caracteres (cubre AR/extranjeros)
        const esDniValido = !!dniNorm && dniNorm !== '0' && /^\d{7,12}$/.test(dniNorm)
        if (esDniValido) filasConDni++
        const importe = parseFloat(row?.[COL_IMPORTE_CONTRATO_IDX])
        const descontar = parseFloat(row?.[COL_DESCONTAR_IDX])
        if (Number.isFinite(importe) || Number.isFinite(descontar)) filasConImporteValido++
      }

      const ratioDni = filasConContenido > 0 ? filasConDni / filasConContenido : 0
      const ratioImporte = filasConContenido > 0 ? filasConImporteValido / filasConContenido : 0
      const formatoOk = filasConDni >= 1 && ratioDni >= 0.5 && ratioImporte >= 0.5

      if (!formatoOk) {
        const headerLeido = (rows[0] || []).slice(0, 20).map((v: any, i: number) => `<li><strong>${String.fromCharCode(65 + i)}</strong>: ${String(v || '(vacío)')}</li>`).join('')
        const ejemplo = (dataRows[0] || []).slice(0, 20).map((v: any, i: number) => `<li><strong>${String.fromCharCode(65 + i)}</strong>: ${String(v || '(vacío)')}</li>`).join('')
        await Alerta.fire({
          icon: 'error',
          title: 'El archivo no tiene el formato Cabify esperado',
          html: `
            <div style="text-align:left;font-size:13px;">
              <p style="margin:0 0 8px 0;">No se procesará el archivo para evitar cargas erróneas.</p>
              <p style="margin:0 0 8px 0;"><strong>Validación por contenido (DNI):</strong></p>
              <ul style="margin:0 0 10px 18px;padding:0;">
                <li>Hoja leída: <strong>${sheetName}</strong></li>
                <li>Filas con datos: <strong>${filasConContenido}</strong></li>
                <li>Filas con DNI válido en columna H: <strong>${filasConDni}</strong> (${(ratioDni * 100).toFixed(0)}%)</li>
                <li>Filas con importes numéricos: <strong>${filasConImporteValido}</strong> (${(ratioImporte * 100).toFixed(0)}%)</li>
              </ul>
              <details style="margin-top:8px;">
                <summary style="cursor:pointer;font-weight:600;">Ver header detectado</summary>
                <ul style="margin:6px 0 0 18px;padding:0;font-size:12px;color:#6B7280;">${headerLeido || '<li>(vacío)</li>'}</ul>
              </details>
              ${ejemplo ? `
              <details style="margin-top:6px;">
                <summary style="cursor:pointer;font-weight:600;">Ver primera fila de datos</summary>
                <ul style="margin:6px 0 0 18px;padding:0;font-size:12px;color:#6B7280;">${ejemplo}</ul>
              </details>` : ''}
              <p style="margin:12px 0 0 0;font-size:12px;color:#6B7280;">Esperado: archivo original Cabify con DNI en columna <strong>H</strong>, importes en <strong>I, P, Q, R</strong>.</p>
            </div>
          `,
          confirmButtonText: 'Entendido',
          width: 640,
        })
        return
      }

      // Parsear filas del Excel (saltear header - fila 0)
      // Col E (4) = Nombre, Col G (6) = Patente, Col H (7) = DNI
      // Col I (8) = Importe Contrato, Col P (15) = Disponible, Col Q (16) = Importe Descontado, Col R (17) = Saldo
      const excelData: { nombre: string; dni: string; patente: string; importe_contrato: number; disponible: number; importe_descontar: number; saldo_adeudado: number }[] = []

      for (let i = 1; i < rows.length; i++) {
        const row = rows[i]
        const dni = normalizeDni(row[7])
        if (!dni || dni === '0') continue

        const disponible = parseFloat(row[15]) || 0
        const importeDescontar = parseFloat(row[16]) || 0

        excelData.push({
          nombre: String(row[4] || '').trim(),
          dni,
          patente: String(row[6] || '').trim(),
          importe_contrato: parseFloat(row[8]) || 0,
          disponible,
          importe_descontar: importeDescontar,
          saldo_adeudado: parseFloat(row[17]) || 0,
        })
      }

      if (excelData.length === 0) {
        Alerta.fire('Sin datos', 'No se encontraron conductores con importes a descontar en el Excel', 'warning')
        return
      }

      // ¿Es el archivo de la semana anterior? "Semana Fact." (col B) que más se repite + montos
      const conteoSemanas = new Map<number, number>()
      for (const row of dataRows) {
        const n = Number(row?.[1])
        if (Number.isInteger(n) && n > 0) conteoSemanas.set(n, (conteoSemanas.get(n) || 0) + 1)
      }
      const semanaArchivo = [...conteoSemanas].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null
      await mostrarPreviewPagosCabify(excelData, semanaArchivo)
    } catch (error: any) {
      showError('Error', `No se pudo leer el archivo Excel: ${error.message || error}`)
    } finally {
      setLoadingCabifyPagos(false)
    }
  }

  /** Fila de pagos Cabify, venga del Excel o de la hoja de solo lectura de Cabify. */
  type FilaPagoCabifyEntrada = {
    nombre: string; dni: string; patente: string; importe_contrato: number
    disponible: number; importe_descontar: number; saldo_adeudado: number
  }

  /**
   * Cruza las filas de pagos Cabify con la facturación de la semana (por DNI) y abre la vista
   * previa con el aviso de archivo repetido. Lo usan la subida del Excel y "Traer pagos Cabify".
   */
  async function mostrarPreviewPagosCabify(
    excelData: FilaPagoCabifyEntrada[],
    semanaArchivo: number | null,
    resumenHoja: string | null = null, // "Traer pagos Cabify": qué llegó de cada grupo y qué falta
  ) {
    // Match con facturaciones del período actual por DNI
    const matched: typeof cabifyPagosData = []
    const noMatch: string[] = []

    // Map por DNI normalizado — O(1) lookup en vez de O(n) por cada fila del Excel
    const facturacionesPorDNI = new Map<string, typeof facturaciones[0]>(
      facturaciones
        .filter(f => f.conductor_dni)
        .map(f => [normalizeDni(f.conductor_dni), f])
    )

    for (const exRow of excelData) {
      const fact = facturacionesPorDNI.get(exRow.dni)

      // Mostrar todos los conductores del Excel, incluyendo pagados

      const yaCobrado = fact?.monto_cobrado || 0

      matched.push({
        conductor_nombre: fact?.conductor_nombre || exRow.nombre,
        conductor_dni: exRow.dni,
        patente: exRow.patente || fact?.vehiculo_patente || '',
        importe_contrato: exRow.importe_contrato,
        disponible: exRow.disponible,
        importe_descontar: exRow.importe_descontar,
        saldo_adeudado: exRow.saldo_adeudado,
        total_a_pagar: fact ? Number(fact.total_a_pagar) || 0 : 0,
        facturacion_id: fact?.id || '',
        conductor_id: fact?.conductor_id || '',
        conductor_cuit: fact?.conductor_cuit || '',
        monto_cobrado: yaCobrado,
      })

      if (!fact) {
        noMatch.push(`${exRow.nombre} (DNI: ${exRow.dni}) — sin facturación`)
      }
    }

    if (matched.length === 0) {
      Alerta.fire('Sin coincidencias', 'Ningún conductor del archivo coincide con las facturaciones del período actual', 'warning')
      return
    }

    // Pagos en efectivo / ajustes cargados después del cálculo: se ven en la columna Saldo
    const posterioresCabify = await posterioresPorFacturacion(matched)

    const avisoCabify = await detectarPagosRepetidos(
      'Cabify',
      matched.map(r => ({ conductor_id: r.conductor_id, nombre: r.conductor_nombre, monto: r.importe_descontar })),
      semanaArchivo,
    )
    setAvisoPagosRepetidos(avisoCabify)

    setCabifyPagosData(matched.map(r => ({ ...r, posteriores: posterioresCabify.get(r.facturacion_id) || 0 })))
    setShowCabifyPagosPreview(true)
    if (avisoCabify) showWarning('Pagos Cabify', `El archivo parece el de la semana ${avisoCabify.semanaAnterior}. Revisá el aviso antes de confirmar.`)

    if (noMatch.length > 0 || resumenHoja) {
      const listaNoMatch = noMatch.length > 0
        ? `${resumenHoja ? '<p style="margin:10px 0 4px 0;font-weight:600;">Sin facturación en esta semana:</p>' : ''}<div style="max-height:200px;overflow-y:auto;">${noMatch.map(n => `<div>- ${n}</div>`).join('')}</div>`
        : ''
      Alerta.fire({
        title: resumenHoja ? 'Pagos traídos de la hoja de Cabify' : 'Conductores no encontrados',
        html: `<div style="text-align:left;font-size:12px;">${resumenHoja || ''}${listaNoMatch}</div>`,
        icon: 'info',
        confirmButtonText: 'Entendido',
        width: resumenHoja ? 480 : 400,
      })
    }
  }

  /**
   * "Traer pagos Cabify": en vez de bajar el Excel y subirlo, lee lo que Cabify cargó en sus
   * hojas de solo lectura (Grupo CG y 44 Dreams) para la semana y abre la misma vista previa.
   * Muestra solo los conductores de la sede elegida. Los pagos se registran recién al confirmar.
   */
  async function traerPagosCabifyDeHoja() {
    if (!periodo) return
    setLoadingCabifyPagos(true)
    try {
      const resultado = await leerPagosHojaCabify(periodo.semana, periodo.anio, periodo.id)
      if (!resultado.ok || !resultado.grupos) {
        await avisar('No se pudo leer la hoja de Cabify', resultado.motivo || 'Error desconocido', 'error')
        return
      }
      const sede = sedeActualId || sedeUsuario?.id || null
      const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string))
      const filas: FilaPagoCabifyEntrada[] = []
      const conProblema: string[] = []
      const lineas: string[] = []
      for (const g of resultado.grupos) {
        if (!g.ok) {
          lineas.push(`<li><strong>${g.nombre}:</strong> <span style="color:#dc2626">${esc(g.error || 'no se pudo leer')}</span></li>`)
          continue
        }
        // De otra sede no se muestran; DNI que no está en Toshify sí (sale como "sin facturación").
        const deLaSede = g.filas.filter(f => !sede || !f.sedeId || f.sedeId === sede)
        let validas = 0
        for (const f of deLaSede) {
          if (f.motivo) { conProblema.push(`${g.nombre} · ${f.conductor || 'sin nombre'} (fila ${f.fila}): ${f.motivo}`); continue }
          validas++
          filas.push({
            nombre: f.conductor, dni: f.dni, patente: f.patente, importe_contrato: f.importeContrato,
            disponible: f.disponible, importe_descontar: f.descontado, saldo_adeudado: f.saldo,
          })
        }
        const faltan = g.faltan.length > 0
          ? `<br/><span style="color:#b45309">Faltan ${g.faltan.length} de los ${g.enviadas} que mandamos: ${g.faltan.map(x => esc(x.conductor)).join(', ')}</span>`
          : ''
        lineas.push(deLaSede.length === 0
          ? `<li><strong>${g.nombre}:</strong> <span style="color:#b45309">Cabify todavía no cargó la semana ${periodo.semana}</span>${faltan}</li>`
          : `<li><strong>${g.nombre}:</strong> ${validas} conductor${validas === 1 ? '' : 'es'}${g.enviadas != null ? ` (mandamos ${g.enviadas})` : ''}${faltan}</li>`)
      }
      const problemas = conProblema.length > 0
        ? `<p style="margin:10px 0 4px 0;font-weight:600;color:#dc2626;">No se cargan (revisar en la hoja):</p><div>${conProblema.map(t => `<div>- ${esc(t)}</div>`).join('')}</div>`
        : ''
      const resumen = `<p style="margin:0 0 4px 0;">Semana <strong>${periodo.semana}/${periodo.anio}</strong>:</p><ul style="margin:0 0 0 18px;padding:0;">${lineas.join('')}</ul>${problemas}`

      if (filas.length === 0) {
        await Alerta.fire({ icon: 'info', title: 'No hay pagos para cargar', html: `<div style="text-align:left;font-size:12px;">${resumen}</div>`, confirmButtonText: 'Entendido', width: 480 })
        return
      }
      await mostrarPreviewPagosCabify(filas, null, resumen)
    } catch (error: any) {
      console.error('Traer pagos Cabify:', error)
      showError('Pagos Cabify', `No se pudo leer la hoja de Cabify: ${error.message || error}`)
    } finally {
      setLoadingCabifyPagos(false)
    }
  }

  /**
   * ¿El Excel de pagos es el de la semana anterior? Compara el monto de cada conductor con el
   * pago de esa app que tuvo registrado la semana pasada. Lo normal es que se repita en menos
   * de la mitad (Cabify ~40%, los que pagan el alquiler completo; DiDi ~7%); un archivo
   * repetido da casi el 100%. En Cabify también cuenta la columna "Semana Fact." del archivo.
   * Es solo un aviso: si la consulta falla, no se muestra.
   */
  async function detectarPagosRepetidos(
    app: 'Cabify' | 'DiDi',
    filas: Array<{ conductor_id: string; nombre: string; monto: number }>,
    semanaArchivo: number | null = null,
  ): Promise<AvisoPagosRepetidos | null> {
    try {
      const inicio = periodo?.fecha_inicio ? parseISO(periodo.fecha_inicio) : semanaActual.inicio
      const semanaPantalla = getISOWeek(inicio)
      const anterior = subWeeks(inicio, 1)
      const semanaAnterior = getISOWeek(anterior)
      const anioAnterior = getISOWeekYear(anterior)

      // Monto del archivo por conductor (solo los que pagan algo)
      const actual = new Map<string, { nombre: string; monto: number }>()
      for (const f of filas) {
        if (!f.conductor_id || !(f.monto > 0)) continue
        const previo = actual.get(f.conductor_id)
        actual.set(f.conductor_id, { nombre: f.nombre, monto: (previo?.monto || 0) + f.monto })
      }

      // Lo que pagó cada uno por esa app la semana anterior
      const ids = [...actual.keys()]
      const anteriorPorConductor = new Map<string, number>()
      for (let i = 0; i < ids.length; i += 200) {
        const { data, error } = await (supabase.from('pagos_conductores') as any)
          .select('conductor_id, monto')
          .eq('tipo_cobro', 'facturacion_semanal')
          .in('conductor_id', ids.slice(i, i + 200))
          .ilike('referencia', `Pago ${app} S${semanaAnterior}/${anioAnterior}%`)
        if (error) throw error
        for (const p of (data || []) as Array<{ conductor_id: string; monto: number }>) {
          anteriorPorConductor.set(p.conductor_id, (anteriorPorConductor.get(p.conductor_id) || 0) + (Number(p.monto) || 0))
        }
      }

      const comparables = [...actual].filter(([id]) => (anteriorPorConductor.get(id) || 0) > 0)
      const iguales = comparables.filter(([id, a]) => Math.abs(a.monto - (anteriorPorConductor.get(id) || 0)) < 1)
      const porMontos = comparables.length >= 3 && iguales.length / comparables.length >= UMBRAL_PAGOS_REPETIDOS
      const porSemana = semanaArchivo !== null && semanaArchivo === semanaAnterior && semanaArchivo !== semanaPantalla
      if (!porMontos && !porSemana) return null

      return {
        app,
        semanaAnterior,
        anioAnterior,
        comparables: comparables.length,
        iguales: iguales.length,
        ejemplos: iguales.slice(0, 6).map(([, a]) => ({ nombre: a.nombre, monto: a.monto })),
        semanaArchivo: porSemana ? semanaArchivo : null,
      }
    } catch (error) {
      console.error('No se pudo comparar el archivo de pagos con la semana anterior:', error)
      return null
    }
  }

  /** Cierra la vista previa de pagos de esa app sin registrar nada. */
  function cerrarVistaPagosApp(app: 'Cabify' | 'DiDi') {
    if (app === 'Cabify') {
      setShowCabifyPagosPreview(false)
      setCabifyPagosData([])
    } else {
      setShowDidiPagosPreview(false)
      setDidiPagosData([])
      setDidiNoCruzados([])
    }
    setAvisoPagosRepetidos(null)
  }

  /**
   * Detalle del aviso "igual a la semana anterior" (se abre desde el aviso o desde Confirmar
   * Pagos). "Cargar igualmente" sigue con el registro (con su confirmación de siempre);
   * "Cancelar carga" no carga el archivo; "Revisar" deja la vista previa para revisarla.
   */
  async function verAvisoPagosRepetidos(aviso: AvisoPagosRepetidos) {
    const { app, semanaAnterior, anioAnterior, comparables, iguales, ejemplos, semanaArchivo } = aviso
    const porcentaje = comparables > 0 ? Math.round((iguales / comparables) * 100) : 0
    const lista = ejemplos.map(e => `<li>${e.nombre}: <strong>${formatCurrency(e.monto)}</strong></li>`).join('')
    const r = await Alerta.fire({
      icon: 'warning',
      title: `Parece el archivo de la semana ${semanaAnterior}`,
      html: `<div style="text-align:left;font-size:13px;">
        ${semanaArchivo !== null ? `<p style="margin:0 0 8px 0">La columna <strong>Semana Fact.</strong> del archivo dice <strong>${semanaArchivo}</strong>.</p>` : ''}
        ${comparables > 0 ? `<p style="margin:0 0 8px 0">De <strong>${comparables}</strong> conductores que ya cobraron por ${app} en la S${semanaAnterior}/${anioAnterior}, <strong>${iguales}</strong> (${porcentaje}%) tienen exactamente el mismo monto.</p>` : ''}
        ${lista ? `<ul style="margin:0 0 8px 18px;padding:0;font-size:12px;">${lista}</ul>` : ''}
        <p style="margin:0;color:#6B7280;font-size:12px">
          <strong>Cargar igualmente</strong>: se registran los pagos.<br/>
          <strong>Cancelar carga</strong>: no se carga este archivo, para subir el correcto.<br/>
          <strong>Revisar</strong>: vuelve a la vista previa sin registrar nada.
        </p>
      </div>`,
      showDenyButton: true,
      showCancelButton: true,
      confirmButtonText: 'Cargar igualmente',
      denyButtonText: 'Cancelar carga',
      cancelButtonText: 'Revisar',
      confirmButtonColor: '#7C3AED',
      width: 480,
    })
    if (r.isConfirmed) {
      setAvisoPagosRepetidos(null)
      if (app === 'Cabify') await procesarPagosCabifyBatch()
      else await procesarPagosDidiBatch()
    } else if (r.isDenied) {
      cerrarVistaPagosApp(app)
      showWarning(`Pagos ${app}`, 'No se cargó el archivo. No se registró ningún pago.')
    }
  }

  /** Pagos DiDi subiendo el Excel a mano (botón oculto, ver MOSTRAR_SUBIDA_EXCEL_DIDI). */
  async function handleDidiFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    // Reset input para poder subir el mismo archivo de nuevo
    e.target.value = ''

    setLoadingDidiPagos(true)
    try {
      await mostrarPreviewPagosDidi(await file.arrayBuffer())
    } catch (error: any) {
      showError('Error', `No se pudo leer el archivo de DiDi: ${error.message || error}`)
    } finally {
      setLoadingDidiPagos(false)
    }
  }

  /**
   * Traer pagos DiDi: busca el último correo "Retenciones Didi" que llegó la semana
   * siguiente a la que está en pantalla y abre la vista previa con su Excel. No registra nada.
   */
  async function traerPagosDidiDeCorreo() {
    const semanaNum = periodo?.semana || getISOWeek(semanaActual.inicio)
    const anioNum = periodo?.anio || getISOWeekYear(semanaActual.inicio)
    setLoadingDidiPagos(true)
    try {
      const resultado = await leerCorreoDidi(semanaNum, anioNum)
      if (!resultado.ok) {
        await avisar(
          resultado.sinCorreo ? 'Todavía no está el correo de DiDi' : 'No se pudo leer el correo de DiDi',
          resultado.motivo,
          resultado.sinCorreo ? 'info' : 'error',
        )
        return
      }
      const { correo, otrosCorreos } = resultado
      const fecha = format(new Date(correo.fecha), "dd/MM 'a las' HH:mm")
      const abierto = await mostrarPreviewPagosDidi(resultado.archivo)
      if (abierto) {
        showInfo(
          'Pagos DiDi',
          `Se usó el correo del ${fecha} (${correo.adjunto}).${otrosCorreos > 0 ? ` Había ${otrosCorreos + 1} correos esa semana: se tomó el último.` : ''}`,
        )
      }
    } catch (error: any) {
      showError('Pagos DiDi', `No se pudo leer el correo de DiDi: ${error.message || error}`)
    } finally {
      setLoadingDidiPagos(false)
    }
  }

  /**
   * Pagos DiDi: lee el Excel, lo cruza con los conductores facturados de la semana
   * (por celular o nombre) y abre la vista previa. No registra nada.
   * Devuelve si se abrió la vista previa.
   */
  async function mostrarPreviewPagosDidi(archivo: ArrayBuffer): Promise<boolean> {
    const lectura = await leerExcelDidi(archivo)
    if (!lectura.ok) {
      await Alerta.fire({ icon: 'error', title: 'El archivo no tiene el formato de DiDi', text: lectura.error, confirmButtonText: 'Entendido' })
      return false
    }
    if (lectura.filas.length === 0) {
      Alerta.fire('Sin pagos', 'El archivo no tiene conductores con monto mayor a 0.', 'warning')
      return false
    }

    // Una facturación por conductor (la de la semana en pantalla)
    const factPorConductor = new Map<string, typeof facturaciones[0]>()
    for (const f of facturaciones) {
      if (f.conductor_id && f.id && !factPorConductor.has(f.conductor_id)) factPorConductor.set(f.conductor_id, f)
    }
    const conductorIds = [...factPorConductor.keys()]
    const factIds = [...factPorConductor.values()].map(f => f.id)

    // Celulares y nombre de la ficha; y los que ya tienen Pago DiDi en esta semana
    const semanaNum = periodo?.semana || getISOWeek(semanaActual.inicio)
    const anioNum = periodo?.anio || getISOWeekYear(semanaActual.inicio)
    const fichas = new Map<string, { nombre: string; telefonos: string[] }>()
    const yaRegistradas = new Set<string>()
    for (let i = 0; i < conductorIds.length; i += 200) {
      const { data, error } = await (supabase.from('conductores') as any)
        .select('id, nombres, apellidos, telefono_contacto, telefono_secundario')
        .in('id', conductorIds.slice(i, i + 200))
      if (error) throw error
      for (const c of (data || []) as any[]) {
        fichas.set(c.id, {
          nombre: `${c.nombres || ''} ${c.apellidos || ''}`.trim(),
          telefonos: [c.telefono_contacto, c.telefono_secundario].filter(Boolean),
        })
      }
    }
    for (let i = 0; i < factIds.length; i += 200) {
      const { data, error } = await (supabase.from('pagos_conductores') as any)
        .select('referencia_id')
        .eq('tipo_cobro', 'facturacion_semanal')
        .in('referencia_id', factIds.slice(i, i + 200))
        .ilike('referencia', `Pago DiDi S${semanaNum}/${anioNum}%`)
      if (error) throw error
      for (const p of (data || []) as Array<{ referencia_id: string }>) yaRegistradas.add(String(p.referencia_id))
    }

    // Se cruza contra el nombre de la facturación y el de la ficha
    const candidatos: CandidatoDidi[] = []
    for (const [conductorId, f] of factPorConductor) {
      const ficha = fichas.get(conductorId)
      const telefonos = ficha?.telefonos || []
      candidatos.push({ conductor_id: conductorId, nombre: f.conductor_nombre || '', telefonos })
      if (ficha?.nombre && palabrasNombreDidi(ficha.nombre).join(' ') !== palabrasNombreDidi(f.conductor_nombre).join(' ')) {
        candidatos.push({ conductor_id: conductorId, nombre: ficha.nombre, telefonos })
      }
    }

    const { cruces, noCruzados } = cruzarPagosDidi(lectura.filas, candidatos)
    const filas: PagoDidiFila[] = cruces.map(c => {
      const f = factPorConductor.get(c.conductor_id)!
      return {
        conductor_id: c.conductor_id,
        facturacion_id: f.id,
        conductor_nombre: f.conductor_nombre || '',
        conductor_dni: f.conductor_dni || '',
        conductor_cuit: f.conductor_cuit || '',
        patente: f.vehiculo_patente || '',
        total_a_pagar: Number(f.total_a_pagar) || 0,
        monto_cobrado: f.monto_cobrado || 0,
        monto_didi: c.monto,
        metodo: c.metodo,
        excel: c.filas.map(x => `${x.nombre} · ${x.telefono}`).join(' / '),
        ya_registrado: yaRegistradas.has(String(f.id)),
      }
    }).sort((a, b) => a.conductor_nombre.localeCompare(b.conductor_nombre))

    // Pagos en efectivo / ajustes cargados después del cálculo: se ven en la columna Saldo
    const posterioresDidi = await posterioresPorFacturacion(filas)
    // ¿Es el archivo de la semana anterior? (DiDi no trae semana: solo por montos)
    const avisoDidi = await detectarPagosRepetidos(
      'DiDi',
      filas.map(r => ({ conductor_id: r.conductor_id, nombre: r.conductor_nombre, monto: r.monto_didi })),
    )
    setAvisoPagosRepetidos(avisoDidi)
    setDidiPagosData(filas.map(r => ({ ...r, posteriores: posterioresDidi.get(r.facturacion_id) || 0 })))
    setDidiNoCruzados(noCruzados)
    setDidiIgnoradas(lectura.ignoradasMontoCero)
    setShowDidiPagosPreview(true)
    if (avisoDidi) showWarning('Pagos DiDi', `El archivo parece el de la semana ${avisoDidi.semanaAnterior}. Revisá el aviso antes de confirmar.`)
    return true
  }

  async function procesarPagosDidiBatch() {
    const aRegistrar = didiPagosData.filter(d => !d.ya_registrado)
    if (aRegistrar.length === 0) return

    const semanaNum = periodo?.semana || getISOWeek(semanaActual.inicio)
    const anioNum = periodo?.anio || getISOWeekYear(semanaActual.inicio)
    const hoy = new Date()
    const { semana: semanaHoy, anio: anioHoy } = semanaISO(hoyART())

    // Igual que Cabify: si la facturación o lo cobrado cambió (otro pago, recálculo),
    // se frena. También cubre que alguien haya registrado este DiDi en otra pestaña.
    const verificacion = await verificarFacturacionVigente(aRegistrar)
    if (!verificacion.ok) {
      const lista = verificacion.conductores.slice(0, 8).map(n => `<li>${n}</li>`).join('')
      const resto = verificacion.conductores.length > 8 ? `<li>… y ${verificacion.conductores.length - 8} más</li>` : ''
      await Alerta.fire({
        icon: 'warning',
        title: 'No se registró ningún pago',
        html: `<div style="text-align:left;font-size:13px;">
          <p style="margin:0 0 8px 0"><strong>${verificacion.titulo}</strong></p>
          ${lista ? `<p style="margin:0 0 4px 0">Conductores afectados:</p><ul style="margin:0 0 8px 18px;padding:0">${lista}${resto}</ul>` : ''}
          <p style="margin:0;color:#6B7280;font-size:12px">Recargá la página y volvé a traer los pagos DiDi.</p>
        </div>`,
        confirmButtonText: 'Entendido',
        confirmButtonColor: '#7C3AED',
      })
      return
    }

    const confirm = await Alerta.fire({
      title: 'Confirmar Pagos DiDi',
      html: `<div style="text-align:left;font-size:13px;">
        <p>Se registrarán <strong>${aRegistrar.length} pagos</strong> por un total de <strong>${formatCurrency(aRegistrar.reduce((s, d) => s + d.monto_didi, 0))}</strong></p>
        <p style="color:#6B7280;font-size:12px;margin-top:8px;">Referencia: Pago DiDi S${semanaNum}/${anioNum}</p>
      </div>`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Registrar Pagos',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#7C3AED',
    })
    if (!confirm.isConfirmed) return

    setProcesandoDidiPagos(true)
    let exitosos = 0
    let fallidos = 0
    const errores: string[] = []
    const ctxPago = { semanaNum, anioNum, semanaHoy, anioHoy, hoy }
    for (const pago of aRegistrar) {
      try {
        await registrarPagoApp('DiDi', pago, pago.monto_didi, ctxPago)
        exitosos++
      } catch (error: any) {
        fallidos++
        errores.push(`${pago.conductor_nombre}: ${error.message || error}`)
      }
    }

    setProcesandoDidiPagos(false)
    setShowDidiPagosPreview(false)
    setDidiPagosData([])
    setDidiNoCruzados([])

    await cargarFacturacion()

    if (fallidos === 0) {
      showSuccess('Pagos DiDi registrados', `${exitosos} pagos procesados exitosamente`)
    } else {
      Alerta.fire({
        title: 'Resultado',
        html: `<div style="text-align:left;font-size:13px;">
          <p style="color:#16a34a;">Exitosos: ${exitosos}</p>
          <p style="color:#dc2626;">Fallidos: ${fallidos}</p>
          ${errores.length > 0 ? `<div style="margin-top:8px;font-size:12px;max-height:150px;overflow-y:auto;">${errores.map(e => `<div style="color:#dc2626;">- ${e}</div>`).join('')}</div>` : ''}
        </div>`,
        icon: 'warning',
      })
    }
  }

  /**
   * Registra el pago de una app (Cabify o DiDi) sobre la facturación semanal del
   * conductor: pagos_conductores, saldo, kardex, abono, estado pagado y cuotas.
   * `monto_cobrado` es lo ya cobrado de esa facturación (incluye los pagos de la
   * otra app), así los dos pagos se acumulan sin pisarse.
   * Referencias: "Pago Cabify S44/2026" / "Pago DiDi S44/2026"; kardex pago_cabify / pago_didi.
   */
  async function registrarPagoApp(
    app: 'Cabify' | 'DiDi',
    pago: {
      conductor_id: string; facturacion_id: string; conductor_nombre: string; conductor_dni: string
      conductor_cuit: string; total_a_pagar: number; monto_cobrado: number
    },
    monto: number,
    ctx: { semanaNum: number; anioNum: number; semanaHoy: number; anioHoy: number; hoy: Date },
  ) {
    const { semanaNum, anioNum, semanaHoy, anioHoy, hoy } = ctx
    const referencia = `Pago ${app} S${semanaNum}/${anioNum}`
    const yaCobrado = pago.monto_cobrado
    // Con signo: un total negativo es saldo a favor. Con Math.abs el crédito se convertía en
    // deuda (caso real S46/2026: factura −179.614,28 quedó como deuda al importar Cabify $0).
    const totalAbsoluto = pago.total_a_pagar

    // 1. Registrar pago en pagos_conductores
    const { error: errorPago } = await (supabase.from('pagos_conductores') as any)
      .insert({
        conductor_id: pago.conductor_id,
        tipo_cobro: 'facturacion_semanal',
        referencia_id: pago.facturacion_id,
        referencia_tabla: 'facturacion_conductores',
        numero_cuota: null,
        monto,
        fecha_pago: hoy.toISOString(),
        referencia: referencia,
        semana: semanaHoy,
        anio: anioHoy,
        conductor_nombre: pago.conductor_nombre,
        created_by_name: profile?.full_name || 'Sistema'
      })

    if (errorPago) throw errorPago

    // 2. Actualizar saldo en saldos_conductores
    // total_a_pagar ya incluye el saldo anterior, así que el nuevo saldo
    // es lo que queda sin pagar (negativo = deuda, 0 = saldado)
    const pendiente = pago.total_a_pagar - yaCobrado
    // + pagos en efectivo, ajustes, etc. cargados después del cálculo de la factura (no se pierden)
    const posteriores = await movimientosPosterioresALaFactura(pago.conductor_id, pago.facturacion_id)
    const saldoCrudo = -(pendiente - monto) + posteriores
    // Write-off de residuos < $1 (redondeos distintos entre la app y la facturación
    // dejan diferencias de centavos que no queremos arrastrar).
    const nuevoSaldo = Math.abs(saldoCrudo) < 1 ? 0 : saldoCrudo

    await upsertSaldoConductor({
      conductorId: pago.conductor_id,
      conductorNombre: pago.conductor_nombre,
      conductorDni: pago.conductor_dni,
      conductorCuit: pago.conductor_cuit || null,
      nuevoSaldo: nuevoSaldo,
      timestamp: hoy.toISOString(),
      sedeId: sedeActualId || sedeUsuario?.id,
    })

    // 2b. Registrar movimiento en kardex (control_saldos)
    await insertControlSaldo({
      conductorId: pago.conductor_id,
      semana: semanaNum,
      anio: anioNum,
      tipoMovimiento: app === 'Cabify' ? 'pago_cabify' : 'pago_didi',
      montoMovimiento: monto,
      saldoPendiente: nuevoSaldo,
      referencia: referencia,
      userName: profile?.full_name,
    })

    // 3. Registrar en abonos_conductores como audit trail
    await (supabase.from('abonos_conductores') as any).insert({
      conductor_id: pago.conductor_id,
      tipo: 'abono',
      monto,
      concepto: referencia,
      referencia: referencia,
      semana: semanaHoy,
      anio: anioHoy,
      fecha_abono: hoy.toISOString()
    })

    // 4. Si el total cobrado cubre el total, marcar como pagado
    if ((yaCobrado + monto) >= totalAbsoluto) {
      await (supabase.from('facturacion_conductores') as any)
        .update({ estado: 'pagado' })
        .eq('id', pago.facturacion_id)
    }

    // 5. Registrar pagos individuales para cobros_fraccionados y penalidades
    const { data: detalles } = await supabase
      .from('facturacion_detalle')
      .select('*')
      .eq('facturacion_id', pago.facturacion_id)
      .order('es_descuento')
      .order('concepto_codigo')

    // Cuotas que ya pagó la otra app esta semana ("Pago via Cabify/DiDi S44/2026"):
    // cuentan como cubiertas pero no se vuelven a registrar.
    const idsCuotas = (detalles || [])
      .map((det: any) => det.referencia_id as string | null)
      .filter((id: string | null): id is string => !!id)
    const cuotasYaPagadas = new Set<string>()
    if (idsCuotas.length > 0) {
      const { data: pagosCuotas, error: errCuotas } = await (supabase.from('pagos_conductores') as any)
        .select('referencia_id')
        .in('tipo_cobro', ['cobro_fraccionado', 'penalidad_cuota'])
        .in('referencia_id', idsCuotas)
        .ilike('referencia', `Pago via % S${semanaNum}/${anioNum}`)
      if (errCuotas) {
        // El pago ya quedó registrado: sin saber qué cuotas están pagadas no se
        // aplican (se evita pagarlas dos veces); se pueden aplicar a mano.
        console.error('[Pagos apps] No se pudieron leer las cuotas ya pagadas:', errCuotas)
        return
      }
      for (const pc of (pagosCuotas || []) as Array<{ referencia_id: string }>) cuotasYaPagadas.add(String(pc.referencia_id))
    }

    // DiDi puede ser el segundo pago de la semana: lo ya cobrado también cubre cuotas.
    // Cabify conserva el cálculo de siempre (solo su monto).
    let restantePago = (app === 'DiDi' ? yaCobrado : 0) + monto
    for (const det of (detalles || [])) {
      const d = det as { referencia_id: string | null; referencia_tipo: string | null; total: number; es_descuento: boolean }
      if (!d.referencia_id) continue
      if (d.referencia_tipo !== 'cobro_fraccionado' && d.referencia_tipo !== 'penalidad_cuota') continue

      if (d.es_descuento) {
        restantePago += d.total
        continue
      }

      if (cuotasYaPagadas.has(String(d.referencia_id))) {
        restantePago -= d.total
        continue
      }

      if (restantePago >= d.total) {
        restantePago -= d.total
        const tipoCobro = d.referencia_tipo === 'cobro_fraccionado' ? 'cobro_fraccionado' : 'penalidad_cuota'
        const refTabla = d.referencia_tipo === 'cobro_fraccionado' ? 'cobros_fraccionados' : 'penalidades_cuotas'

        await (supabase.from('pagos_conductores') as any)
          .insert({
            conductor_id: pago.conductor_id,
            tipo_cobro: tipoCobro,
            referencia_id: d.referencia_id,
            referencia_tabla: refTabla,
            numero_cuota: null,
            monto: d.total,
            fecha_pago: hoy.toISOString(),
            referencia: `Pago via ${app} S${semanaNum}/${anioNum}`,
            semana: semanaHoy,
            anio: anioHoy,
            conductor_nombre: pago.conductor_nombre
          })

        await (supabase.from(refTabla) as any)
          .update({ aplicado: true })
          .eq('id', d.referencia_id)
      } else {
        break
      }
    }
  }

  async function procesarPagosCabifyBatch() {
    if (cabifyPagosData.length === 0) return

    const semanaNum = periodo?.semana || getISOWeek(semanaActual.inicio)
    const anioNum = periodo?.anio || getISOWeekYear(semanaActual.inicio)
    const hoy = new Date()
    const { semana: semanaHoy, anio: anioHoy } = semanaISO(hoyART())

    // Antes de registrar nada: la facturación en memoria tiene que seguir
    // siendo la de la base. Si se recalculó mientras la pantalla estaba
    // abierta, se frena para no dejar pagos apuntando a facturaciones borradas.
    const verificacion = await verificarFacturacionVigente(cabifyPagosData)
    if (!verificacion.ok) {
      const lista = verificacion.conductores.slice(0, 8).map(n => `<li>${n}</li>`).join('')
      const resto = verificacion.conductores.length > 8 ? `<li>… y ${verificacion.conductores.length - 8} más</li>` : ''
      await Alerta.fire({
        icon: 'warning',
        title: 'No se registró ningún pago',
        html: `<div style="text-align:left;font-size:13px;">
          <p style="margin:0 0 8px 0"><strong>${verificacion.titulo}</strong></p>
          ${lista ? `<p style="margin:0 0 4px 0">Conductores afectados:</p><ul style="margin:0 0 8px 18px;padding:0">${lista}${resto}</ul>` : ''}
          <p style="margin:0;color:#6B7280;font-size:12px">Recargá la página y volvé a cargar el Excel de Pagos Cabify.</p>
        </div>`,
        confirmButtonText: 'Entendido',
        confirmButtonColor: '#7C3AED',
      })
      return
    }

    // No registrar dos veces: se consulta en la base (no en la pantalla) qué facturaciones ya
    // tienen un "Pago Cabify" de esta semana, así un Excel cargado dos veces, o desde dos
    // pestañas, no duplica pagos. Las filas sin facturación tampoco se procesan.
    const factIdsCabify = [...new Set(cabifyPagosData.map(d => d.facturacion_id).filter(Boolean))]
    const yaRegistradasCabify = new Set<string>()
    try {
      for (let i = 0; i < factIdsCabify.length; i += 200) {
        const { data, error } = await (supabase.from('pagos_conductores') as any)
          .select('referencia_id')
          .eq('tipo_cobro', 'facturacion_semanal')
          .in('referencia_id', factIdsCabify.slice(i, i + 200))
          .ilike('referencia', `Pago Cabify S${semanaNum}/${anioNum}%`)
        if (error) throw error
        for (const p of (data || []) as Array<{ referencia_id: string }>) yaRegistradasCabify.add(String(p.referencia_id))
      }
    } catch (error) {
      console.error('Error verificando pagos Cabify ya registrados:', error)
      showError('Error', 'No se pudo verificar qué pagos ya estaban registrados. No se registró nada.')
      return
    }
    const sinFacturacion = cabifyPagosData.filter(d => !d.facturacion_id)
    const yaRegistrados = cabifyPagosData.filter(d => d.facturacion_id && yaRegistradasCabify.has(d.facturacion_id))
    const aRegistrar = cabifyPagosData.filter(d => d.facturacion_id && !yaRegistradasCabify.has(d.facturacion_id))

    if (aRegistrar.length === 0) {
      await Alerta.fire({
        icon: 'info',
        title: 'No hay pagos nuevos',
        html: `<div style="text-align:left;font-size:13px;">
          ${yaRegistrados.length > 0 ? `<p>${yaRegistrados.length} conductores ya tienen el Pago Cabify S${semanaNum}/${anioNum} registrado.</p>` : ''}
          ${sinFacturacion.length > 0 ? `<p>${sinFacturacion.length} conductores del archivo no tienen facturación en esta semana.</p>` : ''}
        </div>`,
        confirmButtonText: 'Entendido',
        confirmButtonColor: '#7C3AED',
      })
      return
    }

    const confirm = await Alerta.fire({
      title: 'Confirmar Pagos Cabify',
      html: `<div style="text-align:left;font-size:13px;">
        <p>Se registrarán <strong>${aRegistrar.length} pagos</strong> por un total de <strong>${formatCurrency(aRegistrar.reduce((s, d) => s + d.importe_descontar, 0))}</strong></p>
        ${yaRegistrados.length > 0 ? `<p style="color:#B45309;font-size:12px;margin-top:8px;">${yaRegistrados.length} conductores ya tienen este pago registrado y no se vuelven a registrar.</p>` : ''}
        ${sinFacturacion.length > 0 ? `<p style="color:#B45309;font-size:12px;margin-top:4px;">${sinFacturacion.length} conductores del archivo no tienen facturación en esta semana y se omiten.</p>` : ''}
        <p style="color:#6B7280;font-size:12px;margin-top:8px;">Referencia: Pago Cabify S${semanaNum}/${anioNum}</p>
      </div>`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Registrar Pagos',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#7C3AED',
    })

    if (!confirm.isConfirmed) return

    setProcesandoCabifyPagos(true)
    let exitosos = 0
    let fallidos = 0
    const errores: string[] = []

    const ctxPago = { semanaNum, anioNum, semanaHoy, anioHoy, hoy }
    for (const pago of aRegistrar) {
      try {
        await registrarPagoApp('Cabify', pago, pago.importe_descontar, ctxPago)
        exitosos++
      } catch (error: any) {
        fallidos++
        errores.push(`${pago.conductor_nombre}: ${error.message || error}`)
      }
    }

    setProcesandoCabifyPagos(false)
    setShowCabifyPagosPreview(false)
    setCabifyPagosData([])

    // Recargar facturaciones
    await cargarFacturacion()

    if (fallidos === 0) {
      showSuccess('Pagos Registrados', `${exitosos} pagos procesados exitosamente`)
    } else {
      Alerta.fire({
        title: 'Resultado',
        html: `<div style="text-align:left;font-size:13px;">
          <p style="color:#16a34a;">Exitosos: ${exitosos}</p>
          <p style="color:#dc2626;">Fallidos: ${fallidos}</p>
          ${errores.length > 0 ? `<div style="margin-top:8px;font-size:12px;max-height:150px;overflow-y:auto;">${errores.map(e => `<div style="color:#dc2626;">- ${e}</div>`).join('')}</div>` : ''}
        </div>`,
        icon: fallidos === 0 ? 'success' : 'warning',
      })
    }
  }

  // Navegación de semanas
  function semanaAnterior() {
    const nuevaFecha = subWeeks(semanaActual.inicio, 1)
    setSemanaActual(getSemanaArgentina(nuevaFecha))
  }

  function semanaSiguiente() {
    // No avanzar más allá de la semana en curso
    const hoyNav = new Date()
    if (hoyNav >= semanaActual.inicio && hoyNav <= semanaActual.fin) return
    const nuevaFecha = addWeeks(semanaActual.inicio, 1)
    // No avanzar si la nueva semana sería futura
    const nuevaSemana = getSemanaArgentina(nuevaFecha)
    if (nuevaSemana.inicio > hoyNav) return
    setSemanaActual(nuevaSemana)
  }

  // function irASemanaActual() {
  //   setSemanaActual(getSemanaArgentina(new Date()))
  // }


  function cerrarDetalle() {
    setShowDetalle(false)
    setDetallePagos([])
  }

  // Exportar a PDF
  async function exportarPDF() {
    const { default: jsPDF } = await import('jspdf')
    if (!detalleFacturacion) return

    // Usar periodo si existe, o generar datos desde infoSemana para Vista Previa
    const semanaNum = periodo?.semana || getISOWeek(semanaActual.inicio)
    const anioNum = periodo?.anio || getISOWeekYear(semanaActual.inicio)
    const fechaInicioStr = periodo?.fecha_inicio || format(semanaActual.inicio, 'yyyy-MM-dd')
    const fechaFinStr = periodo?.fecha_fin || format(semanaActual.fin, 'yyyy-MM-dd')

    setExportingPdf(true)
    try {
      const pdf = new jsPDF('p', 'mm', 'a4')
      const pageWidth = pdf.internal.pageSize.getWidth()
      const margin = 15
      let y = 15

      // Colores
      const rojo = '#ff0033'
      const gris = '#6B7280'
      const negro = '#111827'
      const verde = '#059669'

      // Mismo contenido y orden que el modal "Detalle de Facturación" (pedido 2026-11-26):
      // cabecera compacta, cargos con su IVA, descuentos, saldo anterior y total a pagar.
      const derecha = pageWidth - margin
      const anchoTexto = pageWidth - margin * 2 - 45
      const fila = (texto: string, monto: string, color = negro, negrita = false) => {
        pdf.setFont('helvetica', negrita ? 'bold' : 'normal')
        pdf.setTextColor(negro)
        const lineas = pdf.splitTextToSize(texto, anchoTexto) as string[]
        pdf.text(lineas, margin, y)
        pdf.setTextColor(color)
        pdf.text(monto, derecha, y, { align: 'right' })
        y += 5 * lineas.length
      }
      const tituloSeccion = (texto: string, color: string) => {
        pdf.setFontSize(10)
        pdf.setTextColor(color)
        pdf.setFont('helvetica', 'bold')
        pdf.text(texto, margin, y)
        y += 6
        pdf.setFontSize(9.5)
      }
      const separador = (espacio = 6) => {
        pdf.setDrawColor(220, 220, 220)
        pdf.setLineWidth(0.2)
        pdf.line(margin, y, derecha, y)
        y += espacio
      }

      // Logo y semana
      if (logoBase64) {
        const logoH = 24
        const logoW = logoH * logoAspectRatio
        pdf.addImage(logoBase64, 'PNG', margin, y - 12, logoW, logoH, undefined, 'FAST')
      } else {
        pdf.setFontSize(20)
        pdf.setTextColor(rojo)
        pdf.setFont('helvetica', 'bold')
        pdf.text('TOSHIFY', margin, y)
      }
      pdf.setFontSize(13)
      pdf.setTextColor(negro)
      pdf.setFont('helvetica', 'bold')
      pdf.text('Detalle de Facturación', derecha, y, { align: 'right' })
      pdf.setFontSize(10)
      pdf.setTextColor(rojo)
      pdf.text(`Semana ${semanaNum}`, derecha - pdf.getTextWidth(` · ${format(parseISO(fechaInicioStr), 'dd/MM')} al ${format(parseISO(fechaFinStr), 'dd/MM/yyyy')}`), y + 6, { align: 'right' })
      pdf.setTextColor(gris)
      pdf.setFont('helvetica', 'normal')
      pdf.text(` · ${format(parseISO(fechaInicioStr), 'dd/MM')} al ${format(parseISO(fechaFinStr), 'dd/MM/yyyy')}`, derecha, y + 6, { align: 'right' })
      y += 14
      pdf.setDrawColor(220, 38, 38)
      pdf.setLineWidth(0.5)
      pdf.line(margin, y, derecha, y)
      y += 7

      // Cabecera compacta: conductor y CUIT; vehículo · tipo · turnos · flota · promo
      pdf.setFontSize(11)
      pdf.setTextColor(negro)
      pdf.setFont('helvetica', 'bold')
      pdf.text(detalleFacturacion.conductor_nombre, margin, y)
      const anchoNombre = pdf.getTextWidth(detalleFacturacion.conductor_nombre)
      pdf.setFontSize(9)
      pdf.setTextColor(gris)
      pdf.setFont('helvetica', 'normal')
      pdf.text(detalleFacturacion.conductor_cuit || `DNI: ${detalleFacturacion.conductor_dni}`, margin + anchoNombre + 3, y)
      y += 5.5
      const datos = [
        detalleFacturacion.vehiculo_patente || '-',
        detalleFacturacion.tipo_alquiler === 'CARGO' ? 'A cargo' : 'Turno',
        `${detalleFacturacion.turnos_cobrados} de ${detalleFacturacion.turnos_base} turnos`,
        ...(detalleFacturacion.grupo_flota ? [detalleFacturacion.grupo_flota] : []),
        ...(detallePromociones.codigos.length > 0 ? [detallePromociones.codigos.join(' · ')] : []),
      ]
      pdf.setFontSize(9.5)
      pdf.setTextColor(negro)
      pdf.text(datos.join('  ·  '), margin, y)
      y += 5
      separador(7)

      // CARGOS: cada producto con su neto y, debajo, su renglón de IVA
      tituloSeccion('CARGOS', gris)
      const cargos = detalleCargos
      cargos.forEach(cargo => {
        const textoB1 = cargo.referencia_tipo === REFERENCIA_PROMOCION ? textoLineaB1Informativa(cargo.concepto_descripcion) : null
        const desc = descripcionSinNumeroCuota(descripcionConPeriodo(cargo.concepto_descripcion, cargo.concepto_codigo, periodoPorCodigo), cargo.concepto_codigo)
        const descConCodigo = textoB1 || (cargo.concepto_codigo && cargo.concepto_codigo !== 'PEND' ? `${cargo.concepto_codigo} - ${desc}` : desc)
        const cantidad = cargo.cantidad > 1 && cargo.concepto_codigo !== 'P003' ? ` x${cargo.cantidad}` : ''
        fila(`${descConCodigo}${cantidad}`, formatCurrency(montoNeto(cargo, ivaPorCodigo)))
        const ivaLinea = ivaDeLinea(cargo, ivaPorCodigo)
        if (ivaLinea.monto > 0) fila(etiquetaIvaLinea(ivaLinea.porcentaje, descConCodigo), formatCurrency(ivaLinea.monto))
      })
      if (conceptosFaltantes.peajes > 0) fila('Peajes Cabify', formatCurrency(conceptosFaltantes.peajes))
      y += 1
      separador(5)
      const subtotalCargosReal = Math.round(cargos.reduce((sum, c) => sum + montoBruto(c), 0) * 100) / 100
      fila('SUBTOTAL CARGOS', formatCurrency(subtotalCargosReal), negro, true)
      y += 5

      // DESCUENTOS / CRÉDITOS
      const descuentos = detalleDescuentos
      if (descuentos.length > 0) {
        tituloSeccion('DESCUENTOS / CRÉDITOS', gris)
        descuentos.forEach(desc => {
          const textoDesc = desc.referencia_tipo === REFERENCIA_PROMOCION
            ? (textoLineaPagoB1(desc.descripcion) || textoLineaPromocion(desc.concepto_codigo, desc.concepto_descripcion))
            : desc.concepto_codigo && desc.concepto_codigo !== 'PEND'
              ? `${desc.concepto_codigo} - ${desc.concepto_descripcion}`
              : desc.concepto_descripcion
          fila(textoDesc, `-${formatCurrency(desc.total)}`, verde)
        })
        y += 1
        separador(5)
        fila('SUBTOTAL DESCUENTOS', `-${formatCurrency(descuentos.reduce((sum, d) => sum + d.total, 0))}`, verde, true)
        y += 5
      }

      // SALDO ANTERIOR: mismo desglose que el modal (cierre de la semana anterior, pagos de
      // esta semana con su tipo y fecha, fraccionamiento y resultado)
      const saldoAnt = conceptosFaltantes.saldo
      const breakdown = detalleSaldoBreakdown
      if (saldoAnt !== 0 || !!breakdown?.fraccionamiento || (breakdown?.pagos.length ?? 0) > 0) {
        tituloSeccion('SALDO ANTERIOR', gris)
        if (breakdown) {
          fila(
            `${breakdown.saldoPrevio < 0 ? 'Saldo a favor' : 'Saldo adeudado'}${breakdown.cierreSemana !== null ? ` al cierre S${breakdown.cierreSemana}` : ' anterior'}`,
            `${breakdown.saldoPrevio < 0 ? '-' : ''}${formatCurrency(Math.abs(breakdown.saldoPrevio))}`,
            breakdown.saldoPrevio < 0 ? verde : rojo,
          )
          breakdown.pagos.forEach(pg => {
            let texto = `Ajuste de saldo · ${pg.ref}`
            if (!pg.esAjuste) {
              const clase = clasePagoConductor(null, pg.ref)
              const base = clase ? `${clase} ${diaMesPago(pg.fecha)}`.trim() : pg.ref
              texto = breakdown.cierreSemana !== null ? `Pago de esta semana · ${base}` : base
            }
            fila(texto, `${pg.monto < 0 ? '+' : '-'}${formatCurrency(Math.abs(pg.monto))}`, pg.monto < 0 ? rojo : verde)
          })
          if (breakdown.fraccionamiento) {
            fila(`Fraccionamiento en ${breakdown.fraccionamiento.cuotas} cuotas (P010)`, `-${formatCurrency(breakdown.fraccionamiento.monto)}`, '#6366F1')
          }
        }
        const textoResultado = breakdown
          ? (saldoAnt > 0 ? 'Resultado: deuda pendiente' : saldoAnt < 0 ? 'Resultado: saldo a favor' : 'Resultado: sin saldo pendiente')
          : (saldoAnt > 0 ? 'Deuda pendiente semana anterior' : 'Saldo a favor semana anterior')
        fila(textoResultado, `${saldoAnt > 0 ? '+' : saldoAnt < 0 ? '-' : ''}${formatCurrency(Math.abs(saldoAnt))}`, saldoAnt > 0 ? rojo : verde, true)
        y += 5
      }

      // TOTAL A PAGAR: el mismo de la tabla y del modal (incluye el saldo anterior)
      const totalFinal = Math.round(totalRealDetalle * 100) / 100
      pdf.setFillColor(243, 244, 246)
      pdf.setDrawColor(220, 220, 220)
      pdf.setLineWidth(0.3)
      pdf.roundedRect(margin, y, derecha - margin, 24, 2, 2, 'FD')
      pdf.setFontSize(8.5)
      pdf.setTextColor(gris)
      pdf.setFont('helvetica', 'bold')
      pdf.text('TOTAL A PAGAR', pageWidth / 2, y + 7, { align: 'center' })
      pdf.setFontSize(18)
      pdf.setTextColor(totalFinal > 0 ? rojo : verde)
      pdf.text(formatCurrency(totalFinal), pageWidth / 2, y + 15, { align: 'center' })
      pdf.setFontSize(8.5)
      pdf.setTextColor(gris)
      pdf.setFont('helvetica', 'normal')
      pdf.text(totalFinal > 0 ? 'El conductor debe pagar' : 'Saldo a favor del conductor', pageWidth / 2, y + 20.5, { align: 'center' })
      y += 30

      // Pie de página
      pdf.setFontSize(8)
      pdf.setTextColor(gris)
      pdf.text(`Generado el ${format(new Date(), 'dd/MM/yyyy HH:mm')}`, margin, pdf.internal.pageSize.getHeight() - 10)
      pdf.text('TOSHIFY - Sistema de Gestión de Flota', derecha, pdf.internal.pageSize.getHeight() - 10, { align: 'right' })

      // Guardar PDF
      const nombreArchivo = `Facturacion_${detalleFacturacion.conductor_nombre.replace(/\s+/g, '_')}_Semana${semanaNum}_${anioNum}.pdf`
      pdf.save(nombreArchivo)

      showSuccess('PDF Exportado', `Se descargó: ${nombreArchivo}`)
    } catch (errorCapturado) {
      console.error('[Facturación] No se pudo exportar el PDF:', errorCapturado)
      showError('Error', 'No se pudo exportar el PDF')
    } finally {
      setExportingPdf(false)
    }
  }

  // Filtrar datos según los filtros Excel por columna
  const facturacionesFiltradas = useMemo(() => {
    return facturaciones.filter(f => {
      // Filtro por conductor (multiselect)
      if (conductorFilter.length > 0 && !conductorFilter.includes(f.conductor_nombre)) return false
      // Filtro por tipo alquiler (multiselect)
      if (tipoFilter.length > 0 && !tipoFilter.includes(f.tipo_alquiler)) return false
      // Filtro por patente (multiselect)
      if (patenteFilter.length > 0 && !patenteFilter.includes(f.vehiculo_patente || '')) return false
      return true
    })
  }, [facturaciones, conductorFilter, tipoFilter, patenteFilter])

  // Exportar a Excel
  async function exportarExcel() {
    const XLSX = await import('xlsx')
    if (!periodo) return

    setExportingExcel(true)
    try {
      const dataToExport = tableInstance
        ? tableInstance.getFilteredRowModel().rows.map(row => row.original)
        : facturacionesFiltradas

      if (dataToExport.length === 0) {
        Alerta.fire('Sin datos', 'No hay datos para exportar', 'warning')
        return
      }

      const wb = XLSX.utils.book_new()

      // HOJA 1: RESUMEN
      const resumenData: (string | number)[][] = [
        ['TOSHIFY - REPORTE DE FACTURACIÓN'],
        [`Semana ${periodo.semana} del ${periodo.anio}`],
        [`Período: ${format(parseISO(periodo.fecha_inicio), 'dd/MM/yyyy')} al ${format(parseISO(periodo.fecha_fin), 'dd/MM/yyyy')}`],
        [`Estado: ${periodo.estado.toUpperCase()}`],
        [''],
        ['RESUMEN GENERAL'],
        [''],
        ['Concepto', 'Cantidad/Monto'],
        ['Total Conductores', periodo.total_conductores],
        ['Total Cargos', periodo.total_cargos],
        ['Total Descuentos', periodo.total_descuentos],
        ['Total Neto', periodo.total_neto],
        [''],
        [''],
        ['DETALLE POR CONDUCTOR'],
        [''],
        ['Conductor', 'DNI', 'CUIT', 'Vehículo', 'Tipo', 'Turnos', 'Alquiler', 'Garantía', 'Cargos', 'Descuentos', 'Promociones', 'Saldo Ant.', 'Pagos Sem.', 'Mora', 'Total']
      ]

      dataToExport.forEach(f => {
        resumenData.push([
          f.conductor_nombre,
          f.conductor_dni || '-',
          f.conductor_cuit || '-',
          f.vehiculo_patente || '-',
          f.tipo_alquiler,
          `${f.turnos_cobrados}/${f.turnos_base}`,
          f.subtotal_alquiler,
          f.subtotal_garantia,
          f.subtotal_cargos,
          f.subtotal_descuentos,
          (f._codigosPromocion || []).join(', ') || '-',
          saldosSeparados.get(f.conductor_id)?.saldoCierre ?? f.saldo_anterior,
          -(saldosSeparados.get(f.conductor_id)?.totalPagos ?? 0),
          f.monto_mora,
          f.total_a_pagar
        ])
      })

      resumenData.push([''])
      resumenData.push([
        'TOTALES', '', '', '', '', '',
        dataToExport.reduce((sum, f) => sum + f.subtotal_alquiler, 0),
        dataToExport.reduce((sum, f) => sum + f.subtotal_garantia, 0),
        dataToExport.reduce((sum, f) => sum + f.subtotal_cargos, 0),
        dataToExport.reduce((sum, f) => sum + f.subtotal_descuentos, 0),
        '',
        dataToExport.reduce((sum, f) => sum + (saldosSeparados.get(f.conductor_id)?.saldoCierre ?? f.saldo_anterior), 0),
        dataToExport.reduce((sum, f) => sum - (saldosSeparados.get(f.conductor_id)?.totalPagos ?? 0), 0),
        dataToExport.reduce((sum, f) => sum + f.monto_mora, 0),
        dataToExport.reduce((sum, f) => sum + f.total_a_pagar, 0)
      ])

      const wsResumen = XLSX.utils.aoa_to_sheet(resumenData)
      wsResumen['!cols'] = [
        { wch: 30 }, { wch: 12 }, { wch: 15 }, { wch: 10 },
        { wch: 8 }, { wch: 8 }, { wch: 12 }, { wch: 12 },
        { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 14 }
      ]
      XLSX.utils.book_append_sheet(wb, wsResumen, 'Resumen')

      const nombreArchivo = `Facturacion_Semana${periodo.semana}_${periodo.anio}.xlsx`
      XLSX.writeFile(wb, nombreArchivo)

      showSuccess('Reporte Exportado', `Se descargó: ${nombreArchivo}`)
    } catch (errorCapturado) {
      console.error('[Facturación] No se pudo exportar el reporte:', errorCapturado)
      showError('Error', 'No se pudo exportar el reporte')
    } finally {
      setExportingExcel(false)
    }
  }

  // Preparar preview de SiFactura (30 columnas) - muestra antes de exportar
  async function prepararSiFacturaPreview() {
    // Semana guardada o Vista Previa (recálculo simulado): mismo armado, distinta fuente
    const per = periodo || {
      id: null as unknown as string,
      semana: infoSemana.semana,
      anio: infoSemana.anio,
      fecha_inicio: format(semanaActual.inicio, 'yyyy-MM-dd'),
      fecha_fin: format(semanaActual.fin, 'yyyy-MM-dd'),
    }
    const baseFacts = modoVistaPrevia ? vistaPreviaData : facturacionesFiltradas

    setLoadingSiFacturaPreview(true)
    try {
      // Cargar detalles de facturación para este período
      // Vista Previa: las líneas calculadas en memoria; semana guardada: las de la base
      const detallesFiltrados = modoVistaPrevia
        ? baseFacts.flatMap((f: any) => ((f._detalles || []) as any[]).map((d: any) => ({
          ...d,
          facturacion_conductores: {
            id: f.id, conductor_id: f.conductor_id, conductor_nombre: f.conductor_nombre,
            conductor_dni: f.conductor_dni, conductor_cuit: f.conductor_cuit,
            vehiculo_patente: f.vehiculo_patente, tipo_alquiler: f.tipo_alquiler,
            periodo_id: null, turnos_cobrados: f.turnos_cobrados,
          },
        })))
        : ((await supabase
          .from('facturacion_detalle')
          .select(`
            *,
            facturacion_conductores!inner(
              id, conductor_id, conductor_nombre, conductor_dni, conductor_cuit,
              vehiculo_patente, tipo_alquiler, periodo_id, turnos_cobrados
            )
          `)
          .eq('facturacion_conductores.periodo_id', per.id)).data || [])
      const detallesTyped = detallesFiltrados as any[]

      // Cargar emails de conductores
      const dnis = [...new Set(baseFacts.map(f => f.conductor_dni).filter(Boolean))]
      // Solo conductores de la sede del período (el mismo DNI puede estar en la sede Pruebas)
      const sedeSiFactura = periodo?.sede_id || sedeActualId
      let qCondSiFactura = supabase
        .from('conductores')
        .select('numero_dni, email, monotributo')
        .in('numero_dni', dnis)
      if (sedeSiFactura) qCondSiFactura = qCondSiFactura.eq('sede_id', sedeSiFactura)
      const { data: conductoresData } = await qCondSiFactura

      const emailMap = new Map((conductoresData || []).map((c: any) => [normalizeDni(c.numero_dni), c.email]))
      const monotributoMap = new Map((conductoresData || []).map((c: any) => [normalizeDni(c.numero_dni), c.monotributo === true]))

      // Obtener IDs de detalles ya insertados (para comparar)
      const detallesReferencias = new Set(
        detallesTyped
          .filter((d: any) => d.referencia_id)
          .map((d: any) => d.referencia_id)
      )

      // Cargar conceptos pendientes (no aplicados y no en facturacion_detalle)
      const conductorIds = baseFacts.map(f => f.conductor_id).filter(Boolean)
      const pendientes: ConceptoPendiente[] = []
      // Set paralelo para deduplicación O(1) — evita .some() O(n) dentro de loops
      const pendientesIdsGenerado = new Set<string>()

      // 1. Tickets pendientes
      const { data: ticketsPendientes } = await (supabase
        .from('tickets_favor') as any)
        .select('*, conductor:conductores(nombres, apellidos)')
        .in('conductor_id', conductorIds)
        .eq('estado', 'aprobado')
        .is('periodo_aplicado_id', null)

      for (const t of (ticketsPendientes || []) as any[]) {
        if (!detallesReferencias.has(t.id)) {
          pendientes.push({
            id: t.id,
            tipo: 'ticket',
            conductorId: t.conductor_id,
            conductorNombre: t.conductor?.nombres && t.conductor?.apellidos
              ? `${t.conductor.nombres} ${t.conductor.apellidos}`
              : t.conductor_nombre || 'Sin nombre',
            monto: t.monto,
            descripcion: t.descripcion || t.tipo,
            tabla: 'tickets_favor',
            fechaCreacion: t.created_at,
            creadoPor: t.created_by_name,
            origenDetalle: `Ticket ${t.tipo || ''} - Creado ${t.created_at ? format(parseISO(t.created_at), 'dd/MM/yyyy', { locale: es }) : ''}`
          })
          pendientesIdsGenerado.add(t.id)
        }
      }

      // 2. Penalidades pendientes (NO fraccionadas, filtradas por fecha del período)
      const { data: penalidadesPendientes } = await (supabase
        .from('penalidades') as any)
        .select('*, conductor:conductores(nombres, apellidos), tipos_cobro_descuento(nombre)')
        .in('conductor_id', conductorIds)
        .eq('aplicado', false)
        .eq('rechazado', false)
        .eq('fraccionado', false)
        .eq('semana', per.semana)

      for (const p of (penalidadesPendientes || []) as any[]) {
        if (!detallesReferencias.has(p.id)) {
          pendientes.push({
            id: p.id,
            tipo: 'penalidad',
            conductorId: p.conductor_id,
            conductorNombre: p.conductor?.nombres && p.conductor?.apellidos
              ? `${p.conductor.nombres} ${p.conductor.apellidos}`
              : p.conductor_nombre || 'Sin nombre',
            monto: p.monto || 0,
            descripcion: p.detalle || p.tipos_cobro_descuento?.nombre || 'Penalidad',
            tabla: 'penalidades',
            fechaCreacion: p.created_at,
            creadoPor: p.created_by_name,
            origenDetalle: `Penalidad completa - ${p.tipos_cobro_descuento?.nombre || 'Sin tipo'} - Creado ${p.created_at ? format(parseISO(p.created_at), 'dd/MM/yyyy', { locale: es }) : ''}`,
            penalidadId: p.id,
            tipoPenalidad: p.tipos_cobro_descuento?.nombre,
            motivoPenalidad: p.motivo,
            notasPenalidad: p.notas,
            fechaPenalidad: p.fecha,
            siniestroId: p.siniestro_id
          })
          pendientesIdsGenerado.add(p.id)
        }
      }

      // 2b. Penalidades con categoria NULL (sin tipo asignado) - incluir TODAS, sin importar aplicado
      // Estas fueron marcadas como aplicado por el código viejo, pero nunca tuvieron categoria asignada
      const { data: penalidadesSinTipo } = await (supabase
        .from('penalidades') as any)
        .select('*, conductor:conductores(nombres, apellidos), tipos_cobro_descuento!left(nombre, categoria)')
        .in('conductor_id', conductorIds)
        .eq('rechazado', false)
        .eq('fraccionado', false)
        .eq('semana', per.semana)

      for (const p of (penalidadesSinTipo || []) as any[]) {
        // Solo incluir las que NO tienen categoria (null o el tipo no existe)
        const categoria = p.tipos_cobro_descuento?.categoria
        if (categoria) continue
        // Evitar duplicados — O(1) con Set en lugar de O(n) con .some()
        if (pendientesIdsGenerado.has(p.id)) continue
        if (!detallesReferencias.has(p.id)) {
          pendientes.push({
            id: p.id,
            tipo: 'penalidad',
            conductorId: p.conductor_id,
            conductorNombre: p.conductor?.nombres && p.conductor?.apellidos
              ? `${p.conductor.nombres} ${p.conductor.apellidos}`
              : p.conductor_nombre || 'Sin nombre',
            monto: p.monto || 0,
            descripcion: `[Sin tipo asignado] ${p.detalle || p.tipos_cobro_descuento?.nombre || 'Penalidad'}`,
            tabla: 'penalidades',
            fechaCreacion: p.created_at,
            creadoPor: p.created_by_name,
            origenDetalle: `Penalidad SIN TIPO ASIGNADO - ${p.tipos_cobro_descuento?.nombre || 'Sin tipo'} - Creado ${p.created_at ? format(parseISO(p.created_at), 'dd/MM/yyyy', { locale: es }) : ''}`,
            penalidadId: p.id,
            tipoPenalidad: p.tipos_cobro_descuento?.nombre,
            motivoPenalidad: p.motivo,
            notasPenalidad: p.notas,
            fechaPenalidad: p.fecha,
            siniestroId: p.siniestro_id
          })
          pendientesIdsGenerado.add(p.id)
        }
      }

      // 3. Cobros fraccionados hasta esta semana — cruzar con pagos
      const [cobrosResPend, pagosCobrosResPend] = await Promise.all([
        (supabase
          .from('cobros_fraccionados') as any)
          .select('*, conductor:conductores(nombres, apellidos)')
          .in('conductor_id', conductorIds)
          .or(hastaSemana(per.semana, per.anio)),
        (supabase
          .from('pagos_conductores') as any)
          .select('referencia_id')
          .eq('tipo_cobro', 'cobro_fraccionado')
      ])
      const cobrosPagadosPendIds = new Set(
        (pagosCobrosResPend.data || []).map((p: any) => p.referencia_id).filter(Boolean)
      )
      const cobrosPendientes = (cobrosResPend.data || []).filter((c: any) => c.aplicado !== true && !cobrosPagadosPendIds.has(c.id) && cuotaFacturableEn(c, periodo?.id))

      for (const c of (cobrosPendientes || []) as any[]) {
        if (!detallesReferencias.has(c.id)) {
          pendientes.push({
            id: c.id,
            tipo: 'cobro_fraccionado',
            conductorId: c.conductor_id,
            conductorNombre: c.conductor?.nombres && c.conductor?.apellidos
              ? `${c.conductor.nombres} ${c.conductor.apellidos}`
              : 'Sin nombre',
            monto: (c.monto_cuota > 0 && c.monto_cuota < c.monto_total) ? c.monto_cuota : Math.ceil((c.monto_total || 0) / (c.total_cuotas || 1)),
            descripcion: c.descripcion || `Cuota ${c.numero_cuota} de ${c.total_cuotas}`,
            tabla: 'cobros_fraccionados',
            fechaCreacion: c.created_at,
            creadoPor: c.created_by_name,
            montoTotal: c.monto_total,
            cuotaActual: c.numero_cuota,
            totalCuotas: c.total_cuotas,
            origenDetalle: `Cobro fraccionado - Total: ${formatCurrency(c.monto_total || 0)} en ${c.total_cuotas} cuotas - Creado ${c.created_at ? format(parseISO(c.created_at), 'dd/MM/yyyy', { locale: es }) : ''}`
          })
        }
      }

      // 4. Penalidades cuotas (fraccionadas) hasta esta semana — cruzar con pagos
      const [penCuotasResPend, pagosPenCuotasResPend] = await Promise.all([
        (supabase
          .from('penalidades_cuotas') as any)
          .select('*, penalidad:penalidades(id, conductor_id, conductor_nombre, detalle, monto, notas, fecha, motivo, siniestro_id, created_at, created_by_name, conductor:conductores(nombres, apellidos))')
          .lte('semana', per.semana),
        (supabase
          .from('pagos_conductores') as any)
          .select('referencia_id')
          .eq('tipo_cobro', 'penalidad_cuota')
      ])
      const penCuotasPagadasPendIds = new Set(
        (pagosPenCuotasResPend.data || []).map((p: any) => p.referencia_id).filter(Boolean)
      )
      const penalidadesCuotasPendientes = (penCuotasResPend.data || []).filter((pc: any) => pc.aplicado !== true && !penCuotasPagadasPendIds.has(pc.id))

      for (const pc of (penalidadesCuotasPendientes || []) as any[]) {
        if (!detallesReferencias.has(pc.id) && pc.penalidad?.conductor_id && conductorIds.includes(pc.penalidad.conductor_id)) {
          const conductorNombre = pc.penalidad?.conductor?.nombres && pc.penalidad?.conductor?.apellidos
            ? `${pc.penalidad.conductor.nombres} ${pc.penalidad.conductor.apellidos}`
            : pc.penalidad?.conductor_nombre || 'Sin nombre'
          pendientes.push({
            id: pc.id,
            tipo: 'cobro_fraccionado',
            conductorId: pc.penalidad.conductor_id,
            conductorNombre,
            monto: pc.monto_cuota,
            descripcion: pc.penalidad?.detalle || 'Penalidad fraccionada',
            tabla: 'penalidades_cuotas',
            fechaCreacion: pc.penalidad?.created_at,
            creadoPor: pc.penalidad?.created_by_name,
            montoTotal: pc.penalidad?.monto,
            cuotaActual: pc.numero_cuota,
            totalCuotas: pc.total_cuotas,
            penalidadId: pc.penalidad?.id,
            motivoPenalidad: pc.penalidad?.motivo,
            notasPenalidad: pc.penalidad?.notas,
            fechaPenalidad: pc.penalidad?.fecha,
            siniestroId: pc.penalidad?.siniestro_id
          })
        }
      }

      // Cargar códigos de siniestro para los pendientes que tienen siniestro_id
      const siniestroIds = pendientes.filter(p => p.siniestroId).map(p => p.siniestroId).filter(Boolean) as string[]
      if (siniestroIds.length > 0) {
        const { data: siniestrosData } = await supabase
          .from('siniestros')
          .select('id, codigo')
          .in('id', siniestroIds)

        const siniestroMap = new Map((siniestrosData || []).map((s: any) => [s.id, s.codigo]))
        pendientes.forEach(p => {
          if (p.siniestroId && siniestroMap.has(p.siniestroId)) {
            p.siniestroCodigo = siniestroMap.get(p.siniestroId)
          }
        })
      }

      setConceptosPendientes(pendientes)

      // Crear Set de conductores con saldos pendientes para marcarlos en el preview
      const conductoresConSaldosPendientes = new Set(pendientes.map(p => p.conductorId))

      const filasPreview = armarFilasSiFactura({
        facts: baseFacts,
        detalles: detallesTyped,
        fechaFin: per.fecha_fin,
        emailMap,
        monotributoMap,
        ivaConceptoMap: new Map<string, number>(conceptosNomina.map(c => [c.codigo, c.iva_porcentaje || 0])),
        conductoresConSaldosPendientes,
      })

      if (filasPreview.length === 0) {
        Alerta.fire('Sin datos', 'No hay conceptos para exportar a SiFactura', 'warning')
        return
      }

      setSiFacturaPreviewData(filasPreview)
      setShowSiFacturaPreview(true)

    } catch (errorCapturado) {
      console.error('[Facturación] No se pudo cargar el preview de SiFactura:', errorCapturado)
      showError('Error', 'No se pudo cargar el preview de SiFactura')
    } finally {
      setLoadingSiFacturaPreview(false)
    }
  }

  // Exportar a Excel Facturación (desde el preview)
  async function exportarSiFacturaExcel(
    filteredRows?: FacturacionPreviewRow[],
    filtroFila?: (row: FacturacionPreviewRow) => boolean,
  ) {
    const XLSX = await import('xlsx')
    const filasSemanaVista = filteredRows && filteredRows.length > 0 ? filteredRows : siFacturaPreviewData
    if (filasSemanaVista.length === 0) return

    // Semana que se está viendo + semanas generadas de la sede, para el consolidado
    const semanaVista = periodo ? periodo.semana : getISOWeek(semanaActual.inicio)
    const anioVista = periodo ? periodo.anio : getISOWeekYear(semanaActual.inicio)
    const sedeExport = periodo?.sede_id || sedeActualId || sedeUsuario?.id || null
    const claveSemana = (s: number, a: number) => a * 100 + s
    type OpcionSemana = { semana: number; anio: number; inicio: string; fin: string; estado: string }
    const opciones = new Map<number, OpcionSemana>()
    {
      let q = (supabase.from('periodos_facturacion') as any)
        .select('semana, anio, fecha_inicio, fecha_fin, estado')
        .order('fecha_inicio', { ascending: false })
      if (sedeExport) q = q.eq('sede_id', sedeExport)
      const { data: periodosSede } = await q
      for (const p of (periodosSede || []) as OpcionSemana[]) {
        opciones.set(claveSemana(p.semana, p.anio), {
          semana: p.semana, anio: p.anio, inicio: (p as any).fecha_inicio, fin: (p as any).fecha_fin, estado: p.estado,
        })
      }
      opciones.set(claveSemana(semanaVista, anioVista), {
        semana: semanaVista,
        anio: anioVista,
        inicio: periodo?.fecha_inicio || format(semanaActual.inicio, 'yyyy-MM-dd'),
        fin: periodo?.fecha_fin || format(semanaActual.fin, 'yyyy-MM-dd'),
        estado: periodo?.estado || 'abierto',
      })
    }
    // De la más vieja a la más nueva: así quedan en el Excel, de arriba hacia abajo
    const listaSemanas = [...opciones.entries()].sort((x, y) => x[0] - y[0])

    // Tope por descarga: cada semana es una consulta más, así no se hace eterna
    const MAX_SEMANAS_EXPORT = 5
    let elegidas = [claveSemana(semanaVista, anioVista)]
    if (listaSemanas.length > 1) {
      const fmtDia = (f: string) => format(parseISO(f), 'dd/MM')
      const anios = [...new Set(listaSemanas.map(([, o]) => o.anio))].sort((x, y) => y - x)
      const items = listaSemanas.map(([clave, o]) => `
        <label data-anio="${o.anio}" style="display:${o.anio === anioVista ? 'flex' : 'none'};align-items:center;gap:10px;padding:7px 10px;border-radius:6px;cursor:pointer;font-size:13px;">
          <input type="checkbox" class="exp-semana" value="${clave}" ${clave === claveSemana(semanaVista, anioVista) ? 'checked' : ''} style="accent-color:#ff0033;width:15px;height:15px;">
          <span style="font-weight:600;min-width:44px;">S${o.semana}</span>
          <span style="color:#6B7280;">${fmtDia(o.inicio)} al ${fmtDia(o.fin)}/${o.anio}</span>
          <span style="margin-left:auto;font-size:11px;color:${o.estado === 'cerrado' ? '#6B7280' : '#16a34a'};">${o.estado === 'cerrado' ? 'Cerrada' : 'Abierta'}</span>
        </label>`).join('')
      const r = await Alerta.fire({
        title: 'Exportar facturación',
        html: `<div style="text-align:left;">
          <p style="margin:0 0 8px 0;font-size:12px;color:#6B7280;">Elegí hasta ${MAX_SEMANAS_EXPORT} semanas. Van en un solo Excel, una debajo de la otra, de la más vieja a la más nueva.</p>
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
            <label for="exp-anio" style="font-size:12px;color:#374151;font-weight:500;">Año</label>
            <select id="exp-anio" style="padding:5px 8px;border:1px solid #D1D5DB;border-radius:6px;font-size:13px;">
              ${anios.map(a => `<option value="${a}" ${a === anioVista ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
            <span id="exp-elegidas" style="margin-left:auto;font-size:12px;color:#6B7280;"></span>
          </div>
          <div class="exp-semanas" style="max-height:320px;overflow-y:auto;border:1px solid #E5E7EB;border-radius:8px;padding:4px;">${items}</div>
        </div>`,
        showCancelButton: true,
        confirmButtonText: 'Descargar',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#ff0033',
        width: 420,
        didOpen: () => {
          const popup = Alerta.getPopup()
          if (!popup) return
          // Lo elegido (también de otros años) se ve arriba a la derecha; con el tope
          // alcanzado, el resto queda deshabilitado
          const contar = () => {
            const tildadas = [...popup.querySelectorAll<HTMLInputElement>('input.exp-semana:checked')]
            const lleno = tildadas.length >= MAX_SEMANAS_EXPORT
            popup.querySelectorAll<HTMLInputElement>('input.exp-semana').forEach(el => {
              el.disabled = lleno && !el.checked
              const label = el.closest('label')
              if (label) { label.style.opacity = el.disabled ? '0.45' : '1'; label.style.cursor = el.disabled ? 'not-allowed' : 'pointer' }
            })
            const marcadas = tildadas
              .map(el => Number(el.value))
              .sort((x, y) => x - y)
              .map(c => `S${c % 100}${Math.floor(c / 100) !== anioVista ? `/${Math.floor(c / 100)}` : ''}`)
            const etiqueta = popup.querySelector<HTMLElement>('#exp-elegidas')
            if (etiqueta) {
              etiqueta.textContent = marcadas.length
                ? `${marcadas.length}/${MAX_SEMANAS_EXPORT}: ${marcadas.join(', ')}`
                : 'Ninguna elegida'
            }
          }
          popup.querySelectorAll('input.exp-semana').forEach(el => el.addEventListener('change', contar))
          popup.querySelector<HTMLSelectElement>('#exp-anio')?.addEventListener('change', (e) => {
            const anio = (e.target as HTMLSelectElement).value
            popup.querySelectorAll<HTMLElement>('label[data-anio]').forEach(l => {
              l.style.display = l.dataset.anio === anio ? 'flex' : 'none'
            })
          })
          contar()
          // Que se vea la semana que se está viendo (ya marcada)
          popup.querySelector<HTMLElement>('input.exp-semana:checked')
            ?.closest('label')?.scrollIntoView({ block: 'nearest' })
        },
        preConfirm: () => {
          const marcadas = [...(Alerta.getPopup()?.querySelectorAll<HTMLInputElement>('input.exp-semana:checked') || [])]
            .map(el => Number(el.value))
          if (marcadas.length === 0) {
            Alerta.showValidationMessage('Elegí al menos una semana')
            return false
          }
          if (marcadas.length > MAX_SEMANAS_EXPORT) {
            Alerta.showValidationMessage(`Máximo ${MAX_SEMANAS_EXPORT} semanas por descarga`)
            return false
          }
          return marcadas
        },
      })
      if (!r.isConfirmed || !Array.isArray(r.value)) return
      elegidas = (r.value as number[]).sort((x, y) => x - y)
    }

    setExportingSiFactura(true)
    try {
      // Filas de cada semana elegida, en orden. La semana que se está viendo va tal cual
      // (con lo editado y los filtros); las otras se arman desde la base con los mismos filtros.
      const ivaConceptoMap = new Map<string, number>(conceptosNomina.map(c => [c.codigo, c.iva_porcentaje || 0]))
      const sinFacturacion: string[] = []
      const dataToExport: FacturacionPreviewRow[] = []
      for (const clave of elegidas) {
        const o = opciones.get(clave)
        if (!o) continue
        if (clave === claveSemana(semanaVista, anioVista)) {
          dataToExport.push(...filasSemanaVista)
          continue
        }
        const filas = await cargarFilasSiFacturaDeSemana(o.semana, o.anio, sedeExport, ivaConceptoMap)
        if (!filas || filas.length === 0) {
          sinFacturacion.push(`S${o.semana}`)
          continue
        }
        dataToExport.push(...(filtroFila ? filas.filter(filtroFila) : filas))
      }
      if (dataToExport.length === 0) {
        showWarning('Sin datos', 'Las semanas elegidas no tienen líneas para exportar')
        return
      }
      // Cada semana va tal cual saldría sola (con su numeración), una debajo de la otra
      const wb = XLSX.utils.book_new()

      // Headers SiFactura (sin descripciones)
      const headers = [
        'N°',
        'FECHA EMISION',
        'FECHA VENCIMIENTO',
        'PUNTO DE VENTA',
        'TIPO FACTURA',
        'TIPO DOCUMENTO',
        'NUMERO CUIL',
        'NUMERO DNI',
        'TOTAL',
        'COBRADO',
        'CONDICION IVA',
        'CONDICION DE VENTA',
        'RAZON SOCIAL',
        'DOMICILIO',
        'CODIGO PRODUCTO',
        'DESCRIPCION ADICIONAL',
        'EMAIL',
        'NOTA',
        'MONEDA',
        'TIPO DE CAMBIO',
        'NETO GRAVADO',
        'IMP IVA 21%',
        'EXENTO',
        'TOTAL ',
        'IVA PORCENTAJE',
        'GENERAR ASIENTO',
        'CTA DEBITO',
        'CTA CREDITO',
        'REFERENCIA',
        'CHECK'
      ]

      // Convertir preview data a formato array para Excel
      const filasExport = dataToExport.map(row => [
        row.numero,
        row.fechaEmision,
        row.fechaVencimiento,
        row.puntoVenta,
        row.tipoFactura,
        row.tipoDocumento,
        row.numeroCuil,
        row.numeroDni,
        row.total,
        row.cobrado,
        row.condicionIva,
        row.condicionVenta,
        row.razonSocial,
        row.domicilio,
        row.codigoProducto,
        row.descripcionAdicional,
        row.email,
        row.nota,
        row.moneda,
        row.tipoCambio,
        row.netoGravado,
        row.ivaAmount,
        row.exento,
        row.totalRepetido,
        row.ivaPorcentaje,
        row.generarAsiento,
        row.cuentaDebito,
        row.cuentaCredito,
        row.referencia,
        row.check
      ])

      const wsData = [headers, ...filasExport]
      const ws = XLSX.utils.aoa_to_sheet(wsData)

      // Ajustar anchos de columna
      ws['!cols'] = [
        { wch: 5 }, { wch: 12 }, { wch: 12 }, { wch: 8 }, { wch: 12 },
        { wch: 10 }, { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 10 },
        { wch: 20 }, { wch: 12 }, { wch: 30 }, { wch: 15 }, { wch: 8 },
        { wch: 40 }, { wch: 25 }, { wch: 15 }, { wch: 6 }, { wch: 8 },
        { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 },
        { wch: 8 }, { wch: 10 }, { wch: 10 }, { wch: 8 }, { wch: 8 }
      ]

      XLSX.utils.book_append_sheet(wb, ws, 'Encabezado ')

      const primera = opciones.get(elegidas[0])!
      const ultima = opciones.get(elegidas[elegidas.length - 1])!
      const nombreArchivo = elegidas.length === 1
        ? `Facturacion_Semana${primera.semana}_${primera.anio}.xlsx`
        : primera.anio === ultima.anio
          ? `Facturacion_S${primera.semana}-S${ultima.semana}_${primera.anio}.xlsx`
          : `Facturacion_S${primera.semana}_${primera.anio}-S${ultima.semana}_${ultima.anio}.xlsx`
      XLSX.writeFile(wb, nombreArchivo)

      showSuccess('Facturación Exportada', `Se descargó: ${nombreArchivo} (${filasExport.length} líneas)`)
      if (sinFacturacion.length > 0) {
        showWarning('Semanas sin facturación', `${sinFacturacion.join(', ')} no tiene facturación generada en esta sede y no se incluyó`)
      }
    } catch (errorCapturado) {
      console.error('[Facturación] No se pudo exportar el reporte de facturación:', errorCapturado)
      showError('Error', 'No se pudo exportar el reporte de facturación')
    } finally {
      setExportingSiFactura(false)
    }
  }


  // Preparar datos para RIT Preview (formato Bruno Timoteo)
  async function prepareRITPreview() {
    if (!periodo) return

    setLoadingRITPreview(true)
    try {
      // Cargar detalles de facturación con información del conductor
      const { data: detalles, error } = await supabase
        .from('facturacion_detalle')
        .select(`
          *,
          facturacion_conductores!inner(
            id,
            conductor_id,
            conductor_nombre,
            conductor_dni,
            conductor_cuit,
            vehiculo_patente,
            tipo_alquiler,
            turnos_cobrados,
            periodo_id,
            subtotal_alquiler,
            subtotal_garantia,
            subtotal_cargos,
            subtotal_descuentos,
            saldo_anterior,
            monto_mora,
            total_a_pagar
          )
        `)
        .eq('facturacion_conductores.periodo_id', periodo.id)

      if (error) throw error

      // Filtrar por período actual
      const detallesFiltrados = (detalles || []).filter(
        (d: any) => d.facturacion_conductores?.periodo_id === periodo.id
      )

      // Agrupar por conductor
      const conductoresMap = new Map<string, any>()
      detallesFiltrados.forEach((det: any) => {
        const fc = det.facturacion_conductores
        if (!fc) return

        if (!conductoresMap.has(fc.id)) {
          conductoresMap.set(fc.id, {
            facturacion: fc,
            detalles: []
          })
        }
        conductoresMap.get(fc.id).detalles.push(det)
      })

      // Cargar información de garantías para número de cuota
      // Nota: conductor_id puede ser NULL (importado desde histórico), usamos conductor_nombre como clave
      // Solo garantías de la sede del período (o sin sede cargada): la clave es el nombre
      const sedeGarantiasRIT = periodo.sede_id || sedeActualId
      let qGarantiasRIT = supabase
        .from('garantias_conductores')
        .select('conductor_id, conductor_nombre, cuotas_pagadas, cuotas_totales, estado, monto_pagado, monto_total')
      if (sedeGarantiasRIT) qGarantiasRIT = qGarantiasRIT.or(`sede_id.eq.${sedeGarantiasRIT},sede_id.is.null`)
      const { data: garantias } = await qGarantiasRIT

      const garantiasMap = new Map<string, { cuotas_pagadas: number; cuotas_totales: number; estado: string; monto_pagado: number; monto_total: number }>(
        (garantias || []).map((g: any) => [g.conductor_nombre?.toLowerCase().trim() || '', g])
      )

      // Convertir a formato RITPreviewRow
      const previewData: RITPreviewRow[] = []

      conductoresMap.forEach((data, facturacionId) => {
        const fc = data.facturacion
        const detallesArr = data.detalles

        // Buscar valores específicos en detalles
        let valorPeaje = 0
        let excesoKm = 0
        let valorMultas = 0
        let descuentoRepuestos = 0
        let ticketsFavor = 0
        let comisionReferido = 0

        detallesArr.forEach((det: any) => {
          const codigo = det.concepto_codigo
          const total = det.total || 0

          if (codigo === 'P005') valorPeaje += total
          else if (codigo === 'P006') excesoKm += total
          else if (codigo === 'P007') valorMultas += total
          else if (codigo === 'P008') descuentoRepuestos += total
          else if (codigo === 'P004') {
            // P004 puede ser tickets o comisión por referido
            if (det.concepto_descripcion?.toLowerCase().includes('referido')) {
              comisionReferido += total
            } else {
              ticketsFavor += total
            }
          }
        })

        // Obtener número de cuota de garantía (formato: "X de Y")
        // X = cuota actual a pagar (cuotas_pagadas + 1)
        // Buscar por nombre (conductor_id puede ser NULL en garantías importadas)
        const conductorNombreKey = (fc.conductor_nombre || '').toLowerCase().trim()
        const garantia = garantiasMap.get(conductorNombreKey)
        let numeroCuota = 'NA'
        if (fc.subtotal_garantia > 0) {
          if (garantia) {
            // Si garantía completada, mostrar NA
            if (garantia.estado === 'completada' || garantia.monto_pagado >= garantia.monto_total) {
              numeroCuota = 'NA'
            } else {
              // Conductor con registro de garantía: mostrar siguiente cuota a pagar
              const cuotaActual = garantia.cuotas_pagadas + 1
              numeroCuota = `${cuotaActual}`
            }
          } else {
            // Conductor nuevo sin registro: primera cuota
            numeroCuota = `1`
          }
        }

        const row: RITPreviewRow = {
          id: facturacionId,
          semana: `S${periodo.semana}`,
          corte: `${format(parseISO(periodo.fecha_inicio), 'dd/MM')} - ${format(parseISO(periodo.fecha_fin), 'dd/MM/yyyy')}`,
          conductor: fc.conductor_nombre,
          dni: fc.conductor_dni || '',
          cuit: fc.conductor_cuit || '',
          patente: fc.vehiculo_patente || '',
          tipo: fc.tipo_alquiler,
          valorAlquiler: fc.subtotal_alquiler || 0,
          detalleTurno: fc.turnos_cobrados || 0,
          cuotaGarantia: fc.subtotal_garantia || 0,
          numeroCuota,
          valorPeaje,
          excesoKm,
          valorMultas,
          descuentoRepuestos,
          interes5: fc.monto_mora || 0,
          ticketsFavor,
          comisionReferido,
          totalPagar: fc.total_a_pagar || 0,
          conductorId: fc.conductor_id,
          tipoAlquiler: fc.tipo_alquiler,
          saldoAnterior: fc.saldo_anterior || 0
        }

        previewData.push(row)
      })

      // Ordenar por conductor
      previewData.sort((a, b) => a.conductor.localeCompare(b.conductor))

      setRitPreviewData(previewData)
      setShowRITPreview(true)

    } catch (errorCapturado) {
      console.error('[Facturación] No se pudo cargar los datos del preview:', errorCapturado)
      showError('Error', 'No se pudo cargar los datos del preview')
    } finally {
      setLoadingRITPreview(false)
    }
  }

  // Sincronizar cambios del preview RIT con la BD (deshabilitado - previews son solo lectura)
  async function syncRITChanges(updatedData: RITPreviewRow[]): Promise<boolean> {
    if (!periodo) return false

    try {
      // Actualizar cada facturacion_conductores con los nuevos valores
      for (const row of updatedData) {
        // 1. Actualizar facturacion_conductores principal
        const { error } = await (supabase
          .from('facturacion_conductores') as any)
          .update({
            subtotal_alquiler: row.valorAlquiler,
            turnos_cobrados: row.detalleTurno,
            subtotal_garantia: row.cuotaGarantia,
            monto_mora: row.interes5,
            subtotal_descuentos: row.ticketsFavor + row.comisionReferido + row.descuentoRepuestos,
            total_a_pagar: row.totalPagar
          })
          .eq('id', row.id)

        if (error) {
          throw error
        }

        // 2. Upsert detalles - P005 Peajes
        if (row.valorPeaje > 0) {
          const { data: existeP005 } = await (supabase
            .from('facturacion_detalle') as any)
            .select('id')
            .eq('facturacion_id', row.id)
            .eq('concepto_codigo', 'P005')
            .single()

          if (existeP005) {
            await (supabase.from('facturacion_detalle') as any)
              .update({ total: row.valorPeaje, subtotal: row.valorPeaje })
              .eq('id', existeP005.id)
          } else {
            await (supabase.from('facturacion_detalle') as any)
              .insert({
                facturacion_id: row.id,
                concepto_codigo: 'P005',
                concepto_descripcion: 'Peajes',
                cantidad: 1,
                precio_unitario: row.valorPeaje,
                subtotal: row.valorPeaje,
                iva_porcentaje: 0,
                iva_monto: 0,
                total: row.valorPeaje,
                es_credito: false
              })
          }
        }

        // 3. Upsert detalles - P006 Exceso KM (precio ya incluye IVA, extraer dinámicamente)
        if (row.excesoKm > 0) {
          const ivaPctP006 = conceptosNomina.find(c => c.codigo === 'P006')?.iva_porcentaje || 0
          const netoExceso = ivaPctP006 > 0 ? Math.round((row.excesoKm / (1 + ivaPctP006 / 100)) * 100) / 100 : row.excesoKm
          const ivaExceso = Math.round((row.excesoKm - netoExceso) * 100) / 100

          const { data: existeP006 } = await (supabase
            .from('facturacion_detalle') as any)
            .select('id')
            .eq('facturacion_id', row.id)
            .eq('concepto_codigo', 'P006')
            .single()

          if (existeP006) {
            await (supabase.from('facturacion_detalle') as any)
              .update({ total: row.excesoKm, subtotal: netoExceso, iva_porcentaje: ivaPctP006, iva_monto: ivaExceso })
              .eq('id', existeP006.id)
          } else {
            await (supabase.from('facturacion_detalle') as any)
              .insert({
                facturacion_id: row.id,
                concepto_codigo: 'P006',
                concepto_descripcion: 'Exceso de Kilometraje',
                cantidad: 1,
                precio_unitario: row.excesoKm,
                subtotal: netoExceso,
                iva_porcentaje: ivaPctP006,
                iva_monto: ivaExceso,
                total: row.excesoKm,
                es_credito: false
              })
          }
        }

        // 4. Upsert detalles - P007 Multas/Penalidades
        if (row.valorMultas > 0) {
          const { data: existeP007 } = await (supabase
            .from('facturacion_detalle') as any)
            .select('id')
            .eq('facturacion_id', row.id)
            .eq('concepto_codigo', 'P007')
            .single()

          if (existeP007) {
            await (supabase.from('facturacion_detalle') as any)
              .update({ total: row.valorMultas, subtotal: row.valorMultas })
              .eq('id', existeP007.id)
          } else {
            await (supabase.from('facturacion_detalle') as any)
              .insert({
                facturacion_id: row.id,
                concepto_codigo: 'P007',
                concepto_descripcion: 'Multas y Penalidades',
                cantidad: 1,
                precio_unitario: row.valorMultas,
                subtotal: row.valorMultas,
                iva_porcentaje: 0,
                iva_monto: 0,
                total: row.valorMultas,
                es_credito: false
              })
          }
        }

        // 5. Upsert detalles - P008 Descuento Repuestos
        if (row.descuentoRepuestos > 0) {
          const { data: existeP008 } = await (supabase
            .from('facturacion_detalle') as any)
            .select('id')
            .eq('facturacion_id', row.id)
            .eq('concepto_codigo', 'P008')
            .single()

          if (existeP008) {
            await (supabase.from('facturacion_detalle') as any)
              .update({ total: row.descuentoRepuestos, subtotal: row.descuentoRepuestos })
              .eq('id', existeP008.id)
          } else {
            await (supabase.from('facturacion_detalle') as any)
              .insert({
                facturacion_id: row.id,
                concepto_codigo: 'P008',
                concepto_descripcion: 'Descuento Repuestos',
                cantidad: 1,
                precio_unitario: row.descuentoRepuestos,
                subtotal: row.descuentoRepuestos,
                iva_porcentaje: 0,
                iva_monto: 0,
                total: row.descuentoRepuestos,
                es_credito: true
              })
          }
        }

        // 6. Upsert detalles - P004 Tickets a Favor
        if (row.ticketsFavor > 0) {
          const { data: existeP004 } = await (supabase
            .from('facturacion_detalle') as any)
            .select('id')
            .eq('facturacion_id', row.id)
            .eq('concepto_codigo', 'P004')
            .ilike('concepto_descripcion', '%ticket%')
            .single()

          if (existeP004) {
            await (supabase.from('facturacion_detalle') as any)
              .update({ total: row.ticketsFavor, subtotal: row.ticketsFavor })
              .eq('id', existeP004.id)
          } else {
            await (supabase.from('facturacion_detalle') as any)
              .insert({
                facturacion_id: row.id,
                concepto_codigo: 'P004',
                concepto_descripcion: 'Tickets a Favor',
                cantidad: 1,
                precio_unitario: row.ticketsFavor,
                subtotal: row.ticketsFavor,
                iva_porcentaje: 0,
                iva_monto: 0,
                total: row.ticketsFavor,
                es_credito: true
              })
          }
        }

        // 7. Upsert detalles - P004 Comisión Referido
        if (row.comisionReferido > 0) {
          const { data: existeRef } = await (supabase
            .from('facturacion_detalle') as any)
            .select('id')
            .eq('facturacion_id', row.id)
            .eq('concepto_codigo', 'P004')
            .ilike('concepto_descripcion', '%referido%')
            .single()

          if (existeRef) {
            await (supabase.from('facturacion_detalle') as any)
              .update({ total: row.comisionReferido, subtotal: row.comisionReferido })
              .eq('id', existeRef.id)
          } else {
            await (supabase.from('facturacion_detalle') as any)
              .insert({
                facturacion_id: row.id,
                concepto_codigo: 'P004',
                concepto_descripcion: 'Comisión por Referido',
                cantidad: 1,
                precio_unitario: row.comisionReferido,
                subtotal: row.comisionReferido,
                iva_porcentaje: 0,
                iva_monto: 0,
                total: row.comisionReferido,
                es_credito: true
              })
          }
        }

        // 8. Actualizar garantía del conductor si cambió la cuota
        if (row.cuotaGarantia > 0 && row.numeroCuota && row.numeroCuota !== 'NA') {
          const matchCuota = row.numeroCuota.match(/(\d+)\s*de\s*(\d+)/)
          if (matchCuota) {
            const cuotaActual = parseInt(matchCuota[1])
            const cuotasTotales = parseInt(matchCuota[2])
            const cuotasPagadas = cuotaActual - 1

            const conductorNombreKey = row.conductor.toLowerCase().trim()
            const sedeGarantiaSync = periodo.sede_id || sedeActualId
            let qGarantiaSync = (supabase
              .from('garantias_conductores') as any)
              .select('id, cuotas_pagadas, monto_total, monto_pagado')
              .ilike('conductor_nombre', `%${conductorNombreKey.split(' ')[0]}%`)
            if (sedeGarantiaSync) qGarantiaSync = qGarantiaSync.or(`sede_id.eq.${sedeGarantiaSync},sede_id.is.null`)
            const { data: garantiaExistente } = await qGarantiaSync.single()

            if (garantiaExistente) {
              const nuevoMontoPagado = cuotasPagadas * row.cuotaGarantia
              const montoTotal = garantiaExistente.monto_total || (cuotasTotales * row.cuotaGarantia)
              await (supabase.from('garantias_conductores') as any)
                .update({
                  cuotas_pagadas: cuotasPagadas,
                  monto_pagado: nuevoMontoPagado,
                  estado: nuevoMontoPagado >= montoTotal ? 'completada' : 'en_curso'
                })
                .eq('id', garantiaExistente.id)
            }
          }
        }
      }

      // Actualizar totales del período
      const totalNeto = updatedData.reduce((sum, r) => sum + r.totalPagar, 0)
      const totalCargos = updatedData.reduce((sum, r) =>
        sum + r.valorAlquiler + r.cuotaGarantia + r.valorPeaje + r.excesoKm + r.valorMultas + r.interes5, 0)
      const totalDescuentos = updatedData.reduce((sum, r) =>
        sum + r.ticketsFavor + r.comisionReferido + r.descuentoRepuestos, 0)

      await (supabase
        .from('periodos_facturacion') as any)
        .update({
          total_cargos: totalCargos,
          total_descuentos: totalDescuentos,
          total_neto: totalNeto
        })
        .eq('id', periodo.id)

      // Recargar datos
      await cargarFacturacion()

      return true
    } catch (errorCapturado) {
      console.error('[Facturación] No se pudieron guardar los cambios:', errorCapturado)
      showError('Error', 'No se pudieron guardar los cambios')
      return false
    }
  }

  // Sincronizar cambios de FacturacionPreviewTable a la BD
  async function syncFacturacionChanges(updatedData: FacturacionPreviewRow[]): Promise<boolean> {
    if (!periodo) return false

    try {
      // 1. Procesar filas eliminadas
      const deletedRows = updatedData.filter(row => row.isDeleted && row.detalleId)
      for (const row of deletedRows) {
        const { error } = await (supabase
          .from('facturacion_detalle') as any)
          .delete()
          .eq('id', row.detalleId)

        if (error) throw error
      }

      // 2. Procesar filas nuevas (ajustes manuales)
      const newRows = updatedData.filter(row => row.isNew && !row.isDeleted)
      for (const row of newRows) {
        if (!row.facturacionId) {
          // Buscar en TODAS las facturaciones (no filtradas por UI)
          const facturacion = facturaciones.find(f => f.conductor_id === row.conductorId)
          if (facturacion) {
            row.facturacionId = facturacion.id
          } else if (periodo && row.conductorId) {
            // Verificar si ya existe un registro (por si un sync previo creó uno parcialmente)
            const { data: existente } = await (supabase
              .from('facturacion_conductores') as any)
              .select('id')
              .eq('periodo_id', periodo.id)
              .eq('conductor_id', row.conductorId)
              .maybeSingle()

            if (existente) {
              row.facturacionId = existente.id
            } else {
              // Conductor nuevo: crear facturacion_conductores
              const montoTotal = Math.abs(row.total)
              const { data: newFact, error: errNewFact } = await (supabase
                .from('facturacion_conductores') as any)
                .insert({
                  periodo_id: periodo.id,
                  conductor_id: row.conductorId,
                  conductor_nombre: row.razonSocial,
                  conductor_dni: row.numeroDni,
                  conductor_cuit: row.numeroCuil || null,
                  vehiculo_id: null,
                  vehiculo_patente: null,
                  tipo_alquiler: 'CARGO',
                  turnos_base: 0,
                  turnos_cobrados: 0,
                  factor_proporcional: 0,
                  subtotal_alquiler: 0,
                  subtotal_garantia: 0,
                  subtotal_cargos: montoTotal,
                  subtotal_descuentos: 0,
                  subtotal_neto: montoTotal,
                  saldo_anterior: 0,
                  dias_mora: 0,
                  monto_mora: 0,
                  total_a_pagar: montoTotal,
                  estado: 'calculado'
                })
                .select('id')
                .single()

              if (errNewFact) throw errNewFact
              row.facturacionId = newFact.id
            }
          } else {
            continue
          }
        }

        // Determinar si es descuento basado en el total negativo
        const esDescuento = row.total < 0
        const montoAbsoluto = Math.abs(row.total)
        const netoAbsoluto = Math.abs(row.netoGravado)
        const ivaAbsoluto = Math.abs(row.ivaAmount)

        const { error } = await (supabase
          .from('facturacion_detalle') as any)
          .insert({
            facturacion_id: row.facturacionId,
            concepto_codigo: row.codigoProducto,
            concepto_descripcion: row.descripcionAdicional || `Ajuste Manual - ${row.codigoProducto}`,
            cantidad: 1,
            precio_unitario: montoAbsoluto,
            subtotal: netoAbsoluto > 0 ? netoAbsoluto : montoAbsoluto,
            iva_porcentaje: parseFloat(row.ivaPorcentaje?.replace('IVA_', '') || '0') || 0,
            iva_monto: ivaAbsoluto,
            total: montoAbsoluto,
            es_descuento: esDescuento,
            referencia_id: null,
            referencia_tipo: 'ajuste_manual'
          })

        if (error) throw error
      }

      // 3. Actualizar filas existentes modificadas (solo las que fueron editadas y tienen detalleId)
      const existingRows = updatedData.filter(row => !row.isNew && !row.isDeleted && row.detalleId && row.isModified)
      for (const row of existingRows) {
        const { error } = await (supabase
          .from('facturacion_detalle') as any)
          .update({
            total: Math.abs(row.total),
            subtotal: row.netoGravado > 0 ? Math.abs(row.netoGravado) : Math.abs(row.exento),
            iva_monto: Math.abs(row.ivaAmount),
            concepto_descripcion: row.descripcionAdicional
          })
          .eq('id', row.detalleId)

        if (error) throw error
      }

      // Recargar datos para reflejar los cambios
      await cargarFacturacion()

      // Recargar el preview con los datos actualizados
      await prepararSiFacturaPreview()

      return true
    } catch (err: unknown) {
      let msg = 'Error desconocido'
      if (err instanceof Error) {
        msg = err.message
      } else if (err && typeof err === 'object' && 'message' in err) {
        msg = String((err as { message: string }).message)
      } else if (err && typeof err === 'object' && 'details' in err) {
        msg = String((err as { details: string }).details)
      } else if (typeof err === 'string') {
        msg = err
      } else {
        try { msg = JSON.stringify(err) } catch { msg = String(err) }
      }
      showError('Error', `No se pudieron guardar los cambios: ${msg}`)
      return false
    }
  }

  // Enlazar concepto pendiente a facturacion_detalle
  async function enlazarConceptoPendiente(pendiente: ConceptoPendiente, codigoProducto: string): Promise<boolean> {
    if (!periodo) return false

    try {
      // Buscar facturacion_conductores para este conductor
      const facturacion = facturacionesFiltradas.find(f => f.conductor_id === pendiente.conductorId)
      if (!facturacion) {
        showError('Error', 'No se encontró la facturación del conductor')
        return false
      }

      // Determinar IVA dinámicamente desde conceptos_nomina
      const ivaPct = conceptosNomina.find(c => c.codigo === codigoProducto)?.iva_porcentaje || 0
      const subtotal = ivaPct > 0 ? Math.round((pendiente.monto / (1 + ivaPct / 100)) * 100) / 100 : pendiente.monto
      const ivaMonto = Math.round((pendiente.monto - subtotal) * 100) / 100

      // Insertar en facturacion_detalle
      const { error: insertError } = await (supabase
        .from('facturacion_detalle') as any)
        .insert({
          facturacion_id: facturacion.id,
          concepto_codigo: codigoProducto,
          concepto_descripcion: pendiente.descripcion,
          cantidad: 1,
          precio_unitario: pendiente.monto,
          subtotal: subtotal,
          iva_porcentaje: ivaPct,
          iva_monto: ivaMonto,
          total: pendiente.monto,
          es_descuento: pendiente.tipo === 'ticket',
          referencia_id: pendiente.id,
          referencia_tipo: pendiente.tipo
        })

      if (insertError) throw insertError

      // Marcar como aplicado en la tabla origen
      if (pendiente.tabla === 'tickets_favor') {
        await (supabase.from('tickets_favor') as any)
          .update({
            estado: 'aplicado',
            periodo_aplicado_id: periodo.id,
            fecha_aplicacion: new Date().toISOString()
          })
          .eq('id', pendiente.id)
      } else if (pendiente.tabla === 'penalidades') {
        await (supabase.from('penalidades') as any)
          .update({ aplicado: true, fecha_aplicacion: new Date().toISOString() })
          .eq('id', pendiente.id)
      } else if (pendiente.tabla === 'cobros_fraccionados') {
        await (supabase.from('cobros_fraccionados') as any)
          .update({ aplicado: true, fecha_aplicacion: new Date().toISOString() })
          .eq('id', pendiente.id)
      }

      // Recargar datos
      await prepararSiFacturaPreview()

      return true
    } catch (errorCapturado) {
      console.error('[Facturación] No se pudo enlazar el concepto:', errorCapturado)
      showError('Error', 'No se pudo enlazar el concepto')
      return false
    }
  }

  // Exportar Vista Previa a Excel - Formato RIT (deshabilitado en Vista Previa)
  /* async function exportarVistaPreviaExcel() {
    if (vistaPreviaData.length === 0) {
      Alerta.fire('Sin datos', 'No hay datos para exportar', 'warning')
      return
    }

    setExportingExcel(true)
    try {
      // Filtrar datos según filtros actuales
      const dataToExport = vistaPreviaData.filter(f => {
        if (buscarConductor) {
          const search = buscarConductor.toLowerCase()
          if (!f.conductor_nombre.toLowerCase().includes(search) &&
              !f.conductor_dni?.toLowerCase().includes(search) &&
              !f.vehiculo_patente?.toLowerCase().includes(search)) {
            return false
          }
        }
        return true
      })

      const fechaInicio = format(semanaActual.inicio, 'dd/MM/yyyy')
      const fechaFin = format(semanaActual.fin, 'dd/MM/yyyy')

      const wb = XLSX.utils.book_new()

      // HOJA RIT: Formato para contabilidad - cada fila es un concepto por conductor
      const ritData: (string | number)[][] = [
        [
          'Fecha Emisión', 'Fecha Vto', 'Pto Venta', 'Tipo Factura',
          'CUIT', 'DNI', 'Condición IVA', 'Condición Venta', 'Razón Social',
          'Código Prod', 'Descripción', 'Cantidad', 'Neto Gravado', 'IVA 21%', 'Total Importe',
          'Cobrado', 'Tipo Nota', 'Moneda', 'Tipo Cambio'
        ]
      ]

      // IVA dinámico por concepto desde conceptos_nomina
      const getIvaPct = (codigo: string) => conceptosNomina.find(c => c.codigo === codigo)?.iva_porcentaje || 0
      const extraerNeto = (total: number, ivaPct: number) => ivaPct > 0 ? Math.round((total / (1 + ivaPct / 100)) * 100) / 100 : total

      // Monotributo de cada conductor (define factura A o B)
      const dnisExport = [...new Set(dataToExport.map(f => f.conductor_dni).filter(Boolean))]
      const { data: monotributoData } = await supabase
        .from('conductores')
        .select('numero_dni, monotributo')
        .in('numero_dni', dnisExport)
      const monotributoMap = new Map((monotributoData || []).map((c: { numero_dni: string; monotributo: boolean | null }) => [normalizeDni(c.numero_dni), c.monotributo === true]))

      dataToExport.forEach(f => {
        // Tipo de factura: A solo con monotributo y CUIT completo (ver utils/tipoFactura)
        const tieneCuit = esFacturaA(f.conductor_cuit, monotributoMap.get(normalizeDni(f.conductor_dni)))
        const tipoFactura = tieneCuit ? 'A' : 'B'
        const condicionIva = tieneCuit ? 'Responsable Inscripto' : 'Consumidor Final'

        // P001/P002 - Alquiler (IVA dinámico desde conceptos_nomina)
        if (f.subtotal_alquiler > 0) {
          const codigoAlquiler = f.tipo_alquiler === 'CARGO' ? 'P002' : 'P001'
          const descAlquiler = f.tipo_alquiler === 'CARGO' ? 'Alquiler a Cargo' : 'Alquiler Turno Diurno'
          const ivaPctAlq = getIvaPct(codigoAlquiler)
          const netoAlquiler = extraerNeto(f.subtotal_alquiler, ivaPctAlq)
          const ivaAlquiler = Math.round((f.subtotal_alquiler - netoAlquiler) * 100) / 100

          ritData.push([
            fechaInicio, fechaFin, 5, tipoFactura,
            f.conductor_cuit || '', f.conductor_dni || '', condicionIva, 'Cuenta Corriente', f.conductor_nombre,
            codigoAlquiler, descAlquiler, f.turnos_cobrados, netoAlquiler, ivaAlquiler, f.subtotal_alquiler,
            0, 'ND', 'Peso', 1
          ])
        }

        // P003 - Garantía (exento IVA)
        if (f.subtotal_garantia > 0) {
          ritData.push([
            fechaInicio, fechaFin, 5, tipoFactura,
            f.conductor_cuit || '', f.conductor_dni || '', condicionIva, 'Cuenta Corriente', f.conductor_nombre,
            'P003', 'Cuota de Garantía', f.turnos_cobrados, f.subtotal_garantia, 0, f.subtotal_garantia,
            0, 'ND', 'Peso', 1
          ])
        }

        // P004 - Tickets a Favor (exento IVA, NOTA CRÉDITO)
        if (f.subtotal_descuentos > 0) {
          ritData.push([
            fechaInicio, fechaFin, 5, tipoFactura,
            f.conductor_cuit || '', f.conductor_dni || '', condicionIva, 'Cuenta Corriente', f.conductor_nombre,
            'P004', 'Tickets a Favor', 1, f.subtotal_descuentos, 0, f.subtotal_descuentos,
            0, 'NC', 'Peso', 1
          ])
        }

        // P005 - Peajes (exento IVA)
        if ((f.monto_peajes || 0) > 0) {
          ritData.push([
            fechaInicio, fechaFin, 5, tipoFactura,
            f.conductor_cuit || '', f.conductor_dni || '', condicionIva, 'Cuenta Corriente', f.conductor_nombre,
            'P005', 'Peajes', 1, f.monto_peajes || 0, 0, f.monto_peajes || 0,
            0, 'ND', 'Peso', 1
          ])
        }

        // P006 - Exceso de Kilometraje (IVA dinámico desde conceptos_nomina)
        if ((f.monto_excesos || 0) > 0) {
          const ivaPctExc = getIvaPct('P006')
          const montoExc = f.monto_excesos || 0
          const netoExceso = extraerNeto(montoExc, ivaPctExc)
          const ivaExceso = Math.round((montoExc - netoExceso) * 100) / 100
          ritData.push([
            fechaInicio, fechaFin, 5, tipoFactura,
            f.conductor_cuit || '', f.conductor_dni || '', condicionIva, 'Cuenta Corriente', f.conductor_nombre,
            'P006', `Exceso KM (${f.km_exceso || 0} km)`, 1, netoExceso, ivaExceso, montoExc,
            0, 'ND', 'Peso', 1
          ])
        }

        // P007 - Penalidades (exento IVA)
        if ((f.monto_penalidades || 0) > 0) {
          ritData.push([
            fechaInicio, fechaFin, 5, tipoFactura,
            f.conductor_cuit || '', f.conductor_dni || '', condicionIva, 'Cuenta Corriente', f.conductor_nombre,
            'P007', 'Penalidades', 1, f.monto_penalidades || 0, 0, f.monto_penalidades || 0,
            0, 'ND', 'Peso', 1
          ])
        }

        // P009 - Saldo Anterior (exento IVA) - si hay saldo adeudado
        if (f.saldo_anterior > 0) {
          ritData.push([
            fechaInicio, fechaFin, 5, tipoFactura,
            f.conductor_cuit || '', f.conductor_dni || '', condicionIva, 'Cuenta Corriente', f.conductor_nombre,
            'P009', 'Saldo Adeudado Semana Anterior', 1, f.saldo_anterior, 0, f.saldo_anterior,
            0, 'ND', 'Peso', 1
          ])
        }

        // P010 - Mora (exento IVA)
        if (f.monto_mora > 0) {
          ritData.push([
            fechaInicio, fechaFin, 5, tipoFactura,
            f.conductor_cuit || '', f.conductor_dni || '', condicionIva, 'Cuenta Corriente', f.conductor_nombre,
            'P010', `Mora (${f.dias_mora} días)`, f.dias_mora, f.monto_mora, 0, f.monto_mora,
            0, 'ND', 'Peso', 1
          ])
        }
      })

      const wsRIT = XLSX.utils.aoa_to_sheet(ritData)
      wsRIT['!cols'] = [
        { wch: 12 }, { wch: 12 }, { wch: 8 }, { wch: 10 },
        { wch: 14 }, { wch: 12 }, { wch: 20 }, { wch: 16 }, { wch: 30 },
        { wch: 10 }, { wch: 35 }, { wch: 8 }, { wch: 12 }, { wch: 10 }, { wch: 12 },
        { wch: 8 }, { wch: 8 }, { wch: 6 }, { wch: 10 }
      ]
      XLSX.utils.book_append_sheet(wb, wsRIT, 'Facturación RIT')

      // HOJA 2: Resumen por conductor
      const semana = getISOWeek(semanaActual.inicio)
      const anio = getISOWeekYear(semanaActual.inicio)

      const resumenData: (string | number)[][] = [
        ['TOSHIFY - RESUMEN LIQUIDACIÓN PROYECTADA'],
        [`Semana ${semana} del ${anio}`],
        [`Período: ${fechaInicio} al ${fechaFin}`],
        [''],
        ['Conductor', 'DNI', 'CUIT', 'Patente', 'Tipo', 'Días', 'Alquiler', 'Garantía', 'Descuentos', 'Peajes', 'Excesos KM', 'Penalidades', 'Saldo Ant.', 'Pagos Sem.', 'Mora', 'TOTAL']
      ]

      dataToExport.forEach(f => {
        resumenData.push([
          f.conductor_nombre,
          f.conductor_dni || '-',
          f.conductor_cuit || '-',
          f.vehiculo_patente || '-',
          f.tipo_alquiler,
          f.turnos_cobrados,
          f.subtotal_alquiler,
          f.subtotal_garantia,
          f.subtotal_descuentos,
          f.monto_peajes || 0,
          f.monto_excesos || 0,
          f.monto_penalidades || 0,
          saldosSeparados.get(f.conductor_id)?.saldoCierre ?? f.saldo_anterior,
          -(saldosSeparados.get(f.conductor_id)?.totalPagos ?? 0),
          f.monto_mora,
          f.total_a_pagar
        ])
      })

      // Totales
      resumenData.push([''])
      resumenData.push([
        'TOTALES', '', '', '', '',
        dataToExport.reduce((sum, f) => sum + f.turnos_cobrados, 0),
        dataToExport.reduce((sum, f) => sum + f.subtotal_alquiler, 0),
        dataToExport.reduce((sum, f) => sum + f.subtotal_garantia, 0),
        dataToExport.reduce((sum, f) => sum + f.subtotal_descuentos, 0),
        dataToExport.reduce((sum, f) => sum + (f.monto_peajes || 0), 0),
        dataToExport.reduce((sum, f) => sum + (f.monto_excesos || 0), 0),
        dataToExport.reduce((sum, f) => sum + (f.monto_penalidades || 0), 0),
        dataToExport.reduce((sum, f) => sum + (saldosSeparados.get(f.conductor_id)?.saldoCierre ?? f.saldo_anterior), 0),
        dataToExport.reduce((sum, f) => sum - (saldosSeparados.get(f.conductor_id)?.totalPagos ?? 0), 0),
        dataToExport.reduce((sum, f) => sum + f.monto_mora, 0),
        dataToExport.reduce((sum, f) => sum + f.total_a_pagar, 0)
      ])

      const wsResumen = XLSX.utils.aoa_to_sheet(resumenData)
      wsResumen['!cols'] = [
        { wch: 30 }, { wch: 12 }, { wch: 15 }, { wch: 10 },
        { wch: 8 }, { wch: 6 }, { wch: 12 }, { wch: 12 },
        { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 12 },
        { wch: 12 }, { wch: 10 }, { wch: 14 }
      ]
      XLSX.utils.book_append_sheet(wb, wsResumen, 'Resumen')

      const nombreArchivo = `Facturacion_Semana${semana}_${anio}.xlsx`
      XLSX.writeFile(wb, nombreArchivo)

      showSuccess('Reporte Exportado', `Se descargó: ${nombreArchivo}`)
    } catch (errorCapturado) {
      console.error('[Facturación] No se pudo exportar el reporte:', errorCapturado)
      showError('Error', 'No se pudo exportar el reporte')
    } finally {
      setExportingExcel(false)
    }
  } */


  // Preparar Preview Cabify desde Facturación Generada (con período)
  async function prepararCabifyPreviewDesdeFacturacion() {
    // Semana guardada o Vista Previa (recálculo simulado): mismo armado, distinta fuente
    const per = periodo || {
      id: null as unknown as string,
      semana: infoSemana.semana,
      anio: infoSemana.anio,
      fecha_inicio: format(semanaActual.inicio, 'yyyy-MM-dd'),
      fecha_fin: format(semanaActual.fin, 'yyyy-MM-dd'),
      sede_id: null as string | null,
    }
    const facturacionesBase = modoVistaPrevia ? vistaPreviaData : facturaciones
    if (facturacionesBase.length === 0) {
      Alerta.fire('Sin datos', 'No hay datos para generar preview', 'warning')
      return
    }

    setLoadingCabifyPreview(true)
    try {
      // Obtener emails de conductores
      const dnis = [...new Set(facturacionesBase.map(f => f.conductor_dni).filter(Boolean))]
      // Solo conductores de la sede del período (el mismo DNI puede estar en la sede Pruebas)
      const sedeEmailsCabify = per.sede_id || sedeActualId
      let qCondEmailsCabify = supabase
        .from('conductores')
        .select('numero_dni, email')
        .in('numero_dni', dnis)
      if (sedeEmailsCabify) qCondEmailsCabify = qCondEmailsCabify.eq('sede_id', sedeEmailsCabify)
      const { data: conductoresData } = await qCondEmailsCabify

      const emailMap = new Map((conductoresData || []).map((c: { numero_dni: string; email: string | null }) => [normalizeDni(c.numero_dni), c.email]))

      // Cargar datos guardados de facturacion_cabify (si existen)
      const { data: savedCabifyData } = per.id
        ? await (supabase
          .from('facturacion_cabify') as any)
          .select('*')
          .eq('periodo_id', per.id)
        : { data: [] }

      // Crear mapa de datos guardados por conductor_id
      const savedDataMap = new Map<string, any>()
      ;(savedCabifyData || []).forEach((record: any) => {
        if (record.conductor_id) {
          savedDataMap.set(record.conductor_id, record)
        }
      })

      const fechaInicio = parseISO(per.fecha_inicio)
      const fechaFin = parseISO(per.fecha_fin)

      const semanaCerradaCabify = !!periodo && (periodo.estado || '').toLowerCase() === 'cerrado' && !modoVistaPrevia

      // Proyección: si estamos dentro de la semana del período, proyectar a semana completa
      const hoyPeriodo = startOfDay(new Date())
      const daysSoFarPeriodo = Math.min(differenceInCalendarDays(hoyPeriodo, fechaInicio) + 1, 7)
      const necesitaProyeccionPeriodo = daysSoFarPeriodo > 0 && daysSoFarPeriodo < 7

      // Saldo al día de cada conductor. La facturación guarda el saldo del momento en que se
      // recalculó; los pagos manuales o transferencias cargados después ya están en el saldo
      // actual y al cierre de semana se van a descontar, así que el preview usa el saldo de hoy.
      const saldoActualByConductor = new Map<string, number>()
      const idsConductores = [...new Set(facturacionesBase.map(f => f.conductor_id).filter(Boolean))]
      if (idsConductores.length > 0) {
        const { data: saldosData } = await (supabase.from('saldos_conductores') as any)
          .select('conductor_id, saldo_actual')
          .in('conductor_id', idsConductores)
        ;(saldosData || []).forEach((r: { conductor_id: string; saldo_actual: number | null }) => {
          saldoActualByConductor.set(r.conductor_id, Number(r.saldo_actual) || 0)
        })
      }

      // Generar filas para el preview
      const previewRows: CabifyPreviewRow[] = facturacionesBase.map(f => {
        const email = emailMap.get(normalizeDni(f.conductor_dni)) || ''
        const savedData = savedDataMap.get(f.conductor_id)

        // Si hay datos guardados, usarlos; sino usar los calculados
        if (savedData) {
          return {
            anio: per.anio,
            semana: per.semana,
            fechaInicial: fechaInicio,
            fechaFinal: fechaFin,
            conductor: savedData.conductor_nombre || f.conductor_nombre,
            email: savedData.conductor_email || email,
            patente: savedData.vehiculo_patente || f.vehiculo_patente || '',
            dni: savedData.conductor_dni || f.conductor_dni || '',
            importeContrato: Number(savedData.importe_contrato) || 0,
            excedentes: Number(savedData.excedentes) || 0,
            conductorId: f.conductor_id,
            id: savedData.id,
            flotaPrioritaria: f.grupo_flota || null
          }
        }

        const actualAlquiler = f.subtotal_alquiler || 0

        // Proyectar alquiler hasta el fin de semana con el mismo proyectado de la grilla y del
        // Preview Facturación (proyectado_alquiler): lo cobrado + los días que faltan. De baja o
        // en pausa no se proyecta (la facturación ya se cortó); el que empezó a mitad de semana
        // suma solo los días que le quedan.
        const diasCobrados = Number(f.turnos_cobrados) || 0
        let importeContrato = actualAlquiler
        let diasProyectados = diasCobrados
        // Descuento de la promoción (10% del alquiler) por los días proyectados
        let descuentoPromoProyectado = 0
        if (necesitaProyeccionPeriodo && f.estado_billing === 'Activo' && (f.proyectado_alquiler || 0) > actualAlquiler) {
          importeContrato = f.proyectado_alquiler || actualAlquiler
          diasProyectados = Number((f as any)._diasProyectados) || diasCobrados
          descuentoPromoProyectado = proyectadoPromoAlquilerMap.get(f.conductor_id)?.extra || 0
        }
        // Semana completa (7 días): redondeado a ,00; con menos días, con sus centavos.
        importeContrato = contratoCabify(importeContrato, diasProyectados)

        // Montos por modalidad: la facturación guardada no los trae, se reparten del contrato
        // según los días de cada modalidad para que el detalle sume lo mismo que la columna.
        const diasCargoF = f.prorrateo_cargo_dias || 0
        const diasDiurnoF = f.prorrateo_diurno_dias || 0
        const diasNocturnoF = f.prorrateo_nocturno_dias || 0
        const diasModalidades = diasCargoF + diasDiurnoF + diasNocturnoF
        const montoModalidad = (dias: number, guardado?: number) =>
          guardado || (diasModalidades > 0 ? Math.round((importeContrato * dias / diasModalidades) * 100) / 100 : 0)

        // EXCEDENTES = resto de productos (sin alquiler) + saldo pendiente
        // Si tiene telepase, peajes = 0
        const tieneTelepaseCerrado = f.tiene_telepase === true
        const peajesRealesCerrado = tieneTelepaseCerrado ? 0 : (f.monto_peajes || 0)
        // Saldo de hoy (deuda positiva). Sin registro en saldos, el guardado en la facturación.
        const saldoGuardado = f.saldo_anterior || 0
        const saldoActual = saldoActualByConductor.get(f.conductor_id)
        // Semana cerrada: el saldo guardado. El de hoy ya incluye la deuda de esta semana
        // (el cierre la pasa al saldo) y los pagos posteriores: se contaría dos veces.
        const saldoPendiente = semanaCerradaCabify || saldoActual === undefined
          ? saldoGuardado
          : (Math.abs(saldoActual) < 0.01 ? 0 : Math.round(-saldoActual * 100) / 100)
        const pagosPosteriores = Math.round((saldoGuardado - saldoPendiente) * 100) / 100
        const descuentosProyectados = (f.subtotal_descuentos || 0) + descuentoPromoProyectado
        // Toshipass (tarifa nueva) reemplaza a la garantía: nunca vienen los dos, va en excedentes igual
        const subtotalCargosRecalcCerrado = actualAlquiler + (f.subtotal_garantia || 0) + (f.monto_toshipass || 0) + peajesRealesCerrado + (f.monto_excesos || 0) + (f.monto_penalidades || 0)
        // Semana cerrada: igual que lo que se manda a la hoja (total a pagar - alquiler).
        const excedentes = semanaCerradaCabify
          ? montosCabifySemanaCerrada(f).excedentes
          : Math.round((subtotalCargosRecalcCerrado - descuentosProyectados - actualAlquiler + saldoPendiente) * 100) / 100

        return {
          anio: per.anio,
          semana: per.semana,
          fechaInicial: fechaInicio,
          fechaFinal: fechaFin,
          conductor: f.conductor_nombre,
          email,
          patente: f.vehiculo_patente || '',
          dni: f.conductor_dni || '',
          importeContrato,
          excedentes,
          conductorId: f.conductor_id,
          flotaPrioritaria: f.grupo_flota || null,
          detalle: {
            diasTrabajados: diasProyectados,
            prorrateoCargoDias: diasCargoF,
            prorrateoCargoMonto: montoModalidad(diasCargoF, f.prorrateo_cargo_monto),
            prorrateoDiurnoDias: diasDiurnoF,
            prorrateoDiurnoMonto: montoModalidad(diasDiurnoF, f.prorrateo_diurno_monto),
            prorrateoNocturnoDias: diasNocturnoF,
            prorrateoNocturnoMonto: montoModalidad(diasNocturnoF, f.prorrateo_nocturno_monto),
            subtotalAlquiler: importeContrato,
            subtotalGarantia: f.subtotal_garantia || 0,
            montoToshipass: f.monto_toshipass || 0,
            cuotaGarantia: f.cuota_garantia_numero || '',
            montoPeajes: peajesRealesCerrado,
            montoExcesos: f.monto_excesos || 0,
            montoPenalidades: f.monto_penalidades || 0,
            ticketsFavor: f.monto_tickets_favor || 0,
            subtotalCargos: subtotalCargosRecalcCerrado - actualAlquiler + importeContrato,
            subtotalDescuentos: descuentosProyectados,
            saldoAnterior: saldoPendiente,
            pagosPosteriores: Math.abs(pagosPosteriores) >= 0.01 ? pagosPosteriores : 0,
            totalAPagar: importeContrato + excedentes,
          }
        }
      })

      // Agregar conductores de facturacion_cabify que no están en facturacionesBase
      const idsEnPreview = new Set(previewRows.map(r => r.conductorId))
      const conductoresExtras = (savedCabifyData || [])
        .filter((record: any) => record.conductor_id && !idsEnPreview.has(record.conductor_id))

      for (const record of conductoresExtras) {
        previewRows.push({
          anio: per.anio,
          semana: per.semana,
          fechaInicial: fechaInicio,
          fechaFinal: fechaFin,
          conductor: record.conductor_nombre || '',
          email: record.conductor_email || '',
          patente: record.vehiculo_patente || '',
          dni: record.conductor_dni || '',
          importeContrato: Number(record.importe_contrato) || 0,
          excedentes: Number(record.excedentes) || 0,
          conductorId: record.conductor_id,
          id: record.id
        })
      }

      // Ordenar alfabéticamente
      // Cabify no acepta negativos: el saldo a favor se resta del contrato (igual que en la hoja).
      for (const row of previewRows) {
        const m = ajustarNegativoCabify(row.importeContrato, row.excedentes)
        row.importeContrato = m.importeContrato
        row.excedentes = m.excedentes
        row.requiereRevision = m.requiereRevision
      }

      previewRows.sort((a, b) => a.conductor.localeCompare(b.conductor, 'es'))

      setCabifyPreviewData(previewRows)
      setShowCabifyPreview(true)
    } catch (errorCapturado) {
      console.error('[Facturación] No se pudo generar el preview de Cabify:', errorCapturado)
      showError('Error', 'No se pudo generar el preview de Cabify')
    } finally {
      setLoadingCabifyPreview(false)
    }
  }

  // Exportar Facturación Cabify desde el Preview: mismo formato que la hoja de Cabify del
  // grupo, para pegarlo a mano si el envío automático falla.
  async function exportarCabifyExcel(filtered: CabifyPreviewRow[], grupo: GrupoHojaCabify | null) {
    const dataToExport = filtered.length > 0 ? filtered : cabifyPreviewData
    if (dataToExport.length === 0) return

    setExportingCabify(true)
    try {
      const primera = dataToExport[0]
      const { nombreArchivo, ajustadas, requierenRevision } = await descargarExcelHojaCabify(
        dataToExport,
        grupo,
        {
          anio: primera.anio,
          semana: primera.semana,
          fechaInicio: format(primera.fechaInicial, 'yyyy-MM-dd'),
          fechaFin: format(primera.fechaFinal, 'yyyy-MM-dd'),
        },
      )
      if (requierenRevision.length > 0) {
        showWarning(
          'Descargado con filas a revisar',
          `${requierenRevision.length} fila(s) salieron en 0 porque el saldo a favor supera el contrato: ${requierenRevision.join(', ')}`,
        )
      } else {
        const notaAjuste = ajustadas.length > 0
          ? ` (${ajustadas.length} con excedente negativo restado del contrato)`
          : ''
        showSuccess('Reporte Cabify Exportado', `Se descargó: ${nombreArchivo}${notaAjuste}`)
      }
    } catch (errorCapturado) {
      console.error('[Facturación] No se pudo exportar el reporte de Cabify:', errorCapturado)
      showError('Error', 'No se pudo exportar el reporte de Cabify')
    } finally {
      setExportingCabify(false)
    }
  }

  // Sincronizar cambios del preview Cabify con la BD
  async function syncCabifyChanges(updatedData: CabifyPreviewRow[]): Promise<boolean> {
    if (!periodo) return false

    try {
      for (const row of updatedData) {
        // Verificar si ya existe un registro para este conductor en este período
        const { data: existingRecord } = await (supabase
          .from('facturacion_cabify') as any)
          .select('id')
          .eq('periodo_id', periodo.id)
          .eq('conductor_id', row.conductorId)
          .single()

        const recordData = {
          periodo_id: periodo.id,
          conductor_id: row.conductorId,
          conductor_nombre: row.conductor,
          conductor_dni: row.dni,
          conductor_email: row.email,
          vehiculo_patente: row.patente,
          importe_contrato: row.importeContrato,
          excedentes: row.excedentes,
          updated_at: new Date().toISOString()
        }

        if (existingRecord) {
          // Actualizar registro existente
          const { error } = await (supabase
            .from('facturacion_cabify') as any)
            .update(recordData)
            .eq('id', existingRecord.id)

          if (error) throw error
        } else {
          // Insertar nuevo registro
          const { error } = await (supabase
            .from('facturacion_cabify') as any)
            .insert(recordData)

          if (error) throw error
        }
      }

      // Actualizar el estado local con los datos guardados
      setCabifyPreviewData(updatedData)
      return true
    } catch (errorCapturado) {
      console.error('[Facturación] No se pudieron guardar los cambios:', errorCapturado)
      showError('Error', 'No se pudieron guardar los cambios')
      return false
    }
  }

  // Stats calculados - funciona para facturación generada y vista previa
  // "Deben":
  //  - Semana en curso (período abierto o vista previa): los que arrastran saldo
  //    anterior (deuda de semanas previas).
  //  - Semana cerrada: lo que queda pendiente DESPUÉS del pago Cabify cargado
  //    (total a pagar − pago Cabify). Sin pagos cargados, el total a pagar.
  const esSemanaEnCurso = modoVistaPrevia || periodo?.estado === 'abierto'
  const deudaDeben = (f: { conductor_id?: string; saldo_anterior?: number | null; total_a_pagar?: number | null }) =>
    esSemanaEnCurso
      ? (f.saldo_anterior || 0)
      : Math.round(((f.total_a_pagar || 0) - (f.conductor_id ? (pagosCabifyMap.get(f.conductor_id) || 0) : 0)) * 100) / 100

  const stats = useMemo(() => {
    // incluirToshipass=false: los contadores de las tarjetas de Toshipass no se filtran
    // por sí mismos (al elegir "Cubrió" la otra tarjeta sigue mostrando su número).
    const applyChipFilter = (data: typeof facturaciones, incluirToshipass = true) => {
      let result = data
      if (filtroAlerta) {
        result = result.filter(f => {
          if (incluirToshipass && !pasaFiltroToshipass(f, filtroAlerta)) return false
          if (filtroAlerta === 'ingreso' && !f.alerta_prorrateo_ingreso) return false
          if (filtroAlerta === 'sin_gnc' && !(f.tiene_gnc === false && f.vehiculo_patente)) return false
          return true
        })
      }
      result = result.filter(pasaFiltrosTabla)
      return result
    }

    // Si estamos en modo vista previa, calcular desde vistaPreviaData
    // En Vista Previa los totales reflejan lo REAL hasta hoy (sin saldo anterior,
    // que es arrastre de semana anterior). El Total Proyectado sí se mantiene
    // como la proyección del alquiler a fin de semana.
    if (modoVistaPrevia && vistaPreviaData.length > 0) {
      const src = applyChipFilter(vistaPreviaData as typeof facturaciones)
      const srcToshipass = applyChipFilter(vistaPreviaData as typeof facturaciones, false)
      const totalCargos = src.reduce((sum, f) => sum + (f.subtotal_cargos || 0), 0)
      const totalDescuentos = src.reduce((sum, f) => sum + (f.subtotal_descuentos || 0), 0)
      return {
        total_conductores: src.length,
        // Mismo criterio que el modal (showStatInfo 'proyectado'): alquiler proyectado + garantía de la semana.
        // El Toshipass NO suma: con tarifa nueva el proyectado cierra con el alquiler.
        total_proyectado: src.reduce((sum, f) => sum + (f.proyectado_alquiler || 0) + (f.subtotal_garantia || 0), 0),
        total_cargos: totalCargos,
        total_descuentos: totalDescuentos,
        total_neto: totalCargos - totalDescuentos,
        conductores_deben: src.filter(f => deudaDeben(f) >= TOLERANCIA_PESOS).length,
        conductores_favor: src.filter(f => f.total_a_pagar <= 0).length,
        ...contarCoberturaToshipass(srcToshipass),
      }
    }
    // Modo normal con período generado
    if (!periodo) return null
    const src = applyChipFilter(facturaciones)
    const srcToshipass = applyChipFilter(facturaciones, false)
    return {
      total_conductores: src.length,
      // Mismo criterio que el modal (showStatInfo 'proyectado'): alquiler proyectado + garantía de la semana.
      // El Toshipass NO suma: con tarifa nueva el proyectado cierra con el alquiler.
      total_proyectado: src.reduce((sum, f) => sum + (f.proyectado_alquiler || 0) + (f.subtotal_garantia || 0), 0),
      total_cargos: src.reduce((sum, f) => sum + (f.subtotal_cargos || 0) + Math.max(0, f.saldo_anterior || 0), 0),
      total_descuentos: src.reduce((sum, f) => sum + (f.subtotal_descuentos || 0), 0),
      total_neto: src.reduce((sum, f) => sum + (f.total_a_pagar || 0), 0),
      conductores_deben: src.filter(f => deudaDeben(f) >= TOLERANCIA_PESOS).length,
      conductores_favor: src.filter(f => f.total_a_pagar <= 0).length,
      ...contarCoberturaToshipass(srcToshipass),
    }
  }, [periodo, facturaciones, modoVistaPrevia, vistaPreviaData, filtroAlerta, filtroEmpresa, filtroApp, filtroLicencia, licenciaPorConductor, filtroTurno, filtroEfectivo, filtroTarifa, filtroPromo, periodoPorCodigo, appsPorConductor, pagosCabifyMap])

  // Detalle por conductor del Total Proyectado (se abre desde "Ver detalle").
  // Usa exactamente los mismos campos que el total: proyectado_alquiler +
  // subtotal_garantia, y ganancia_cabify para la cobertura.
  function showDetalleProyectado(src: any[]) {
    const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))

    const filas = src
      .map((f: any) => {
        const dias = Number(f.turnos_cobrados) || 0
        const alquiler = Number(f.subtotal_alquiler) || 0
        const proyAlq = Number(f.proyectado_alquiler) || 0
        // Solo garantía: el Toshipass no entra en el proyectado (con tarifa nueva
        // el total proyectado es el alquiler proyectado).
        const garantia = Number(f.subtotal_garantia) || 0
        const total = proyAlq + garantia
        // Cobro app con tope en el total proyectado del conductor (máx. 100%):
        // lo que Cabify cobra de más no suma. Se guarda el real solo para mostrarlo.
        const cobroAppReal = Number(f.ganancia_cabify) || 0
        const cobroApp = Math.min(cobroAppReal, total)
        const diasProy: number | null = typeof f._diasProyectados === 'number' ? f._diasProyectados : null
        const esBaja = f.estado_billing === 'De baja'
        // Misma prioridad que el cálculo de proyectado_alquiler
        let regla: string
        if (esBaja) regla = 'De baja: sin proyección (PROY = ALQ)'
        else if (dias <= 0) regla = 'Sin días cobrados: PROY = 0'
        else if (diasProy == null) regla = '-'
        else if (dias >= diasProy) regla = `Ya cobró los ${diasProy} días proyectados`
        else if (diasProy === 7) regla = 'Semana completa (7 días)'
        else regla = `Desde su ingreso: ${diasProy} días`
        return {
          nombre: f.conductor_nombre || '-',
          dni: f.conductor_dni || '',
          esBaja,
          dias,
          precioDiario: dias > 0 ? alquiler / dias : 0,
          alquiler,
          diasProy,
          proyAlq,
          garantia,
          total,
          cobroApp,
          cobroAppReal,
          cobertura: total > 0 ? Math.round((cobroApp / total) * 100) : null,
          regla,
        }
      })
      .filter((r) => r.total > 0 || r.alquiler > 0)
      .sort((a, b) => b.total - a.total)

    const suma = (k: 'alquiler' | 'proyAlq' | 'garantia' | 'total' | 'cobroApp') => filas.reduce((s, r) => s + r[k], 0)
    const totalProy = suma('total')
    const totalCobro = suma('cobroApp')
    const coberturaTotal = totalProy > 0 ? Math.round((totalCobro / totalProy) * 100) : 0
    const colorCobertura = (p: number | null) =>
      p == null ? 'var(--text-tertiary)' : p > 100 ? '#2563eb' : p >= 90 ? '#16a34a' : p >= 60 ? '#f59e0b' : '#dc2626'

    const th = 'padding:8px 10px;text-align:right;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.3px;color:var(--text-secondary);border-bottom:1px solid var(--border-primary);white-space:nowrap;line-height:1.25;vertical-align:bottom;position:sticky;top:0;background:var(--bg-secondary);'
    const td = 'padding:7px 10px;text-align:right;border-bottom:1px solid var(--border-primary);white-space:nowrap;'

    const cuerpo = filas.map((r) => `
      <tr data-buscar="${esc(`${r.nombre} ${r.dni}`.toLowerCase())}">
        <td style="${td}text-align:left;white-space:normal;min-width:150px;">
          <div style="font-weight:600;color:var(--text-primary);">${esc(r.nombre)}</div>
          <div style="font-size:10px;color:var(--text-tertiary);">${esc(r.dni)}${r.esBaja ? ' · <span style="color:#f59e0b;font-weight:700;">BAJA</span>' : ''}</div>
        </td>
        <td style="${td}">${r.dias}</td>
        <td style="${td}">${r.dias > 0 ? formatCurrency(r.precioDiario) : '-'}</td>
        <td style="${td}">${formatCurrency(r.alquiler)}</td>
        <td style="${td}">${r.diasProy ?? '-'}</td>
        <td style="${td}">${formatCurrency(r.proyAlq)}</td>
        <td style="${td}">${r.garantia > 0 ? formatCurrency(r.garantia) : '-'}</td>
        <td style="${td}font-weight:700;color:var(--text-primary);">${formatCurrency(r.total)}</td>
        <td style="${td}">
          ${r.cobroApp > 0 ? formatCurrency(r.cobroApp) : '-'}
          ${r.cobroAppReal > r.cobroApp ? `<div style="font-size:10px;color:var(--text-tertiary);" title="Cobrado por Cabify; solo cuenta hasta el total proyectado">real ${formatCurrency(r.cobroAppReal)}</div>` : ''}
        </td>
        <td style="${td}font-weight:700;color:${colorCobertura(r.cobertura)};">${r.cobertura == null ? '-' : `${r.cobertura}%`}</td>
        <td style="${td}text-align:left;white-space:normal;min-width:140px;font-size:11px;color:var(--text-secondary);">${esc(r.regla)}</td>
      </tr>`).join('')

    const html = `
      <div style="text-align:left;font-size:12px;color:var(--text-primary);">
        <input id="buscar-detalle-proyectado" type="text" placeholder="Buscar conductor o DNI..."
          style="width:100%;box-sizing:border-box;padding:8px 10px;margin-bottom:10px;border:1px solid var(--border-primary);border-radius:6px;background:var(--bg-primary);color:var(--text-primary);font-size:12px;" />
        <div style="max-height:60vh;overflow:auto;border:1px solid var(--border-primary);border-radius:8px;">
          <table style="width:100%;border-collapse:collapse;font-size:12.5px;">
            <thead><tr>
              <th style="${th}text-align:left;">Conductor</th>
              <th style="${th}" title="Días ya cobrados en la semana">Días<br>cobrados</th>
              <th style="${th}" title="Alquiler cobrado ÷ días cobrados">Precio<br>diario</th>
              <th style="${th}" title="Alquiler devengado hasta hoy">Alq.<br>actual</th>
              <th style="${th}" title="Días desde que tomó el vehículo hasta el domingo, menos descuentos">Días<br>proyectados</th>
              <th style="${th}" title="Precio diario × días proyectados">Alq.<br>proyectado</th>
              <th style="${th}" title="Cuota de garantía de la semana (el Toshipass no entra en el proyectado)">Garantía</th>
              <th style="${th}">Total<br>proyectado</th>
              <th style="${th}" title="cobro_app de Cabify en la semana, con tope en el total proyectado (máx. 100%)">Cobro app<br>Cabify</th>
              <th style="${th}">Cobertura</th>
              <th style="${th}text-align:left;">Regla aplicada</th>
            </tr></thead>
            <tbody>${cuerpo}</tbody>
            <tfoot><tr style="font-weight:700;background:var(--bg-secondary);">
              <td style="${td}text-align:left;">Total (${filas.length} cond.)</td>
              <td style="${td}"></td><td style="${td}"></td>
              <td style="${td}">${formatCurrency(suma('alquiler'))}</td>
              <td style="${td}"></td>
              <td style="${td}">${formatCurrency(suma('proyAlq'))}</td>
              <td style="${td}">${formatCurrency(suma('garantia'))}</td>
              <td style="${td}">${formatCurrency(totalProy)}</td>
              <td style="${td}">${formatCurrency(totalCobro)}</td>
              <td style="${td}color:${colorCobertura(coberturaTotal)};">${coberturaTotal}%</td>
              <td style="${td}"></td>
            </tr></tfoot>
          </table>
        </div>
        <div style="margin-top:8px;font-size:11px;color:var(--text-secondary);">
          Total proyectado = Alq. proyectado + Garantía (el Toshipass no suma: con tarifa nueva cierra con el alquiler). Alq. proyectado = Precio diario × Días proy.
        </div>
      </div>`

    Alerta.fire({
      title: 'Detalle del Total Proyectado',
      html,
      customClass: { popup: 'swal-popup-ancho' },
      showCancelButton: true,
      cancelButtonText: 'Volver',
      confirmButtonText: 'Cerrar',
      didOpen: (popup) => {
        const input = popup.querySelector<HTMLInputElement>('#buscar-detalle-proyectado')
        const filasTabla = Array.from(popup.querySelectorAll<HTMLTableRowElement>('tbody tr'))
        input?.addEventListener('input', () => {
          const q = input.value.trim().toLowerCase()
          filasTabla.forEach((tr) => { tr.style.display = !q || (tr.dataset.buscar || '').includes(q) ? '' : 'none' })
        })
      },
    }).then((r) => {
      if (r.dismiss === Alerta.DismissReason.cancel) showStatInfo('proyectado')
    })
  }

  // Info modal para stat cards
  function showStatInfo(stat: string) {
    const src = modoVistaPrevia ? vistaPreviaData : facturaciones
    // Estilo común de los modales de las tarjetas: texto en color por significado, sin
    // fondos resaltados ni pastillas; filas con una línea fina; nota final en gris.
    const ui = {
      etiqueta: 'font-size:11px;color:var(--text-secondary);',
      monto: 'font-variant-numeric:tabular-nums;white-space:nowrap;',
      seccion: (t: string) => `<div style="font-size:11px;font-weight:600;color:var(--text-secondary);text-transform:uppercase;letter-spacing:0.4px;margin:20px 0 4px;">${t}</div>`,
      fila: (nombre: string, valor: string, color = 'var(--text-primary)', sub = '') =>
        `<div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:9px 0;border-bottom:1px solid var(--border-primary);">
          <span style="color:var(--text-primary);min-width:0;">${nombre}${sub ? `<span style="display:block;font-size:11px;color:var(--text-tertiary);">${sub}</span>` : ''}</span>
          <span style="font-variant-numeric:tabular-nums;white-space:nowrap;color:${color};">${valor}</span>
        </div>`,
      total: (nombre: string, valor: string, color = 'var(--text-primary)') =>
        `<div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:10px 0 0;">
          <span style="font-weight:700;">${nombre}</span>
          <span style="font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap;color:${color};">${valor}</span>
        </div>`,
      principal: (etiqueta: string, valor: string, color = 'var(--text-primary)', sub = '') =>
        `<div style="margin-bottom:6px;">
          <div style="font-size:11px;color:var(--text-secondary);">${etiqueta}</div>
          <div style="font-size:26px;font-weight:700;line-height:1.2;color:${color};font-variant-numeric:tabular-nums;">${valor}</div>
          ${sub ? `<div style="font-size:11px;color:var(--text-tertiary);">${sub}</div>` : ''}
        </div>`,
      cifras: (items: Array<{ etiqueta: string; valor: string; color?: string; sub?: string }>) =>
        `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px;margin-top:12px;">
          ${items.map(i => `<div>
            <div style="font-size:11px;color:var(--text-secondary);">${i.etiqueta}</div>
            <div style="font-size:17px;font-weight:700;color:${i.color || 'var(--text-primary)'};font-variant-numeric:tabular-nums;white-space:nowrap;">${i.valor}</div>
            ${i.sub ? `<div style="font-size:11px;color:var(--text-tertiary);">${i.sub}</div>` : ''}
          </div>`).join('')}
        </div>`,
      barra: (pct: number, color: string) =>
        `<div style="height:6px;border-radius:3px;background:var(--border-primary);overflow:hidden;margin:8px 0;" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
          <div style="height:100%;width:${Math.min(100, Math.max(0, pct))}%;background:${color};border-radius:3px;"></div>
        </div>`,
      nota: (t: string) => `<div style="margin-top:18px;font-size:11px;line-height:1.5;color:var(--text-tertiary);">${t}</div>`,
      vacio: (t: string) => `<div style="padding:20px 0;text-align:center;font-size:12px;color:var(--text-tertiary);">${t}</div>`,
      envolver: (contenido: string) => `<div style="text-align:left;font-size:13px;color:var(--text-primary);">${contenido}</div>`,
    }
    const descriptions: Record<string, { title: string; html: string }> = {
      conductores: {
        title: 'Conductores',
        html: ui.envolver(`
          ${ui.principal('Conductores en la facturación', String(src.length))}
          ${ui.nota('Total de conductores incluidos en la facturación del período.')}
        `)
      },
      proyectado: {
        title: 'Total Proyectado',
        html: (() => {
          // Total Proyectado = alquiler proyectado + garantía facturada de la semana
          // (la garantía es $50K fija por semana si el conductor no la completó)
          // El Toshipass no suma: con tarifa nueva el proyectado cierra con el alquiler.
          const proyectadoConductor = (f: any) => (f.proyectado_alquiler || 0) + (f.subtotal_garantia || 0)
          const conductoresConProyectado = src.filter(f => proyectadoConductor(f) > 0)
          const totalProyectado = src.reduce((s, f) => s + proyectadoConductor(f), 0)
          // Ya facturado se mide contra el cobro_app real de Cabify (ganancia_cabify)
          // Con tope por conductor en su proyectado (máx. 100%): lo cobrado de más no suma.
          const totalCobroApp = src.reduce((s, f) => s + Math.min((f as any).ganancia_cabify || 0, proyectadoConductor(f)), 0)
          const porcentaje = totalProyectado > 0 ? Math.round(totalCobroApp / totalProyectado * 100) : 0
          // Separar activos vs bajas usando el proyectado combinado
          const activos = conductoresConProyectado.filter(f => f.estado_billing !== 'De baja')
          const bajas = conductoresConProyectado.filter(f => f.estado_billing === 'De baja')
          const proyectadoActivos = activos.reduce((s, f) => s + proyectadoConductor(f), 0)
          const proyectadoBajas = bajas.reduce((s, f) => s + proyectadoConductor(f), 0)
          // Color por significado: verde 90%+, ámbar 60-89%, rojo menos; azul si supera el 100%
          const barColor = porcentaje > 100 ? '#2563eb' : porcentaje >= 90 ? '#16a34a' : porcentaje >= 60 ? '#d97706' : '#dc2626'
          const pendiente = Math.max(0, totalProyectado - totalCobroApp)
          return ui.envolver(`
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
              ${ui.principal('Total proyectado', formatCurrency(totalProyectado), 'var(--text-primary)', 'Si todos cumplieran sus días asignados')}
              <button type="button" id="btn-detalle-proyectado"
                style="flex-shrink:0;padding:6px 12px;font-size:12px;font-weight:600;border-radius:6px;border:1px solid var(--border-primary);background:var(--bg-primary);color:var(--text-primary);cursor:pointer;">
                Ver detalle
              </button>
            </div>
            ${ui.cifras([
              { etiqueta: `Activos (${activos.length})`, valor: formatCurrency(proyectadoActivos), sub: '7 días cada uno' },
              { etiqueta: `Baja en la semana (${bajas.length})`, valor: formatCurrency(proyectadoBajas), color: bajas.length > 0 ? '#d97706' : undefined, sub: 'Proyectado parcial' },
            ])}
            ${ui.seccion('Cobro app Cabify')}
            <div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin-top:6px;">
              <span style="${ui.monto}font-weight:700;">${formatCurrency(totalCobroApp)}</span>
              <span style="font-size:12px;font-weight:600;color:${barColor};">${porcentaje}% ${porcentaje > 100 ? '(supera el proyectado)' : 'de cobertura'}</span>
            </div>
            ${ui.barra(porcentaje, barColor)}
            ${ui.fila('Pendiente por cobrar', formatCurrency(pendiente), pendiente > 0 ? '#dc2626' : '#16a34a', `Proyectado menos cobro app · ${Math.max(0, 100 - porcentaje)}% del proyectado`)}
            ${ui.nota('Total proyectado = alquiler proyectado + garantía. El Toshipass (tarifa nueva) no suma: para esos conductores cierra con el alquiler. El porcentaje compara lo que Cabify ya descontó (cobro app) contra ese objetivo; por conductor, el cobro app cuenta como máximo hasta su proyectado.')}
          `)
        })()
      },
      cargos: {
        title: 'Total Cargos',
        html: (() => {
          // Agrupar por concepto_codigo desde facturacion_detalle si hay datos guardados
          const codeMap: Record<string, number> = {}
          for (const f of src) {
            const detalles = (f as any)._detalles || []
            for (const d of detalles) {
              const code = d.concepto_codigo || 'OTRO'
              if (!d.es_descuento) {
                codeMap[code] = (codeMap[code] || 0) + (parseFloat(d.total) || 0)
              }
            }
          }
          const tieneDetalles = Object.keys(codeMap).length > 0

          // Si hay detalles por P-code, desglosar desde ahí (datos reales)
          // Si no (vista previa sin _detalles), usar campos del objeto
          // Alquiler: tarifa antigua (P001, P002, P013-P016) y nueva (P021-P026)
          const CODIGOS_ALQUILER_CARGOS = ['P001', 'P002', 'P013', 'P014', 'P015', 'P016', 'P021', 'P022', 'P023', 'P024', 'P025', 'P026']
          const alquiler = tieneDetalles
            ? CODIGOS_ALQUILER_CARGOS.reduce((s, c) => s + (codeMap[c] || 0), 0)
            : src.reduce((s, f) => s + (f.subtotal_alquiler || 0), 0)
          const garantia = tieneDetalles ? (codeMap['P003'] || 0) : src.reduce((s, f) => s + (f.subtotal_garantia || 0), 0)
          const toshipass = tieneDetalles ? (codeMap[CODIGO_TOSHIPASS] || 0) : src.reduce((s, f) => s + (f.monto_toshipass || 0), 0)
          const peajes = tieneDetalles ? (codeMap['P005'] || 0) : src.reduce((s, f) => s + (f.monto_peajes || 0), 0)
          const excesosKm = tieneDetalles ? (codeMap['P006'] || 0) : src.reduce((s, f) => s + (f.monto_excesos || 0), 0)
          const penalidades = tieneDetalles ? (codeMap['P007'] || 0) : src.reduce((s, f) => s + (f.monto_penalidades || 0), 0)
          const multas = tieneDetalles ? (codeMap['P008'] || 0) : 0
          const mora = tieneDetalles ? (codeMap['P009'] || 0) : src.reduce((s, f) => s + (f.monto_mora || 0), 0)
          const repuestos = tieneDetalles ? (codeMap['P010'] || 0) : 0
          const saldos = src.reduce((s, f) => s + Math.max(0, f.saldo_anterior || 0), 0)
          const subtotalCargos = src.reduce((s, f) => s + (f.subtotal_cargos || 0), 0)
          const total = subtotalCargos + saldos
          const pct = (v: number) => total > 0 ? Math.round((v / total) * 100) : 0
          const items: { nombre: string; monto: number }[] = []
          if (alquiler > 0) items.push({ nombre: 'Alquiler', monto: alquiler })
          if (garantia > 0) items.push({ nombre: 'Garantía', monto: garantia })
          if (toshipass > 0) items.push({ nombre: 'Toshipass', monto: toshipass })
          if (saldos > 0) items.push({ nombre: 'Saldos pendientes', monto: saldos })
          if (penalidades > 0) items.push({ nombre: 'Penalidades', monto: penalidades })
          if (excesosKm > 0) items.push({ nombre: 'Exceso de km', monto: excesosKm })
          if (repuestos > 0) items.push({ nombre: 'Repuestos', monto: repuestos })
          if (peajes > 0) items.push({ nombre: 'Peajes', monto: peajes })
          if (multas > 0) items.push({ nombre: 'Multas', monto: multas })
          if (mora > 0) items.push({ nombre: 'Mora', monto: mora })
          // Lo que no entra en ningún concepto conocido, para que la lista sume el total
          const otros = total - items.reduce((acc, i) => acc + i.monto, 0)
          if (otros >= 1) items.push({ nombre: 'Otros cargos', monto: otros })
          return ui.envolver(`
            ${ui.principal('Total cargos', formatCurrency(total))}
            ${ui.seccion('Por concepto')}
            ${items.length > 0
              ? items.map(i => ui.fila(i.nombre, formatCurrency(i.monto), 'var(--text-primary)', `${pct(i.monto)}% del total`)).join('')
              : ui.vacio('Sin cargos en la semana')}
          `)
        })()
      },
      descuentos: {
        title: 'Total Descuentos',
        html: (() => {
          // Agrupar descuentos desde facturacion_detalle
          const descMap: Record<string, number> = {}
          for (const f of src) {
            const detalles = (f as any)._detalles || []
            for (const d of detalles) {
              if (d.es_descuento) {
                const code = d.concepto_codigo || 'OTRO'
                descMap[code] = (descMap[code] || 0) + (parseFloat(d.total) || 0)
              }
            }
          }
          const tieneDetalles = Object.keys(descMap).length > 0

          const tickets = tieneDetalles ? (descMap['P004'] || 0) : src.reduce((s, f) => s + (f.monto_tickets_favor || 0), 0)
          const pubCabify = tieneDetalles ? (descMap['P011'] || 0) : 0
          const pubTablet = tieneDetalles ? (descMap['P012'] || 0) : 0
          const devGarantia = tieneDetalles ? (descMap[CODIGO_DEVOLUCION_GARANTIA] || 0) : 0
          const descTotal = src.reduce((s, f) => s + (f.subtotal_descuentos || 0), 0)
          const conocidos = tickets + pubCabify + pubTablet + devGarantia
          const otrosDesc = Math.max(0, descTotal - conocidos)
          const items: { codigo: string; nombre: string; subtitulo: string; monto: number }[] = []
          if (tickets > 0) items.push({ codigo: 'P004', nombre: 'Descuentos a favor', subtitulo: 'Tickets, ajustes manuales', monto: tickets })
          if (pubCabify > 0) items.push({ codigo: 'P011', nombre: 'Publicidad Cabify', subtitulo: 'Ingreso por publicidad', monto: pubCabify })
          if (pubTablet > 0) items.push({ codigo: 'P012', nombre: 'Publicidad Tablet', subtitulo: 'Ingreso por publicidad', monto: pubTablet })
          if (devGarantia > 0) items.push({ codigo: CODIGO_DEVOLUCION_GARANTIA, nombre: 'Devolución de garantía', subtitulo: 'Cambio de tarifa', monto: devGarantia })
          if (otrosDesc > 0) items.push({ codigo: '', nombre: 'Otros descuentos', subtitulo: 'Sin clasificar', monto: otrosDesc })
          return ui.envolver(`
            ${ui.principal('Total descuentos', formatCurrency(descTotal), '#16a34a', 'Descuentos aplicados esta semana')}
            ${ui.seccion('Por concepto')}
            ${items.length > 0
              ? items.map(it => ui.fila(it.nombre, formatCurrency(it.monto), '#16a34a', it.codigo ? `${it.codigo} · ${it.subtitulo}` : it.subtitulo)).join('')
              : ui.vacio('Sin descuentos aplicados')}
            ${ui.nota('Los descuentos reducen el total a cobrar al conductor.')}
          `)
        })()
      },
      neto: {
        title: 'Total Neto',
        html: (() => {
          const totalCargos = src.reduce((s, f) => s + f.subtotal_cargos + Math.max(0, f.saldo_anterior || 0), 0)
          const totalDesc = src.reduce((s, f) => s + (f.subtotal_descuentos || 0), 0)
          const neto = src.reduce((s, f) => s + (f.total_a_pagar || 0), 0)
          return ui.envolver(`
            ${ui.principal('A cobrar (neto)', formatCurrency(neto))}
            ${ui.seccion('Cómo se llega')}
            ${ui.fila('Cargos brutos', `+ ${formatCurrency(totalCargos)}`, '#dc2626')}
            ${ui.fila('Descuentos aplicados', `− ${formatCurrency(totalDesc)}`, '#16a34a')}
            ${ui.total('Neto a cobrar', formatCurrency(neto))}
          `)
        })()
      },
      toshipass: {
        title: 'Cobertura de Toshipass',
        html: (() => {
          const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
          const etiqueta = { cubrio: ['Cubrió', '#16a34a'], no_cubrio: ['No cubrió', '#dc2626'], sin_datos: ['Sin datos', '#6B7280'] } as const
          const orden = { no_cubrio: 0, sin_datos: 1, cubrio: 2 } as const
          const filas = src
            .map(f => ({ f, estado: coberturaToshipass(f as any) }))
            .filter((x): x is { f: typeof src[number]; estado: 'cubrio' | 'no_cubrio' | 'sin_datos' } => x.estado !== null)
            .sort((a, b) => orden[a.estado] - orden[b.estado])
          const td = 'padding:8px 6px;border-bottom:1px solid var(--border-primary);'
          const th = 'padding:6px;border-bottom:1px solid var(--border-primary);font-size:11px;font-weight:600;color:var(--text-secondary);'
          const cuerpo = filas.map(({ f, estado }) => {
            const cobroApp = (f as any).ganancia_cabify || 0
            const sobrante = Math.max(0, cobroApp - (f.subtotal_alquiler || 0))
            return `<tr>
              <td style="${td}">${esc(f.conductor_nombre)}</td>
              <td style="${td}text-align:right;${ui.monto}">${formatCurrency(f.monto_toshipass || 0)}</td>
              <td style="${td}text-align:right;${ui.monto}" title="Cobro app menos alquiler">${cobroApp > 0 ? formatCurrency(sobrante) : '-'}</td>
              <td style="${td}font-weight:600;color:${etiqueta[estado][1]};">${etiqueta[estado][0]}</td>
            </tr>`
          }).join('')
          return ui.envolver(`
            <div style="max-height:50vh;overflow:auto;">
              <table style="display:table;width:100%;border-collapse:collapse;font-size:12px;">
                <thead><tr>
                  <th style="${th}text-align:left;">Conductor</th>
                  <th style="${th}text-align:right;">Toshipass</th>
                  <th style="${th}text-align:right;">Disponible</th>
                  <th style="${th}text-align:left;">Estado</th>
                </tr></thead>
                <tbody>${cuerpo}</tbody>
              </table>
            </div>
            ${ui.nota('Disponible = cobro app de Cabify menos alquiler. Cubrió si alcanza para el Toshipass.')}
          `)
        })()
      },
      deben: {
        title: 'Conductores que Deben',
        html: (() => {
          // Semana en curso: deuda = saldo anterior. Semana cerrada: total a pagar.
          const deben = src.filter(f => deudaDeben(f) >= TOLERANCIA_PESOS)
            .sort((a, b) => deudaDeben(b) - deudaDeben(a))
          const top5 = deben.slice(0, 5)
          const totalAdeudado = deben.reduce((s, f) => s + deudaDeben(f), 0)
          const etiquetaDeben = esSemanaEnCurso ? 'Con saldo anterior' : (pagosCabifyMap.size > 0 ? 'Pendiente tras pagos Cabify/DiDi' : 'Con deuda')
          return ui.envolver(`
            ${ui.cifras([
              { etiqueta: etiquetaDeben, valor: `${deben.length} conductores` },
              { etiqueta: 'Total adeudado', valor: formatCurrency(totalAdeudado), color: totalAdeudado > 0 ? '#dc2626' : undefined },
            ])}
            ${top5.length > 0
              ? `${ui.seccion('Mayores deudas')}${top5.map((f, idx) => ui.fila(`<span style="color:var(--text-tertiary);margin-right:8px;${ui.monto}">${idx + 1}</span>${f.conductor_nombre}`, formatCurrency(deudaDeben(f)), '#dc2626')).join('')}`
              : ui.vacio('Sin conductores con deuda')}
          `)
        })()
      },
      favor: {
        title: 'Conductores a Favor',
        html: (() => {
          const favor = src.filter(f => f.total_a_pagar <= 0)
            .sort((a, b) => a.total_a_pagar - b.total_a_pagar)
          const top5 = favor.slice(0, 5)
          return ui.envolver(`
            ${ui.principal('Con saldo a favor o en $0', `${favor.length} conductores`)}
            ${top5.length > 0
              ? `${ui.seccion('Mayores saldos a favor')}${top5.map(f => ui.fila(f.conductor_nombre, formatCurrency(f.total_a_pagar), '#16a34a')).join('')}`
              : ui.vacio('Ningún conductor con saldo a favor')}
          `)
        })()
      },
      importe_generado: {
        title: `Importe Generado — S${periodo?.semana || '?'}/${periodo?.anio || '?'}`,
        html: (() => {
          // Ver resumenCobroSemana: total a cobrar = cargos + deuda al cierre de la semana
          // anterior; cobrado = efectivo/transferencias + Cabify + DiDi de esta semana.
          const r = resumenCobroSemana(src)
          const semEsta = `S${periodo?.semana || getISOWeek(semanaActual.inicio)}`
          const semAnt = r.semanaCierre ? `S${r.semanaCierre}` : 'la semana anterior'

          // Deuda al cierre separada por estado EN ESTA SEMANA: de baja solo si la fecha de baja
          // cae hasta el cierre de la semana mirada. Sin fecha de baja se toma el estado actual.
          // Pausa cuenta como activo.
          const finSemana = periodo?.fecha_fin || format(semanaActual.fin, 'yyyy-MM-dd')
          const deBajaEnSemana = (f: FacturacionConductor) =>
            f.estado_billing === 'De baja' && (!f.fecha_baja || f.fecha_baja <= finSemana)
          const conDeuda = r.filas.filter(x => x.deuda > 0)
          const deudaBajas = conDeuda.filter(x => deBajaEnSemana(x.f))
          const deudaActivos = conDeuda.filter(x => !deBajaEnSemana(x.f))
          const sumaDeuda = (lista: typeof conDeuda) => lista.reduce((s, x) => s + x.deuda, 0)

          // Lo que suman las facturas (total a pagar). Su saldo anterior ya trae descontado el
          // efectivo pagado antes de calcularlas. Se muestra para cuadrar con las facturas.
          const totalFacturas = src.reduce((s, f) => s + (f.total_a_pagar || 0), 0)

          const porcentaje = r.porcentaje
          const pctClamped = Math.min(100, Math.max(0, porcentaje))
          // Color por significado (solo texto y barra, sin fondos): verde cubierto, ámbar parcial, rojo deuda
          const pctColor = porcentaje >= 100 ? '#16a34a' : porcentaje >= 50 ? '#d97706' : '#dc2626'
          // Diferencia: + = falta cobrar (rojo) · - = se cobró de más, a favor (verde)
          const diferencia = r.total - r.cobrado
          const aFavor = diferencia < 0
          const diffColor = diferencia > 0 ? '#dc2626' : '#16a34a'
          const diffLabel = aFavor ? 'A favor' : (diferencia > 0 ? 'Falta cobrar' : 'Cubierto')

          // Cobertura por conductor: lo que pagó en la semana contra lo que debía
          const buckets = { ok: 0, mid: 0, low: 0 }
          for (const x of r.filas) {
            if (x.debe <= 0) continue
            const pct = (x.cobrado / x.debe) * 100
            if (pct >= 100) buckets.ok++
            else if (pct >= 50) buckets.mid++
            else buckets.low++
          }

          // Estilos compartidos (solo texto en color, sin pastillas ni fondos resaltados)
          const etiqueta = 'font-size:11px;color:var(--text-secondary);'
          const titulo = 'font-size:11px;font-weight:600;color:var(--text-secondary);text-transform:uppercase;letter-spacing:0.4px;margin:22px 0 6px;'
          const fila = 'display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:9px 0;border-bottom:1px solid var(--border-primary);'
          const monto = 'font-variant-numeric:tabular-nums;white-space:nowrap;'
          const subFila = 'display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:5px 0 5px 16px;font-size:12px;'
          const cantidadHtml = (cantidad: number | null) =>
            cantidad !== null ? ` <span style="color:var(--text-tertiary);">(${cantidad})</span>` : ''
          const filaHtml = (nombre: string, cantidad: number | null, valor: number, extra = '') =>
            `<div style="${fila}${extra}"><span style="color:var(--text-primary);">${nombre}${cantidadHtml(cantidad)}</span><span style="${monto}color:var(--text-primary);">${formatCurrency(valor)}</span></div>`
          const subFilaHtml = (nombre: string, cantidad: number | null, valor: number) =>
            `<div style="${subFila}"><span style="color:var(--text-secondary);">${nombre}${cantidadHtml(cantidad)}</span><span style="${monto}color:var(--text-secondary);">${formatCurrency(valor)}</span></div>`
          const totalHtml = (nombre: string, valor: number) =>
            `<div style="${fila}border-bottom:none;"><span style="font-weight:700;">${nombre}</span><span style="${monto}font-weight:700;">${formatCurrency(valor)}</span></div>`

          // Cobrado en la semana, con cuánto del total a cobrar cubrió cada medio
          // (los tres suman el porcentaje de arriba)
          const pctDelTotal = (valor: number) => {
            if (r.total <= 0) return ''
            const pct = (valor / r.total) * 100
            const texto = pct > 0 && pct < 1 ? '<1' : String(Math.round(pct))
            return `<span style="color:var(--text-tertiary);margin-right:10px;">${texto}%</span>`
          }
          const filaCobradoHtml = (nombre: string, cantidad: number | null, valor: number) =>
            `<div style="${fila}"><span style="color:var(--text-primary);">${nombre}${cantidadHtml(cantidad)}</span><span style="${monto}color:var(--text-primary);">${pctDelTotal(valor)}${formatCurrency(valor)}</span></div>`
          const filasCobrado = [
            filaCobradoHtml('Efectivo y transferencias', r.pagosManuales, r.efectivo),
            filaCobradoHtml('Cabify', null, r.cabify),
            filaCobradoHtml('DiDi', null, r.didi),
          ].join('')

          // Componentes del total. Debajo de la deuda: cuánto es de activos y cuánto de bajas.
          const nombreDeuda = r.conCierre ? `Deuda al cierre ${semAnt}` : 'Saldo de la semana anterior'
          const desgloseDeuda = conDeuda.length > 0
            ? `<div style="padding-bottom:6px;border-bottom:1px solid var(--border-primary);">${
                subFilaHtml('Conductores activos', deudaActivos.length, sumaDeuda(deudaActivos)) +
                subFilaHtml('Conductores de baja', deudaBajas.length, sumaDeuda(deudaBajas))
              }</div>`
            : ''
          const filasComponentes = [
            filaHtml('Alquiler de la semana', null, r.alquiler),
            filaHtml('Garantía (cuota semanal)', null, r.garantia),
            filaHtml('Toshipass', null, r.toshipass),
            filaHtml('Incidencias, cargos extra y descuentos', null, r.extra),
            filaHtml(nombreDeuda, r.conDeuda, r.deuda, desgloseDeuda ? 'border-bottom:none;' : '') + desgloseDeuda,
            r.favor > 0
              ? filaHtml(r.conCierre ? `Saldo a favor al cierre ${semAnt}` : 'Saldo a favor de la semana anterior', r.conFavor, -r.favor)
              : '',
            // Cancelaciones de fraccionado por baja, devoluciones de garantía, ajustes...
            Math.abs(r.otros) >= 0.01
              ? filaHtml(`Ajustes y otros movimientos de ${semEsta}`, r.otrosCantidad, r.otros)
              : '',
          ].join('')
          const cuadreFacturas = `
            <div style="${subFila}padding-left:0;margin-top:2px;">
              <span style="color:var(--text-tertiary);">Total de las facturas ${semEsta}</span>
              <span style="${monto}color:var(--text-tertiary);">${formatCurrency(totalFacturas)}</span>
            </div>`

          const resumenHtml = `
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px;">
              <div><div style="${etiqueta}">Total a cobrar ${semEsta}</div><div style="font-size:17px;font-weight:700;color:var(--text-primary);${monto}">${formatCurrency(r.total)}</div></div>
              <div><div style="${etiqueta}">Cobrado</div><div style="font-size:17px;font-weight:700;color:var(--text-primary);${monto}">${formatCurrency(r.cobrado)}</div></div>
              <div><div style="${etiqueta}">${diffLabel}</div><div style="font-size:17px;font-weight:700;color:${diffColor};${monto}">${formatCurrency(Math.abs(diferencia))}</div></div>
            </div>`

          const coberturaHtml = `
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">
              <div><div style="font-size:20px;font-weight:700;line-height:1.1;color:#16a34a;">${buckets.ok}</div><div style="${etiqueta}">Cubrió 100% o más</div></div>
              <div><div style="font-size:20px;font-weight:700;line-height:1.1;color:#d97706;">${buckets.mid}</div><div style="${etiqueta}">Parcial (50 a 99%)</div></div>
              <div><div style="font-size:20px;font-weight:700;line-height:1.1;color:#dc2626;">${buckets.low}</div><div style="${etiqueta}">Menos del 50%</div></div>
            </div>`

          const avisoSinApps = r.hayPagosApps ? '' : `
            <div style="padding:14px 0 0;font-size:12px;color:var(--text-secondary);">
              Falta cargar los pagos de Cabify y DiDi de ${semEsta}. Hasta entonces el cobrado es solo el efectivo.
            </div>`

          // Arriba fijo (no se va con el scroll): porcentaje, totales y cobertura por conductor
          return `<div style="text-align:left;font-size:13px;color:var(--text-primary);">
            <div class="tsh-alerta-fijo-arriba" style="padding-bottom:14px;border-bottom:1px solid var(--border-primary);">
            <div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;">
              <span style="${etiqueta}">Cobrado</span>
              <span style="font-size:26px;font-weight:700;line-height:1;color:${pctColor};${monto}">${porcentaje}%</span>
            </div>
            <div style="height:6px;border-radius:3px;background:var(--border-primary);overflow:hidden;margin:10px 0 16px;" role="progressbar" aria-valuenow="${pctClamped}" aria-valuemin="0" aria-valuemax="100">
              <div style="height:100%;width:${pctClamped}%;background:${pctColor};border-radius:3px;"></div>
            </div>
            ${resumenHtml}
            ${avisoSinApps}
            <div style="${titulo}margin-top:16px;">Cobertura por conductor</div>
            ${coberturaHtml}
            </div>

            <div style="${titulo}">Cobrado en ${semEsta}</div>
            ${filasCobrado}
            ${totalHtml('Total cobrado', r.cobrado)}

            <div style="${titulo}">Componentes del total</div>
            ${filasComponentes}
            ${totalHtml(`Total a cobrar ${semEsta}`, r.total)}
            ${cuadreFacturas}
          </div>`
        })()
      }
    }
    const info = descriptions[stat]
    if (!info) return
    Alerta.fire({
      title: info.title,
      html: info.html,
      width: 'min(92vw, 520px)',
      confirmButtonText: 'Cerrar',
      // Importe Generado: resumen arriba y botón abajo fijos; el detalle hace scroll
      customClass: stat === 'importe_generado' ? { popup: 'partes-fijas' } : undefined,
      didOpen: (popup) => {
        if (stat !== 'proyectado') return
        popup.querySelector('#btn-detalle-proyectado')?.addEventListener('click', () => showDetalleProyectado(src))
      },
    })
  }

  // Columnas de la tabla
  const columns = useMemo<ColumnDef<FacturacionConductor>[]>(() => [
    {
      accessorKey: 'conductor_nombre',
      header: () => (
        <ExcelColumnFilter
          label="Conductor"
          options={opcionesFiltroConductor}
          selectedValues={[
            ...filtroEmpresa.map(e => `empresa:${e}`),
            ...filtroApp.map(a => `app:${a}`),
            ...filtroLicencia.map(l => `licencia:${l}`),
            ...filtroTurno.map(t => `turno:${t}`),
            ...conductorFilter,
          ]}
          onSelectionChange={(valores) => {
            setFiltroEmpresa(valores.filter(v => v.startsWith('empresa:')).map(v => v.slice(8)))
            setFiltroApp(valores.filter(v => v.startsWith('app:')).map(v => v.slice(4) as 'cabify' | 'didi'))
            setFiltroLicencia(valores.filter(v => v.startsWith('licencia:')).map(v => v.slice(9)))
            setFiltroTurno(valores.filter(v => v.startsWith('turno:')).map(v => v.slice(6)))
            setConductorFilter(valores.filter(v => !['empresa:', 'app:', 'licencia:', 'turno:'].some(p => v.startsWith(p))))
          }}
          filterId="conductor"
          openFilterId={openColumnFilter}
          onOpenChange={setOpenColumnFilter}
        />
      ),
      cell: ({ row }) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', overflow: 'hidden', paddingLeft: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', minWidth: 0 }}>
            <strong
              style={{ fontSize: '11px', textTransform: 'uppercase', cursor: 'pointer', color: 'var(--color-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              onClick={() => cargarHistorialAsignaciones(
                row.original.conductor_id,
                row.original.conductor_nombre,
                row.original.conductor_dni || ''
              )}
              title={formatNombreCompleto(row.original.conductor_nombre)}
            >
              {formatNombreCompleto(row.original.conductor_nombre)}
            </strong>
            {row.original.dni_discrepancy && (
              <DiscrepancyBadge
                details={[
                  { source: 'Conductores', rawValue: row.original.dni_discrepancy.conductorRaw },
                  { source: 'Cabify', rawValue: row.original.dni_discrepancy.cabifyRaw },
                ]}
                normalizedValue={row.original.conductor_dni || ''}
                size={11}
              />
            )}
          </div>
          {/* Etiquetas reducidas (2026-11-17): patente, turno y licencia; abajo sólo lo
              que explica el monto (tarifa no vigente o con cambio, promo). La app va con
              su logo; empresa se filtra desde el encabezado; Sin GNC queda como aviso arriba. */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '3px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '10px', color: 'var(--text-tertiary)' }}>
              {row.original.vehiculo_patente || '-'}
            </span>
            {(() => {
              const o = row.original
              // Turno con el mismo ícono que en el resto del sistema (sol / luna / 24 h)
              if (o.tipo_alquiler === 'CARGO') return <TurnoBadge turno="todo_dia" size={11} />
              const diurno = o.prorrateo_diurno_dias || 0
              const nocturno = o.prorrateo_nocturno_dias || 0
              if (diurno > 0 || nocturno > 0) {
                return (
                  <span style={{ display: 'inline-flex', gap: 2 }}>
                    {diurno > 0 && <TurnoBadge turno="diurno" size={11} />}
                    {nocturno > 0 && <TurnoBadge turno="nocturno" size={11} />}
                  </span>
                )
              }
              return <span style={{ fontSize: '8px', fontWeight: 700, color: 'var(--text-secondary)' }}>T</span>
            })()}
            {/* Licencia actual del conductor (B1 / D1 / Otros) */}
            {(() => {
              const lic = licenciaPorConductor.get(row.original.conductor_id)
              return lic ? <LicenciaBadge categoria={lic.categoria} otra={lic.otra} size="xs" /> : null
            })()}
            {/* App con la que pagó en la semana: logo en vez de etiqueta */}
            <AppBadges apps={appsPorConductor.get(row.original.conductor_id)} size="xs" />
          </div>
          {(() => {
            // Tarifa con la que se le cobró el alquiler (sale de los códigos de su propia
            // factura; si cambió en la semana aparecen las dos) y promos aplicadas.
            // Tono neutro para que la fila no se vea cargada; la promo lleva un ícono.
            const tarifas = tarifasDe(row.original)
            const promos = promosDe(row.original)
            if (tarifas.length === 0 && promos.length === 0) return null
            const neutro = { fontSize: '8px', padding: '1px 0', lineHeight: '12px', fontWeight: 600, background: 'transparent', color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '2px' } as const
            return (
              <div style={{ display: 'flex', alignItems: 'center', gap: '3px', flexWrap: 'wrap' }}>
                {tarifas.map(t => (
                  <span key={t} title="Tarifa de alquiler de esta semana" style={neutro}>{t}</span>
                ))}
                {promos.map(codigo => (
                  <span key={`promo-${codigo}`} title="Promoción aplicada esta semana (ver detalle)" style={neutro}>
                    <Tag size={8} /> {codigo}
                  </span>
                ))}
              </div>
            )
          })()}
        </div>
      ),
      enableSorting: true,
    },
    {
      id: 'dias_trabajados',
      accessorFn: (row) => row.turnos_cobrados,
      header: 'Días',
      enableSorting: true,
      cell: ({ row }) => {
        const cobrados = row.original.turnos_cobrados ?? 0
        const alerta = row.original.alerta_prorrateo_ingreso
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
            <span
              style={{ fontSize: '11px', fontWeight: 500, color: 'var(--color-primary)', cursor: 'pointer', textDecoration: 'underline' }}
              onClick={() => cargarDesgloseDias(
                row.original.conductor_id,
                row.original.conductor_nombre,
                row.original.conductor_dni || '',
                cobrados
              )}
            >
              {cobrados}
            </span>
            {alerta && (
              <span
                title={`Entrega ${alerta.fecha_entrega} a las ${alerta.hora_entrega} — Descuento automático: ${alerta.descuento_turnos === 0.5 ? 'medio turno' : '1 turno'}`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: '14px',
                  height: '14px',
                  borderRadius: '50%',
                  background: 'var(--color-warning)',
                  color: '#fff',
                  fontSize: '9px',
                  fontWeight: 700,
                  cursor: 'help',
                  flexShrink: 0,
                }}
              >
                !
              </span>
            )}
          </div>
        )
      }
    },
    {
      // Toshipass va antes que Alquiler: el cobro app cubre PRIMERO el Toshipass,
      // después el alquiler y por último la garantía (mismas barras que Alq./Gar.).
      id: 'toshipass',
      header: 'Toshipass',
      accessorFn: (row) => row.monto_toshipass || 0,
      cell: ({ row }) => {
        const monto = row.original.monto_toshipass || 0
        if (monto === 0) {
          return <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>-</span>
        }
        const cobroApp = row.original.ganancia_cabify || 0
        const porcentajeCubierto = Math.min(100, Math.round((cobroApp / monto) * 100))
        const cubre = cobroApp >= monto && cobroApp > 0
        return (
          <div title="Toshipass (P027): conductor nuevo, en lugar de garantía. El cobro app lo cubre antes que el alquiler.">
            <div style={{ fontWeight: 600 }}>{formatCurrency(monto)}</div>
            <div style={{ width: '60px', height: '5px', backgroundColor: '#e5e7eb', borderRadius: 'var(--radius-xs)', overflow: 'hidden', marginTop: '2px' }}>
              <div style={{ width: `${porcentajeCubierto}%`, height: '100%', backgroundColor: cubre ? '#10b981' : porcentajeCubierto >= 70 ? '#f59e0b' : '#ef4444', borderRadius: 'var(--radius-xs)' }} />
            </div>
            <span style={{ fontSize: '9px', color: cubre ? '#10b981' : '#6b7280' }}>{cobroApp === 0 ? 'Sin datos' : `${porcentajeCubierto}%`}{cubre ? ' ✓' : ''}</span>
          </div>
        )
      },
      enableSorting: true,
    },
    {
      id: 'alquiler_desglose',
      accessorFn: (row) => row.subtotal_alquiler,
      header: () => (
        <ExcelColumnFilter
          label="Alq."
          options={opcionesFiltroAlquiler}
          selectedValues={[
            ...filtroTarifa.map(t => `tarifa:${t}`),
            ...filtroPromo.map(v => `promo:${v}`),
          ]}
          onSelectionChange={(valores) => {
            setFiltroTarifa(valores.filter(v => v.startsWith('tarifa:')).map(v => v.slice(7)))
            setFiltroPromo(valores.filter(v => v.startsWith('promo:')).map(v => v.slice(6)))
          }}
          filterId="alquiler"
          openFilterId={openColumnFilter}
          onOpenChange={setOpenColumnFilter}
        />
      ),
      enableSorting: true,
      cell: ({ row }) => {
        const alquiler = row.original.subtotal_alquiler
        const cobroApp = row.original.ganancia_cabify || 0
        // Con Toshipass, el cobro app cubre primero el Toshipass: al alquiler le
        // llega lo que sobra. Sin Toshipass es el cobro app completo (igual que antes).
        const disponible = Math.max(0, cobroApp - (row.original.monto_toshipass || 0))
        // Porcentaje de cobertura: cuánto del alquiler cubre lo disponible
        const porcentajeCubierto = alquiler > 0 ? Math.min(100, Math.round((disponible / alquiler) * 100)) : 0
        const cubreCuota = disponible >= alquiler && cobroApp > 0

        if (alquiler === 0) {
          return <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>-</span>
        }

        const handleClick = () => {
          setCobroAppPopup({
            nombre: row.original.conductor_nombre,
            cobroApp,
            alquiler,
            garantia: row.original.subtotal_garantia,
            tieneRegistroCabify: row.original.cabify_tiene_registros === true,
          })
        }

        return (
          <div style={{ cursor: 'pointer' }} onClick={handleClick}>
            {/* Mostrar alquiler redondo: el precio diario (semanal/7) se guarda redondeado
                a centavos, asi que x dias arrastra +/-0.01-0.03. Solo visual, no toca la BD. */}
            <div style={{ fontWeight: 600 }}>{formatCurrency(Math.round(alquiler))}</div>
            <div style={{ width: '60px', height: '5px', backgroundColor: '#e5e7eb', borderRadius: 'var(--radius-xs)', overflow: 'hidden', marginTop: '2px' }}>
              <div style={{ width: `${porcentajeCubierto}%`, height: '100%', backgroundColor: cubreCuota ? '#10b981' : porcentajeCubierto >= 70 ? '#f59e0b' : '#ef4444', borderRadius: 'var(--radius-xs)' }} />
            </div>
            <span style={{ fontSize: '9px', color: cubreCuota ? '#10b981' : '#6b7280' }}>{cobroApp === 0 ? 'Sin datos' : `${porcentajeCubierto}%`}{cubreCuota ? ' ✓' : ''}</span>
          </div>
        )
      }
    },
    {
      id: 'garantia_desglose',
      accessorFn: (row) => row.subtotal_garantia,
      header: 'Gar.',
      enableSorting: true,
      cell: ({ row }) => {
        const garantia = row.original.subtotal_garantia
        const cobroApp = row.original.ganancia_cabify || 0
        const alquiler = row.original.subtotal_alquiler
        // Usar acumulado histórico hasta esta semana para determinar COMPLETADA
        const acumulado = row.original.garantia_acumulada || 0
        const montoTotal = row.original.garantia_monto_total || 1_000_000
        const garEstado = row.original.garantia_estado || null
        // COMPLETADA en tres casos:
        //   1. Numérico: acumulado hasta esta semana >= monto_total.
        //   2. Último cobro real: garEstado='completada' + este es el último período donde
        //      se cobró Y no hay cobros posteriores (esPeriodoCompletado).
        //      Cubre el caso MAX-only donde la suma de facturación < monto_total pero
        //      el sistema ya marcó la garantía como completada.
        //   3. Post-completada sin cobro: garEstado='completada' + garantia === 0.
        //      Todas las semanas posteriores al completado donde ya no se cobra.
        const esPeriodoCompletado = row.original.garantia_es_periodo_completado === true
        const isCompletada =
          (montoTotal > 0 && Math.round(acumulado) >= Math.round(montoTotal))
          || (garEstado === 'completada' && garantia > 0 && esPeriodoCompletado)
          || (garEstado === 'completada' && garantia === 0)
        const noAplica = !isCompletada && garantia === 0

        // Restante de cobro app después de cubrir Toshipass (si tiene) y alquiler
        const restante = Math.max(0, cobroApp - (row.original.monto_toshipass || 0) - alquiler)
        // Porcentaje de cobertura de garantía con el restante
        const porcentajeCubierto = garantia > 0 ? Math.min(100, Math.round((restante / garantia) * 100)) : 0
        const cubreGarantia = restante >= garantia && cobroApp > 0

        if (isCompletada) {
          return (
            <div style={{ fontSize: '12px' }}>
              <span className="dt-badge dt-badge-green">COMPLETADA</span>
            </div>
          )
        }

        if (noAplica) {
          return (
            <span style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>N/A</span>
          )
        }

        return (
          <div>
            <div style={{ fontWeight: 500 }}>{formatCurrency(garantia)}</div>
            <div style={{ width: '60px', height: '5px', backgroundColor: '#e5e7eb', borderRadius: 'var(--radius-xs)', overflow: 'hidden', marginTop: '2px' }}>
              <div style={{ width: `${porcentajeCubierto}%`, height: '100%', backgroundColor: cubreGarantia ? '#10b981' : porcentajeCubierto >= 70 ? '#f59e0b' : '#ef4444', borderRadius: 'var(--radius-xs)' }} />
            </div>
            <span style={{ fontSize: '9px', color: cubreGarantia ? '#10b981' : '#6b7280' }}>{cobroApp === 0 ? 'Sin datos' : `${porcentajeCubierto}%`}{cubreGarantia ? ' ✓' : ''}</span>
          </div>
        )
      }
    },
    {
      id: 'proyectado_alquiler',
      accessorFn: (row) => row.proyectado_alquiler || 0,
      header: 'Proy.',
      enableSorting: true,
      cell: ({ row }) => {
        const proyectado = row.original.proyectado_alquiler || 0
        const cobroApp = row.original.ganancia_cabify || 0
        if (proyectado === 0) return <span style={{ color: 'var(--text-muted)' }}>-</span>
        // Barra de progreso: cobro app Cabify / proyectado (cuánto del proyectado cubre lo ya generado)
        const porcentaje = proyectado > 0 ? Math.min(100, Math.round((cobroApp / proyectado) * 100)) : 0
        const cubre = cobroApp >= proyectado && cobroApp > 0
        return (
          <div>
            <div style={{ fontWeight: 600 }}>{formatCurrency(proyectado)}</div>
            <div style={{ width: '60px', height: '5px', backgroundColor: '#e5e7eb', borderRadius: 'var(--radius-xs)', overflow: 'hidden', marginTop: '2px' }}>
              <div style={{ width: `${porcentaje}%`, height: '100%', backgroundColor: cubre ? '#10b981' : porcentaje >= 70 ? '#f59e0b' : '#ef4444', borderRadius: 'var(--radius-xs)' }} />
            </div>
            <span style={{ fontSize: '9px', color: cubre ? '#10b981' : '#6b7280' }}>{cobroApp === 0 ? 'Sin datos' : `${porcentaje}%`}{cubre ? ' ✓' : ''}</span>
          </div>
        )
      }
    },
    /* Columna Peajes oculta (los peajes se siguen cobrando y sumando al total) */
    {
      id: 'incidencias',
      header: 'Inc.',
      accessorFn: (row) => row.monto_penalidades || 0,
      // Filtro "Tiene / No tiene" en lugar de rango de montos (mismo criterio que la celda).
      meta: {
        filterValue: (row: FacturacionConductor) =>
          (row.monto_penalidades || 0) !== 0
            || (row.penalidades_detalle || []).some(p => !p.categoria || p.categoria === 'P006' || p.categoria === 'P007')
            ? 'Tiene' : 'No tiene',
      },
      cell: ({ row }) => {
        // Solo mostrar penalidades "en contra" (P006/P007). Las P004 (a favor)
        // ya se muestran en la columna Tickets a Favor.
        const penalidades = (row.original.penalidades_detalle || [])
          .filter(p => !p.categoria || p.categoria === 'P006' || p.categoria === 'P007')
        const montoPen = row.original.monto_penalidades || 0

        if (penalidades.length === 0 && montoPen === 0) {
          return <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>-</span>
        }

        const count = penalidades.length || (montoPen > 0 ? 1 : 0)

        const handleClick = (e: React.MouseEvent) => {
          e.stopPropagation()
          const html = penalidades.length > 0
            ? `<table style="width:100%;text-align:left;font-size:13px;border-collapse:collapse;">
                <thead><tr style="border-bottom:2px solid var(--border-primary);">
                  <th style="padding:8px;">Detalle</th>
                  <th style="padding:8px;text-align:right;">Monto</th>
                </tr></thead>
                <tbody>${penalidades.map((p: any) => `<tr style="border-bottom:1px solid var(--border-secondary);"><td style="padding:8px;">${p.detalle}</td><td style="padding:8px;text-align:right;font-weight:600;">${formatCurrency(p.monto)}</td></tr>`).join('')}</tbody>
                <tfoot><tr style="border-top:2px solid var(--border-primary);font-weight:700;">
                  <td style="padding:8px;">Total</td>
                  <td style="padding:8px;text-align:right;">${formatCurrency(montoPen)}</td>
                </tr></tfoot>
              </table>`
            : `<p>Total penalidades: <strong>${formatCurrency(montoPen)}</strong></p>`

          Alerta.fire({
            title: `Incidencias - ${row.original.conductor_nombre}`,
            html,
            width: 500,
            confirmButtonText: 'Cerrar',
            confirmButtonColor: '#6B7280',
            customClass: { popup: 'fact-modal' }
          })
        }

        return (
          <button
            onClick={handleClick}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '1px',
              padding: '2px 0',
              border: 'none',
              cursor: 'pointer',
              fontSize: '11px',
              fontWeight: 600,
              // Sobrio: sin fondo, texto rojo (sigue siendo clickeable)
              background: 'transparent',
              color: 'var(--color-danger)',
              width: '100%',
              maxWidth: '70px',
            }}
            title={`${count} incidencia${count > 1 ? 's' : ''} — ${formatCurrency(montoPen)}`}
          >
            <span>{count}</span>
            <span style={{ fontSize: '9px', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>
              {formatCurrency(montoPen)}
            </span>
          </button>
        )
      },
      enableSorting: true,
    },
    {
      id: 'tickets_favor',
      header: 'Tickets Fav.',
      accessorFn: (row) => row.monto_tickets_favor || 0,
      // Filtro "Tiene / No tiene" en lugar de rango de montos.
      meta: { filterValue: (row: FacturacionConductor) => ((row.monto_tickets_favor || 0) !== 0 ? 'Tiene' : 'No tiene') },
      cell: ({ row }) => {
        const tickets = row.original.tickets_detalle || []
        const montoTickets = row.original.monto_tickets_favor || 0

        if (tickets.length === 0 && montoTickets === 0) {
          return <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>-</span>
        }

        const count = tickets.length || (montoTickets > 0 ? 1 : 0)

        const handleClick = (e: React.MouseEvent) => {
          e.stopPropagation()
          const html = tickets.length > 0
            ? `<table style="width:100%;text-align:left;font-size:13px;border-collapse:collapse;">
                <thead><tr style="border-bottom:2px solid var(--border-primary);">
                  <th style="padding:8px;">Detalle</th>
                  <th style="padding:8px;text-align:right;">Monto</th>
                </tr></thead>
                <tbody>${tickets.map((t: any) => `<tr style="border-bottom:1px solid var(--border-secondary);"><td style="padding:8px;">${t.detalle}</td><td style="padding:8px;text-align:right;font-weight:600;color:#059669;">${formatCurrency(t.monto)}</td></tr>`).join('')}</tbody>
                <tfoot><tr style="border-top:2px solid var(--border-primary);font-weight:700;">
                  <td style="padding:8px;">Total</td>
                  <td style="padding:8px;text-align:right;color:#059669;">${formatCurrency(montoTickets)}</td>
                </tr></tfoot>
              </table>`
            : `<p>Total tickets: <strong>${formatCurrency(montoTickets)}</strong></p>`

          Alerta.fire({
            title: `Tickets a Favor - ${row.original.conductor_nombre}`,
            html,
            width: 500,
            confirmButtonText: 'Cerrar',
            confirmButtonColor: '#6B7280',
            customClass: { popup: 'fact-modal' }
          })
        }

        return (
          <button
            onClick={handleClick}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '1px',
              padding: '3px 6px',
              borderRadius: 'var(--radius-sm)',
              border: 'none',
              cursor: 'pointer',
              fontSize: '11px',
              fontWeight: 600,
              background: 'rgba(5, 150, 105, 0.1)',
              color: '#059669',
              width: '100%',
              maxWidth: '70px',
            }}
            title={`${count} ticket${count > 1 ? 's' : ''} — ${formatCurrency(montoTickets)}`}
          >
            <span>{count}</span>
            <span style={{ fontSize: '9px', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>
              -{formatCurrency(montoTickets)}
            </span>
          </button>
        )
      },
      enableSorting: true,
    },
    {
      id: 'promos_descuentos',
      header: 'Promos/Desc.',
      accessorFn: (row) => promosDescuentosDe(row).reduce((s, i) => s + i.monto, 0),
      // Filtro por tipo: cualquier promoción (PRM...) cuenta como Promo. El filtro de la
      // tabla admite un valor por fila, así que quien tiene los dos va en «Referido + Promo».
      meta: {
        filterValue: (row: FacturacionConductor) => {
          const items = promosDescuentosDe(row)
          const referido = items.some(i => i.etiqueta.startsWith('Referido'))
          const promo = items.some(i => !i.etiqueta.startsWith('Referido'))
          return referido && promo ? 'Referido + Promo' : referido ? 'Referido' : promo ? 'Promo' : 'N/A'
        },
        filterOrder: ['N/A', 'Referido', 'Promo', 'Referido + Promo'],
      },
      cell: ({ row }) => {
        const items = promosDescuentosDe(row.original)
        if (items.length === 0) {
          return <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>N/A</span>
        }
        const total = items.reduce((s, i) => s + i.monto, 0)
        return (
          <div title={items.map(i => `${i.etiqueta}: ${formatCurrency(i.monto)}`).join('\n')} style={{ lineHeight: 1.25 }}>
            <div style={{ fontWeight: 600, color: '#059669', fontSize: '12px' }}>{formatCurrency(total)}</div>
            <div style={{ fontSize: '10px', color: 'var(--text-tertiary, #9ca3af)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 140 }}>
              {items.map(i => i.etiqueta.startsWith('Referido') ? 'Referido' : i.etiqueta.split(' - ')[0]).filter((v, i, a) => a.indexOf(v) === i).join(' · ')}
            </div>
          </div>
        )
      },
      enableSorting: true,
    },
    {
      // Saldo al cierre de la semana anterior. Si el conductor pagó durante la semana,
      // esos pagos se informan en el (i) y NO se suman acá (ya están en el TOTAL).
      id: 'saldo_anterior',
      accessorFn: (f) => saldosSeparados.get(f.conductor_id)?.saldoCierre ?? f.saldo_anterior,
      header: 'Saldo Ant.',
      cell: ({ row }) => {
        const separado = saldosSeparados.get(row.original.conductor_id)
        const valor = separado ? separado.saldoCierre : row.original.saldo_anterior
        const saldo = Math.abs(valor) < 0.01 ? 0 : valor
        return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
          <span style={{
            fontSize: '11px',
            fontWeight: saldo !== 0 ? 600 : 400,
            color: saldo > 0 ? 'var(--badge-red-text)' : saldo < 0 ? 'var(--badge-green-text)' : 'var(--text-muted)'
          }}>
            {saldo !== 0 ? formatCurrency(saldo) : '-'}
          </span>
          {separado && (
            <AdaptiveTooltip
              content={
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span>Pagos y ajustes de esta semana (ya aplicados en el total):</span>
                  {separado.pagos.map((p, idx) => (
                    <span key={idx}>{p.monto < 0 ? '+' : '-'}{formatCurrency(Math.abs(p.monto))} · {p.esAjuste ? 'Ajuste · ' : ''}{p.ref}{p.fecha ? ` · ${fechaHoraAR(p.fecha)} hs` : ''}</span>
                  ))}
                  <span>Saldo aplicado en el total: {formatCurrency(row.original.saldo_anterior)}</span>
                </div>
              }
              width={300}
              variant="dark"
            >
              <span style={{ display: 'flex', alignItems: 'center', cursor: 'help', color: 'var(--text-secondary)' }}>
                <Info size={12} />
              </span>
            </AdaptiveTooltip>
          )}
        </span>
        )
      },
      enableSorting: true,
    },

    {
      accessorKey: 'total_a_pagar',
      header: 'TOTAL',
      cell: ({ row }) => {
        const total = row.original.total_a_pagar
        return (
          // Sobrio: monto en negrita del color (rojo debe / verde a favor), sin fondo
          <span style={{
            fontSize: '11px',
            fontWeight: 700,
            color: total > 0 ? 'var(--badge-red-text)' : 'var(--badge-green-text)'
          }}>
            {formatCurrency(total)}
          </span>
        )
      },
      enableSorting: true,
    },
    {
      id: 'estado_billing',
      header: 'Estado',
      accessorFn: (row) => row.estado_billing || '',
      cell: ({ row }) => {
        const estado = row.original.estado_billing
        if (!estado) return '-'
        // Mismo estilo que las etiquetas de estado del sistema (punto + texto)
        const colores: Record<string, string> = { 'Activo': 'green', 'Pausa': 'yellow', 'De baja': 'red' }
        const noCoincide = row.original.fecha_baja_no_coincide
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <span className={`dt-badge dt-badge-${noCoincide ? 'orange' : colores[estado] || 'gray'}`}>
              {estado}
            </span>
            {noCoincide && (
              <span className="fact-tooltip-wrap" style={{ cursor: 'help', position: 'relative', display: 'inline-flex' }}>
                <AlertTriangle size={13} style={{ color: '#f59e0b' }} />
                <span className="fact-tooltip">Fecha de baja no coincide con fin de asignación</span>
              </span>
            )}
          </div>
        )
      },
      enableSorting: true,
      filterFn: 'equals',
    },
    {
      id: 'acciones',
      header: () => (
        <ExcelColumnFilter
          label="Acciones"
          options={[
            { value: 'Activado', label: 'Efectivo activado' },
            { value: 'Desactivado', label: 'Efectivo desactivado' },
          ]}
          selectedValues={filtroEfectivo}
          onSelectionChange={setFiltroEfectivo}
          filterId="efectivo"
          openFilterId={openColumnFilter}
          onOpenChange={setOpenColumnFilter}
        />
      ),
      cell: ({ row }) => (
        <div style={{ display: 'flex', gap: '4px', justifyContent: 'center' }}>
          <button
            className="dt-btn-action dt-btn-view"
            onClick={(e) => { e.stopPropagation(); verDetalle(row.original) }}
            data-tooltip="Ver detalle"
            style={{ padding: '6px' }}
          >
            <Eye size={14} />
          </button>
          {row.original.cabify_driver_id && (
            <button
              className="dt-btn-action"
              onClick={(e) => { e.stopPropagation(); toggleEfectivoCabify(row.original) }}
              data-tooltip={row.original.permiso_efectivo === 'Activado' ? 'Desactivar efectivo' : 'Activar efectivo'}
              style={{
                padding: '6px',
                color: row.original.permiso_efectivo === 'Activado' ? '#16a34a' : '#dc2626',
              }}
            >
              {row.original.permiso_efectivo === 'Activado' ? <Zap size={14} /> : <ZapOff size={14} />}
            </button>
          )}
        </div>
      )
    }
  ], [excesos, modoVistaPrevia, conductorFilter, opcionesFiltroConductor, filtroEmpresa, filtroApp, filtroLicencia, filtroTurno, filtroEfectivo, tipoFilter, patenteFilter, openColumnFilter, saldosSeparados, appsPorConductor, licenciaPorConductor, periodoPorCodigo, filtroTarifa, filtroPromo, opcionesFiltroAlquiler])

  // Info de la semana
  const infoSemana = useMemo(() => {
    const semana = getISOWeek(semanaActual.inicio)
    const anio = getISOWeekYear(semanaActual.inicio)
    const inicio = format(semanaActual.inicio, 'dd/MM', { locale: es })
    const fin = format(semanaActual.fin, 'dd/MM', { locale: es })
    return { semana, anio, inicio, fin }
  }, [semanaActual])

  // La semana que se está viendo queda en la URL (sin sumar entradas al historial).
  useEffect(() => {
    const semanaTxt = String(infoSemana.semana)
    const anioTxt = String(infoSemana.anio)
    if (searchParams.get('semana') === semanaTxt && searchParams.get('anio') === anioTxt) return
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      next.set('semana', semanaTxt)
      next.set('anio', anioTxt)
      return next
    }, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [infoSemana.semana, infoSemana.anio])

  // Lista de semanas disponibles desde periodos_facturacion (BD)
  const [semanasDisponibles, setSemanasDisponibles] = useState<{ value: string; semana: number; anio: number; inicioFmt: string; finFmt: string; inicio: Date; fin: Date }[]>([])
  const [dropdownAbierto, setDropdownAbierto] = useState(false)
  const [busquedaSemana, setBusquedaSemana] = useState('')
  const dropdownRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    async function cargarSemanas() {
      try {
        let q = (supabase.from('periodos_facturacion') as any)
          .select('anio, semana, fecha_inicio, fecha_fin, sede_id')
          .order('anio', { ascending: false })
          .order('semana', { ascending: false })
        // Mismo criterio que el período: con "Todas", la sede del usuario
        const sedeFacturacion = sedeActualId || sedeUsuario?.id || null
        if (sedeFacturacion) q = q.eq('sede_id', sedeFacturacion)
        const { data, error } = await q
        if (error) {
          console.error('[semanas dropdown] error:', error)
          return
        }
        if (!Array.isArray(data)) return
        const seen = new Set<string>()
        const opciones: { value: string; semana: number; anio: number; inicioFmt: string; finFmt: string; inicio: Date; fin: Date }[] = []
        for (const p of data) {
          if (!p || p.anio == null || p.semana == null || !p.fecha_inicio || !p.fecha_fin) continue
          const value = `${p.anio}-${p.semana}`
          if (seen.has(value)) continue
          seen.add(value)
          try {
            const inicio = parseISO(p.fecha_inicio)
            const fin = parseISO(p.fecha_fin)
            if (isNaN(inicio.getTime()) || isNaN(fin.getTime())) continue
            opciones.push({
              value,
              semana: p.semana,
              anio: p.anio,
              inicioFmt: format(inicio, 'dd/MM', { locale: es }),
              finFmt: format(fin, 'dd/MM', { locale: es }),
              inicio,
              fin
            })
          } catch (e) {
            console.warn('[semanas dropdown] periodo inválido:', p, e)
          }
        }
        setSemanasDisponibles(opciones)
      } catch (e) {
        console.error('[semanas dropdown] fallo carga:', e)
      }
    }
    cargarSemanas()
  }, [sedeActualId, sedeUsuario?.id])

  // Cerrar dropdown al click fuera
  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownAbierto(false)
        setBusquedaSemana('')
      }
    }
    if (dropdownAbierto) document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [dropdownAbierto])

  const semanasFiltradas = useMemo(() => {
    if (!busquedaSemana.trim()) return semanasDisponibles
    const q = busquedaSemana.toLowerCase()
    return semanasDisponibles.filter(op =>
      `semana ${op.semana} ${op.inicioFmt} ${op.finFmt} ${op.anio}`.toLowerCase().includes(q)
    )
  }, [semanasDisponibles, busquedaSemana])

  function onSelectSemana(op: { inicio: Date; fin: Date }) {
    setSemanaActual({ inicio: op.inicio, fin: op.fin })
    setDropdownAbierto(false)
    setBusquedaSemana('')
  }

  const valorSemanaActual = `${infoSemana.anio}-${infoSemana.semana}`

  // Mapa de alquiler proyectado por conductor_id para Preview Facturación
  const proyectadoAlquilerMap = useMemo(() => {
    const m = new Map<string, number>()
    const src = modoVistaPrevia ? vistaPreviaData : facturaciones
    src.forEach(f => {
      if ((f.proyectado_alquiler || 0) > 0) {
        m.set(f.conductor_id, f.proyectado_alquiler!)
      }
    })
    return m
  }, [facturaciones, vistaPreviaData, modoVistaPrevia])

  // Descuento de la promoción (10% del alquiler) proyectado a la semana, por conductor_id.
  // Si todos los días cobrados tuvieron la promo, los días proyectados también, mientras la
  // promo siga vigente. Solo para conductores cuyo alquiler se proyecta.
  const proyectadoPromoAlquilerMap = useMemo(() => {
    const m = new Map<string, { total: number; extra: number }>()
    const src = modoVistaPrevia ? vistaPreviaData : facturaciones
    const finSemana = periodo ? parseISO(periodo.fecha_fin) : semanaActual.fin
    src.forEach(f => {
      const alquiler = f.subtotal_alquiler || 0
      const proyectado = f.proyectado_alquiler || 0
      if (alquiler <= 0 || proyectado <= alquiler) return
      // Vista Previa y semana guardada tienen las mismas líneas (_detalles) y los mismos días
      const calculo = ((f as any)._detalles || [])
        .filter((d: any) => d.referencia_tipo === REFERENCIA_PROMOCION)
        .map((d: any) => leerCalculoPromocion(d.descripcion))
        .find((c: any) => c?.tipo === 'alquiler')
      if (!calculo) return
      const diasCobrados = Number(f.turnos_cobrados) || 0
      if (diasCobrados <= 0 || (calculo.dias?.length || 0) < Math.ceil(diasCobrados)) return
      const precioDiario = alquiler / diasCobrados
      const diasExtra = Math.round((proyectado - alquiler) / precioDiario)
      let diasConPromo = 0
      for (let i = 0; i < diasExtra; i++) {
        const d = new Date(finSemana)
        d.setDate(d.getDate() - i)
        if (format(d, 'yyyy-MM-dd') <= calculo.promocion.hasta) diasConPromo++
      }
      const montoActual = Number(calculo.monto) || 0
      const extra = Math.round(precioDiario * calculo.porcentaje * diasConPromo * 100) / 100
      m.set(f.conductor_id, { total: Math.round((montoActual + extra) * 100) / 100, extra })
    })
    return m
  }, [facturaciones, vistaPreviaData, modoVistaPrevia, periodo, semanaActual])

  // Si estamos en modo Preview Facturación, mostrar el componente de preview
  if (showSiFacturaPreview && siFacturaPreviewData.length > 0) {
    // Usar datos del período si existe, sino de semanaActual (Vista Previa)
    const semanaNum = periodo ? periodo.semana : infoSemana.semana
    const anioNum = periodo ? periodo.anio : infoSemana.anio
    const fechaInicioStr = periodo
      ? format(parseISO(periodo.fecha_inicio), 'dd/MM/yyyy')
      : format(semanaActual.inicio, 'dd/MM/yyyy')
    const fechaFinStr = periodo
      ? format(parseISO(periodo.fecha_fin), 'dd/MM/yyyy')
      : format(semanaActual.fin, 'dd/MM/yyyy')

    return (
      <FacturacionPreviewTable
        data={siFacturaPreviewData}
        conceptos={conceptosNomina}
        semana={semanaNum}
        anio={anioNum}
        fechaInicio={fechaInicioStr}
        fechaFin={fechaFinStr}
        periodoAbierto={false}
        conceptosPendientes={[]}
        onEnlazarConcepto={undefined}
        onClose={() => {
          setShowSiFacturaPreview(false)
          setSiFacturaPreviewData([])
          setConceptosPendientes([])
        }}
        onExport={exportarSiFacturaExcel}
        exporting={exportingSiFactura}
        onSync={undefined}
        proyectadoAlquilerMap={proyectadoAlquilerMap}
        proyectadoPromoAlquilerMap={proyectadoPromoAlquilerMap}
      />
    )
  }

  // Si estamos en modo RIT Preview, mostrar el componente de preview
  if (showRITPreview && periodo) {
    return (
      <RITPreviewTable
        data={ritPreviewData}
        semana={periodo.semana}
        anio={periodo.anio}
        fechaInicio={format(parseISO(periodo.fecha_inicio), 'dd/MM/yyyy')}
        fechaFin={format(parseISO(periodo.fecha_fin), 'dd/MM/yyyy')}
        periodoAbierto={false}
        onClose={() => {
          setShowRITPreview(false)
          setRitPreviewData([])
        }}
        onSync={undefined}
        conceptos={conceptosNomina}
      />
    )
  }

  // Si estamos en modo Cargar Pagos DiDi, mostrar preview del cruce del Excel
  if (showDidiPagosPreview) {
    const semanaNum = periodo?.semana || infoSemana.semana
    const anioNum = periodo?.anio || infoSemana.anio
    const aRegistrar = didiPagosData.filter(d => !d.ya_registrado)
    const totalDidi = aRegistrar.reduce((s, d) => s + d.monto_didi, 0)
    const totalDeuda = aRegistrar.reduce((s, d) => s + d.total_a_pagar, 0)
    const totalYaCobrado = aRegistrar.reduce((s, d) => s + d.monto_cobrado, 0)
    const totalSaldo = aRegistrar.reduce((s, d) => s + (d.total_a_pagar - d.monto_cobrado - d.monto_didi - (d.posteriores || 0)), 0)
    const cerrar = () => cerrarVistaPagosApp('DiDi')
    const avisoDidi = avisoPagosRepetidos?.app === 'DiDi' ? avisoPagosRepetidos : null

    return (
      <div className="fact-preview-container">
        <div className="fact-preview-header">
          <div className="fact-preview-header-left">
            <button className="fact-preview-back-btn" onClick={cerrar}>
              <X size={14} /> Volver
            </button>
            <div className="fact-preview-title">
              <h2>Cargar Pagos DiDi - S{semanaNum}/{anioNum}</h2>
              <span className="fact-preview-subtitle">
                {aRegistrar.length} pagos a registrar
                {didiNoCruzados.length > 0 && ` · ${didiNoCruzados.length} sin cruzar`}
                {didiIgnoradas > 0 && ` · ${didiIgnoradas} filas en $0 ignoradas`}
              </span>
            </div>
            <div className="fact-preview-stats-inline">
              <span className="fact-stat-inline">Deuda: <strong>{formatCurrency(totalDeuda)}</strong></span>
              <span className="fact-stat-inline">Ya cobrado: <strong>{formatCurrency(totalYaCobrado)}</strong></span>
              <span className="fact-stat-inline cabify-pagos-highlight">Pago DiDi: <strong>{formatCurrency(totalDidi)}</strong></span>
              <span className="fact-stat-inline">Saldo: <strong>{formatCurrency(Math.max(0, totalSaldo))}</strong></span>
            </div>
          </div>
          <div className="fact-preview-header-right">
            {avisoDidi && (
              <button
                className="fact-btn-export fact-btn--preview"
                style={{ color: '#dc2626', borderColor: '#fca5a5', background: 'rgba(220, 38, 38, 0.06)' }}
                title={`Parece el archivo de la semana ${avisoDidi.semanaAnterior}`}
                onClick={() => void verAvisoPagosRepetidos(avisoDidi)}
              >
                <AlertTriangle size={12} /> Igual a S{avisoDidi.semanaAnterior}
              </button>
            )}
            <button
              className="fact-preview-btn sync"
              onClick={() => void (avisoDidi ? verAvisoPagosRepetidos(avisoDidi) : procesarPagosDidiBatch())}
              disabled={procesandoDidiPagos || aRegistrar.length === 0}
            >
              {procesandoDidiPagos ? <Loader2 size={14} className="spinning" /> : <Banknote size={14} />}
              {procesandoDidiPagos ? 'Procesando...' : 'Confirmar Pagos'}
            </button>
          </div>
        </div>

        <div className="fact-preview-table-wrapper">
          <table className="fact-preview-table cabify-pagos-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Conductor</th>
                <th className="col-center">Patente</th>
                <th>En el Excel</th>
                <th className="col-center">Cruce por</th>
                <th className="col-money">Total a Pagar</th>
                <th className="col-money">Ya Cobrado</th>
                <th className="col-money cabify-pagos-col-th">Pago DiDi</th>
                <th className="col-money">Saldo</th>
              </tr>
            </thead>
            <tbody>
              {didiPagosData.map((row, idx) => {
                const pendiente = row.total_a_pagar - row.monto_cobrado
                const saldo = Math.round((pendiente - row.monto_didi - (row.posteriores || 0)) * 100) / 100
                return (
                  <tr key={row.facturacion_id} className={!row.ya_registrado && saldo > 0 ? 'cabify-pagos-saldo-row' : ''} style={row.ya_registrado ? { opacity: 0.5 } : undefined}>
                    <td className="col-center cabify-pagos-row-num">{idx + 1}</td>
                    <td className="col-nombre">{row.conductor_nombre}</td>
                    <td className="col-center">{row.patente ? <PatenteBadge patente={row.patente} size="sm" /> : '-'}</td>
                    <td style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{row.excel}</td>
                    <td className="col-center">{row.metodo}</td>
                    <td className="col-money">{formatCurrency(row.total_a_pagar)}</td>
                    <td className={`col-money ${row.monto_cobrado > 0 ? 'cabify-pagos-cobrado' : 'cabify-pagos-muted'}`}>
                      {row.monto_cobrado > 0 ? formatCurrency(row.monto_cobrado) : '-'}
                    </td>
                    <td className="col-money cabify-pagos-col cabify-pagos-importe">{formatCurrency(row.monto_didi)}</td>
                    <td
                      className={`col-money ${row.ya_registrado ? 'cabify-pagos-muted' : saldo > 0 ? 'cabify-pagos-saldo' : 'cabify-pagos-pagado'}`}
                      title={row.posteriores ? `Incluye ${formatCurrency(row.posteriores)} de pagos cargados después del cálculo de la factura` : undefined}
                    >
                      {row.ya_registrado
                        ? 'YA REGISTRADO'
                        : saldo > 0 ? formatCurrency(saldo) : saldo < 0 ? `A favor ${formatCurrency(-saldo)}` : 'PAGADO'}
                    </td>
                  </tr>
                )
              })}
              {didiPagosData.length === 0 && (
                <tr><td colSpan={9} className="col-center cabify-pagos-muted">Ninguna fila del Excel cruzó con un conductor facturado de la semana</td></tr>
              )}
            </tbody>
            <tfoot>
              <tr className="totals-row">
                <td colSpan={5} className="col-right">TOTALES A REGISTRAR:</td>
                <td className="col-money">{formatCurrency(totalDeuda)}</td>
                <td className="col-money cabify-pagos-cobrado">{formatCurrency(totalYaCobrado)}</td>
                <td className="col-money cabify-pagos-col cabify-pagos-importe">{formatCurrency(totalDidi)}</td>
                <td className="col-money cabify-pagos-saldo">{formatCurrency(Math.max(0, totalSaldo))}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        {didiNoCruzados.length > 0 && (
          <div style={{ marginTop: '16px' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: '13px', color: 'var(--text-primary)' }}>
              Sin cruzar ({didiNoCruzados.length}) — no se registran
            </h3>
            <div className="fact-preview-table-wrapper" style={{ maxHeight: '30vh' }}>
              <table className="fact-preview-table cabify-pagos-table">
                <thead>
                  <tr>
                    <th className="col-center">Fila</th>
                    <th>Nombre (Excel)</th>
                    <th className="col-center">Celular (Excel)</th>
                    <th className="col-money">Monto</th>
                    <th>Motivo</th>
                  </tr>
                </thead>
                <tbody>
                  {didiNoCruzados.map(nc => (
                    <tr key={nc.fila.fila}>
                      <td className="col-center cabify-pagos-row-num">{nc.fila.fila}</td>
                      <td className="col-nombre">{nc.fila.nombre}</td>
                      <td className="col-center">{nc.fila.telefono}</td>
                      <td className="col-money">{formatCurrency(nc.fila.monto)}</td>
                      <td style={{ color: '#DC2626' }}>{nc.motivo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <style>{PAGOS_APP_CSS}</style>
      </div>
    )
  }

  // Si estamos en modo Cargar Pagos Cabify, mostrar preview de pagos
  if (showCabifyPagosPreview && cabifyPagosData.length > 0) {
    const semanaNum = periodo?.semana || infoSemana.semana
    const anioNum = periodo?.anio || infoSemana.anio
    const totalDescontar = cabifyPagosData.reduce((s, d) => s + d.importe_descontar, 0)
    const totalDeuda = cabifyPagosData.reduce((s, d) => s + d.total_a_pagar, 0)
    const totalSaldo = cabifyPagosData.reduce((s, d) => s + (d.total_a_pagar - d.monto_cobrado - d.importe_descontar - (d.posteriores || 0)), 0)
    const totalYaCobrado = cabifyPagosData.reduce((s, d) => s + d.monto_cobrado, 0)
    const totalDisponible = cabifyPagosData.reduce((s, d) => s + d.disponible, 0)
    const avisoCabify = avisoPagosRepetidos?.app === 'Cabify' ? avisoPagosRepetidos : null

    return (
      <div className="fact-preview-container">
        {/* Header */}
        <div className="fact-preview-header">
          <div className="fact-preview-header-left">
            <button className="fact-preview-back-btn" onClick={() => cerrarVistaPagosApp('Cabify')}>
              <X size={14} /> Volver
            </button>
            <div className="fact-preview-title">
              <h2>Cargar Pagos Cabify - S{semanaNum}/{anioNum}</h2>
              <span className="fact-preview-subtitle">{cabifyPagosData.length} conductores con pagos a registrar</span>
            </div>
            <div className="fact-preview-stats-inline">
              <span className="fact-stat-inline">Deuda: <strong>{formatCurrency(totalDeuda)}</strong></span>
              <span className="fact-stat-inline cabify-pagos-highlight">Descontar: <strong>{formatCurrency(totalDescontar)}</strong></span>
              <span className="fact-stat-inline">Saldo: <strong>{formatCurrency(Math.max(0, totalSaldo))}</strong></span>
            </div>
          </div>
          <div className="fact-preview-header-right">
            {avisoCabify && (
              <button
                className="fact-btn-export fact-btn--preview"
                style={{ color: '#dc2626', borderColor: '#fca5a5', background: 'rgba(220, 38, 38, 0.06)' }}
                title={`Parece el archivo de la semana ${avisoCabify.semanaAnterior}`}
                onClick={() => void verAvisoPagosRepetidos(avisoCabify)}
              >
                <AlertTriangle size={12} /> Igual a S{avisoCabify.semanaAnterior}
              </button>
            )}
            <button
              className="fact-preview-btn sync"
              onClick={() => void (avisoCabify ? verAvisoPagosRepetidos(avisoCabify) : procesarPagosCabifyBatch())}
              disabled={procesandoCabifyPagos}
            >
              {procesandoCabifyPagos ? <Loader2 size={14} className="spinning" /> : <Banknote size={14} />}
              {procesandoCabifyPagos ? 'Procesando...' : 'Confirmar Pagos'}
            </button>
          </div>
        </div>

        {/* Table */}
        <div className="fact-preview-table-wrapper">
          <table className="fact-preview-table cabify-pagos-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Conductor</th>
                <th className="col-center">DNI</th>
                <th className="col-center">Patente</th>
                <th className="col-money">Total a Pagar</th>
                <th className="col-money">Ya Cobrado</th>
                <th className="col-money">Disponible</th>
                <th className="col-money cabify-pagos-col-th">Importe a Descontar</th>
                <th className="col-money">Saldo Adeudado</th>
              </tr>
            </thead>
            <tbody>
              {cabifyPagosData.map((row, idx) => {
                const pendiente = row.total_a_pagar - row.monto_cobrado
                const saldoRestante = Math.max(0, pendiente - row.importe_descontar - (row.posteriores || 0))
                const cubreTotal = pendiente - row.importe_descontar - (row.posteriores || 0) <= 0

                return (
                  <tr key={row.facturacion_id} className={cubreTotal ? '' : 'cabify-pagos-saldo-row'}>
                    <td className="col-center cabify-pagos-row-num">{idx + 1}</td>
                    <td className="col-nombre">{row.conductor_nombre}</td>
                    <td className="col-center">{row.conductor_dni}</td>
                    <td className="col-center"><PatenteBadge patente={row.patente} size="sm" /></td>
                    <td className="col-money">{formatCurrency(row.total_a_pagar)}</td>
                    <td className={`col-money ${row.monto_cobrado > 0 ? 'cabify-pagos-cobrado' : 'cabify-pagos-muted'}`}>
                      {row.monto_cobrado > 0 ? formatCurrency(row.monto_cobrado) : '-'}
                    </td>
                    <td className="col-money">{formatCurrency(row.disponible)}</td>
                    <td className="col-money cabify-pagos-col cabify-pagos-importe">{formatCurrency(row.importe_descontar)}</td>
                    <td
                      className={`col-money ${cubreTotal ? 'cabify-pagos-pagado' : 'cabify-pagos-saldo'}`}
                      title={row.posteriores ? `Incluye ${formatCurrency(row.posteriores)} de pagos cargados después del cálculo de la factura` : undefined}
                    >
                      {cubreTotal ? 'PAGADO' : formatCurrency(saldoRestante)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr className="totals-row">
                <td colSpan={4} className="col-right">TOTALES:</td>
                <td className="col-money">{formatCurrency(totalDeuda)}</td>
                <td className="col-money cabify-pagos-cobrado">{formatCurrency(totalYaCobrado)}</td>
                <td className="col-money">{formatCurrency(totalDisponible)}</td>
                <td className="col-money cabify-pagos-col cabify-pagos-importe">{formatCurrency(totalDescontar)}</td>
                <td className="col-money cabify-pagos-saldo">{formatCurrency(Math.max(0, totalSaldo))}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <style>{PAGOS_APP_CSS}</style>
      </div>
    )
  }

  // Si estamos en modo Cabify Preview, mostrar el componente de preview
  if (showCabifyPreview && cabifyPreviewData.length > 0) {
    const semanaNum = periodo ? periodo.semana : infoSemana.semana
    const anioNum = periodo ? periodo.anio : infoSemana.anio
    const fechaInicioStr = periodo
      ? format(parseISO(periodo.fecha_inicio), 'dd/MM/yyyy')
      : format(semanaActual.inicio, 'dd/MM/yyyy')
    const fechaFinStr = periodo
      ? format(parseISO(periodo.fecha_fin), 'dd/MM/yyyy')
      : format(semanaActual.fin, 'dd/MM/yyyy')

    return (
      <CabifyPreviewTable
        data={cabifyPreviewData}
        semana={semanaNum}
        anio={anioNum}
        fechaInicio={fechaInicioStr}
        fechaFin={fechaFinStr}
        periodoId={undefined}
        onClose={() => {
          setShowCabifyPreview(false)
          setCabifyPreviewData([])
        }}
        onExport={exportarCabifyExcel}
        exporting={exportingCabify}
        onSync={undefined}
      />
    )
  }

  // Funciones de sync deshabilitadas temporalmente - previews son solo vista previa (read-only)
  void syncRITChanges; void syncFacturacionChanges; void enlazarConceptoPendiente; void syncCabifyChanges; void conceptosPendientes

  return (
    <>
      {/* Loading Overlay - bloquea toda la pantalla */}
      <LoadingOverlay show={loading} message="Cargando facturacion..." size="lg" />

      {/* Selector de semana */}
      <div className="fact-semana-selector">
        <div className="fact-semana-nav">
          <button className="fact-nav-btn" onClick={semanaAnterior} title="Semana anterior">
            <ChevronLeft size={18} />
          </button>
          <div ref={dropdownRef} style={{ position: 'relative' }}>
            <div
              className="fact-semana-info"
              onClick={() => setDropdownAbierto(o => !o)}
              style={{ cursor: 'pointer', userSelect: 'none' }}
              title="Click para cambiar semana"
            >
              <span className="fact-semana-titulo">Semana {infoSemana.semana}</span>
              <span className="fact-semana-fecha">{infoSemana.inicio} - {infoSemana.fin} / {infoSemana.anio}</span>
            </div>
            {dropdownAbierto && (
              <div
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 6px)',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  background: 'var(--bg-primary)',
                  border: '1px solid var(--border-primary)',
                  borderRadius: 'var(--radius-md)',
                  boxShadow: '0 8px 24px rgba(0,0,0,0.15)',
                  zIndex: 'var(--z-dropdown)',
                  width: '300px',
                  maxHeight: '380px',
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'hidden'
                }}
              >
                <div style={{ padding: '8px', borderBottom: '1px solid var(--border-primary)' }}>
                  <input
                    type="text"
                    autoFocus
                    placeholder="Buscar semana o fecha..."
                    value={busquedaSemana}
                    onChange={(e) => setBusquedaSemana(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '6px 10px',
                      border: '1px solid var(--border-primary)',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg-secondary)',
                      color: 'var(--text-primary)',
                      fontSize: '13px',
                      outline: 'none'
                    }}
                  />
                </div>
                <div style={{ overflowY: 'auto', flex: 1 }}>
                  {semanasFiltradas.length === 0 ? (
                    <div style={{ padding: '12px', fontSize: '13px', color: 'var(--text-tertiary)', textAlign: 'center' }}>
                      Sin resultados
                    </div>
                  ) : (
                    semanasFiltradas.map(op => {
                      const seleccionada = op.value === valorSemanaActual
                      return (
                        <div
                          key={op.value}
                          onClick={() => onSelectSemana(op)}
                          style={{
                            padding: '8px 12px',
                            cursor: 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            background: seleccionada ? 'var(--bg-tertiary)' : 'transparent',
                            borderLeft: seleccionada ? '3px solid var(--color-info, #3b82f6)' : '3px solid transparent'
                          }}
                          onMouseEnter={(e) => { if (!seleccionada) e.currentTarget.style.background = 'var(--bg-secondary)' }}
                          onMouseLeave={(e) => { if (!seleccionada) e.currentTarget.style.background = 'transparent' }}
                        >
                          <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
                            Semana {op.semana}
                          </span>
                          <span style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>
                            {op.inicioFmt} - {op.finFmt} / {op.anio}
                          </span>
                        </div>
                      )
                    })
                  )}
                </div>
              </div>
            )}
          </div>
          <button
            className="fact-nav-btn"
            onClick={semanaSiguiente}
            title={new Date() >= semanaActual.inicio && new Date() <= semanaActual.fin ? 'Estás en la semana actual' : 'Semana siguiente'}
            disabled={new Date() >= semanaActual.inicio && new Date() <= semanaActual.fin}
            style={new Date() >= semanaActual.inicio && new Date() <= semanaActual.fin ? { opacity: 0.3, cursor: 'not-allowed' } : {}}
          >
            <ChevronRight size={18} />
          </button>
          {/* Estado del período (junto a la semana) */}
          {periodo && (
            <div className={`fact-periodo-estado ${periodo.estado === 'cerrado' ? 'fact-periodo-estado--cerrado' : periodo.estado === 'abierto' ? 'fact-periodo-estado--abierto' : 'fact-periodo-estado--otro'}`}>
              <AlertCircle size={16} style={{ color: periodo.estado === 'cerrado' ? 'var(--badge-red-text)' : periodo.estado === 'abierto' ? 'var(--badge-green-text)' : 'var(--badge-yellow-text)' }} />
              <span style={{ fontSize: '13px', color: 'var(--text-primary)' }}>
                Estado del período: <strong style={{ textTransform: 'uppercase' }}>{periodo.estado}</strong>
                {periodo.fecha_cierre && ` - Cerrado el ${formatDate(periodo.fecha_cierre)}`}
              </span>
            </div>
          )}
          {/* Semana en curso sin generar (la anterior sigue abierta): se ve igual que una
              semana abierta; los números se calculan al momento */}
          {!periodo && modoVistaPrevia && (
            <div className="fact-periodo-estado fact-periodo-estado--abierto">
              <AlertCircle size={16} style={{ color: 'var(--badge-green-text)' }} />
              <span style={{ fontSize: '13px', color: 'var(--text-primary)' }}>
                Estado del período: <strong>ABIERTO</strong>
              </span>
            </div>
          )}
        </div>
        <div className="fact-semana-actions">
          {/* Botón Generar - solo cuando NO existe período Y la semana anterior está cerrada */}
          {!periodo && !loading && periodoAnteriorCerrado && (
            <button
              className="fact-btn-primary"
              onClick={generarNuevoPeriodo}
              disabled={generando || recalculando}
              title="Generar facturación para esta semana"
            >
              {generando ? (
                <Loader2 size={14} className="spinning" />
              ) : (
                <Play size={14} />
              )}
              {generando ? 'Generando...' : 'Generar'}
            </button>
          )}
          {/* Mensaje si la semana anterior no está cerrada */}
          {!periodo && !loading && !periodoAnteriorCerrado && (
            <span style={{ fontSize: '12px', color: '#EF4444', fontWeight: 500, whiteSpace: 'nowrap' }}>
              Falta cerrar la semana {getISOWeek(subWeeks(semanaActual.inicio, 1))}
            </span>
          )}
          {!periodo && modoVistaPrevia && (
            <button
              className="fact-btn-primary fact-btn--recalcular"
              onClick={cargarVistaPrevia}
              disabled={loadingVistaPrevia || loading}
              title="Volver a calcular la semana con los datos de este momento"
            >
              <Calculator size={14} className={loadingVistaPrevia ? 'spinning' : ''} />
              Recalcular
            </button>
          )}
          {/* Botón Recalcular — cuatro estados según el candado.
              Antes se deshabilitaba con periodo.estado === 'procesando', que es
              justo lo que dejaba al usuario sin salida: el candado impedía la
              única acción que podía liberarlo. Ahora solo bloquea el estado
              local (esta pestaña calculando) o un candado AJENO y VIGENTE. */}
          {(periodo?.estado === 'abierto' || periodo?.estado === 'procesando') && (() => {
            const esMiCandado = !!lockTokenRef.current && periodo?.lock_token === lockTokenRef.current
            const candadoAjenoVigente = lockVigente(periodo) && !esMiCandado
            const candadoHuerfano = lockHuerfano(periodo)

            const etiqueta = recalculando
              ? (recalculandoProgreso.total > 0
                  ? `${recalculandoProgreso.actual}/${recalculandoProgreso.total}`
                  : 'Recalculando...')
              : candadoAjenoVigente
                ? ((periodo?.procesando_total ?? 0) > 0
                    ? `${periodo?.procesando_por || 'Otro usuario'} · ${periodo?.procesando_actual}/${periodo?.procesando_total}`
                    : `${periodo?.procesando_por || 'Otro usuario'} recalculando...`)
                : candadoHuerfano
                  ? 'Forzar recálculo'
                  : 'Recalcular'

            return (
              <button
                className="fact-btn-primary fact-btn--recalcular"
                onClick={() => recalcularPeriodoAbierto()}
                disabled={recalculando || loading || cerrando || candadoAjenoVigente}
                title={
                  candadoAjenoVigente
                    ? `${periodo?.procesando_por || 'Otro usuario'} empezó hace ${Math.max(1, Math.round(minutosDesde(periodo?.procesando_desde)))} min`
                    : candadoHuerfano
                      ? 'Una ejecución anterior quedó interrumpida — se puede forzar'
                      : 'Recalcular incorporando excesos, tickets y penalidades'
                }
                style={candadoHuerfano && !recalculando ? { background: '#f59e0b', borderColor: '#f59e0b' } : undefined}
              >
                {candadoHuerfano && !recalculando
                  ? <AlertTriangle size={14} />
                  : <Calculator size={14} className={recalculando || candadoAjenoVigente ? 'spinning' : ''} />}
                {etiqueta}
              </button>
            )
          })()}
          {/* Botón Cerrar Período - SOLO cuando hay período abierto */}
          {periodo?.estado === 'abierto' && (
            <button
              className="fact-btn-primary fact-btn--cerrar"
              onClick={cerrarPeriodo}
              disabled={recalculando || loading || cerrando || periodoRecalculadoId !== periodo.id}
              title={periodoRecalculadoId !== periodo.id
                ? 'Primero tocá "Recalcular" y esperá a que termine sin errores'
                : 'Cerrar período y copiar conductores a la siguiente semana'}
            >
              <Lock size={14} className={cerrando ? 'spinning' : ''} />
              {cerrando ? 'Cerrando...' : 'Cerrar Período'}
            </button>
          )}
          {/* Botón Reabrir Período - SOLO admin, SOLO período cerrado */}
          {periodo?.estado === 'cerrado' && isAdmin() && (
            <button
              className="fact-btn-primary"
              onClick={reabrirPeriodo}
              disabled={loading}
              title="Reabrir período cerrado (solo administradores)"
              style={{ background: '#f59e0b', borderColor: '#f59e0b' }}
            >
              <Unlock size={14} />
              Reabrir Período
            </button>
           )}
        </div>
      </div>



      {/* Vista Previa Mode */}
      {modoVistaPrevia && (
        <>
          {/* Stats de Vista Previa */}
          {stats && (
            <div className="fact-stats">
              <div
                ref={statsReporte.ref}
                className="fact-stats-grid fact-stats-grid-reporte fact-stats-grid-parejas"
                style={statsReporte.columnas ? { gridTemplateColumns: `repeat(${statsReporte.columnas}, minmax(0, 1fr))` } : undefined}
              >
                <div className="fact-stat-card" onClick={() => showStatInfo('conductores')} style={{ cursor: 'pointer' }}>
                  <Users size={18} className="stat-icon" />
                  <div className="stat-content">
                    <span className="stat-value">{stats.total_conductores}</span>
                    <span className="stat-label">Conductores{'\u00A0'}<StatInfo text="Conductores incluidos en la facturación de la semana, según los filtros aplicados. Click para ver el detalle." /></span>
                  </div>
                </div>
                <div className="fact-stat-card" onClick={() => showStatInfo('proyectado')} style={{ cursor: 'pointer' }}>
                  <Target size={18} className="stat-icon" />
                  <div className="stat-content">
                    <span className="stat-value" style={{ color: 'var(--color-primary)' }}>{formatCurrency(stats.total_proyectado)}</span>
                    <span className="stat-label">Total Proyectado{'\u00A0'}<StatInfo text="Lo que se espera cobrar al cerrar la semana: alquiler proyectado a los días restantes + garantía. El Toshipass no suma. Click para ver el detalle por conductor." /></span>
                  </div>
                </div>
                <div className="fact-stat-card" onClick={() => showStatInfo('cargos')} style={{ cursor: 'pointer' }}>
                  <TrendingUp size={18} className="stat-icon" />
                  <div className="stat-content">
                    <span className="stat-value">{formatCurrency(stats.total_cargos)}</span>
                    <span className="stat-label">Total Cargos{'\u00A0'}<StatInfo text="Suma de los cargos de la semana de todos los conductores. Click para ver el detalle." /></span>
                  </div>
                </div>
                <div className="fact-stat-card" onClick={() => showStatInfo('descuentos')} style={{ cursor: 'pointer' }}>
                  <TrendingDown size={18} className="stat-icon" />
                  <div className="stat-content">
                    <span className="stat-value">{formatCurrency(stats.total_descuentos)}</span>
                    <span className="stat-label">Total Descuentos{'\u00A0'}<StatInfo text="Suma de los descuentos aplicados a los conductores en la semana. Click para ver el detalle." /></span>
                  </div>
                </div>
                <div className="fact-stat-card" onClick={() => showStatInfo('neto')} style={{ cursor: 'pointer' }}>
                  <DollarSign size={18} className="stat-icon" />
                  <div className="stat-content">
                    <span className="stat-value">{formatCurrency(stats.total_neto)}</span>
                    <span className="stat-label">Total Neto{'\u00A0'}<StatInfo text="Total a cobrar: cargos menos descuentos. Click para ver el detalle." /></span>
                  </div>
                </div>
                <div className="fact-stat-card" onClick={() => showStatInfo('deben')} style={{ cursor: 'pointer' }}>
                  <TrendingUp size={18} className="stat-icon red" />
                  <div className="stat-content">
                    <span className="stat-value">{stats.conductores_deben}</span>
                    <span className="stat-label">Deben{'\u00A0'}<StatInfo text={esSemanaEnCurso ? 'Semana en curso: conductores que arrastran saldo anterior (deuda de semanas previas). Click para ver el detalle.' : 'Semana cerrada: conductores que quedaron con saldo pendiente después de los pagos Cabify/DiDi cargados (sin pagos cargados, los que tienen total mayor a cero). Click para ver el detalle.'} /></span>
                  </div>
                </div>
                {(stats.toshipass_cubrio + stats.toshipass_no_cubrio + stats.toshipass_sin_datos) > 0 && (
                  <>
                    <div className="fact-stat-card"
                      onClick={() => setFiltroAlerta(filtroAlerta === 'toshipass_cubrio' ? null : 'toshipass_cubrio')}
                      style={{ cursor: 'pointer', boxShadow: filtroAlerta === 'toshipass_cubrio' ? 'inset 0 0 0 2px #16a34a' : undefined }}
                      title="Conductores que cubrieron el Toshipass con el cobro app de Cabify. Click para filtrar la tabla.">
                      <Ticket size={18} className="stat-icon" style={{ color: '#16a34a' }} />
                      <div className="stat-content">
                        <span className="stat-value" style={{ color: '#16a34a' }}>{stats.toshipass_cubrio}</span>
                        <span className="stat-label">Cubrió Toshipass{'\u00A0'}<StatInfo text="Cubrió Toshipass: conductores con Toshipass cuyo cobro app de Cabify alcanzó para el alquiler y el Toshipass. Click para filtrar la tabla." /></span>
                      </div>
                    </div>
                    <div className="fact-stat-card"
                      onClick={() => setFiltroAlerta(filtroAlerta === 'toshipass_no_cubrio' ? null : 'toshipass_no_cubrio')}
                      style={{ cursor: 'pointer', boxShadow: filtroAlerta === 'toshipass_no_cubrio' ? 'inset 0 0 0 2px #dc2626' : undefined }}
                      title="Conductores que no cubrieron el Toshipass (incluye los que todavía no tienen cobro app de Cabify). Click para filtrar la tabla.">
                      <Ticket size={18} className="stat-icon red" />
                      <div className="stat-content">
                        <span className="stat-value" style={{ color: '#dc2626' }}>{stats.toshipass_no_cubrio + stats.toshipass_sin_datos}</span>
                        <span className="stat-label">No cubrió Toshipass{'\u00A0'}<StatInfo text="No cubrió Toshipass: conductores con Toshipass cuyo cobro app no alcanzó para el alquiler y el Toshipass, o que todavía no tienen cobro app. Click para filtrar la tabla." /></span>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Botones movidos al headerAction del DataTable */}

          {/* Filtros rápidos de alertas */}
          {(() => {
            const countIngreso = vistaPreviaData.filter(f => f.alerta_prorrateo_ingreso).length
            const countSinGnc = vistaPreviaData.filter(f => f.tiene_gnc === false && f.vehiculo_patente).length
            const btnStyle = (active: boolean, bg: string, color: string) => ({
              display: 'inline-flex', alignItems: 'center', gap: '5px',
              padding: '4px 10px', borderRadius: 'var(--radius-lg)', fontSize: '11px', fontWeight: 600 as const,
              border: active ? `2px solid ${color}` : '1px solid var(--border-primary)',
              background: active ? bg : 'var(--bg-secondary)',
              color: active ? color : 'var(--text-secondary)',
              cursor: 'pointer', transition: 'all 0.15s',
            })
            return (
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
                {countSinGnc > 0 && (
                  <button style={btnStyle(filtroAlerta === 'sin_gnc', 'rgba(249,115,22,0.12)', '#ea580c')}
                    onClick={() => setFiltroAlerta(filtroAlerta === 'sin_gnc' ? null : 'sin_gnc')}>
                    <AlertTriangle size={12} /> Sin GNC <span style={{ opacity: 0.7 }}>{countSinGnc}</span>
                  </button>
                )}
                {countIngreso > 0 && (
                  <button style={btnStyle(filtroAlerta === 'ingreso', 'rgba(245,158,11,0.12)', '#d97706')}
                    onClick={() => setFiltroAlerta(filtroAlerta === 'ingreso' ? null : 'ingreso')}>
                    <AlertTriangle size={12} /> Alerta Ingreso <span style={{ opacity: 0.7 }}>{countIngreso}</span>
                  </button>
                )}
                {filtroAlerta && (
                  <button style={{ ...btnStyle(false, '', ''), fontSize: '10px', padding: '3px 8px' }}
                    onClick={() => setFiltroAlerta(null)}>
                    <X size={10} /> Limpiar
                  </button>
                )}
              </div>
            )
          })()}

          {/* DataTable con Vista Previa */}
          <DataTable
            data={vistaPreviaData.filter(f => {
              // Filtro por búsqueda
              if (buscarConductor) {
                const search = buscarConductor.toLowerCase()
                if (!f.conductor_nombre.toLowerCase().includes(search) &&
                    !f.conductor_dni?.toLowerCase().includes(search) &&
                    !f.vehiculo_patente?.toLowerCase().includes(search)) {
                  return false
                }
              }
              // Filtro por alerta
              if (filtroAlerta === 'ingreso' && !f.alerta_prorrateo_ingreso) return false
              if (filtroAlerta === 'sin_gnc' && !(f.tiene_gnc === false && f.vehiculo_patente)) return false
              if (!pasaFiltroToshipass(f, filtroAlerta)) return false
              // Filtros de la tabla: nombre, empresa, app y efectivo
              if (conductorFilter.length > 0 && !conductorFilter.includes(f.conductor_nombre)) return false
              if (!pasaFiltrosTabla(f)) return false
              return true
            })}
            columns={columns}
            // Conductor y Días quedan fijos al desplazar la tabla a la derecha
            stickyLeftColumns={2}
            loading={loadingVistaPrevia}
            searchPlaceholder="Buscar..."
            emptyIcon={<Calculator size={48}
          />}
             emptyTitle="Sin conductores registrados"
             emptyDescription="No hay conductores con asignación activa para esta semana"
            pageSize={100}
            pageSizeOptions={[10, 20, 50, 100]}
            onTableReady={setTableInstance}
            headerAction={
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                <button className="fact-btn-export fact-btn--preview" onClick={prepararSiFacturaPreview} disabled={loadingSiFacturaPreview || vistaPreviaData.length === 0}>
                  {loadingSiFacturaPreview ? <Loader2 size={12} className="spinning" /> : <Eye size={12} />}
                  Prev. Fact.
                </button>
                <button className="fact-btn-export fact-btn--preview" onClick={prepararCabifyPreviewDesdeFacturacion} disabled={loadingCabifyPreview || vistaPreviaData.length === 0}>
                  {loadingCabifyPreview ? <Loader2 size={12} className="spinning" /> : <Eye size={12} />}
                  Prev. Cabify
                </button>
              </div>
            }
          />
        </>
      )}

      {/* Con período generado (solo si no está en modo vista previa) */}
      {periodo && !modoVistaPrevia && (
        <>
          {/* Stats */}
          {stats && (
            <div className="fact-stats">
              <div
                ref={statsReporte.ref}
                className="fact-stats-grid fact-stats-grid-reporte fact-stats-grid-parejas"
                style={statsReporte.columnas ? { gridTemplateColumns: `repeat(${statsReporte.columnas}, minmax(0, 1fr))` } : undefined}
              >
                <div className="fact-stat-card" onClick={() => showStatInfo('conductores')} style={{ cursor: 'pointer' }}>
                  <Users size={18} className="stat-icon" />
                  <div className="stat-content">
                    <span className="stat-value">{stats.total_conductores}</span>
                    <span className="stat-label">Conductores{'\u00A0'}<StatInfo text="Conductores incluidos en la facturación de la semana, según los filtros aplicados. Click para ver el detalle." /></span>
                  </div>
                </div>
                <div className="fact-stat-card" onClick={() => showStatInfo('proyectado')} style={{ cursor: 'pointer' }}>
                  <Target size={18} className="stat-icon" />
                  <div className="stat-content">
                    <span className="stat-value" style={{ color: 'var(--color-primary)' }}>{formatCurrency(stats.total_proyectado)}</span>
                    <span className="stat-label">Total Proyectado{'\u00A0'}<StatInfo text="Lo que se espera cobrar al cerrar la semana: alquiler proyectado a los días restantes + garantía. El Toshipass no suma. Click para ver el detalle por conductor." /></span>
                  </div>
                </div>
                <div className="fact-stat-card" onClick={() => showStatInfo('cargos')} style={{ cursor: 'pointer' }}>
                  <TrendingUp size={18} className="stat-icon" />
                  <div className="stat-content">
                    <span className="stat-value">{formatCurrency(stats.total_cargos)}</span>
                    <span className="stat-label">Total Cargos{'\u00A0'}<StatInfo text="Suma de los cargos de la semana de todos los conductores, más el saldo anterior que deben. Click para ver el detalle." /></span>
                  </div>
                </div>
                <div className="fact-stat-card" onClick={() => showStatInfo('descuentos')} style={{ cursor: 'pointer' }}>
                  <TrendingDown size={18} className="stat-icon" />
                  <div className="stat-content">
                    <span className="stat-value">{formatCurrency(stats.total_descuentos)}</span>
                    <span className="stat-label">Total Descuentos{'\u00A0'}<StatInfo text="Suma de los descuentos aplicados a los conductores en la semana. Click para ver el detalle." /></span>
                  </div>
                </div>
                <div className="fact-stat-card" onClick={() => showStatInfo('neto')} style={{ cursor: 'pointer' }}>
                  <DollarSign size={18} className="stat-icon" />
                  <div className="stat-content">
                    <span className="stat-value">{formatCurrency(stats.total_neto)}</span>
                    <span className="stat-label">Total Neto{'\u00A0'}<StatInfo text="Total a cobrar: suma del total de cada conductor (cargos y saldo anterior, menos descuentos). Click para ver el detalle." /></span>
                  </div>
                </div>
                <div className="fact-stat-card" onClick={() => showStatInfo('deben')} style={{ cursor: 'pointer' }}>
                  <TrendingUp size={18} className="stat-icon red" />
                  <div className="stat-content">
                    <span className="stat-value">{stats.conductores_deben}</span>
                    <span className="stat-label">Deben{'\u00A0'}<StatInfo text={esSemanaEnCurso ? 'Semana en curso: conductores que arrastran saldo anterior (deuda de semanas previas). Click para ver el detalle.' : 'Semana cerrada: conductores que quedaron con saldo pendiente después de los pagos Cabify/DiDi cargados (sin pagos cargados, los que tienen total mayor a cero). Click para ver el detalle.'} /></span>
                  </div>
                </div>
                {(stats.toshipass_cubrio + stats.toshipass_no_cubrio + stats.toshipass_sin_datos) > 0 && (
                  <>
                    <div className="fact-stat-card"
                      onClick={() => setFiltroAlerta(filtroAlerta === 'toshipass_cubrio' ? null : 'toshipass_cubrio')}
                      style={{ cursor: 'pointer', boxShadow: filtroAlerta === 'toshipass_cubrio' ? 'inset 0 0 0 2px #16a34a' : undefined }}
                      title="Conductores que cubrieron el Toshipass con el cobro app de Cabify. Click para filtrar la tabla.">
                      <Ticket size={18} className="stat-icon" style={{ color: '#16a34a' }} />
                      <div className="stat-content">
                        <span className="stat-value" style={{ color: '#16a34a' }}>{stats.toshipass_cubrio}</span>
                        <span className="stat-label">Cubrió Toshipass{'\u00A0'}<StatInfo text="Cubrió Toshipass: conductores con Toshipass cuyo cobro app de Cabify alcanzó para el alquiler y el Toshipass. Click para filtrar la tabla." /></span>
                      </div>
                    </div>
                    <div className="fact-stat-card"
                      onClick={() => setFiltroAlerta(filtroAlerta === 'toshipass_no_cubrio' ? null : 'toshipass_no_cubrio')}
                      style={{ cursor: 'pointer', boxShadow: filtroAlerta === 'toshipass_no_cubrio' ? 'inset 0 0 0 2px #dc2626' : undefined }}
                      title="Conductores que no cubrieron el Toshipass (incluye los que todavía no tienen cobro app de Cabify). Click para filtrar la tabla.">
                      <Ticket size={18} className="stat-icon red" />
                      <div className="stat-content">
                        <span className="stat-value" style={{ color: '#dc2626' }}>{stats.toshipass_no_cubrio + stats.toshipass_sin_datos}</span>
                        <span className="stat-label">No cubrió Toshipass{'\u00A0'}<StatInfo text="No cubrió Toshipass: conductores con Toshipass cuyo cobro app no alcanzó para el alquiler y el Toshipass, o que todavía no tienen cobro app. Click para filtrar la tabla." /></span>
                      </div>
                    </div>
                  </>
                )}
                {/* Importe Generado: solo visible en semanas cerradas */}
                {periodo?.estado === 'cerrado' && (() => {
                  // Total a cobrar de la semana y cuánto se cobró (mismo cálculo que el modal)
                  const resumen = resumenCobroSemana(facturacionesFiltradas)
                  const totalDebe = resumen.total
                  const pct = resumen.porcentaje
                  const hayPagos = resumen.hayPagosApps || resumen.efectivo > 0
                  const pctColor = pct > 100 ? '#2563eb' : pct >= 90 ? '#16a34a' : pct >= 60 ? '#f59e0b' : '#dc2626'
                  return (
                    <div className="fact-stat-card"
                      onClick={() => showStatInfo('importe_generado')}
                      style={{ cursor: 'pointer', boxShadow: 'inset 0 0 0 1px #16a34a' }}
                      title="Importe Generado — solo en semanas cerradas"
                    >
                      <DollarSign size={18} className="stat-icon" style={{ color: '#16a34a' }} />
                      <div className="stat-content">
                        <span className="stat-value">{formatCurrency(totalDebe)}</span>
                        <span className="stat-label">
                          Imp. Gen.{'\u00A0'}<StatInfo text="Total a cobrar de la semana cerrada (cargos más la deuda al cierre de la semana anterior) y qué porcentaje se cobró con efectivo, transferencias, Cabify y DiDi de esa semana. Click para ver el detalle." />{' '}
                          {hayPagos ? (
                            <span style={{ color: pctColor, fontWeight: 700 }}>
                              · {pct}% cubierto
                            </span>
                          ) : (
                            <span style={{ color: 'var(--text-tertiary)', fontStyle: 'italic' }}>
                              · sin pagos cargados
                            </span>
                          )}
                        </span>
                      </div>
                    </div>
                  )
                })()}
              </div>
            </div>
          )}

          {/* Botones ocultos para mantener funciones */}
          <div style={{ display: 'none' }}>
            <button onClick={exportarExcel} disabled={exportingExcel}>Excel</button>
            <button onClick={prepareRITPreview} disabled={loadingRITPreview}>RIT</button>
            <button onClick={() => registrarPagoFacturacion(null as any)}>Pago</button>
          </div>

          {/* Aviso: pagos de la semana sin vincular a la facturación actual */}
          {!modoVistaPrevia && pagosSinVincular.length > 0 && (() => {
            const total = pagosSinVincular.reduce((acc, pg) => acc + pg.monto, 0)
            const nombres = [...new Set(pagosSinVincular.map(pg => pg.conductor_nombre || 'Sin nombre'))]
            return (
              <div style={{
                display: 'flex', gap: '10px', alignItems: 'flex-start',
                padding: '10px 14px', marginBottom: '12px', borderRadius: 'var(--radius-md)',
                background: 'rgba(245, 158, 11, 0.10)', border: '1px solid rgba(245, 158, 11, 0.45)',
                color: 'var(--text-primary)', fontSize: '12px', lineHeight: 1.45,
              }}>
                <AlertTriangle size={16} style={{ color: '#f59e0b', flexShrink: 0, marginTop: '1px' }} />
                <div>
                  <strong>{pagosSinVincular.length} pago(s) de esta semana no están vinculados a la facturación actual ({formatCurrency(total)}).</strong>
                  {' '}No se reflejan en lo cobrado ni en el detalle. No volver a procesar Pagos Cabify para estos conductores hasta revisarlo.
                  <div style={{ color: 'var(--text-secondary)', marginTop: '4px' }}>
                    {nombres.slice(0, 6).join(', ')}{nombres.length > 6 ? ` y ${nombres.length - 6} más` : ''}
                  </div>
                </div>
              </div>
            )
          })()}

          {/* DataTable */}
          <div style={{ position: 'relative' }}>
            {/* Overlay de recálculo — antes se mostraba con
                periodo.estado === 'procesando' a secas, así que un candado
                huérfano dejaba la pantalla girando para siempre sin explicar
                nada. Ahora distingue: yo calculando / otro calculando /
                ejecución interrumpida (con salida). */}
            {(recalculando || lockVigente(periodo)) && (
              <div style={{
                position: 'absolute',
                inset: 0,
                zIndex: 10,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '12px',
                background: 'var(--bg-overlay, rgba(255,255,255,0.85))',
                borderRadius: 'var(--radius-md)',
                minHeight: '200px',
              }}>
                <Loader2 size={32} className="spinning" style={{ color: 'var(--color-primary)' }} />
                <span style={{ fontSize: '14px', fontWeight: 500, color: 'var(--text-secondary)' }}>
                  {recalculando
                    ? (recalculandoProgreso.total > 0
                        ? `Recalculando ${recalculandoProgreso.actual} de ${recalculandoProgreso.total} conductores...`
                        : 'Recalculando facturación...')
                    : ((periodo?.procesando_total ?? 0) > 0
                        ? `${periodo?.procesando_por || 'Otro usuario'} está recalculando: ${periodo?.procesando_actual} de ${periodo?.procesando_total} conductores...`
                        : `${periodo?.procesando_por || 'Otro usuario'} está recalculando este período...`)}
                </span>
                {recalculando && recalculandoProgreso.nombre && (
                  <span style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>
                    {recalculandoProgreso.nombre}
                  </span>
                )}
                {!recalculando && (
                  <span style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>
                    Comenzó hace {Math.max(1, Math.round(minutosDesde(periodo?.procesando_desde)))} min ·
                    la pantalla se actualiza sola al terminar
                  </span>
                )}
              </div>
            )}

            {/* Banner de recuperación — candado huérfano (ejecución interrumpida).
                Este es el caso que antes dejaba el módulo trabado y solo se
                podía resolver con un UPDATE manual en la base de datos. */}
            {lockHuerfano(periodo) && !recalculando && (
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                padding: '12px 16px',
                marginBottom: '12px',
                background: 'var(--badge-yellow-bg, #fef3c7)',
                border: '1px solid #f59e0b',
                borderRadius: 'var(--radius-md)',
              }}>
                <AlertTriangle size={18} style={{ color: '#f59e0b', flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    Este período quedó marcado como “procesando” por una ejecución interrumpida
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                    {periodo?.procesando_por ? `Iniciada por ${periodo.procesando_por}, ` : ''}
                    hace {Math.round(minutosDesde(periodo?.procesando_desde))} minutos.
                    La facturación puede haber quedado incompleta — desbloqueá y volvé a recalcular.
                  </div>
                </div>
                <button
                  className="fact-btn-primary"
                  onClick={desbloquearPeriodo}
                  disabled={desbloqueando}
                  style={{ background: '#f59e0b', borderColor: '#f59e0b', flexShrink: 0 }}
                >
                  <Unlock size={14} className={desbloqueando ? 'spinning' : ''} />
                  {desbloqueando ? 'Desbloqueando...' : 'Desbloquear'}
                </button>
              </div>
            )}
            {/* Filtros rápidos de alertas (período) */}
            {(() => {
              const src = facturacionesFiltradas
              const countIngreso = src.filter(f => f.alerta_prorrateo_ingreso).length
              const sinGncList = src.filter(f => f.tiene_gnc === false && f.vehiculo_patente)
              const countSinGnc = sinGncList.length
              const btnStyle = (active: boolean, bg: string, color: string) => ({
                display: 'inline-flex', alignItems: 'center', gap: '5px',
                padding: '4px 10px', borderRadius: 'var(--radius-lg)', fontSize: '11px', fontWeight: 600 as const,
                border: active ? `2px solid ${color}` : '1px solid var(--border-primary)',
                background: active ? bg : 'var(--bg-secondary)',
                color: active ? color : 'var(--text-secondary)',
                cursor: 'pointer', transition: 'all 0.15s',
              })
              return (
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
                  {countSinGnc > 0 && (
                    <button style={btnStyle(filtroAlerta === 'sin_gnc', 'rgba(249,115,22,0.12)', '#ea580c')}
                      onClick={() => setFiltroAlerta(filtroAlerta === 'sin_gnc' ? null : 'sin_gnc')}>
                      <AlertTriangle size={12} /> Sin GNC <span style={{ opacity: 0.7 }}>{countSinGnc}</span>
                      </button>
                  )}
                  {countIngreso > 0 && (
                    <button style={btnStyle(filtroAlerta === 'ingreso', 'rgba(245,158,11,0.12)', '#d97706')}
                      onClick={() => setFiltroAlerta(filtroAlerta === 'ingreso' ? null : 'ingreso')}>
                      <AlertTriangle size={12} /> Alerta Ingreso <span style={{ opacity: 0.7 }}>{countIngreso}</span>
                    </button>
                  )}
                  {filtroAlerta && (
                    <button style={{ ...btnStyle(false, '', ''), fontSize: '10px', padding: '3px 8px' }}
                      onClick={() => setFiltroAlerta(null)}>
                      <X size={10} /> Limpiar
                    </button>
                  )}
                </div>
              )
            })()}
            <DataTable
              data={(() => {
                let result = facturacionesFiltradas
                if (filtroAlerta) {
                  result = result.filter(f => {
                    if (filtroAlerta === 'ingreso') return !!f.alerta_prorrateo_ingreso
                    if (filtroAlerta === 'sin_gnc') return f.tiene_gnc === false && !!f.vehiculo_patente
                    if (filtroAlerta === 'toshipass_cubrio' || filtroAlerta === 'toshipass_no_cubrio') return pasaFiltroToshipass(f, filtroAlerta)
                    return true
                  })
                }
                result = result.filter(pasaFiltrosTabla)
                return result
              })()}
              columns={columns}
              // Conductor y Días quedan fijos al desplazar la tabla a la derecha
              stickyLeftColumns={2}
              loading={loading}
              searchPlaceholder="Buscar por conductor, DNI, patente..."
              emptyIcon={<FileText size={48}
            />}
              emptyTitle="Sin facturaciones"
              // Con filtros puestos se ven los encabezados aunque no quede nadie: si no, no hay
              // forma de abrir el filtro para sacarlo
              mostrarTablaSinDatos={[conductorFilter, filtroEmpresa, filtroApp, filtroLicencia, filtroTurno,
                filtroEfectivo, filtroTarifa, filtroPromo].some(f => f.length > 0)}
              emptyDescription="No hay conductores facturados en este período"
              pageSize={100}
              pageSizeOptions={[10, 20, 50, 100]}
              onTableReady={setTableInstance}
              headerAction={
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                  <button className="fact-btn-export fact-btn--preview" onClick={prepararSiFacturaPreview} disabled={loadingSiFacturaPreview || facturacionesFiltradas.length === 0}>
                    {loadingSiFacturaPreview ? <Loader2 size={12} className="spinning" /> : <Eye size={12} />} Prev. Fact.
                  </button>
                  <button className="fact-btn-export fact-btn--preview" onClick={prepararCabifyPreviewDesdeFacturacion} disabled={loadingCabifyPreview || facturacionesFiltradas.length === 0}>
                    {loadingCabifyPreview ? <Loader2 size={12} className="spinning" /> : <Eye size={12} />} Prev. Cabify
                  </button>
                  {periodo && hojaCabifyAviso?.periodoId === periodo.id && (hojaCabifyAviso.enviando ? (
                    <span className="fact-btn-export fact-btn--preview" style={{ cursor: 'default', opacity: 0.8 }} title="Escribiendo la semana en las hojas de Cabify de los grupos">
                      <Loader2 size={12} className="spinning" /> Enviando hoja Cabify
                    </span>
                  ) : hojaCabifyAviso.problemas.length > 0 && (
                    <button
                      className="fact-btn-export fact-btn--preview"
                      style={{ color: '#dc2626', borderColor: '#fca5a5', background: 'rgba(220, 38, 38, 0.06)' }}
                      title={hojaCabifyAviso.problemas.map(p => `${p.grupo}: ${p.detalle}`).join('\n')}
                      onClick={() => void verProblemaHojaCabify(periodo, hojaCabifyAviso.problemas)}
                    >
                      <AlertTriangle size={12} /> Hoja Cabify
                    </button>
                  ))}
                  {periodo?.estado === 'cerrado' && (
                    <>
                      <button className="fact-btn-export fact-btn--preview" onClick={() => void traerPagosCabifyDeHoja()} disabled={loadingCabifyPagos || facturacionesFiltradas.length === 0} title="Lee lo que Cabify cargó en sus hojas de Grupo CG y 44 Dreams para esta semana">
                        {loadingCabifyPagos ? <Loader2 size={12} className="spinning" /> : <RefreshCw size={12} />} Traer pagos Cabify
                      </button>
                      {/* Subida del Excel de pagos Cabify: oculta desde que los pagos se traen de la hoja
                          de Cabify. Se decide más adelante si se elimina. */}
                      {MOSTRAR_SUBIDA_EXCEL_CABIFY && (
                        <>
                          <input type="file" ref={cabifyFileInputRef} accept=".xlsx,.xls" style={{ display: 'none' }} onChange={handleCabifyFileUpload} />
                          <button className="fact-btn-export fact-btn--preview" onClick={() => cabifyFileInputRef.current?.click()} disabled={loadingCabifyPagos || facturacionesFiltradas.length === 0} title="Subir el Excel de pagos Cabify">
                            {loadingCabifyPagos ? <Loader2 size={12} className="spinning" /> : <Upload size={12} />} Pagos Cabify
                          </button>
                        </>
                      )}
                      <button className="fact-btn-export fact-btn--preview" onClick={() => void traerPagosDidiDeCorreo()} disabled={loadingDidiPagos || facturacionesFiltradas.length === 0} title="Trae el Excel del último correo de retenciones de DiDi de esta semana">
                        {loadingDidiPagos ? <Loader2 size={12} className="spinning" /> : <RefreshCw size={12} />} Traer pagos DiDi
                      </button>
                      {/* Subida del Excel de pagos DiDi: oculta desde que los pagos se traen del correo
                          de DiDi. Se decide más adelante si se elimina. */}
                      {MOSTRAR_SUBIDA_EXCEL_DIDI && (
                        <>
                          <input type="file" ref={didiFileInputRef} accept=".xlsx,.xls" style={{ display: 'none' }} onChange={handleDidiFileUpload} />
                          <button className="fact-btn-export fact-btn--preview" onClick={() => didiFileInputRef.current?.click()} disabled={loadingDidiPagos || facturacionesFiltradas.length === 0}>
                            {loadingDidiPagos ? <Loader2 size={12} className="spinning" /> : <Upload size={12} />} Pagos DiDi
                          </button>
                        </>
                      )}
                    </>
                  )}
                </div>
              }
            />
          </div>
        </>
      )}

      {/* Popup cobro app Cabify */}
      {cobroAppPopup && (() => {
        const cuotaTotal = cobroAppPopup.alquiler + cobroAppPopup.garantia
        const pendiente = Math.max(0, cuotaTotal - cobroAppPopup.cobroApp)
        const porcentaje = cuotaTotal > 0 ? Math.min(100, Math.round((cobroAppPopup.cobroApp / cuotaTotal) * 100)) : 0
        const cubierto = cobroAppPopup.cobroApp >= cuotaTotal
        return (
          <div className="fact-modal-overlay" onClick={() => setCobroAppPopup(null)}>
            {/* Ganancia Cabify compacto (2026-11-17): resumen en 3 cifras, barra fina,
                aviso sin caja de color y desglose como filas etiqueta / monto */}
            <div className="fact-modal-content" style={{ maxWidth: '380px' }} onClick={(e) => e.stopPropagation()}>
              <div className="fact-modal-header" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                <h2 style={{ fontSize: '14px', margin: 0 }}>Ganancia Cabify</h2>
                <span style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600 }}>{cobroAppPopup.nombre}</span>
                <button className="fact-modal-close" onClick={() => setCobroAppPopup(null)} style={{ position: 'absolute', top: 12, right: 12 }}>
                  <X size={16} />
                </button>
              </div>
              <div className="fact-modal-body" style={{ padding: '12px 20px 14px', fontSize: '11px' }}>
                {/* Resumen */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 10 }}>
                  {[
                    { label: 'Ganancia', valor: cobroAppPopup.cobroApp, color: '#15803d' },
                    { label: 'Cuota semanal', valor: cuotaTotal, color: 'var(--text-primary)' },
                    { label: 'Pendiente', valor: pendiente, color: pendiente > 0 ? '#b91c1c' : 'var(--text-tertiary)' },
                  ].map(c => (
                    <div key={c.label}>
                      <div style={{ fontSize: '9px', textTransform: 'uppercase', letterSpacing: '0.4px', color: 'var(--text-tertiary)', fontWeight: 600 }}>{c.label}</div>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: c.color, fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(c.valor)}</div>
                    </div>
                  ))}
                </div>
                {/* Barra de progreso */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                  <div style={{ flex: 1, height: 6, backgroundColor: 'var(--bg-tertiary, #e5e7eb)', borderRadius: 'var(--radius-xs)', overflow: 'hidden' }}>
                    <div style={{
                      width: `${porcentaje}%`, height: '100%',
                      backgroundColor: cubierto ? '#10b981' : porcentaje >= 70 ? '#f59e0b' : '#ef4444',
                      transition: 'width 0.3s ease',
                    }} />
                  </div>
                  <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', minWidth: 30, textAlign: 'right' }}>{porcentaje}%</span>
                </div>
                {cobroAppPopup.cobroApp === 0 && (
                  <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', color: '#b45309', lineHeight: 1.4, marginBottom: 10 }}>
                    <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>
                      {cobroAppPopup.tieneRegistroCabify
                        ? 'Sincronizado con Cabify, pero todavía no hay cobros de esta semana.'
                        : 'Sin datos de cobro en Cabify: puede que el DNI no coincida o que la semana aún no se haya sincronizado.'}
                    </span>
                  </div>
                )}
                {/* Desglose de la cuota */}
                <div style={{ borderTop: '1px solid var(--border-primary)', paddingTop: 6 }}>
                  {[
                    ...(cobroAppPopup.alquiler > 0 ? [{ label: 'Alquiler', valor: cobroAppPopup.alquiler }] : []),
                    ...(cobroAppPopup.garantia > 0 ? [{ label: 'Garantía', valor: cobroAppPopup.garantia }] : []),
                  ].map(f => (
                    <div key={f.label} style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0', color: 'var(--text-secondary)' }}>
                      <span>{f.label}</span>
                      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(f.valor)}</span>
                    </div>
                  ))}
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0 0', fontWeight: 700, color: 'var(--text-primary)' }}>
                    <span>Cuota semanal</span>
                    <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(cuotaTotal)}</span>
                  </div>
                </div>
              </div>
              <div className="fact-modal-footer" style={{ justifyContent: 'flex-end', padding: '10px 20px' }}>
                <button className="fact-btn-secondary" onClick={() => setCobroAppPopup(null)}>Cerrar</button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Modal de desglose de días */}
      {showDiasModal && (
        <div className="fact-modal-overlay" onClick={() => setShowDiasModal(false)}>
          <div className="fact-modal-content" style={{ maxWidth: '980px' }} onClick={(e) => e.stopPropagation()}>
            <div className="fact-modal-header">
              <h2>Desglose de Días</h2>
              <button className="fact-modal-close" onClick={() => setShowDiasModal(false)}>
                <X size={20} />
              </button>
            </div>
            <div className="fact-modal-body">
              {loadingDias ? (
                <Spinner size="sm" message="Cargando..." />
              ) : diasModalData ? (
                <div style={{ padding: '4px 0' }}>
                  {/* Info del conductor */}
                  <div style={{ marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '12px', borderBottom: '1px solid var(--border-primary)' }}>
                    <div>
                      <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' }}>{diasModalData.conductorNombre}</div>
                      <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '2px' }}>DNI: {diasModalData.conductorDni}</div>
                    </div>
                    <div style={{
                      fontSize: '28px', fontWeight: 700, color: 'var(--text-primary)',
                      lineHeight: 1,
                    }}>
                      {diasModalData.totalDias}<span style={{ fontSize: '14px', fontWeight: 400, color: 'var(--text-secondary)' }}>/7 días</span>
                    </div>
                  </div>

                  {/* Alerta de descuento por hora de entrega */}
                  {(() => {
                    // Buscar si este conductor tiene alerta de prorrateo
                    const datosActuales = modoVistaPrevia ? vistaPreviaData : facturaciones
                    const conductorData = datosActuales.find(f => f.conductor_id === diasModalData.conductorId)
                    const alerta = conductorData?.alerta_prorrateo_ingreso
                    if (!alerta) return null
                    const esCompleto = alerta.tipo === 'dia_completo'
                    return (
                      <div style={{
                        marginBottom: '12px', padding: '10px 14px', borderRadius: 'var(--radius-md)',
                        background: esCompleto ? 'rgba(239, 68, 68, 0.06)' : 'rgba(234, 179, 8, 0.08)',
                        border: `1px solid ${esCompleto ? 'rgba(239, 68, 68, 0.15)' : 'rgba(234, 179, 8, 0.2)'}`,
                        display: 'flex', alignItems: 'center', gap: '10px',
                      }}>
                        <AlertTriangle size={16} style={{ color: esCompleto ? '#dc2626' : '#d97706', flexShrink: 0 }} />
                        <div style={{ fontSize: '12px', color: 'var(--text-primary)' }}>
                          <strong>Descuento por hora de entrega:</strong>{' '}
                          Entrega el {alerta.fecha_entrega} a las {alerta.hora_entrega}.{' '}
                          {esCompleto
                            ? `Se descuenta ${alerta.descuento_turnos} turno${alerta.descuento_turnos > 1 ? 's' : ''} (diurno, entrega después de las ${horasCorteTurno.diurno}:00).`
                            : `Se descuenta ${alerta.descuento_turnos} turno (a cargo, entrega después de las ${horasCorteTurno.cargo}:00).`
                          }
                        </div>
                      </div>
                    )
                  })()}

                  {/* Dos columnas: Días + Asignaciones */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
                    {/* Columna izquierda: Desglose de días */}
                    <div>
                      <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '8px' }}>
                        Días de la Semana
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        {(() => {
                          const datosActuales = modoVistaPrevia ? vistaPreviaData : facturaciones;
                          const conductorData = datosActuales.find(f => f.conductor_id === diasModalData.conductorId);
                          const alerta = conductorData?.alerta_prorrateo_ingreso;
                          // Si no hay alerta de la facturación, calcular desde el historial de asignaciones
                          // Solo aplica si la asignación es nueva en esta semana (no re-aplicar descuentos de semanas anteriores)
                          let alertaLocal = (() => {
                            if (alerta) return alerta;
                            // Si el conductor ya venia con un vehiculo al empezar la semana no hubo
                            // entrega, solo un cambio de asignacion: no corresponde descontar. Se usa
                            // el valor ya calculado en cargarDesgloseDias en vez de derivarlo otra vez
                            // de `dias > 0`, que fallaba cuando la regla de empalme dejaba al tramo
                            // saliente en 0 dias (el guard no lo veia y pintaba un descuento que la
                            // factura no cobraba).
                            if (diasModalData.veniaConVehiculo) return null;
                            // Buscar primera asignación NUEVA EN LA SEMANA con hora de entrega
                            const primeraConHora = [...diasModalData.historial].sort((a, b) => a.fechaInicio.localeCompare(b.fechaInicio)).find(h => h.horaEntrega && h.dias > 0 && h.nuevaEnSemana);
                            if (!primeraConHora?.horaEntrega) return null;
                            const [hh] = primeraConHora.horaEntrega.split(':').map(Number);
                            const horario = primeraConHora.horario?.toUpperCase();
                            const esDiurno = horario === 'DIURNO' || horario === 'TURNO_DIURNO';
                            const esCargo = horario === 'CARGO' || horario === 'A CARGO';
                            // Usar la fecha real de inicio de la asignación nueva (no el primer día trabajado de la semana)
                            // fechaInicio del historial es yyyy-MM-dd, d.fecha es dd/MM/yyyy → convertir para comparar
                            const fechaInicioPartes = primeraConHora.fechaInicio?.split('-');
                            const fechaInicioDisplay = fechaInicioPartes?.length === 3
                              ? `${fechaInicioPartes[2]}/${fechaInicioPartes[1]}/${fechaInicioPartes[0]}`
                              : null;
                            const fechaRealEntrega = diasModalData.dias.find(dd => dd.fecha === fechaInicioDisplay)?.fecha
                              || diasModalData.dias.find(dd => dd.trabajado)?.fecha;
                            if (esDiurno) {
                              if (hh >= (horasCorteTurno?.diurno || 12)) {
                                return { tipo: 'dia_completo', fecha_entrega: fechaRealEntrega, hora_entrega: primeraConHora.horaEntrega, descuento_turnos: horasCorteTurno?.descDiurnoDespues ?? 1 };
                              } else {
                                return { tipo: 'medio_turno', fecha_entrega: fechaRealEntrega, hora_entrega: primeraConHora.horaEntrega, descuento_turnos: horasCorteTurno?.descDiurnoAntes ?? 0.5 };
                              }
                            }
                            if (esCargo && hh >= (horasCorteTurno?.cargo || 14)) {
                              return { tipo: 'medio_turno', fecha_entrega: fechaRealEntrega, hora_entrega: primeraConHora.horaEntrega, descuento_turnos: horasCorteTurno?.descCargoDespues ?? 0.5 };
                            }
                            return null;
                          })();
                          if (alertaLocal && alertaLocal.descuento_turnos < 0.01) alertaLocal = null;
                          // Calcular precio diario por día según modalidad+GNC del vehículo de cada día
                          // Usa prorrateo por modalidad (Vista Previa) o subtotal/días como fallback
                          // Precio diario real según modalidad+GNC del vehículo de cada día
                          const precios = diasModalData.preciosPorCodigo || {}
                          // Tarifa dual: los dias con tarifa nueva cobran P021-P026, no P001-P016.
                          // Sin esto el desglose mostraba el precio de la tarifa antigua para
                          // todos los dias, aunque la factura los cobrara con la nueva.
                          const CODIGOS_TARIFA_NUEVA_DIA: Record<string, string> = {
                            P001: 'P021', P002: 'P022', P013: 'P023', P014: 'P024', P015: 'P025', P016: 'P026',
                          }
                          // Codigo de concepto que le corresponde a ese dia: modalidad x GNC x tarifa.
                          const getCodigoDia = (horario: string, gnc?: boolean, tipoTarifa?: 'antigua' | 'nueva'): string => {
                            const h = horario?.toUpperCase()
                            const conGnc = gnc === true
                            let codigo = ''
                            if (h === 'CARGO') codigo = conGnc ? 'P002' : 'P016'
                            else if (h === 'NOCTURNO' || h === 'TURNO_NOCTURNO') codigo = conGnc ? 'P013' : 'P015'
                            else codigo = conGnc ? 'P001' : 'P014' // DIURNO default
                            if (tipoTarifa === 'nueva') codigo = CODIGOS_TARIFA_NUEVA_DIA[codigo] || codigo
                            return codigo
                          }
                          const getPrecioDia = (horario: string, gnc?: boolean, tipoTarifa?: 'antigua' | 'nueva'): number => {
                            const codigo = getCodigoDia(horario, gnc, tipoTarifa)
                            if (precios[codigo]) return precios[codigo]
                            // Fallback: subtotal_alquiler / turnos_cobrados
                            if (!conductorData) return 0
                            const dias = conductorData.turnos_cobrados || 0
                            return dias > 0 ? Math.round((conductorData.subtotal_alquiler || 0) / dias) : 0
                          }

                          return diasModalData.dias.map((d, i) => {
                            // Detectar si este día es el de la entrega con descuento
                            const esDiaDescuento = alertaLocal && d.trabajado && alertaLocal.fecha_entrega === d.fecha;
                            const esCompleto = esDiaDescuento && alertaLocal?.tipo === 'dia_completo';
                            const esPostBaja = !!d.postBaja;
                            // Regla de cierre: nocturno sin cobro ese día / a cargo con medio turno descontado
                            const cierreDia = d.cierre && (d.cierre.tipo === 'nocturno' ? !d.trabajado : d.trabajado) ? d.cierre : null;
                            const colorDia = esPostBaja
                              ? '#ef4444'
                              : cierreDia
                                ? '#d97706'
                                : esDiaDescuento
                                ? (esCompleto ? '#ef4444' : '#d97706')
                                : (d.trabajado ? '#10b981' : '#d1d5db');
                            const bgDia = esPostBaja
                              ? 'rgba(239, 68, 68, 0.06)'
                              : cierreDia
                                ? 'rgba(234, 179, 8, 0.06)'
                                : esDiaDescuento
                                ? (esCompleto ? 'rgba(239, 68, 68, 0.06)' : 'rgba(234, 179, 8, 0.06)')
                                : (d.trabajado ? 'rgba(16, 185, 129, 0.06)' : 'transparent');
                            const borderDia = esPostBaja
                              ? '1px solid rgba(239, 68, 68, 0.2)'
                              : cierreDia
                                ? '1px solid rgba(234, 179, 8, 0.25)'
                                : esDiaDescuento
                                ? `1px solid ${esCompleto ? 'rgba(239, 68, 68, 0.2)' : 'rgba(234, 179, 8, 0.25)'}`
                                : `1px solid ${d.trabajado ? 'rgba(16, 185, 129, 0.15)' : 'var(--border-primary)'}`;

                            return (
                              <div key={i} style={{
                                display: 'flex', alignItems: 'center', gap: '10px',
                                padding: '7px 12px', borderRadius: 'var(--radius-sm)',
                                background: bgDia,
                                border: borderDia,
                              }}>
                                <div style={{
                                  width: '8px', height: '8px', borderRadius: '50%',
                                  background: colorDia, flexShrink: 0,
                                }} />
                                <span style={{ fontSize: '12px', fontWeight: 600, color: (esDiaDescuento || esPostBaja || cierreDia) ? colorDia : 'var(--text-primary)', width: '75px' }}>
                                  {d.diaSemana}
                                </span>
                                <span style={{ fontSize: '12px', color: 'var(--text-secondary)', flex: 1 }}>
                                  {d.fecha}
                                </span>
                                {esPostBaja ? (
                                  <span style={{ fontSize: '10px', color: '#ef4444', fontWeight: 700 }}>
                                    Desc. por día sin actividad (1)
                                  </span>
                                ) : cierreDia ? (
                                  <span style={{ fontSize: '10px', color: colorDia, fontWeight: 700 }}>
                                    {(() => {
                                      const fr = (n: number) => (n === 1 ? '1' : n === 0.5 ? '1/2' : String(n))
                                      if (cierreDia.tipo === 'nocturno') return `Vehículo fuera de servicio ${cierreDia.hora}: no se cobra`
                                      const entrega = esDiaDescuento ? `Desc. entrega fuera de turno (${fr(alertaLocal?.descuento_turnos || 0)}) + ` : 'Desc. '
                                      const topeado = cierreDia.descuento < cierreDia.descuentoRegla
                                      if (cierreDia.descuento <= 0) return `${entrega.replace(/ \+ $/, '')} · fuera de servicio ${cierreDia.hora}: sin desc. extra (tope 1 turno por día)`
                                      return `${entrega}vehículo fuera de servicio ${cierreDia.hora} (${fr(cierreDia.descuento)})${topeado ? ' · tope 1 turno por día' : ''}`
                                    })()}
                                  </span>
                                ) : esDiaDescuento ? (
                                  <span style={{ fontSize: '10px', color: colorDia, fontWeight: 700 }}>
                                    Desc. entrega fuera de turno ({alertaLocal?.descuento_turnos === 1 ? '1' : '1/2'})
                                  </span>
                                ) : d.trabajado ? (
                                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    <span style={{ fontSize: '10px', color: '#10b981', fontWeight: 600 }}>{d.horario}</span>
                                    <span style={{
                                      fontSize: '9px',
                                      fontWeight: 700,
                                      padding: '1px 6px',
                                      borderRadius: 'var(--radius-full)',
                                      background: d.gnc ? 'rgba(16, 185, 129, 0.12)' : 'rgba(148, 163, 184, 0.15)',
                                      color: d.gnc ? '#059669' : '#64748b',
                                      border: `1px solid ${d.gnc ? 'rgba(16, 185, 129, 0.3)' : 'rgba(148, 163, 184, 0.3)'}`,
                                      letterSpacing: '0.2px',
                                    }}>
                                      {d.gnc ? 'CON GNC' : 'SIN GNC'}
                                    </span>
                                    {/* Periodo de la tarifa con la que se cobra ese dia (ENE-26 / OCT-26).
                                        Sale del sufijo de la descripcion del concepto en conceptos_nomina,
                                        el mismo criterio que usa el detalle de facturacion. */}
                                    {(() => {
                                      const periodoDia = periodoPorCodigo.get(getCodigoDia(d.horario, d.gnc, d.tipoTarifa))
                                      if (!periodoDia) return null
                                      return (
                                        <span style={{
                                          fontSize: '9px',
                                          fontWeight: 700,
                                          padding: '1px 6px',
                                          borderRadius: 'var(--radius-full)',
                                          background: 'rgba(59, 130, 246, 0.12)',
                                          color: '#2563eb',
                                          border: '1px solid rgba(59, 130, 246, 0.3)',
                                          letterSpacing: '0.2px',
                                        }}>
                                          {periodoDia}
                                        </span>
                                      )
                                    })()}
                                    {getPrecioDia(d.horario, d.gnc, d.tipoTarifa) > 0 && (
                                      <span style={{ fontSize: '10px', color: 'var(--text-secondary)', fontWeight: 500 }}>
                                        {formatCurrency(getPrecioDia(d.horario, d.gnc, d.tipoTarifa))}
                                      </span>
                                    )}
                                  </span>
                                ) : (
                                  <span style={{ fontSize: '10px', color: 'var(--text-secondary)' }}>-</span>
                                )}
                              </div>
                            );
                          });
                        })()}
                      </div>
                    </div>

                    {/* Columna derecha: Asignaciones */}
                    <div>
                      {(() => {
                        const asignacionesValidas = diasModalData.historial.filter(h => h.fechaInicio && h.fechaInicio !== 'NULL')
                        return (
                          <>
                            <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '8px' }}>
                              Asignaciones ({asignacionesValidas.length})
                            </div>
                            {asignacionesValidas.length === 0 ? (
                              <EmptyState size="sm" title="Sin asignaciones registradas" />
                            ) : (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '320px', overflowY: 'auto' }}>
                                {asignacionesValidas.map((h, i) => {
                            // Usar estado del conductor (asignaciones_conductores) en vez del padre
                            const estadoRef = (h.conductorEstado || h.padreEstado).toLowerCase()
                            const esActiva = estadoRef.includes('activ') || estadoRef === 'asignado'
                            const esCompletada = estadoRef.includes('completad') || estadoRef.includes('finaliz')
                            const esCancelada = estadoRef.includes('cancel')
                            const esProgramada = estadoRef.includes('program')

                            const estadoColor = esActiva ? '#10b981'
                              : esCompletada ? '#6b7280'
                              : esCancelada ? '#ef4444'
                              : esProgramada ? '#3b82f6'
                              : '#6b7280'

                            const bgColor = esActiva ? 'rgba(16, 185, 129, 0.06)'
                              : esCompletada ? 'rgba(107, 114, 128, 0.04)'
                              : esCancelada ? 'rgba(239, 68, 68, 0.04)'
                              : 'transparent'

                            const borderColor = esActiva ? 'rgba(16, 185, 129, 0.15)'
                              : esCompletada ? 'rgba(107, 114, 128, 0.12)'
                              : esCancelada ? 'rgba(239, 68, 68, 0.12)'
                              : 'var(--border-primary)'

                            return (
                              <div key={i} style={{
                                padding: '7px 12px', borderRadius: 'var(--radius-sm)',
                                background: bgColor,
                                border: `1px solid ${borderColor}`,
                              }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                  <div style={{
                                    width: '8px', height: '8px', borderRadius: '50%',
                                    background: estadoColor, flexShrink: 0,
                                  }} />
                                  <span style={{ fontSize: '11px', color: 'var(--text-primary)', flex: 1 }}>
                                    {h.fechaInicio && h.fechaInicio !== 'NULL' ? displayArgDate(h.fechaInicio) : <span style={{ color: 'var(--text-secondary)' }}>s/f</span>}
                                    <span style={{ color: 'var(--text-secondary)', margin: '0 4px' }}>&rarr;</span>
                                    {h.fechaFin && h.fechaFin !== 'NULL' ? displayArgDate(h.fechaFin) : <span style={{ color: '#10b981', fontWeight: 500 }}>vigente</span>}
                                  </span>
                                  {h.patente && (
                                    <PatenteBadge patente={h.patente} size="sm" />
                                  )}
                                  {h.patente && (
                                    <span style={{ fontSize: '8px', padding: '1px 2px', fontWeight: 700, color: h.tieneGnc ? '#10b981' : '#ef4444' }}>
                                      {h.tieneGnc ? 'GNC' : 'Sin GNC'}
                                    </span>
                                  )}
                                  {h.grupoFlota && (
                                    <span style={{ fontSize: '8px', padding: '1px 2px', fontWeight: 700, color: 'var(--color-info)' }}>
                                      {h.grupoFlota}
                                    </span>
                                  )}
                                  <span style={{ fontSize: '10px', color: estadoColor, fontWeight: 600 }}>
                                    {h.horario}
                                  </span>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '3px', paddingLeft: '16px' }}>
                                  <span style={{ fontSize: '10px', color: 'var(--text-secondary)' }}>
                                    {h.dias > 0 ? `${h.dias} día${h.dias > 1 ? 's' : ''} contados` : h.nota}
                                  </span>
                                  {h.horaEntrega && (
                                    <span style={{ fontSize: '9px', padding: '1px 2px', color: '#3b82f6', fontWeight: 600 }}>
                                      Entrega: {h.horaEntrega}hs
                                    </span>
                                  )}
                                  <span style={{
                                    fontSize: '9px', padding: '1px 2px', fontWeight: 600,
                                    color: estadoColor,
                                  }}>
                                    {esCompletada ? 'Finalizado'
                                      : esActiva ? 'Activa'
                                      : esCancelada ? 'Cancelada'
                                      : esProgramada ? 'Programada'
                                      : (h.conductorEstado || h.padreEstado)}
                                  </span>
                                </div>
                              </div>
                            )
                           })}
                              </div>
                            )}
                          </>
                        )
                      })()}

                      {/* Seccion Devolución (si existe) */}
                      {diasModalData.devolucion && (
                        <div style={{ marginTop: '16px' }}>
                          <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '8px' }}>
                            Devolución
                          </div>
                          <div style={{
                            padding: '10px 12px', borderRadius: 'var(--radius-sm)',
                            background: diasModalData.devolucion.estado === 'completado' ? 'rgba(16, 185, 129, 0.06)' : 'rgba(245, 158, 11, 0.06)',
                            border: `1px solid ${diasModalData.devolucion.estado === 'completado' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(245, 158, 11, 0.15)'}`,
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <div style={{
                                width: '8px', height: '8px', borderRadius: '50%',
                                background: diasModalData.devolucion.estado === 'completado' ? '#10b981' : '#f59e0b', flexShrink: 0,
                              }} />
                              <span style={{ fontSize: '11px', color: 'var(--text-primary)', fontWeight: 500, flex: 1 }}>
                                {diasModalData.devolucion.estado === 'completado' ? 'Completada' : 'Pendiente'}
                              </span>
                            </div>
                            {diasModalData.devolucion.fecha_baja && (
                              <div style={{ fontSize: '10px', color: 'var(--text-secondary)', marginTop: '4px', paddingLeft: '16px' }}>
                                Fecha de Baja: {(() => { try { return format(parseISO(diasModalData.devolucion.fecha_baja), 'dd/MM/yyyy') } catch { return '-' } })()}
                              </div>
                            )}
                            {diasModalData.devolucion.fecha_devolucion && (
                              <div style={{ fontSize: '10px', color: 'var(--text-secondary)', marginTop: '2px', paddingLeft: '16px' }}>
                                Devuelto: {(() => { try { const raw = diasModalData.devolucion.fecha_devolucion || ''; const dateStr = raw.includes('T') ? toArgDate(raw) : raw.slice(0, 10); return dateStr && dateStr !== '-' ? formatFecha(dateStr) : '-' } catch { return '-' } })()}
                              </div>
                            )}
                            {diasModalData.devolucion.ultimo_dia_cobro && (
                              <div style={{ fontSize: '10px', marginTop: '4px', paddingLeft: '16px' }}>
                                <span style={{ color: '#8b5cf6', fontWeight: 600 }}>
                                  Último día de cobro: {diasModalData.devolucion.ultimo_dia_cobro === 'dia_entrega' ? 'Día de entrega' : diasModalData.devolucion.ultimo_dia_cobro === 'fecha_baja' ? 'Fecha de baja' : diasModalData.devolucion.ultimo_dia_cobro === 'sin_cobro' ? 'Sin cobro' : diasModalData.devolucion.ultimo_dia_cobro}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Sección Baja: si el conductor está dado de baja y NO hay registro de devolución */}
                      {!diasModalData.devolucion && diasModalData.fechaBaja && (
                        <div style={{ marginTop: '16px' }}>
                          <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '8px' }}>
                            Baja
                          </div>
                          <div style={{ padding: '10px 12px', borderRadius: 'var(--radius-sm)', background: 'rgba(220, 38, 38, 0.06)', border: '1px solid rgba(220, 38, 38, 0.15)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#dc2626', flexShrink: 0 }} />
                              <span style={{ fontSize: '11px', color: 'var(--text-primary)', fontWeight: 500, flex: 1 }}>
                                Conductor dado de baja
                              </span>
                            </div>
                            <div style={{ fontSize: '10px', color: 'var(--text-secondary)', marginTop: '4px', paddingLeft: '16px' }}>
                              Fecha de Baja: {(() => { try { return format(parseISO(diasModalData.fechaBaja), 'dd/MM/yyyy') } catch { return '-' } })()}
                            </div>
                            <div style={{ fontSize: '10px', color: 'var(--text-tertiary)', marginTop: '2px', paddingLeft: '16px' }}>
                              Sin registro de devolución cargado.
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Modal de historial de asignaciones */}
      {showHistorialModal && (
        <div className="fact-modal-overlay" onClick={() => setShowHistorialModal(false)}>
          <div className="fact-modal-content" style={{ maxWidth: '600px' }} onClick={(e) => e.stopPropagation()}>
            <div className="fact-modal-header">
              <h2>Historial de Asignaciones</h2>
              <button className="fact-modal-close" onClick={() => setShowHistorialModal(false)}>
                <X size={20} />
              </button>
            </div>
            <div className="fact-modal-body">
              {loadingHistorial ? (
                <Spinner size="sm" message="Cargando historial..." />
              ) : historialModalData ? (
                <div style={{ padding: '4px 0' }}>
                  <div style={{ marginBottom: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>{historialModalData.conductorNombre}</div>
                      <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>DNI: {historialModalData.conductorDni}</div>
                    </div>
                    <div style={{
                      fontSize: '24px', fontWeight: 700, color: 'var(--text-primary)',
                      lineHeight: 1,
                    }}>
                      {historialModalData.asignaciones.length}
                      <span style={{ fontSize: '11px', fontWeight: 400, color: 'var(--text-secondary)', marginLeft: '4px' }}>
                        {historialModalData.asignaciones.length === 1 ? 'asignacion' : 'asignaciones'}
                      </span>
                    </div>
                  </div>

                  {historialModalData.asignaciones.length === 0 ? (
                    <EmptyState size="sm" title="Sin asignaciones registradas" />
                  ) : (
                    <div style={{ maxHeight: '400px', overflowY: 'auto' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        {historialModalData.asignaciones.map((a) => {
                          const esActiva = a.padreEstado.toLowerCase().includes('activ')
                          const esFinalizada = a.padreEstado.toLowerCase().includes('finaliz')
                          const esCancelada = a.padreEstado.toLowerCase().includes('cancel')
                          const esProgramada = a.padreEstado.toLowerCase().includes('program')

                          const bgColor = esActiva ? 'rgba(16, 185, 129, 0.06)'
                            : esFinalizada ? 'rgba(107, 114, 128, 0.04)'
                            : esCancelada ? 'rgba(239, 68, 68, 0.04)'
                            : 'transparent'

                          const borderColor = esActiva ? 'rgba(16, 185, 129, 0.15)'
                            : esCancelada ? 'rgba(239, 68, 68, 0.12)'
                            : 'var(--border-primary)'

                          const estadoColor = esActiva ? '#10b981'
                            : esCancelada ? '#ef4444'
                            : esProgramada ? '#3b82f6'
                            : '#6b7280'

                          return (
                            <div key={a.id} style={{
                              display: 'flex', alignItems: 'center', gap: '10px',
                              padding: '8px 12px', borderRadius: 'var(--radius-sm)',
                              background: bgColor,
                              border: `1px solid ${borderColor}`,
                            }}>
                              {/* Indicador */}
                              <div style={{
                                width: '8px', height: '8px', borderRadius: '50%',
                                background: estadoColor, flexShrink: 0,
                              }} />

                              {/* Patente */}
                              <span style={{ width: '80px', flexShrink: 0 }}>
                                <PatenteBadge patente={a.vehiculoPatente} size="sm" />
                              </span>

                              {/* Fechas */}
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: '11px', color: 'var(--text-primary)' }}>
                                  {displayArgDate(a.fechaInicio)}
                                  <span style={{ color: 'var(--text-secondary)', margin: '0 4px' }}>&rarr;</span>
                                  {a.fechaFin ? displayArgDate(a.fechaFin) : <span style={{ color: '#10b981', fontWeight: 500 }}>vigente</span>}
                                </div>
                              </div>

                              {/* Horario */}
                              <span style={{ fontSize: '10px', color: 'var(--text-secondary)', width: '55px', textAlign: 'center' }}>
                                {a.horario}
                              </span>

                              {/* Grupo de flota */}
                              {a.grupoFlota && (
                                <span style={{
                                  padding: '1px 2px', fontSize: '9px', fontWeight: 700,
                                  color: 'var(--color-info)',
                                  whiteSpace: 'nowrap',
                                }}>
                                  {a.grupoFlota}
                                </span>
                              )}

                              {/* Estado badge */}
                              <span style={{
                                padding: '1px 2px', fontSize: '9px', fontWeight: 600,
                                color: estadoColor,
                                whiteSpace: 'nowrap',
                              }}>
                                {a.padreEstado}
                              </span>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Modal de detalle */}
      {showDetalle && (
        <div className="fact-modal-overlay" onClick={() => { setShowDetalle(false); setDetallePagos([]); setDetalleSaldoBreakdown(null) }}>
          <div className="fact-modal-content" style={{ maxWidth: '580px' }} onClick={(e) => e.stopPropagation()}>
            <div className="fact-modal-header">
              <h2>Detalle de Facturación</h2>
              <button className="fact-modal-close" onClick={() => { setShowDetalle(false); setDetallePagos([]); setDetalleSaldoBreakdown(null) }}>
                <X size={20} />
              </button>
            </div>

            {/* Tres franjas: encabezado arriba y total abajo quietos; solo el medio se desplaza
                (antes eran "sticky" dentro del scroll y el contenido pasaba por debajo y saltaba) */}
            <div className="fact-modal-body" style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', padding: 0 }}>
              {loadingDetalle ? (
                <div style={{ padding: '20px' }}><Spinner size="sm" message="Cargando detalle..." /></div>
              ) : detalleFacturacion ? (
                <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                  {/* Cabecera compacta (pedido 2026-11-26): conductor y semana en una línea;
                      vehículo, tipo, turnos, flota y promo en otra, como texto */}
                  <div style={{
                    flexShrink: 0, padding: '12px 20px 10px', borderBottom: '1px solid var(--border-primary)',
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '12px', flexWrap: 'wrap' }}>
                      <div style={{ minWidth: 0 }}>
                        <span style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>
                          {detalleFacturacion.conductor_nombre}
                        </span>
                        <span style={{ fontSize: '11px', color: 'var(--text-secondary)', marginLeft: '8px' }}>
                          {detalleFacturacion.conductor_cuit || `DNI: ${detalleFacturacion.conductor_dni}`}
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                        <strong style={{ color: 'var(--color-primary)' }}>Semana {periodo?.semana || infoSemana.semana}</strong>
                        {' · '}
                        {periodo
                          ? `${format(parseISO(periodo.fecha_inicio), 'dd/MM')} al ${format(parseISO(periodo.fecha_fin), 'dd/MM/yyyy')}`
                          : `${infoSemana.inicio} al ${infoSemana.fin}/${infoSemana.anio}`}
                      </div>
                    </div>
                    <div style={{
                      display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: '10px', rowGap: '4px',
                      marginTop: '6px', fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)',
                    }}>
                      <PatenteBadge patente={detalleFacturacion.vehiculo_patente} size="sm" />
                      <span style={{ color: detalleFacturacion.tipo_alquiler === 'CARGO' ? '#2563eb' : 'var(--text-primary)' }}>
                        {detalleFacturacion.tipo_alquiler === 'CARGO' ? 'A cargo' : 'Turno'}
                      </span>
                      <span>
                        {detalleFacturacion.turnos_cobrados}
                        <span style={{ color: 'var(--text-tertiary)', fontWeight: 400 }}> de {detalleFacturacion.turnos_base} turnos</span>
                      </span>
                      {detalleFacturacion.grupo_flota && (
                        <span style={{ color: '#1e40af' }}>{detalleFacturacion.grupo_flota}</span>
                      )}
                      {detallePromociones.codigos.length > 0 && (
                        <span style={{ color: '#b91c1c' }}>{detallePromociones.codigos.join(' · ')}</span>
                      )}
                    </div>
                  </div>

                  {/* Lo que se desplaza: cargos, descuentos, saldo anterior, cobrado y pagos */}
                  <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '14px 20px 8px' }}>
                  {/* Sección: Cargos */}
                  <div style={{ marginBottom: '12px' }}>
                    <div style={{
                      fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)',
                      textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '6px',
                    }}>
                      Cargos
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                      {(() => {
                      // Cada producto con IVA lleva su propio renglon de IVA justo debajo, con
                      // referencia al concepto (ej: "IVA 21% · P001 - Alquiler Turno Diurno").
                      // Cada uno segun su iva_porcentaje (P003 Garantia y P027 Toshipass al 0%).
                      const filaIvaDe = (etiqueta: string, valor: number) => (
                        <div style={{
                          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                          padding: '7px 12px', borderRadius: 'var(--radius-sm)',
                          background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)',
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0 }}>
                            <div style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#ff0033', flexShrink: 0 }} />
                            <span style={{ fontSize: '12px', color: 'var(--text-primary)' }}>{etiqueta}</span>
                          </div>
                          <span style={{ fontSize: '12px', fontWeight: 600, fontFamily: 'var(--font-mono)', color: 'var(--text-primary)', flexShrink: 0, marginLeft: '8px' }}>
                            {formatCurrency(valor)}
                          </span>
                        </div>
                      )
                      return (<>
                      {detalleCargos.map((item) => {
                        let desc = descripcionSinNumeroCuota(descripcionConPeriodo(item.concepto_descripcion, item.concepto_codigo, periodoPorCodigo), item.concepto_codigo);
                        // Prefijo con código de producto (Licencia B1: "Licencia B1 - ...", sin PRM02)
                        const codigo = item.concepto_codigo
                        const textoB1 = item.referencia_tipo === REFERENCIA_PROMOCION ? textoLineaB1Informativa(item.concepto_descripcion) : null
                        if (textoB1) desc = textoB1
                        else if (codigo && codigo !== 'PEND') {
                          desc = `${codigo} - ${desc}`
                        }
                        const esPenalidad = item.referencia_id && (item.referencia_tipo === 'penalidad' || item.referencia_tipo === 'penalidad_cuota')
                        const esMulta = item.concepto_codigo === 'P008' || item.referencia_tipo === 'multa_transito'
                        const fechaStr = item.fecha_referencia
                          ? formatFecha(item.fecha_referencia)
                          : null
                        // TODOS los conceptos se muestran con 2 decimales, sin excepcion.
                        // El alquiler arrastra centavos (7 x 42714,29 = 299000,03) y antes se
                        // redondeaba a peso entero: eso hacia que Subtotal + Saldo anterior no
                        // cerrara contra total_a_pagar (que la BD guarda sin redondear).
                        const montoBrutoItem = Number(item.cantidad || 0) * Number(item.precio_unitario || 0) || Number(item.total || 0)
                        const montoItem = Math.round(montoBrutoItem * 100) / 100
                        // Desglose: el monto ya viene con IVA incluido, se descompone hacia atras
                        // sobre el mismo numero que se muestra, para que Neto + IVA cierre exacto.
                        const pctIvaItem = ivaPorCodigo.get(item.concepto_codigo) ?? 0
                        const netoItem = pctIvaItem > 0 ? Math.round((montoItem / (1 + pctIvaItem / 100)) * 100) / 100 : montoItem
                        return (
                          <Fragment key={item.id}>
                          <div style={{
                            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                            padding: '7px 12px', borderRadius: 'var(--radius-sm)',
                            background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)',
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0 }}>
                              <div style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#ff0033', flexShrink: 0 }} />
                              <span style={{ fontSize: '12px', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {desc}
                                {item.cantidad > 1 && item.concepto_codigo !== 'P003' && <span style={{ color: 'var(--text-secondary)', marginLeft: '4px', fontSize: '11px' }}>x{item.cantidad}</span>}
                              </span>
                              {fechaStr && (
                                <span style={{ fontSize: '10px', color: 'var(--text-secondary)', flexShrink: 0 }}>
                                  {fechaStr}
                                </span>
                              )}
                              <button
                                onClick={() => {
                                  if (esPenalidad) {
                                    verDetallePenalidad(item.referencia_id!, item.referencia_tipo!)
                                  } else if (esMulta && detalleFacturacion?.vehiculo_patente && periodo) {
                                    verDetalleMultas(detalleFacturacion.vehiculo_patente!, periodo.fecha_inicio, periodo.fecha_fin)
                                  } else {
                                    verDetalleItem(item)
                                  }
                                }}
                                style={{
                                  background: 'none', border: 'none', cursor: 'pointer', padding: '2px',
                                  color: 'var(--text-secondary)', flexShrink: 0, display: 'flex', alignItems: 'center',
                                }}
                                title="Ver detalle"
                              >
                                <Info size={14} />
                              </button>
                            </div>
                            <span style={{ fontSize: '12px', fontWeight: 600, fontFamily: 'var(--font-mono)', color: 'var(--text-primary)', flexShrink: 0, marginLeft: '8px' }}>
                              {/* Importe NETO del concepto. Su IVA va en el renglon de abajo. */}
                              {formatCurrency(netoItem)}
                            </span>
                          </div>
                          {montoItem - netoItem > 0.005 && filaIvaDe(etiquetaIvaLinea(pctIvaItem, desc), Math.round((montoItem - netoItem) * 100) / 100)}
                          </Fragment>
                        );
                      })}
                      </>)
                      })()}

                      {/* Saldo anterior y mora: se manejan en tab Saldos, no en facturación */}

                      {/* Subtotal Cargos */}
                      <div style={{
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                        padding: '7px 12px', marginTop: '2px',
                        borderTop: '1px solid var(--border-primary)',
                      }}>
                        <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                          Subtotal Cargos
                        </span>
                        <span style={{ fontSize: '13px', fontWeight: 700, fontFamily: 'var(--font-mono)', color: 'var(--text-primary)' }}>
                          {/* Subtotal: 2 decimales para todos los conceptos (igual que cada ítem),
                              para que Subtotal + Saldo anterior cierre contra Total a Pagar. */}
                          {formatCurrency(Math.round(detalleCargos.reduce((sum, d) => {
                            const monto = Number(d.cantidad || 0) * Number(d.precio_unitario || 0) || Number(d.total || 0)
                            return sum + Math.round(monto * 100) / 100
                          }, 0) * 100) / 100)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Sección: Descuentos / Créditos */}
                  {detalleDescuentos.length > 0 && (
                    <div style={{ marginBottom: '12px' }}>
                      <div style={{
                        fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)',
                        textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '6px',
                      }}>
                        Descuentos / Créditos
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        {detalleDescuentos.map(item => {
                          let desc = item.concepto_descripcion;
                          const codigo = item.concepto_codigo
                          // Pagos diarios B1: "B1 - Pago Transferencia Bancaria" (sin el código)
                          const textoB1 = textoLineaPagoB1(item.descripcion)
                          if (textoB1) desc = textoB1
                          else if (item.referencia_tipo === REFERENCIA_PROMOCION) desc = textoLineaPromocion(codigo, desc)
                          else if (codigo && codigo !== 'PEND') {
                            desc = `${codigo} - ${desc}`
                          }
                          return (
                            <div key={item.id} style={{
                              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                              padding: '7px 12px', borderRadius: 'var(--radius-sm)',
                              background: 'rgba(16, 185, 129, 0.04)', border: '1px solid rgba(16, 185, 129, 0.12)',
                            }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0 }}>
                                <div style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#10b981', flexShrink: 0 }} />
                                <span style={{ fontSize: '12px', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{desc}</span>
                                <button
                                  onClick={() => verDetalleItem(item)}
                                  style={{
                                    background: 'none', border: 'none', cursor: 'pointer', padding: '2px',
                                    color: 'var(--text-secondary)', flexShrink: 0, display: 'flex', alignItems: 'center',
                                  }}
                                  title="Ver detalle"
                                >
                                  <Info size={14} />
                                </button>
                              </div>
                              <span style={{ fontSize: '12px', fontWeight: 600, fontFamily: 'var(--font-mono)', color: '#059669', flexShrink: 0, marginLeft: '8px' }}>
                                -{formatCurrency(item.total)}
                              </span>
                            </div>
                          );
                        })}

                        {/* Subtotal Descuentos */}
                        <div style={{
                          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                          padding: '7px 12px', marginTop: '2px',
                          borderTop: '1px solid var(--border-primary)',
                        }}>
                          <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                            Subtotal Descuentos
                          </span>
                          <span style={{ fontSize: '13px', fontWeight: 700, fontFamily: 'var(--font-mono)', color: '#059669' }}>
                            -{formatCurrency(detalleDescuentos.reduce((sum, d) => sum + d.total, 0))}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Peajes faltantes (no guardados como detalle pero incluidos en el total) */}
                  {conceptosFaltantes.peajes > 0 && (
                    <div style={{ marginBottom: '12px' }}>
                      <div style={{
                        fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)',
                        textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '6px',
                      }}>
                        Otros Cargos
                      </div>
                      <div style={{
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                        padding: '7px 12px', borderRadius: 'var(--radius-sm)',
                        background: 'rgba(255, 0, 51, 0.04)', border: '1px solid rgba(255, 0, 51, 0.12)',
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <div style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#ff0033', flexShrink: 0 }} />
                          <span style={{ fontSize: '12px', color: 'var(--text-primary)' }}>Peajes Cabify</span>
                        </div>
                        <span style={{ fontSize: '12px', fontWeight: 600, fontFamily: 'var(--font-mono)', color: '#ff0033' }}>
                          {formatCurrency(conceptosFaltantes.peajes)}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Saldo Anterior (si existe y no está ya incluido en los items).
                      Con fraccionamiento o pagos en la semana se muestra aunque quede en $0,
                      para explicar la cuota P010 o de dónde sale el 0. */}
                  {(conceptosFaltantes.saldo !== 0 || !!detalleSaldoBreakdown?.fraccionamiento || (detalleSaldoBreakdown?.pagos.length ?? 0) > 0) && (
                    <div style={{ marginBottom: '12px' }}>
                      <div style={{
                        fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)',
                        textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '6px',
                      }}>
                        Saldo Anterior
                      </div>
                      {detalleSaldoBreakdown && (
                        <div style={{
                          display: 'flex', flexDirection: 'column', gap: '4px',
                          padding: '7px 12px', borderRadius: '6px 6px 0 0',
                          background: 'var(--bg-secondary)',
                          border: '1px solid var(--border-primary)', borderBottom: 'none',
                        }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            {/* saldoPrevio < 0 = el conductor ya tenia saldo a favor antes de los pagos */}
                            <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                              {detalleSaldoBreakdown.saldoPrevio < 0 ? 'Saldo a favor' : 'Saldo adeudado'}
                              {detalleSaldoBreakdown.cierreSemana !== null
                                ? ` al cierre S${detalleSaldoBreakdown.cierreSemana}`
                                : ' anterior'}
                            </span>
                            <span style={{
                              fontSize: '12px', fontWeight: 600, fontFamily: 'var(--font-mono)',
                              color: detalleSaldoBreakdown.saldoPrevio < 0 ? '#059669' : '#ff0033',
                            }}>
                              {detalleSaldoBreakdown.saldoPrevio < 0 ? '-' : ''}{formatCurrency(Math.abs(detalleSaldoBreakdown.saldoPrevio))}
                            </span>
                          </div>
                          {detalleSaldoBreakdown.pagos.map((p, idx) => (
                            <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                {(() => {
                                  if (p.esAjuste) return `Ajuste de saldo · ${p.ref}`
                                  // Al conductor: tipo de pago y fecha, sin quién pagó ni la cuenta
                                  const clase = clasePagoConductor(null, p.ref)
                                  const texto = clase ? `${clase} ${diaMesPago(p.fecha)}`.trim() : p.ref
                                  return detalleSaldoBreakdown.cierreSemana !== null ? `Pago de esta semana · ${texto}` : texto
                                })()}
                                {p.fecha && (
                                  <AdaptiveTooltip
                                    content={`${p.esAjuste ? 'Ajuste' : 'Pago'} registrado el ${fechaHoraAR(p.fecha)} hs`}
                                    width={220}
                                    variant="dark"
                                  >
                                    <span style={{ display: 'flex', alignItems: 'center', cursor: 'help', color: 'var(--text-secondary)' }}>
                                      <Info size={13} />
                                    </span>
                                  </AdaptiveTooltip>
                                )}
                              </span>
                              <span style={{ fontSize: '12px', fontWeight: 600, fontFamily: 'var(--font-mono)', color: p.monto < 0 ? '#ff0033' : '#059669' }}>
                                {p.monto < 0 ? '+' : '-'}{formatCurrency(Math.abs(p.monto))}
                              </span>
                            </div>
                          ))}
                          {detalleSaldoBreakdown.fraccionamiento && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                Fraccionamiento en {detalleSaldoBreakdown.fraccionamiento.cuotas} cuotas (P010)
                                <AdaptiveTooltip
                                  content={`Fraccionado el ${fechaHoraAR(detalleSaldoBreakdown.fraccionamiento.fecha)} hs. Esta deuda se cobra en ${detalleSaldoBreakdown.fraccionamiento.cuotas} cuotas semanales; la de esta semana está en Cargos (P010).`}
                                  width={260}
                                  variant="dark"
                                >
                                  <span style={{ display: 'flex', alignItems: 'center', cursor: 'help', color: 'var(--text-secondary)' }}>
                                    <Info size={13} />
                                  </span>
                                </AdaptiveTooltip>
                              </span>
                              <span style={{ fontSize: '12px', fontWeight: 600, fontFamily: 'var(--font-mono)', color: '#6366F1' }}>
                                -{formatCurrency(detalleSaldoBreakdown.fraccionamiento.monto)}
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                      <div style={{
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                        padding: '7px 12px',
                        borderRadius: detalleSaldoBreakdown ? '0 0 6px 6px' : '6px',
                        background: conceptosFaltantes.saldo > 0 ? 'rgba(255, 0, 51, 0.04)' : 'rgba(16, 185, 129, 0.04)',
                        border: `1px solid ${conceptosFaltantes.saldo > 0 ? 'rgba(255, 0, 51, 0.12)' : 'rgba(16, 185, 129, 0.12)'}`,
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <div style={{
                            width: '6px', height: '6px', borderRadius: '50%',
                            background: conceptosFaltantes.saldo > 0 ? '#ff0033' : '#10b981',
                            flexShrink: 0,
                          }} />
                          <span style={{ fontSize: '12px', color: 'var(--text-primary)' }}>
                            {detalleSaldoBreakdown
                              ? (conceptosFaltantes.saldo > 0 ? 'Resultado: deuda pendiente'
                                : conceptosFaltantes.saldo < 0 ? 'Resultado: saldo a favor' : 'Resultado: sin saldo pendiente')
                              : (conceptosFaltantes.saldo > 0 ? 'Deuda pendiente semana anterior' : 'Saldo a favor semana anterior')}
                          </span>
                        </div>
                        <span style={{
                          fontSize: '12px', fontWeight: 600, fontFamily: 'var(--font-mono)',
                          color: conceptosFaltantes.saldo > 0 ? '#ff0033' : '#059669',
                        }}>
                          {conceptosFaltantes.saldo > 0 ? '+' : conceptosFaltantes.saldo < 0 ? '-' : ''}{formatCurrency(Math.abs(conceptosFaltantes.saldo))}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Cobrado */}
                  {!modoVistaPrevia && (detalleFacturacion.monto_cobrado || 0) > 0 && (() => {
                    const cobrado = detalleFacturacion.monto_cobrado || 0;
                    const totalAbs = Number(detalleFacturacion.total_a_pagar) || 0;
                    const completo = cobrado >= totalAbs;
                    return (
                      <div style={{
                        marginTop: '12px', padding: '10px 12px', borderRadius: 'var(--radius-sm)',
                        background: completo ? 'rgba(16, 185, 129, 0.06)' : 'rgba(245, 158, 11, 0.06)',
                        border: `1px solid ${completo ? 'rgba(16, 185, 129, 0.15)' : 'rgba(245, 158, 11, 0.15)'}`,
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <div style={{
                              width: '8px', height: '8px', borderRadius: '50%',
                              background: completo ? '#10b981' : '#f59e0b',
                            }} />
                            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                              Cobrado
                            </span>
                          </div>
                          <span style={{
                            fontSize: '14px', fontWeight: 700, fontFamily: 'var(--font-mono)',
                            color: completo ? '#059669' : '#d97706',
                          }}>
                            {formatCurrency(cobrado)}
                          </span>
                        </div>
                        {!completo && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '6px', paddingLeft: '16px' }}>
                            <span style={{ fontSize: '11px', color: '#991B1B' }}>Saldo pendiente</span>
                            <span style={{ fontSize: '12px', fontWeight: 600, fontFamily: 'var(--font-mono)', color: '#dc2626' }}>
                              {formatCurrency(totalAbs - cobrado)}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Aviso: pagos de este conductor sin vincular a esta facturación */}
                  {!modoVistaPrevia && detalleFacturacion && (() => {
                    const sueltos = pagosSinVincular.filter(pg => pg.conductor_id === detalleFacturacion.conductor_id)
                    if (sueltos.length === 0) return null
                    return (
                      <div style={{
                        marginTop: '12px', padding: '8px 12px', borderRadius: 'var(--radius-sm)',
                        background: 'rgba(245, 158, 11, 0.10)', border: '1px solid rgba(245, 158, 11, 0.45)',
                        fontSize: '12px', color: 'var(--text-primary)', lineHeight: 1.45,
                      }}>
                        <strong>Pagos sin vincular a esta facturación:</strong>{' '}
                        {sueltos.map(pg => `${pg.referencia || 'Pago'} ${formatCurrency(pg.monto)}`).join(' · ')}.
                        {' '}No están incluidos en el total ni en lo cobrado.
                      </div>
                    )
                  })()}

                  {/* Pagos Registrados */}
                  {!modoVistaPrevia && detallePagos.length > 0 && (
                    <div style={{ marginTop: '12px' }}>
                      <div style={{
                        fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)',
                        textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '6px',
                      }}>
                        Pagos Registrados ({detallePagos.length})
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        {detallePagos.map((pago) => (
                          <div key={pago.id} style={{
                            display: 'flex', alignItems: 'center', gap: '8px',
                            padding: '7px 12px', borderRadius: 'var(--radius-sm)',
                            background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)',
                          }}>
                            <div style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#10b981', flexShrink: 0 }} />
                            <div style={{ flex: 1, fontSize: '12px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <span style={{ fontWeight: 600, fontFamily: 'var(--font-mono)', color: '#059669' }}>{formatCurrency(pago.monto)}</span>
                              <span style={{ color: 'var(--text-secondary)', fontSize: '11px' }}>
                                S{pago.semana}/{pago.anio}
                              </span>
                              <span style={{ color: 'var(--text-secondary)', fontSize: '11px' }}>
                                {formatDate(pago.fecha_pago)}
                              </span>
                              {pago.referencia && (
                                <span style={{ color: 'var(--text-secondary)', fontSize: '11px', fontStyle: 'italic' }}>
                                  {pago.referencia}
                                </span>
                              )}
                            </div>
                            <button
                              className="fact-table-btn fact-table-btn-edit"
                              title="Editar monto"
                              onClick={() => editarMontoPago(pago.id, pago.monto, detalleFacturacion.conductor_id, detalleFacturacion.id)}
                            >
                              <Edit2 size={12} />
                            </button>
                            <button
                              className="fact-table-btn fact-table-btn-delete"
                              title="Eliminar pago"
                              onClick={() => eliminarPago(pago.id, pago.monto, detalleFacturacion.conductor_id, detalleFacturacion.id)}
                            >
                              <X size={12} />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  </div>

                  {/* Total a Pagar: franja fija abajo */}
                  <div style={{ flexShrink: 0, padding: '10px 20px 12px', borderTop: '1px solid var(--border-primary)' }}>
                  <div style={{
                    display: 'flex', flexDirection: 'column', alignItems: 'center',
                    padding: '12px 16px', borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-secondary)', border: '2px solid var(--border-primary)',
                  }}>
                    <span style={{ fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px', color: 'var(--text-secondary)' }}>
                      Total a Pagar
                    </span>
                    <span className="modal-monto-total" style={{
                      fontWeight: 700, fontFamily: 'var(--font-mono)', lineHeight: 1,
                      margin: '6px 0',
                      color: totalRealDetalle > 0 ? '#ff0033' : '#059669',
                    }}>
                      {/* Total = suma de ítems ya procesados (alquiler entero, resto con 2 decimales). Solo visual. */}
                      {formatCurrency(Math.round(totalRealDetalle * 100) / 100)}
                    </span>
                    <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                      {totalRealDetalle > 0 ? 'El conductor debe pagar' : 'Saldo a favor del conductor'}
                    </span>
                  </div>
                  </div>
                </div>
              ) : (
                <div className="fact-no-data">No se encontró información</div>
              )}
            </div>

            <div className="fact-modal-footer">
              <button className="fact-btn-secondary" onClick={cerrarDetalle}>
                Cerrar
              </button>
              {/* Botón Registrar Pago oculto — pagos se cargan desde semana cerrada */}
              <button
                className="fact-btn-primary"
                onClick={exportarPDF}
                disabled={exportingPdf || !detalleFacturacion || (modoVistaPrevia && detalleItems.length === 0)}
              >
                {exportingPdf ? <Loader2 size={16} className="spinning" /> : <Download size={16} />}
                {exportingPdf ? 'Exportando...' : 'Exportar PDF'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
