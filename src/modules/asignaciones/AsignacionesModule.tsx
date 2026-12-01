// src/modules/asignaciones/AsignacionesModule.tsx
import { useState, useEffect, useMemo } from 'react'
import { Eye, Trash2, CheckCircle, XCircle, FileText, Calendar, UserPlus, UserCheck, Ban, Plus, ArrowLeftRight, FolderOpen, ClipboardCheck, Car, History, X, Edit2, Shield } from 'lucide-react'
import { type ColumnDef } from '@tanstack/react-table'
import { DataTable } from '../../components/ui/DataTable/DataTable'
import { LoadingOverlay, Spinner } from '../../components/ui/LoadingOverlay'
import { ActionsMenu } from '../../components/ui/ActionsMenu'
import { supabase } from '../../lib/supabase'
import { actualizarEstadoVehiculo } from '../../services/vehiculoEstadoService'
import { usePermissions } from '../../contexts/PermissionsContext'
import { useAuth } from '../../contexts/AuthContext'
import { useSede } from '../../contexts/SedeContext'
import { useVehiculosRC, etiquetaCobertura, esResponsabilidadCivil } from '../../hooks/useVehiculosRC'
import { AssignmentWizard } from '../../components/AssignmentWizard'
// KanbanBoard y ProgramacionWizard movidos a /onboarding/programacion-v2
import { Alerta } from '../../components/ui/alertas'
import { ComparacionSemana, useFotoSemanaAnterior } from '../../components/ui/ComparacionSemana'
import { showError, showSuccess } from '../../utils/toast'
import { getTodayDateString } from '../../utils/dateUtils'
import { fechaISOART, partesART } from '../../utils/fechaArgentina'
import { tieneGncEnFecha, armarMapaGncHistorial, type GncHistorialEntry } from '../../utils/gncHistorial'
import { cargarConceptosTarifa, getEtiquetaTarifa, type MapaConceptosTarifa, type ModalidadTarifa } from '../onboarding/tarifaConceptos'
import { registrarHistorialVehiculo, registrarHistorialConductor } from '../../services/historialService'
import { completeControl } from '../../services/controlService'
import { generateContracts, type ContractGenerationRequest } from '../../services/contractService'
import { avisarDatosIncompletos, avisarTarifasFaltantes, esBarilocheTurno, validarDatosDocumento, validarTarifasDocumento } from '../onboarding/validacionDocumento'
import {
  exigirOk,
  confirmarAsignacionAtomica,
  confirmarDevolucionVehiculo,
  registrarTurnosOcupados,
  conductoresVigentesEnOtraAsignacion,
} from './confirmacionAsignacion'
import { StatsGrid } from '../../components/ui/StatsGrid'
import { EmptyState } from '../../components/ui/EstadosVista'
import { TIPO_ASIGNACION_LABELS as ETIQUETAS_TIPO_ASIGNACION } from '../../types/onboarding.types'
import { cargarRecuperos, type Recupero } from './recuperos/recuperoService'
import { RecuperoModal, type AccionRecupero } from './recuperos/RecuperoModales'
import './AsignacionesModule.css'
import { PatenteBadge } from '../../components/ui/PatenteBadge'
import { RcBadge } from '../../components/ui/RcBadge'
import { LicenciaBadge } from '../../components/ui/LicenciaBadge'
import { TurnoBadge } from '../../components/ui/TurnoBadge'
import { LogoCabify, LogoDidi } from '../../components/ui/LogosApp'
import { codigoCuentaApp, type EstadoCuentaApp } from '../leads/cuentasApps'
import { cargarAppsPagoSemana, type AppsPago } from '../../services/appsPagoService'
import { hoyART, sumarDiasISO } from '../../utils/fechaArgentina'
import { formatFecha, formatFechaHora, formatHora } from '../../utils/format'

interface Asignacion {
  id: string
  codigo: string
  vehiculo_id: string
  conductor_id: string
  fecha_programada?: string | null
  fecha_inicio: string
  fecha_fin: string | null
  modalidad: string
  horario: string
  estado: string
  notas: string | null
  tipo_tarifa?: 'antigua' | 'nueva' | null
  control_completado?: boolean
  created_at: string
  created_by?: string | null
  motivo?: string | null
  motivoDetalle?: { observaciones?: string; programadoPor?: string; cambioVehiculo?: boolean; vehiculoCambioPatente?: string; vehiculoCambioModelo?: string; vehiculoCambioId?: string } | null
  vehiculos?: {
    patente: string
    marca: string
    modelo: string
    /** Flag actual del vehiculo. Para fechas pasadas se corrige con vehiculos_gnc_historial. */
    gnc?: boolean | null
    /** Seguro del vehículo (texto libre). Ver etiquetaCobertura. */
    cobertura?: string | null
  }
  conductores?: {
    nombres: string
    apellidos: string
    numero_licencia: string
  }
  asignaciones_conductores?: Array<{
    id: string
    conductor_id: string
    estado: string
    horario: string
    confirmado: boolean
    fecha_confirmacion?: string | null
    documento?: string
    tipo_tarifa?: 'antigua' | 'nueva' | null
    conductores: {
      nombres: string
      apellidos: string
      numero_licencia: string
      categoria_licencia?: string | null
      categoria_licencia_otra?: string | null
    }
  }>
}

/**
 * Conductor nuevo: esta es su primera asignación (la más antigua que no se canceló).
 * `primeras` = conductor_id → id de su primera asignación (ver cargarPrimerasAsignaciones).
 */
function esConductorNuevo(a: any, conductorId: string | null | undefined, primeras: Map<string, string>): boolean {
  if (!conductorId || !a?.id) return false
  return primeras.get(String(conductorId)) === String(a.id)
}

function PuntoNuevo() {
  return <span className="asig-punto-nuevo" title="Conductor nuevo: es su primera asignación" aria-label="Conductor nuevo" />
}

/** conductor_id → id de su primera asignación no cancelada (de todas las sedes) */
async function cargarPrimerasAsignaciones(): Promise<Map<string, string>> {
  const primeras = new Map<string, { id: string; fecha: string }>()
  const PAGINA = 1000
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await (supabase.from('asignaciones_conductores') as any)
      .select('conductor_id, estado, asignaciones!inner(id, estado, fecha_programada, fecha_inicio, created_at)')
      .neq('asignaciones.estado', 'cancelada')
      .range(desde, desde + PAGINA - 1)
    if (error) throw error
    for (const r of (data || []) as any[]) {
      if (!r.conductor_id || r.estado === 'cancelado' || !r.asignaciones?.id) continue
      const as = r.asignaciones
      const fecha = String(as.fecha_programada || as.fecha_inicio || as.created_at || '')
      const actual = primeras.get(String(r.conductor_id))
      if (!actual || fecha < actual.fecha) primeras.set(String(r.conductor_id), { id: String(as.id), fecha })
    }
    if (!data || data.length < PAGINA) break
  }
  return new Map([...primeras].map(([c, v]) => [c, v.id]))
}

/**
 * Apps (Cabify / DiDi) de un conductor en la tabla:
 * - Antiguo: la de Facturación de la semana (appsPagoService, misma regla que Facturación
 *   y el Panel de conductores).
 * - Nuevo (todavía sin pagos): la que marcaron en la programación, cualquiera sea el estado
 *   de la cuenta.
 */
function appsDelTurno(appsPago: AppsPago | undefined, cuentas: CuentasTurno | undefined): AppsPago | null {
  if (appsPago && (appsPago.cabify || appsPago.didi)) return appsPago
  if (cuentas && (cuentas.cabify || cuentas.didi)) return { cabify: !!cuentas.cabify, didi: !!cuentas.didi }
  return null
}

/** Estado de las cuentas Cabify / DiDi de un turno (null = sin dato) */
interface CuentasTurno {
  cabify: EstadoCuentaApp | null
  didi: EstadoCuentaApp | null
}
/** Cuentas por turno de una asignación; A CARGO usa 'diurno' (igual que Programaciones) */
interface CuentasAsignacion {
  diurno: CuentasTurno
  nocturno: CuentasTurno
}

interface ConductorTurno {
  diurno: { id: string; nombre: string; confirmado: boolean; cancelado?: boolean } | null
  nocturno: { id: string; nombre: string; confirmado: boolean; cancelado?: boolean } | null
}

interface ExpandedAsignacion extends Asignacion {
  conductoresTurno: ConductorTurno | null
  conductorCargo: { id: string; nombre: string; confirmado: boolean; cancelado?: boolean } | null
  esDevolucion?: boolean
  devolucionId?: string
  esRecupero?: boolean
  recuperoId?: string
}

/**
 * La asignación quedó activa, pero algún paso posterior falló (o el control final
 * encontró conductores todavía vigentes en otra asignación): se muestra la lista
 * para que se revise a mano. Ver confirmacionAsignacion.ts.
 */
async function mostrarAvisosConfirmacion(textoOk: string, avisos: string[], titulo = 'Activada, con avisos'): Promise<void> {
  const esc = (t: string) => t.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string))
  await Alerta.fire({
    icon: 'warning',
    title: titulo,
    html: `
      <div style="text-align:left;font-size:13px">
        <p style="margin:0 0 8px 0">${esc(textoOk)}</p>
        <p style="margin:0 0 6px 0"><b>Revisá esto:</b></p>
        <ul style="margin:0 0 0 18px;padding:0">${avisos.map(a => `<li>${esc(a)}</li>`).join('')}</ul>
      </div>
    `,
    confirmButtonText: 'Entendido',
    confirmButtonColor: 'var(--color-primary)',
  })
}

/**
 * Recupero de vehículo (sql/recuperos_vehiculos.sql) como fila de la lista, igual que
 * las devoluciones: pendiente = programado, completado = finalizada.
 */
function recuperoComoFila(r: Recupero): Asignacion & Record<string, unknown> {
  const esTurno = r.conductores.some(c => c.turno === 'diurno' || c.turno === 'nocturno')
  const estado = r.estado === 'completado' ? 'finalizada' : r.estado === 'cancelado' ? 'cancelada' : 'programado'
  return {
    id: r.id,
    codigo: '',
    vehiculo_id: r.vehiculo_id,
    conductor_id: '',
    fecha_programada: r.fecha_programada,
    fecha_inicio: r.fecha_recupero || '',
    fecha_fin: r.fecha_recupero,
    modalidad: '',
    horario: esTurno ? 'turno' : 'todo_dia',
    estado,
    notas: r.observaciones,
    created_at: r.created_at,
    created_by: null,
    motivo: 'recupero_vehiculo',
    motivoDetalle: { observaciones: r.observaciones || undefined, programadoPor: r.programado_por || undefined },
    vehiculos: r.vehiculos ? { patente: r.vehiculos.patente, marca: r.vehiculos.marca, modelo: r.vehiculos.modelo, cobertura: r.vehiculos.cobertura } : undefined,
    asignaciones_conductores: r.conductores
      .filter(c => !!c.id)
      .map(c => ({
        id: `${r.id}-${c.id}`,
        conductor_id: c.id as string,
        estado: 'asignado',
        horario: c.turno === 'cargo' ? 'todo_dia' : c.turno,
        confirmado: false,
        documento: 'NA',
        conductores: { nombres: c.nombre, apellidos: '', numero_licencia: '' },
      })),
    esRecupero: true,
    recuperoId: r.id,
    _conductorNombre: r.conductores.map(c => c.nombre).filter(Boolean).join(', '),
    _programadoPor: r.programado_por,
    sede_id: r.sede_id || '',
  }
}

// Helper: Convierte fecha ISO UTC a string YYYY-MM-DD en zona horaria LOCAL
// Esto es necesario porque las fechas se guardan en UTC pero queremos filtrar por día local
/**
 * Valor para un <input type="datetime-local">: "YYYY-MM-DDTHH:mm" en hora
 * Argentina. El input no maneja zonas horarias, asi que lo que se le pasa tiene
 * que estar YA convertido a ART; si no, el operador veria la hora UTC.
 */
/** "asignacion_companero" -> "Asignación de compañero" (y los motivos viejos de programación). */
function etiquetaMotivoProgramacion(motivo: string): string {
  const viejos: Record<string, string> = {
    entrega_cargo: 'Entrega a cargo',
    devolucion: 'Devolución',
  }
  const etiqueta = (ETIQUETAS_TIPO_ASIGNACION as Record<string, string>)[motivo] ?? viejos[motivo]
  if (etiqueta) return etiqueta
  const texto = motivo.replace(/_/g, ' ')
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

function inputDateTimeART(valor: string | null | undefined): string {
  const p = partesART(valor)
  return p ? `${p.anio}-${p.mes}-${p.dia}T${p.hora}:${p.minuto}` : ''
}

/**
 * Inverso del anterior: toma lo que escribio el usuario (ART, sin zona) y arma el
 * timestamp con offset -03:00 EXPLICITO.
 *
 * Es importante no usar `new Date(valor).toISOString()`: eso interpretaria el
 * string en la zona DEL NAVEGADOR, y el instante guardado terminaria dependiendo
 * de la maquina del operador. Argentina no aplica horario de verano desde 2009,
 * asi que el offset fijo es correcto.
 */
function timestampDesdeInputART(valor: string): string {
  // El input entrega "YYYY-MM-DDTHH:mm" (16 chars); algunos navegadores agregan segundos.
  const conSegundos = valor.length === 16 ? `${valor}:00` : valor
  return `${conSegundos}-03:00`
}

/** "DD/MM/YYYY HH:mm" en ART, para la traza de cambios. */
function etiquetaFechaHoraART(valor: string | null | undefined): string {
  const p = partesART(valor)
  return p ? `${p.dia}/${p.mes}/${p.anio} ${p.hora}:${p.minuto}` : 'sin definir'
}

function getLocalDateStr(isoString: string): string {
  const date = new Date(isoString)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

// Programaciones de las asignaciones cargadas, por lotes de IDs.
// Antes se pedían TODAS las programaciones con asignación en un solo pedido, y
// Supabase corta cada respuesta en "Max rows" (1000 por defecto) sin avisar:
// al pasar ese número, algunas asignaciones se quedaban sin motivo, sin tipo
// por conductor, sin documentos y sin el dato de cambio de vehículo.
// Ahora: lotes de LOTE_PROGRAMACIONES IDs y, dentro de
// cada lote, páginas hasta que una venga vacía (así no se pierde nada aunque el
// tope del servidor sea menor que la página pedida).
const COLUMNAS_PROGRAMACION =
  'asignacion_id, tipo_asignacion, observaciones, created_by_name, vehiculo_cambio_id, vehiculo_cambio_patente, vehiculo_cambio_modelo, conductor_id, conductor_diurno_id, conductor_nocturno_id, tipo_asignacion_diurno, tipo_asignacion_nocturno, documentos_generados(conductor_id, google_doc_id)'
// Fallback si las columnas de cambio de vehículo / documentos no existen
const COLUMNAS_PROGRAMACION_BASICAS = 'asignacion_id, tipo_asignacion, observaciones, created_by_name'
// 100 UUIDs ≈ 4 KB de URL: mismo tope que usa Distribución en mapa, donde
// cientos de UUIDs en un `.in(...)` cortaban la conexión (URL demasiado larga).
const LOTE_PROGRAMACIONES = 100
const PAGINA_PROGRAMACIONES = 1000

async function traerProgramacionesDeLote(columnas: string, asignacionIds: string[]): Promise<any[]> {
  const filas: any[] = []
  let desde = 0
  for (;;) {
    const res = await (supabase as any)
      .from('programaciones_onboarding')
      .select(columnas)
      .in('asignacion_id', asignacionIds)
      .order('id', { ascending: true }) // orden estable para paginar sin saltear ni repetir
      .range(desde, desde + PAGINA_PROGRAMACIONES - 1)
    if (res.error) throw res.error
    const data: any[] = res.data || []
    if (data.length === 0) break
    filas.push(...data)
    desde += data.length
  }
  return filas
}

async function traerProgramaciones(columnas: string, asignacionIds: string[]): Promise<any[]> {
  const lotes: string[][] = []
  for (let i = 0; i < asignacionIds.length; i += LOTE_PROGRAMACIONES) {
    lotes.push(asignacionIds.slice(i, i + LOTE_PROGRAMACIONES))
  }
  const resultados = await Promise.all(lotes.map((lote) => traerProgramacionesDeLote(columnas, lote)))
  return resultados.flat()
}

async function fetchProgramaciones(asignacionIds: string[]): Promise<any[]> {
  const ids = [...new Set(asignacionIds.filter(Boolean))]
  if (ids.length === 0) return []
  try {
    return await traerProgramaciones(COLUMNAS_PROGRAMACION, ids)
  } catch {
    try {
      return await traerProgramaciones(COLUMNAS_PROGRAMACION_BASICAS, ids)
    } catch {
      return []
    }
  }
}

// Helper: de una lista de filas de conductor, la del tramo más reciente (por fecha_inicio,
// o fecha_fin como respaldo). Evita depender del orden azaroso de las filas.
function ultimoConductorPorFecha(arr: any[]): any {
  if (!arr || !arr.length) return undefined
  return arr.reduce((a, b) =>
    String(b?.fecha_inicio || b?.fecha_fin || '') >= String(a?.fecha_inicio || a?.fecha_fin || '') ? b : a)
}

/**
 * Desde esta fecha cada documento del wizard queda registrado en
 * `documentos_generados`. Las asignaciones anteriores no tienen ese registro,
 * así que no se les puede exigir.
 */
const INICIO_REGISTRO_DOCUMENTOS = '2026-04-20'

/** Bariloche en turno no tiene plantillas: ahí nunca se genera documento. */
function noGeneraDocumento(a: any): boolean {
  return esBarilocheTurno(a?.sede_id, a?.horario === 'todo_dia' ? 'a_cargo' : 'turno')
}

/**
 * El conductor no tiene el documento (carta oferta / anexo) de la programación
 * que originó esta asignación. Que tenga carpeta en Drive no alcanza: la
 * carpeta puede venir de una programación anterior y el documento de esta no
 * haberse generado. Sin programación vinculada no hay contra qué comparar.
 */
function conductorSinDocumento(a: any, conductorId: string | null | undefined): boolean {
  if (noGeneraDocumento(a)) return false
  const conDocumento: string[] | null = a?._conductoresConDocumento ?? null
  if (!conDocumento || !conductorId) return false
  if (String(a.created_at || '') < INICIO_REGISTRO_DOCUMENTOS) return false
  return !conDocumento.includes(conductorId)
}

const TIPO_ASIGNACION_LABELS: Record<string, string> = {
  entrega_auto: 'Entrega de auto',
  asignacion_companero: 'Asig. compañero',
  cambio_auto: 'Cambio de auto',
  asignacion_auto_cargo: 'Asig. auto a cargo',
  entrega_auto_cargo: 'Entrega a cargo',
  cambio_turno: 'Cambio de turno',
  devolucion_vehiculo: 'Devolución',
  recupero_vehiculo: 'Recupero',
  actualizacion_carta_oferta: 'Actualización carta oferta',
}

/**
 * En un cambio de vehículo, el tipo de asignación del conductor que se sumó y
 * NO cambió de auto (por ejemplo, una entrega de auto). Null si el conductor
 * sí hizo el cambio o si la asignación no viene de un cambio de vehículo.
 */
function tipoAsignacionFueraDelCambio(a: any, conductorId: string | null | undefined): string | null {
  if (!a?.motivoDetalle?.cambioVehiculo || !conductorId) return null
  const tipo: string | undefined = a._tipoAsignacionPorConductor?.[conductorId]
  if (!tipo || tipo === 'cambio_auto') return null
  return TIPO_ASIGNACION_LABELS[tipo] || tipo
}

// Helper: mapear motivos de programación a asignaciones
function buildAsignacionesConMotivo(asignaciones: any[], programaciones: any[]) {
  // Conductores con documento generado, juntando todas las programaciones de la
  // asignación. Solo se arma si la consulta trajo `documentos_generados`.
  const documentosMap = new Map<string, Set<string>>()
  // Tipo de asignación de cada conductor según su turno en la programación
  const tiposMap = new Map<string, Record<string, string>>()
  for (const p of programaciones) {
    if (!p.asignacion_id) continue
    const tipos = tiposMap.get(p.asignacion_id) || {}
    if (p.conductor_diurno_id && p.tipo_asignacion_diurno) tipos[p.conductor_diurno_id] = p.tipo_asignacion_diurno
    if (p.conductor_nocturno_id && p.tipo_asignacion_nocturno) tipos[p.conductor_nocturno_id] = p.tipo_asignacion_nocturno
    if (p.conductor_id && p.tipo_asignacion) tipos[p.conductor_id] = p.tipo_asignacion
    tiposMap.set(p.asignacion_id, tipos)
  }
  for (const p of programaciones) {
    if (!p.asignacion_id || !Array.isArray(p.documentos_generados)) continue
    const conDoc = documentosMap.get(p.asignacion_id) || new Set<string>()
    for (const d of p.documentos_generados) {
      if (d?.conductor_id && d?.google_doc_id) conDoc.add(d.conductor_id)
    }
    documentosMap.set(p.asignacion_id, conDoc)
  }
  const motivosMap = new Map<string, { tipo: string; observaciones?: string; programadoPor?: string; cambioVehiculo?: boolean; vehiculoCambioPatente?: string; vehiculoCambioModelo?: string; vehiculoCambioId?: string }>()
  for (const p of programaciones) {
    if (p.asignacion_id && p.tipo_asignacion) {
      motivosMap.set(p.asignacion_id, { tipo: p.tipo_asignacion, observaciones: p.observaciones, programadoPor: p.created_by_name, cambioVehiculo: !!(p.vehiculo_cambio_id), vehiculoCambioPatente: p.vehiculo_cambio_patente || '', vehiculoCambioModelo: p.vehiculo_cambio_modelo || '', vehiculoCambioId: p.vehiculo_cambio_id || '' })
    }
  }
  return asignaciones.map((a: any) => {
    const prog = motivosMap.get(a.id)
    const conDoc = documentosMap.get(a.id)
    return {
      ...a,
      _conductoresConDocumento: conDoc ? [...conDoc] : null,
      _tipoAsignacionPorConductor: tiposMap.get(a.id) || null,
      motivo: prog?.tipo || null,
      motivoDetalle: prog ? { observaciones: prog.observaciones, programadoPor: prog.programadoPor, cambioVehiculo: prog.cambioVehiculo, vehiculoCambioPatente: prog.vehiculoCambioPatente, vehiculoCambioModelo: prog.vehiculoCambioModelo, vehiculoCambioId: prog.vehiculoCambioId } : null,
    }
  })
}

/** Seguro del vehículo en el detalle: con RC va el escudo, como en la tabla. */
function SeguroVehiculo({ cobertura }: { cobertura?: string | null }) {
  const esRc = esResponsabilidadCivil(cobertura)
  return (
    <span className={`asig-det-seguro${esRc ? ' rc' : ''}`} title={cobertura || 'Sin cobertura cargada'}>
      {esRc ? <RcBadge /> : <Shield size={13} aria-hidden="true" />}
      Seguro: {etiquetaCobertura(cobertura)}
    </span>
  )
}

export function AsignacionesModule() {
  const { canEditInMenu, isAdmin: esAdmin } = usePermissions()
  const { profile } = useAuth()
  const { sedeActualId, aplicarFiltroSede, sedes } = useSede()
  const vehiculosRC = useVehiculosRC()
  const canEdit = canEditInMenu('asignaciones')

  // "Nueva Asignación" y "Eliminar" son solo para admin. Eliminar además se limita a
  // asignaciones programadas (A1); antes alcanzaba con el permiso de ELIMINAR del rol.
  const isAdmin = esAdmin()

  const [asignaciones, setAsignaciones] = useState<Asignacion[]>([])
  // Punto azul: conductor_id → su primera asignación (se recarga con la lista)
  const [primerasAsignaciones, setPrimerasAsignaciones] = useState<Map<string, string>>(new Map())
  useEffect(() => {
    cargarPrimerasAsignaciones()
      .then(setPrimerasAsignaciones)
      .catch((e) => console.error('No se pudieron cargar las primeras asignaciones:', e))
  }, [asignaciones])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Capitán del vehículo (vehiculos.guia_responsable: Ali, Carla, Eunice), por vehiculo_id
  const [capitanPorVehiculo, setCapitanPorVehiculo] = useState<Map<string, string>>(new Map())
  // Capitán de cada conductor (conductores.guia): se usa si el auto no tiene capitán
  const [capitanPorConductor, setCapitanPorConductor] = useState<Map<string, string>>(new Map())
  // Cuentas Cabify / DiDi de cada turno, por asignacion_id (mismo dato que Programaciones)
  const [cuentasPorAsignacion, setCuentasPorAsignacion] = useState<Map<string, CuentasAsignacion>>(new Map())
  // App con la que pagó cada conductor esta semana (Facturación), por conductor_id
  const [appsPagoPorConductor, setAppsPagoPorConductor] = useState<Map<string, AppsPago>>(new Map())
  useEffect(() => {
    let activo = true
    const hoy = hoyART()
    const dia = new Date(`${hoy}T12:00:00Z`).getUTCDay()
    const lunes = sumarDiasISO(hoy, -((dia + 6) % 7))
    cargarAppsPagoSemana(lunes)
      .then(r => { if (activo) setAppsPagoPorConductor(r) })
      .catch(err => console.error('Error cargando la app de los conductores:', err))
    return () => { activo = false }
  }, [])
  const [showWizard, setShowWizard] = useState(false)
  const [showConfirmModal, setShowConfirmModal] = useState(false)
  const [showCancelModal, setShowCancelModal] = useState(false)
  // Recupero de vehículo: modal abierto (confirmar / reprogramar / cancelar / detalle)
  const [recuperoAccion, setRecuperoAccion] = useState<{ accion: AccionRecupero; recuperoId: string } | null>(null)
  const [selectedAsignacion, setSelectedAsignacion] = useState<Asignacion | null>(null)
  const [confirmComentarios, setConfirmComentarios] = useState('')
  const [cancelMotivo, setCancelMotivo] = useState('')
  const [showViewModal, setShowViewModal] = useState(false)
  const [viewAsignacion, setViewAsignacion] = useState<Asignacion | null>(null)
  // Contacto de los conductores del detalle: teléfono (WhatsApp), secundario, email de
  // Cabify y mail personal. Se pide aparte con '*' para no romper si alguna columna nueva
  // (telefono_secundario, correo_personal) todavía no existe en la base.
  const [contactosDetalle, setContactosDetalle] = useState<Map<string, { tel: string; tel2: string; email: string; email2: string }>>(new Map())
  useEffect(() => {
    const ids = (viewAsignacion?.asignaciones_conductores || []).map((ac: any) => ac.conductor_id).filter(Boolean)
    if (!ids.length) { setContactosDetalle(new Map()); return }
    let activo = true
    ;(supabase.from('conductores') as any).select('*').in('id', ids).then(({ data }: { data: any[] | null }) => {
      if (!activo) return
      const m = new Map<string, { tel: string; tel2: string; email: string; email2: string }>()
      for (const c of data || []) {
        m.set(c.id, {
          tel: String(c.telefono_contacto || '').trim(),
          tel2: String(c.telefono_secundario || '').trim(),
          email: String(c.email || '').trim(),
          email2: String(c.correo_personal || '').trim(),
        })
      }
      setContactosDetalle(m)
    })
    return () => { activo = false }
  }, [viewAsignacion])
  // Conceptos de alquiler (periodo + monto semanal) para el chip de Tarifa del
  // modal de detalle. Se cargan una sola vez, al abrir el primer modal.
  const [conceptosTarifa, setConceptosTarifa] = useState<MapaConceptosTarifa>({})
  // Historial de GNC del vehiculo de la asignacion abierta.
  const [gncHistorialView, setGncHistorialView] = useState<Map<string, GncHistorialEntry[]>>(new Map())
  const [viewDriveUrls, setViewDriveUrls] = useState<Record<string, string>>({})
  // Historial de conductores anteriores de una asignación (los que ya pasaron y fueron reemplazados).
  const [showHistorialCond, setShowHistorialCond] = useState(false)
  const [historialCond, setHistorialCond] = useState<any[]>([])
  const [loadingHistorialCond, setLoadingHistorialCond] = useState(false)

  // IDs de los conductores ACTUALES tal como los muestra la sección "Conductores Asignados"
  // del modal (mismo criterio: último por turno/cargo entre asignado/activo/completado, en el
  // orden en que vienen las filas). El historial es EXACTAMENTE el complemento de esto, así
  // ningún conductor queda ni duplicado ni afuera.
  const conductoresActualesIds = (asig: Asignacion | null): Set<string> => {
    const ids = new Set<string>()
    if (!asig) return ids
    const acs = (asig.asignaciones_conductores || []) as any[]
    const filt = acs.filter((c) => ['asignado', 'activo', 'completado'].includes(c.estado))
    // Conductor actual por turno: el activo/asignado; si no hay (asignación finalizada), el
    // de fecha_inicio más reciente. (No depende del orden azaroso de las filas.)
    const pick = (arr: any[]) => {
      if (!arr.length) return
      const act = arr.filter((c) => c.estado === 'asignado' || c.estado === 'activo')
      const pool = act.length ? act : arr
      const latest = pool.reduce((a, b) =>
        String(b.fecha_inicio || b.fecha_fin || '') >= String(a.fecha_inicio || a.fecha_fin || '') ? b : a)
      ids.add(latest.id)
    }
    if (asig.horario === 'todo_dia') {
      pick(filt)
    } else {
      pick(filt.filter((c) => c.horario === 'diurno'))
      pick(filt.filter((c) => c.horario === 'nocturno'))
    }
    return ids
  }

  // Hay anteriores si alguna fila no es de los conductores actuales mostrados.
  const tieneConductoresAnteriores = (asig: Asignacion | null): boolean => {
    if (!asig) return false
    const acs = (asig.asignaciones_conductores || []) as any[]
    const actuales = conductoresActualesIds(asig)
    return acs.some((c) => !actuales.has(c.id))
  }

  const abrirHistorialConductores = async () => {
    if (!viewAsignacion) return
    setShowHistorialCond(true)
    setLoadingHistorialCond(true)
    try {
      // "Actuales" = los que muestra el modal principal; el resto son anteriores.
      const actuales = conductoresActualesIds(viewAsignacion)
      const { data } = await supabase
        .from('asignaciones_conductores')
        .select('id, estado, horario, fecha_inicio, fecha_fin, confirmado, fecha_confirmacion, conductores(nombres, apellidos, numero_licencia, conductores_estados(codigo))')
        .eq('asignacion_id', viewAsignacion.id)
      const anteriores = ((data || []) as any[])
        .filter((c) => !actuales.has(c.id))
        .sort((a, b) => String(a.fecha_inicio || '').localeCompare(String(b.fecha_inicio || '')))
      setHistorialCond(anteriores)
    } catch {
      setHistorialCond([])
    } finally {
      setLoadingHistorialCond(false)
    }
  }
  const [conductoresToConfirm, setConductoresToConfirm] = useState<string[]>([])
  const [isSubmitting, setIsSubmitting] = useState(false)
  
  // Modal de regularización
  const [showRegularizarModal, setShowRegularizarModal] = useState(false)
  const [regularizarAsignacion, setRegularizarAsignacion] = useState<Asignacion | null>(null)
  const [regularizarData, setRegularizarData] = useState<{
    fecha_inicio: string
    fecha_fin: string
    notas: string
    vehiculo_id: string
    horario: string
    conductor_diurno_id: string
    conductor_nocturno_id: string
    conductor_cargo_id: string
    estado: string
    documento_diurno: string
    documento_nocturno: string
    documento_cargo: string
    sede_id: string
  }>({ fecha_inicio: '', fecha_fin: '', notas: '', vehiculo_id: '', horario: '', conductor_diurno_id: '', conductor_nocturno_id: '', conductor_cargo_id: '', estado: '', documento_diurno: '', documento_nocturno: '', documento_cargo: '', sede_id: '' })
  const [vehiculosDisponibles, setVehiculosDisponibles] = useState<any[]>([])
  const [conductoresDisponibles, setConductoresDisponibles] = useState<any[]>([])
  const [loadingRegularizar, setLoadingRegularizar] = useState(false)
  // Estados para búsqueda en modal editar (vehículo + conductores)
  const [searchVehiculo, setSearchVehiculo] = useState('')
  const [showDropdownVehiculo, setShowDropdownVehiculo] = useState(false)
  const [searchDiurno, setSearchDiurno] = useState('')
  const [searchNocturno, setSearchNocturno] = useState('')
  const [searchCargo, setSearchCargo] = useState('')
  const [showDropdownDiurno, setShowDropdownDiurno] = useState(false)
  const [showDropdownNocturno, setShowDropdownNocturno] = useState(false)
  const [showDropdownCargo, setShowDropdownCargo] = useState(false)

  // --- Completar Control ---
  const [showControlModal, setShowControlModal] = useState(false)
  const [controlAsignacion, setControlAsignacion] = useState<ExpandedAsignacion | null>(null)
  const [controlSaving, setControlSaving] = useState(false)
  const [isControlBariloche, setIsControlBariloche] = useState(false)
  const [controlVehiculoKmNotFound, setControlVehiculoKmNotFound] = useState(false)
  // Plantilla OCT-26 en cambio de vehículo: patente del vehículo devuelto (solo
  // lectura, sale de la programación). null = no aplica y la sección no se muestra.
  const [controlDevueltoPatente, setControlDevueltoPatente] = useState<string | null>(null)
  const [controlForm, setControlForm] = useState({
    km: '',
    ltnafta: '',
    observations: '',
    cristal_status: '',
    carter: '',
    tires: '',
    others_docs: '',
    other_accesory: '',
    make_chains: '',
    status_chains: '',
    tensioners_chains: '',
    others_kit: '',
    km_change: '',
  })

  /**
   * Vehículo devuelto de la asignación, si corresponde completarlo: algún
   * documento OCT-26 (plantilla Toshipass) de la programación origen es de un
   * cambio de vehículo. Mismo criterio que esCambioDeVehiculo en server.js.
   */
  async function cargarVehiculoDevuelto(asignacionId: string): Promise<{ patente: string; km: number | null } | null> {
    const { data: prog } = await (supabase.from('programaciones_onboarding') as any)
      .select('id, tipo_asignacion, tipo_asignacion_diurno, tipo_asignacion_nocturno, vehiculo_cambio_id')
      .eq('asignacion_id', asignacionId)
      .limit(1)
      .maybeSingle()
    if (!prog?.vehiculo_cambio_id) return null

    const { data: docs } = await supabase
      .from('documentos_generados')
      .select('turno')
      .eq('programacion_id', prog.id)
      // Plantillas OCT-26: Toshipass y su variante para vehiculos con Responsabilidad Civil
      .in('plantilla_usada', ['cartaOfertaToshipass', 'cartaOfertaToshipassRC'])
      .not('google_doc_id', 'is', null)
    const tipoDeDoc = (turno: string | null) =>
      (turno === 'diurno' && prog.tipo_asignacion_diurno)
      || (turno === 'nocturno' && prog.tipo_asignacion_nocturno)
      || prog.tipo_asignacion
    const esCambio = ((docs || []) as Array<{ turno: string | null }>)
      .some(d => tipoDeDoc(d.turno) === 'cambio_auto')
    if (!esCambio) return null

    const { data: veh } = await supabase
      .from('vehiculos')
      .select('patente, kilometraje_actual')
      .eq('id', prog.vehiculo_cambio_id)
      .single()
    const v = veh as { patente: string | null; kilometraje_actual: number | null } | null
    return { patente: (v?.patente || '').toUpperCase(), km: v?.kilometraje_actual ?? null }
  }

  async function openControlModal(asig: ExpandedAsignacion) {
    setControlAsignacion(asig)
    setControlVehiculoKmNotFound(false)
    setControlDevueltoPatente(null)

    // Prefill del kilometraje desde la tabla vehiculos (kilometraje_actual).
    // Observaciones arranca siempre vacio: al documento llega solo lo que el
    // usuario escribe aca.
    let kmPrefill = ''
    if (asig.vehiculo_id) {
      try {
        const { data: vehData, error: vehError } = await supabase
          .from('vehiculos')
          .select('kilometraje_actual')
          .eq('id', asig.vehiculo_id)
          .single()
        const kmActual = (vehData as { kilometraje_actual: number | null } | null)?.kilometraje_actual
        if (!vehError && typeof kmActual === 'number' && kmActual > 0) {
          kmPrefill = String(kmActual)
        } else {
          setControlVehiculoKmNotFound(true)
        }
      } catch {
        setControlVehiculoKmNotFound(true)
      }
    } else {
      setControlVehiculoKmNotFound(true)
    }

    // Vehículo devuelto (OCT-26, cambio de vehículo): km precargado con el del sistema
    let kmDevueltoPrefill = ''
    try {
      const devuelto = await cargarVehiculoDevuelto(asig.id)
      if (devuelto) {
        setControlDevueltoPatente(devuelto.patente || '-')
        if (typeof devuelto.km === 'number' && devuelto.km > 0) kmDevueltoPrefill = String(devuelto.km)
      }
    } catch (err) {
      console.error('No se pudo resolver el vehículo devuelto:', err)
    }

    setControlForm({ km: kmPrefill, ltnafta: '', observations: '', cristal_status: '', carter: '', tires: '', others_docs: '', other_accesory: '', make_chains: '', status_chains: '', tensioners_chains: '', others_kit: '', km_change: kmDevueltoPrefill })
    // Obtener un conductor para consultar si la plantilla es Bariloche
    const isAutoCargo = asig.horario === 'todo_dia'
    let conductorId = ''
    if (isAutoCargo && asig.conductorCargo) {
      conductorId = asig.conductorCargo.id
    } else if (!isAutoCargo && asig.conductoresTurno?.diurno) {
      conductorId = asig.conductoresTurno.diurno.id
    }
    // Determinar si es Bariloche consultando la plantilla real del documento generado
    let esBRC = false
    if (conductorId) {
      try {
        const { data } = await supabase
          .from('documentos_generados')
          .select('plantilla_usada')
          .eq('conductor_id', conductorId)
          .not('google_doc_id', 'is', null)
          .order('created_at', { ascending: false })
          .limit(1)
          .single()
        if (data?.plantilla_usada) {
          esBRC = data.plantilla_usada.toLowerCase().includes('bariloche')
        }
      } catch {
        // Si falla la consulta, fallback a la sede actual
        if (sedeActualId) {
          const sede = sedes.find(s => s.id === sedeActualId)
          esBRC = sede?.codigo?.toUpperCase() === 'BRC'
        }
      }
    }
    setIsControlBariloche(esBRC)
    setShowControlModal(true)
  }

  async function handleSubmitControl() {
    if (!controlAsignacion) return

    // Obtener los conductores de la asignación (todos, para referencia)
    const todosLosConductores = controlAsignacion.asignaciones_conductores?.map(ac => ({
      id: (ac as any).conductores?.id || ac.conductor_id,
      nombre: `${(ac as any).conductores?.nombres || ''} ${(ac as any).conductores?.apellidos || ''}`.trim(),
      horario: ac.horario,
      documento: String((ac as any).documento || '').toUpperCase(),
    })).filter(c => c.id && c.nombre) || []

    // Solo procesar los que tienen contrato (CARTA_OFERTA o ANEXO).
    // Omitir N/A: la asignación queda intacta, pero el backend no genera nada para ellos.
    const conductoresAsig = todosLosConductores.filter(c => c.documento !== 'N/A' && c.documento !== 'NA' && c.documento !== '')

    if (conductoresAsig.length === 0) {
      Alerta.fire('Sin conductores procesables', 'Todos los conductores de esta asignación tienen documento marcado como N/A. No hay nada que generar.', 'info')
      return
    }

    // Validar que todos los campos visibles estén completos
    const camposBase = [controlForm.km, controlForm.ltnafta, controlForm.observations]
    const camposBariloche = isControlBariloche
      ? [controlForm.cristal_status, controlForm.carter, controlForm.tires, controlForm.others_docs, controlForm.other_accesory, controlForm.make_chains, controlForm.status_chains, controlForm.tensioners_chains, controlForm.others_kit]
      : []
    const camposDevuelto = controlDevueltoPatente !== null ? [controlForm.km_change] : []
    const todosLosCampos = [...camposBase, ...camposBariloche, ...camposDevuelto]
    if (todosLosCampos.some(c => !c.trim())) {
      Alerta.fire('Campos requeridos', 'Todos los campos son obligatorios. En caso de no tener el dato, ingresa N/A o Sin observación.', 'warning')
      return
    }

    const cantConductores = conductoresAsig.length
    // Traduce el tipo de documento (BD) a etiqueta legible en español
    const docLegible = (doc: string): string => {
      if (doc === 'CARTA_OFERTA') return 'carta oferta'
      if (doc === 'ANEXO') return 'anexo'
      return doc.toLowerCase()
    }

    let cuerpoConductores = ''
    if (cantConductores === 1) {
      const c = conductoresAsig[0]
      cuerpoConductores = `<p style="margin:0">Se generará <b>la ${docLegible(c.documento)}</b> solo para el conductor: <b>${c.nombre}</b></p>`
    } else {
      cuerpoConductores = `
        <p style="margin:0 0 6px 0">Se generarán los siguientes documentos:</p>
        <ul style="margin:0 0 0 18px;padding:0">
          ${conductoresAsig.map(c => `<li><b>${c.nombre}</b> → ${docLegible(c.documento)}</li>`).join('')}
        </ul>`
    }

    const confirmacion = await Alerta.fire({
      icon: 'warning',
      title: 'Confirmar generación',
      html: `
        <div style="text-align:left;font-size:13px">
          ${cuerpoConductores}
          <p style="margin-top:14px;color:#6b7280;font-size:12px">Después de generar el PDF, en caso se requiera alguna corrección o ajuste, se debe cancelar la entrega y generar una nueva programación.</p>
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: cantConductores > 1 ? `Generar ${cantConductores} Documentos` : 'Generar Documento',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: 'var(--color-primary)',
    })

    if (!confirmacion.isConfirmed) return

    setControlSaving(true)
    try {
      const payload = {
        asignacion_id: controlAsignacion.id,
        km: controlForm.km.trim(),
        ltnafta: controlForm.ltnafta.trim(),
        observations: controlForm.observations.trim(),
        cristal_status: isControlBariloche ? (controlForm.cristal_status.trim() || null) : null,
        carter: isControlBariloche ? (controlForm.carter.trim() || null) : null,
        tires: isControlBariloche ? (controlForm.tires.trim() || null) : null,
        others_docs: isControlBariloche ? (controlForm.others_docs.trim() || null) : null,
        other_accesory: isControlBariloche ? (controlForm.other_accesory.trim() || null) : null,
        make_chains: isControlBariloche ? (controlForm.make_chains.trim() || null) : null,
        status_chains: isControlBariloche ? (controlForm.status_chains.trim() || null) : null,
        tensioners_chains: isControlBariloche ? (controlForm.tensioners_chains.trim() || null) : null,
        others_kit: isControlBariloche ? (controlForm.others_kit.trim() || null) : null,
        km_change: controlDevueltoPatente !== null ? controlForm.km_change.trim() : null,
      }

      // Enviar control para cada conductor
      // Conductores cuyo documento no tenia {{OBSERVATIONS}}: el control se
      // completa igual (KM y nafta quedan), pero las observaciones no estan
      // en el PDF y hay que avisarlo.
      const sinObservaciones: string[] = []
      for (const conductor of conductoresAsig) {
        const result = await completeControl({
          conductor_id: conductor.id,
          ...payload,
        })
        if (!result.success) throw new Error(result.error || `Error al generar control para ${conductor.nombre}`)
        if (result.warnings?.includes('observations_placeholder_not_found')) {
          sinObservaciones.push(conductor.nombre)
        }
      }

      setShowControlModal(false)
      if (sinObservaciones.length > 0) {
        await Alerta.fire({
          icon: 'warning',
          title: 'Control completado con observaciones pendientes',
          html: `
            <div style="text-align:left;font-size:13px">
              <p style="margin:0 0 8px 0">El control se completó y se generó el PDF, pero las <b>observaciones no se incluyeron</b> en el documento de:</p>
              <ul style="margin:0 0 0 18px;padding:0">${sinObservaciones.map(n => `<li><b>${n}</b></li>`).join('')}</ul>
              <p style="margin-top:10px;color:#6b7280;font-size:12px">El documento no tiene el campo de observaciones. Puede haberse generado antes de este cambio o la plantilla no incluye el campo.</p>
            </div>
          `,
          confirmButtonText: 'Entendido',
          confirmButtonColor: 'var(--color-primary)',
        })
      } else {
        showSuccess(cantConductores > 1
          ? `Control completado y ${cantConductores} PDFs generados correctamente`
          : 'Control completado y PDF generado correctamente')
      }
      loadAsignaciones()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error desconocido'
      showError('Error', `No se pudo completar el control: ${msg}`)
    } finally {
      setControlSaving(false)
    }
  }

  // Maps O(1) para lookup de conductores/vehículos por id (evita .find() O(n) en JSX)
  const conductoresMap = useMemo(() => {
    const m = new Map<string, any>()
    for (const c of conductoresDisponibles) m.set(c.id, c)
    return m
  }, [conductoresDisponibles])
  const vehiculosMap = useMemo(() => {
    const m = new Map<string, any>()
    for (const v of vehiculosDisponibles) m.set(v.id, v)
    return m
  }, [vehiculosDisponibles])
  const getConductorDisplay = (id: string) => {
    const c = conductoresMap.get(id)
    return c ? `${c.apellidos}, ${c.nombres}` : ''
  }
  const getVehiculoDisplay = (id: string) => {
    const v = vehiculosMap.get(id)
    return v ? `${v.patente} - ${v.marca} ${v.modelo}` : ''
  }

  // Datos base para cálculo de stats (cargados en paralelo)
  const [vehiculosData, setVehiculosData] = useState<Array<{ id: string; estado_id: string; estadoCodigo?: string }>>([])
  const [conductoresData, setConductoresData] = useState<Array<{ id: string; estadoCodigo?: string }>>([])
  const [activeStatCard, setActiveStatCard] = useState<string | null>(null)
  
  // Programacion de entregas movida a /onboarding/programacion-v2

  // ✅ OPTIMIZADO: Calcular stats desde datos ya cargados (elimina 14+ queries)
  const calculatedStats = useMemo(() => {
    const hoy = new Date()
    // Usar fecha local (no UTC) para comparaciones correctas en la zona horaria del usuario
    const hoyStr = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`
    
    // Calcular lunes de la semana actual (para completadas/canceladas de la semana)
    const diaSemana = hoy.getDay() // 0=domingo, 1=lunes, ..., 6=sabado
    const diffToLunes = diaSemana === 0 ? -6 : 1 - diaSemana // Si es domingo, retroceder 6 días
    const lunesSemana = new Date(hoy)
    lunesSemana.setDate(hoy.getDate() + diffToLunes)
    const lunesSemanaStr = `${lunesSemana.getFullYear()}-${String(lunesSemana.getMonth() + 1).padStart(2, '0')}-${String(lunesSemana.getDate()).padStart(2, '0')}`
    
    // Calcular domingo de la semana actual
    const domingoSemana = new Date(lunesSemana)
    domingoSemana.setDate(lunesSemana.getDate() + 6)
    const domingoSemanaStr = `${domingoSemana.getFullYear()}-${String(domingoSemana.getMonth() + 1).padStart(2, '0')}-${String(domingoSemana.getDate()).padStart(2, '0')}`
    
    // Para entregas programadas (próximos 7 días)
    const finSemana = new Date(hoy)
    finSemana.setDate(finSemana.getDate() + 7)
    const finSemanaStr = `${finSemana.getFullYear()}-${String(finSemana.getMonth() + 1).padStart(2, '0')}-${String(finSemana.getDate()).padStart(2, '0')}`

    // Estados a excluir/agrupar
    const estadosTaller = ['TALLER_AXIS', 'TALLER_CHAPA_PINTURA', 'TALLER_ALLIANCE', 'TALLER_KALZALO', 'TALLER_MJ', 'TALLER_AUTODOC', 'TALLER_CP_PAINT_CARS', 'TALLER_CP_ANDRADA']
    const estadosFueraServicio = ['ROBO', 'DESTRUCCION_TOTAL', 'PKG_OFF_BASE']
    const estadosNoDisponibles = ['ROBO', 'DESTRUCCION_TOTAL', 'JUBILADO', 'CORPORATIVO', 'RETENIDO_COMISARIA', 'PKG_OFF_BASE', 'PKG_OFF_FRANCIA']

    // Contadores de vehículos
    let totalVehiculos = 0
    let vehiculosDisponibles = 0
    let vehiculosEnUso = 0
    let vehiculosEnTaller = 0
    let vehiculosFueraServicio = 0

    for (const v of vehiculosData) {
      totalVehiculos++
      const codigo = v.estadoCodigo || ''
      if (codigo === 'DISPONIBLE' || codigo === 'PKG_ON_BASE') vehiculosDisponibles++
      else if (codigo === 'EN_USO') vehiculosEnUso++
      else if (estadosTaller.includes(codigo)) vehiculosEnTaller++
      else if (estadosFueraServicio.includes(codigo)) vehiculosFueraServicio++
    }

    // Conductores activos
    const conductoresActivos = conductoresData.filter(c =>
      c.estadoCodigo?.toLowerCase().includes('activo')
    )
    const totalConductores = conductoresActivos.length

    // Asignaciones activas y sus conductores
    const asignacionesActivas = asignaciones.filter(a => a.estado === 'activa')
    const conductoresOcupadosIds = new Set<string>()

    let turnosOcupados = 0
    let vehiculosTurno = 0

    for (const a of asignacionesActivas) {
      const conductores = a.asignaciones_conductores || []
      for (const c of conductores) {
        if (c.conductor_id) conductoresOcupadosIds.add(c.conductor_id)
      }
      if (a.horario === 'turno') {
        vehiculosTurno++
        turnosOcupados += conductores.length
      }
    }

    const conductoresDisponibles = conductoresActivos.filter(c => !conductoresOcupadosIds.has(c.id)).length
    const conductoresAsignados = conductoresOcupadosIds.size
    const turnosDisponibles = Math.max(0, (vehiculosTurno * 2) - turnosOcupados)

    // Vehículos asignados
    const vehiculosAsignadosIds = new Set(asignacionesActivas.map(a => a.vehiculo_id))
    const vehiculosSinAsignar = vehiculosData.filter(v =>
      !vehiculosAsignadosIds.has(v.id) && !estadosNoDisponibles.includes(v.estadoCodigo || '')
    ).length
    const vehiculosTurnoConVacante = asignacionesActivas.filter(a =>
      a.horario === 'turno' && (a.asignaciones_conductores?.length || 0) < 2
    ).length
    const unidadesDisponibles = vehiculosSinAsignar + vehiculosTurnoConVacante

    // Entregas programadas
    const entregasHoy = asignaciones.filter(a => {
      if (a.estado !== 'programado' || !a.fecha_programada) return false
      const fecha = a.fecha_programada.split('T')[0]
      return fecha === hoyStr
    }).length

    const entregasSemana = asignaciones.filter(a => {
      if (a.estado !== 'programado' || !a.fecha_programada) return false
      const fecha = a.fecha_programada.split('T')[0]
      return fecha >= hoyStr && fecha <= finSemanaStr
    }).length

    // Entregas completadas ESTA SEMANA (lunes a domingo)
    // Usamos getLocalDateStr para convertir UTC a fecha local y evitar problemas de timezone
    const entregasCompletadasSemana = asignaciones.filter(a => {
      // Incluir asignaciones activas O finalizadas que se activaron esta semana
      if ((a.estado !== 'activa' && a.estado !== 'finalizada') || !a.fecha_inicio) return false
      const fechaEntregaLocal = getLocalDateStr(a.fecha_inicio)
      return fechaEntregaLocal >= lunesSemanaStr && fechaEntregaLocal <= domingoSemanaStr
    }).length

    // Canceladas ESTA SEMANA (lunes a domingo)
    // Usamos getLocalDateStr para convertir UTC a fecha local
    const entregasCanceladasSemana = asignaciones.filter(a => {
      if (a.estado !== 'cancelada') return false
      // Usar fecha_fin si existe, sino fecha de creación
      const fechaRef = a.fecha_fin || a.created_at
      if (!fechaRef) return false
      const fechaCancelacionLocal = getLocalDateStr(fechaRef)
      return fechaCancelacionLocal >= lunesSemanaStr && fechaCancelacionLocal <= domingoSemanaStr
    }).length

    // Conductores por documento ESTA SEMANA - contamos CONDUCTORES ÚNICOS (no asignaciones)
    // Solo contamos asignaciones que se entregaron/activaron esta semana (lunes a domingo)
    const conductoresCartaOfertaSet = new Set<string>()
    const conductoresAnexoSet = new Set<string>()
    // Mismo conteo, separado por turno del conductor (D / N / A cargo)
    const turnoDe = (h: string | null | undefined): 'D' | 'N' | 'C' => {
      const v = (h || '').toLowerCase().trim()
      if (v === 'diurno' || v === 'd') return 'D'
      if (v === 'nocturno' || v === 'n') return 'N'
      return 'C'
    }
    // Un conductor cuenta en UN solo turno (el de su asignación más reciente de la
    // semana), así D + N + C coincide siempre con el total de conductores únicos.
    const cartaOfertaTurnoPorConductor = new Map<string, { turno: 'D' | 'N' | 'C'; fecha: string }>()
    const anexoTurnoPorConductor = new Map<string, { turno: 'D' | 'N' | 'C'; fecha: string }>()
    const registrarTurno = (
      mapa: Map<string, { turno: 'D' | 'N' | 'C'; fecha: string }>,
      conductorId: string,
      turno: 'D' | 'N' | 'C',
      fecha: string
    ) => {
      const previo = mapa.get(conductorId)
      if (!previo || fecha > previo.fecha) mapa.set(conductorId, { turno, fecha })
    }

    for (const a of asignaciones) {
      // Solo contar asignaciones activas o programadas
      if (a.estado !== 'activa' && a.estado !== 'programado') continue
      
      // Filtrar por semana: usar fecha_inicio (entrega real) o fecha_programada
      const fechaRef = a.fecha_inicio || a.fecha_programada
      if (fechaRef) {
        const fechaLocal = getLocalDateStr(fechaRef)
        // Si la asignación NO es de esta semana, saltar
        if (fechaLocal < lunesSemanaStr || fechaLocal > domingoSemanaStr) continue
      }

      for (const c of (a.asignaciones_conductores || [])) {
        // Solo contar conductores activos (no completados/finalizados/cancelados)
        if (c.estado === 'completado' || c.estado === 'finalizado' || c.estado === 'cancelado') continue
        
        // Cond. Nuevos: conductores cuya PRIMERA asignación es esta (mismo criterio que el punto azul)
        if (c.conductor_id && primerasAsignaciones.get(String(c.conductor_id)) === String(a.id)) {
          conductoresCartaOfertaSet.add(c.conductor_id)
          registrarTurno(cartaOfertaTurnoPorConductor, c.conductor_id, turnoDe(c.horario), fechaRef || '')
        }
        if (c.documento === 'ANEXO' && c.conductor_id) {
          conductoresAnexoSet.add(c.conductor_id)
          registrarTurno(anexoTurnoPorConductor, c.conductor_id, turnoDe(c.horario), fechaRef || '')
        }
      }
    }

    const asignacionesCartaOferta = conductoresCartaOfertaSet.size
    const asignacionesAnexo = conductoresAnexoSet.size
    const contarTurnos = (mapa: Map<string, { turno: 'D' | 'N' | 'C'; fecha: string }>) => {
      const r = { D: 0, N: 0, C: 0 }
      for (const { turno } of mapa.values()) r[turno]++
      return r
    }
    const cartaOfertaPorTurno = contarTurnos(cartaOfertaTurnoPorConductor)
    const anexoPorTurno = contarTurnos(anexoTurnoPorConductor)

    return {
      totalVehiculos,
      vehiculosDisponibles,
      vehiculosEnUso,
      vehiculosEnTaller,
      vehiculosFueraServicio,
      turnosDisponibles,
      conductoresDisponibles,
      conductoresAsignados,
      totalConductores,
      entregasHoy,
      entregasSemana,
      asignacionesActivas: asignacionesActivas.length,
      unidadesDisponibles,
      entregasCompletadasSemana,
      entregasCanceladasSemana,
      conductoresCartaOferta: asignacionesCartaOferta,
      conductoresAnexo: asignacionesAnexo,
      cartaOfertaD: cartaOfertaPorTurno.D,
      cartaOfertaN: cartaOfertaPorTurno.N,
      cartaOfertaCargo: cartaOfertaPorTurno.C,
      anexoD: anexoPorTurno.D,
      anexoN: anexoPorTurno.N,
      anexoCargo: anexoPorTurno.C,
      // Datos de la semana para filtros
      lunesSemanaStr,
      domingoSemanaStr
    }
  }, [vehiculosData, conductoresData, asignaciones, primerasAsignaciones])

  // ✅ OPTIMIZADO: Carga TODO en paralelo con límites
  const loadAllData = async () => {
    try {
      setLoading(true)
      setError(null)

      const [asignacionesRes, vehiculosRes, conductoresRes, devolucionesRes, recuperosData] = await Promise.all([
        // Asignaciones: TODAS (sin filtro de fecha)
        aplicarFiltroSede(supabase
          .from('asignaciones')
          .select(`
            id, codigo, vehiculo_id, horario, fecha_programada, fecha_inicio, fecha_fin, estado, control_completado, created_at, sede_id, notas, tipo_tarifa,
            vehiculos (patente, marca, modelo, gnc, cobertura),
            asignaciones_conductores (
              id, conductor_id, estado, horario, confirmado, fecha_confirmacion, documento, tipo_tarifa, fecha_inicio, fecha_fin,
              conductores (nombres, apellidos, numero_licencia, categoria_licencia, categoria_licencia_otra, estado_id, drive_contract_folder_url, cochera_propia, contacto_emergencia, telefono_emergencia, parentesco_emergencia, conductores_estados(codigo))
            )
          `))
          .order('fecha_programada', { ascending: false, nullsFirst: false })
          .limit(1000),
        // Vehículos con estado - solo activos (excluir soft-deleted)
        aplicarFiltroSede(supabase
          .from('vehiculos')
          .select('id, estado_id, vehiculos_estados(codigo)')
          .is('deleted_at', null))
          .limit(1000),
        // Conductores con estado - solo activos
        aplicarFiltroSede(supabase
          .from('conductores')
          .select('id, conductores_estados(codigo)'))
          .limit(2000),
        // Devoluciones pendientes y completadas
        aplicarFiltroSede((supabase as any)
          .from('devoluciones')
          .select('id, vehiculo_id, conductor_nombre, programado_por, fecha_programada, fecha_devolucion, estado, observaciones, created_at, programacion_id, sede_id, vehiculos:vehiculo_id(patente, marca, modelo, cobertura), programaciones_onboarding:programacion_id(conductor_nombre, conductor_diurno_id, conductor_diurno_nombre, conductor_nocturno_id, conductor_nocturno_nombre, documento_diurno, documento_nocturno, tipo_documento, modalidad)'))
          .in('estado', ['pendiente', 'completado'])
          .order('fecha_programada', { ascending: true }),
        // Recuperos de vehículo (lista vacía si todavía no se corrió el SQL)
        cargarRecuperos(aplicarFiltroSede),
      ])

      if (asignacionesRes.error) throw asignacionesRes.error

      const programacionesData = await fetchProgramaciones((asignacionesRes.data || []).map((a: any) => a.id))
      const asignacionesConMotivo = buildAsignacionesConMotivo(asignacionesRes.data || [], programacionesData)

      // PRE-RESOLVER conductores de todos los vehículos con devoluciones via query directa
      // (misma lógica que handleConfirmarDevolucion, SIN filtro de sede)
      // Se hace ANTES de construir devolucionesVirtuales para tener el fallback disponible inline
      const allDevVehIds = [...new Set((devolucionesRes?.data || []).map((d: any) => d.vehiculo_id).filter(Boolean))]
      const conductoresPorVehiculo = new Map<string, string>()
      if (allDevVehIds.length > 0) {
        const { data: asigsConductores } = await (supabase as any)
          .from('asignaciones')
          .select('vehiculo_id, asignaciones_conductores(conductor_id, estado, horario, conductores(nombres, apellidos))')
          .in('vehiculo_id', allDevVehIds)
          .in('estado', ['activa', 'activo'])
        if (asigsConductores) {
          for (const asig of asigsConductores) {
            const nombres = (asig.asignaciones_conductores || [])
              .filter((c: any) => c.estado !== 'cancelado' && c.estado !== 'completado' && c.conductores)
              .map((c: any) => `${c.conductores.nombres || ''} ${c.conductores.apellidos || ''}`.trim())
              .filter(Boolean)
            if (nombres.length > 0) conductoresPorVehiculo.set(asig.vehiculo_id, nombres.join(', '))
          }
        }
        // Fallback: asignaciones completadas/finalizadas para vehículos sin resolver
        const vehSinResolver = allDevVehIds.filter((v) => !conductoresPorVehiculo.has(v as string))
        if (vehSinResolver.length > 0) {
          const { data: asigsCompletadas } = await (supabase as any)
            .from('asignaciones')
            .select('vehiculo_id, asignaciones_conductores(conductor_id, estado, conductores(nombres, apellidos))')
            .in('vehiculo_id', vehSinResolver)
            .in('estado', ['completada', 'finalizada'])
            .order('created_at', { ascending: false })
          if (asigsCompletadas) {
            for (const asig of asigsCompletadas) {
              if (conductoresPorVehiculo.has(asig.vehiculo_id)) continue
              const nombres = (asig.asignaciones_conductores || [])
                .filter((c: any) => c.conductores)
                .map((c: any) => `${c.conductores.nombres || ''} ${c.conductores.apellidos || ''}`.trim())
                .filter(Boolean)
              if (nombres.length > 0) conductoresPorVehiculo.set(asig.vehiculo_id, nombres.join(', '))
            }
          }
        }
      }

      // Convertir devoluciones pendientes en filas virtuales
      // Usa conductoresPorVehiculo (ya resuelto arriba) como fallback final
      const devolucionesVirtuales: Asignacion[] = (devolucionesRes?.data || []).map((d: any) => {
        const asigVehiculo = asignacionesConMotivo.find((a: any) => a.vehiculo_id === d.vehiculo_id && a.estado === 'activa')
          || asignacionesConMotivo.filter((a: any) => a.vehiculo_id === d.vehiculo_id && a.estado === 'finalizada').sort((a: any, b: any) => (b.fecha_fin || b.created_at || '').localeCompare(a.fecha_fin || a.created_at || ''))[0]
        const prog = d.programaciones_onboarding
        // Usar modalidad de la programacion origen, no de una asignacion random del vehiculo
        const horarioReal = prog?.modalidad
          ? (prog.modalidad === 'turno' ? 'turno' : 'todo_dia')
          : (asigVehiculo?.horario || 'turno')
        // Resolver conductor con .trim() y fallback a conductoresPorVehiculo (query directa)
        const conductorNombre = d.conductor_nombre?.trim()
          || prog?.conductor_nombre?.trim()
          || prog?.conductor_diurno_nombre?.trim()
          || prog?.conductor_nocturno_nombre?.trim()
          || conductoresPorVehiculo.get(d.vehiculo_id)
          || ''
        const doc = prog?.tipo_documento || prog?.documento_diurno || prog?.documento_nocturno
        // Determinar turno del conductor: comparar conductor_id de la devolucion con diurno/nocturno de la programacion
        let turnoConductor: string = horarioReal === 'todo_dia' ? 'todo_dia' : 'diurno'
        if (prog?.modalidad === 'turno' && d.conductor_id) {
          if (d.conductor_id === prog.conductor_nocturno_id) {
            turnoConductor = 'nocturno'
          } else {
            turnoConductor = 'diurno'
          }
        }
        return {
          id: d.id,
          codigo: '',
          vehiculo_id: d.vehiculo_id,
          conductor_id: '',
          fecha_programada: d.fecha_programada,
          fecha_inicio: d.fecha_devolucion || '',
          fecha_fin: d.fecha_devolucion || null,
          modalidad: '',
          horario: horarioReal,
          estado: d.estado === 'completado' ? 'finalizada' : 'programado',
          notas: d.observaciones,
          created_at: d.created_at,
          created_by: null,
          motivo: 'devolucion_vehiculo',
          vehiculos: d.vehiculos || undefined,
          asignaciones_conductores: [{ id: d.id, conductor_id: d.conductor_id || '', estado: 'asignado', horario: turnoConductor, documento: doc ? (doc === 'carta_oferta' ? 'CARTA_OFERTA' : doc === 'anexo' ? 'ANEXO' : doc?.toUpperCase()) : 'NA' }],
          esDevolucion: true,
          devolucionId: d.id,
          _conductorNombre: conductorNombre,
          _programadoPor: d.programado_por,
          motivoDetalle: { observaciones: d.observaciones, programadoPor: d.programado_por },
          sede_id: d.sede_id || '',
        }
      })

      setAsignaciones([...asignacionesConMotivo, ...devolucionesVirtuales, ...recuperosData.map(recuperoComoFila)])

      // Procesar vehículos
      if (vehiculosRes.data) {
        setVehiculosData(vehiculosRes.data.map((v: any) => ({
          id: v.id,
          estado_id: v.estado_id,
          estadoCodigo: v.vehiculos_estados?.codigo
        })))
      }

      // Procesar conductores
      if (conductoresRes.data) {
        setConductoresData(conductoresRes.data.map((c: any) => ({
          id: c.id,
          estadoCodigo: c.conductores_estados?.codigo
        })))
      }
    } catch (err: any) {
      setError(err.message || 'Error al cargar los datos')
    } finally {
      setLoading(false)
    }
  }

  const loadAsignaciones = async () => {
    try {
      setLoading(true)
      setError(null)

      const [asigRes, devRes, recuperosData] = await Promise.all([
        aplicarFiltroSede(supabase
          .from('asignaciones')
          .select(`
            id, codigo, vehiculo_id, horario, fecha_programada, fecha_inicio, fecha_fin, estado, control_completado, created_at, sede_id, notas, tipo_tarifa,
            vehiculos (patente, marca, modelo, gnc, cobertura),
            asignaciones_conductores (
              id, conductor_id, estado, horario, confirmado, fecha_confirmacion, documento, tipo_tarifa, fecha_inicio, fecha_fin,
              conductores (nombres, apellidos, numero_licencia, categoria_licencia, categoria_licencia_otra, estado_id, drive_contract_folder_url, cochera_propia, contacto_emergencia, telefono_emergencia, parentesco_emergencia, conductores_estados(codigo))
            )
          `))
          .order('created_at', { ascending: false })
          .limit(1000),
        aplicarFiltroSede((supabase as any)
          .from('devoluciones')
          .select('id, vehiculo_id, conductor_nombre, programado_por, fecha_programada, fecha_devolucion, estado, observaciones, created_at, programacion_id, sede_id, vehiculos:vehiculo_id(patente, marca, modelo, cobertura), programaciones_onboarding:programacion_id(conductor_nombre, conductor_diurno_id, conductor_diurno_nombre, conductor_nocturno_id, conductor_nocturno_nombre, documento_diurno, documento_nocturno, tipo_documento, modalidad)'))
          .in('estado', ['pendiente', 'completado'])
          .order('fecha_programada', { ascending: true }),
        // Recuperos de vehículo (lista vacía si todavía no se corrió el SQL)
        cargarRecuperos(aplicarFiltroSede),
      ])

      if (asigRes.error) throw asigRes.error

      const progData = await fetchProgramaciones((asigRes.data || []).map((a: any) => a.id))
      const asignacionesConMotivo = buildAsignacionesConMotivo(asigRes.data || [], progData)

      // Resolver conductores de devoluciones: query directa a la BD (igual que handleConfirmarDevolucion)
      // Buscar conductores para TODOS los vehículos con devoluciones (no solo los sin nombre)
      // para tener siempre el fallback disponible
      const devsData = devRes?.data || []
      const vehIdsDev = [...new Set(devsData.map((d: any) => d.vehiculo_id).filter(Boolean))]
      const conductoresPorVeh = new Map<string, string>()
      if (vehIdsDev.length > 0) {
        // Buscar primero en asignaciones activas
        const { data: asigsCond } = await (supabase as any)
          .from('asignaciones')
          .select('vehiculo_id, asignaciones_conductores(conductor_id, estado, conductores(nombres, apellidos))')
          .in('vehiculo_id', vehIdsDev)
          .in('estado', ['activa', 'activo'])
        if (asigsCond) {
          for (const asig of asigsCond) {
            if (conductoresPorVeh.has(asig.vehiculo_id)) continue
            const nombres = (asig.asignaciones_conductores || [])
              .filter((c: any) => c.estado !== 'cancelado' && c.conductores)
              .map((c: any) => `${c.conductores.nombres || ''} ${c.conductores.apellidos || ''}`.trim())
              .filter(Boolean)
            if (nombres.length > 0) conductoresPorVeh.set(asig.vehiculo_id, nombres.join(', '))
          }
        }

        // Fallback: para los vehículos que no se resolvieron, buscar en la asignación más reciente (completada/finalizada)
        const vehSinResolver = vehIdsDev.filter((v) => !conductoresPorVeh.has(v as string))
        if (vehSinResolver.length > 0) {
          const { data: asigsCompletadas } = await (supabase as any)
            .from('asignaciones')
            .select('vehiculo_id, asignaciones_conductores(conductor_id, estado, conductores(nombres, apellidos))')
            .in('vehiculo_id', vehSinResolver)
            .in('estado', ['completada', 'finalizada'])
            .order('created_at', { ascending: false })
          if (asigsCompletadas) {
            for (const asig of asigsCompletadas) {
              if (conductoresPorVeh.has(asig.vehiculo_id)) continue
              const nombres = (asig.asignaciones_conductores || [])
                .filter((c: any) => c.conductores)
                .map((c: any) => `${c.conductores.nombres || ''} ${c.conductores.apellidos || ''}`.trim())
                .filter(Boolean)
              if (nombres.length > 0) conductoresPorVeh.set(asig.vehiculo_id, nombres.join(', '))
            }
          }
        }
      }

      const devolucionesVirtuales: Asignacion[] = devsData.map((d: any) => {
        const prog = d.programaciones_onboarding
        const condNombre = d.conductor_nombre?.trim()
          || prog?.conductor_nombre?.trim()
          || prog?.conductor_diurno_nombre?.trim()
          || prog?.conductor_nocturno_nombre?.trim()
          || conductoresPorVeh.get(d.vehiculo_id)
          || ''
        const doc = prog?.tipo_documento || prog?.documento_diurno || prog?.documento_nocturno
        // Resolver horario real: usar modalidad de programacion origen, fallback a asignacion del vehiculo
        const asigVeh = asignacionesConMotivo.find((a: any) => a.vehiculo_id === d.vehiculo_id && a.estado === 'activa')
          || asignacionesConMotivo.filter((a: any) => a.vehiculo_id === d.vehiculo_id && a.estado === 'finalizada').sort((a: any, b: any) => (b.fecha_fin || b.created_at || '').localeCompare(a.fecha_fin || a.created_at || ''))[0]
        const horarioReal = prog?.modalidad
          ? (prog.modalidad === 'turno' ? 'turno' : 'todo_dia')
          : (asigVeh?.horario || 'turno')
        // Determinar turno del conductor
        let turnoCond: string = horarioReal === 'todo_dia' ? 'todo_dia' : 'diurno'
        if (prog?.modalidad === 'turno' && d.conductor_id) {
          turnoCond = d.conductor_id === prog.conductor_nocturno_id ? 'nocturno' : 'diurno'
        }
        return {
          id: d.id, codigo: '', vehiculo_id: d.vehiculo_id, conductor_id: '', fecha_programada: d.fecha_programada,
          fecha_inicio: d.fecha_devolucion || '', fecha_fin: d.fecha_devolucion || null, modalidad: '', horario: horarioReal, estado: d.estado === 'completado' ? 'finalizada' : 'programado',
          notas: d.observaciones, created_at: d.created_at, created_by: null, motivo: 'devolucion_vehiculo',
          vehiculos: d.vehiculos || undefined,
          asignaciones_conductores: [{ id: d.id, conductor_id: d.conductor_id || '', estado: 'asignado', horario: turnoCond, documento: doc ? (doc === 'carta_oferta' ? 'CARTA_OFERTA' : doc === 'anexo' ? 'ANEXO' : doc?.toUpperCase()) : 'NA' }],
          esDevolucion: true, devolucionId: d.id, _conductorNombre: condNombre, _programadoPor: d.programado_por,
          motivoDetalle: { observaciones: d.observaciones, programadoPor: d.programado_por },
          sede_id: d.sede_id || '',
        }
      })

      setAsignaciones([...asignacionesConMotivo, ...devolucionesVirtuales, ...recuperosData.map(recuperoComoFila)])
    } catch (err: any) {
      setError(err.message || 'Error al cargar las asignaciones')
    } finally {
      setLoading(false)
    }
  }

  // ✅ OPTIMIZADO: Carga unificada en paralelo (recarga al cambiar sede)
  useEffect(() => {
    loadAllData()
  }, [sedeActualId])

  // Capitán (guía responsable) de cada vehículo de las asignaciones cargadas.
  // Consulta aparte: si la columna guia_responsable no existe en la base, la tabla sigue andando.
  useEffect(() => {
    const idsVehiculos = [...new Set(asignaciones.map(a => a.vehiculo_id).filter(Boolean))] as string[]
    if (idsVehiculos.length === 0) {
      setCapitanPorVehiculo(new Map())
      return
    }
    let cancelado = false
    const cargarCapitanes = async () => {
      try {
        const resultado = new Map<string, string>()
        for (let i = 0; i < idsVehiculos.length; i += 300) {
          const { data, error } = await (supabase.from('vehiculos') as any)
            .select('id, guia_responsable')
            .in('id', idsVehiculos.slice(i, i + 300))
          if (error) throw error
          for (const v of (data || []) as { id: string; guia_responsable: string | null }[]) {
            if (v.guia_responsable) resultado.set(v.id, v.guia_responsable)
          }
        }
        if (!cancelado) setCapitanPorVehiculo(resultado)
      } catch (err) {
        console.error('No se pudo cargar el capitán de los vehículos:', err)
      }
      // Capitán de los conductores asignados (para los autos sin capitán)
      try {
        const idsConductores = [...new Set(asignaciones.flatMap(a =>
          (a.asignaciones_conductores || []).map(c => c.conductor_id)).filter(Boolean))] as string[]
        const porConductor = new Map<string, string>()
        for (let i = 0; i < idsConductores.length; i += 300) {
          const { data, error } = await (supabase.from('conductores') as any)
            .select('id, guia')
            .in('id', idsConductores.slice(i, i + 300))
          if (error) throw error
          for (const c of (data || []) as { id: string; guia: string | null }[]) {
            if (c.guia?.trim()) porConductor.set(c.id, c.guia.trim())
          }
        }
        if (!cancelado) setCapitanPorConductor(porConductor)
      } catch (err) {
        console.error('No se pudo cargar el capitán de los conductores:', err)
      }
    }
    cargarCapitanes()
    return () => {
      cancelado = true
    }
  }, [asignaciones])

  // Cuentas Cabify / DiDi: de la programación que originó cada asignación. Si el turno
  // lo ocupa un lead, el dato vive en el lead (leads.cuenta_cabify / cuenta_didi).
  // Consulta aparte: si faltan columnas en la base, la tabla sigue andando sin el dato.
  useEffect(() => {
    const ids = [...new Set(asignaciones.filter(a => !(a as any).esDevolucion).map(a => a.id).filter(Boolean))]
    if (ids.length === 0) {
      setCuentasPorAsignacion(new Map())
      return
    }
    let cancelado = false
    const cargarCuentas = async () => {
      try {
        const progs: any[] = []
        for (let i = 0; i < ids.length; i += LOTE_PROGRAMACIONES) {
          const { data, error } = await (supabase as any)
            .from('programaciones_onboarding')
            .select('asignacion_id, modalidad, estado_cabify_diurno, estado_cabify_nocturno, estado_didi_diurno, estado_didi_nocturno, lead_diurno_id, lead_nocturno_id, lead_cargo_id')
            .in('asignacion_id', ids.slice(i, i + LOTE_PROGRAMACIONES))
          if (error) throw error
          progs.push(...(data || []))
        }
        const idsLeads = [...new Set(progs.flatMap(p => [p.lead_diurno_id, p.lead_nocturno_id, p.lead_cargo_id]).filter(Boolean))] as string[]
        const cuentasLead = new Map<string, { cuenta_cabify: string | null; cuenta_didi: string | null }>()
        for (let i = 0; i < idsLeads.length; i += LOTE_PROGRAMACIONES) {
          const { data, error } = await (supabase as any)
            .from('leads')
            .select('id, cuenta_cabify, cuenta_didi')
            .in('id', idsLeads.slice(i, i + LOTE_PROGRAMACIONES))
          if (error) throw error
          for (const l of data || []) cuentasLead.set(l.id, { cuenta_cabify: l.cuenta_cabify, cuenta_didi: l.cuenta_didi })
        }
        const resolver = (leadId: string | null, cabify: string | null, didi: string | null): CuentasTurno => {
          const lead = leadId ? cuentasLead.get(leadId) : undefined
          return lead
            ? { cabify: codigoCuentaApp(lead.cuenta_cabify), didi: codigoCuentaApp(lead.cuenta_didi) }
            : { cabify: codigoCuentaApp(cabify), didi: codigoCuentaApp(didi) }
        }
        const resultado = new Map<string, CuentasAsignacion>()
        for (const p of progs) {
          if (!p.asignacion_id) continue
          const esTurno = p.modalidad === 'turno'
          resultado.set(p.asignacion_id, {
            diurno: resolver(esTurno ? p.lead_diurno_id : p.lead_cargo_id, p.estado_cabify_diurno, p.estado_didi_diurno),
            nocturno: resolver(p.lead_nocturno_id, p.estado_cabify_nocturno, p.estado_didi_nocturno),
          })
        }
        if (!cancelado) setCuentasPorAsignacion(resultado)
      } catch (err) {
        console.error('No se pudieron cargar las cuentas Cabify / DiDi:', err)
      }
    }
    cargarCuentas()
    return () => {
      cancelado = true
    }
  }, [asignaciones])

  // Escape cierra el modal que esta al frente, uno por vez (LIFO).
  //
  // El handler global de App.tsx no alcanza para este modulo: busca el overlay
  // mas alto del DOM y le hace click(), pero los overlays de aca no tienen
  // onClick (a proposito: son formularios, no queremos que un click afuera
  // descarte lo cargado). Ademas el historial de conductores usa la clase
  // `asig-hist-overlay`, que ni siquiera entra en el filtro de App.
  //
  // El orden de la lista es el orden de apilado real: el historial de
  // conductores se abre DESDE el modal de detalle, asi que tiene que cerrarse
  // primero y dejar el detalle abierto.
  useEffect(() => {
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Si hay un SweetAlert2 abierto, es el que esta al frente: lo maneja Alerta.
      if (document.querySelector('.tsh-alerta-overlay')) return

      const pila: Array<[boolean, () => void]> = [
        [showHistorialCond, () => setShowHistorialCond(false)],
        [showControlModal && !controlSaving, () => setShowControlModal(false)],
        [showConfirmModal, () => setShowConfirmModal(false)],
        [showCancelModal, () => setShowCancelModal(false)],
        [showRegularizarModal, () => setShowRegularizarModal(false)],
        [showViewModal, () => setShowViewModal(false)],
      ]
      const alFrente = pila.find(([abierto]) => abierto)
      if (alFrente) alFrente[1]()
    }
    document.addEventListener('keydown', onEscape)
    return () => document.removeEventListener('keydown', onEscape)
  }, [showHistorialCond, showControlModal, controlSaving, showConfirmModal, showCancelModal, showRegularizarModal, showViewModal])

  /**
   * La asignacion tiene algun conductor SIN carpeta de contratos en Drive o
   * SIN el documento de su programacion (ver `conductorSinDocumento`).
   *
   * Es la misma condicion que muestra la alerta roja en el detalle: el
   * documento no llego a generarse y la programacion hay que rehacerla.
   *
   * Tres recortes, a proposito:
   *  - Documento 'NA' / 'N/A': no se espera carpeta, no se marca.
   *  - Asignaciones canceladas: ya no hay nada que regenerar.
   *  - Alcanza con que UNO de los dos turnos no tenga carpeta: la entrega no
   *    se puede hacer a medias.
   */
  const asignacionSinCarpeta = (a: any): boolean => {
    if (!a || a.estado === 'cancelada' || noGeneraDocumento(a)) return false
    const ocupantes = a.asignaciones_conductores || []
    return ocupantes.some((ac: any) => {
      if (!ac?.conductor_id) return false
      if (ac.documento === 'NA' || ac.documento === 'N/A') return false
      return !(ac.conductores as any)?.drive_contract_folder_url || conductorSinDocumento(a, ac.conductor_id)
    })
  }

  /**
   * Vuelve a generar el documento (carta oferta / anexo) de UN conductor cuya
   * generación falló al enviar la programación a entrega. Usa los mismos datos
   * de la programación que dio origen a la asignación y el mismo endpoint que
   * Programación, así que el documento sale igual que si no hubiera fallado.
   */
  const regenerarDocumento = async (asig: any, conductorId: string) => {
    const { data: prog, error: progError } = await (supabase.from('programaciones_onboarding') as any)
      .select('id, modalidad, conductor_id, conductor_diurno_id, conductor_nocturno_id, tipo_documento, documento_diurno, documento_nocturno, tipo_tarifa, tipo_tarifa_diurno, tipo_tarifa_nocturno, tipo_asignacion, tipo_asignacion_diurno, tipo_asignacion_nocturno, vehiculo_entregar_id, vehiculo_cambio_id, sede_id, propietario')
      .eq('asignacion_id', asig.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (progError || !prog) {
      Alerta.fire('Sin programación', 'No se encontró la programación de esta asignación, no se puede generar el documento desde acá.', 'warning')
      return
    }

    const slot: 'cargo' | 'diurno' | 'nocturno' | null =
      prog.modalidad === 'a_cargo' && prog.conductor_id === conductorId ? 'cargo'
        : prog.conductor_diurno_id === conductorId ? 'diurno'
          : prog.conductor_nocturno_id === conductorId ? 'nocturno'
            : null
    const documento = slot === 'cargo' ? prog.tipo_documento : slot === 'diurno' ? prog.documento_diurno : slot === 'nocturno' ? prog.documento_nocturno : null
    if (!slot || !documento || documento === 'na') {
      Alerta.fire('No corresponde', 'Según la programación, este conductor no lleva documento o ya no forma parte de ella.', 'warning')
      return
    }

    if (esBarilocheTurno(prog.sede_id || asig.sede_id, prog.modalidad)) {
      Alerta.fire('No corresponde', 'En Bariloche no se generan documentos para la modalidad turno.', 'info')
      return
    }

    // Mismas validaciones que Programación antes de generar: sin esto el
    // documento puede salir con campos en blanco o sin importe.
    const tarifaSlot = (slot === 'cargo' ? prog.tipo_tarifa
      : slot === 'diurno' ? (prog.tipo_tarifa_diurno || prog.tipo_tarifa)
        : (prog.tipo_tarifa_nocturno || prog.tipo_tarifa)) || 'antigua'
    const etiquetaSlot = slot === 'cargo' ? 'Conductor' : slot === 'diurno' ? 'Conductor Diurno' : 'Conductor Nocturno'
    const vehiculoDocumentoId = prog.vehiculo_entregar_id || asig.vehiculo_id

    Alerta.fire({
      title: 'Validando datos',
      allowOutsideClick: false,
      allowEscapeKey: false,
      showConfirmButton: false,
      didOpen: () => { Alerta.showLoading() },
    })
    const validacion = await validarDatosDocumento({
      vehiculoId: vehiculoDocumentoId,
      usaTarifaNueva: tarifaSlot === 'nueva',
      conductores: [{ id: conductorId, label: etiquetaSlot }],
    })
    if (validacion.camposFaltantes.length > 0) {
      await avisarDatosIncompletos(
        validacion.camposFaltantes,
        'generar el documento',
        'Complete estos datos en el módulo correspondiente (Vehículos o Conductores) y vuelva a intentar.',
      )
      return
    }
    const tarifasFaltantes = await validarTarifasDocumento(
      [{ modalidad: slot, tarifa: tarifaSlot, label: etiquetaSlot }],
      validacion.vehiculoTieneGnc,
    )
    if (tarifasFaltantes.length > 0) {
      await avisarTarifasFaltantes(
        tarifasFaltantes,
        'generar el documento',
        'Cargue el importe en Facturación → Conceptos y vuelva a intentar.',
      )
      return
    }

    // Solo el turno de este conductor: el compañero (si tiene su documento) no se duplica.
    const params: ContractGenerationRequest = {
      conductor_id: slot === 'cargo' ? conductorId : null,
      conductor_diurno_id: slot === 'diurno' ? conductorId : null,
      conductor_nocturno_id: slot === 'nocturno' ? conductorId : null,
      vehiculo_id: vehiculoDocumentoId,
      tipo_documento: slot === 'cargo' ? documento : null,
      documento_diurno: slot === 'diurno' ? documento : null,
      documento_nocturno: slot === 'nocturno' ? documento : null,
      tipo_tarifa: slot === 'cargo' ? tarifaSlot : null,
      tipo_tarifa_diurno: slot === 'diurno' ? tarifaSlot : null,
      tipo_tarifa_nocturno: slot === 'nocturno' ? tarifaSlot : null,
      tipo_asignacion: prog.tipo_asignacion || null,
      tipo_asignacion_diurno: prog.tipo_asignacion_diurno || prog.tipo_asignacion || null,
      tipo_asignacion_nocturno: prog.tipo_asignacion_nocturno || prog.tipo_asignacion || null,
      vehiculo_devuelto_id: prog.vehiculo_cambio_id || null,
      modalidad: slot === 'cargo' ? 'a_cargo' : 'turno',
      sede_id: prog.sede_id || asig.sede_id || sedeActualId || null,
      programacion_id: prog.id,
      propietario: prog.propietario || null,
      created_by: profile?.id || null,
      created_by_name: profile?.full_name || 'Sistema',
    }

    // Cerrar o recargar a mitad de camino deja el documento a medio armar en Drive.
    const avisarAntesDeSalir = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', avisarAntesDeSalir)
    Alerta.fire({
      title: 'Generando documento',
      html: '<b>No cierre la ventana</b>, se está generando el documento.<br><span style="font-size:13px;color:#6B7280">Puede tardar hasta un minuto.</span>',
      allowOutsideClick: false,
      allowEscapeKey: false,
      showConfirmButton: false,
      didOpen: () => { Alerta.showLoading() },
    })

    let resultado: Awaited<ReturnType<typeof generateContracts>>
    try {
      resultado = await generateContracts(params)
    } finally {
      window.removeEventListener('beforeunload', avisarAntesDeSalir)
    }

    const doc = resultado.documents.find(d => d.conductor_id === conductorId)
    if (!resultado.success || !doc) {
      showError('No se pudo generar el documento', resultado.error || 'El servidor no devolvió el documento. Intentá de nuevo en unos minutos.')
      return
    }

    // Se refleja en el modal abierto sin esperar la recarga del listado.
    setViewDriveUrls(prev => ({ ...prev, [conductorId]: doc.folderUrl }))
    setViewAsignacion(prev => prev && prev.id === asig.id ? {
      ...prev,
      _conductoresConDocumento: [...((prev as any)._conductoresConDocumento || []), conductorId],
    } as any : prev)
    loadAsignaciones()

    Alerta.fire({
      icon: 'success',
      title: 'Documento generado',
      html: `<a href="${doc.folderUrl}" target="_blank" rel="noopener">Ver carpeta en Drive</a>`,
      confirmButtonText: 'Entendido',
    })
  }

  // Cargar drive_contract_folder_url (carpeta de contratos) directo de conductores
  // cuando se abre el modal de detalle de la asignación
  useEffect(() => {
    if (!showViewModal || !viewAsignacion) {
      setViewDriveUrls({})
      return
    }
    const conductorIds = (viewAsignacion.asignaciones_conductores || [])
      .map(ac => ac.conductor_id)
      .filter(Boolean)
    if (conductorIds.length === 0) return
    supabase
      .from('conductores')
      .select('id, drive_contract_folder_url')
      .in('id', conductorIds)
      .then(({ data }) => {
        if (data) {
          const urls: Record<string, string> = {}
          for (const c of data as any[]) {
            if (c.drive_contract_folder_url) urls[c.id] = c.drive_contract_folder_url
          }
          setViewDriveUrls(urls)
        }
      })
  }, [showViewModal, viewAsignacion])

  // Datos para el chip de Tarifa del modal de detalle: conceptos de alquiler e
  // historial de GNC del vehiculo. Se piden al abrir el modal (no en el listado,
  // que trae hasta 1000 filas). Ante cualquier error el chip cae a su etiqueta
  // generica, sin romper el modal.
  useEffect(() => {
    if (!showViewModal || !viewAsignacion) return
    let cancelado = false

    if (Object.keys(conceptosTarifa).length === 0) {
      cargarConceptosTarifa().then((m) => { if (!cancelado) setConceptosTarifa(m) })
    }

    const vehiculoId = viewAsignacion.vehiculo_id
    if (!vehiculoId) {
      setGncHistorialView(new Map())
    } else {
      ;(supabase.from('vehiculos_gnc_historial') as any)
        .select('vehiculo_id, accion, fecha')
        .eq('vehiculo_id', vehiculoId)
        .order('fecha', { ascending: false })
        .then(({ data }: { data: GncHistorialEntry[] | null }) => {
          if (!cancelado) setGncHistorialView(armarMapaGncHistorial(data))
        })
    }

    return () => { cancelado = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showViewModal, viewAsignacion?.id])

  // Etiqueta del chip de Tarifa de un conductor dentro de la asignacion abierta.
  // Devuelve el periodo y el monto semanal del concepto que le corresponde
  // ("OCT-26 ($ 349.000)"), o la etiqueta generica si el concepto no esta cargado.
  const getTarifaConductor = (ac: any) => {
    const tarifa = (ac?.tipo_tarifa || viewAsignacion?.tipo_tarifa || 'antigua') as 'antigua' | 'nueva'
    const modalidad: ModalidadTarifa =
      ac?.horario === 'todo_dia' ? 'cargo' : ac?.horario === 'nocturno' ? 'nocturno' : 'diurno'
    const modalidadGnc =
      modalidad === 'cargo' ? 'CARGO' : modalidad === 'nocturno' ? 'TURNO_NOCTURNO' : 'TURNO_DIURNO'

    // Fecha de referencia: si el conductor (o la asignacion) ya termino, se evalua
    // el GNC a esa fecha; si sigue activa, a hoy.
    const fechaCruda = ac?.fecha_fin || viewAsignacion?.fecha_fin || null
    const fechaRef = fechaCruda
      ? (fechaISOART(fechaCruda) || String(fechaCruda).slice(0, 10))
      : getTodayDateString()

    const tieneGnc = tieneGncEnFecha(
      viewAsignacion?.vehiculo_id || '',
      fechaRef,
      modalidadGnc,
      gncHistorialView,
      viewAsignacion?.vehiculos?.gnc === true,
    )

    return {
      tarifa,
      texto: getEtiquetaTarifa(conceptosTarifa, modalidad, tieneGnc, tarifa),
      titulo: `${tarifa === 'nueva' ? 'Tarifa Nueva' : 'Tarifa Antigua'} · ${tieneGnc ? 'con GNC' : 'sin GNC'} · precio vigente`,
    }
  }

  // Programacion de entregas movida a /onboarding/programacion-v2

  // Filtrar solo por stat cards - los filtros de columna los maneja DataTable automáticamente
  // IMPORTANTE: Los filtros deben coincidir EXACTAMENTE con lo que cuentan los stats
  const filteredAsignaciones = useMemo(() => {
    let result = asignaciones

    // Usar los rangos de semana calculados en calculatedStats
    const { lunesSemanaStr, domingoSemanaStr } = calculatedStats
    
    // Calcular hoy para filtro de entregas programadas hoy
    const hoy = new Date()
    const hoyStr = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`

    // Filtro por stat card activa
    switch (activeStatCard) {
      case 'programadas':
        // Programadas ESTA SEMANA (lunes a domingo)
        result = result.filter(a => {
          if (a.estado !== 'programado' || !a.fecha_programada) return false
          const fechaLocal = getLocalDateStr(a.fecha_programada)
          return fechaLocal >= lunesSemanaStr && fechaLocal <= domingoSemanaStr
        })
        break
      case 'activas':
        result = result.filter(a => a.estado === 'activa')
        break
      case 'completadas':
        // Completadas ESTA SEMANA (lunes a domingo) - entregas activadas/confirmadas
        result = result.filter(a => {
          if ((a.estado !== 'activa' && a.estado !== 'finalizada') || !a.fecha_inicio) return false
          const fechaEntregaLocal = getLocalDateStr(a.fecha_inicio)
          return fechaEntregaLocal >= lunesSemanaStr && fechaEntregaLocal <= domingoSemanaStr
        })
        break
      case 'canceladas':
        // Canceladas ESTA SEMANA (lunes a domingo)
        result = result.filter(a => {
          if (a.estado !== 'cancelada') return false
          const fechaRef = a.fecha_fin || a.created_at
          if (!fechaRef) return false
          const fechaCancelacionLocal = getLocalDateStr(fechaRef)
          return fechaCancelacionLocal >= lunesSemanaStr && fechaCancelacionLocal <= domingoSemanaStr
        })
        break
      case 'cartaOferta':
        // Carta Oferta ESTA SEMANA (lunes a domingo)
        result = result.filter(a => {
          if (a.estado !== 'activa' && a.estado !== 'programado') return false
          if (!a.asignaciones_conductores?.some(c => c.documento === 'CARTA_OFERTA')) return false
          const fechaRef = a.fecha_inicio || a.fecha_programada
          if (!fechaRef) return false
          const fechaLocal = getLocalDateStr(fechaRef)
          return fechaLocal >= lunesSemanaStr && fechaLocal <= domingoSemanaStr
        })
        break
      case 'anexo':
        // Anexo ESTA SEMANA (lunes a domingo)
        result = result.filter(a => {
          if (a.estado !== 'activa' && a.estado !== 'programado') return false
          if (!a.asignaciones_conductores?.some(c => c.documento === 'ANEXO')) return false
          const fechaRef = a.fecha_inicio || a.fecha_programada
          if (!fechaRef) return false
          const fechaLocal = getLocalDateStr(fechaRef)
          return fechaLocal >= lunesSemanaStr && fechaLocal <= domingoSemanaStr
        })
        break
      case 'entregasHoy':
        // Entregas programadas para HOY
        result = result.filter(a => {
          if (a.estado !== 'programado' || !a.fecha_programada) return false
          const fecha = a.fecha_programada.split('T')[0]
          return fecha === hoyStr
        })
        break
    }

    // Ordenar siempre por fecha de cita (fecha_programada) descendente: más reciente primero
    // Los registros sin fecha quedan al final
    return result.sort((a, b) => {
      const fechaA = a.fecha_programada ? new Date(a.fecha_programada).getTime() : 0
      const fechaB = b.fecha_programada ? new Date(b.fecha_programada).getTime() : 0
      return fechaB - fechaA
    })
  }, [asignaciones, activeStatCard])

  // Procesar asignaciones - UNA fila por asignación (solo asignaciones reales)
  const expandedAsignaciones = useMemo<ExpandedAsignacion[]>(() => {
    // Procesar todas las asignaciones filtradas
    const asignacionesProcesadas = filteredAsignaciones.map((asignacion): ExpandedAsignacion => {
      // Recupero: los conductores vienen guardados en el recupero
      if ((asignacion as any).esRecupero) {
        // Los conductores que tenían el auto al programarlo (foto del recupero): se
        // muestran por turno, igual que una asignación, con su Cabify / DiDi.
        const conds = asignacion.asignaciones_conductores || []
        const persona = (horario: string) => {
          const c = conds.find(x => x.horario === horario)
          if (!c) return null
          return {
            id: c.conductor_id,
            nombre: `${c.conductores?.nombres || ''} ${c.conductores?.apellidos || ''}`.trim() || 'Sin datos',
            confirmado: false,
            cancelado: false,
          }
        }
        return {
          ...asignacion,
          esRecupero: true,
          recuperoId: (asignacion as any).recuperoId,
          conductoresTurno: asignacion.horario === 'turno'
            ? { diurno: persona('diurno'), nocturno: persona('nocturno') }
            : null,
          conductorCargo: asignacion.horario === 'turno'
            ? null
            : persona('todo_dia') || {
              id: '',
              nombre: (asignacion as any)._conductorNombre || 'Sin conductor',
              confirmado: false,
              cancelado: false,
            },
        }
      }
      // Devoluciones: crear fila virtual - buscar conductor de la asignación activa del vehículo
      if ((asignacion as any).esDevolucion) {
        // Resolver nombre con múltiples niveles de fallback:
        // 1) Campo _conductorNombre (resuelto en loadAllData/loadAsignaciones)
        // 2) Conductores activos/asignados del mismo vehículo en otras filas
        // 3) Conductores completados del mismo vehículo (asignación ya finalizada)
        // 4) Cualquier conductor del mismo vehículo (incluyendo cancelados, último recurso)
        // 5) Nombre de la programación asociada (conductor_diurno/nocturno/cargo)
        let nombre = (asignacion as any)._conductorNombre || ''
        if (!nombre) {
          // Nivel 2: buscar conductores activos/asignados del mismo vehículo
          for (const otra of filteredAsignaciones) {
            if ((otra as any).esDevolucion) continue
            if (otra.vehiculo_id !== asignacion.vehiculo_id) continue
            const conds = otra.asignaciones_conductores || []
            for (const c of conds) {
              const cd = (c as any).conductores
              if (cd && c.estado !== 'completado' && c.estado !== 'cancelado') {
                nombre = `${cd.nombres || ''} ${cd.apellidos || ''}`.trim()
                break
              }
            }
            if (nombre) break
          }
        }
        if (!nombre) {
          // Nivel 3: buscar en conductores completados (no cancelados)
          for (const otra of filteredAsignaciones) {
            if ((otra as any).esDevolucion) continue
            if (otra.vehiculo_id !== asignacion.vehiculo_id) continue
            const conds = otra.asignaciones_conductores || []
            for (const c of conds) {
              const cd = (c as any).conductores
              if (cd && c.estado !== 'cancelado') {
                nombre = `${cd.nombres || ''} ${cd.apellidos || ''}`.trim()
                break
              }
            }
            if (nombre) break
          }
        }
        if (!nombre) {
          // Nivel 4: cualquier conductor del mismo vehículo (incluyendo cancelados)
          for (const otra of filteredAsignaciones) {
            if ((otra as any).esDevolucion) continue
            if (otra.vehiculo_id !== asignacion.vehiculo_id) continue
            const conds = otra.asignaciones_conductores || []
            for (const c of conds) {
              const cd = (c as any).conductores
              if (cd) {
                nombre = `${cd.nombres || ''} ${cd.apellidos || ''}`.trim()
                break
              }
            }
            if (nombre) break
          }
        }
        if (!nombre) {
          // Nivel 5: buscar en otras devoluciones completadas del mismo vehículo que sí tengan nombre
          for (const otra of filteredAsignaciones) {
            if (!(otra as any).esDevolucion) continue
            if (otra.id === asignacion.id) continue
            if (otra.vehiculo_id !== asignacion.vehiculo_id) continue
            const otroNombre = (otra as any)._conductorNombre || ''
            if (otroNombre) {
              nombre = otroNombre
              break
            }
          }
        }
        return {
          ...asignacion,
          esDevolucion: true,
          devolucionId: (asignacion as any).devolucionId,
          conductoresTurno: null,
          conductorCargo: {
            id: '',
            nombre: nombre || 'Sin conductor',
            confirmado: false,
            cancelado: false,
          },
        }
      }

      const conductores = asignacion.asignaciones_conductores || []
      const esAsignacionFinalizada = asignacion.estado === 'finalizada' || asignacion.estado === 'completada' || asignacion.estado === 'cancelada'
      
      // Para modalidad TURNO: extraer conductor diurno y nocturno
      // IMPORTANTE: Para trazabilidad, mostramos TODOS los conductores (incluidos cancelados)
      // pero marcamos los cancelados para mostrarlos diferente en la UI
      if (asignacion.horario === 'turno') {
        const conductoresDiurno = conductores.filter(ac => ac.horario === 'diurno')
        const conductoresNocturno = conductores.filter(ac => ac.horario === 'nocturno')
        
        // Buscar conductor activo/asignado. Si no hay:
        // - Finalizada: mostrar último del historial (trazabilidad)
        // - Activa: mostrar Vacante (null) — conductor completado/dado de baja = ya no está
        // - Programada: mostrar cancelado tachado (para ver que se cayó antes de entregar)
        const esActiva = asignacion.estado === 'activa' || asignacion.estado === 'activo'
        const diurnoActivo = conductoresDiurno.find(ac => ac.estado !== 'completado' && ac.estado !== 'finalizado' && ac.estado !== 'cancelado')
        const diurno = diurnoActivo || (esAsignacionFinalizada
          ? ultimoConductorPorFecha(conductoresDiurno)
          : esActiva ? null : conductoresDiurno.find(ac => ac.estado === 'cancelado') || null)

        const nocturnoActivo = conductoresNocturno.find(ac => ac.estado !== 'completado' && ac.estado !== 'finalizado' && ac.estado !== 'cancelado')
        const nocturno = nocturnoActivo || (esAsignacionFinalizada
          ? ultimoConductorPorFecha(conductoresNocturno)
          : esActiva ? null : conductoresNocturno.find(ac => ac.estado === 'cancelado') || null)

        return {
          ...asignacion,
          conductoresTurno: {
            diurno: diurno ? {
              id: diurno.conductor_id,
              nombre: `${diurno.conductores?.nombres || ''} ${diurno.conductores?.apellidos || ''}`.trim() || 'Sin datos',
              confirmado: diurno.confirmado || false,
              cancelado: !esAsignacionFinalizada && diurno.estado === 'cancelado'
            } : null,
            nocturno: nocturno ? {
              id: nocturno.conductor_id,
              nombre: `${nocturno.conductores?.nombres || ''} ${nocturno.conductores?.apellidos || ''}`.trim() || 'Sin datos',
              confirmado: nocturno.confirmado || false,
              cancelado: !esAsignacionFinalizada && nocturno.estado === 'cancelado'
            } : null
          },
          conductorCargo: null
        }
      }

      // Para modalidad A CARGO: misma lógica que TURNO
      const esActivaCargo = asignacion.estado === 'activa' || asignacion.estado === 'activo'
      const conductorActivo = conductores.find(ac => ac.estado !== 'completado' && ac.estado !== 'finalizado' && ac.estado !== 'cancelado')
      const primerConductor = conductorActivo || (esAsignacionFinalizada
        ? conductores[conductores.length - 1]
        : esActivaCargo ? null : conductores.find(ac => ac.estado === 'cancelado') || null)
      
      // Si es finalizada y no hay conductores en el array, intentar extraer de notas
      let conductorCargoInfo: { id: string; nombre: string; confirmado: boolean; cancelado?: boolean } | null = null
      if (primerConductor && primerConductor.conductores) {
        conductorCargoInfo = {
          id: String(primerConductor.conductor_id),
          nombre: `${primerConductor.conductores.nombres} ${primerConductor.conductores.apellidos}`,
          confirmado: primerConductor.confirmado || false,
          cancelado: !esAsignacionFinalizada && primerConductor.estado === 'cancelado'
        }
      } else if (esAsignacionFinalizada && conductores.length === 0 && asignacion.notas) {
        // Extraer nombre del conductor de la traza en notas
        const matchConductores = asignacion.notas.match(/Conductores al cierre:\s*(.+?)(?:\n|$)/)
          || asignacion.notas.match(/Ultimos conductores:\s*(.+?)(?:\n|$)/)
        if (matchConductores && matchConductores[1] && matchConductores[1] !== 'ninguno') {
          conductorCargoInfo = {
            id: '',
            nombre: matchConductores[1].split(',')[0].replace(/\s*\(.*?\)\s*$/, '').trim(),
            confirmado: true,
            cancelado: false
          }
        }
      }

      return {
        ...asignacion,
        conductoresTurno: null,
        conductorCargo: conductorCargoInfo
      }
    })

    // Ordenar: PROGRAMADOS primero, por cita ascendente (la próxima entrega arriba);
    // el resto por fecha de cita descendente. Los registros sin fecha quedan al final
    return asignacionesProcesadas.sort((a, b) => {
      // 1. PROGRAMADOS siempre primero
      const aEsProgramado = a.estado === 'programado' ? 0 : 1
      const bEsProgramado = b.estado === 'programado' ? 0 : 1
      if (aEsProgramado !== bEsProgramado) return aEsProgramado - bEsProgramado

      const fechaA = a.fecha_programada ? new Date(a.fecha_programada).getTime() : null
      const fechaB = b.fecha_programada ? new Date(b.fecha_programada).getTime() : null
      if (fechaA === null || fechaB === null) return (fechaA === null ? 1 : 0) - (fechaB === null ? 1 : 0)
      // 2. Programados: la cita más próxima primero; el resto: la más reciente primero
      return aEsProgramado === 0 ? fechaA - fechaB : fechaB - fechaA
    })
  }, [filteredAsignaciones])

  // Estadísticas para los stat cards (solo programadas de ESTA SEMANA)
  const programadasCount = useMemo(() => {
    const { lunesSemanaStr, domingoSemanaStr } = calculatedStats
    return asignaciones.filter(a => {
      if (a.estado !== 'programado') return false
      // Filtrar por fecha programada dentro de esta semana
      if (!a.fecha_programada) return false
      const fechaLocal = getLocalDateStr(a.fecha_programada)
      return fechaLocal >= lunesSemanaStr && fechaLocal <= domingoSemanaStr
    }).length
  }, [asignaciones, calculatedStats])

  // Completadas / canceladas de la semana anterior, del lunes hasta el mismo día de
  // la semana (salen de los datos ya cargados: la flecha aparece desde hoy).
  const semanaAnteriorAsig = useMemo(() => {
    const d = (base: string, dias: number) => {
      const f = new Date(`${base}T12:00:00`)
      f.setDate(f.getDate() + dias)
      return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`
    }
    const hoy = new Date()
    const hoyStr = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`
    const desde = d(calculatedStats.lunesSemanaStr, -7)
    const hasta = d(hoyStr, -7)
    const completadas = asignaciones.filter(x => {
      if ((x.estado !== 'activa' && x.estado !== 'finalizada') || !x.fecha_inicio) return false
      const f = getLocalDateStr(x.fecha_inicio)
      return f >= desde && f <= hasta
    }).length
    const canceladas = asignaciones.filter(x => {
      if (x.estado !== 'cancelada') return false
      const ref = x.fecha_fin || x.created_at
      if (!ref) return false
      const f = getLocalDateStr(ref)
      return f >= desde && f <= hasta
    }).length
    return { completadas, canceladas }
  }, [asignaciones, calculatedStats])

  // Foto diaria de las tarjetas (traza) y la de hace 7 días para las flechas.
  // Los conteos "de la semana" se comparan con el mismo día de la semana anterior.
  const fotoAnterior = useFotoSemanaAnterior('asignaciones', {
    programadas: programadasCount,
    completadas: calculatedStats.entregasCompletadasSemana,
    canceladas: calculatedStats.entregasCanceladasSemana,
    cond_nuevos: calculatedStats.conductoresCartaOferta,
    cond_anexo: calculatedStats.conductoresAnexo,
    entregas_hoy: calculatedStats.entregasHoy,
  }, !loading && asignaciones.length > 0)

  // Manejar click en stat cards para filtrar
  // Cambia la tarifa de cobro (antigua/nueva) de UN conductor de la asignacion.
  // Afecta solo el calculo de semanas de facturacion NO cerradas.
  const handleCambiarTarifaConductor = async (acId: string, nombre: string, actualRaw?: string | null, fallback?: string | null) => {
    const actual = (actualRaw || fallback || 'antigua') as 'antigua' | 'nueva'
    const nueva = actual === 'antigua' ? 'nueva' : 'antigua'
    const confirmacion = await Alerta.fire({
      title: 'Cambiar tarifa de cobro',
      html: `<b>${nombre}</b> esta en <b>Tarifa ${actual === 'antigua' ? 'Antigua' : 'Nueva'}</b>.<br/>` +
        `Se cambiara a <b>Tarifa ${nueva === 'antigua' ? 'Antigua' : 'Nueva'}</b> solo para este conductor.<br/><br/>` +
        'El cambio impacta el calculo de las semanas de facturacion aun no cerradas. Las semanas cerradas no se modifican.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Cambiar tarifa',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: 'var(--color-primary)'
    })
    if (!confirmacion.isConfirmed) return
    try {
      const { error } = await (supabase.from('asignaciones_conductores') as any)
        .update({ tipo_tarifa: nueva })
        .eq('id', acId)
      if (error) throw error
      // No se registra nada a mano en audit_log: la tabla asignaciones_conductores
      // ya tiene trigger de auditoria y hacerlo duplicaba cada cambio.
      setViewAsignacion(prev => prev ? {
        ...prev,
        asignaciones_conductores: prev.asignaciones_conductores?.map(a =>
          a.id === acId ? { ...a, tipo_tarifa: nueva } : a
        )
      } : prev)
      showSuccess('Tarifa actualizada', `${nombre}: Tarifa ${nueva === 'antigua' ? 'Antigua' : 'Nueva'}`)
      loadAllData()
    } catch (err: any) {
      showError('Error', err?.message || 'No se pudo cambiar la tarifa')
    }
  }

  // Historial de cambios de tarifa de un conductor dentro de la asignacion.
  const verHistorialTarifa = async (acId: string, nombre: string) => {
    const etiqueta = (v: unknown) => v === 'nueva' ? 'Tarifa Nueva' : v === 'antigua' ? 'Tarifa Antigua' : '—'
    try {
      const { data, error } = await (supabase.from('audit_log') as any)
        .select('created_at, usuario_nombre, usuario_email, datos_anteriores, datos_nuevos, campos_modificados')
        .eq('tabla', 'asignaciones_conductores')
        .eq('registro_id', acId)
        .order('created_at', { ascending: false })
        .limit(50)
      if (error) throw error

      // El trigger de auditoria guarda la fila completa en cada UPDATE (y tambien
      // el INSERT inicial), asi que hay que quedarse solo con los registros donde
      // la tarifa realmente cambio de valor.
      const vistos = new Set<string>()
      const cambios = (data || [])
        .map((r: any) => ({
          created_at: r.created_at,
          usuario: r.usuario_nombre || r.usuario_email || 'Sistema',
          antes: r.datos_anteriores?.tipo_tarifa,
          despues: r.datos_nuevos?.tipo_tarifa,
        }))
        .filter((r: any) => {
          if (r.antes === undefined || r.antes === null) return false   // INSERT de creacion
          if (r.despues === undefined || r.despues === null) return false
          if (r.antes === r.despues) return false                        // cambio de otro campo
          // Defensa contra duplicados historicos (mismo cambio, mismo segundo)
          const clave = `${String(r.created_at).slice(0, 19)}|${r.antes}|${r.despues}`
          if (vistos.has(clave)) return false
          vistos.add(clave)
          return true
        })

      const cuerpo = cambios.length === 0
        ? '<div style="padding:18px 0;text-align:center;color:#9ca3af;font-size:13px;">' +
          'Sin cambios registrados.<br/>La tarifa sigue como se eligio en la programacion.' +
          '</div>'
        : '<table style="width:100%;border-collapse:collapse;font-size:12px;">' +
            '<thead><tr style="background:#f9fafb;">' +
              '<th style="padding:8px 10px;text-align:left;font-size:10px;text-transform:uppercase;color:#6b7280;">Fecha</th>' +
              '<th style="padding:8px 10px;text-align:left;font-size:10px;text-transform:uppercase;color:#6b7280;">Usuario</th>' +
              '<th style="padding:8px 10px;text-align:left;font-size:10px;text-transform:uppercase;color:#6b7280;">Cambio</th>' +
            '</tr></thead><tbody>' +
            cambios.map((r: any) => {
              const fecha = formatFechaHora(r.created_at)
              return '<tr style="border-top:1px solid #e5e7eb;">' +
                `<td style="padding:8px 10px;white-space:nowrap;font-family:monospace;">${fecha}</td>` +
                `<td style="padding:8px 10px;color:#374151;">${r.usuario}</td>` +
                `<td style="padding:8px 10px;">${etiqueta(r.antes)} &rarr; <strong>${etiqueta(r.despues)}</strong></td>` +
              '</tr>'
            }).join('') +
          '</tbody></table>'

      Alerta.fire({
        title: '<span style="font-size:16px;font-weight:600;">Historial de tarifa</span>',
        html: `<div style="text-align:left;"><div style="font-weight:600;margin-bottom:10px;">${nombre}</div>${cuerpo}</div>`,
        width: 540,
        confirmButtonText: 'Cerrar',
        confirmButtonColor: 'var(--color-primary)'
      })
    } catch (err: any) {
      showError('Error', err?.message || 'No se pudo cargar el historial de tarifa')
    }
  }

  // Acciones de tarifa hoy OCULTAS en la interfaz (ver el bloque de la tarjeta de
  // conductor). Se conservan para reactivarlas; estas dos lineas solo evitan el
  // error de "declarado y no usado" y no ejecutan nada.
  void handleCambiarTarifaConductor
  void verHistorialTarifa

  const handleStatCardClick = (cardType: string) => {
    // Toggle: si hace click en el mismo, desactivar; si no, activar el nuevo
    setActiveStatCard(prev => prev === cardType ? null : cardType)
  }

  // Generar filtros externos para mostrar en la barra de filtros del DataTable
  const externalFilters = useMemo(() => {
    if (!activeStatCard) return []

    const labels: Record<string, string> = {
      programadas: 'Programadas (Semana)',
      completadas: 'Completadas (Semana)',
      canceladas: 'Canceladas (Semana)',
      cartaOferta: 'Cond. Nuevos (Semana)',
      anexo: 'Cond. Anexo (Semana)'
    }

    return [{
      id: activeStatCard,
      label: labels[activeStatCard] || activeStatCard,
      onClear: () => setActiveStatCard(null)
    }]
  }, [activeStatCard])

  // Confirmar devolución: seleccionar conductor que devuelve, cambiar vehículo a PKG_ON_BASE
  const handleConfirmarDevolucion = async (asig: ExpandedAsignacion) => {
    if (isSubmitting) return

    if (!asig.vehiculo_id || !asig.devolucionId) {
      showError('Error', 'La devolución no tiene vehículo asociado.')
      return
    }
    const vehiculoId = asig.vehiculo_id

    // Buscar conductores activos del vehículo para mostrar selector
    const { data: asignacionesActivas, error: errActivas } = await (supabase as any)
      .from('asignaciones')
      .select(`id, horario, asignaciones_conductores(id, conductor_id, horario, estado, conductores(nombres, apellidos))`)
      .eq('vehiculo_id', vehiculoId)
      .in('estado', ['activa', 'activo'])
    if (errActivas) {
      showError('Error', 'No se pudieron leer los conductores del vehículo. Revisá tu conexión y volvé a intentar.')
      return
    }

    const conductores: Array<{ id: string; nombre: string; turno: string }> = []
    if (asignacionesActivas) {
      for (const asigActiva of asignacionesActivas) {
        for (const ac of (asigActiva.asignaciones_conductores || [])) {
          // Solo conductores activos/asignados (no cancelados/completados)
          if (ac.conductores && ac.conductor_id && ac.estado !== 'cancelado' && ac.estado !== 'completado') {
            const nombre = `${ac.conductores.nombres || ''} ${ac.conductores.apellidos || ''}`.trim()
            const turno = ac.horario === 'nocturno' ? 'Nocturno' : 'Diurno'
            // Evitar duplicados
            if (!conductores.find(c => c.id === ac.conductor_id)) {
              conductores.push({ id: ac.conductor_id, nombre, turno })
            }
          }
        }
      }
    }

    // Construir HTML del selector de conductores
    let conductoresHtml = ''
    if (conductores.length > 1) {
      conductoresHtml = `
        <div style="margin: 12px 0;">
          <label style="display: block; font-size: 13px; font-weight: 600; margin-bottom: 8px;">¿Quién devuelve el vehículo?</label>
          ${conductores.map((c, i) => `
            <label style="display: flex; align-items: center; gap: 8px; padding: 8px; border: 1px solid #E5E7EB; border-radius: 6px; margin-bottom: 6px; cursor: pointer;">
              <input type="radio" name="conductor-devolucion" value="${i}" ${i === 0 ? 'checked' : ''} style="width: 16px; height: 16px;">
              <span style="font-size: 13px;"><strong>${c.turno}:</strong> ${c.nombre}</span>
            </label>
          `).join('')}
        </div>
      `
    } else if (conductores.length === 1) {
      conductoresHtml = `<p><strong>Conductor:</strong> ${conductores[0].nombre}</p>`
    }

    const result = await Alerta.fire({
      title: 'Confirmar Devolución',
      html: `
        <div style="text-align: left; font-size: 14px;">
          <p><strong>Vehículo:</strong> ${asig.vehiculos?.patente || 'N/A'}</p>
          ${conductoresHtml}
          <p style="margin-top: 10px; color: #6B7280; font-size: 12px;">
            El vehículo pasará a estado <strong>PKG ON BASE</strong> y se finalizará la asignación activa.
          </p>
        </div>
      `,
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#10B981',
      confirmButtonText: 'Confirmar Devolución',
      cancelButtonText: 'Cancelar',
      width: 440,
      preConfirm: () => {
        if (conductores.length > 1) {
          const selected = document.querySelector('input[name="conductor-devolucion"]:checked') as HTMLInputElement
          return { conductorIndex: parseInt(selected?.value || '0') }
        }
        return { conductorIndex: 0 }
      }
    })

    if (!result.isConfirmed) return

    const selectedConductor = conductores.length > 0
      ? conductores[result.value?.conductorIndex || 0]
      : null

    setIsSubmitting(true)
    try {
      const ahora = new Date().toISOString()

      // 1. Finalizar las asignaciones activas del vehículo y pasarlo a base.
      //    Va primero: si falla, la devolución sigue pendiente y se puede reintentar.
      //    Mismo paso que la confirmación desde el modal (A4).
      const avisosDev = await confirmarDevolucionVehiculo({
        vehiculoId, ahora, usuario: profile?.full_name || 'Sistema',
      })

      // 2. Marcar devolución como completada con el conductor seleccionado
      exigirOk(
        await (supabase as any)
          .from('devoluciones')
          .update({
            estado: 'completado',
            fecha_devolucion: ahora,
            conductor_id: selectedConductor?.id || null,
            conductor_nombre: selectedConductor?.nombre || null,
          })
          .eq('id', asig.devolucionId),
        'marcar la devolución como completada (las asignaciones del vehículo ya quedaron finalizadas)',
      )

      const textoDev = `${asig.vehiculos?.patente} quedó devuelto y su asignación finalizada.`
      if (avisosDev.length > 0) {
        await mostrarAvisosConfirmacion(textoDev, avisosDev, 'Devolución confirmada, con avisos')
      } else {
        showSuccess('Devolución Confirmada', `${asig.vehiculos?.patente} ahora está en PKG ON BASE`)
      }

      // Historial: vehículo devuelto
      {
        registrarHistorialVehiculo({
          vehiculoId,
          tipoEvento: 'devolucion',
          estadoNuevo: 'PKG_ON_BASE',
          detalles: { patente: asig.vehiculos?.patente, codigo: asig.codigo },
          modulo: 'asignaciones',
          sedeId: sedeActualId,
        })
      }
      // Historial: conductores completados por devolución
      for (const cond of conductores) {
        registrarHistorialConductor({
          conductorId: cond.id,
          tipoEvento: 'devolucion',
          detalles: { patente: asig.vehiculos?.patente, codigo: asig.codigo, nombre: cond.nombre },
          modulo: 'asignaciones',
          sedeId: sedeActualId,
        })
      }

      loadAsignaciones()
    } catch (err: any) {
      showError('Error', err.message || 'Error al confirmar devolución')
    } finally {
      setIsSubmitting(false)
    }
  }

  // Eliminar: solo admin y solo asignaciones PROGRAMADAS (A1). Una activa o
  // finalizada tiene días facturados: no se borra desde la app.
  const handleDelete = async (id: string) => {
    if (isSubmitting || !isAdmin) return

    const result = await Alerta.fire({
      title: '¿Eliminar asignación?',
      text: 'Esta acción eliminará la asignación permanentemente. Si fue creada desde Programaciones, podrás enviarla nuevamente.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ff0033',
      cancelButtonColor: '#6B7280',
      confirmButtonText: 'Sí, eliminar',
      cancelButtonText: 'Cancelar'
    })

    if (!result.isConfirmed) return

    setIsSubmitting(true)
    try {
      const asignacion = asignaciones.find(a => a.id === id)

      // Se mira el estado en la base, no el de la pantalla (otro pudo confirmarla).
      const actual = exigirOk<{ estado: string }>(
        await (supabase as any).from('asignaciones').select('estado').eq('id', id).maybeSingle(),
        'leer la asignación',
      )
      if (!actual) throw new Error('La asignación ya no existe.')
      if (actual.estado !== 'programado') {
        throw new Error(`Solo se pueden eliminar asignaciones programadas. Esta está "${actual.estado}".`)
      }

      // 1. Limpiar referencia en programaciones_onboarding (si existe)
      // Esto permite re-enviar la programacion despues de eliminar la asignacion
      exigirOk(
        await (supabase as any)
          .from('programaciones_onboarding')
          .update({ asignacion_id: null, fecha_asignacion_creada: null })
          .eq('asignacion_id', id)
          .select('id'),
        'liberar la programación de origen',
      )

      // 2. Eliminar conductores asociados
      exigirOk(
        await (supabase as any)
          .from('asignaciones_conductores')
          .delete()
          .eq('asignacion_id', id),
        'eliminar los conductores de la asignación',
      )

      // 3. Eliminar la asignación (solo si sigue programada)
      const borradas = exigirOk<{ id: string }[]>(
        await (supabase as any)
          .from('asignaciones')
          .delete()
          .eq('id', id)
          .eq('estado', 'programado')
          .select('id'),
        'eliminar la asignación',
      ) || []
      if (borradas.length === 0) {
        throw new Error('La asignación cambió de estado mientras se eliminaba y no se borró. Revisá sus conductores.')
      }

      // 4. El vehículo vuelve a base solo si no tiene otra asignación activa
      //    (antes pasaba siempre a base, aunque el auto estuviera trabajando).
      let pasoABase = false
      let avisoVehiculo = ''
      if (asignacion?.vehiculo_id) {
        const { data: otrasActivas, error: errOtras } = await supabase
          .from('asignaciones')
          .select('id')
          .eq('vehiculo_id', asignacion.vehiculo_id)
          .in('estado', ['activa', 'activo'])
          .limit(1)
        if (errOtras) {
          avisoVehiculo = ' No se pudo verificar el estado del vehículo: revisalo a mano.'
        } else if (!otrasActivas || otrasActivas.length === 0) {
          const { data: estadoPkgOn } = await supabase
            .from('vehiculos_estados')
            .select('id')
            .eq('codigo', 'PKG_ON_BASE')
            .single() as { data: { id: string } | null }

          if (estadoPkgOn) {
            const { error: errEstado } = await actualizarEstadoVehiculo(asignacion.vehiculo_id, estadoPkgOn.id, 'Asignación eliminada')
            pasoABase = !errEstado
          }
          if (!pasoABase) avisoVehiculo = ' No se pudo pasar el vehículo a PKG ON BASE: revisalo a mano.'
        }
      }

      showSuccess('Eliminado', `La asignación ha sido eliminada. Puedes re-enviar desde Programaciones.${avisoVehiculo}`)

      // Historial: asignación eliminada
      if (asignacion?.vehiculo_id) {
        registrarHistorialVehiculo({
          vehiculoId: asignacion.vehiculo_id,
          tipoEvento: 'eliminacion_asignacion',
          estadoNuevo: pasoABase ? 'PKG_ON_BASE' : undefined,
          detalles: { patente: asignacion.vehiculos?.patente, codigo: asignacion.codigo },
          modulo: 'asignaciones',
          sedeId: sedeActualId,
        })
      }

      loadAsignaciones()
    } catch (err: any) {
      showError('Error', err.message || 'Error al eliminar la asignación')
    } finally {
      setIsSubmitting(false)
    }
  }

  // Conductor que salió de una programación sin confirmar (dado de baja o desasignado):
  // la tabla ya muestra su turno como Vacante, así que no se ofrece para confirmar.
  const salioSinConfirmar = (asig: { estado?: string | null }, ac: { estado?: string | null; confirmado?: boolean | null }) =>
    !ac.confirmado
    && (asig.estado === 'programado' || asig.estado === 'activa' || asig.estado === 'activo')
    && (ac.estado === 'completado' || ac.estado === 'finalizado' || ac.estado === 'cancelado')

  const conductoresParaConfirmar = <T extends { estado?: string | null; asignaciones_conductores?: Array<{ estado?: string | null; confirmado?: boolean | null }> | null }>(asig: T) =>
    (asig.asignaciones_conductores || []).filter(ac => !salioSinConfirmar(asig, ac)) as NonNullable<T['asignaciones_conductores']>

  const handleConfirmProgramacion = async () => {
    if (isSubmitting || !selectedAsignacion || conductoresToConfirm.length === 0) return

    // Si es devolución, usar flujo especial
    if (selectedAsignacion.motivo === 'devolucion_vehiculo') {
      setIsSubmitting(true)
      try {
        const ahora = new Date().toISOString()

        // 1. Confirmar conductores
        exigirOk(
          await (supabase as any)
            .from('asignaciones_conductores')
            .update({ confirmado: true, fecha_confirmacion: ahora, estado: 'completado', fecha_fin: ahora })
            .in('id', conductoresToConfirm),
          'confirmar a los conductores de la devolución',
        )

        // 2 y 3. Finalizar las asignaciones ACTIVAS del vehículo y esta, y pasarlo a base.
        // Mismo paso que "Confirmar Devolución" del menú (A4). Las programadas del
        // auto ya no se finalizan: se avisan.
        const avisosDev = await confirmarDevolucionVehiculo({
          vehiculoId: selectedAsignacion.vehiculo_id,
          ahora,
          usuario: profile?.full_name || 'Sistema',
          asignacionDevolucionId: selectedAsignacion.id,
        })

        const textoDev = `${selectedAsignacion.vehiculos?.patente} quedó devuelto y su asignación finalizada.`
        if (avisosDev.length > 0) {
          await mostrarAvisosConfirmacion(textoDev, avisosDev, 'Devolución confirmada, con avisos')
        } else {
          showSuccess('Devolución Confirmada', `${selectedAsignacion.vehiculos?.patente} ahora está en PKG ON BASE`)
        }

        // Historial: vehículo devuelto (programacion)
        if (selectedAsignacion.vehiculo_id) {
          registrarHistorialVehiculo({
            vehiculoId: selectedAsignacion.vehiculo_id,
            tipoEvento: 'devolucion',
            estadoNuevo: 'PKG_ON_BASE',
            detalles: { patente: selectedAsignacion.vehiculos?.patente, codigo: selectedAsignacion.codigo },
            modulo: 'asignaciones',
            sedeId: sedeActualId,
          })
        }
        // Historial: conductores completados por devolución
        if (selectedAsignacion.asignaciones_conductores) {
          for (const ac of selectedAsignacion.asignaciones_conductores) {
            if (ac.conductor_id) {
              registrarHistorialConductor({
                conductorId: ac.conductor_id,
                tipoEvento: 'devolucion',
                detalles: {
                  patente: selectedAsignacion.vehiculos?.patente,
                  codigo: selectedAsignacion.codigo,
                  nombre: ac.conductores ? `${ac.conductores.nombres} ${ac.conductores.apellidos}`.trim() : undefined,
                },
                modulo: 'asignaciones',
                sedeId: sedeActualId,
              })
            }
          }
        }

        setShowConfirmModal(false)
        setSelectedAsignacion(null)
        setConductoresToConfirm([])
        loadAsignaciones()
      } catch (err: any) {
        showError('Error', err.message || 'Error al confirmar devolución')
      } finally {
        setIsSubmitting(false)
      }
      return
    }

    setIsSubmitting(true)
    // Avisos de pasos que fallan DESPUÉS de activar: no deshacen la activación,
    // pero se muestran al usuario (ver confirmacionAsignacion.ts).
    const avisos: string[] = []
    try {
      const fechaProgramada = selectedAsignacion.fecha_programada
        ? fechaISOART(selectedAsignacion.fecha_programada)
        : null

      // Detectar si hay conductores marcados como "companero" en las notas
      // Formato: [COMPANERO:diurno:uuid] o [COMPANERO:nocturno:uuid]
      const notas = selectedAsignacion.notas || ''
      const companeroMatches = notas.match(/\[COMPANERO:(diurno|nocturno):([a-f0-9-]+)\]/gi) || []
      const companeroIds = new Set<string>()
      companeroMatches.forEach((match: string) => {
        const parts = match.match(/\[COMPANERO:(diurno|nocturno):([a-f0-9-]+)\]/i)
        if (parts && parts[2]) {
          companeroIds.add(parts[2])
        }
      })
      const tieneCompaneros = companeroIds.size > 0

      // Si tiene tags de compañero, limpiarlos de las notas antes de activar
      const notasFinales = tieneCompaneros
        ? notas.replace(/\[COMPANERO:(diurno|nocturno):[a-f0-9-]+\]\n?/gi, '').trim()
        : (confirmComentarios || selectedAsignacion.notas)

      // Confirmar, cerrar lo anterior y activar pasan en la base en un solo paso
      // (A2: sql/confirmar_asignacion_atomica.sql). Si algo falla, no cambia nada.
      // Los conductores ya no se cierran en asignaciones programadas a futuro (A3):
      // esas vuelven como aviso.
      const resultado = await confirmarAsignacionAtomica(
        selectedAsignacion.id,
        conductoresToConfirm,
        notasFinales ?? null,
        profile?.full_name || 'Sistema',
      )
      const allConductores = resultado.filas
      const todosConfirmados = allConductores.every(c => c.confirmado)
      const debeActivar = resultado.activada
      // IDs de los conductores que se acaban de confirmar (no todos, solo los de esta acción)
      const conductoresConfirmadosAhora = allConductores
        .filter(c => conductoresToConfirm.includes(c.id) && c.conductor_id)
        .map(c => c.conductor_id as string)
      avisos.push(...resultado.programadas_pendientes)

      if (debeActivar) {

        // ── Desde acá la asignación ya está activa: lo que falla se avisa, no frena ──

        // Actualizar estado del vehículo a EN_USO
        const { data: estadoEnUso } = await supabase
          .from('vehiculos_estados')
          .select('id')
          .eq('codigo', 'EN_USO')
          .single()

        if (estadoEnUso && selectedAsignacion.vehiculo_id) {
          const { error: errEnUso } = await actualizarEstadoVehiculo(
            selectedAsignacion.vehiculo_id, (estadoEnUso as any).id, 'Asignación activada')
          if (errEnUso) avisos.push(`No se pudo pasar el vehículo a EN USO (${errEnUso.message}).`)
        } else if (selectedAsignacion.vehiculo_id) {
          avisos.push('No se pudo pasar el vehículo a EN USO.')
        }

        // Si es cambio de vehículo: verificar si el vehículo viejo tiene asignaciones activas antes de cambiar estado
        if (selectedAsignacion?.motivoDetalle?.cambioVehiculo && selectedAsignacion?.motivoDetalle?.vehiculoCambioId) {
          const vehiculoViejoId = selectedAsignacion.motivoDetalle!.vehiculoCambioId

          // Consultar si el vehículo viejo todavía tiene asignaciones activas con conductores activos.
          // FIX 2026-10-06: antes consultaba asignaciones_conductores.vehiculo_id (columna que no
          // existe) y estado 'activo' (el activo real es 'asignado'); el count siempre salía vacío
          // y el vehículo viejo pasaba a PKG_ON_BASE aunque siguiera en uso.
          const { data: asigViejasActivas, error: errViejo } = await (supabase as any)
            .from('asignaciones')
            .select('id, asignaciones_conductores(estado)')
            .eq('vehiculo_id', vehiculoViejoId)
            .in('estado', ['activa', 'activo'])
          const viejoSigueEnUso = ((asigViejasActivas as any[]) || []).some((a: any) =>
            (a.asignaciones_conductores || []).some((ac: any) => ac.estado === 'asignado' || ac.estado === 'activo')
          )
          if (errViejo) {
            avisos.push('No se pudo verificar si el vehículo anterior sigue en uso; su estado no se modificó.')
          }

          if (!errViejo && !viejoSigueEnUso) {
            // Sin asignaciones activas → ponerlo como disponible
            const { data: estadoPkgOn } = await supabase
              .from('vehiculos_estados')
              .select('id')
              .eq('codigo', 'PKG_ON_BASE')
              .single()

            if (estadoPkgOn) {
              await actualizarEstadoVehiculo(vehiculoViejoId, (estadoPkgOn as any).id,
                'Cambio de vehículo en la asignación: queda libre')
              }
          }
          // Si tiene asignaciones activas → se deja en EN_USO (no se modifica)
        }

        if (fechaProgramada) {
          const avisoTurnos = await registrarTurnosOcupados(
            selectedAsignacion.vehiculo_id,
            fechaProgramada,
            allConductores.filter(ac => ac.confirmado).map(ac => ({ id: ac.id, horario: ac.horario || '' })),
          )
          if (avisoTurnos) avisos.push(avisoTurnos)
        }

        // Historial: asignación activada - vehículo EN_USO
        if (selectedAsignacion.vehiculo_id) {
          registrarHistorialVehiculo({
            vehiculoId: selectedAsignacion.vehiculo_id,
            tipoEvento: 'asignacion_activada',
            estadoNuevo: 'EN_USO',
            detalles: { patente: selectedAsignacion.vehiculos?.patente, codigo: selectedAsignacion.codigo },
            modulo: 'asignaciones',
            sedeId: sedeActualId,
          })
        }
        // Historial: conductores confirmados ahora activados
        for (const conductorId of conductoresConfirmadosAhora) {
          registrarHistorialConductor({
            conductorId,
            tipoEvento: 'asignacion_activada',
            estadoNuevo: 'activo',
            detalles: { patente: selectedAsignacion.vehiculos?.patente, codigo: selectedAsignacion.codigo },
            modulo: 'asignaciones',
            sedeId: sedeActualId,
          })
        }
        // Historial: conductores de asignaciones anteriores del vehículo finalizados
        for (const asigAnterior of resultado.cerradas) {
          for (const conductorAnteriorId of asigAnterior.conductores) {
            registrarHistorialConductor({
              conductorId: conductorAnteriorId,
              tipoEvento: 'asignacion_completada',
              detalles: {
                patente: selectedAsignacion.vehiculos?.patente,
                codigoAnterior: asigAnterior.codigo,
                codigoNuevo: selectedAsignacion.codigo,
                motivo: 'nueva_asignacion_activada',
              },
              modulo: 'asignaciones',
              sedeId: sedeActualId,
            })
          }
        }
      }

      // Los turnos sin confirmar quedan vacantes dentro de la misma función de la base.

      // Control final: los conductores confirmados no deben seguir vigentes en otra asignación
      avisos.push(...await conductoresVigentesEnOtraAsignacion(conductoresConfirmadosAhora, selectedAsignacion.id))

      // Mensaje según estado
      const cancelados = allConductores.filter(c => !c.confirmado).length
      const textoOk = todosConfirmados
        ? 'Todos los conductores han confirmado. La asignación está ACTIVA.'
        : `Asignación ACTIVA. ${cancelados > 0 ? `${cancelados} turno(s) vacante(s).` : ''} La facturación del confirmado ya corre.`
      if (avisos.length > 0) {
        await mostrarAvisosConfirmacion(textoOk, avisos)
      } else if (todosConfirmados) {
        showSuccess('Confirmado', textoOk)
      } else {
        showSuccess('Asignación Activada', textoOk)
      }

      setShowConfirmModal(false)
      setConfirmComentarios('')
      setConductoresToConfirm([])
      setSelectedAsignacion(null)
      loadAsignaciones()
    } catch (err: any) {
      showError('Error', err.message || 'Error al confirmar')
      // Refrescar para que la grilla muestre lo que sí se guardó antes del error
      loadAsignaciones()
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCancelProgramacion = async () => {
    if (isSubmitting || !selectedAsignacion || !cancelMotivo.trim()) return

    setIsSubmitting(true)
    try {
      await (supabase as any)
        .from('asignaciones_conductores')
        .update({ confirmado: false, fecha_confirmacion: null })
        .eq('asignacion_id', selectedAsignacion.id)

      await (supabase as any)
        .from('asignaciones')
        .update({ estado: 'cancelada', notas: `${selectedAsignacion.notas || ''}\n\n[CANCELADA] Motivo: ${cancelMotivo}`, updated_by: profile?.full_name || 'Sistema' })
        .eq('id', selectedAsignacion.id)

      // Cancelar no modifica el estado del vehículo

      showSuccess('Cancelada', 'La programación ha sido cancelada')
      // Historial: conductores cancelados
      if (selectedAsignacion.asignaciones_conductores) {
        for (const ac of selectedAsignacion.asignaciones_conductores) {
          if (ac.conductor_id) {
            registrarHistorialConductor({
              conductorId: ac.conductor_id,
              tipoEvento: 'asignacion_cancelada',
              detalles: {
                patente: selectedAsignacion.vehiculos?.patente,
                codigo: selectedAsignacion.codigo,
                motivo: cancelMotivo,
              },
              modulo: 'asignaciones',
              sedeId: sedeActualId,
            })
          }
        }
      }

      setShowCancelModal(false)
      setCancelMotivo('')
      setSelectedAsignacion(null)
      loadAsignaciones()
    } catch (err: any) {
      showError('Error', err.message || 'Error al cancelar')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleUnconfirmConductor = async (conductorAsignacionId: string) => {
    try {
      await (supabase as any)
        .from('asignaciones_conductores')
        .update({ confirmado: false, fecha_confirmacion: null })
        .eq('id', conductorAsignacionId)

      showSuccess('Actualizado', 'El conductor ha sido desconfirmado.')
      loadAsignaciones()
    } catch (err: any) {
      showError('Error', err.message || 'Error al desconfirmar')
    }
  }

  // Abrir modal de regularización
  const handleOpenRegularizar = async (asignacion: Asignacion) => {
    setRegularizarAsignacion(asignacion)
    setLoadingRegularizar(true)
    setShowRegularizarModal(true)

    const esDevolucionVirtual = !!(asignacion as any).esDevolucion

    // Cargar vehículos, conductores disponibles Y conductores de esta asignación
    const queries: [any, any, any] = [
      aplicarFiltroSede(supabase.from('vehiculos').select('id, patente, marca, modelo, vehiculos_estados(codigo)').is('deleted_at', null)).order('patente'),
      aplicarFiltroSede(supabase.from('conductores').select('id, nombres, apellidos')).order('apellidos'),
      // Para devoluciones el ID es de la tabla devoluciones, no de asignaciones
      // Buscar conductores desde la asignación real del vehículo
      esDevolucionVirtual && asignacion.vehiculo_id
        ? (supabase as any).from('asignaciones')
            .select('asignaciones_conductores(conductor_id, horario, estado, documento, conductores(nombres, apellidos))')
            .eq('vehiculo_id', asignacion.vehiculo_id)
            .in('estado', ['activa', 'activo', 'completada', 'finalizada'])
            .order('created_at', { ascending: false })
            .limit(3)
        : supabase.from('asignaciones_conductores').select('conductor_id, horario, estado, documento').eq('asignacion_id', asignacion.id)
    ]

    const [vehiculosRes, conductoresRes, asignacionConductoresRes] = await Promise.all(queries)

    // Filtrar solo vehículos disponibles o el vehículo actual de la asignación
    const estadosDisponibles = ['PKG_ON_BASE', 'EN_USO', 'DISPONIBLE']
    const vehiculosFiltrados = (vehiculosRes.data || []).filter((v: any) =>
      estadosDisponibles.includes(v.vehiculos_estados?.codigo) || v.id === asignacion.vehiculo_id
    )

    // Si el vehículo actual no está en la lista (soft-deleted u otro estado), inyectarlo desde los datos de la fila
    if (asignacion.vehiculo_id && !vehiculosFiltrados.find((v: any) => v.id === asignacion.vehiculo_id)) {
      const vehInfo = (asignacion as any).vehiculos
      if (vehInfo) {
        vehiculosFiltrados.unshift({ id: asignacion.vehiculo_id, patente: vehInfo.patente || '', marca: vehInfo.marca || '', modelo: vehInfo.modelo || '' })
      }
    }

    setVehiculosDisponibles(vehiculosFiltrados)
    setConductoresDisponibles(conductoresRes.data || [])

    // Para devoluciones: consultar datos propios de la tabla devoluciones (conductor_id, conductor_nombre)
    // y usarlos como fuente principal; asignaciones del vehículo solo como fallback
    let devConductorId: string | null = null
    let devConductorNombre: string | null = null
    if (esDevolucionVirtual) {
      const devId = (asignacion as any).devolucionId || asignacion.id
      const { data: devData } = await (supabase as any)
        .from('devoluciones')
        .select('conductor_id, conductor_nombre')
        .eq('id', devId)
        .single()
      if (devData) {
        devConductorId = devData.conductor_id || null
        devConductorNombre = devData.conductor_nombre || null
      }
    }

    // Obtener conductores desde asignaciones del vehículo (fallback para devoluciones)
    let conductoresAsig: any[] = []
    if (esDevolucionVirtual) {
      const asigs = (asignacionConductoresRes.data || []) as any[]
      for (const asig of asigs) {
        const conds = (asig.asignaciones_conductores || []).filter((c: any) => c.estado !== 'cancelado')
        if (conds.length > 0) {
          conductoresAsig = conds
          break
        }
      }
    } else {
      conductoresAsig = (asignacionConductoresRes.data || []) as any[]
    }

    const esDiurno = (c: any) => c.horario === 'diurno' || c.horario === 'DIURNO' || c.horario === 'D'
    const esNocturno = (c: any) => c.horario === 'nocturno' || c.horario === 'NOCTURNO' || c.horario === 'N'
    const esCargo = (c: any) => c.horario === 'todo_dia' || c.horario === 'A CARGO' || c.horario === 'cargo'
    const esActivo = (c: any) => c.estado === 'asignado' || c.estado === 'activo'
    const esFinalizada = asignacion.estado === 'finalizada' || asignacion.estado === 'completada'
    const diurno = conductoresAsig.find(c => esDiurno(c) && esActivo(c)) || (esFinalizada ? conductoresAsig.filter(esDiurno).pop() : null)
    const nocturno = conductoresAsig.find(c => esNocturno(c) && esActivo(c)) || (esFinalizada ? conductoresAsig.filter(esNocturno).pop() : null)
    const cargo = conductoresAsig.find(c => esCargo(c) && esActivo(c)) || (esFinalizada ? conductoresAsig.filter(esCargo).pop() : null)

    // Resolver conductor para devoluciones: priorizar datos propios de devoluciones, fallback a asignaciones
    let conductorIdFinal = ''
    if (esDevolucionVirtual) {
      // 1. Datos propios de la devolución
      if (devConductorId) {
        conductorIdFinal = devConductorId
      }
      // 2. Fallback: conductor de la asignación del vehículo
      if (!conductorIdFinal) {
        if (asignacion.horario === 'todo_dia') {
          conductorIdFinal = cargo?.conductor_id || diurno?.conductor_id || ''
        } else {
          conductorIdFinal = diurno?.conductor_id || ''
        }
      }

      // Asegurar que el conductor esté en la lista disponible
      const listaActual = [...(conductoresRes.data || [])]
      const idsEnLista = new Set(listaActual.map((c: any) => c.id))

      // Inyectar conductor propio de la devolución si no está en la lista
      if (conductorIdFinal && !idsEnLista.has(conductorIdFinal)) {
        // Buscar nombre en conductores de asignaciones o usar el nombre de la devolución
        const condAsig = [diurno, nocturno, cargo].find(c => c?.conductor_id === conductorIdFinal)
        if (condAsig?.conductores) {
          listaActual.unshift({ id: conductorIdFinal, nombres: condAsig.conductores.nombres || '', apellidos: condAsig.conductores.apellidos || '' })
        } else if (devConductorNombre) {
          const partes = devConductorNombre.split(' ')
          listaActual.unshift({ id: conductorIdFinal, nombres: partes.slice(0, -1).join(' ') || devConductorNombre, apellidos: partes.slice(-1).join(' ') || '' })
        }
        idsEnLista.add(conductorIdFinal)
      }

      // Inyectar conductores de asignaciones que no estén en la lista
      for (const c of [diurno, nocturno, cargo].filter(Boolean)) {
        if (c?.conductor_id && !idsEnLista.has(c.conductor_id) && c.conductores) {
          listaActual.unshift({ id: c.conductor_id, nombres: c.conductores.nombres || '', apellidos: c.conductores.apellidos || '' })
          idsEnLista.add(c.conductor_id)
        }
      }

      setConductoresDisponibles(listaActual)
    }

    // Para devoluciones: tomar el documento de la fila virtual (viene de la programación)
    // Mapear al formato del select del modal: CARTA_OFERTA, ANEXO, N/A
    // Default 'N/A' para devoluciones (las devoluciones siempre tienen doc N/A)
    let docVirtual: string | null = null
    if (esDevolucionVirtual) {
      const docRaw = ((asignacion.asignaciones_conductores || [])[0] as any)?.documento || ''
      const docUpper = docRaw.toUpperCase()
      if (docUpper === 'CARTA_OFERTA') docVirtual = 'CARTA_OFERTA'
      else if (docUpper === 'ANEXO') docVirtual = 'ANEXO'
      else docVirtual = 'N/A'
    }

    setRegularizarData({
      // Fecha + hora en ART. El string crudo viene en UTC: usarlo tal cual hacia
      // que una entrega despues de las 21:00 ART se mostrara con el dia siguiente.
      fecha_inicio: inputDateTimeART(asignacion.fecha_inicio),
      fecha_fin: inputDateTimeART(asignacion.fecha_fin),
      notas: asignacion.notas || '',
      vehiculo_id: asignacion.vehiculo_id || '',
      horario: asignacion.horario || 'turno',
      conductor_diurno_id: esDevolucionVirtual ? conductorIdFinal : (diurno?.conductor_id || ''),
      conductor_nocturno_id: esDevolucionVirtual ? '' : (nocturno?.conductor_id || ''),
      conductor_cargo_id: esDevolucionVirtual ? conductorIdFinal : (cargo?.conductor_id || ''),
      estado: asignacion.estado || 'programado',
      documento_diurno: docVirtual ?? (diurno?.documento || ''),
      documento_nocturno: docVirtual != null ? '' : (nocturno?.documento || ''),
      documento_cargo: docVirtual ?? (cargo?.documento || ''),
      sede_id: (asignacion as any).sede_id || '',
    })

    // Reset search states
    setSearchDiurno('')
    setSearchNocturno('')
    setSearchVehiculo('')
    setSearchCargo('')
    setShowDropdownVehiculo(false)
    setShowDropdownDiurno(false)
    setShowDropdownNocturno(false)
    setShowDropdownCargo(false)

    setLoadingRegularizar(false)
  }

  // Guardar regularización con trazabilidad (optimizado: queries en paralelo)
  const handleSaveRegularizacion = async () => {
    if (!regularizarAsignacion || isSubmitting) return

    // Flujo separado para devoluciones virtuales (tabla devoluciones, no asignaciones)
    if ((regularizarAsignacion as any).esDevolucion) {
      setIsSubmitting(true)
      try {
        const devId = (regularizarAsignacion as any).devolucionId || regularizarAsignacion.id
        const usuario = profile?.full_name || 'Sistema'

        // Resolver nombre del conductor seleccionado
        const conductorId = regularizarData.horario === 'todo_dia'
          ? regularizarData.conductor_cargo_id
          : regularizarData.conductor_diurno_id
        const conductorInfo = conductorId ? conductoresDisponibles.find((c: any) => c.id === conductorId) : null
        const conductorNombre = conductorInfo ? `${conductorInfo.nombres || ''} ${conductorInfo.apellidos || ''}`.trim() : (regularizarAsignacion as any)._conductorNombre || null

        const devUpdate: Record<string, unknown> = {
          vehiculo_id: regularizarData.vehiculo_id || regularizarAsignacion.vehiculo_id,
          conductor_id: conductorId || null,
          conductor_nombre: conductorNombre,
          estado: regularizarData.estado === 'finalizada' || regularizarData.estado === 'completada' ? 'completado' : regularizarData.estado === 'cancelada' ? 'cancelado' : 'pendiente',
          observaciones: regularizarData.notas || null,
          fecha_programada: regularizarData.fecha_inicio ? timestampDesdeInputART(regularizarData.fecha_inicio) : undefined,
          fecha_devolucion: regularizarData.fecha_fin ? timestampDesdeInputART(regularizarData.fecha_fin) : null,
          sede_id: regularizarData.sede_id || undefined,
        }
        // Remover campos undefined
        Object.keys(devUpdate).forEach(k => devUpdate[k] === undefined && delete devUpdate[k])

        const { error: devError } = await (supabase as any).from('devoluciones').update(devUpdate).eq('id', devId)
        if (devError) throw devError

        // Persistir documento en programaciones_onboarding (es donde se lee al cargar la tabla)
        const docModal = regularizarData.horario === 'todo_dia'
          ? regularizarData.documento_cargo
          : regularizarData.documento_diurno
        if (docModal) {
          // Mapear formato del modal (CARTA_OFERTA, ANEXO, N/A) al formato de programación (carta_oferta, anexo, na)
          const docDB = docModal === 'CARTA_OFERTA' ? 'carta_oferta' : docModal === 'ANEXO' ? 'anexo' : 'na'
          // Obtener programacion_id de la devolución
          const { data: devRow } = await (supabase as any)
            .from('devoluciones')
            .select('programacion_id')
            .eq('id', devId)
            .single()
          if (devRow?.programacion_id) {
            await (supabase as any)
              .from('programaciones_onboarding')
              .update({ tipo_documento: docDB, documento_diurno: docDB, documento_nocturno: docDB })
              .eq('id', devRow.programacion_id)
          }
        }

        showSuccess('Devolución Editada', `Datos actualizados por ${usuario}`)
        setShowRegularizarModal(false)
        setRegularizarAsignacion(null)
        loadAsignaciones()
      } catch (err: any) {
        showError('Error', err.message || 'Error al editar la devolución')
      } finally {
        setIsSubmitting(false)
      }
      return
    }

    setIsSubmitting(true)
    try {
      const ahora = new Date().toISOString()
      const fechaHoy = new Date().toLocaleDateString('es-AR')
      const usuario = profile?.full_name || 'Sistema'

      // ==========================================
      // 1. Construir traza de cambios (sin query extra, usa datos de asignacion_conductores ya cargados)
      // ==========================================
      const cambios: string[] = []
      const conductoresAsig = (regularizarAsignacion.asignaciones_conductores || []) as any[]
      const esAsigFinalizada = regularizarAsignacion.estado === 'finalizada' || regularizarAsignacion.estado === 'completada'
      const esActivoCond = (c: any) => c.estado === 'asignado' || c.estado === 'activo' || (esAsigFinalizada && c.estado === 'completado')

      // Detectar cambio de vehículo
      if (regularizarData.vehiculo_id && regularizarData.vehiculo_id !== regularizarAsignacion.vehiculo_id) {
        const vehiculoAnterior = vehiculosDisponibles.find(v => v.id === regularizarAsignacion.vehiculo_id)
        const vehiculoNuevo = vehiculosDisponibles.find(v => v.id === regularizarData.vehiculo_id)
        cambios.push(`Vehículo: ${vehiculoAnterior?.patente || 'Desconocido'} → ${vehiculoNuevo?.patente || 'Desconocido'}`)
      }

      // Detectar cambio de modalidad
      if (regularizarData.horario && regularizarData.horario !== regularizarAsignacion.horario) {
        cambios.push(`Modalidad: ${regularizarAsignacion.horario} → ${regularizarData.horario}`)
      }

      // Detectar cambio de estado
      if (regularizarData.estado && regularizarData.estado !== regularizarAsignacion.estado) {
        cambios.push(`Estado: ${regularizarAsignacion.estado} → ${regularizarData.estado}`)
      }

      // Detectar cambios de conductores usando Map O(1)
      const getNombreConductor = (id: string) => {
        return getConductorDisplay(id) || 'Desconocido'
      }
      const getAnterior = (horarioFiltro: string[]) => {
        const c = conductoresAsig.find((ac: any) => horarioFiltro.includes(ac.horario) && esActivoCond(ac))
        return c ? { id: c.conductor_id, nombre: c.conductores ? `${c.conductores.apellidos || ''}, ${c.conductores.nombres || ''}`.trim() : 'Desconocido' } : null
      }

      if (regularizarData.horario === 'turno') {
        const diurnoAnt = getAnterior(['diurno', 'DIURNO', 'D'])
        const nocturnoAnt = getAnterior(['nocturno', 'NOCTURNO', 'N'])
        if (regularizarData.conductor_diurno_id !== (diurnoAnt?.id || '')) {
          cambios.push(`Diurno: ${diurnoAnt?.nombre || 'Vacante'} → ${regularizarData.conductor_diurno_id ? getNombreConductor(regularizarData.conductor_diurno_id) : 'Vacante'}`)
        }
        if (regularizarData.conductor_nocturno_id !== (nocturnoAnt?.id || '')) {
          cambios.push(`Nocturno: ${nocturnoAnt?.nombre || 'Vacante'} → ${regularizarData.conductor_nocturno_id ? getNombreConductor(regularizarData.conductor_nocturno_id) : 'Vacante'}`)
        }
      } else if (regularizarData.horario === 'todo_dia') {
        const cargoAnt = getAnterior(['todo_dia', 'A CARGO', 'cargo'])
        if (regularizarData.conductor_cargo_id !== (cargoAnt?.id || '')) {
          cambios.push(`Conductor: ${cargoAnt?.nombre || 'Sin asignar'} → ${regularizarData.conductor_cargo_id ? getNombreConductor(regularizarData.conductor_cargo_id) : 'Sin asignar'}`)
        }
      }

      // ==========================================
      // 2. Construir datos de actualización
      // ==========================================
      const updateData: Record<string, unknown> = {
        updated_by: usuario
      }

      // Solo se escribe si el usuario realmente lo cambio, comparando contra el
      // mismo formato ART que se cargo en el form. Si no cambio, no se toca: el
      // instante guardado (segundos y milisegundos incluidos) queda intacto.
      const inicioOriginal = inputDateTimeART(regularizarAsignacion.fecha_inicio)
      if (regularizarData.fecha_inicio && regularizarData.fecha_inicio !== inicioOriginal) {
        updateData.fecha_inicio = timestampDesdeInputART(regularizarData.fecha_inicio)
        cambios.push(`Entrega: ${etiquetaFechaHoraART(regularizarAsignacion.fecha_inicio)} → ${etiquetaFechaHoraART(timestampDesdeInputART(regularizarData.fecha_inicio))}`)
      }
      // A fecha_fin le faltaba el "si cambio": se reescribia en CADA guardado,
      // aunque el usuario solo hubiera tocado una nota, y perdia la hora real.
      const finOriginal = inputDateTimeART(regularizarAsignacion.fecha_fin)
      if (regularizarData.fecha_fin !== finOriginal) {
        const nuevoFin = regularizarData.fecha_fin ? timestampDesdeInputART(regularizarData.fecha_fin) : null
        updateData.fecha_fin = nuevoFin
        cambios.push(`Fin: ${etiquetaFechaHoraART(regularizarAsignacion.fecha_fin)} → ${etiquetaFechaHoraART(nuevoFin)}`)
      }
      if (regularizarData.vehiculo_id && regularizarData.vehiculo_id !== regularizarAsignacion.vehiculo_id) {
        updateData.vehiculo_id = regularizarData.vehiculo_id
      }
      if (regularizarData.horario && regularizarData.horario !== regularizarAsignacion.horario) {
        updateData.horario = regularizarData.horario
      }
      if (regularizarData.estado && regularizarData.estado !== regularizarAsignacion.estado) {
        updateData.estado = regularizarData.estado
      }
      if (regularizarData.sede_id) {
        updateData.sede_id = regularizarData.sede_id
      }

      // Agregar traza de cambios a las notas
      const notasBase = regularizarData.notas || regularizarAsignacion.notas || ''
      if (cambios.length > 0) {
        const traza = `\n[EDITADO ${fechaHoy} por ${usuario}] ${cambios.join(' | ')}`
        updateData.notas = notasBase + traza
      } else if (regularizarData.notas !== regularizarAsignacion.notas) {
        updateData.notas = regularizarData.notas
      }

      // ==========================================
      // 3. Ejecutar UPDATE asignacion + soft-delete + INSERT conductores EN PARALELO
      // ==========================================
      const estadoConductorNuevo = (regularizarData.estado === 'activa' || regularizarData.estado === 'activo') ? 'activo' : 'asignado'
      const nuevoConductores: any[] = []

      if (regularizarData.horario === 'turno') {
        if (regularizarData.conductor_diurno_id) {
          nuevoConductores.push({
            asignacion_id: regularizarAsignacion.id,
            conductor_id: regularizarData.conductor_diurno_id,
            horario: 'diurno',
            estado: estadoConductorNuevo,
            documento: regularizarData.documento_diurno || 'N/A'
          })
        }
        if (regularizarData.conductor_nocturno_id) {
          nuevoConductores.push({
            asignacion_id: regularizarAsignacion.id,
            conductor_id: regularizarData.conductor_nocturno_id,
            horario: 'nocturno',
            estado: estadoConductorNuevo,
            documento: regularizarData.documento_nocturno || 'N/A'
          })
        }
      } else if (regularizarData.horario === 'todo_dia') {
        if (regularizarData.conductor_cargo_id) {
          nuevoConductores.push({
            asignacion_id: regularizarAsignacion.id,
            conductor_id: regularizarData.conductor_cargo_id,
            horario: 'todo_dia',
            estado: estadoConductorNuevo,
            documento: regularizarData.documento_cargo || 'N/A'
          })
        }
      }

      // Verificar si los conductores realmente cambiaron antes de recrearlos
      // Consultar estado REAL de la BD (no confiar en datos locales que pueden estar desactualizados)
      const { data: conductoresActualesBD } = await (supabase as any)
        .from('asignaciones_conductores')
        .select('id, conductor_id, horario, estado, documento')
        .eq('asignacion_id', regularizarAsignacion.id)
        .in('estado', esAsigFinalizada ? ['asignado', 'activo', 'completado'] : ['asignado', 'activo'])
      const conductoresActuales = (conductoresActualesBD || []) as any[]

      // Comparar conductor_id + horario (case-insensitive) para detectar cambios reales
      const conductoresCambiaron = conductoresActuales.length !== nuevoConductores.length ||
        nuevoConductores.some((n: any) => {
          const actual = conductoresActuales.find((a: any) =>
            a.conductor_id === n.conductor_id &&
            a.horario?.toLowerCase() === n.horario?.toLowerCase()
          )
          return !actual
        })

      // UPDATE asignacion
      const { error: updateError2 } = await (supabase as any).from('asignaciones').update(updateData).eq('id', regularizarAsignacion.id)
      if (updateError2) throw updateError2

      // Solo recrear conductores si cambiaron
      if (conductoresCambiaron && nuevoConductores.length > 0) {
        // Identificar conductores que se mantienen (mismo conductor_id, sin importar horario)
        const conductoresQueSeQuedan = conductoresActuales.filter((a: any) =>
          nuevoConductores.find((n: any) => n.conductor_id === a.conductor_id)
        )
        const conductoresAReemplazar = conductoresActuales.filter((a: any) =>
          !nuevoConductores.find((n: any) => n.conductor_id === a.conductor_id)
        )

        // Soft-delete todos los que no se mantienen
        if (conductoresAReemplazar.length > 0) {
          const idsAReemplazar = conductoresAReemplazar.map((c: any) => c.id)
          const { error: softDeleteError } = await (supabase as any)
            .from('asignaciones_conductores')
            .update({ estado: 'reemplazado', fecha_fin: ahora })
            .in('id', idsAReemplazar)
          if (softDeleteError) throw softDeleteError
        }

        // Para los que se quedan: actualizar horario y documento si cambiaron
        for (const actual of conductoresQueSeQuedan) {
          const nuevo = nuevoConductores.find((n: any) => n.conductor_id === actual.conductor_id)
          if (nuevo && (actual.horario?.toLowerCase() !== nuevo.horario?.toLowerCase() || actual.documento !== nuevo.documento)) {
            await (supabase as any)
              .from('asignaciones_conductores')
              .update({ horario: nuevo.horario, documento: nuevo.documento, estado: nuevo.estado })
              .eq('id', actual.id)
          }
        }

        // Si A CARGO tiene duplicados que se quedaron, soft-delete los extras (dejar solo el más reciente)
        if (regularizarData.horario === 'todo_dia' && conductoresQueSeQuedan.length > 1) {
          const extras = conductoresQueSeQuedan.slice(0, -1)
          const idsExtras = extras.map((c: any) => c.id)
          await (supabase as any)
            .from('asignaciones_conductores')
            .update({ estado: 'reemplazado', fecha_fin: ahora })
            .in('id', idsExtras)
        }

        // Solo insertar conductores que no existen en BD (por conductor_id)
        const idsQueSeQuedan = new Set(conductoresQueSeQuedan.map((c: any) => c.conductor_id))
        const conductoresAInsertar = nuevoConductores.filter((n: any) => !idsQueSeQuedan.has(n.conductor_id))
        if (conductoresAInsertar.length > 0) {
          const { error: insertError } = await (supabase.from('asignaciones_conductores') as any).insert(conductoresAInsertar)
          if (insertError) throw insertError
        }
      } else if (!conductoresCambiaron) {
        // Conductores no cambiaron - solo actualizar documento si cambió
        for (const ac of conductoresActuales) {
          const nuevo = nuevoConductores.find((n: any) => n.conductor_id === ac.conductor_id)
          if (nuevo && nuevo.documento !== ac.documento) {
            await (supabase as any)
              .from('asignaciones_conductores')
              .update({ documento: nuevo.documento })
              .eq('id', ac.id)
          }
        }
      }

      showSuccess('Regularizado', 'Los datos de la asignación han sido actualizados correctamente.')

      // Historial: regularización del vehículo
      if (regularizarAsignacion.vehiculo_id) {
        registrarHistorialVehiculo({
          vehiculoId: regularizarAsignacion.vehiculo_id,
          tipoEvento: 'regularizacion',
          detalles: {
            patente: regularizarAsignacion.vehiculos?.patente,
            codigo: regularizarAsignacion.codigo,
            cambios,
          },
          modulo: 'asignaciones',
          sedeId: regularizarData.sede_id || sedeActualId,
        })
      }
      // Historial: conductores anteriores completados por regularización
      for (const ac of conductoresAsig) {
        if (ac.conductor_id && esActivoCond(ac)) {
          registrarHistorialConductor({
            conductorId: ac.conductor_id,
            tipoEvento: 'regularizacion',
            detalles: {
              patente: regularizarAsignacion.vehiculos?.patente,
              codigo: regularizarAsignacion.codigo,
              cambios,
            },
            modulo: 'asignaciones',
            sedeId: regularizarData.sede_id || sedeActualId,
          })
        }
      }

      setShowRegularizarModal(false)
      setRegularizarAsignacion(null)
      loadAsignaciones()
    } catch (err: any) {
      showError('Error', err.message || 'Error al regularizar la asignación')
    } finally {
      setIsSubmitting(false)
    }
  }

  // Activar asignación directamente cuando todos los conductores ya confirmaron
  const handleActivarAsignacionDirecta = async () => {
    if (isSubmitting || !selectedAsignacion) return
    setIsSubmitting(true)
    const avisos: string[] = []
    try {
      const usuario = profile?.full_name || 'Sistema'
      // Conductores de esta asignación (todos ya confirmados); los cancelados no cuentan
      const conductoresAsig = (selectedAsignacion.asignaciones_conductores || [])
        .filter(ac => ac.conductor_id && ac.estado !== 'cancelado')
      const conductoresIds = conductoresAsig.map(ac => ac.conductor_id)

      // Mismo paso único que "Confirmar" (A2: sql/confirmar_asignacion_atomica.sql).
      // Este botón aparece cuando los conductores ya figuran confirmados, por ejemplo al
      // reintentar una confirmación que se cortó: no hay filas nuevas que confirmar.
      const resultado = await confirmarAsignacionAtomica(
        selectedAsignacion.id,
        [],
        confirmComentarios || selectedAsignacion.notas || null,
        usuario,
      )
      avisos.push(...resultado.programadas_pendientes)

      // ── Desde acá la asignación ya está activa: lo que falla se avisa, no frena ──

      // Actualizar estado del vehículo a EN_USO
      const { data: estadoEnUso } = await supabase
        .from('vehiculos_estados')
        .select('id')
        .eq('codigo', 'EN_USO')
        .single() as unknown as { data: { id: string } | null }

      if (estadoEnUso && selectedAsignacion.vehiculo_id) {
        const { error: errEnUso } = await actualizarEstadoVehiculo(
          selectedAsignacion.vehiculo_id, estadoEnUso.id, 'Asignación activada')
        if (errEnUso) avisos.push(`No se pudo pasar el vehículo a EN USO (${errEnUso.message}).`)
      } else if (selectedAsignacion.vehiculo_id) {
        avisos.push('No se pudo pasar el vehículo a EN USO.')
      }

      // Turnos ocupados del vehículo (igual que "Confirmar")
      if (selectedAsignacion.fecha_programada) {
        const fechaProgramada = fechaISOART(selectedAsignacion.fecha_programada) ?? String(selectedAsignacion.fecha_programada).slice(0, 10)
        const avisoTurnos = await registrarTurnosOcupados(
          selectedAsignacion.vehiculo_id,
          fechaProgramada,
          conductoresAsig.map(ac => ({ id: ac.id, horario: ac.horario })),
        )
        if (avisoTurnos) avisos.push(avisoTurnos)
      }

      // Control final: los conductores no deben seguir vigentes en otra asignación
      avisos.push(...await conductoresVigentesEnOtraAsignacion(conductoresIds, selectedAsignacion.id))

      if (avisos.length > 0) {
        await mostrarAvisosConfirmacion('La asignación está ahora ACTIVA.', avisos)
      } else {
        showSuccess('Activado', 'La asignación está ahora ACTIVA.')
      }

      // Historial: activación directa - vehículo EN_USO
      if (selectedAsignacion.vehiculo_id) {
        registrarHistorialVehiculo({
          vehiculoId: selectedAsignacion.vehiculo_id,
          tipoEvento: 'asignacion_activada',
          estadoNuevo: 'EN_USO',
          detalles: { patente: selectedAsignacion.vehiculos?.patente, codigo: selectedAsignacion.codigo },
          modulo: 'asignaciones',
          sedeId: sedeActualId,
        })
      }
      // Historial: conductores activados
      if (selectedAsignacion.asignaciones_conductores) {
        for (const ac of selectedAsignacion.asignaciones_conductores) {
          if (ac.conductor_id) {
            registrarHistorialConductor({
              conductorId: ac.conductor_id,
              tipoEvento: 'asignacion_activada',
              estadoNuevo: 'activo',
              detalles: { patente: selectedAsignacion.vehiculos?.patente, codigo: selectedAsignacion.codigo },
              modulo: 'asignaciones',
              sedeId: sedeActualId,
            })
          }
        }
      }

      setShowConfirmModal(false)
      setConfirmComentarios('')
      setSelectedAsignacion(null)
      loadAsignaciones()
    } catch (err: any) {
      showError('Error', err.message || 'Error al activar')
      // Refrescar para que la grilla muestre lo que sí se guardó antes del error
      loadAsignaciones()
    } finally {
      setIsSubmitting(false)
    }
  }

  // Dismiss confirm modal and reset state
  const handleDismissConfirmModal = () => {
    setShowConfirmModal(false)
    setConfirmComentarios('')
    setConductoresToConfirm([])
    setSelectedAsignacion(null)
  }

  // Dismiss cancel modal and reset state
  const handleDismissCancelModal = () => {
    setShowCancelModal(false)
    setCancelMotivo('')
    setSelectedAsignacion(null)
  }

  // Dismiss view modal and reset state
  const handleDismissViewModal = () => {
    setShowViewModal(false)
    setViewAsignacion(null)
  }

  // Dismiss regularizar modal and reset state
  const handleDismissRegularizarModal = () => {
    setShowRegularizarModal(false)
    setRegularizarAsignacion(null)
  }

  // Handle unconfirm conductor from view modal
  const handleUnconfirmFromViewModal = (acId: string) => {
    Alerta.fire({
      title: '¿Desconfirmar conductor?',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ff0033',
      confirmButtonText: 'Sí, desconfirmar'
    }).then((result) => {
      if (result.isConfirmed) {
        handleUnconfirmConductor(acId)
        setShowViewModal(false)
        setViewAsignacion(null)
      }
    })
  }

  // Handle cancel devolucion from actions menu
  const handleCancelDevolucion = async (devolucionId: string) => {
    const res = await Alerta.fire({
      title: '¿Eliminar devolución?',
      text: 'Esta acción eliminará la devolución permanentemente. Si fue creada desde Programaciones, podrás enviarla nuevamente.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ff0033',
      cancelButtonColor: '#6B7280',
      confirmButtonText: 'Sí, eliminar',
      cancelButtonText: 'Cancelar'
    })
    if (!res.isConfirmed) return
    const { error: cancelError } = await (supabase as any).from('devoluciones').update({
      estado: 'cancelado',
      observaciones: '[ELIMINADA] Eliminada por usuario',
    }).eq('id', devolucionId)
    if (cancelError) {
      showError('Error', cancelError.message || 'Error al cancelar devolución')
      return
    }
    showSuccess('Cancelada', 'Devolución cancelada')
    loadAsignaciones()
  }

  // Handle motivo detail click in table
  const handleShowMotivoDetalle = (motivo: string, detalle: { observaciones?: string; programadoPor?: string }) => {
    const labels: Record<string, string> = {
      entrega_auto: 'Entrega de auto',
      asignacion_companero: 'Asig. compañero',
      cambio_auto: 'Cambio de auto',
      asignacion_auto_cargo: 'Asig. auto a cargo',
      entrega_auto_cargo: 'Entrega a cargo',
      cambio_turno: 'Cambio de turno',
      devolucion_vehiculo: 'Devolución',
      recupero_vehiculo: 'Recupero',
      actualizacion_carta_oferta: 'Actualización carta oferta',
    }
    Alerta.fire({
      title: labels[motivo] || motivo,
      html: `
        <div style="text-align: left; font-size: 14px;">
          ${detalle.programadoPor ? `<p style="margin-bottom: 8px;"><strong>Programado por:</strong> ${detalle.programadoPor}</p>` : ''}
          ${detalle.observaciones ? `<p style="margin-bottom: 0;"><strong>Observaciones:</strong><br/>${detalle.observaciones}</p>` : '<p style="color: #9CA3AF;">Sin observaciones</p>'}
        </div>
      `,
      width: 400,
      showConfirmButton: true,
      confirmButtonText: 'Cerrar',
      confirmButtonColor: '#6B7280',
    })
  }

  const getStatusBadgeClass = (status: string) => {
    const classes: Record<string, string> = {
      programado: 'dt-badge dt-badge-yellow asig-badge-programado',
      activa: 'dt-badge dt-badge-green',
      finalizada: 'dt-badge dt-badge-gray',
      cancelada: 'dt-badge dt-badge-red'
    }
    return classes[status] || 'dt-badge dt-badge-gray'
  }

  const getStatusLabel = (status: string) => {
    const labels: Record<string, string> = {
      programado: 'Programado',
      activa: 'Activa',
      finalizada: 'Finalizada',
      cancelada: 'Cancelada'
    }
    return labels[status] || status
  }

  const getHorarioBadgeClass = (horario: string) => {
    return horario === 'todo_dia' ? 'dt-badge asig-badge-cargo' : 'dt-badge asig-badge-turno'
  }

  // Columnas para DataTable - headers simples para usar filtros automáticos
  // Cuentas Cabify / DiDi por fila. Un recupero no viene de una programación con cuentas:
  // a cada conductor se le toman las de su asignación en ese auto (la activa o, si ya se
  // cerró, la última), para que la columna no quede vacía.
  const cuentasPorFila = useMemo(() => {
    const mapa = new Map(cuentasPorAsignacion)
    const reales = asignaciones.filter(a => !(a as any).esRecupero && !(a as any).esDevolucion)
    const esActiva = (a: Asignacion) => a.estado === 'activa' || a.estado === 'activo'
    for (const r of asignaciones) {
      if (!(r as any).esRecupero) continue
      const delAuto = reales
        .filter(a => a.vehiculo_id === r.vehiculo_id)
        .sort((x, y) => Number(esActiva(y)) - Number(esActiva(x)) ||
          String(y.created_at || '').localeCompare(String(x.created_at || '')))
      const deConductor = (conductorId: string | undefined): CuentasTurno | undefined => {
        if (!conductorId) return undefined
        for (const a of delAuto) {
          const ac = (a.asignaciones_conductores || []).find(c => c.conductor_id === conductorId)
          const cuentas = ac ? cuentasPorAsignacion.get(a.id) : undefined
          if (cuentas) return ac?.horario === 'nocturno' ? cuentas.nocturno : cuentas.diurno
        }
        return undefined
      }
      const conds = r.asignaciones_conductores || []
      const id = (horario: string) => conds.find(c => c.horario === horario)?.conductor_id
      const vacio: CuentasTurno = { cabify: null, didi: null }
      mapa.set(r.id, r.horario === 'turno'
        ? { diurno: deConductor(id('diurno')) || vacio, nocturno: deConductor(id('nocturno')) || vacio }
        : { diurno: deConductor(id('todo_dia')) || vacio, nocturno: vacio })
    }
    return mapa
  }, [asignaciones, cuentasPorAsignacion])

  const columns = useMemo<ColumnDef<ExpandedAsignacion, any>[]>(() => [
    {
      accessorFn: (row) => `${row.vehiculos?.patente || ''} ${row.horario === 'todo_dia' ? 'A CARGO' : 'TURNO'}`,
      id: 'vehiculo',
      header: 'Vehículo',
      cell: ({ row }) => {
        const badgeModalidad = (
          <span className={getHorarioBadgeClass(row.original.horario)} style={{ fontSize: '10px', padding: '1px 6px' }}>
            {row.original.horario === 'todo_dia' ? 'A CARGO' : 'TURNO'}
          </span>
        )
        // Cambio de auto: arriba el vehículo que se entrega, debajo el que se
        // devuelve y al final la modalidad. Apilado y compacto para que la
        // columna mantenga el ancho de las demás filas y la fila no crezca.
        const patenteCambio = row.original.motivo === 'cambio_auto'
          ? row.original.motivoDetalle?.vehiculoCambioPatente
          : ''
        if (patenteCambio) {
          const modeloCambio = row.original.motivoDetalle?.vehiculoCambioModelo
          return (
            <div className="asig-vehiculo-cambio">
              <div>
                <PatenteBadge patente={row.original.vehiculos?.patente} size="sm" title="Vehículo que se entrega" />
              </div>
              <div
                className="asig-vehiculo-cambio-fila"
                title={`Cambio por ${patenteCambio}${modeloCambio ? ` (${modeloCambio})` : ''}`}
              >
                <ArrowLeftRight size={10} className="asig-vehiculo-cambio-icono" />
                <PatenteBadge patente={patenteCambio} size="sm" className="asig-patente-cambio" />
              </div>
              <span>
                <span className={`${getHorarioBadgeClass(row.original.horario)} asig-vehiculo-cambio-modalidad`}>
                  {row.original.horario === 'todo_dia' ? 'A CARGO' : 'TURNO'}
                </span>
                {vehiculosRC.has(row.original.vehiculo_id) && <RcBadge style={{ marginLeft: 2 }} />}
              </span>
            </div>
          )
        }
        return (
          <div>
            <div>
              <PatenteBadge patente={row.original.vehiculos?.patente} size="sm" />
            </div>
            {badgeModalidad}
            {vehiculosRC.has(row.original.vehiculo_id) && <RcBadge style={{ marginLeft: 2 }} />}
          </div>
        )
      }
    },
    {
      id: 'motivo',
      header: 'Motivo',
      accessorFn: (row) => {
        const labels: Record<string, string> = {
          entrega_auto: 'Entrega de auto',
          asignacion_companero: 'Asig. compañero',
          cambio_auto: 'Cambio de auto',
          asignacion_auto_cargo: 'Asig. auto a cargo',
          entrega_auto_cargo: 'Entrega a cargo',
          cambio_turno: 'Cambio de turno',
          devolucion_vehiculo: 'Devolución',
          recupero_vehiculo: 'Recupero',
          actualizacion_carta_oferta: 'Actualización carta oferta',
        }
        return row.motivo ? (labels[row.motivo] || row.motivo) : '-'
      },
      cell: ({ row }) => {
        const motivo = row.original.motivo
        if (!motivo) return <span className="text-muted">-</span>
        const labels: Record<string, string> = {
          entrega_auto: 'Entrega de auto',
          asignacion_companero: 'Asig. compañero',
          cambio_auto: 'Cambio de auto',
          asignacion_auto_cargo: 'Asig. auto a cargo',
          entrega_auto_cargo: 'Entrega a cargo',
          cambio_turno: 'Cambio de turno',
          devolucion_vehiculo: 'Devolución',
          recupero_vehiculo: 'Recupero',
          // Corto en la tabla para no ensanchar la columna (el detalle muestra el nombre completo)
          actualizacion_carta_oferta: 'Act. carta oferta',
        }
        const detalle = row.original.motivoDetalle
        const tieneDetalle = detalle && (detalle.observaciones || detalle.programadoPor)
        return (
          <span
            style={{ fontSize: '12px', fontWeight: 500, cursor: tieneDetalle ? 'pointer' : 'default', textDecoration: tieneDetalle ? 'underline dotted' : 'none' }}
            onClick={tieneDetalle ? () => handleShowMotivoDetalle(motivo, detalle!) : undefined}
          >
            {labels[motivo] || motivo}
          </span>
        )
      }
    },
    {
      id: 'asignados',
      header: 'Asignados',
      accessorFn: (row) => {
        if (row.esDevolucion) return (row as any)._conductorNombre || row.conductorCargo?.nombre || ''
        if (row.horario === 'todo_dia' || !row.horario) {
          return row.conductorCargo?.nombre || ''
        }
        const d = row.conductoresTurno?.diurno?.nombre || ''
        const n = row.conductoresTurno?.nocturno?.nombre || ''
        return `${d} ${n}`.trim()
      },
      cell: ({ row }) => {
        const { conductoresTurno, conductorCargo, horario } = row.original

        // Si es DEVOLUCIÓN, mostrar conductor con badge D/N si es TURNO
        if (row.original.esDevolucion) {
          const nombre = (row.original as any)._conductorNombre || conductorCargo?.nombre || 'Sin conductor'
          const turnoCond = row.original.asignaciones_conductores?.[0]?.horario
          if (horario === 'turno' && (turnoCond === 'diurno' || turnoCond === 'nocturno')) {
            return (
              <div className="asig-conductores-compact">
                <span className={`asig-conductor-turno asig-turno-${turnoCond}`}>
                  <TurnoBadge turno={turnoCond} size={12} />
                  {nombre}
                </span>
              </div>
            )
          }
          return <span className="asig-conductor-compacto">{nombre}</span>
        }

        // Si es A CARGO, mostrar solo el conductor
        if (horario === 'todo_dia' || !horario) {
          if (conductorCargo) {
            // Si está cancelado, mostrar con estilo tachado
            if (conductorCargo.cancelado) {
              return (
                <span className="asig-conductor-compacto asig-conductor-turno" style={{ textDecoration: 'line-through', color: 'var(--color-error)', opacity: 0.7 }} title="Conductor cancelado">
                  <TurnoBadge turno="a_cargo" size={12} />
                  {conductorCargo.nombre}
                </span>
              )
            }
            return (
              <span className="asig-conductor-compacto asig-conductor-turno">
                <TurnoBadge turno="a_cargo" size={12} />
                {conductorCargo.nombre}
                {esConductorNuevo(row.original, conductorCargo.id, primerasAsignaciones) && <PuntoNuevo />}
              </span>
            )
          }
          return <span className="asig-sin-conductor">Sin asignar</span>
        }

        // Si es TURNO, mostrar ambos conductores compacto
        const diurno = conductoresTurno?.diurno
        const nocturno = conductoresTurno?.nocturno

        return (
          <div className="asig-conductores-compact">
            <span 
              className={diurno ? 'asig-conductor-turno asig-turno-diurno' : 'asig-turno-vacante asig-turno-diurno'}
              style={diurno?.cancelado ? { textDecoration: 'line-through', color: 'var(--color-error)', opacity: 0.7 } : undefined}
              title={diurno?.cancelado ? 'Conductor cancelado' : undefined}
            >
              <TurnoBadge turno="diurno" size={12} />
              {diurno ? diurno.nombre : 'Vacante'}
              {diurno && esConductorNuevo(row.original, diurno.id, primerasAsignaciones) && <PuntoNuevo />}
            </span>
            <span 
              className={nocturno ? 'asig-conductor-turno asig-turno-nocturno' : 'asig-turno-vacante asig-turno-nocturno'}
              style={nocturno?.cancelado ? { textDecoration: 'line-through', color: 'var(--color-error)', opacity: 0.7 } : undefined}
              title={nocturno?.cancelado ? 'Conductor cancelado' : undefined}
            >
              <TurnoBadge turno="nocturno" size={12} />
              {nocturno ? nocturno.nombre : 'Vacante'}
              {nocturno && esConductorNuevo(row.original, nocturno.id, primerasAsignaciones) && <PuntoNuevo />}
            </span>
          </div>
        )
      }
    },
    {
      id: 'cuentas_apps',
      header: 'Cabify / DiDi',
      enableSorting: false,
      // Texto para la búsqueda / filtro: "Cabify", "DiDi" o "Cabify DiDi" por turno
      accessorFn: (row) => {
        const c = cuentasPorFila.get(row.id)
        const texto = (conductorId: string | undefined, cuentas: CuentasTurno | undefined) => {
          const apps = appsDelTurno(conductorId ? appsPagoPorConductor.get(conductorId) : undefined, cuentas)
          return [apps?.cabify && 'Cabify', apps?.didi && 'DiDi'].filter(Boolean).join(' ')
        }
        const partes = row.horario === 'turno'
          ? [texto(row.conductoresTurno?.diurno?.id, c?.diurno), texto(row.conductoresTurno?.nocturno?.id, c?.nocturno)]
          : [texto(row.conductorCargo?.id, c?.diurno)]
        return partes.filter(Boolean).join(' ') || '-'
      },
      cell: ({ row }) => {
        const a = row.original
        if (a.esDevolucion) return <span className="text-muted">-</span>
        const cuentas = cuentasPorFila.get(a.id)
        const filaApps = (conductorId: string | undefined, turno: CuentasTurno | undefined, key: string) => {
          const apps = conductorId
            ? appsDelTurno(appsPagoPorConductor.get(conductorId), turno)
            : null
          return (
            <span key={key} className="asig-cuentas-fila">
              {apps ? (
                <>
                  {apps.cabify && <LogoCabify alto={10} />}
                  {apps.didi && <LogoDidi alto={10} />}
                </>
              ) : (
                <span className="text-muted">-</span>
              )}
            </span>
          )
        }
        if (a.horario === 'turno') {
          return (
            <div className="asig-conductores-compact">
              {filaApps(a.conductoresTurno?.diurno?.id, cuentas?.diurno, 'd')}
              {filaApps(a.conductoresTurno?.nocturno?.id, cuentas?.nocturno, 'n')}
            </div>
          )
        }
        return filaApps(a.conductorCargo?.id || undefined, cuentas?.diurno, 'c')
      }
    },
    {
      id: 'cita_programada',
      header: 'Cita',
      accessorFn: (row) => {
        // Devolver YYYY-MM-DD en zona local para que el filtro de fechas del DataTable
        // (que parsea con new Date("YYYY-MM-DD") en UTC) no caiga 1 día atrás por el offset AR.
        if (!row.fecha_programada) return '-'
        return getLocalDateStr(row.fecha_programada)
      },
      sortingFn: (rowA, rowB) => {
        const fechaA = rowA.original.fecha_programada ? new Date(rowA.original.fecha_programada).getTime() : 0
        const fechaB = rowB.original.fecha_programada ? new Date(rowB.original.fecha_programada).getTime() : 0
        return fechaA - fechaB
      },
      cell: ({ row }) => {
        const fechaProg = row.original.fecha_programada
        if (!fechaProg) return <span className="text-muted">-</span>
        const fechaStr = formatFecha(fechaProg)
        const horaStr = formatHora(fechaProg)
        return (
          <div style={{ fontSize: '11px', lineHeight: '1.3' }}>
            <div>{fechaStr}</div>
            <div style={{ color: 'var(--text-secondary)' }}>{horaStr}</div>
          </div>
        )
      }
    },
    {
      id: 'entrega_real',
      header: 'Entrega',
      accessorFn: (row) => {
        // Devolver YYYY-MM-DD en zona local para evitar el bug de zona horaria del filtro.
        const fechaRef = row.fecha_inicio || row.fecha_programada
        if (!fechaRef) return '-'
        return getLocalDateStr(fechaRef)
      },
      cell: ({ row }) => {
        const fechaInicio = row.original.fecha_inicio
        // Sin fecha_inicio la asignación aún no se activó: la entrega real todavía no ocurrió
        if (!fechaInicio) {
          // Cancelada antes de entregar: nunca va a tener entrega
          const textoSinEntrega = row.original.estado === 'cancelada' ? 'N/A' : 'Pendiente'
          return (
            <span style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>{textoSinEntrega}</span>
          )
        }
        return (
          <div style={{ fontSize: '11px', lineHeight: '1.3' }}>
            <div style={{ color: 'var(--color-success)' }}>{formatFecha(fechaInicio)}</div>
            <div style={{ color: 'var(--text-secondary)' }}>{formatHora(fechaInicio)}</div>
          </div>
        )
      }
    },
    {
      id: 'tipo_documento',
      header: 'Doc.',
      accessorFn: (row) => {
        const esFinalizadaOCancelada = row.estado === 'finalizada' || row.estado === 'completada' || row.estado === 'cancelada'
        const conductores = (row.asignaciones_conductores || []).filter((c: any) =>
          c.estado === 'asignado' || c.estado === 'activo' || (esFinalizadaOCancelada && c.estado === 'completado')
        )
        const documentos = [...new Set(conductores.map((c: any) => c.documento).filter(Boolean))]
        if (documentos.length === 0) return '-'
        const primerDoc = documentos.includes('CARTA_OFERTA') ? 'CARTA_OFERTA'
          : documentos.includes('ANEXO') ? 'ANEXO'
          : documentos[0]
        return primerDoc === 'CARTA_OFERTA' ? 'C.Oferta' : primerDoc === 'ANEXO' ? 'Anexo' : 'N/A'
      },
      cell: ({ row }) => {
        const esFinalizadaOCancelada = row.original.estado === 'finalizada' || row.original.estado === 'completada' || row.original.estado === 'cancelada'
        const conductores = (row.original.asignaciones_conductores || []).filter((c: any) =>
          c.estado === 'asignado' || c.estado === 'activo' || (esFinalizadaOCancelada && c.estado === 'completado')
        )
        if (conductores.length === 0) return <span className="text-muted">-</span>

        // Para A CARGO: mostrar solo 1 badge (el último conductor activo)
        const esCargo = row.original.horario === 'todo_dia'
        const listaDoc = esCargo ? [conductores[conductores.length - 1]] : (() => {
          const diurnos = conductores.filter((c: any) => c.horario === 'diurno')
          const nocturnos = conductores.filter((c: any) => c.horario === 'nocturno')
          const result: any[] = []
          if (diurnos.length > 0) result.push(diurnos[diurnos.length - 1])
          if (nocturnos.length > 0) result.push(nocturnos[nocturnos.length - 1])
          return result
        })()

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            {listaDoc.map((c: any, idx: number) => {
              const doc = c.documento
              const label = doc === 'CARTA_OFERTA' ? 'C.Oferta' : doc === 'ANEXO' ? 'Anexo' : 'N/A'
              const badgeClass = doc === 'CARTA_OFERTA' ? 'asig-doc-carta' : doc === 'ANEXO' ? 'asig-doc-anexo' : 'asig-doc-na'
              return (
                <span
                  key={idx}
                  className={`asig-documento-badge ${badgeClass}`}
                  style={{ fontSize: '10px', padding: '1px 4px' }}
                >
                  {label}
                </span>
              )
            })}
          </div>
        )
      }
    },
    {
      id: 'fecha_fin',
      header: 'Fin',
      accessorFn: (row) => {
        // Devolver YYYY-MM-DD en zona local; sino el filtro de fechas del DataTable
        // compara un timestamp UTC contra un toDate ajustado en local time y rechaza filas válidas.
        if (!row.fecha_fin) return ''
        return getLocalDateStr(row.fecha_fin)
      },
      sortingFn: (rowA, rowB) => {
        const a = rowA.original.fecha_fin ? new Date(rowA.original.fecha_fin).getTime() : 0
        const b = rowB.original.fecha_fin ? new Date(rowB.original.fecha_fin).getTime() : 0
        return a - b
      },
      cell: ({ row }) => {
        if (!row.original.fecha_fin) return <span style={{ fontSize: '11px' }}>-</span>
        const fechaFin = row.original.fecha_fin
        return (
          <span style={{ fontSize: '11px' }}>
            {formatFecha(fechaFin)}
            <span style={{ display: 'block', fontSize: '9px', color: 'var(--text-tertiary)' }}>
              {formatHora(fechaFin)}
            </span>
          </span>
        )
      }
    },
    {
      id: 'capitan',
      header: 'Capitán',
      // Guía responsable del vehículo (vehiculos.guia_responsable). Si el auto no tiene,
      // el capitán del conductor asignado (conductores.guia): primero los que siguen en
      // la asignación, después cualquiera de los que estuvieron.
      accessorFn: (row) => {
        const delAuto = capitanPorVehiculo.get(row.vehiculo_id)
        if (delAuto) return delAuto
        const conds = (row.asignaciones_conductores || []) as Array<{ conductor_id?: string | null; estado?: string | null }>
        const ordenados = [
          ...conds.filter(c => c.estado !== 'cancelado' && c.estado !== 'completado'),
          ...conds,
        ]
        for (const c of ordenados) {
          const guia = c.conductor_id ? capitanPorConductor.get(String(c.conductor_id)) : undefined
          if (guia) return guia
        }
        return '-'
      },
      cell: ({ getValue, row }) => {
        const capitan = getValue() as string
        if (capitan === '-') return <span className="text-muted">-</span>
        const delConductor = !capitanPorVehiculo.get(row.original.vehiculo_id)
        // Solo el nombre (Ali, Carla, Eunice) para que la columna ocupe poco; completo en el tooltip
        return (
          <span
            style={{ fontSize: '12px' }}
            title={delConductor ? `${capitan} (capitán del conductor; el auto no tiene capitán)` : capitan}
          >
            {capitan.trim().split(/\s+/)[0]}
          </span>
        )
      }
    },
    {
      accessorKey: 'estado',
      header: 'Estado',
      cell: ({ row }) => {
        const conductores = (row.original.asignaciones_conductores || []).filter((c: any) =>
          c.estado === 'asignado' || c.estado === 'activo' || c.estado === 'completado'
        )
        // Para TURNO con 2 conductores en estado programado: mostrar badges individuales si tienen estados diferentes
        if (conductores.length > 1 && row.original.horario === 'turno' && row.original.estado === 'programado') {
          const labels = conductores.map((c: any) => c.confirmado ? 'Confirmado' : 'Pendiente')
          const todosIguales = labels.every(l => l === labels[0])
          if (!todosIguales) {
            const sorted = [...conductores].sort((a: any, b: any) => {
              if (a.horario === 'diurno') return -1
              if (b.horario === 'diurno') return 1
              return 0
            })
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                {sorted.map((c: any, idx: number) => (
                  <span key={idx} className={getStatusBadgeClass(c.confirmado ? 'activa' : 'programado')} style={{ fontSize: '10px', padding: '2px 6px' }}>
                    {c.confirmado ? 'Confirmado' : 'Pendiente'}
                  </span>
                ))}
              </div>
            )
          }
        }
        // Vacante ya se muestra en la columna ASIGNADOS, no duplicar en ESTADO
        return (
          <span className={getStatusBadgeClass(row.original.estado)} style={{ fontSize: '10px', padding: '2px 6px' }}>
            {getStatusLabel(row.original.estado)}
          </span>
        )
      }
    },
    {
      id: 'acciones',
      header: 'Acciones',
      enableSorting: false,
      cell: ({ row }) => {
        // Recupero: Confirmar / Reprogramar / Cancelar mientras está pendiente; siempre Ver detalles
        if (row.original.esRecupero && row.original.recuperoId) {
          const recuperoId = row.original.recuperoId
          const pendiente = row.original.estado === 'programado'
          return (
            <ActionsMenu
              actions={[
                ...(pendiente ? [
                  {
                    icon: <CheckCircle size={15} />,
                    label: 'Confirmar Recupero',
                    onClick: () => setRecuperoAccion({ accion: 'confirmar', recuperoId }),
                    disabled: !canEdit,
                    variant: 'success' as const,
                  },
                  {
                    icon: <Calendar size={15} />,
                    label: 'Reprogramar',
                    onClick: () => setRecuperoAccion({ accion: 'reprogramar', recuperoId }),
                    disabled: !canEdit,
                  },
                  {
                    icon: <XCircle size={15} />,
                    label: 'Cancelar',
                    onClick: () => setRecuperoAccion({ accion: 'cancelar', recuperoId }),
                    disabled: !canEdit,
                    variant: 'warning' as const,
                  },
                ] : []),
                {
                  icon: <Eye size={15} />,
                  label: 'Ver detalles',
                  onClick: () => setRecuperoAccion({ accion: 'detalle', recuperoId }),
                },
              ]}
            />
          )
        }
        const esDevolucion = row.original.esDevolucion || row.original.motivo === 'devolucion_vehiculo'
        // Verificar si todos los conductores tienen documento N/A (no hay nada que generar)
        const todosDocNA = (() => {
          const acs = row.original.asignaciones_conductores
          if (!acs || acs.length === 0) return false
          return acs.every(ac => {
            const doc = String((ac as any).documento || '').toUpperCase()
            return doc === 'N/A' || doc === 'NA'
          })
        })()
        // FIX 2026-05-28: detectar si hay conductores pendientes en asignación activa
        const tienePendientesEnActiva = (row.original.estado === 'activa' || row.original.estado === 'activo') &&
          (row.original.asignaciones_conductores || []).some((c: any) =>
            (c.estado === 'asignado' || c.estado === 'activo') && !c.confirmado
          )
        const actions = [
          // Acciones de programación (solo si está programado O activa con pendientes)
          ...(row.original.estado === 'programado' || tienePendientesEnActiva ? [
            {
              icon: <CheckCircle size={15} />,
              label: esDevolucion ? 'Confirmar Devolución' : tienePendientesEnActiva ? 'Confirmar Pendiente' : 'Confirmar',
              onClick: esDevolucion
                ? () => handleConfirmarDevolucion(row.original)
                : () => {
                    // Si la Carta Oferta sigue pendiente (acción "Completar Carta Oferta" visible),
                    // no se puede confirmar todavía: hay que completarla primero.
                    const cartaOfertaPendiente =
                      row.original.control_completado !== true &&
                      !todosDocNA &&
                      !(row.original.created_at && new Date(row.original.created_at) <= new Date('2026-04-27T23:59:59'))
                    if (cartaOfertaPendiente && !tienePendientesEnActiva) {
                      Alerta.fire({
                        icon: 'warning',
                        title: 'Completá la Carta Oferta primero',
                        text: 'Antes de confirmar la asignación tenés que completar los datos de la Carta Oferta desde la opción "Completar Carta Oferta" del menú.',
                        confirmButtonText: 'Entendido',
                        confirmButtonColor: 'var(--color-primary)',
                      })
                      return
                    }
                    setSelectedAsignacion(row.original)
                    setShowConfirmModal(true)
                  },
              disabled: !canEdit,
              variant: 'success' as const,
            },
            // Cancelar solo para asignaciones programadas (no para activas con pendientes)
            ...(!tienePendientesEnActiva ? [{
              icon: <XCircle size={15} />,
              label: 'Cancelar',
              onClick: esDevolucion && row.original.devolucionId
                ? () => handleCancelDevolucion(row.original.devolucionId!)
                : () => {
                    setSelectedAsignacion(row.original)
                    setShowCancelModal(true)
                  },
              disabled: !canEdit,
              variant: 'warning' as const,
            }] : []),
          ] : []),
          // Ver detalles
          {
            icon: <Eye size={15} />,
            label: 'Ver detalles',
            onClick: () => {
              setViewAsignacion(row.original)
              setShowViewModal(true)
            },
          },
          // Regularizar: oculto por ahora (pedido de operaciones). Para volver a
          // mostrarlo, usar `hidden: !isAdmin`.
          {
            icon: <Edit2 size={15} />,
            label: 'Regularizar',
            onClick: () => handleOpenRegularizar(row.original),
            hidden: true,
          },
          // Completar Control (visible solo si no se ha completado y creada después del 27/04/2026,
          // y la asignación no está cancelada)
          {
            icon: <ClipboardCheck size={15} />,
            label: 'Completar Carta Oferta',
            onClick: () => openControlModal(row.original),
            hidden:
              row.original.control_completado === true ||
              row.original.estado === 'cancelada' ||
              todosDocNA ||
              Boolean(row.original.created_at && new Date(row.original.created_at) <= new Date('2026-04-27T23:59:59')),
            variant: 'info' as const,
          },
          // Eliminar: solo admin y solo asignaciones programadas (A1). Las activas o
          // finalizadas tienen días facturados y no se borran desde la app.
          {
            icon: <Trash2 size={15} />,
            label: 'Eliminar',
            onClick: () => esDevolucion && row.original.devolucionId
              ? handleCancelDevolucion(row.original.devolucionId)
              : handleDelete(row.original.id),
            hidden: !isAdmin || (!esDevolucion && row.original.estado !== 'programado'),
            variant: 'danger' as const,
          },
        ]
        return <ActionsMenu actions={actions} />
      }
    }
  ], [canEdit, isAdmin, capitanPorVehiculo, capitanPorConductor, cuentasPorFila, appsPagoPorConductor, vehiculosRC, primerasAsignaciones])

  return (
    <div className="asig-module">
      {/* Loading Overlay - bloquea toda la pantalla */}
      <LoadingOverlay show={loading} message="Cargando asignaciones..." size="lg" />

      {/* Stats Cards - Estilo Bitácora */}
      <div className="asig-stats">
        <StatsGrid className="asig-stats-grid" storageKey="AsignacionesModule">
          <div
            className={`stat-card stat-card-clickable ${activeStatCard === 'programadas' ? 'stat-card-active' : ''}`}
            title="Asignaciones en estado programado pendientes de confirmación"
            onClick={() => handleStatCardClick('programadas')}
          >
            <Calendar size={18} className="stat-icon" />
            <div className="stat-content">
              <span className="stat-value">{programadasCount}</span>
              <span className="stat-label">Programadas</span>
            </div>
            <ComparacionSemana actual={programadasCount} anterior={fotoAnterior?.programadas} />
          </div>
          <div
            className={`stat-card stat-card-clickable ${activeStatCard === 'completadas' ? 'stat-card-active' : ''}`}
            title="Entregas completadas esta semana (lunes a domingo)"
            onClick={() => handleStatCardClick('completadas')}
          >
            <CheckCircle size={18} className="stat-icon" />
            <div className="stat-content">
              <span className="stat-value">{calculatedStats.entregasCompletadasSemana}</span>
              <span className="stat-label">Completadas</span>
            </div>
            <ComparacionSemana actual={calculatedStats.entregasCompletadasSemana} anterior={asignaciones.length ? semanaAnteriorAsig.completadas : fotoAnterior?.completadas} />
          </div>
          <div
            className={`stat-card stat-card-clickable ${activeStatCard === 'canceladas' ? 'stat-card-active' : ''}`}
            title="Entregas canceladas esta semana (lunes a domingo)"
            onClick={() => handleStatCardClick('canceladas')}
          >
            <Ban size={18} className="stat-icon" />
            <div className="stat-content">
              <span className="stat-value">{calculatedStats.entregasCanceladasSemana}</span>
              <span className="stat-label">Canceladas</span>
            </div>
            <ComparacionSemana actual={calculatedStats.entregasCanceladasSemana} anterior={asignaciones.length ? semanaAnteriorAsig.canceladas : fotoAnterior?.canceladas} invertido />
          </div>
                  {/* Métricas por tipo de documento (misma grilla, mismas medidas) */}
          <div
            className={`stat-card stat-card-clickable ${activeStatCard === 'cartaOferta' ? 'stat-card-active' : ''}`}
            title={`Conductores nuevos: su primera asignación es de esta semana (conteo por conductor único) - Diurnos: ${calculatedStats.cartaOfertaD} | Nocturnos: ${calculatedStats.cartaOfertaN} | A cargo: ${calculatedStats.cartaOfertaCargo}`}
            onClick={() => handleStatCardClick('cartaOferta')}
          >
            <UserPlus size={18} className="stat-icon" />
            <div className="stat-content">
              <span className="stat-value">{calculatedStats.conductoresCartaOferta}</span>
              <span className="stat-label">Cond. Nuevos</span>
              <ComparacionSemana actual={calculatedStats.conductoresCartaOferta} anterior={fotoAnterior?.cond_nuevos} abajo />
            </div>
            <div className="asig-turnos-desglose">
              <span className="asig-turnos-desglose-item">
                <TurnoBadge turno="diurno" size={12} />
                {calculatedStats.cartaOfertaD}
              </span>
              <span className="asig-turnos-desglose-item">
                <TurnoBadge turno="nocturno" size={12} />
                {calculatedStats.cartaOfertaN}
              </span>
              {calculatedStats.cartaOfertaCargo > 0 && (
                <span className="asig-turnos-desglose-item" title="A cargo">
                  <TurnoBadge turno="a_cargo" size={12} />
                  {calculatedStats.cartaOfertaCargo}
                </span>
              )}
            </div>
          </div>
          <div
            className={`stat-card stat-card-clickable ${activeStatCard === 'anexo' ? 'stat-card-active' : ''}`}
            title={`Conductores antiguos con Anexo por cambio de vehículo (conteo por conductor único) - Diurnos: ${calculatedStats.anexoD} | Nocturnos: ${calculatedStats.anexoN} | A cargo: ${calculatedStats.anexoCargo}`}
            onClick={() => handleStatCardClick('anexo')}
          >
            <UserCheck size={18} className="stat-icon" />
            <div className="stat-content">
              <span className="stat-value">{calculatedStats.conductoresAnexo}</span>
              <span className="stat-label">Cond. Anexo</span>
              <ComparacionSemana actual={calculatedStats.conductoresAnexo} anterior={fotoAnterior?.cond_anexo} abajo />
            </div>
            <div className="asig-turnos-desglose">
              <span className="asig-turnos-desglose-item">
                <TurnoBadge turno="diurno" size={12} />
                {calculatedStats.anexoD}
              </span>
              <span className="asig-turnos-desglose-item">
                <TurnoBadge turno="nocturno" size={12} />
                {calculatedStats.anexoN}
              </span>
              {calculatedStats.anexoCargo > 0 && (
                <span className="asig-turnos-desglose-item" title="A cargo">
                  <TurnoBadge turno="a_cargo" size={12} />
                  {calculatedStats.anexoCargo}
                </span>
              )}
            </div>
          </div>
          <div
            className={`stat-card stat-card-clickable ${activeStatCard === 'entregasHoy' ? 'stat-card-active' : ''}`}
            title="Entregas de vehículos programadas para hoy"
            onClick={() => handleStatCardClick('entregasHoy')}
          >
            <Calendar size={18} className="stat-icon" />
            <div className="stat-content">
              <span className="stat-value">{calculatedStats.entregasHoy}</span>
              <span className="stat-label">Entregas Hoy</span>
            </div>
            <ComparacionSemana actual={calculatedStats.entregasHoy} anterior={fotoAnterior?.entregas_hoy} etiqueta="vs mismo día sem. ant." />
          </div>
        </StatsGrid>
      </div>

      {/* DataTable */}
      <DataTable
        data={expandedAsignaciones}
        getRowClassName={(a: any) => (asignacionSinCarpeta(a) ? 'asig-row-sin-carpeta' : undefined)}
        columns={columns}
        // Vehículo, Motivo, Asignados, Cabify / DiDi y Cita quedan fijas al desplazar horizontalmente
        stickyLeftColumns={5}
        loading={loading}
        error={error}
        searchPlaceholder="Buscar por patente, conductor o código..."
        globalFilterFn={(row, _columnId, filterValue) => {
          if (!filterValue || typeof filterValue !== 'string' || filterValue.trim() === '') return true
          const search = filterValue.toLowerCase().trim()
          const a = row.original as any
          // Buscar en patente, código, motivo y nombres de conductores (raw + procesados)
          const patente = (a.vehiculos?.patente || a._patente || '').toLowerCase()
          const codigo = (a.codigo || '').toLowerCase()
          const motivo = (a.motivo || '').toLowerCase()
          const conductoresRaw = (a.asignaciones_conductores || [])
            .map((c: any) => `${c.conductores?.apellidos || ''} ${c.conductores?.nombres || ''}`.toLowerCase())
            .join(' ')
          const conductorCargo = (a.conductorCargo?.nombre || '').toLowerCase()
          const conductorDiurno = (a.conductoresTurno?.diurno?.nombre || '').toLowerCase()
          const conductorNocturno = (a.conductoresTurno?.nocturno?.nombre || '').toLowerCase()
          const conductorNombre = (a._conductorNombre || '').toLowerCase()
          const text = `${patente} ${codigo} ${motivo} ${conductoresRaw} ${conductorCargo} ${conductorDiurno} ${conductorNocturno} ${conductorNombre}`
          return search.split(/\s+/).every(word => text.includes(word))
        }}
        emptyIcon={<FileText size={48}
      />}
        emptyTitle="No hay asignaciones"
        emptyDescription="Las asignaciones se crean desde la pestaña Programacion"
        pageSize={100}
        pageSizeOptions={[10, 20, 50, 100]}
        externalFilters={externalFilters}
        headerAction={isAdmin ? (
          <button
            className="btn-primary"
            onClick={() => setShowWizard(true)}
            title="Crear asignación manual (solo para regularización)"
          >
            <Plus size={16} />
            Nueva Asignación
          </button>
        ) : undefined}
      />

      {/* Wizard Modal */}
      {showWizard && (
        <AssignmentWizard
          onClose={() => setShowWizard(false)}
          onSuccess={() => {
            loadAsignaciones()
            setShowWizard(false)
          }}
        />
      )}

      {/* Modal de Confirmación */}
      {showConfirmModal && selectedAsignacion && (
        <div className="asig-modal-overlay">
          <div className="asig-modal-content">
            <h2 className="asig-modal-title">Confirmar Programación</h2>
            <p>Vehículo: <PatenteBadge patente={selectedAsignacion.vehiculos?.patente} size="sm" /></p>
            <p style={{ fontSize: '14px', color: '#6B7280', marginBottom: '16px' }}>
              Fecha de entrega: <strong>{selectedAsignacion.fecha_programada ? formatFecha(selectedAsignacion.fecha_programada) : 'N/A'}</strong>
            </p>

            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', marginBottom: '12px', fontWeight: 600, fontSize: '14px' }}>
                Selecciona los conductores que confirman:
              </label>
              {conductoresParaConfirmar(selectedAsignacion).length ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {conductoresParaConfirmar(selectedAsignacion).map((ac) => (
                    <label key={ac.id} className={`asig-confirm-conductor ${ac.confirmado ? 'confirmed' : 'pending'}`}>
                      <input
                        type="checkbox"
                        checked={ac.confirmado || conductoresToConfirm.includes(ac.id)}
                        disabled={ac.confirmado}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setConductoresToConfirm([...conductoresToConfirm, ac.id])
                          } else {
                            setConductoresToConfirm(conductoresToConfirm.filter(id => id !== ac.id))
                          }
                        }}
                      />
                      <div style={{ flex: 1 }}>
                        <p className="asig-conductor-name">
                          {ac.conductores.nombres} {ac.conductores.apellidos}
                        </p>
                        <p className="asig-conductor-details">
                          {ac.horario !== 'todo_dia' && `Turno: ${ac.horario}`}
                          {ac.confirmado && (
                            <span className="asig-conductor-confirmed">
                              <CheckCircle size={14} /> Ya confirmado
                              {ac.fecha_confirmacion && (
                                <span style={{ marginLeft: '8px', fontWeight: 400, opacity: 0.85 }}>
                                  ({formatFechaHora(ac.fecha_confirmacion)})
                                </span>
                              )}
                            </span>
                          )}
                        </p>
                      </div>
                    </label>
                  ))}
                </div>
              ) : (
                <EmptyState size="sm" title="No hay conductores asignados" />
              )}
            </div>

            <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600, fontSize: '14px' }}>
              Comentarios (opcional):
            </label>
            <textarea
              value={confirmComentarios}
              onChange={(e) => setConfirmComentarios(e.target.value)}
              rows={4}
              placeholder="Agrega comentarios sobre la confirmación..."
              className="asig-modal-textarea"
              style={{ marginBottom: '20px' }}
            />

            <div className="asig-modal-actions">
              <button
                className="btn-secondary"
                onClick={handleDismissConfirmModal}
              >
                Cancelar
              </button>
              {/* Si todos los conductores ya confirmaron, mostrar botón para activar directamente */}
              {(selectedAsignacion.asignaciones_conductores?.length ?? 0) > 0 &&
               selectedAsignacion.asignaciones_conductores?.every(ac => ac.confirmado) ? (
                <button
                  className="btn-primary"
                  onClick={handleActivarAsignacionDirecta}
                  disabled={isSubmitting}
                  style={{ background: !isSubmitting ? '#10B981' : '#D1D5DB' }}
                >
                  {isSubmitting ? 'Procesando...' : 'Activar Asignación'}
                </button>
              ) : (
                <button
                  className="btn-primary"
                  onClick={handleConfirmProgramacion}
                  disabled={conductoresToConfirm.length === 0 || isSubmitting}
                  style={{ background: conductoresToConfirm.length > 0 && !isSubmitting ? '#10B981' : '#D1D5DB' }}
                >
                  {isSubmitting ? 'Procesando...' : 'Confirmar Seleccionados'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Cancelación */}
      {showCancelModal && selectedAsignacion && (
        <div className="asig-modal-overlay">
          <div className="asig-modal-content">
            <h2 className="asig-modal-title">Cancelar Programación</h2>
            <p>¿Estás seguro de cancelar la programación del vehículo <strong>{selectedAsignacion.vehiculos?.patente}</strong>?</p>

            <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600, fontSize: '14px', color: '#ff0033' }}>
              Motivo de cancelación (requerido):
            </label>
            <textarea
              value={cancelMotivo}
              onChange={(e) => setCancelMotivo(e.target.value)}
              rows={4}
              placeholder="Ingresa el motivo de la cancelación..."
              className="asig-modal-textarea cancel"
              style={{ marginBottom: '20px' }}
            />

            <div className="asig-modal-actions">
              <button
                className="btn-secondary"
                onClick={handleDismissCancelModal}
              >
                Volver
              </button>
              <button
                className="btn-primary"
                onClick={handleCancelProgramacion}
                disabled={!cancelMotivo.trim() || isSubmitting}
                style={{ background: cancelMotivo.trim() && !isSubmitting ? '#ff0033' : '#D1D5DB' }}
              >
                {isSubmitting ? 'Procesando...' : 'Cancelar Programación'}
              </button>
            </div>
          </div>
        </div>
      )}

      {recuperoAccion && (
        <RecuperoModal
          accion={recuperoAccion.accion}
          recuperoId={recuperoAccion.recuperoId}
          sedeId={sedeActualId}
          puedeEditar={canEdit}
          onClose={() => setRecuperoAccion(null)}
          onCambio={() => loadAsignaciones()}
        />
      )}

      {/* Modal de Visualización */}
      {showHistorialCond && (
        <div className="asig-hist-overlay" onClick={() => setShowHistorialCond(false)}>
          <div className="asig-hist-modal" onClick={(e) => e.stopPropagation()}>
            <div className="asig-hist-header">
              <div>
                <h3 className="asig-hist-title">Historial de conductores</h3>
                <p className="asig-hist-sub">Conductores que pasaron por {viewAsignacion?.codigo || 'esta asignación'}</p>
              </div>
              <button className="asig-hist-close" onClick={() => setShowHistorialCond(false)} aria-label="Cerrar"><X size={18} /></button>
            </div>
            <div className="asig-hist-body">
              {loadingHistorialCond ? (
                <Spinner size="sm" message="Cargando…" />
              ) : historialCond.length === 0 ? (
                <EmptyState size="sm" title="Sin conductores anteriores." />
              ) : (
                <div className="asig-hist-list">
                  {historialCond.map((c) => {
                    const cancelada = c.estado === 'cancelado'
                    const nombre = `${c.conductores?.nombres || ''} ${c.conductores?.apellidos || ''}`.trim() || '-'
                    const turno = c.horario === 'todo_dia' ? 'A cargo' : c.horario === 'diurno' ? 'Diurno' : c.horario === 'nocturno' ? 'Nocturno' : (c.horario || '-')
                    const fmt = (s: any) => s ? formatFecha(s) : null
                    const ini = fmt(c.fecha_inicio); const fin = fmt(c.fecha_fin)
                    const estadoCond = (c.conductores?.conductores_estados?.codigo || '').toUpperCase()
                    const deBaja = estadoCond.includes('BAJA')
                    const estadoTramo = cancelada ? 'Cancelada' : c.estado === 'completado' ? 'Finalizada' : (c.estado || '-')
                    const fmtConf = (s: any) => s ? formatFecha(s) : ''
                    const confirmadoTxt = c.confirmado ? `Sí${c.fecha_confirmacion ? ` · ${fmtConf(c.fecha_confirmacion)}` : ''}` : 'No'
                    return (
                      <div key={c.id} className={`asig-hist-item ${cancelada ? 'cancel' : ''}`}>
                        <div className="asig-hist-item-main">
                          <span className="asig-hist-name">{nombre}</span>
                          {cancelada && <span className="asig-hist-tag cancel">Cancelada</span>}
                        </div>
                        <div className="asig-hist-fields">
                          <div><span className="asig-hist-flabel">Turno</span><span className="asig-hist-fvalue">{turno}</span></div>
                          <div><span className="asig-hist-flabel">Licencia</span><span className="asig-hist-fvalue">{c.conductores?.numero_licencia || '-'}</span></div>
                          <div><span className="asig-hist-flabel">Fecha inicio</span><span className="asig-hist-fvalue">{ini || '—'}</span></div>
                          <div><span className="asig-hist-flabel">Fecha fin asignación</span><span className="asig-hist-fvalue">{fin || '—'}</span></div>
                          <div><span className="asig-hist-flabel">Estado del tramo</span><span className="asig-hist-fvalue">{estadoTramo}</span></div>
                          <div>
                            <span className="asig-hist-flabel">Confirmado</span>
                            <span className="asig-hist-fvalue" style={{ color: c.confirmado ? '#16a34a' : '#9ca3af' }}>{confirmadoTxt}</span>
                          </div>
                          <div>
                            <span className="asig-hist-flabel">Estado del conductor</span>
                            <span className="asig-hist-fvalue" style={{ color: estadoCond ? (deBaja ? '#dc2626' : '#16a34a') : undefined }}>
                              {estadoCond ? (deBaja ? 'De baja' : 'Activo') : '—'}
                            </span>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {showViewModal && viewAsignacion && (
        <div className="asig-modal-overlay">
          <div className="asig-modal-content wide">
            {(viewAsignacion as any).esDevolucion ? (
              <>
                {/* Mismo formato que el detalle de asignación (2026-11-19): cabecera con el
                    auto, seguro, estado y modalidad; fechas en tarjetas; observaciones a la
                    vista y el conductor en su tarjeta. */}
                {(() => {
                  const acDev = viewAsignacion.asignaciones_conductores?.[0]
                  const cdDev = acDev?.conductores as any
                  const nombreDev = (viewAsignacion as any)._conductorNombre
                    || (cdDev ? `${cdDev.nombres || ''} ${cdDev.apellidos || ''}`.trim() : '')
                    || '-'
                  const turnoDev = viewAsignacion.horario === 'todo_dia'
                    ? null
                    : (acDev?.horario === 'nocturno' ? 'nocturno' : 'diurno')
                  const docDev = acDev?.documento
                  const docTexto = docDev === 'CARTA_OFERTA' ? 'Carta Oferta' : docDev === 'ANEXO' ? 'Anexo' : docDev === 'NA' ? 'N/A' : (docDev || '-')
                  return (
                    <>
                      <div className="asig-det-modal-header">
                        <h2 className="asig-modal-title">Detalle de la Devolución</h2>
                        <div className="asig-det-cabecera">
                          <div className="asig-det-auto">
                            <PatenteBadge patente={viewAsignacion.vehiculos?.patente} />
                            <span className="asig-det-modelo">{viewAsignacion.vehiculos?.marca} {viewAsignacion.vehiculos?.modelo}</span>
                            <SeguroVehiculo cobertura={viewAsignacion.vehiculos?.cobertura} />
                            <span className="asig-det-codigo">Devolución de vehículo</span>
                          </div>
                          <div className="asig-det-badges">
                            <span className={getStatusBadgeClass(viewAsignacion.estado)}>{viewAsignacion.estado}</span>
                            <span className={getHorarioBadgeClass(viewAsignacion.horario)}>
                              {viewAsignacion.horario === 'todo_dia' ? 'A CARGO' : 'TURNO'}
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="asig-detail-grid">
                        <div className="asig-det-fechas asig-det-fechas--dos">
                          <div className="asig-det-fecha asig-det-fecha--principal">
                            <span className="asig-det-lbl">Devolución</span>
                            <span className="asig-det-val">{viewAsignacion.fecha_inicio ? formatFechaHora(viewAsignacion.fecha_inicio) : 'No definida'}</span>
                          </div>
                          <div className="asig-det-fecha">
                            <span className="asig-det-lbl">Creada</span>
                            <span className="asig-det-val">{formatFechaHora(viewAsignacion.created_at)}</span>
                            {(viewAsignacion as any)._programadoPor && (
                              <span style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                                por {(viewAsignacion as any)._programadoPor}
                              </span>
                            )}
                          </div>
                        </div>

                        {viewAsignacion.notas && (
                          <div className="asig-det-aviso">
                            <span className="asig-det-lbl">Observaciones</span>
                            {viewAsignacion.notas}
                          </div>
                        )}

                        <div>
                          <div className="asig-det-seccion">
                            <span className="asig-det-seccion-titulo">Conductor</span>
                          </div>
                          <div className="asig-det-conductor">
                            <div className="asig-det-conductor-cab">
                              {turnoDev && (
                                <span style={{ fontSize: '12px' }}><TurnoBadge turno={turnoDev} conTexto /></span>
                              )}
                              <span className="asig-det-nombre">
                                {nombreDev}
                                {cdDev?.conductores_estados?.codigo?.toLowerCase().includes('baja') && (
                                  <span className="asig-det-baja">De baja</span>
                                )}
                              </span>
                            </div>
                            <dl className="asig-det-datos">
                              <div><dt>Turno</dt><dd>{turnoDev === 'nocturno' ? 'Nocturno' : turnoDev === 'diurno' ? 'Diurno' : 'A cargo'}</dd></div>
                              <div><dt>Documento</dt><dd>{docTexto}</dd></div>
                            </dl>
                            {docDev && docDev !== 'NA' && docDev !== 'N/A' && (
                              <div style={{ padding: '0 12px 10px' }}>
                                {(() => {
                                  const docTipo = viewAsignacion.asignaciones_conductores?.[0]?.documento
                                  if (docTipo === 'NA' || docTipo === 'N/A') return null
                                  const cId = viewAsignacion.asignaciones_conductores?.[0]?.conductor_id
                                  const driveUrl = (cId && viewDriveUrls[cId]) || (viewAsignacion.asignaciones_conductores?.[0]?.conductores as any)?.drive_contract_folder_url
                                  if (driveUrl && conductorSinDocumento(viewAsignacion, cId)) return (
                                    <div style={{ marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                      <FolderOpen size={13} style={{ color: '#DC2626' }} />
                                      <span style={{ fontSize: '12px', color: '#B91C1C', fontWeight: 600 }}>No se generó el documento, por favor volver a generar la programación</span>
                                    </div>
                                  )
                                  if (!driveUrl) return (
                                    <div style={{ marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                      <FolderOpen size={13} style={{ color: '#9CA3AF' }} />
                                      <span style={{ fontSize: '12px', color: '#9CA3AF', fontWeight: 500 }}>Sin Carpeta</span>
                                    </div>
                                  )
                                  return (
                                    <div style={{ marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                      <a href={driveUrl} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: '#2563EB', textDecoration: 'none', fontWeight: 500 }}>
                                        <FolderOpen size={13} /> Ver Carta Oferta
                                      </a>
                                      <span
                                        onClick={() => { navigator.clipboard.writeText(driveUrl); showSuccess('URL copiada') }}
                                        style={{ fontSize: '10px', color: '#9CA3AF', cursor: 'pointer', wordBreak: 'break-all' }}
                                        title="Click para copiar"
                                      >{driveUrl}</span>
                                    </div>
                                  )
                                })()}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </>
                  )
                })()}
              </>
            ) : (
              <>
                {/* Detalle pensado para quien hace la entrega (2026-11-12): primero qué auto,
                    cuándo y en qué estado; después cada conductor con sus datos ordenados. */}
                {/* Título + auto, estado y modalidad: cabecera fija al scrollear */}
                <div className="asig-det-modal-header">
                  <h2 className="asig-modal-title">{viewAsignacion?.motivoDetalle?.cambioVehiculo ? 'Detalles de Cambio de Vehículo' : 'Detalles de Asignación'}</h2>
                  <div className="asig-det-cabecera">
                    <div className="asig-det-auto">
                      {viewAsignacion?.motivoDetalle?.cambioVehiculo && viewAsignacion?.motivoDetalle?.vehiculoCambioPatente ? null : (
                        <>
                          <PatenteBadge patente={viewAsignacion.vehiculos?.patente} />
                          <span className="asig-det-modelo">{viewAsignacion.vehiculos?.marca} {viewAsignacion.vehiculos?.modelo}</span>
                          <SeguroVehiculo cobertura={viewAsignacion.vehiculos?.cobertura} />
                        </>
                      )}
                      <span className="asig-det-codigo">
                        {viewAsignacion.codigo}
                        {viewAsignacion.motivo && (
                          <> · {etiquetaMotivoProgramacion(viewAsignacion.motivo)}</>
                        )}
                      </span>
                    </div>
                    <div className="asig-det-badges">
                      <span className={getStatusBadgeClass(viewAsignacion.estado)}>{viewAsignacion.estado}</span>
                      <span className={getHorarioBadgeClass(viewAsignacion.horario)}>
                        {viewAsignacion.horario === 'todo_dia' ? 'A CARGO' : 'TURNO'}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="asig-detail-grid">

                  {viewAsignacion?.motivoDetalle?.cambioVehiculo && viewAsignacion?.motivoDetalle?.vehiculoCambioPatente && (
                    <div>
                      <label className="asig-detail-label">Cambio de Vehículo</label>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '6px' }}>
                        <div style={{ flex: 1, padding: '10px 14px', background: '#FEF3C7', borderRadius: 'var(--radius-md)', border: '1px solid #FDE68A' }}>
                          <div style={{ fontSize: '10px', color: '#92400E', fontWeight: 600, marginBottom: '2px' }}>VEHÍCULO A CAMBIAR</div>
                          <div><PatenteBadge patente={viewAsignacion?.motivoDetalle?.vehiculoCambioPatente} /></div>
                          <div style={{ fontSize: '11px', color: '#6B7280' }}>{viewAsignacion?.motivoDetalle?.vehiculoCambioModelo}</div>
                        </div>
                        <ArrowLeftRight size={20} style={{ color: '#9CA3AF', flexShrink: 0 }} />
                        <div style={{ flex: 1, padding: '10px 14px', background: '#D1FAE5', borderRadius: 'var(--radius-md)', border: '1px solid #A7F3D0' }}>
                          <div style={{ fontSize: '10px', color: '#065F46', fontWeight: 600, marginBottom: '2px' }}>VEHÍCULO NUEVO</div>
                          <div><PatenteBadge patente={viewAsignacion.vehiculos?.patente} /></div>
                          <div style={{ fontSize: '11px', color: '#6B7280' }}>{viewAsignacion.vehiculos?.marca} {viewAsignacion.vehiculos?.modelo}</div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Fechas: la de entrega destacada */}
                  <div className="asig-det-fechas">
                    <div className="asig-det-fecha asig-det-fecha--principal">
                      <span className="asig-det-lbl">Entrega</span>
                      <span className="asig-det-val">{viewAsignacion.fecha_programada ? formatFechaHora(viewAsignacion.fecha_programada) : 'No definida'}</span>
                    </div>
                    <div className="asig-det-fecha">
                      <span className="asig-det-lbl">Activación</span>
                      <span className="asig-det-val">{viewAsignacion.fecha_inicio ? formatFechaHora(viewAsignacion.fecha_inicio) : 'No activada'}</span>
                    </div>
                    <div className="asig-det-fecha">
                      <span className="asig-det-lbl">Fin</span>
                      <span className="asig-det-val">{viewAsignacion.fecha_fin ? formatFechaHora(viewAsignacion.fecha_fin) : 'Sin definir'}</span>
                    </div>
                    <div className="asig-det-fecha">
                      <span className="asig-det-lbl">Creada</span>
                      <span className="asig-det-val">{formatFechaHora(viewAsignacion.created_at)}</span>
                      {(viewAsignacion.motivoDetalle?.programadoPor || (viewAsignacion as any)._programadoPor) && (
                        <span style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                          por {viewAsignacion.motivoDetalle?.programadoPor || (viewAsignacion as any)._programadoPor}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Observaciones de la programación: a la vista, para no pasarlas por alto */}
                  {viewAsignacion.motivoDetalle?.observaciones && (
                    <div className="asig-det-aviso">
                      <span className="asig-det-lbl">Observaciones de la programación</span>
                      {viewAsignacion.motivoDetalle.observaciones}
                    </div>
                  )}

                  <div>
                    <div className="asig-det-seccion">
                      <span className="asig-det-seccion-titulo">Conductores</span>
                      {(() => {
                        const hayAnteriores = tieneConductoresAnteriores(viewAsignacion)
                        return (
                          <button
                            type="button"
                            className="asig-btn-historial"
                            disabled={!hayAnteriores}
                            title={!hayAnteriores ? 'Sin conductores anteriores' : 'Ver conductores que pasaron por esta asignación'}
                            onClick={abrirHistorialConductores}
                          >
                            <History size={13} /> Historial conductores
                          </button>
                        )
                      })()}
                    </div>
                    {viewAsignacion.asignaciones_conductores?.length ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        {(() => {
                          const conductoresFiltrados = viewAsignacion.asignaciones_conductores.filter((c) =>
                            c.estado === 'asignado' || c.estado === 'activo' || c.estado === 'completado'
                          )
                          const esCargo = viewAsignacion.horario === 'todo_dia'
                          // Conductor actual por turno: el activo/asignado; si no hay, el de
                          // fecha_inicio más reciente. (No depende del orden azaroso de las filas.)
                          const pickAct = (arr: any[]) => {
                            if (!arr.length) return null
                            const act = arr.filter((c: any) => c.estado === 'asignado' || c.estado === 'activo')
                            const pool = act.length ? act : arr
                            return pool.reduce((a: any, b: any) =>
                              String(b.fecha_inicio || b.fecha_fin || '') >= String(a.fecha_inicio || a.fecha_fin || '') ? b : a)
                          }
                          const lista = esCargo
                            ? [pickAct(conductoresFiltrados)].filter(Boolean)
                            : (() => {
                                const diurnos = conductoresFiltrados.filter((c: any) => c.horario === 'diurno')
                                const nocturnos = conductoresFiltrados.filter((c: any) => c.horario === 'nocturno')
                                const result: any[] = []
                                const d = pickAct(diurnos); if (d) result.push(d)
                                const n = pickAct(nocturnos); if (n) result.push(n)
                                return result
                              })()
                          return lista
                        })().map((ac) => {
                          const driveUrl = viewDriveUrls[ac.conductor_id] || (ac.conductores as any)?.drive_contract_folder_url
                          // Tiene carpeta (de una programación anterior) pero no el documento de esta
                          const sinDocumento = !!driveUrl && conductorSinDocumento(viewAsignacion, ac.conductor_id)
                          const puedeRegenerar = canEdit && !!ac.conductor_id && !noGeneraDocumento(viewAsignacion)
                            && (viewAsignacion.estado === 'programado' || viewAsignacion.estado === 'activa')
                          const showDrive = ac.documento !== 'NA' && ac.documento !== 'N/A'
                            && (!!driveUrl || !noGeneraDocumento(viewAsignacion))
                          const cd = ac.conductores as any
                          const ct = contactosDetalle.get(ac.conductor_id)
                          const { tarifa: tarifaAc, texto: tarifaTexto, titulo: tarifaTitulo } = getTarifaConductor(ac)
                          const fueraDelCambio = tipoAsignacionFueraDelCambio(viewAsignacion, ac.conductor_id)
                          return (
                          <div key={ac.id} className="asig-det-conductor">
                            {/* Turno, nombre y si confirmó */}
                            <div className="asig-det-conductor-cab">
                              {ac.horario !== 'todo_dia' && (
                                <span style={{ fontSize: '12px' }}><TurnoBadge turno={ac.horario} conTexto /></span>
                              )}
                              <span className="asig-det-nombre">
                                {cd?.nombres || '-'} {cd?.apellidos || ''}
                                {cd?.conductores_estados?.codigo?.toLowerCase().includes('baja') && (
                                  <span className="asig-det-baja">De baja</span>
                                )}
                              </span>
                              <span className="asig-det-estado">
                                {ac.confirmado ? (
                                  <>
                                    <span className="asig-conductor-confirmed">
                                      <CheckCircle size={13} /> Confirmado
                                      {ac.fecha_confirmacion && <span className="asig-det-tenue"> ({formatFechaHora(ac.fecha_confirmacion)})</span>}
                                    </span>
                                    {canEdit && viewAsignacion.estado === 'programado' && (
                                      <button className="asig-btn-unconfirm" onClick={() => handleUnconfirmFromViewModal(ac.id)}>
                                        Desconfirmar
                                      </button>
                                    )}
                                  </>
                                ) : salioSinConfirmar(viewAsignacion, ac) ? (
                                  <span className="asig-det-fuera" title="Salió de la programación antes de confirmar (baja o desasignación): el turno queda vacante">
                                    No sigue · turno vacante
                                  </span>
                                ) : (
                                  <span className="asig-det-pendiente">Pendiente</span>
                                )}
                              </span>
                            </div>
                            {fueraDelCambio && (
                              <p className="asig-det-nota" title="Este conductor no fue parte del cambio de vehículo">
                                Asignación: <strong>{fueraDelCambio}</strong> · no participó del cambio de vehículo
                              </p>
                            )}

                            {/* Datos en dos columnas */}
                            <dl className="asig-det-datos">
                              <div><dt>Licencia</dt><dd>{cd?.numero_licencia || '-'}</dd></div>
                              {/* Categoría de licencia actual del conductor (B1 / D1 / Otros) */}
                              <div>
                                <dt>Tipo de licencia</dt>
                                <dd>
                                  <LicenciaBadge
                                    categoria={cd?.categoria_licencia}
                                    otra={cd?.categoria_licencia_otra}
                                    sinDato="Sin cargar"
                                  />
                                </dd>
                              </div>
                              <div>
                                <dt>WhatsApp</dt>
                                <dd>{ct?.tel ? <a href={`https://wa.me/${ct.tel.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer">{ct.tel}</a> : '-'}</dd>
                              </div>
                              {ct?.tel2 && <div><dt>Tel. secundario</dt><dd>{ct.tel2}</dd></div>}
                              <div><dt>Email (Cabify)</dt><dd className="asig-det-largo" title={ct?.email || undefined}>{ct?.email || '-'}</dd></div>
                              {ct?.email2 && <div><dt>Mail personal</dt><dd className="asig-det-largo" title={ct.email2}>{ct.email2}</dd></div>}
                              <div>
                                <dt>Emergencia</dt>
                                <dd>
                                  {cd?.contacto_emergencia
                                    ? <>{cd.contacto_emergencia}{cd.parentesco_emergencia ? ` (${cd.parentesco_emergencia})` : ''}{cd.telefono_emergencia ? ` · ${cd.telefono_emergencia}` : ''}</>
                                    : '-'}
                                </dd>
                              </div>
                              <div><dt>Cochera propia</dt><dd className={cd?.cochera_propia ? 'asig-det-si' : 'asig-det-tenue'}>{cd?.cochera_propia ? 'Sí' : 'No'}</dd></div>
                              <div>
                                <dt>Tarifa</dt>
                                <dd>
                                  {/* Botones "Cambiar" e historial de tarifa ocultos a pedido: la tarifa
                                      se muestra solo como información (handleCambiarTarifaConductor / verHistorialTarifa). */}
                                  <span title={tarifaTitulo} className={`asig-det-tarifa${tarifaAc === 'nueva' ? ' asig-det-tarifa--nueva' : ''}`}>{tarifaTexto}</span>
                                </dd>
                              </div>
                              {ac.documento && (
                                <div>
                                  <dt>Documento</dt>
                                  <dd style={{ color: ac.documento === 'CARTA_OFERTA' ? '#059669' : ac.documento === 'ANEXO' ? '#2563EB' : undefined }}>
                                    {ac.documento === 'CARTA_OFERTA' ? 'Carta Oferta' : ac.documento === 'ANEXO' ? 'Anexo' : ac.documento}
                                  </dd>
                                </div>
                              )}
                            </dl>

                            {/* Documento en Drive (carta oferta) o aviso si falta */}
                            {showDrive && (
                              <div className={`asig-det-drive${sinDocumento || !driveUrl ? ' asig-det-drive--falta' : ''}`}>
                                {sinDocumento ? (
                                  <>
                                    <FolderOpen size={22} style={{ color: '#DC2626', marginBottom: '6px', cursor: 'pointer' }} onClick={() => window.open(driveUrl, '_blank')} />
                                    <span style={{ fontSize: '12px', color: '#DC2626', fontWeight: 700, textAlign: 'center' }}>Sin documento</span>
                                    <span
                                      style={{
                                        marginTop: '6px',
                                        maxWidth: '190px',
                                        fontSize: '11px',
                                        lineHeight: 1.35,
                                        color: '#B91C1C',
                                        fontWeight: 600,
                                        textAlign: 'center',
                                      }}
                                    >
                                      No se generó el documento, por favor volver a generar la programación
                                    </span>
                                    {puedeRegenerar && (
                                      <button
                                        type="button"
                                        onClick={() => regenerarDocumento(viewAsignacion, ac.conductor_id)}
                                        style={{ marginTop: '10px', padding: '6px 14px', fontSize: '12px', fontWeight: 600, color: '#fff', background: '#DC2626', border: 'none', borderRadius: 'var(--radius-sm)', cursor: 'pointer' }}
                                      >
                                        Generar documento
                                      </button>
                                    )}
                                    <a href={driveUrl} target="_blank" rel="noopener noreferrer" style={{ marginTop: '6px', fontSize: '10px', color: 'var(--text-tertiary)', textDecoration: 'none' }}>
                                      Abrir carpeta
                                    </a>
                                  </>
                                ) : driveUrl ? (
                                  <>
                                    <FolderOpen size={22} style={{ color: '#2563EB', marginBottom: '6px', cursor: 'pointer' }} onClick={() => window.open(driveUrl, '_blank')} />
                                    <a href={driveUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: '12px', color: '#2563EB', textDecoration: 'none', fontWeight: 600, textAlign: 'center', lineHeight: '1.3' }}>
                                      Ver Carta Oferta
                                    </a>
                                    <span
                                      onClick={() => { navigator.clipboard.writeText(driveUrl); showSuccess('URL copiada') }}
                                      style={{ fontSize: '10px', color: 'var(--text-tertiary)', cursor: 'pointer', marginTop: '4px', textAlign: 'center' }}
                                      title="Click para copiar URL"
                                    >Copiar enlace</span>
                                  </>
                                ) : (
                                  <>
                                    <FolderOpen size={22} style={{ color: '#DC2626', marginBottom: '6px' }} />
                                    <span style={{ fontSize: '12px', color: '#DC2626', fontWeight: 700, textAlign: 'center' }}>Sin carpeta</span>
                                    <span
                                      style={{
                                        marginTop: '6px',
                                        maxWidth: '190px',
                                        fontSize: '11px',
                                        lineHeight: 1.35,
                                        color: '#B91C1C',
                                        fontWeight: 600,
                                        textAlign: 'center',
                                      }}
                                    >
                                      No se generó el documento, por favor volver a generar la programación
                                    </span>
                                    {puedeRegenerar && (
                                      <button
                                        type="button"
                                        onClick={() => regenerarDocumento(viewAsignacion, ac.conductor_id)}
                                        style={{ marginTop: '10px', padding: '6px 14px', fontSize: '12px', fontWeight: 600, color: '#fff', background: '#DC2626', border: 'none', borderRadius: 'var(--radius-sm)', cursor: 'pointer' }}
                                      >
                                        Generar documento
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                          )
                        })}
                      </div>
                    ) : (
                      <EmptyState size="sm" title="Sin conductores asignados" />
                    )}
                  </div>

                  {viewAsignacion.estado === 'cancelada' && (() => {
                    // El motivo puede venir de dos flujos:
                    //  (1) Botón "Cancelar" del menú → guarda "[CANCELADA] Motivo: <texto>"
                    //  (2) Modal "Editar Asignación" → guarda el texto libre que el usuario escribió en notas
                    // Si no hay (1), tomamos todo el campo `notas` filtrando las trazas automáticas
                    // tipo "[EDITADO 12/05/2026 por X] ..." que solo agregan ruido.
                    const notasRaw = viewAsignacion.notas || ''
                    const match = notasRaw.match(/\[CANCELADA\]\s*Motivo:\s*([\s\S]+?)$/m)
                    let motivo: string | null = null
                    if (match) {
                      motivo = match[1].trim()
                    } else {
                      const libre = notasRaw
                        .split('\n')
                        .filter(l => !l.trim().match(/^\[EDITADO\b/))
                        .join('\n')
                        .trim()
                      if (libre) motivo = libre
                    }
                    return (
                      <div>
                        <label className="asig-detail-label">Motivo de Cancelación</label>
                        <p className="asig-notes-box" style={{ borderLeft: '4px solid #dc2626', background: '#fef2f2', color: '#991b1b' }}>
                          {motivo || 'No se registró motivo'}
                        </p>
                      </div>
                    )
                  })()}

                  {viewAsignacion.estado !== 'cancelada' && (() => {
                    // Para estados no-cancelados, mostrar notas tal cual.
                    // Si el estado es cancelada, todo el contenido ya se mostró arriba en
                    // el bloque "Motivo de Cancelación" — evitamos duplicarlo aquí.
                    const raw = (viewAsignacion.notas || '').trim()
                    if (!raw) return null
                    return (
                      <div>
                        <label className="asig-detail-label">Notas</label>
                        <p className="asig-notes-box">{raw}</p>
                      </div>
                    )
                  })()}
                </div>
              </>
            )}

            <div className="asig-modal-actions">
              <button
                className="btn-secondary"
                onClick={handleDismissViewModal}
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Regularización */}
      {showRegularizarModal && regularizarAsignacion && (
        <div className="asig-modal-overlay">
          <div className="asig-modal-content">
            <h2 className="asig-modal-title">Editar Asignación</h2>
            <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginBottom: '16px', textAlign: 'center' }}>
              Código: <strong>{regularizarAsignacion.codigo}</strong>
            </p>

            {loadingRegularizar ? (
              <Spinner size="sm" message="Cargando..." />
            ) : (
              <div className="asig-edit-form">
                {/* Vehículo - full width, autocomplete searchable */}
                <div className="asig-edit-row single">
                  <div className="asig-edit-field" style={{ position: 'relative' }}>
                    <label>Vehículo</label>
                    <input
                      type="text"
                      className="asig-autocomplete-input"
                      value={showDropdownVehiculo ? searchVehiculo : (regularizarData.vehiculo_id ? getVehiculoDisplay(regularizarData.vehiculo_id) : '')}
                      onChange={(e) => { setSearchVehiculo(e.target.value); setShowDropdownVehiculo(true) }}
                      onFocus={() => { setShowDropdownVehiculo(true); setSearchVehiculo('') }}
                      onBlur={() => setTimeout(() => setShowDropdownVehiculo(false), 200)}
                      placeholder={regularizarData.vehiculo_id ? `Actual: ${vehiculosMap.get(regularizarData.vehiculo_id)?.patente || ''}` : 'Buscar vehículo...'}
                    />
                    {showDropdownVehiculo && (
                      <div className="asig-autocomplete-dropdown">
                        {vehiculosDisponibles
                          .filter((v: any) => !searchVehiculo || `${v.patente} ${v.marca} ${v.modelo}`.toLowerCase().includes(searchVehiculo.toLowerCase()))
                          .sort((a: any, b: any) => {
                            if (a.id === regularizarData.vehiculo_id) return -1
                            if (b.id === regularizarData.vehiculo_id) return 1
                            return 0
                          })
                          .slice(0, 20)
                          .map((v: any) => (
                            <div
                              key={v.id}
                              className={`asig-autocomplete-option ${regularizarData.vehiculo_id === v.id ? 'selected' : ''}`}
                              onMouseDown={() => { setRegularizarData(prev => ({ ...prev, vehiculo_id: v.id })); setSearchVehiculo(''); setShowDropdownVehiculo(false) }}
                            >{v.patente} - {v.marca} {v.modelo}{regularizarData.vehiculo_id === v.id ? ' (actual)' : ''}</div>
                          ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Modalidad y Estado - 2 columnas */}
                <div className="asig-edit-row">
                  <div className="asig-edit-field">
                    <label>Modalidad</label>
                    <select
                      value={regularizarData.horario}
                      onChange={(e) => setRegularizarData(prev => ({ ...prev, horario: e.target.value }))}
                    >
                      <option value="turno">TURNO (Diurno/Nocturno)</option>
                      <option value="todo_dia">A CARGO (Un solo conductor)</option>
                    </select>
                  </div>
                  <div className="asig-edit-field">
                    <label>Estado</label>
                    <select
                      value={regularizarData.estado}
                      onChange={(e) => setRegularizarData(prev => ({ ...prev, estado: e.target.value }))}
                    >
                      <option value="programado">Programada</option>
                      <option value="activa">Activa</option>
                      <option value="finalizada">Finalizada</option>
                      <option value="cancelada">Cancelada</option>
                    </select>
                  </div>
                </div>

                <div className="asig-edit-row single">
                  <div className="asig-edit-field">
                    <label>Sede</label>
                    <select
                      value={regularizarData.sede_id}
                      onChange={e => setRegularizarData(prev => ({ ...prev, sede_id: e.target.value }))}
                    >
                      <option value="">Seleccionar...</option>
                      {(sedes || []).map((s: any) => (
                        <option key={s.id} value={s.id}>{s.nombre}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Conductores según modalidad */}
                {regularizarData.horario === 'turno' ? (
                  <>
                    {/* Conductor Diurno */}
                    <div className="asig-edit-row">
                      <div className="asig-edit-field" style={{ flex: 2 }}>
                        <label>Conductor Diurno</label>
                        <div className="asig-conductor-input-wrapper">
                          <input
                            type="text"
                            value={showDropdownDiurno ? searchDiurno : (regularizarData.conductor_diurno_id ? getConductorDisplay(regularizarData.conductor_diurno_id) : '')}
                            onChange={(e) => { setSearchDiurno(e.target.value); setShowDropdownDiurno(true) }}
                            onFocus={() => { setShowDropdownDiurno(true); setSearchDiurno('') }}
                            onBlur={() => setTimeout(() => setShowDropdownDiurno(false), 200)}
                            placeholder={regularizarData.conductor_diurno_id ? `Actual: ${getConductorDisplay(regularizarData.conductor_diurno_id)}` : 'Buscar conductor...'}
                          />
                          {showDropdownDiurno && (
                            <div className="asig-autocomplete-dropdown">
                              <div className="asig-autocomplete-option" style={{ color: 'var(--text-tertiary)', fontStyle: 'italic' }} onMouseDown={() => { setRegularizarData(prev => ({ ...prev, conductor_diurno_id: '' })); setSearchDiurno(''); setShowDropdownDiurno(false) }}>
                                Sin asignar (Vacante)
                              </div>
                              {conductoresDisponibles
                                .filter(c => !searchDiurno || `${c.apellidos} ${c.nombres}`.toLowerCase().includes(searchDiurno.toLowerCase()))
                                .sort((a, b) => {
                                  if (a.id === regularizarData.conductor_diurno_id) return -1
                                  if (b.id === regularizarData.conductor_diurno_id) return 1
                                  return 0
                                })
                                .slice(0, 20)
                                .map((c: any) => (
                                  <div 
                                    key={c.id} 
                                    className={`asig-autocomplete-option ${regularizarData.conductor_diurno_id === c.id ? 'selected' : ''}`}
                                    onMouseDown={() => { setRegularizarData(prev => ({ ...prev, conductor_diurno_id: c.id })); setSearchDiurno(''); setShowDropdownDiurno(false) }}
                                  >{c.apellidos}, {c.nombres}{regularizarData.conductor_diurno_id === c.id ? ' (actual)' : ''}</div>
                                ))}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="asig-edit-field" style={{ flex: 1 }}>
                        <label>Documento Diurno</label>
                        <select
                          value={regularizarData.documento_diurno}
                          onChange={(e) => setRegularizarData(prev => ({ ...prev, documento_diurno: e.target.value }))}
                        >
                          <option value="">Sin definir</option>
                          <option value="CARTA_OFERTA">Carta Oferta</option>
                          <option value="ANEXO">Anexo</option>
                          <option value="N/A">N/A</option>
                        </select>
                      </div>
                    </div>
                    {/* Conductor Nocturno */}
                    <div className="asig-edit-row">
                      <div className="asig-edit-field" style={{ flex: 2 }}>
                        <label>Conductor Nocturno</label>
                        <div className="asig-conductor-input-wrapper">
                          <input
                            type="text"
                            value={showDropdownNocturno ? searchNocturno : (regularizarData.conductor_nocturno_id ? getConductorDisplay(regularizarData.conductor_nocturno_id) : '')}
                            onChange={(e) => { setSearchNocturno(e.target.value); setShowDropdownNocturno(true) }}
                            onFocus={() => { setShowDropdownNocturno(true); setSearchNocturno('') }}
                            onBlur={() => setTimeout(() => setShowDropdownNocturno(false), 200)}
                            placeholder={regularizarData.conductor_nocturno_id ? `Actual: ${getConductorDisplay(regularizarData.conductor_nocturno_id)}` : 'Buscar conductor...'}
                          />
                          {showDropdownNocturno && (
                            <div className="asig-autocomplete-dropdown">
                              <div className="asig-autocomplete-option" style={{ color: 'var(--text-tertiary)', fontStyle: 'italic' }} onMouseDown={() => { setRegularizarData(prev => ({ ...prev, conductor_nocturno_id: '' })); setSearchNocturno(''); setShowDropdownNocturno(false) }}>
                                Sin asignar (Vacante)
                              </div>
                              {conductoresDisponibles
                                .filter(c => !searchNocturno || `${c.apellidos} ${c.nombres}`.toLowerCase().includes(searchNocturno.toLowerCase()))
                                .sort((a, b) => {
                                  if (a.id === regularizarData.conductor_nocturno_id) return -1
                                  if (b.id === regularizarData.conductor_nocturno_id) return 1
                                  return 0
                                })
                                .slice(0, 20)
                                .map((c: any) => (
                                  <div 
                                    key={c.id} 
                                    className={`asig-autocomplete-option ${regularizarData.conductor_nocturno_id === c.id ? 'selected' : ''}`}
                                    onMouseDown={() => { setRegularizarData(prev => ({ ...prev, conductor_nocturno_id: c.id })); setSearchNocturno(''); setShowDropdownNocturno(false) }}
                                  >{c.apellidos}, {c.nombres}{regularizarData.conductor_nocturno_id === c.id ? ' (actual)' : ''}</div>
                                ))}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="asig-edit-field" style={{ flex: 1 }}>
                        <label>Documento Nocturno</label>
                        <select
                          value={regularizarData.documento_nocturno}
                          onChange={(e) => setRegularizarData(prev => ({ ...prev, documento_nocturno: e.target.value }))}
                        >
                          <option value="">Sin definir</option>
                          <option value="CARTA_OFERTA">Carta Oferta</option>
                          <option value="ANEXO">Anexo</option>
                          <option value="N/A">N/A</option>
                        </select>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="asig-edit-row">
                    <div className="asig-edit-field" style={{ flex: 2 }}>
                      <label>Conductor A Cargo</label>
                      <div className="asig-conductor-input-wrapper">
                        <input
                          type="text"
                          value={showDropdownCargo ? searchCargo : (regularizarData.conductor_cargo_id ? getConductorDisplay(regularizarData.conductor_cargo_id) : '')}
                          onChange={(e) => { setSearchCargo(e.target.value); setShowDropdownCargo(true) }}
                          onFocus={() => { setShowDropdownCargo(true); setSearchCargo('') }}
                          onBlur={() => setTimeout(() => setShowDropdownCargo(false), 200)}
                          placeholder={regularizarData.conductor_cargo_id ? `Actual: ${getConductorDisplay(regularizarData.conductor_cargo_id)}` : 'Buscar conductor...'}
                        />
                        {showDropdownCargo && (
                          <div className="asig-autocomplete-dropdown">
                            <div className="asig-autocomplete-option" style={{ color: 'var(--text-tertiary)', fontStyle: 'italic' }} onMouseDown={() => { setRegularizarData(prev => ({ ...prev, conductor_cargo_id: '' })); setSearchCargo(''); setShowDropdownCargo(false) }}>
                              Sin asignar (Vacante)
                            </div>
                            {conductoresDisponibles
                              .filter(c => !searchCargo || `${c.apellidos} ${c.nombres}`.toLowerCase().includes(searchCargo.toLowerCase()))
                              .sort((a, b) => {
                                if (a.id === regularizarData.conductor_cargo_id) return -1
                                if (b.id === regularizarData.conductor_cargo_id) return 1
                                return 0
                              })
                              .slice(0, 20)
                              .map((c: any) => (
                                <div 
                                  key={c.id} 
                                  className={`asig-autocomplete-option ${regularizarData.conductor_cargo_id === c.id ? 'selected' : ''}`}
                                  onMouseDown={() => { setRegularizarData(prev => ({ ...prev, conductor_cargo_id: c.id })); setSearchCargo(''); setShowDropdownCargo(false) }}
                                >{c.apellidos}, {c.nombres}{regularizarData.conductor_cargo_id === c.id ? ' (actual)' : ''}</div>
                              ))}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="asig-edit-field" style={{ flex: 1 }}>
                      <label>Documento</label>
                      <select
                        value={regularizarData.documento_cargo}
                        onChange={(e) => setRegularizarData(prev => ({ ...prev, documento_cargo: e.target.value }))}
                      >
                        <option value="">Sin definir</option>
                        <option value="CARTA_OFERTA">Carta Oferta</option>
                        <option value="ANEXO">Anexo</option>
                        <option value="N/A">N/A</option>
                      </select>
                    </div>
                  </div>
                )}

                {/* Fechas - 2 columnas */}
                <div className="asig-edit-row">
                  <div className="asig-edit-field">
                    <label>Fecha y Hora Entrega Real</label>
                    <input
                      type="datetime-local"
                      value={regularizarData.fecha_inicio}
                      onChange={(e) => setRegularizarData(prev => ({ ...prev, fecha_inicio: e.target.value }))}
                    />
                  </div>
                  <div className="asig-edit-field">
                    <label>Fecha y Hora Fin</label>
                    <input
                      type="datetime-local"
                      value={regularizarData.fecha_fin}
                      onChange={(e) => setRegularizarData(prev => ({ ...prev, fecha_fin: e.target.value }))}
                    />
                  </div>
                </div>

                {/* Notas - full width */}
                <div className="asig-edit-row single">
                  <div className="asig-edit-field">
                    <label>Notas / Observaciones</label>
                    <textarea
                      value={regularizarData.notas}
                      onChange={(e) => setRegularizarData(prev => ({ ...prev, notas: e.target.value }))}
                      rows={3}
                      placeholder="Agregar notas..."
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="asig-modal-actions">
              <button
                className="btn-secondary"
                onClick={handleDismissRegularizarModal}
                disabled={isSubmitting}
              >
                Cancelar
              </button>
              <button
                className="btn-primary"
                onClick={handleSaveRegularizacion}
                disabled={isSubmitting || loadingRegularizar}
              >
                {isSubmitting ? 'Guardando...' : 'Guardar Cambios'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Completar Control */}
      {showControlModal && controlAsignacion && (() => {
        const isAutoCargo = controlAsignacion.horario === 'todo_dia'
        const patente = controlAsignacion.vehiculos?.patente || '-'
        const marca = controlAsignacion.vehiculos?.marca || ''
        const modelo = controlAsignacion.vehiculos?.modelo || ''
        const vehiculoLabel = `${patente} ${marca && modelo ? `- ${marca} ${modelo}` : ''}`.trim()

        const conductoresAsig = controlAsignacion.asignaciones_conductores?.map(ac => ({
          id: (ac as any).conductores?.id || ac.conductor_id,
          nombre: `${(ac as any).conductores?.nombres || ''} ${(ac as any).conductores?.apellidos || ''}`.trim(),
          horario: ac.horario,
        })).filter(c => c.id && c.nombre) || []

        const inputStyle: React.CSSProperties = {
          padding: '10px 12px', border: '1px solid var(--border-primary)', borderRadius: 'var(--radius-md)',
          background: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: '13px',
          width: '100%', outline: 'none', transition: 'border-color 0.2s',
        }
        const labelStyle: React.CSSProperties = {
          fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px', display: 'block',
        }
        const sectionTitleStyle: React.CSSProperties = {
          fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' as const, letterSpacing: '0.05em',
          color: 'var(--text-tertiary)', marginBottom: '12px', paddingBottom: '8px',
          borderBottom: '1px solid var(--border-primary)', display: 'flex', alignItems: 'center', gap: '6px',
        }

        return (
          <div className="asig-modal-overlay" onClick={() => !controlSaving && setShowControlModal(false)}>
            <div className="asig-modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '480px', padding: 0, overflow: 'hidden' }}>

              {/* Header */}
              <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border-primary)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{ width: '36px', height: '36px', borderRadius: 'var(--radius-lg)', background: 'var(--color-primary-light, #ffe5ea)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <ClipboardCheck size={18} style={{ color: 'var(--color-primary)' }} />
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>Completar Control</h3>
                    <span style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>{controlAsignacion.codigo}</span>
                  </div>
                </div>
                <button
                  onClick={() => !controlSaving && setShowControlModal(false)}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-tertiary)', padding: '4px', borderRadius: 'var(--radius-sm)', display: 'flex' }}
                >
                  <XCircle size={20} />
                </button>
              </div>

              {/* Body */}
              <div style={{ padding: '20px 24px', maxHeight: '60vh', overflowY: 'auto' }}>

                {/* Sección: Vehículo y Conductor */}
                <div style={sectionTitleStyle}>
                  <Car size={14} /> Asignación
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 640 ? '1fr' : '1fr 1fr', gap: '10px', marginBottom: '20px' }}>
                  <div style={{ padding: '10px 12px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-primary)' }}>
                    <span style={{ fontSize: '10px', fontWeight: 600, color: 'var(--text-tertiary)', textTransform: 'uppercase' as const, letterSpacing: '0.04em' }}>Vehículo</span>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginTop: '2px' }}>{vehiculoLabel}</div>
                  </div>
                  <div style={{ padding: '10px 12px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-primary)' }}>
                    <span style={{ fontSize: '10px', fontWeight: 600, color: 'var(--text-tertiary)', textTransform: 'uppercase' as const, letterSpacing: '0.04em' }}>Modalidad</span>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginTop: '2px' }}>{isAutoCargo ? 'A Cargo' : 'Turno'}</div>
                  </div>
                </div>

                {/* Conductor(es) */}
                {conductoresAsig.length > 1 ? (
                  <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 640 ? '1fr' : '1fr 1fr', gap: '10px', marginBottom: '20px' }}>
                    {conductoresAsig.map(c => (
                      <div key={c.id} style={{ padding: '10px 12px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-primary)' }}>
                        <span style={{ fontSize: '10px', fontWeight: 600, color: 'var(--text-tertiary)', textTransform: 'uppercase' as const, letterSpacing: '0.04em' }}>{c.horario === 'diurno' ? 'Conductor Diurno' : 'Conductor Nocturno'}</span>
                        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginTop: '2px' }}>{c.nombre}</div>
                      </div>
                    ))}
                  </div>
                ) : conductoresAsig.length === 1 ? (
                  <div style={{ marginBottom: '20px', padding: '10px 12px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-primary)' }}>
                    <span style={{ fontSize: '10px', fontWeight: 600, color: 'var(--text-tertiary)', textTransform: 'uppercase' as const, letterSpacing: '0.04em' }}>Conductor</span>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginTop: '2px' }}>{conductoresAsig[0].nombre}</div>
                  </div>
                ) : null}

                {/* Sección: Datos del Control */}
                <div style={sectionTitleStyle}>
                  <FileText size={14} /> Datos del control
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 640 ? '1fr' : '1fr 1fr', gap: '12px', marginBottom: isControlBariloche ? '16px' : '0' }}>
                  <div>
                    <label style={labelStyle}>Kilometraje <span style={{ color: '#dc2626' }}>*</span></label>
                    <input type="text" placeholder="Ej: 45.000" value={controlForm.km} onChange={(e) => setControlForm(p => ({ ...p, km: e.target.value }))} disabled={controlSaving} style={inputStyle} />
                    {controlVehiculoKmNotFound && (
                      <div style={{ fontSize: '11px', color: '#f59e0b', marginTop: '4px' }}>
                        No se encontró el km registrado del vehículo
                      </div>
                    )}
                  </div>
                  <div>
                    <label style={labelStyle}>Litros de Nafta <span style={{ color: '#dc2626' }}>*</span></label>
                    <input type="text" placeholder="Ej: 30" value={controlForm.ltnafta} onChange={(e) => setControlForm(p => ({ ...p, ltnafta: e.target.value }))} disabled={controlSaving} style={inputStyle} />
                  </div>
                </div>

                {/* Vehículo devuelto: solo plantilla OCT-26 en cambio de vehículo */}
                {controlDevueltoPatente !== null && (
                  <>
                    <div style={{ ...sectionTitleStyle, marginTop: '16px' }}>
                      <FileText size={14} /> Vehículo devuelto
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 640 ? '1fr' : '1fr 1fr', gap: '12px' }}>
                      <div>
                        <label style={labelStyle}>Patente</label>
                        <input type="text" value={controlDevueltoPatente} readOnly disabled style={inputStyle} />
                      </div>
                      <div>
                        <label style={labelStyle}>Kilometraje <span style={{ color: '#dc2626' }}>*</span></label>
                        <input type="text" placeholder="Ej: 45.000" value={controlForm.km_change} onChange={(e) => setControlForm(p => ({ ...p, km_change: e.target.value }))} disabled={controlSaving} style={inputStyle} />
                      </div>
                    </div>
                  </>
                )}

                <div style={{ marginTop: '12px', marginBottom: isControlBariloche ? '16px' : '0' }}>
                  <label style={labelStyle}>Observaciones <span style={{ color: '#dc2626' }}>*</span></label>
                  <textarea
                    placeholder="Ingrese observaciones del control..."
                    value={controlForm.observations}
                    onChange={(e) => setControlForm(p => ({ ...p, observations: e.target.value }))}
                    disabled={controlSaving}
                    rows={3}
                    style={{ ...inputStyle, resize: 'vertical', minHeight: '60px' }}
                  />
                </div>

                {isControlBariloche && (
                  <>
                    <div style={{ marginTop: '12px', marginBottom: '12px' }}>
                      <label style={labelStyle}>Estado de Cristales</label>
                      <input type="text" placeholder="Ej: Buen estado, sin rajaduras" value={controlForm.cristal_status} onChange={(e) => setControlForm(p => ({ ...p, cristal_status: e.target.value }))} disabled={controlSaving} style={inputStyle} />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 640 ? '1fr' : '1fr 1fr', gap: '12px', marginBottom: '12px' }}>
                      <div>
                        <label style={labelStyle}>Bajos y Carter</label>
                        <input type="text" placeholder="Ej: Sin pérdidas" value={controlForm.carter} onChange={(e) => setControlForm(p => ({ ...p, carter: e.target.value }))} disabled={controlSaving} style={inputStyle} />
                      </div>
                      <div>
                        <label style={labelStyle}>Neumáticos</label>
                        <input type="text" placeholder="Ej: Buen estado" value={controlForm.tires} onChange={(e) => setControlForm(p => ({ ...p, tires: e.target.value }))} disabled={controlSaving} style={inputStyle} />
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 640 ? '1fr' : '1fr 1fr', gap: '12px', marginBottom: '12px' }}>
                      <div>
                        <label style={labelStyle}>Otros Documentos</label>
                        <input type="text" placeholder="Ej: VTV, seguro" value={controlForm.others_docs} onChange={(e) => setControlForm(p => ({ ...p, others_docs: e.target.value }))} disabled={controlSaving} style={inputStyle} />
                      </div>
                      <div>
                        <label style={labelStyle}>Otros Accesorios</label>
                        <input type="text" placeholder="Ej: Matafuegos, baliza" value={controlForm.other_accesory} onChange={(e) => setControlForm(p => ({ ...p, other_accesory: e.target.value }))} disabled={controlSaving} style={inputStyle} />
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 640 ? '1fr' : window.innerWidth < 768 ? '1fr 1fr' : '1fr 1fr 1fr', gap: '12px', marginBottom: '12px' }}>
                      <div>
                        <label style={labelStyle}>Marca Cadenas</label>
                        <input type="text" placeholder="-" value={controlForm.make_chains} onChange={(e) => setControlForm(p => ({ ...p, make_chains: e.target.value }))} disabled={controlSaving} style={inputStyle} />
                      </div>
                      <div>
                        <label style={labelStyle}>Estado Cadenas</label>
                        <input type="text" placeholder="-" value={controlForm.status_chains} onChange={(e) => setControlForm(p => ({ ...p, status_chains: e.target.value }))} disabled={controlSaving} style={inputStyle} />
                      </div>
                      <div>
                        <label style={labelStyle}>Tensores Cadenas</label>
                        <input type="text" placeholder="-" value={controlForm.tensioners_chains} onChange={(e) => setControlForm(p => ({ ...p, tensioners_chains: e.target.value }))} disabled={controlSaving} style={inputStyle} />
                      </div>
                    </div>
                    <div>
                      <label style={labelStyle}>Kit Otros</label>
                      <input type="text" placeholder="-" value={controlForm.others_kit} onChange={(e) => setControlForm(p => ({ ...p, others_kit: e.target.value }))} disabled={controlSaving} style={inputStyle} />
                    </div>
                  </>
                )}
              </div>

              {/* Footer */}
              <div style={{ padding: '16px 24px', borderTop: '1px solid var(--border-primary)', display: 'flex', justifyContent: 'flex-end', gap: '10px', background: 'var(--bg-secondary)' }}>
                <button
                  className="btn-secondary"
                  onClick={() => setShowControlModal(false)}
                  disabled={controlSaving}
                  style={{ padding: '9px 18px', borderRadius: 'var(--radius-md)', fontSize: '13px', fontWeight: 600 }}
                >
                  Cancelar
                </button>
                <button
                  onClick={handleSubmitControl}
                  disabled={controlSaving || conductoresAsig.length === 0}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '6px',
                    padding: '9px 22px', borderRadius: 'var(--radius-md)', fontSize: '13px', fontWeight: 600,
                    cursor: (controlSaving || conductoresAsig.length === 0) ? 'not-allowed' : 'pointer',
                    border: 'none', background: 'var(--color-primary)', color: 'white',
                    opacity: (controlSaving || conductoresAsig.length === 0) ? 0.5 : 1,
                    transition: 'opacity 0.2s',
                  }}
                >
                  <ClipboardCheck size={15} />
                  {controlSaving ? 'Generando documento...' : 'Guardar Datos'}
                </button>
              </div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}

export default AsignacionesModule
