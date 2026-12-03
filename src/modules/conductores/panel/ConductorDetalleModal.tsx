// Modal "Ver detalle" del Panel de Conductores. Vista densa para admin:
// cabecera + KPIs + pestañas (Facturación, Historial de saldo, Historial de garantía,
// Multas, Km recorridos, Historial de asignaciones, Historial de bajas, Incidencias) como tablas compactas.
// Reusa la misma logica de datos que el portal Mi Espacio.

import { CalificacionTab } from './CalificacionEstrellas'
import { IncidenciasConductorTab } from './IncidenciasConductorTab'
import type { Calificacion } from './calificacionConductor'
import { useState, useEffect, useMemo, Fragment } from 'react'
import { X, AlertTriangle, Wallet, Gauge, Receipt, Info, ShieldCheck, BadgeCheck, CalendarDays, Hash, Scale, PiggyBank, ChevronDown, MessageSquare } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { formatPlata, formatNumero } from '../../../utils/format'
import { calcularKmSemanasConductor, type KmSemanaConductor } from '../../portal/kmRecorridos'
import { cargarMultasConductor, cargarFacturacionConductor, cargarResumenExtra, cargarExcesoKmConductor, cargarAsignacionesConductor, cargarHistorialBajasConductor, cargarGarantiaConductor, cargarKardexSaldoConductor, cargarRendimientoCabifyConductor, cargarRendimientoDidiConductor, calcularResumenGarantia, saldoActualKardex, ESTADO_GARANTIA_UI, type MultaDetalle, type FacturacionSemana, type ResumenExtra, type ExcesoKmConductor, type AsignacionHist, type BajaHist, type GarantiaKardex, type SaldoKardex, type CabifySemanaRend, type DidiSemanaRend } from './conductorDetalleService'
import type { ConductorPanelRow } from './conductoresPanelService'
import { SemanaDetalleModal } from './SemanaDetalleModal'
import { SaldoHistorialTab } from './SaldoHistorialTab'
import { GarantiaHistorialTab } from './GarantiaHistorialTab'
import { RendimientoCabifyTab } from './RendimientoCabifyTab'
import { RendimientoDidiTab } from './RendimientoDidiTab'
import { ToshipassConductorTab } from './ToshipassConductorTab'
import { ComparacionSemana } from '../../../components/ui/ComparacionSemana'
import { analizarRegimenToshipass, CODIGO_TOSHIPASS, type RegimenToshipass } from '../../facturacion/utils/toshipass'
import { Spinner } from '../../../components/ui/LoadingOverlay'
import { EmptyState } from '../../../components/ui/EstadosVista'
import './ConductorDetalleModal.css'
import { PatenteBadge } from '../../../components/ui/PatenteBadge'
import { BitacoraSeguimiento } from './BitacoraSeguimiento'
import { BcraConductor } from './BcraConductor'
import { formatFecha } from '../../../utils/format'
import { hoyART } from '../../../utils/fechaArgentina'

// Orden de las pestañas tal como se muestran en la barra (izq -> der).
export type Tab = 'cobranza' | 'facturacion' | 'saldo' | 'garantia' | 'toshipass' | 'multas' | 'km' | 'cabify' | 'didi' | 'asignaciones' | 'bajas' | 'calificacion' | 'incidencias'

// Etiqueta legible de turno/horario y estados para los historiales.
function horarioLabel(h: string | null): string {
  if (h === 'nocturno') return 'Nocturno'
  if (h === 'diurno') return 'Diurno'
  if (h === 'todo_dia') return 'A cargo'
  return h || '—'
}
// Fechas: formatFecha (utils/format) toma un 'yyyy-MM-dd' como dia de calendario
// (sin corrimiento por UTC) y convierte los timestamps a hora Argentina.

function fmtFechaCorta(s: string | null): string {
  if (!s) return '—'
  const txt = formatFecha(s)
  return txt === '-' ? '—' : txt
}

function fmtFecha(s: string | null): string {
  if (!s) return '—'
  const txt = formatFecha(s)
  return txt === '-' ? '—' : txt
}

// Fechas 'yyyy-MM-dd' del desglose diario de km: se parsean como fecha LOCAL.
// Con `new Date('2026-08-03')` el string se interpreta como UTC y en zonas con
// offset negativo (Lima, Buenos Aires) se mostraría el día anterior.
function parseFechaDia(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '')
  if (!m) return null
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}
function fmtFechaDia(s: string): string {
  const d = parseFechaDia(s)
  return d ? formatFecha(s) : '—'
}
function diaSemanaLabel(s: string): string {
  const d = parseFechaDia(s)
  if (!d) return '—'
  const txt = d.toLocaleDateString('es-AR', { weekday: 'long' })
  return txt.charAt(0).toUpperCase() + txt.slice(1)
}

// Turno de la semana: a cargo, o el horario (diurno/nocturno) si es modalidad turno.
function turnoKmLabel(modalidad: string | null, horario: string | null): string {
  if (modalidad === 'a_cargo' || horario === 'todo_dia') return 'A cargo'
  if (horario === 'nocturno') return 'Nocturno'
  if (horario === 'diurno') return 'Diurno'
  if (modalidad) return modalidad.charAt(0).toUpperCase() + modalidad.slice(1)
  return '—'
}

export function ConductorDetalleModal({
  conductor,
  onClose,
  mostrarIntercom = false,
  tabInicial = 'multas',
  calificacion,
}: {
  conductor: ConductorPanelRow
  onClose: () => void
  // Opt-in: muestra el botón "Abrir conversación" de Intercom. Hoy solo lo activa
  // Distribución en mapa v2; el resto de los usos del modal no cambia.
  mostrarIntercom?: boolean
  /** Pestaña con la que abre (por defecto Multas, como siempre). */
  tabInicial?: Tab
  /** Calificación de la semana en curso (avance), para la pestaña Calificación. */
  calificacion?: Calificacion | null
}) {
  const [tab, setTab] = useState<Tab>(tabInicial)
  const [multas, setMultas] = useState<MultaDetalle[]>([])
  const [facturacion, setFacturacion] = useState<FacturacionSemana[]>([])
  const [km, setKm] = useState<KmSemanaConductor[]>([])
  const [excesoKm, setExcesoKm] = useState<ExcesoKmConductor>({ porSemana: new Map(), pendienteTotal: 0 })
  const [asignaciones, setAsignaciones] = useState<AsignacionHist[]>([])
  const [bajas, setBajas] = useState<BajaHist[]>([])
  const [loadingHist, setLoadingHist] = useState(true)
  // Garantía: se carga una sola vez y alimenta tanto los KPIs de la cabecera como
  // la pestaña "Historial de garantía".
  const [garantia, setGarantia] = useState<GarantiaKardex | null>(null)
  const [garantiaLoading, setGarantiaLoading] = useState(true)
  // Kardex de saldos: igual, una sola carga para los KPIs y la pestaña.
  const [saldoKardex, setSaldoKardex] = useState<SaldoKardex | null>(null)
  const [saldoLoading, setSaldoLoading] = useState(true)
  const [resumen, setResumen] = useState<ResumenExtra>({ gananciaCabify: 0 })
  // Rendimiento Cabify semana a semana (pestaña propia). Carga en paralelo:
  // no bloquea al resto del modal ni a los KPIs.
  const [cabifySemanas, setCabifySemanas] = useState<CabifySemanaRend[]>([])
  const [cabifyLoading, setCabifyLoading] = useState(true)
  // Rendimiento DiDi semana a semana (didi_historico), igual que Cabify.
  const [didiSemanas, setDidiSemanas] = useState<DidiSemanaRend[]>([])
  const [didiLoading, setDidiLoading] = useState(true)
  const [loading, setLoading] = useState(true)
  const [kmLoading, setKmLoading] = useState(true)
  const [semanaSel, setSemanaSel] = useState<FacturacionSemana | null>(null)
  // Semanas con el desglose diario de km desplegado (clave `${semana}-${anio}`).
  const [kmAbiertas, setKmAbiertas] = useState<Set<string>>(new Set())
  const [deudaOpen, setDeudaOpen] = useState(false)
  // Conversación de Intercom del conductor: undefined = buscando, null = no tiene.
  // Se consulta aparte porque la fila del panel (ConductorPanelRow) no la trae.
  const [idConversation, setIdConversation] = useState<string | null | undefined>(undefined)

  // Pestañas de rendimiento por app (2026-12-03): solo Cabify si tiene Cabify, solo DiDi si
  // tiene DiDi, las dos si tiene las dos. Se decide con los datos de cada app; mientras
  // cargan, con la columna App del panel (si no viene, se muestra hasta saber).
  const verCabify = cabifyLoading ? (conductor.apps?.includes('Cabify') ?? true) : cabifySemanas.length > 0
  const verDidi = didiLoading ? (conductor.apps?.includes('DiDi') ?? true) : didiSemanas.length > 0
  // Si la pestaña elegida deja de mostrarse, pasa a la de la otra app (o a Multas)
  useEffect(() => {
    if (tab === 'cabify' && !verCabify) setTab(verDidi ? 'didi' : 'multas')
    else if (tab === 'didi' && !verDidi) setTab(verCabify ? 'cabify' : 'multas')
  }, [tab, verCabify, verDidi])

  useEffect(() => {
    if (!mostrarIntercom) return
    let vivo = true
    setIdConversation(undefined)
    supabase
      .from('conductores')
      .select('id_conversation')
      .eq('id', conductor.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!vivo) return
        if (error) console.warn('[ConductorDetalleModal] No se pudo leer id_conversation:', error.message)
        const id = typeof data?.id_conversation === 'string' ? data.id_conversation.trim() : ''
        setIdConversation(id || null)
      })
    return () => { vivo = false }
  }, [mostrarIntercom, conductor.id])

  useEffect(() => {
    // Escape cierra el modal de arriba: primero el detalle de deuda, luego el de
    // semana (que lo maneja él mismo), y por último este modal.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (deudaOpen) { setDeudaOpen(false); return }
      if (!semanaSel) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, semanaSel, deudaOpen])

  useEffect(() => {
    let vivo = true
    setLoading(true)
    setKmLoading(true)

    // GRUPO RÁPIDO (multas + facturación + exceso KM): destraba el modal. La pestaña
    // Multas (la que se ve por defecto) y los KPIs de deuda/facturación dependen solo
    // de esto, así que se muestran apenas resuelve, sin esperar al cálculo de km.
    Promise.all([
      cargarMultasConductor({ id: conductor.id, nombres: conductor.nombres, apellidos: conductor.apellidos }),
      cargarFacturacionConductor(conductor.id),
      cargarExcesoKmConductor(conductor.id).catch(() => ({ porSemana: new Map(), pendienteTotal: 0 })),
    ]).then(([m, f, ex]) => {
      if (!vivo) return
      setMultas(m); setFacturacion(f); setExcesoKm(ex)
      // Resumen extra (Cabify) usa el rango de la última semana facturada. Se dispara
      // en cuanto está la facturación, en paralelo con el cálculo de km.
      // Última semana CERRADA (la en curso es parcial), igual que las tarjetas
      const hoyCorte = hoyART()
      const cerrada = f.find(x => !x.fechaFin || x.fechaFin.slice(0, 10) < hoyCorte)
      const rango = cerrada && cerrada.fechaInicio && cerrada.fechaFin
        ? { inicio: cerrada.fechaInicio, fin: cerrada.fechaFin }
        : null
      cargarResumenExtra(
        { id: conductor.id, nombres: conductor.nombres, apellidos: conductor.apellidos, dni: conductor.dni },
        rango,
      ).then(ext => { if (vivo) setResumen(ext) }).catch(() => { /* ignora */ })
    }).finally(() => { if (vivo) setLoading(false) })

    // Historiales de asignaciones y bajas (consultas livianas, en paralelo).
    setLoadingHist(true)
    Promise.all([
      cargarAsignacionesConductor(conductor.id).catch(() => [] as AsignacionHist[]),
      cargarHistorialBajasConductor(conductor.id).catch(() => [] as BajaHist[]),
    ]).then(([asig, bj]) => {
      if (!vivo) return
      setAsignaciones(asig); setBajas(bj)
    }).finally(() => { if (vivo) setLoadingHist(false) })

    // Garantía (kardex + facturación de garantía), también en paralelo.
    setGarantiaLoading(true)
    cargarGarantiaConductor(conductor.id, conductor.dni)
      .then(gk => { if (vivo) setGarantia(gk) })
      .catch(() => { if (vivo) setGarantia(null) })
      .finally(() => { if (vivo) setGarantiaLoading(false) })

    // Kardex de saldos (control_saldos), también en paralelo.
    setSaldoLoading(true)
    cargarKardexSaldoConductor(conductor.id)
      .then(sk => { if (vivo) setSaldoKardex(sk) })
      .catch(() => { if (vivo) setSaldoKardex(null) })
      .finally(() => { if (vivo) setSaldoLoading(false) })

    // Rendimiento Cabify (histórico semanal), también en paralelo. Si falla, la
    // pestaña muestra el vacío en vez de tumbar el modal.
    setCabifyLoading(true)
    cargarRendimientoCabifyConductor({ id: conductor.id, nombres: conductor.nombres, apellidos: conductor.apellidos, dni: conductor.dni })
      .then(sem => { if (vivo) setCabifySemanas(sem) })
      .catch(() => { if (vivo) setCabifySemanas([]) })
      .finally(() => { if (vivo) setCabifyLoading(false) })

    // Rendimiento DiDi (histórico semanal de didi_historico), también en paralelo.
    setDidiLoading(true)
    cargarRendimientoDidiConductor(conductor.id)
      .then(sem => { if (vivo) setDidiSemanas(sem) })
      .catch(() => { if (vivo) setDidiSemanas([]) })
      .finally(() => { if (vivo) setDidiLoading(false) })

    // KM en paralelo y sin bloquear: es el cálculo más pesado (recorre viajes GPS).
    // Alimenta solo la pestaña Km y el KPI "Km última semana".
    calcularKmSemanasConductor(supabase, { id: conductor.id, nombres: conductor.nombres || '', apellidos: conductor.apellidos || '' })
      .then(r => { if (vivo) setKm(r.semanas) })
      .catch(() => { if (vivo) setKm([]) })
      .finally(() => { if (vivo) setKmLoading(false) })

    return () => { vivo = false }
  }, [conductor.id, conductor.nombres, conductor.apellidos, conductor.dni])

  // Resumen de garantía derivado del kardex: lo comparten los KPIs y la pestaña.
  // Régimen: Toshipass (tarifa nueva) o garantía. Nunca los dos (ver utils/toshipass.ts).
  // undefined = cargando; null = garantía.
  const [toshipass, setToshipass] = useState<RegimenToshipass | null | undefined>(undefined)
  const [toshipassCobro, setToshipassCobro] = useState<{ facturado: number; cobrado: number } | null>(null)
  // Toshipass por semana (id de facturación → monto), para la pestaña Toshipass
  const [toshipassMontos, setToshipassMontos] = useState<Map<string, number> | null>(null)
  useEffect(() => {
    let activo = true
    analizarRegimenToshipass([conductor.id])
      .then(m => { if (activo) setToshipass(m.get(conductor.id) ?? null) })
      .catch(() => { if (activo) setToshipass(null) })
    return () => { activo = false }
  }, [conductor.id])
  useEffect(() => {
    if (!toshipass || !facturacion.length) { setToshipassCobro(null); setToshipassMontos(toshipass ? new Map() : null); return }
    let activo = true
    ;(async () => {
      const { data } = await (supabase.from('facturacion_detalle') as any)
        .select('facturacion_id, total')
        .eq('concepto_codigo', CODIGO_TOSHIPASS)
        .in('facturacion_id', facturacion.map(f => f.id))
      // Cobrado: proporción pagada de cada semana aplicada al Toshipass de esa semana
      let facturado = 0
      let cobrado = 0
      const montos = new Map<string, number>()
      for (const d of (data || []) as { facturacion_id: string; total: number }[]) {
        const monto = Number(d.total) || 0
        montos.set(d.facturacion_id, (montos.get(d.facturacion_id) ?? 0) + monto)
        const sem = facturacion.find(f => f.id === d.facturacion_id)
        facturado += monto
        cobrado += monto * Math.min(1, Math.max(0, (sem?.cobertura ?? 0) / 100))
      }
      if (activo) { setToshipassCobro({ facturado, cobrado }); setToshipassMontos(montos) }
    })().catch(() => { if (activo) { setToshipassCobro(null); setToshipassMontos(new Map()) } })
    return () => { activo = false }
  }, [toshipass, facturacion])

  // Cobertura de la facturación: última semana facturada contra la anterior
  // Semanas cerradas (ya terminó el domingo). La semana en curso es una facturación
  // parcial: no se usa para «última semana», cobertura, saldo ni deuda (igual que la
  // tabla del panel, que muestra la última semana cerrada). En la lista se ve como «En curso».
  const hoy = hoyART()
  const esSemanaEnCurso = (f: FacturacionSemana) => !!f.fechaFin && f.fechaFin.slice(0, 10) >= hoy
  const factCerradas = useMemo(() => facturacion.filter(f => !esSemanaEnCurso(f)), [facturacion, hoy]) // eslint-disable-line react-hooks/exhaustive-deps

  const cobertura = useMemo(() => {
    const ult = factCerradas[0]
    const ant = factCerradas[1]
    return ult ? { semana: ult.semana, actual: ult.cobertura, anterior: ant ? ant.cobertura : null, cubrio: ult.estado !== 'pendiente' } : null
  }, [factCerradas])

  const garantiaResumen = useMemo(
    () => (garantia ? calcularResumenGarantia(garantia, conductor.activo) : null),
    [garantia, conductor.activo],
  )

  // Saldo vigente + su relación con el fondo de garantía (mismos criterios que la
  // tabla del panel: la deuda se expresa en positivo y se le resta la garantía).
  const saldoKpis = useMemo(() => {
    const saldo = saldoActualKardex(saldoKardex)
    const pendiente = Math.max(0, -saldo)
    const aFavor = Math.max(0, saldo)
    const garantiaPagada = garantiaResumen?.totalRealPagado ?? 0
    return { saldo, pendiente, aFavor, garantiaPagada, diferencia: pendiente - garantiaPagada }
  }, [saldoKardex, garantiaResumen])

  const factStats = useMemo(() => {
    const totales = factCerradas.map(f => f.proforma)
    const sum = totales.reduce((a, b) => a + b, 0)
    const ultima = totales[0] || 0
    const anterior = totales[1] || 0
    const variacion = anterior > 0 ? ((ultima - anterior) / anterior) * 100 : 0
    // Saldo actual = saldo de la última semana (proforma - aportes). Vía saldo_anterior
    // ya arrastra el acumulado, así que es el saldo vigente. Igual que el portal.
    // Positivo = pendiente (deuda), negativo = a favor.
    const saldoNet = factCerradas.length ? factCerradas[0].saldo : 0
    return { ultima, variacion, promedio: totales.length ? sum / totales.length : 0, totalSemanas: totales.length, saldoNet }
  }, [factCerradas])

  const kpis = useMemo(() => {
    // km viene ordenado de la semana más reciente a la más antigua: la última semana es km[0].
    const kmUltima = km.length ? km[0].km : 0
    const factUltima = factCerradas.length ? factCerradas[0].proforma : 0
    // Deuda pendiente = multas pendientes de pago + saldo pendiente (Saldo Actual)
    //   + penalidades de exceso de KM en estado pendiente (aún no aplicadas).
    // Los tres componentes son disjuntos (lo pendiente aún no entró a facturación).
    const multasPendientes = conductor.montoPendiente
    const saldoPendiente = Math.max(0, factStats.saldoNet)
    // Segmentación del saldo pendiente: cuánto es arrastre de la semana anterior
    // (saldo_anterior de la última semana) y cuánto es lo que se cobra esta semana.
    const saldoAnterior = saldoPendiente > 0 ? (factCerradas[0]?.saldoAnterior ?? 0) : 0
    const saldoActualSemana = saldoPendiente - saldoAnterior
    const excesoPendiente = excesoKm.pendienteTotal
    const deuda = multasPendientes + saldoPendiente + excesoPendiente
    return {
      multas: conductor.cantidadMultas,
      deuda,
      multasPendientes,
      saldoPendiente,
      saldoAnterior,
      saldoActualSemana,
      excesoPendiente,
      kmUltima,
      factUltima,
    }
  }, [km, factCerradas, conductor, factStats.saldoNet, excesoKm.pendienteTotal])

  return (
    <div className="cdet-overlay" onClick={onClose}>
      <div className="cdet-modal" onClick={e => e.stopPropagation()}>
        <button className="cdet-close" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>

        {/* Cabecera */}
        <div className="cdet-header">
          <div className="cdet-avatar">{(conductor.nombre || '?').split(' ').map(w => w[0]).slice(0, 2).join('')}</div>
          <div>
            <div className="cdet-name">{conductor.nombre || '—'}</div>
            <div className="cdet-meta">
              DNI {conductor.dni || '—'}
              {conductor.vehiculoAsignado && <> · <PatenteBadge patente={conductor.vehiculoAsignado} size="sm" /></>}
              {' · '}<span className={conductor.activo ? 'cdet-ok' : 'cdet-off'}>{conductor.activo ? 'Activo' : (conductor.estadoCodigo || 'Inactivo')}</span>
            </div>
          </div>
          {mostrarIntercom && (
            <button
              className="cdet-intercom"
              disabled={!idConversation}
              onClick={() => {
                if (idConversation) window.open(`https://app.intercom.com/a/inbox/ogv74k5c/inbox/conversation/${encodeURIComponent(idConversation)}`, '_blank', 'noopener,noreferrer')
              }}
              title={idConversation === undefined ? 'Buscando conversación…' : idConversation ? 'Abrir la conversación en Intercom' : 'Sin conversación de Intercom'}
            >
              <MessageSquare size={14} /> Abrir conversación
            </button>
          )}
        </div>

        {/* KPIs */}
        <div className="cdet-kpis">
          <div className="cdet-kpi"><span className="cdet-kpi-ico"><AlertTriangle size={15} /></span><div><div className="cdet-kpi-val">{kpis.multas}</div><div className="cdet-kpi-lbl">Multas</div></div></div>
          <div className="cdet-kpi">
            <span className="cdet-kpi-ico"><Wallet size={15} /></span>
            <div>
              <div className="cdet-kpi-val danger">{formatPlata(kpis.deuda, { decimales: 2 })}</div>
              <div className="cdet-kpi-lbl">Deuda pendiente</div>
            </div>
            <button className="cdet-kpi-detalle" onClick={() => setDeudaOpen(true)} title="Ver detalle del cálculo">
              <Info size={12} /> Detalle
            </button>
          </div>
          <div className="cdet-kpi"><span className="cdet-kpi-ico"><Gauge size={15} /></span><div><div className="cdet-kpi-val">{kmLoading ? '…' : `${Math.round(kpis.kmUltima).toLocaleString('es-AR')} km`}</div><div className="cdet-kpi-lbl">Km última semana <ComparacionSemana actual={kpis.kmUltima} anterior={km[1]?.km} etiqueta="" /></div></div></div>
          <div className="cdet-kpi"><span className="cdet-kpi-ico"><Receipt size={15} /></span><div><div className="cdet-kpi-val">{formatPlata(kpis.factUltima, { decimales: 2 })}</div><div className="cdet-kpi-lbl">Facturación última semana <ComparacionSemana actual={kpis.factUltima} anterior={factCerradas[1]?.proforma} moneda invertido etiqueta="" /></div></div></div>

          {/* Saldo del último movimiento del kardex (mismo número que el hero de
              la pestaña "Historial de saldo") y su diferencia contra la garantía. */}
          <div className="cdet-kpi">
            <span className="cdet-kpi-ico"><Scale size={15} /></span>
            <div>
              <div className={`cdet-kpi-val ${saldoKpis.pendiente > 0 ? 'danger' : saldoKpis.aFavor > 0 ? 'ok' : ''}`}>
                {saldoLoading ? '…' : formatPlata(saldoKpis.pendiente > 0 ? saldoKpis.pendiente : saldoKpis.aFavor, { decimales: 2 })}
              </div>
              <div className="cdet-kpi-lbl">
                {saldoKpis.pendiente > 0 ? 'Saldo pendiente' : saldoKpis.aFavor > 0 ? 'Saldo a favor' : 'Saldo pendiente'}
              </div>
            </div>
          </div>
          <div className="cdet-kpi">
            <span className="cdet-kpi-ico"><PiggyBank size={15} /></span>
            <div>
              <div className={`cdet-kpi-val ${saldoKpis.diferencia > 0 ? 'danger' : 'ok'}`}>
                {saldoLoading || garantiaLoading ? '…' : formatPlata(saldoKpis.diferencia, { decimales: 2 })}
              </div>
              <div className="cdet-kpi-lbl">
                Saldo − garantía · {saldoKpis.diferencia > 0 ? 'sin cubrir' : 'cubierto'}
              </div>
              {/* Operandos a la vista: de dónde sale la resta. */}
              <div
                className="cdet-kpi-sub"
                title={`Saldo pendiente ${formatPlata(saldoKpis.pendiente, { decimales: 2 })} − garantía pagada ${formatPlata(saldoKpis.garantiaPagada, { decimales: 2 })}`}
              >
                {formatPlata(saldoKpis.pendiente, { decimales: 2 })} − {formatPlata(saldoKpis.garantiaPagada, { decimales: 2 })}
              </div>
            </div>
          </div>

          {/* Garantía: mismos números que la pestaña "Historial de garantía".
              Si el conductor no tiene garantía cargada, se muestran en gris. */}
          <div className="cdet-kpi">
            <span className="cdet-kpi-ico"><ShieldCheck size={15} /></span>
            {toshipass ? (
              <div>
                <div className="cdet-kpi-val">{toshipassCobro ? formatPlata(Math.round(toshipassCobro.cobrado)) : '…'}</div>
                <div className="cdet-kpi-lbl">
                  {toshipassCobro ? `Toshipass cobrado · de ${formatPlata(Math.round(toshipassCobro.facturado))}` : 'Toshipass cobrado'}
                </div>
              </div>
            ) : (
              <div>
                <div className="cdet-kpi-val">
                  {garantiaLoading ? '…' : garantiaResumen ? formatPlata(garantiaResumen.totalRealPagado, { decimales: 2 }) : '—'}
                </div>
                <div className="cdet-kpi-lbl">
                  {garantiaResumen
                    ? `Garantía pagada · de ${formatPlata(Math.round(garantiaResumen.montoTotal))}`
                    : 'Garantía pagada'}
                </div>
              </div>
            )}
          </div>
          <div className="cdet-kpi">
            <span className="cdet-kpi-ico"><BadgeCheck size={15} /></span>
            <div>
              <div className="cdet-kpi-val">
                {toshipass === undefined || (!toshipass && garantiaLoading) ? '…' : toshipass ? (
                  <span className="cdet-kpi-badge" style={{ color: '#5b21b6' }}>
                    Toshipass · desde {toshipass.desde.slice(8, 10)}/{toshipass.desde.slice(5, 7)}
                  </span>
                ) : garantiaResumen ? (() => {
                  const ui = ESTADO_GARANTIA_UI[garantiaResumen.estado] || { label: garantiaResumen.estado, color: '#6b7280', bg: '#f3f4f6' }
                  return <span className="cdet-kpi-badge" style={{ color: ui.color }}>Garantía · {ui.label}</span>
                })() : <span className="cdet-kpi-badge">Sin garantía</span>}
              </div>
              <div className="cdet-kpi-lbl">{toshipass ? 'Régimen: Toshipass (tarifa nueva)' : 'Régimen: garantía'}</div>
              {cobertura && (
                <div className="cdet-kpi-sub" style={{ fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ color: cobertura.cubrio ? '#047857' : '#b91c1c', fontWeight: 600 }}>
                    S{String(cobertura.semana).padStart(2, '0')}: {cobertura.cubrio ? 'cubrió' : `no cubrió (${Math.round(cobertura.actual)}%)`}
                  </span>
                  <ComparacionSemana actual={cobertura.actual} anterior={cobertura.anterior} puntos etiqueta="" />
                </div>
              )}
            </div>
          </div>
          <div className="cdet-kpi">
            <span className="cdet-kpi-ico"><CalendarDays size={15} /></span>
            <div>
              <div className="cdet-kpi-val">
                {garantiaLoading ? '…' : garantiaResumen?.ultimaSemanaPago
                  ? `${garantiaResumen.ultimaSemanaPago.anio} S${String(garantiaResumen.ultimaSemanaPago.semana).padStart(2, '0')}`
                  : '—'}
              </div>
              <div className="cdet-kpi-lbl" title="Semana en la que se facturó la última cuota del fondo de garantía">Última cuota de garantía</div>
            </div>
          </div>
          <div className="cdet-kpi">
            <span className="cdet-kpi-ico"><Hash size={15} /></span>
            <div>
              <div className="cdet-kpi-val">
                {garantiaLoading ? '…' : garantiaResumen?.ultimaCuotaNumero != null ? garantiaResumen.ultimaCuotaNumero : '—'}
              </div>
              <div className="cdet-kpi-lbl">N° de esa cuota (garantía)</div>
            </div>
          </div>
        </div>

        {/* Tabs */}
        <div className="cdet-tabs">
          <button className={tab === 'calificacion' ? 'active' : ''} onClick={() => setTab('calificacion')}>Calificación</button>
          <button className={tab === 'facturacion' ? 'active' : ''} onClick={() => setTab('facturacion')}>Facturación</button>
          <button className={tab === 'saldo' ? 'active' : ''} onClick={() => setTab('saldo')}>Saldo</button>
          <button className={tab === 'garantia' ? 'active' : ''} onClick={() => setTab('garantia')}>Garantía</button>
          {/* Solo para conductores en régimen Toshipass (tarifa nueva) */}
          {toshipass && (
            <button className={tab === 'toshipass' ? 'active' : ''} onClick={() => setTab('toshipass')}>Toshipass</button>
          )}
          <button className={tab === 'multas' ? 'active' : ''} onClick={() => setTab('multas')}>Multas</button>
          <button className={tab === 'km' ? 'active' : ''} onClick={() => setTab('km')}>Km recorridos</button>
          {verCabify && <button className={tab === 'cabify' ? 'active' : ''} onClick={() => setTab('cabify')}>Rendimiento Cabify</button>}
          {verDidi && <button className={tab === 'didi' ? 'active' : ''} onClick={() => setTab('didi')}>Rendimiento DiDi</button>}
          <button className={tab === 'asignaciones' ? 'active' : ''} onClick={() => setTab('asignaciones')}>Asignaciones</button>
          <button className={tab === 'bajas' ? 'active' : ''} onClick={() => setTab('bajas')}>Bajas</button>
          <button className={tab === 'incidencias' ? 'active' : ''} onClick={() => setTab('incidencias')}>Incidencias</button>
          <button className={tab === 'cobranza' ? 'active' : ''} onClick={() => setTab('cobranza')}>Seguimiento</button>
        </div>

        <div className="cdet-body">
          {/* Historial de saldo: kardex de control_saldos (mismo modal que Facturación > Saldos, solo lectura). */}
          {tab === 'cobranza' ? (
            // Situación en el BCRA y, abajo, la bitácora de seguimiento: notas de cobranza +
            // llamadas de 2Chat desde que tiene asignación
            <>
              <BcraConductor conductorId={conductor.id} />
              <BitacoraSeguimiento conductorId={conductor.id} />
            </>
          ) : tab === 'calificacion' ? (
            <CalificacionTab conductorId={conductor.id} enCurso={calificacion} />
          ) : tab === 'incidencias' ? (
            <IncidenciasConductorTab conductorId={conductor.id} />
          ) : tab === 'saldo' ? (
            <SaldoHistorialTab
              data={saldoKardex}
              loading={saldoLoading}
              nombre={conductor.nombre || '—'}
              dni={conductor.dni}
              cuit={conductor.ruc}
            />
          ) : tab === 'toshipass' && toshipass ? (
            <ToshipassConductorTab regimen={toshipass} facturacion={facturacion} montos={toshipassMontos} />
          ) : tab === 'garantia' ? (
            /* Historial de garantía: kardex de control_garantias (mismo modal que Facturación > Garantías, solo lectura). */
            <GarantiaHistorialTab
              data={garantia}
              resumen={garantiaResumen}
              loading={garantiaLoading}
            />
          ) : tab === 'cabify' ? (
            /* Rendimiento Cabify: histórico semanal + semana en curso (misma fuente
               que Integraciones > Cabify y que la columna del panel). */
            <RendimientoCabifyTab data={cabifySemanas} loading={cabifyLoading} kmSemanas={km} />
          ) : tab === 'didi' ? (
            /* Rendimiento DiDi: mismo formato, de didi_historico (robot DiDi Fleet). */
            <RendimientoDidiTab data={didiSemanas} loading={didiLoading} kmSemanas={km} />
          ) : loading ? (
            <Spinner size="sm" message="Cargando…" />
          ) : tab === 'multas' ? (
            multas.length === 0 ? <EmptyState size="sm" title="Sin multas atribuidas." /> : (
              <table className="cdet-table">
                <thead><tr>
                  <th>Fecha</th><th>Infracción</th><th>Patente</th><th>Estado</th>
                  <th className="r">Importe</th><th className="r">Con desc.</th><th>Vto. desc.</th><th className="r">Monto de incidencia</th><th>Semana de pago</th>
                </tr></thead>
                <tbody>
                  {multas.map(m => {
                    // Resaltar en verde la columna cuyo importe se está cobrando (el que
                    // coincide con "Monto"). Pendiente: importe o importe con descuento.
                    // En proceso / Pagada: el monto facturado (penalidad) coincide con
                    // uno de los dos, así que se resalta ese.
                    const tieneCuotas = !!(m.cuotas && m.cuotas.length)
                    let aplicaImporte = false
                    let aplicaDesc = false
                    if (!tieneCuotas && m.estado === 'pendiente') {
                      aplicaImporte = !m.usaDescuento
                      aplicaDesc = m.usaDescuento
                    } else {
                      const cerca = (a: number, b: number) => Math.abs(a - b) < 1
                      if (m.importeDescuento > 0 && cerca(m.monto, m.importeDescuento)) aplicaDesc = true
                      else if (cerca(m.monto, m.importe)) aplicaImporte = true
                    }
                    return (
                      <tr key={m.id}>
                        <td>{fmtFecha(m.fecha)}</td>
                        <td className="cdet-trunc" title={m.infraccion || ''}>{m.infraccion || '—'}</td>
                        <td><PatenteBadge patente={m.patente} size="sm" /></td>
                        <td><span className={`cdet-tag ${m.estado === 'pagada' ? 'ok' : 'pend'}`}>{m.estado === 'pagada' ? 'Pagada' : 'Pendiente'}</span></td>
                        <td className={`r ${aplicaImporte ? 'cdet-aplica' : ''}`}>{formatPlata(m.importe, { decimales: 2 })}</td>
                        <td className={`r ${aplicaDesc ? 'cdet-aplica' : ''}`}>{m.importeDescuento > 0 ? formatPlata(m.importeDescuento, { decimales: 2 }) : '—'}</td>
                        <td>
                          {m.fechaVencDescuento
                            ? <span className={m.descuentoVigente ? 'cdet-venc-ok' : 'cdet-venc-off'}>
                                {fmtFecha(m.fechaVencDescuento)}{m.descuentoVigente ? '' : ' · vencido'}
                              </span>
                            : '—'}
                        </td>
                        <td className="r">
                          {tieneCuotas
                            ? (m.cuotas && m.cuotas.length
                                ? <div className="cdet-cuotas">
                                    <div className="cdet-cuotas-head" aria-hidden="true">&nbsp;</div>
                                    <div className="cdet-cuotas-list right">
                                      {m.cuotas.map(c => (
                                        <span key={c.numero} className={c.aplicado ? 'cuota-ok' : 'cuota-no'}>{formatPlata(c.monto, { decimales: 2 })}</span>
                                      ))}
                                    </div>
                                  </div>
                                : <b>—</b>)
                            : <b>{formatPlata(m.monto, { decimales: 2 })}</b>}
                        </td>
                        <td>
                          {tieneCuotas
                            ? (() => {
                                const cu = m.cuotas || []
                                if (cu.length === 0) return 'Fraccionada'
                                const pagadas = cu.filter(c => c.aplicado).length
                                return (
                                  <div className="cdet-cuotas">
                                    <div className="cdet-cuotas-head">{pagadas}/{cu.length} cuotas</div>
                                    <div className="cdet-cuotas-list">
                                      {cu.map(c => (
                                        <span key={c.numero} className={c.aplicado ? 'cuota-ok' : 'cuota-no'}>
                                          S{c.semana}/{c.anio} {c.aplicado ? '✓' : '✗'}
                                        </span>
                                      ))}
                                    </div>
                                  </div>
                                )
                              })()
                            : (m.semanaPago || '—')}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )
          ) : tab === 'facturacion' ? (
            <>
              <div className="cdet-fac-stats">
                <div className="cdet-fac-stat">
                  <div className="cdet-fac-stat-lbl">Última semana</div>
                  <div className="cdet-fac-stat-val danger">{formatPlata(factStats.ultima, { decimales: 2 })}</div>
                  {factStats.variacion !== 0 && (
                    <div className={`cdet-fac-stat-sub ${factStats.variacion > 0 ? 'up' : 'down'}`}>
                      {factStats.variacion > 0 ? '↑' : '↓'} {formatNumero(Math.abs(factStats.variacion), 1)}%
                    </div>
                  )}
                </div>
                <div className="cdet-fac-stat">
                  <div className="cdet-fac-stat-lbl">Promedio semanal</div>
                  <div className="cdet-fac-stat-val">{formatPlata(factStats.promedio, { decimales: 2 })}</div>
                  <div className="cdet-fac-stat-sub muted">{factStats.totalSemanas} semanas</div>
                </div>
                <div className="cdet-fac-stat">
                  <div className="cdet-fac-stat-lbl">Ganancia Cabify</div>
                  <div className="cdet-fac-stat-val ok">{formatPlata(resumen.gananciaCabify, { decimales: 2 })}</div>
                  <div className="cdet-fac-stat-sub muted">última semana</div>
                </div>
                <div className="cdet-fac-stat">
                  <div className="cdet-fac-stat-lbl">Saldo actual</div>
                  <div className={`cdet-fac-stat-val ${factStats.saldoNet > 1 ? 'danger' : 'ok'}`}>
                    {formatPlata(Math.abs(factStats.saldoNet) < 1 ? 0 : Math.abs(factStats.saldoNet), { decimales: 2 })}
                  </div>
                  <div className="cdet-fac-stat-sub muted">
                    {factStats.saldoNet > 1 ? 'Pendiente' : factStats.saldoNet < -1 ? 'A favor' : 'Sin saldo'}
                  </div>
                </div>
              </div>
              {facturacion.length === 0 ? <EmptyState size="sm" title="Sin facturación registrada." /> : (
              <div className="cdet-fac-list">
                {facturacion.map(f => {
                  const enCurso = esSemanaEnCurso(f)
                  const estadoTexto = enCurso
                    ? `En curso · ${formatPlata(f.proforma, { decimales: 2 })} parcial`
                    : f.estado === 'pendiente'
                    ? `Pendiente ${formatPlata(f.saldo, { decimales: 2 })}`
                    : f.estado === 'favor'
                      ? `A favor ${formatPlata(Math.abs(f.saldo), { decimales: 2 })}`
                      : 'Cubierto'
                  return (
                    <div key={f.id} className={`cdet-fac-card clickable ${f.estado === 'pendiente' && !enCurso ? 'pend' : ''}`} onClick={() => setSemanaSel(f)}>
                      <div className="cdet-fac-top">
                        <span className="cdet-fac-sem">Semana {f.semana} / {f.anio}{enCurso ? <span className="cdet-tag pend" style={{ marginLeft: 8 }}>En curso</span> : null}</span>
                        <span className="cdet-fac-monto">{formatPlata(f.proforma, { decimales: 2 })}</span>
                      </div>
                      <div className="cdet-fac-sub">
                        {fmtFecha(f.fechaInicio)} - {fmtFecha(f.fechaFin)} · <PatenteBadge patente={f.patente} size="sm" /> · {f.turnosCobrados}/{f.turnosBase} turnos
                      </div>
                      <div className="cdet-fac-cov">
                        <span className="cdet-fac-cov-lbl">Cobertura {Math.round(f.cobertura)}%</span>
                        <span className={`cdet-fac-cov-est ${enCurso ? '' : f.estado}`}>{estadoTexto}</span>
                      </div>
                      <div className="cdet-fac-bar"><div className={`cdet-fac-bar-fill ${f.estado}`} style={{ width: `${f.cobertura}%` }} /></div>
                    </div>
                  )
                })}
              </div>
              )}
            </>
          ) : tab === 'km' ? (
            kmLoading ? <Spinner size="sm" message="Cargando…" /> : km.length === 0 ? <EmptyState size="sm" title="Sin km registrados." /> : (
              <table className="cdet-table">
                <thead><tr>
                  <th>Semana</th><th className="r">Km</th><th className="r">Límite</th><th className="r">Excedido</th>
                  <th>Estado</th><th>Modalidad</th><th className="r">Monto</th><th>Semana de pago</th>
                  <th className="c">Días</th>
                </tr></thead>
                <tbody>
                  {km.map(k => {
                    // Fuente de verdad del exceso: la INCIDENCIA. Una semana tiene exceso
                    // (a cobrar) si tiene una incidencia de exceso de km. Su km excedido,
                    // monto, estado y semana de pago salen de ahí.
                    const ex = excesoKm.porSemana.get(k.semana)
                    const hayExceso = !!ex
                    const monto = ex?.monto
                    const semanasPago = ex?.semanasPago || []
                    // Pagado sólo si el exceso ya se cobró (pago único aplicado o todas
                    // las cuotas cobradas si es fraccionado).
                    const excesoPagado = semanasPago.length > 0 && semanasPago.every(s => s.aplicado)
                    const semKey = `${k.semana}-${k.anio}`
                    const abierta = kmAbiertas.has(semKey)
                    const dias = k.dias || []
                    return (
                      <Fragment key={semKey}>
                      <tr className={abierta ? 'cdet-km-open' : ''}>
                        <td>S{k.semana}/{k.anio}</td>
                        <td className="r">{Math.round(k.km).toLocaleString('es-AR')}</td>
                        <td className="r">{Math.round(k.limite).toLocaleString('es-AR')}</td>
                        <td className={`r ${hayExceso ? 'danger' : ''}`}>{ex ? Math.round(ex.kmExceso).toLocaleString('es-AR') : '—'}</td>
                        <td>{!hayExceso ? 'N/A' : <span className={`cdet-tag ${excesoPagado ? 'ok' : 'impaga'}`}>{excesoPagado ? 'Pagado' : 'Pendiente'}</span>}</td>
                        <td>{turnoKmLabel(k.modalidad, k.horario)}</td>
                        <td className={`r ${monto != null && monto > 0 ? 'danger' : ''}`}>{monto != null ? formatPlata(monto, { decimales: 2 }) : 'N/A'}</td>
                        <td>
                          {!hayExceso
                            ? '—'
                            : semanasPago.length === 0
                              ? <span className="cdet-tag pend">Por cobrar</span>
                              : <div className="cdet-cuotas-list">
                                  {semanasPago.map((s, i) => (
                                    <span key={i} className={s.aplicado ? 'cuota-ok' : 'cuota-no'}>
                                      S{s.semana}/{s.anio} {s.aplicado ? '✓' : '✗'}
                                    </span>
                                  ))}
                                </div>}
                        </td>
                        <td className="c">
                          {/* Desplegable del detalle diario de la semana. */}
                          <button
                            className={`cdet-km-toggle ${abierta ? 'open' : ''}`}
                            onClick={() => setKmAbiertas(prev => {
                              const next = new Set(prev)
                              if (next.has(semKey)) next.delete(semKey); else next.add(semKey)
                              return next
                            })}
                            disabled={dias.length === 0}
                            title={dias.length === 0 ? 'Sin detalle diario' : (abierta ? 'Ocultar km por día' : 'Ver km por día')}
                            aria-expanded={abierta}
                          >
                            <ChevronDown size={14} />
                          </button>
                        </td>
                      </tr>
                      {abierta && (
                        <tr className="cdet-km-dias-row">
                          <td colSpan={9}>
                            <div className="cdet-km-dias">
                              <div className="cdet-km-dias-head">
                                Km por día · {fmtFechaDia(k.fecha_inicio)} al {fmtFechaDia(k.fecha_fin)}
                              </div>
                              <table className="cdet-km-dias-tabla">
                                <thead><tr>
                                  <th>Día</th><th>Fecha</th><th className="r">Km</th><th className="r">Viajes</th><th className="r">% semana</th>
                                </tr></thead>
                                <tbody>
                                  {dias.map(d => {
                                    const pct = k.km > 0 ? (d.km / k.km) * 100 : 0
                                    return (
                                      <tr key={d.fecha} className={d.km === 0 ? 'vacio' : ''}>
                                        <td>{diaSemanaLabel(d.fecha)}</td>
                                        <td>{fmtFechaDia(d.fecha)}</td>
                                        <td className="r"><b>{Math.round(d.km).toLocaleString('es-AR')}</b></td>
                                        <td className="r">{d.viajes || '—'}</td>
                                        <td className="r">{d.km > 0 ? `${formatNumero(pct, 1)}%` : '—'}</td>
                                      </tr>
                                    )
                                  })}
                                </tbody>
                                <tfoot><tr>
                                  <td colSpan={2}>Total semana</td>
                                  <td className="r"><b>{Math.round(k.km).toLocaleString('es-AR')}</b></td>
                                  <td className="r">{dias.reduce((s, d) => s + d.viajes, 0) || '—'}</td>
                                  <td className="r">100%</td>
                                </tr></tfoot>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            )
          ) : tab === 'asignaciones' ? (
            loadingHist ? <Spinner size="sm" message="Cargando…" /> : asignaciones.length === 0 ? <EmptyState size="sm" title="Sin asignaciones registradas." /> : (
              <table className="cdet-table">
                <thead><tr>
                  <th>Patente</th><th>Vehículo</th><th>Turno</th><th>Estado</th><th>Desde</th><th>Hasta</th><th>Compañero</th>
                </tr></thead>
                <tbody>
                  {asignaciones.map(a => {
                    const activa = a.estadoAsig === 'activa'
                    return (
                      <tr key={a.id}>
                        <td><PatenteBadge patente={a.patente} size="sm" /></td>
                        <td className="cdet-trunc" title={a.vehiculo || ''}>{a.vehiculo || '—'}</td>
                        <td>{a.modalidad === 'a_cargo' ? 'A cargo' : horarioLabel(a.horario)}</td>
                        <td><span className={`cdet-tag ${activa ? 'ok' : 'pend'}`}>{activa ? 'Activa' : (a.estadoAsig || a.estado || '—')}</span></td>
                        <td>{fmtFechaCorta(a.fechaInicio)}</td>
                        <td>{a.fechaFin ? fmtFechaCorta(a.fechaFin) : '—'}</td>
                        <td className="cdet-trunc" title={a.companero || ''}>{a.companero || '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )
          ) : (
            loadingHist ? <Spinner size="sm" message="Cargando…" /> : bajas.length === 0 ? <EmptyState size="sm" title="Sin bajas ni reactivaciones registradas." /> : (
              <div className="cdet-bajas-list">
                {bajas.map(b => {
                  const esBaja = b.tipoEvento === 'baja'
                  return (
                    <div key={b.id} className={`cdet-baja-item ${esBaja ? 'baja' : 'reac'}`}>
                      <div className="cdet-baja-top">
                        <span className={`cdet-baja-badge ${esBaja ? 'baja' : 'reac'}`}>
                          {b.esAutomatica ? 'Baja automática' : esBaja ? 'Baja' : 'Reactivación'}
                        </span>
                        <span className="cdet-baja-estado">{(b.estadoAnterior || '—')} → {(b.estadoNuevo || '—')}</span>
                        {/* La fecha de la baja manda; el registro puede ser de otro día (la automática se
                            registra cuando corre la tarea, con la fecha en que se cumplió el mes). */}
                        <span className="cdet-baja-fecha" title={b.fechaBaja ? `Registrada el ${fmtFechaCorta(b.fecha)}` : undefined}>
                          {fmtFechaCorta(b.fechaBaja || b.fecha)}
                        </span>
                      </div>
                      {b.motivo && <div className="cdet-baja-motivo"><b>Motivo:</b> {b.motivo}</div>}
                      <div className="cdet-baja-usuario">
                        {b.esAutomatica ? 'Por el sistema, sin intervención de una persona' : `Por ${b.usuario || '—'}`}
                      </div>
                    </div>
                  )
                })}
              </div>
            )
          )}
        </div>
      </div>

      {semanaSel && (
        <SemanaDetalleModal
          conductor={{ nombre: conductor.nombre, dni: conductor.dni }}
          conductorId={conductor.id}
          semana={semanaSel}
          onClose={() => setSemanaSel(null)}
        />
      )}

      {deudaOpen && (
        <div className="cdet-deuda-overlay" onClick={(e) => { e.stopPropagation(); setDeudaOpen(false) }}>
          <div className="cdet-deuda-modal" onClick={e => e.stopPropagation()}>
            <button className="cdet-deuda-close" onClick={() => setDeudaOpen(false)} aria-label="Cerrar"><X size={16} /></button>
            <div className="cdet-deuda-title">Detalle de la deuda pendiente</div>
            <div className="cdet-deuda-sub">Cómo se compone el total</div>

            <div className="cdet-deuda-row">
              <div>
                <div className="cdet-deuda-lbl">Multas pendientes de pago</div>
                <div className="cdet-deuda-hint">Multas en estado Pendiente (con descuento si sigue vigente)</div>
              </div>
              <span className="cdet-deuda-amt">{formatPlata(kpis.multasPendientes, { decimales: 2 })}</span>
            </div>
            <div className="cdet-deuda-row">
              <div>
                <div className="cdet-deuda-lbl">Saldo semana anterior</div>
                <div className="cdet-deuda-hint">Arrastre pendiente de semanas previas</div>
              </div>
              <span className="cdet-deuda-amt">{formatPlata(kpis.saldoAnterior, { decimales: 2 })}</span>
            </div>
            <div className="cdet-deuda-row">
              <div>
                <div className="cdet-deuda-lbl">Saldo actual</div>
                <div className="cdet-deuda-hint">Lo que se le va a cobrar en la última semana</div>
              </div>
              <span className="cdet-deuda-amt">{formatPlata(kpis.saldoActualSemana, { decimales: 2 })}</span>
            </div>
            <div className="cdet-deuda-row">
              <div>
                <div className="cdet-deuda-lbl">Exceso de KM pendiente</div>
                <div className="cdet-deuda-hint">Penalidades de exceso de km por aplicar (aún no facturadas)</div>
              </div>
              <span className="cdet-deuda-amt">{formatPlata(kpis.excesoPendiente, { decimales: 2 })}</span>
            </div>

            <div className="cdet-deuda-total">
              <span>Deuda pendiente</span>
              <span className="danger">{formatPlata(kpis.deuda, { decimales: 2 })}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
