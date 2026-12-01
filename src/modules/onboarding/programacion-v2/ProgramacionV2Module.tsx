// src/modules/onboarding/programacion-v2/ProgramacionV2Module.tsx
//
// PROGRAMACIONES v2: copia del modulo de programaciones con el flujo de LEADS.
//
// Existe separado a proposito. El modulo v1
// (src/modules/onboarding/ProgramacionModule.tsx) queda EXACTAMENTE como
// estaba y sigue siendo el que usa la operacion: un problema aca no lo afecta.
//
// Lo que agrega respecto del v1:
//   - columna "Tip. Persona" (Lead / Conductor) por turno
//   - `adjuntarLeadIds`: la vista v_programaciones_onboarding no expone las
//     columnas lead_*_id, asi que se leen de la tabla base
//   - al enviar a entrega, primero avisa que hay leads y obliga a convertirlos
//
// Comparte con el v1 la BD, los tipos y la funcion de conversion
// (src/modules/leads/conversionLeadAConductor.ts). Las columnas lead_*_id son
// nullable y aditivas, asi que el v1 las ignora.
//
// Mientras convivan los dos: un arreglo de programaciones hay que aplicarlo
// en los dos archivos.

// src/modules/onboarding/ProgramacionModule.tsx
// Modulo de programacion de entregas de vehiculos
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useState, useEffect, useMemo, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  Car,
  User,
  Calendar,
  FileText,
  Plus,
  Eye,
  Trash2,
  CheckCircle,
  XCircle,
  X,
  Send,
  MessageSquareText,
  Copy,
  RefreshCw,
  Sun,
  Moon,
  ArrowLeftRight,
  Edit2,
  MapPin,
} from 'lucide-react'
import { type ColumnDef } from '@tanstack/react-table'
import { DataTable } from '../../../components/ui/DataTable/DataTable'
import { LoadingOverlay } from '../../../components/ui/LoadingOverlay'
import { supabase } from '../../../lib/supabase'
import { usePermissions } from '../../../contexts/PermissionsContext'
import { useAuth } from '../../../contexts/AuthContext'
import { GUIAS_ACTIVOS, agenteDelUsuario, claveEmail } from '../../leads/guias'
import { useSede } from '../../../contexts/SedeContext'
import { useVehiculosRC } from '../../../hooks/useVehiculosRC'

import { ProgramacionAssignmentWizardV2 } from './components/ProgramacionAssignmentWizardV2'
import type { PrecargaParMapa } from '../../../types/programacionPrecarga.types'
import { tomarPrecargaPar } from '../../../types/programacionPrecarga.types'
import type { ProgramacionOnboardingCompleta, TipoTarifa } from '../../../types/onboarding.types'
import { cargarConceptosTarifa, getEtiquetaTarifa, getPeriodoTarifa, type MapaConceptosTarifa, type TarifaRequerida } from '../tarifaConceptos'
import { avisarDatosIncompletos, avisarTarifasFaltantes, esBarilocheTurno, validarDatosDocumento, validarTarifasDocumento, type ConductorAValidar } from '../validacionDocumento'
import { Alerta, avisar } from '../../../components/ui/alertas'
import { showError, showSuccess } from '../../../utils/toast'
import { generateContracts } from '../../../services/contractService'
import type { GeneratedDocument } from '../../../services/contractService'
import './ProgramacionV2Module.css'
import { PROGRAMACION_ESTADO_LABELS } from '../../../utils/conductorUtils'
import { ConvertirLeadModal } from './components/ConvertirLeadModal'
import {
  ESTADOS_CUENTA_APP,
  LABEL_APP,
  codigoCuentaApp,
  labelCuentaApp,
  type AppCuenta,
  type EstadoCuentaApp,
} from '../../leads/cuentasApps'
import { AvisoLeadsPendientes, type LeadPendiente } from './components/AvisoLeadsPendientes'
import { crearRecupero } from '../../asignaciones/recuperos/recuperoService'
import { AddressAutocomplete } from '../../../components/ui/AddressAutocomplete'
import { calcularMinutosEntre, tieneCoordenadas, type Coordenada } from './distanciaParService'
import { documentoSegunTarifa, permiteAnexo } from './documentoTarifa'
import { esConductorInterno } from '../../../utils/conductorUtils'
import { PatenteBadge } from '../../../components/ui/PatenteBadge'
import { RcBadge } from '../../../components/ui/RcBadge'
import { TabsBar } from '../../../components/ui/TabsBar'
import { TurnoBadge } from '../../../components/ui/TurnoBadge'
import { formatFecha } from '../../../utils/format'

const TIPO_ASIGNACION_LABELS: Record<string, string> = {
  entrega_auto: 'Entrega de auto',
  asignacion_companero: 'Asignación compañero',
  cambio_auto: 'Cambio de auto',
  asignacion_auto_cargo: 'Asig. auto a cargo',
  entrega_auto_cargo: 'Entrega auto a cargo',
  cambio_turno: 'Cambio de turno',
  devolucion_vehiculo: 'Devolución vehículo',
  recupero_vehiculo: 'Recupero vehículo',
  actualizacion_carta_oferta: 'Actualización carta oferta'
}

// Labels para mensajes de agenda
const TIPO_ASIGNACION_MSG: Record<string, string> = {
  entrega_auto: 'Entrega de auto',
  cambio_auto: 'Cambio de auto',
  asignacion_companero: 'Asignacion de companero'
}


// Funcion para generar mensaje de agenda
function generarMensajeAgenda(prog: ProgramacionOnboardingCompleta): string {
  const patente = prog.vehiculo_entregar_patente || prog.vehiculo_entregar_patente_sistema || 'N/A'
  const tipoAsignacion = TIPO_ASIGNACION_MSG[prog.tipo_asignacion || ''] || prog.tipo_asignacion || ''
  const zona = prog.zona || prog.zona_diurno || prog.zona_nocturno || 'N/A'
  const distancia = prog.distancia_minutos || prog.distancia_diurno || prog.distancia_nocturno || 'N/A'
  const documento = prog.tipo_documento === 'carta_oferta' ? 'Carta Oferta' : prog.tipo_documento === 'anexo' ? 'Anexo' : 'N/A'

  // Formatear fecha con día de la semana
  let fechaStr = 'N/A'
  if (prog.fecha_cita) {
    const fecha = new Date(prog.fecha_cita + 'T12:00:00')
    const dias = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
    const dia = dias[fecha.getDay()]
    fechaStr = `${dia} ${fecha.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' })}`
  }

  const hora = prog.hora_cita?.substring(0, 5) || 'N/A'

  // Generar mensaje según modalidad
  let mensaje = ''

  if (prog.modalidad === 'turno') {
    // Mensaje para modalidad TURNO (formato simple)
    const conductorDiurno = prog.conductor_diurno_nombre || 'Sin asignar'
    const conductorNocturno = prog.conductor_nocturno_nombre || 'Sin asignar'

    mensaje = `– ${tipoAsignacion} a
🌞 Diurno: ${conductorDiurno}
🌙 Nocturno: ${conductorNocturno}
📅 Fecha: ${fechaStr}
⏰ Hora: ${hora}
🚗 Auto asignado: ${patente}
📍 Ubicacion: ${zona.toUpperCase()}
👥 Distancia: ${distancia} minutos
📄 Documento: ${documento}`
  } else {
    // Mensaje para modalidad A CARGO (formato completo con importantes)
    const modelo = prog.vehiculo_entregar_modelo || prog.vehiculo_entregar_modelo_sistema || ''
    const color = prog.vehiculo_entregar_color || ''

    // Construir info del auto con modelo y color
    let autoInfo = patente
    if (modelo && color) {
      autoInfo = `${patente}-${modelo.toUpperCase()}-${color.toUpperCase()}`
    } else if (modelo) {
      autoInfo = `${patente}-${modelo.toUpperCase()}`
    }

    // Formatear fecha con día capitalizado para A CARGO
    let fechaStrCargo = 'N/A'
    if (prog.fecha_cita) {
      const fecha = new Date(prog.fecha_cita + 'T12:00:00')
      const dias = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
      const dia = dias[fecha.getDay()]
      fechaStrCargo = `${dia} ${fecha.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' })}`
    }

    // Determinar turno
    const turnoEmoji = prog.turno === 'diurno' ? '🌞' : prog.turno === 'nocturno' ? '🌙' : ''
    const turnoLabel = prog.turno === 'diurno' ? 'Diurno' : prog.turno === 'nocturno' ? 'Nocturno' : ''

    mensaje = `📅 Fecha: ${fechaStrCargo}
⏰ Horario: ${hora} hs
🚗 Auto Asignado: ${autoInfo}
${turnoEmoji}${turnoEmoji ? ' ' : ''}Turno: ${turnoLabel}
👥 Distancia de tu compañero: ${distancia} min
⚠️ Importante:
- Favor de traer el ${patente} limpio, con gnc completo y nafta por encima de la reserva.
- La tolerancia máxima de espera es de 15 minutos ⏳
*Confirmar asistencia por favor* 🤝
⚠️ Importante:
- Recuerde llevar dni y licencia.
- La tolerancia máxima de espera es de 15 minutos ⏳
*Confirmar asistencia por favor* 🤝`
  }

  return mensaje
}

// Sede Buenos Aires: el atendedor responsable de visitas de Asignaciones es Karen (fijo).
/** Turno del modal de edicion rapida que puede ocupar un conductor o un lead. */
type SlotEdicion = 'diurno' | 'nocturno' | 'cargo'

/** Lead tal como se ofrece en el buscador del modal de edicion rapida. */
interface LeadOpcionEdicion {
  id: string
  nombre: string
  dni: string
  estado: string
  zona: string
}

/**
 * Estados de lead que no se ofrecen para programar. Mismo criterio que el
 * wizard de creacion (ESTADOS_LEAD_FUERA_DE_PROGRAMACION en
 * ProgramacionAssignmentWizardV2): un lead descartado o ya convertido en
 * conductor no debe volver a ocupar un turno.
 */
const ESTADOS_LEAD_FUERA_DE_EDICION = new Set(['Descartado', 'Conductor'])

/**
 * Tipo de candidato a guardar para un turno. Un turno con lead siempre es
 * 'lead'; un turno sin lead nunca puede quedar como 'lead' (pasa cuando un
 * conductor reemplaza al lead o el turno queda vacante). Si no se pudo saber
 * si el turno tenia lead (`leadId` undefined) se respeta el valor tal cual,
 * que es el comportamiento previo.
 */
const tipoCandidatoAGuardar = (
  valor: string | null | undefined,
  leadId: string | null | undefined
): string | null | undefined => {
  if (leadId === undefined) return valor
  if (leadId) return 'lead'
  if (valor === 'lead') return null
  return valor || null
}

const SEDE_BUENOS_AIRES_ID = '80587298-b799-4a98-87a9-2f74890da443'

const KAREN_ATENDEDOR_ID = '503e3df5-5d5e-4c27-b90c-93128a670673'

// Resuelve un atendedor activo desde la tabla visitas_atendedores.
// Prioriza la sede del programa; si no hay activos en la sede, cae a cualquier activo.
// Para la sede Buenos Aires se devuelve siempre Karen (decisión de negocio).
async function resolverAtendedorActivo(sedeId: string | null): Promise<string | null> {
  if (sedeId === SEDE_BUENOS_AIRES_ID) return KAREN_ATENDEDOR_ID
  if (sedeId) {
    const { data: enSede } = await (supabase.from('visitas_atendedores') as any)
      .select('id')
      .eq('sede_id', sedeId)
      .eq('activo', true)
      .order('created_at', { ascending: true })
      .limit(1)
    if (enSede && enSede.length > 0) return enSede[0].id
  }
  const { data: cualquiera } = await (supabase.from('visitas_atendedores') as any)
    .select('id')
    .eq('activo', true)
    .order('created_at', { ascending: true })
    .limit(1)
  return cualquiera?.[0]?.id ?? null
}

/** «Ali Verenzuela» -> «Ali»: el capitán con el nombre corto, como en Asignaciones. */
const primerNombre = (nombre: string | null | undefined) => (nombre || '').trim().split(/\s+/)[0] || ''

export function ProgramacionV2Module() {
  const { canCreateInMenu, canEditInMenu, canDeleteInMenu, canViewTab } = usePermissions()
  const { user, profile } = useAuth()
  // Filtro por capitán (quien hizo la programación). '' = todos. Si quien entra es
  // un capitán, arranca con las suyas; puede elegir «Todos».
  const [capitanFiltro, setCapitanFiltro] = useState(() => agenteDelUsuario(user?.email, profile?.full_name))
  const capitanElegidoAMano = useRef(false)
  // El perfil puede llegar después del primer render
  useEffect(() => {
    if (capitanElegidoAMano.current) return
    const propio = agenteDelUsuario(user?.email, profile?.full_name)
    if (propio) setCapitanFiltro(propio)
  }, [user?.email, profile?.full_name])
  const { sedeActualId, aplicarFiltroSede, sedeUsuario } = useSede()
  const vehiculosRC = useVehiculosRC()
  const canCreate = canCreateInMenu('programacion-entregas')
  const canEdit = canEditInMenu('programacion-entregas')
  const canDelete = canDeleteInMenu('programacion-entregas')

  const [programaciones, setProgramaciones] = useState<ProgramacionOnboardingCompleta[]>([])
  // Cuentas Cabify / DiDi de los leads programados, por id de lead. El dato vive
  // en el lead: se lee de ahí y al editarlo en Programación se escribe ahí.
  const [cuentasLead, setCuentasLead] = useState<Record<string, { cuenta_cabify: string | null; cuenta_didi: string | null }>>({})
  const [programacionesHistorico, setProgramacionesHistorico] = useState<ProgramacionOnboardingCompleta[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingHistorico, setLoadingHistorico] = useState(false)
  /**
   * Envio a Asignaciones en curso.
   *
   * El proceso encadena varias llamadas (crear la asignacion, los conductores,
   * la visita y el documento de cada uno). Hasta ahora no mostraba nada: el
   * operador no sabia si habia pasado algo y podia volver a tocar el boton.
   */
  const [enviandoEntrega, setEnviandoEntrega] = useState(false)
  // Mientras se envia, el navegador pregunta antes de cerrar o recargar la
  // pestaña: cortar a mitad de camino deja sin visita o sin documento.
  useEffect(() => {
    if (!enviandoEntrega) return
    const avisarAntesDeSalir = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', avisarAntesDeSalir)
    return () => window.removeEventListener('beforeunload', avisarAntesDeSalir)
  }, [enviandoEntrega])
  const [error, setError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'pendientes' | 'historico'>('pendientes')
  // Recupero: el capitán es el del vehículo (vehiculos.guia_responsable o, si el auto
  // no tiene, el de alguno de sus conductores), no quien hizo la programación, que
  // puede ser Eugenia, Karen o Alejandro. Por id de programación.
  const [capitanRecupero, setCapitanRecupero] = useState<Record<string, string>>({})
  useEffect(() => {
    const recuperos = [...programaciones, ...programacionesHistorico]
      .filter(p => p.tipo_asignacion === 'recupero_vehiculo')
    if (recuperos.length === 0) return
    let cancelado = false
    const cargar = async () => {
      try {
        const idsVehiculos = [...new Set(recuperos.map(p => p.vehiculo_entregar_id).filter(Boolean))] as string[]
        const idsConductores = [...new Set(recuperos.flatMap(p =>
          [p.conductor_id, p.conductor_diurno_id, p.conductor_nocturno_id]).filter(Boolean))] as string[]
        const [vehs, conds] = await Promise.all([
          idsVehiculos.length
            ? (supabase.from('vehiculos') as any).select('id, guia_responsable').in('id', idsVehiculos)
            : Promise.resolve({ data: [], error: null }),
          idsConductores.length
            ? (supabase.from('conductores') as any).select('id, guia').in('id', idsConductores)
            : Promise.resolve({ data: [], error: null }),
        ])
        if (vehs.error) throw vehs.error
        if (conds.error) throw conds.error
        const delAuto = new Map<string, string>()
        for (const v of (vehs.data || []) as { id: string; guia_responsable: string | null }[]) {
          if (v.guia_responsable?.trim()) delAuto.set(v.id, v.guia_responsable.trim())
        }
        const delConductor = new Map<string, string>()
        for (const c of (conds.data || []) as { id: string; guia: string | null }[]) {
          if (c.guia?.trim()) delConductor.set(c.id, c.guia.trim())
        }
        const resultado: Record<string, string> = {}
        for (const p of recuperos) {
          const capitan = (p.vehiculo_entregar_id && delAuto.get(p.vehiculo_entregar_id)) ||
            [p.conductor_id, p.conductor_diurno_id, p.conductor_nocturno_id]
              .map(id => (id ? delConductor.get(id) : undefined))
              .find(Boolean)
          if (capitan) resultado[p.id] = capitan
        }
        if (!cancelado) setCapitanRecupero(resultado)
      } catch (err) {
        console.error('No se pudo cargar el capitán de los vehículos a recuperar:', err)
      }
    }
    cargar()
    return () => { cancelado = true }
  }, [programaciones, programacionesHistorico])

  const esRecuperoProg = (p: ProgramacionOnboardingCompleta) => p.tipo_asignacion === 'recupero_vehiculo'
  /** Capitán que se muestra y por el que se filtra: en un recupero, el del vehículo. */
  const capitanDe = (p: ProgramacionOnboardingCompleta): string | null =>
    esRecuperoProg(p) ? capitanRecupero[p.id] || null : p.created_by_name || null
  const tituloCapitan = (p: ProgramacionOnboardingCompleta) =>
    esRecuperoProg(p)
      ? `Capitán del vehículo. Programó: ${p.created_by_name || 'sin dato'}`
      : p.created_by_name || 'Quién hizo la programación'
  const sinDatoRecupero = <span className="prog-sin-conductor">-</span>
  
  // Filtro activo por stat card
  // Stats cards ocultas temporalmente
  // type FilterType = 'all' | 'por_agendar' | 'agendados' | 'completados' | 'cond_nuevos' | 'cond_anexo'
  // const [activeFilter, setActiveFilter] = useState<FilterType>('all')
  
  // Modals
  const [showCreateWizard, setShowCreateWizard] = useState(false)
  const [editingProgramacion, setEditingProgramacion] = useState<ProgramacionOnboardingCompleta | null>(null)
  const [previewProgramacion, setPreviewProgramacion] = useState<ProgramacionOnboardingCompleta | null>(null)
  // Aviso previo: dice cuantos leads hay que convertir antes de poder enviar.
  const [avisoLeads, setAvisoLeads] = useState<{
    prog: ProgramacionOnboardingCompleta
    pendientes: LeadPendiente[]
  } | null>(null)
  // Conversion en curso, ya elegido el lead.
  const [conversionLead, setConversionLead] = useState<
    { prog: ProgramacionOnboardingCompleta } & LeadPendiente | null
  >(null)

  // Modal edicion rapida
  const [showQuickEdit, setShowQuickEdit] = useState(false)
  // Recupero: dónde está el auto, editable desde Editar antes de Enviar
  const [ubicacionRecuperoEdicion, setUbicacionRecuperoEdicion] = useState<{ direccion: string; lat: number | null; lng: number | null }>({ direccion: '', lat: null, lng: null })
  const [quickEditData, setQuickEditData] = useState<Partial<ProgramacionOnboardingCompleta> & { vehiculo_id?: string }>({})
  const [savingQuickEdit, setSavingQuickEdit] = useState(false)
  const [vehiculosDisponibles, setVehiculosDisponibles] = useState<Array<{ id: string; patente: string; marca: string; modelo: string; gnc?: boolean }>>([])
  // Conceptos de alquiler: alimentan las etiquetas del selector de Tarifa.
  const [conceptosTarifa, setConceptosTarifa] = useState<MapaConceptosTarifa>({})
  const [loadingVehiculos, setLoadingVehiculos] = useState(false)
  const [vehiculoSearch, setVehiculoSearch] = useState('')
  const [showVehiculoDropdown, setShowVehiculoDropdown] = useState(false)

  // Conductores disponibles para edición
  const [conductoresDisponibles, setConductoresDisponibles] = useState<Array<{ id: string; nombre: string; dni: string }>>([])
  const [loadingConductores, setLoadingConductores] = useState(false)
  const [conductorDiurnoSearch, setConductorDiurnoSearch] = useState('')
  const [conductorNocturnoSearch, setConductorNocturnoSearch] = useState('')
  const [conductorSearch, setConductorSearch] = useState('') // Para modalidad A CARGO
  const [showConductorDiurnoDropdown, setShowConductorDiurnoDropdown] = useState(false)
  const [showConductorNocturnoDropdown, setShowConductorNocturnoDropdown] = useState(false)
  const [showConductorDropdown, setShowConductorDropdown] = useState(false)

  // Leads en el modal de edicion rapida. Cada turno tiene un selector
  // Conductores / Leads; los leads se buscan en el servidor (son miles y no
  // conviene traerlos todos al abrir el modal).
  const [tipoPersonaEdicion, setTipoPersonaEdicion] = useState<Record<SlotEdicion, 'conductor' | 'lead'>>({ diurno: 'conductor', nocturno: 'conductor', cargo: 'conductor' })
  const [leadSearchEdicion, setLeadSearchEdicion] = useState<Record<SlotEdicion, string>>({ diurno: '', nocturno: '', cargo: '' })
  const [leadDropdownEdicion, setLeadDropdownEdicion] = useState<SlotEdicion | null>(null)
  const [leadResultadosEdicion, setLeadResultadosEdicion] = useState<LeadOpcionEdicion[]>([])
  const [buscandoLeadsEdicion, setBuscandoLeadsEdicion] = useState(false)

  // Vehiculos filtrados por busqueda
  const filteredVehiculos = useMemo(() => {
    if (!vehiculoSearch.trim()) return vehiculosDisponibles
    const search = vehiculoSearch.toLowerCase()
    return vehiculosDisponibles.filter(v =>
      v.patente.toLowerCase().includes(search) ||
      v.marca.toLowerCase().includes(search) ||
      v.modelo.toLowerCase().includes(search)
    )
  }, [vehiculosDisponibles, vehiculoSearch])

  // Vehiculo seleccionado actual
  const selectedVehiculo = useMemo(() => {
    return vehiculosDisponibles.find(v => v.id === quickEditData.vehiculo_id)
  }, [vehiculosDisponibles, quickEditData.vehiculo_id])

  // GNC del vehiculo seleccionado: define que concepto de alquiler (y por lo
  // tanto que precio) se muestra en el selector de Tarifa.
  const gncVehiculoEdicion = useMemo(() => selectedVehiculo?.gnc === true, [selectedVehiculo])

  // Conductores filtrados por búsqueda (diurno) - excluir el nocturno ya seleccionado
  const filteredConductoresDiurno = useMemo(() => {
    let lista = conductoresDisponibles
    // Excluir conductor ya asignado como nocturno
    if (quickEditData.conductor_nocturno_id) {
      lista = lista.filter(c => c.id !== quickEditData.conductor_nocturno_id)
    }
    if (!conductorDiurnoSearch.trim()) return lista
    const search = conductorDiurnoSearch.toLowerCase()
    return lista.filter(c =>
      c.nombre.toLowerCase().includes(search) ||
      c.dni.toLowerCase().includes(search)
    )
  }, [conductoresDisponibles, conductorDiurnoSearch, quickEditData.conductor_nocturno_id])

  // Conductores filtrados por búsqueda (nocturno) - excluir el diurno ya seleccionado
  const filteredConductoresNocturno = useMemo(() => {
    let lista = conductoresDisponibles
    // Excluir conductor ya asignado como diurno
    if (quickEditData.conductor_diurno_id) {
      lista = lista.filter(c => c.id !== quickEditData.conductor_diurno_id)
    }
    if (!conductorNocturnoSearch.trim()) return lista
    const search = conductorNocturnoSearch.toLowerCase()
    return lista.filter(c =>
      c.nombre.toLowerCase().includes(search) ||
      c.dni.toLowerCase().includes(search)
    )
  }, [conductoresDisponibles, conductorNocturnoSearch, quickEditData.conductor_diurno_id])

  // Conductores filtrados por búsqueda (a cargo - legacy)
  const filteredConductores = useMemo(() => {
    if (!conductorSearch.trim()) return conductoresDisponibles
    const search = conductorSearch.toLowerCase()
    return conductoresDisponibles.filter(c =>
      c.nombre.toLowerCase().includes(search) ||
      c.dni.toLowerCase().includes(search)
    )
  }, [conductoresDisponibles, conductorSearch])

  // Conductor seleccionado actual (diurno)
  const selectedConductorDiurno = useMemo(() => {
    return conductoresDisponibles.find(c => c.id === quickEditData.conductor_diurno_id)
  }, [conductoresDisponibles, quickEditData.conductor_diurno_id])

  // Conductor seleccionado actual (nocturno)
  const selectedConductorNocturno = useMemo(() => {
    return conductoresDisponibles.find(c => c.id === quickEditData.conductor_nocturno_id)
  }, [conductoresDisponibles, quickEditData.conductor_nocturno_id])

  // Conductor seleccionado actual (a cargo)
  const selectedConductor = useMemo(() => {
    return conductoresDisponibles.find(c => c.id === quickEditData.conductor_id)
  }, [conductoresDisponibles, quickEditData.conductor_id])

  // Busqueda de leads del modal de edicion rapida (servidor, con debounce).
  // Solo corre para el turno cuyo buscador de leads esta abierto.
  useEffect(() => {
    const slot = leadDropdownEdicion
    if (!slot || !editingProgramacion) return
    // Se sacan los caracteres que rompen la sintaxis del filtro `or` de
    // PostgREST (coma, parentesis) y los comodines de ilike.
    const termino = leadSearchEdicion[slot].replace(/[,()%*\\"']/g, ' ').replace(/\s+/g, ' ').trim()
    if (termino.length < 2) {
      setLeadResultadosEdicion([])
      setBuscandoLeadsEdicion(false)
      return
    }
    let cancelado = false
    setBuscandoLeadsEdicion(true)
    const timer = setTimeout(async () => {
      try {
        let query: any = supabase
          .from('leads')
          .select('id, nombre_completo, primer_nombre, apellido, dni, estado_de_lead, zona')
          .or(`nombre_completo.ilike.%${termino}%,primer_nombre.ilike.%${termino}%,apellido.ilike.%${termino}%,dni.ilike.%${termino}%`)
        // Misma sede que la programacion (igual que el wizard, que filtra los
        // leads por la sede elegida). Sin sede en la fila: sede activa.
        query = editingProgramacion.sede_id
          ? query.eq('sede_id', editingProgramacion.sede_id)
          : aplicarFiltroSede(query)
        const { data, error } = await query.order('created_at', { ascending: false }).limit(100)
        if (error) throw error
        if (cancelado) return
        const lista: LeadOpcionEdicion[] = ((data || []) as any[])
          .filter((l) => !ESTADOS_LEAD_FUERA_DE_EDICION.has((l.estado_de_lead || '').trim()))
          .map((l) => ({
            id: l.id,
            nombre:
              (l.nombre_completo && String(l.nombre_completo).trim()) ||
              `${l.primer_nombre || ''} ${l.apellido || ''}`.trim() ||
              'Sin nombre',
            dni: l.dni || '',
            estado: (l.estado_de_lead || '').trim(),
            zona: l.zona || '',
          }))
        setLeadResultadosEdicion(lista)
      } catch {
        if (!cancelado) setLeadResultadosEdicion([])
      } finally {
        if (!cancelado) setBuscandoLeadsEdicion(false)
      }
    }, 300)
    return () => {
      cancelado = true
      clearTimeout(timer)
    }
  }, [leadDropdownEdicion, leadSearchEdicion, editingProgramacion, aplicarFiltroSede])

  /**
   * Auto-completar "Distancia (min)" en edicion, mismo criterio que el wizard
   * (ProgramacionAssignmentWizardV2): con los dos turnos ocupados, minutos
   * entre las dos personas via `calcularMinutosEntre` (medicion real cacheada
   * primero, Haversine despues; nunca llama a Google). Solo llena un campo
   * vacio: no pisa un valor ya cargado ni uno escrito a mano.
   *
   * Las coordenadas se leen por id porque las listas del modal no las traen.
   * Conductor: direccion_lat/lng. Lead: latitud/longitud (las que usa el mapa y
   * arman las claves del cache) y si faltan, direccion_latitud/longitud.
   */
  useEffect(() => {
    if (!showQuickEdit || editingProgramacion?.modalidad !== 'turno') return
    const diurno = { conductorId: quickEditData.conductor_diurno_id || '', leadId: quickEditData.lead_diurno_id || '' }
    const nocturno = { conductorId: quickEditData.conductor_nocturno_id || '', leadId: quickEditData.lead_nocturno_id || '' }
    if (!(diurno.conductorId || diurno.leadId) || !(nocturno.conductorId || nocturno.leadId)) return

    const coordenadasPersona = async (persona: { conductorId: string; leadId: string }): Promise<Coordenada | null> => {
      try {
        if (persona.conductorId) {
          const { data } = await (supabase.from('conductores') as any)
            .select('direccion_lat, direccion_lng')
            .eq('id', persona.conductorId)
            .maybeSingle()
          const c = { lat: data?.direccion_lat, lng: data?.direccion_lng }
          return tieneCoordenadas(c) ? c : null
        }
        const { data } = await (supabase.from('leads') as any)
          .select('latitud, longitud, direccion_latitud, direccion_longitud')
          .eq('id', persona.leadId)
          .maybeSingle()
        const l = { lat: data?.latitud ?? data?.direccion_latitud, lng: data?.longitud ?? data?.direccion_longitud }
        return tieneCoordenadas(l) ? l : null
      } catch {
        return null
      }
    }

    const vacio = (v: number | null | undefined) => v == null || Number.isNaN(v)
    let cancelado = false
    ;(async () => {
      const [a, b] = await Promise.all([coordenadasPersona(diurno), coordenadasPersona(nocturno)])
      if (cancelado || !a || !b) return
      const res = await calcularMinutosEntre(a, b)
      if (cancelado || !res) return
      setQuickEditData(prev => {
        // Re-verificar: pudo cambiar la persona o llenarse el campo mientras
        // esperabamos las coordenadas y el cache.
        const mismaGente =
          (prev.conductor_diurno_id || '') === diurno.conductorId &&
          (prev.lead_diurno_id || '') === diurno.leadId &&
          (prev.conductor_nocturno_id || '') === nocturno.conductorId &&
          (prev.lead_nocturno_id || '') === nocturno.leadId
        if (!mismaGente) return prev
        const llenarDiurno = vacio(prev.distancia_diurno)
        const llenarNocturno = vacio(prev.distancia_nocturno)
        if (!llenarDiurno && !llenarNocturno) return prev
        return {
          ...prev,
          distancia_diurno: llenarDiurno ? res.minutos : prev.distancia_diurno,
          distancia_nocturno: llenarNocturno ? res.minutos : prev.distancia_nocturno,
        }
      })
    })()

    return () => {
      cancelado = true
    }
  }, [
    showQuickEdit,
    editingProgramacion?.modalidad,
    quickEditData.conductor_diurno_id,
    quickEditData.lead_diurno_id,
    quickEditData.conductor_nocturno_id,
    quickEditData.lead_nocturno_id,
  ])

  /**
   * La distancia es entre las DOS personas del turno: si cambia cualquiera de
   * ellas, el valor anterior queda viejo. Se vacian ambos campos para que el
   * efecto de arriba la recalcule con la pareja nueva (o quede vacia si el
   * turno queda vacante). Si la persona no cambia, no se toca nada.
   * No aplica a A Cargo (una sola persona, sin distancia entre pares).
   */
  const resetDistanciaSiCambiaPersona = (
    prev: typeof quickEditData,
    slot: SlotEdicion,
    conductorId: string,
    leadId: string
  ): Partial<typeof quickEditData> => {
    if (slot === 'cargo') return {}
    const antes = slot === 'diurno'
      ? { conductorId: prev.conductor_diurno_id || '', leadId: prev.lead_diurno_id || '' }
      : { conductorId: prev.conductor_nocturno_id || '', leadId: prev.lead_nocturno_id || '' }
    if (antes.conductorId === conductorId && antes.leadId === leadId) return {}
    return { distancia_diurno: undefined, distancia_nocturno: undefined }
  }

  /** Deja el turno vacante (sin conductor ni lead). */
  const limpiarSlotEdicion = (slot: SlotEdicion) => {
    setQuickEditData(prev => {
      if (slot === 'diurno') return { ...prev, conductor_diurno_id: undefined, conductor_diurno_nombre: '', conductor_diurno_dni: '', lead_diurno_id: null, ...resetDistanciaSiCambiaPersona(prev, 'diurno', '', '') }
      if (slot === 'nocturno') return { ...prev, conductor_nocturno_id: undefined, conductor_nocturno_nombre: '', conductor_nocturno_dni: '', lead_nocturno_id: null, ...resetDistanciaSiCambiaPersona(prev, 'nocturno', '', '') }
      return { ...prev, conductor_id: undefined, conductor_nombre: '', conductor_dni: '', lead_cargo_id: null }
    })
  }

  /**
   * Pone un lead en el turno. Mismo criterio que `asignarLeadASlot` del
   * wizard: el id de conductor queda vacio (el lead no existe en
   * `conductores`), tipo de candidato 'lead' y, si reemplaza a otra persona,
   * asignacion y documento vuelven a los defaults de un lead (entrega de auto
   * con carta oferta).
   */
  const seleccionarLeadEdicion = (slot: SlotEdicion, lead: LeadOpcionEdicion) => {
    setQuickEditData(prev => {
      if (slot === 'diurno') {
        const reemplaza = !!prev.conductor_diurno_id || (!!prev.lead_diurno_id && prev.lead_diurno_id !== lead.id)
        return {
          ...prev,
          conductor_diurno_id: undefined,
          conductor_diurno_nombre: lead.nombre,
          conductor_diurno_dni: lead.dni,
          lead_diurno_id: lead.id,
          tipo_candidato_diurno: 'lead' as any,
          tipo_asignacion_diurno: reemplaza ? 'entrega_auto' : (prev.tipo_asignacion_diurno || 'entrega_auto'),
          documento_diurno: reemplaza ? 'carta_oferta' as any : (prev.documento_diurno || 'carta_oferta' as any),
          zona_diurno: prev.zona_diurno || lead.zona,
          ...resetDistanciaSiCambiaPersona(prev, 'diurno', '', lead.id),
        }
      }
      if (slot === 'nocturno') {
        const reemplaza = !!prev.conductor_nocturno_id || (!!prev.lead_nocturno_id && prev.lead_nocturno_id !== lead.id)
        return {
          ...prev,
          conductor_nocturno_id: undefined,
          conductor_nocturno_nombre: lead.nombre,
          conductor_nocturno_dni: lead.dni,
          lead_nocturno_id: lead.id,
          tipo_candidato_nocturno: 'lead' as any,
          tipo_asignacion_nocturno: reemplaza ? 'entrega_auto' : (prev.tipo_asignacion_nocturno || 'entrega_auto'),
          documento_nocturno: reemplaza ? 'carta_oferta' as any : (prev.documento_nocturno || 'carta_oferta' as any),
          zona_nocturno: prev.zona_nocturno || lead.zona,
          ...resetDistanciaSiCambiaPersona(prev, 'nocturno', '', lead.id),
        }
      }
      const reemplaza = !!prev.conductor_id || (!!prev.lead_cargo_id && prev.lead_cargo_id !== lead.id)
      return {
        ...prev,
        conductor_id: undefined,
        conductor_nombre: lead.nombre,
        conductor_dni: lead.dni,
        lead_cargo_id: lead.id,
        tipo_candidato: 'lead' as any,
        tipo_documento: reemplaza ? 'carta_oferta' as any : (prev.tipo_documento || 'carta_oferta' as any),
        // `zona` legacy esta tipada como ZonaOnboarding; el lead trae texto libre.
        zona: prev.zona || (lead.zona as any),
      }
    })
    setLeadSearchEdicion(prev => ({ ...prev, [slot]: '' }))
    setLeadDropdownEdicion(null)
  }

  /** Cambia el selector Conductores / Leads de un turno. No toca la persona elegida. */
  const cambiarTipoPersonaEdicion = (slot: SlotEdicion, tipo: 'conductor' | 'lead') => {
    setTipoPersonaEdicion(prev => ({ ...prev, [slot]: tipo }))
    setLeadSearchEdicion(prev => ({ ...prev, [slot]: '' }))
    setLeadDropdownEdicion(null)
    if (slot === 'diurno') { setConductorDiurnoSearch(''); setShowConductorDiurnoDropdown(false) }
    else if (slot === 'nocturno') { setConductorNocturnoSearch(''); setShowConductorNocturnoDropdown(false) }
    else { setConductorSearch(''); setShowConductorDropdown(false) }
  }

  /** Datos del turno en edicion: lead y nombre/DNI de quien lo ocupa. */
  const datosSlotEdicion = (slot: SlotEdicion) => {
    if (slot === 'diurno') return { leadId: quickEditData.lead_diurno_id, conductorId: quickEditData.conductor_diurno_id, nombre: quickEditData.conductor_diurno_nombre, otroLeadId: quickEditData.lead_nocturno_id }
    if (slot === 'nocturno') return { leadId: quickEditData.lead_nocturno_id, conductorId: quickEditData.conductor_nocturno_id, nombre: quickEditData.conductor_nocturno_nombre, otroLeadId: quickEditData.lead_diurno_id }
    return { leadId: quickEditData.lead_cargo_id, conductorId: quickEditData.conductor_id, nombre: quickEditData.conductor_nombre, otroLeadId: null }
  }

  /** Selector segmentado Conductores / Leads de un turno. */
  const renderSelectorTipoPersona = (slot: SlotEdicion) => {
    const actual = tipoPersonaEdicion[slot]
    const boton = (tipo: 'conductor' | 'lead', texto: string) => (
      <button
        type="button"
        onClick={() => cambiarTipoPersonaEdicion(slot, tipo)}
        aria-pressed={actual === tipo}
        style={{
          padding: '4px 10px',
          fontSize: '12px',
          fontWeight: 600,
          border: 'none',
          cursor: 'pointer',
          background: actual === tipo ? 'var(--color-primary)' : 'transparent',
          color: actual === tipo ? '#fff' : 'var(--text-secondary)',
        }}
      >
        {texto}
      </button>
    )
    return (
      <div style={{ display: 'inline-flex', border: '1px solid var(--border-primary)', borderRadius: 'var(--radius-sm)', overflow: 'hidden', background: 'var(--bg-secondary)' }}>
        {boton('conductor', 'Conductores')}
        {boton('lead', 'Leads')}
      </div>
    )
  }

  /** Encabezado del campo de persona: etiqueta + selector Conductores / Leads. */
  const renderEncabezadoPersona = (slot: SlotEdicion) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
      <label style={{ margin: 0 }}>{tipoPersonaEdicion[slot] === 'lead' ? 'Lead *' : 'Conductor *'}</label>
      {renderSelectorTipoPersona(slot)}
    </div>
  )

  /**
   * Placeholder del buscador de conductores: si el turno lo ocupa un lead, lo
   * muestra para que se entienda que elegir un conductor lo reemplaza.
   */
  const placeholderConductorEdicion = (slot: SlotEdicion) => {
    if (loadingConductores) return 'Cargando conductores...'
    const { leadId, nombre } = datosSlotEdicion(slot)
    if (leadId && nombre) return `Actual (lead): ${nombre} — buscar conductor para reemplazar`
    return 'Buscar por nombre o DNI...'
  }

  /** Buscador de leads de un turno. */
  const renderBuscadorLead = (slot: SlotEdicion) => {
    const { leadId, conductorId, nombre, otroLeadId } = datosSlotEdicion(slot)
    const termino = leadSearchEdicion[slot]
    const abierto = leadDropdownEdicion === slot
    const resultados = leadResultadosEdicion.filter(l => l.id !== otroLeadId)
    const placeholder = conductorId && nombre
      ? `Actual (conductor): ${nombre} — buscar lead para reemplazar`
      : 'Buscar lead por nombre o DNI...'
    return (
      <div className="prog-searchable-select">
        <input
          type="text"
          value={leadId ? (nombre || '') : termino}
          onChange={(e) => {
            const valor = e.target.value
            setLeadSearchEdicion(prev => ({ ...prev, [slot]: valor }))
            // Igual que el buscador de conductores: escribir libera el turno
            // hasta que se elija a alguien de la lista.
            limpiarSlotEdicion(slot)
            setLeadDropdownEdicion(slot)
          }}
          onFocus={() => setLeadDropdownEdicion(slot)}
          onBlur={() => setTimeout(() => setLeadDropdownEdicion(prev => (prev === slot ? null : prev)), 200)}
          placeholder={placeholder}
          className="prog-input"
        />
        {abierto && (
          <div className="prog-searchable-dropdown">
            {termino.trim().length < 2 ? (
              <div className="prog-searchable-no-results">Escribe al menos 2 caracteres para buscar leads...</div>
            ) : buscandoLeadsEdicion ? (
              <div className="prog-searchable-no-results">Buscando leads...</div>
            ) : resultados.length > 0 ? (
              resultados.slice(0, 30).map(l => (
                <div
                  key={l.id}
                  className={`prog-searchable-option ${leadId === l.id ? 'selected' : ''}`}
                  onClick={() => seleccionarLeadEdicion(slot, l)}
                >
                  <strong>{l.nombre}</strong> {l.dni && <span style={{ color: 'var(--text-tertiary)' }}>- DNI: {l.dni}</span>}
                  {l.estado && (
                    <span style={{ marginLeft: '6px', fontSize: '11px', padding: '1px 6px', borderRadius: 'var(--radius-xs)', background: 'var(--bg-tertiary)', color: 'var(--text-secondary)' }}>
                      {l.estado}
                    </span>
                  )}
                </div>
              ))
            ) : (
              <div className="prog-searchable-no-results">No se encontraron leads</div>
            )}
          </div>
        )}
      </div>
    )
  }

  // Especialistas disponibles (para uso futuro)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [_especialistas, _setEspecialistas] = useState<Array<{ id: string; nombre: string }>>([])

  // Modal copiar mensaje
  const [showMensajeModal, setShowMensajeModal] = useState(false)
  const [mensajeModalProg, setMensajeModalProg] = useState<ProgramacionOnboardingCompleta | null>(null)

  // IDs de conductores que están de baja (para mostrar badge en preview)
  const [conductoresBajaIds, setConductoresBajaIds] = useState<Set<string>>(new Set())

  // Handlers para cerrar modales
  const handleCloseQuickEdit = () => {
    setShowQuickEdit(false)
    setEditingProgramacion(null)
  }

  const handleClosePreview = () => {
    setPreviewProgramacion(null)
    setConductoresBajaIds(new Set())
  }

  const handleOpenPreview = async (prog: ProgramacionOnboardingCompleta) => {
    setPreviewProgramacion(prog)
    // Consultar si los conductores asignados están de baja
    const ids = [prog.conductor_id, prog.conductor_diurno_id, prog.conductor_nocturno_id].filter(Boolean) as string[]
    if (ids.length === 0) return
    try {
      const { data } = await supabase
        .from('conductores')
        .select('id, conductores_estados(codigo)')
        .in('id', ids)
      if (data) {
        const bajaIds = new Set<string>()
        for (const c of data) {
          const estado = (c as any).conductores_estados
          if (estado && typeof estado.codigo === 'string' && estado.codigo.toLowerCase().includes('baja')) {
            bajaIds.add(c.id)
          }
        }
        setConductoresBajaIds(bajaIds)
      }
    } catch {
      // silently ignored
    }
  }

  const handleCloseMensaje = () => {
    setShowMensajeModal(false)
  }

  const handlePreviewEdit = () => {
    if (!previewProgramacion) return
    handleClosePreview()
    handleEdit(previewProgramacion)
  }

  const handlePreviewEnviar = () => {
    if (!previewProgramacion) return
    handleEnviarAEntrega(previewProgramacion)
  }

  /**
   * Completa las filas con los ids de lead.
   *
   * `v_programaciones_onboarding` es una vista y no expone las columnas
   * agregadas despues de crearla (mismo caso que las de tarifa, ver mas abajo),
   * asi que se leen de la tabla base y se pegan sobre las filas de la vista.
   * Best-effort: si falla, las filas quedan sin el dato y la columna
   * "Tip. Persona" cae a "Conductor", que es el comportamiento previo.
   */
  const adjuntarLeadIds = async (
    filas: ProgramacionOnboardingCompleta[]
  ): Promise<ProgramacionOnboardingCompleta[]> => {
    if (filas.length === 0) return filas
    try {
      const { data } = await (supabase.from('programaciones_onboarding') as any)
        .select('id, lead_diurno_id, lead_nocturno_id, lead_cargo_id, tipo_tarifa, tipo_tarifa_diurno, tipo_tarifa_nocturno')
        .in('id', filas.map((f) => f.id))
      if (!data) return filas
      const porId = new Map<string, any>(data.map((r: any) => [r.id, r]))
      return filas.map((f) => {
        const extra = porId.get(f.id)
        return extra
          ? {
              ...f,
              lead_diurno_id: extra.lead_diurno_id || null,
              lead_nocturno_id: extra.lead_nocturno_id || null,
              lead_cargo_id: extra.lead_cargo_id || null,
              // Tarifas: la tabla las usa para no ofrecer "Anexo" con tarifa nueva.
              tipo_tarifa: extra.tipo_tarifa || undefined,
              tipo_tarifa_diurno: extra.tipo_tarifa_diurno || undefined,
              tipo_tarifa_nocturno: extra.tipo_tarifa_nocturno || undefined,
            }
          : f
      })
    } catch {
      return filas
    }
  }

  /**
   * Estado de las cuentas Cabify / DiDi de cada turno.
   *  - Turno con lead: se trae `cuenta_cabify` / `cuenta_didi` del lead.
   *  - Turno con conductor: `estado_didi_<turno>` de la tabla base (la vista no
   *    lo expone, mismo caso que lead_*_id). `estado_cabify_<turno>` ya viene en
   *    la vista.
   * Best-effort: si algo falla (p. ej. todavía no se corrió
   * sql/cuentas_cabify_didi.sql), esa parte queda sin dato y se muestra "-".
   */
  const adjuntarCuentasApps = async (
    filas: ProgramacionOnboardingCompleta[]
  ): Promise<ProgramacionOnboardingCompleta[]> => {
    if (filas.length === 0) return filas
    let resultado = filas

    try {
      const { data, error } = await (supabase.from('programaciones_onboarding') as any)
        .select('id, estado_didi_diurno, estado_didi_nocturno')
        .in('id', filas.map((f) => f.id))
      if (!error && data) {
        const porId = new Map<string, any>(data.map((r: any) => [r.id, r]))
        resultado = resultado.map((f) => {
          const extra = porId.get(f.id)
          return extra
            ? { ...f, estado_didi_diurno: extra.estado_didi_diurno || null, estado_didi_nocturno: extra.estado_didi_nocturno || null }
            : f
        })
      }
    } catch {
      // sin columnas DiDi todavía: queda sin dato
    }

    const leadIds = [
      ...new Set(
        resultado
          .flatMap((f) => [f.lead_diurno_id, f.lead_nocturno_id, f.lead_cargo_id])
          .filter((id): id is string => !!id)
      ),
    ]
    if (leadIds.length > 0) {
      try {
        const leer = (columnas: string) =>
          (supabase.from('leads') as any).select(columnas).in('id', leadIds)
        let { data, error } = await leer('id, cuenta_cabify, cuenta_didi')
        // Si la columna cuenta_didi todavía no existe, al menos se muestra Cabify.
        if (error) ({ data, error } = await leer('id, cuenta_cabify'))
        if (!error && data) {
          setCuentasLead((prev) => {
            const next = { ...prev }
            for (const r of data as any[]) {
              next[r.id] = { cuenta_cabify: r.cuenta_cabify ?? null, cuenta_didi: r.cuenta_didi ?? null }
            }
            return next
          })
        }
      } catch {
        // sin dato de los leads: se muestra "-"
      }
    }

    return resultado
  }

  /**
   * Tipo de persona de un slot: 'lead' si quedo apuntado un lead (y por lo
   * tanto no hay fila en `conductores`), 'conductor' si hay conductor, o null
   * si el turno esta vacante.
   */
  const tipoPersonaSlot = (
    leadId: string | null | undefined,
    conductorId: string | null | undefined,
    nombre: string | null | undefined
  ): 'lead' | 'conductor' | null => {
    if (leadId) return 'lead'
    if (conductorId || (nombre && nombre.trim())) return 'conductor'
    return null
  }

  /** Chip de la columna "Tip. Persona". */
  const ChipTipoPersona = ({ tipo }: { tipo: 'lead' | 'conductor' }) => (
    <span
      className={`prog-etiqueta prog-tipo-persona ${tipo}`}
    >
      {tipo === 'lead' ? 'Lead' : 'Conductor'}
    </span>
  )

  // Cargar programaciones
  const loadProgramaciones = async () => {
    setLoading(true)
    try {
      const { data, error: queryError } = await aplicarFiltroSede(supabase
        .from('v_programaciones_onboarding')
        .select('*')
        .neq('estado', 'completado') // Excluir las completadas (ya enviadas)
        .or('eliminado.is.null,eliminado.eq.false')) // Excluir las eliminadas
        .order('created_at', { ascending: false })

      if (queryError) throw queryError
      setProgramaciones(await adjuntarCuentasApps(await adjuntarLeadIds((data || []) as ProgramacionOnboardingCompleta[])))
    } catch (err: any) {
      setError(err.message || 'Error al cargar programaciones')
    } finally {
      setLoading(false)
    }
  }

  // Cargar especialistas
  const loadEspecialistas = async () => {
    try {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('id, full_name')
        .order('full_name')

      if (error) throw error
      _setEspecialistas((data || []).map((u: any) => ({
        id: u.id,
        nombre: u.full_name || 'Sin nombre'
      })))
    } catch {
      // silently ignored
    }
  }

   
  useEffect(() => {
    loadProgramaciones()
    loadEspecialistas()
  }, [sedeActualId, aplicarFiltroSede])

  // Cargar histórico de programaciones (completadas)
  const loadHistorico = async () => {
    setLoadingHistorico(true)
    try {
      const { data, error: queryError } = await aplicarFiltroSede(supabase
        .from('v_programaciones_onboarding')
        .select('*')
        .eq('estado', 'completado')
        .or('eliminado.is.null,eliminado.eq.false'))
        .order('created_at', { ascending: false })
        .limit(500)

      if (queryError) throw queryError
      setProgramacionesHistorico(await adjuntarLeadIds((data || []) as ProgramacionOnboardingCompleta[]))
    } catch {
      // silently ignored
    } finally {
      setLoadingHistorico(false)
    }
  }

  // Cargar histórico cuando se cambia al tab o sede
   
  useEffect(() => {
    if (activeTab === 'historico') {
      loadHistorico()
    }
  }, [activeTab, sedeActualId, aplicarFiltroSede])

  /** Tarifa para el detalle: «Nueva (OCT-26)». Sin dato en la fila, la antigua (mismo default que la edicion). */
  const textoTarifa = (tarifa?: string | null) => {
    const tipo: TipoTarifa = tarifa === 'nueva' ? 'nueva' : 'antigua'
    const nombre = tipo === 'nueva' ? 'Nueva' : 'Antigua'
    const periodo = getPeriodoTarifa(conceptosTarifa, tipo)
    return periodo.startsWith('Tarifa') ? nombre : `${nombre} (${periodo})`
  }

  // Conceptos de alquiler para las etiquetas del selector de Tarifa (una sola vez).
  useEffect(() => {
    let cancelado = false
    cargarConceptosTarifa().then((m) => { if (!cancelado) setConceptosTarifa(m) })
    return () => { cancelado = true }
  }, [])

  // La vista v_programaciones_onboarding no expone las columnas de tarifa: se
  // leen de la tabla base al abrir la edicion rapida para no perderlas al guardar.
  useEffect(() => {
    const id = editingProgramacion?.id
    if (!showQuickEdit || !id) return
    let cancelado = false
    ;(async () => {
      try {
        const { data } = await (supabase.from('programaciones_onboarding') as any)
          .select('tipo_tarifa, tipo_tarifa_diurno, tipo_tarifa_nocturno')
          .eq('id', id)
          .single()
        if (cancelado || !data) return
        setQuickEditData(prev => ({
          ...prev,
          tipo_tarifa: (data.tipo_tarifa || 'antigua') as TipoTarifa,
          tipo_tarifa_diurno: (data.tipo_tarifa_diurno || data.tipo_tarifa || 'antigua') as TipoTarifa,
          tipo_tarifa_nocturno: (data.tipo_tarifa_nocturno || data.tipo_tarifa || 'antigua') as TipoTarifa,
        }))
      } catch { /* se mantienen los defaults de handleEdit */ }
    })()
    return () => { cancelado = true }
  }, [showQuickEdit, editingProgramacion?.id])

  // Handlers
  const handleCreate = () => {
    setShowCreateWizard(true)
  }

  // Llegada desde otra pantalla con la intención de crear (p. ej. "Programar
  // entrega" en Distribución en mapa v2): abrir el wizard directamente. El
  // state se limpia enseguida para que un refresh o un "atrás" no lo reabra.
  const location = useLocation()
  const navigate = useNavigate()
  // Par sugerido que llego desde "Distribucion en mapa v2". Vive aca y no en
  // el wizard porque el wizard se desmonta al cerrar y el state ya se limpio.
  const [precargaPar, setPrecargaPar] = useState<PrecargaParMapa | null>(null)
  useEffect(() => {
    const state = location.state as { abrirNueva?: boolean; precargaPar?: PrecargaParMapa } | null
    // Dos vias de entrada:
    //  - misma pestania: `location.state` (navigate del mapa);
    //  - pestania nueva: `?precarga=<id>`, porque el state no cruza un
    //    window.open y el par quedo en localStorage.
    const params = new URLSearchParams(location.search)
    const idPrecarga = params.get('precarga')
    if (!state?.abrirNueva && !idPrecarga) return

    // El par puede no venir: entrar sin par sigue siendo valido (abre el
    // wizard vacio, como antes).
    const parDeLaUrl = idPrecarga ? tomarPrecargaPar(idPrecarga) : null
    setPrecargaPar(state?.precargaPar || parDeLaUrl || null)
    setShowCreateWizard(true)
    // Se limpian state Y query para que un refresh no reabra el wizard.
    navigate(location.pathname, { replace: true, state: null })
  }, [location.state, location.search, location.pathname, navigate])

  const handleEdit = async (prog: ProgramacionOnboardingCompleta) => {
    // Leads de cada turno: se releen de la tabla base para no depender de que
    // `adjuntarLeadIds` haya funcionado al cargar la lista. Si esta lectura
    // falla se usan los de la fila; si tampoco estan, quedan `undefined` y el
    // guardado no toca esas columnas (no se pierde un lead por no saberlo).
    let leadIds: { lead_diurno_id?: string | null; lead_nocturno_id?: string | null; lead_cargo_id?: string | null } = {
      lead_diurno_id: prog.lead_diurno_id,
      lead_nocturno_id: prog.lead_nocturno_id,
      lead_cargo_id: prog.lead_cargo_id,
    }
    try {
      const { data: leadRow, error: leadRowError } = await (supabase.from('programaciones_onboarding') as any)
        .select('lead_diurno_id, lead_nocturno_id, lead_cargo_id')
        .eq('id', prog.id)
        .single()
      if (!leadRowError && leadRow) {
        leadIds = {
          lead_diurno_id: leadRow.lead_diurno_id || null,
          lead_nocturno_id: leadRow.lead_nocturno_id || null,
          lead_cargo_id: leadRow.lead_cargo_id || null,
        }
      }
    } catch { /* se usan los de la fila */ }

    setUbicacionRecuperoEdicion({ direccion: '', lat: null, lng: null })
    if (prog.tipo_asignacion === 'recupero_vehiculo') {
      try {
        const { data: ub, error: ubError } = await (supabase.from('programaciones_onboarding') as any)
          .select('recupero_direccion, recupero_lat, recupero_lng')
          .eq('id', prog.id)
          .single()
        if (ubError) throw ubError
        setUbicacionRecuperoEdicion({
          direccion: ub?.recupero_direccion || '',
          lat: ub?.recupero_lat ?? null,
          lng: ub?.recupero_lng ?? null,
        })
      } catch (err) {
        console.error('No se pudo leer la ubicación del recupero:', err)
      }
    }

    setEditingProgramacion(prog)
    // Inicializar búsquedas con valores actuales como fallback visual
    // (si el ID no resuelve en la lista, el input muestra estos valores).
    // Un turno con lead no precarga su nombre en el buscador de conductores:
    // ese nombre es del lead y se muestra en el buscador de leads.
    setVehiculoSearch(prog.vehiculo_entregar_patente || prog.vehiculo_entregar_patente_sistema || '')
    setShowVehiculoDropdown(false)
    setConductorDiurnoSearch(leadIds.lead_diurno_id ? '' : (prog.conductor_diurno_nombre || ''))
    setConductorNocturnoSearch(leadIds.lead_nocturno_id ? '' : (prog.conductor_nocturno_nombre || ''))
    setConductorSearch(leadIds.lead_cargo_id ? '' : (prog.conductor_nombre || prog.conductor_display || ''))
    setShowConductorDiurnoDropdown(false)
    setShowConductorNocturnoDropdown(false)
    setShowConductorDropdown(false)
    setTipoPersonaEdicion({
      diurno: leadIds.lead_diurno_id ? 'lead' : 'conductor',
      nocturno: leadIds.lead_nocturno_id ? 'lead' : 'conductor',
      cargo: leadIds.lead_cargo_id ? 'lead' : 'conductor',
    })
    setLeadSearchEdicion({ diurno: '', nocturno: '', cargo: '' })
    setLeadDropdownEdicion(null)
    setLeadResultadosEdicion([])
    // Nocturno igual al diurno = dato duplicado: se limpia el nocturno.
    // Solo aplica a conductores (dos ids de conductor iguales).
    const nocturnoDuplicado = !!prog.conductor_nocturno_id && prog.conductor_nocturno_id === prog.conductor_diurno_id
    setQuickEditData({
      vehiculo_id: prog.vehiculo_entregar_id || '',
      vehiculo_entregar_patente: prog.vehiculo_entregar_patente || prog.vehiculo_entregar_patente_sistema || '',
      fecha_cita: prog.fecha_cita || '',
      hora_cita: prog.hora_cita?.substring(0, 5) || '10:00',
      // Conductores (IDs) - Si son iguales, limpiar nocturno para evitar duplicados
      conductor_diurno_id: prog.conductor_diurno_id || '',
      conductor_diurno_nombre: prog.conductor_diurno_nombre || '',
      conductor_diurno_dni: prog.conductor_diurno_dni || '',
      conductor_nocturno_id: (prog.conductor_nocturno_id && !nocturnoDuplicado) ? prog.conductor_nocturno_id : '',
      // Un nocturno con lead no tiene id de conductor: antes caia en '' y al
      // guardar se borraba el nombre del lead.
      conductor_nocturno_nombre: leadIds.lead_nocturno_id
        ? (prog.conductor_nocturno_nombre || '')
        : ((prog.conductor_nocturno_id && !nocturnoDuplicado) ? (prog.conductor_nocturno_nombre || '') : ''),
      conductor_nocturno_dni: (leadIds.lead_nocturno_id || (prog.conductor_nocturno_id && !nocturnoDuplicado)) ? (prog.conductor_nocturno_dni || '') : '',
      conductor_id: prog.conductor_id || '',
      conductor_nombre: prog.conductor_nombre || prog.conductor_display || '',
      conductor_dni: prog.conductor_dni || '',
      // Leads por turno (null = sin lead, undefined = no se pudo leer)
      lead_diurno_id: leadIds.lead_diurno_id,
      lead_nocturno_id: leadIds.lead_nocturno_id,
      lead_cargo_id: leadIds.lead_cargo_id,
      // Diurno
      tipo_candidato_diurno: prog.tipo_candidato_diurno,
      tipo_asignacion_diurno: prog.tipo_asignacion_diurno || prog.tipo_asignacion || 'entrega_auto',
      documento_diurno: prog.documento_diurno,
      zona_diurno: prog.zona_diurno || '',
      distancia_diurno: prog.distancia_diurno,
      // Nocturno
      tipo_candidato_nocturno: prog.tipo_candidato_nocturno,
      tipo_asignacion_nocturno: prog.tipo_asignacion_nocturno || prog.tipo_asignacion || 'entrega_auto',
      documento_nocturno: prog.documento_nocturno,
      zona_nocturno: prog.zona_nocturno || '',
      distancia_nocturno: prog.distancia_nocturno,
      // A Cargo (legacy)
      tipo_candidato: prog.tipo_candidato,
      tipo_documento: prog.tipo_documento,
      zona: prog.zona,
      distancia_minutos: prog.distancia_minutos,
      // Tarifa (se refinan con la lectura de la tabla base, ver useEffect)
      tipo_tarifa: (prog.tipo_tarifa || 'antigua') as TipoTarifa,
      tipo_tarifa_diurno: (prog.tipo_tarifa_diurno || prog.tipo_tarifa || 'antigua') as TipoTarifa,
      tipo_tarifa_nocturno: (prog.tipo_tarifa_nocturno || prog.tipo_tarifa || 'antigua') as TipoTarifa,
      // Otros
      observaciones: prog.observaciones || ''
    })
    setShowQuickEdit(true)

    // Cargar vehiculos y conductores en paralelo
    setLoadingVehiculos(true)
    setLoadingConductores(true)

    try {
      // Obtener vehiculos que no estan en reparacion/mantenimiento
      const estadosNoDisponibles = ['REPARACION', 'MANTENIMIENTO', 'TALLER_AXIS', 'TALLER_CHAPA_PINTURA', 'TALLER_ALLIANCE', 'TALLER_KALZALO', 'TALLER_MJ', 'TALLER_AUTODOC', 'TALLER_CP_PAINT_CARS', 'TALLER_CP_ANDRADA']
      const { data: vehiculosData } = await aplicarFiltroSede(supabase
        .from('vehiculos')
        .select('id, patente, marca, modelo, gnc, vehiculos_estados(codigo)')
        .is('deleted_at', null))
        .order('patente')

      // Una programación es un borrador: un vehículo con otra programación
      // pendiente sigue disponible. Solo se excluyen los vehículos ya enviados
      // a Asignaciones (asignación en estado 'programado'), salvo el actual.
      // Mismo criterio que ProgramacionAssignmentWizardV2.
      const { data: asignacionesProgramadasData } = await aplicarFiltroSede(supabase
        .from('asignaciones')
        .select('vehiculo_id')
        .eq('estado', 'programado'))

      const vehiculosEnviados = new Set((asignacionesProgramadasData || []).map((a: any) => a.vehiculo_id))

      const vehiculosFiltrados = (vehiculosData || []).filter((v: any) =>
        !estadosNoDisponibles.includes(v.vehiculos_estados?.codigo) &&
        (!vehiculosEnviados.has(v.id) || v.id === prog.vehiculo_entregar_id)
      )

      const listaVehiculos = vehiculosFiltrados.map((v: any) => ({
        id: v.id,
        patente: v.patente,
        marca: v.marca,
        modelo: v.modelo,
        gnc: v.gnc === true
      }))

      // Inyectar el vehículo actual si no está en la lista filtrada (ej. en reparación/taller)
      if (prog.vehiculo_entregar_id && !listaVehiculos.find((v: any) => v.id === prog.vehiculo_entregar_id)) {
        const vehiculoActual = (vehiculosData || []).find((v: any) => v.id === prog.vehiculo_entregar_id)
        if (vehiculoActual) {
          listaVehiculos.unshift({ id: vehiculoActual.id, patente: vehiculoActual.patente, marca: vehiculoActual.marca, modelo: vehiculoActual.modelo, gnc: vehiculoActual.gnc === true })
        } else if (prog.vehiculo_entregar_patente) {
          listaVehiculos.unshift({ id: prog.vehiculo_entregar_id, patente: prog.vehiculo_entregar_patente, marca: prog.vehiculo_entregar_marca || '', modelo: prog.vehiculo_entregar_modelo || prog.vehiculo_entregar_modelo_sistema || '', gnc: false })
        }
      }

      setVehiculosDisponibles(listaVehiculos)
    } catch {
      // silently ignored
    } finally {
      setLoadingVehiculos(false)
    }

    // Cargar TODOS los conductores (sin filtro de programados para simplicidad)
    try {
      const { data: conductoresData, error: conductoresError } = await aplicarFiltroSede(supabase
        .from('conductores')
        .select('id, nombres, apellidos, numero_dni'))
        .order('apellidos')
        .limit(1000)

      if (conductoresError) throw conductoresError

      // Sin los conductores comodín del equipo interno: no se programan.
      const listaConductores = (conductoresData || []).filter((c: any) => !esConductorInterno(c)).map((c: any) => ({
        id: c.id,
        nombre: `${c.nombres || ''} ${c.apellidos || ''}`.trim(),
        dni: c.numero_dni || ''
      }))

      // Inyectar conductores actuales si no están en la lista (ej. baja, otra sede)
      const idsEnLista = new Set(listaConductores.map((c: any) => c.id))
      const conductoresAInyectar = [
        { id: prog.conductor_diurno_id, nombre: prog.conductor_diurno_nombre, dni: prog.conductor_diurno_dni },
        { id: prog.conductor_nocturno_id, nombre: prog.conductor_nocturno_nombre, dni: prog.conductor_nocturno_dni },
        { id: prog.conductor_id, nombre: prog.conductor_nombre || prog.conductor_display, dni: prog.conductor_dni },
      ]
      for (const c of conductoresAInyectar) {
        if (c.id && !idsEnLista.has(c.id) && c.nombre) {
          listaConductores.unshift({ id: c.id, nombre: c.nombre, dni: c.dni || '' })
          idsEnLista.add(c.id)
        }
      }

      setConductoresDisponibles(listaConductores)
    } catch {
      // silently ignored
    } finally {
      setLoadingConductores(false)
    }
  }

  // Guardar edicion rapida
  const handleSaveQuickEdit = async () => {
    if (!editingProgramacion) return

    setSavingQuickEdit(true)
    try {
      // Recupero: solo cita, ubicación y observaciones. El vehículo y sus conductores
      // no se cambian acá (los conductores salen de la asignación activa del auto).
      if (esRecuperoProg(editingProgramacion)) {
        if (!quickEditData.fecha_cita || !quickEditData.hora_cita) {
          showError('Faltan datos', 'Completá la fecha y la hora del recupero')
          return
        }
        if (!ubicacionRecuperoEdicion.direccion.trim()) {
          showError('Faltan datos', 'Indicá dónde está el vehículo')
          return
        }
        const { error } = await (supabase.from('programaciones_onboarding') as any)
          .update({
            fecha_cita: quickEditData.fecha_cita,
            hora_cita: quickEditData.hora_cita,
            observaciones: quickEditData.observaciones,
            recupero_direccion: ubicacionRecuperoEdicion.direccion.trim(),
            recupero_lat: ubicacionRecuperoEdicion.lat,
            recupero_lng: ubicacionRecuperoEdicion.lng,
          })
          .eq('id', editingProgramacion.id)
        if (error) throw error
        await loadProgramaciones()
        setShowQuickEdit(false)
        setEditingProgramacion(null)
        showSuccess('Guardado', 'Recupero actualizado')
        return
      }

      const isTurno = editingProgramacion.modalidad === 'turno'

      // Buscar datos del vehiculo seleccionado
      const vehiculoSeleccionado = vehiculosDisponibles.find(v => v.id === quickEditData.vehiculo_id)

      // Buscar datos de conductores seleccionados
      const conductorDiurnoSeleccionado = conductoresDisponibles.find(c => c.id === quickEditData.conductor_diurno_id)
      const conductorNocturnoSeleccionado = conductoresDisponibles.find(c => c.id === quickEditData.conductor_nocturno_id)
      const conductorSeleccionado = conductoresDisponibles.find(c => c.id === quickEditData.conductor_id)

      const updateData: any = {
        fecha_cita: quickEditData.fecha_cita,
        hora_cita: quickEditData.hora_cita,
        observaciones: quickEditData.observaciones,
        // Vehiculo
        vehiculo_entregar_id: quickEditData.vehiculo_id || null,
        vehiculo_entregar_patente: vehiculoSeleccionado?.patente || quickEditData.vehiculo_entregar_patente || null,
        vehiculo_entregar_modelo: vehiculoSeleccionado ? `${vehiculoSeleccionado.marca} ${vehiculoSeleccionado.modelo}` : null
      }

      if (isTurno) {
        // Validar que no sean el mismo conductor en ambos turnos
        if (quickEditData.conductor_diurno_id && quickEditData.conductor_nocturno_id &&
            quickEditData.conductor_diurno_id === quickEditData.conductor_nocturno_id) {
          await Alerta.fire('Error', 'No se puede asignar el mismo conductor en ambos turnos', 'error')
          return
        }
        // Mismo control para leads
        if (quickEditData.lead_diurno_id && quickEditData.lead_nocturno_id &&
            quickEditData.lead_diurno_id === quickEditData.lead_nocturno_id) {
          await Alerta.fire('Error', 'No se puede asignar el mismo lead en ambos turnos', 'error')
          return
        }

        // Un turno con lead deja el id de conductor en null (el lead no existe
        // en `conductores`) y guarda nombre/DNI del lead, igual que el wizard.
        // Un turno con conductor limpia el lead: nunca conviven los dos.
        const leadDiurnoId = quickEditData.lead_diurno_id
        const leadNocturnoId = quickEditData.lead_nocturno_id

        // Conductor diurno
        if (leadDiurnoId) {
          updateData.conductor_diurno_id = null
          updateData.conductor_diurno_nombre = quickEditData.conductor_diurno_nombre || null
          updateData.conductor_diurno_dni = quickEditData.conductor_diurno_dni || null
        } else {
          updateData.conductor_diurno_id = quickEditData.conductor_diurno_id || null
          updateData.conductor_diurno_nombre = conductorDiurnoSeleccionado?.nombre || quickEditData.conductor_diurno_nombre || null
          updateData.conductor_diurno_dni = conductorDiurnoSeleccionado?.dni || null
        }
        if (leadDiurnoId !== undefined) updateData.lead_diurno_id = leadDiurnoId || null
        updateData.tipo_candidato_diurno = tipoCandidatoAGuardar(quickEditData.tipo_candidato_diurno, leadDiurnoId)
        updateData.documento_diurno = documentoSegunTarifa(quickEditData.documento_diurno, quickEditData.tipo_tarifa_diurno)
        updateData.zona_diurno = quickEditData.zona_diurno
        updateData.distancia_diurno = quickEditData.distancia_diurno || null
        updateData.tipo_tarifa_diurno = quickEditData.tipo_tarifa_diurno || 'antigua'

        // Conductor nocturno
        if (leadNocturnoId) {
          updateData.conductor_nocturno_id = null
          updateData.conductor_nocturno_nombre = quickEditData.conductor_nocturno_nombre || null
          updateData.conductor_nocturno_dni = quickEditData.conductor_nocturno_dni || null
        } else {
          updateData.conductor_nocturno_id = quickEditData.conductor_nocturno_id || null
          updateData.conductor_nocturno_nombre = conductorNocturnoSeleccionado?.nombre || quickEditData.conductor_nocturno_nombre || null
          updateData.conductor_nocturno_dni = conductorNocturnoSeleccionado?.dni || null
        }
        if (leadNocturnoId !== undefined) updateData.lead_nocturno_id = leadNocturnoId || null
        updateData.tipo_candidato_nocturno = tipoCandidatoAGuardar(quickEditData.tipo_candidato_nocturno, leadNocturnoId)
        updateData.documento_nocturno = documentoSegunTarifa(quickEditData.documento_nocturno, quickEditData.tipo_tarifa_nocturno)
        updateData.zona_nocturno = quickEditData.zona_nocturno
        updateData.distancia_nocturno = quickEditData.distancia_nocturno || null
        updateData.tipo_tarifa_nocturno = quickEditData.tipo_tarifa_nocturno || 'antigua'

        // Usar tipo_asignacion general (columnas individuales no existen aún en BD)
        updateData.tipo_asignacion = quickEditData.tipo_asignacion_diurno || quickEditData.tipo_asignacion_nocturno || 'entrega_auto'
        // Espejo legacy de tarifa (respaldo), mismo criterio que el wizard
        updateData.tipo_tarifa = quickEditData.tipo_tarifa_diurno || quickEditData.tipo_tarifa_nocturno || 'antigua'

        // Limpiar campos legacy de A CARGO para evitar datos stale
        updateData.conductor_id = null
        updateData.conductor_nombre = null
        updateData.conductor_dni = null
        updateData.lead_cargo_id = null
      } else {
        // A Cargo - campos legacy
        const leadCargoId = quickEditData.lead_cargo_id
        if (leadCargoId) {
          updateData.conductor_id = null
          updateData.conductor_nombre = quickEditData.conductor_nombre || null
          updateData.conductor_dni = quickEditData.conductor_dni || null
        } else {
          updateData.conductor_id = quickEditData.conductor_id || null
          updateData.conductor_nombre = conductorSeleccionado?.nombre || quickEditData.conductor_nombre || null
          updateData.conductor_dni = conductorSeleccionado?.dni || null
        }
        if (leadCargoId !== undefined) updateData.lead_cargo_id = leadCargoId || null
        updateData.tipo_candidato = tipoCandidatoAGuardar(quickEditData.tipo_candidato, leadCargoId)
        updateData.tipo_documento = documentoSegunTarifa(quickEditData.tipo_documento, quickEditData.tipo_tarifa)
        updateData.zona = quickEditData.zona
        updateData.distancia_minutos = quickEditData.distancia_minutos || null
        updateData.tipo_tarifa = quickEditData.tipo_tarifa || 'antigua'

        // Limpiar campos de TURNO para evitar datos stale
        updateData.conductor_diurno_id = null
        updateData.conductor_diurno_nombre = null
        updateData.conductor_diurno_dni = null
        updateData.conductor_nocturno_id = null
        updateData.conductor_nocturno_nombre = null
        updateData.conductor_nocturno_dni = null
        updateData.lead_diurno_id = null
        updateData.lead_nocturno_id = null
      }

      const { error } = await (supabase
        .from('programaciones_onboarding') as any)
        .update(updateData)
        .eq('id', editingProgramacion.id)

      if (error) throw error

      // Sincronizar devolución vinculada (si existe) con los datos actualizados del conductor
      try {
        const conductorIdFinal = isTurno
          ? (quickEditData.conductor_diurno_id || quickEditData.conductor_nocturno_id || null)
          : (quickEditData.conductor_id || null)
        const conductorNombreFinal = isTurno
          ? (conductorDiurnoSeleccionado?.nombre || quickEditData.conductor_diurno_nombre || conductorNocturnoSeleccionado?.nombre || quickEditData.conductor_nocturno_nombre || null)
          : (conductorSeleccionado?.nombre || quickEditData.conductor_nombre || null)

        if (conductorIdFinal || conductorNombreFinal) {
          const { data: devVinculada } = await (supabase.from('devoluciones') as any)
            .select('id')
            .eq('programacion_id', editingProgramacion.id)
            .in('estado', ['pendiente', 'completado'])
            .limit(1)
          if (devVinculada && devVinculada.length > 0) {
            await (supabase.from('devoluciones') as any)
              .update({
                conductor_id: conductorIdFinal,
                conductor_nombre: conductorNombreFinal,
              })
              .eq('id', devVinculada[0].id)
          }
        }
      } catch {
        // No bloquear el guardado si falla la sincronización de devolución
      }

      await loadProgramaciones()
      setShowQuickEdit(false)
      setEditingProgramacion(null)
      showSuccess('Guardado', 'Programación actualizada correctamente')
    } catch (err: any) {
      showError('Error', err.message || 'Error al guardar')
    } finally {
      setSavingQuickEdit(false)
    }
  }

  const handleDelete = async (id: string, yaEnviada: boolean = false) => {
    const result = await Alerta.fire({
      title: yaEnviada ? 'Eliminar programacion enviada?' : 'Eliminar programacion?',
      html: yaEnviada
        ? '<p style="color: #ff0033; font-weight: 500;">ATENCION: Esta programacion ya fue enviada a Entrega.</p><p>Solo se eliminara de esta lista, la asignacion en Entrega permanecera.</p>'
        : '<p>Por favor ingrese el motivo de la eliminacion:</p>',
      input: 'textarea',
      inputPlaceholder: 'Motivo de eliminacion...',
      inputAttributes: {
        'aria-label': 'Motivo de eliminacion'
      },
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ff0033',
      confirmButtonText: 'Eliminar',
      cancelButtonText: 'Cancelar',
      inputValidator: (value) => {
        if (!value || value.trim().length < 3) {
          return 'Debe ingresar un motivo (minimo 3 caracteres)'
        }
        return null
      }
    })

    if (!result.isConfirmed || !result.value) return

    try {
      // Eliminación lógica
      const { error } = await (supabase
        .from('programaciones_onboarding') as any)
        .update({
          eliminado: true,
          estado: 'cancelado',
          motivo_eliminacion: result.value.trim(),
          eliminado_at: new Date().toISOString(),
          eliminado_by: user?.id || null
        })
        .eq('id', id)

      if (error) throw error
      setProgramaciones(prev => prev.filter(p => p.id !== id))
      showSuccess('Eliminado', 'La programacion fue eliminada')
    } catch (err: any) {
      showError('Error', err.message || 'Error al eliminar')
    }
  }

  // Abrir modal copiar mensaje
  const handleCopiarMensaje = (prog: ProgramacionOnboardingCompleta) => {
    setMensajeModalProg(prog)
    setShowMensajeModal(true)
  }

  // Copiar al portapapeles
  const handleCopiarAlPortapapeles = async () => {
    if (!mensajeModalProg) return
    const mensaje = generarMensajeAgenda(mensajeModalProg)

    try {
      await navigator.clipboard.writeText(mensaje)
      setShowMensajeModal(false)
    } catch {
      // Si falla el clipboard, el usuario puede copiar manualmente del preview
    }
  }

  // Actualizar campo individual inline
  const handleUpdateField = async (id: string, field: string, value: any) => {
    try {
      const { error } = await (supabase
        .from('programaciones_onboarding') as any)
        .update({ [field]: value })
        .eq('id', id)

      if (error) throw error

      // Actualizar estado local
      setProgramaciones(prev => prev.map(p =>
        p.id === id ? { ...p, [field]: value } : p
      ))
    } catch (err: any) {
      showError('Error', err.message || 'Error al actualizar')
    }
  }

  /** Lead y datos del turno para las columnas Cabify / DiDi. A cargo usa el slot 'diurno'. */
  const slotCuentas = (prog: ProgramacionOnboardingCompleta, slot: 'diurno' | 'nocturno') => {
    const esTurno = prog.modalidad === 'turno'
    if (!esTurno) {
      return {
        leadId: prog.lead_cargo_id || null,
        conductorId: prog.conductor_id,
        nombre: prog.conductor_nombre || prog.conductor_display,
      }
    }
    return slot === 'diurno'
      ? { leadId: prog.lead_diurno_id || null, conductorId: prog.conductor_diurno_id, nombre: prog.conductor_diurno_nombre }
      : { leadId: prog.lead_nocturno_id || null, conductorId: prog.conductor_nocturno_id, nombre: prog.conductor_nocturno_nombre }
  }

  /**
   * Cambio de estado de cuenta Cabify / DiDi de un turno. Si lo ocupa un lead,
   * se guarda en el lead (es su dato y así se ve igual en Leads); si lo ocupa un
   * conductor, en la programación.
   */
  const handleCuentaAppChange = async (
    prog: ProgramacionOnboardingCompleta,
    slot: 'diurno' | 'nocturno',
    app: AppCuenta,
    codigo: EstadoCuentaApp | ''
  ) => {
    const { leadId } = slotCuentas(prog, slot)
    if (!leadId) {
      await handleUpdateField(prog.id, `estado_${app}_${slot}`, codigo || null)
      return
    }
    const campo = app === 'cabify' ? 'cuenta_cabify' : 'cuenta_didi'
    const valor = codigo ? labelCuentaApp(codigo) : null
    try {
      const { error } = await (supabase.from('leads') as any)
        .update({ [campo]: valor, updated_at: new Date().toISOString() })
        .eq('id', leadId)
      if (error) throw error
      setCuentasLead((prev) => ({
        ...prev,
        [leadId]: { cuenta_cabify: prev[leadId]?.cuenta_cabify ?? null, cuenta_didi: prev[leadId]?.cuenta_didi ?? null, [campo]: valor },
      }))
    } catch (err: any) {
      showError('Error', err.message || 'Error al actualizar el lead')
    }
  }

  /** Estado actual (código) de la cuenta de un turno, o null si no hay dato. */
  const estadoCuentaApp = (
    prog: ProgramacionOnboardingCompleta,
    slot: 'diurno' | 'nocturno',
    app: AppCuenta
  ): EstadoCuentaApp | null => {
    const { leadId } = slotCuentas(prog, slot)
    if (leadId) {
      const cuentas = cuentasLead[leadId]
      return codigoCuentaApp(app === 'cabify' ? cuentas?.cuenta_cabify : cuentas?.cuenta_didi)
    }
    const valor = app === 'cabify'
      ? (slot === 'diurno' ? prog.estado_cabify_diurno : prog.estado_cabify_nocturno)
      : (slot === 'diurno' ? prog.estado_didi_diurno : prog.estado_didi_nocturno)
    return codigoCuentaApp(valor)
  }

  /** Desplegable de estado de cuenta de un turno ("-" si el turno está vacante). */
  /** Turno sin conductor ni lead (Vacante): sus columnas van con "-". */
  const slotVacio = (prog: ProgramacionOnboardingCompleta, slot: 'diurno' | 'nocturno') => {
    const { leadId, conductorId, nombre } = slotCuentas(prog, slot)
    return !tipoPersonaSlot(leadId, conductorId, nombre)
  }

  const renderCuentaApp = (
    prog: ProgramacionOnboardingCompleta,
    slot: 'diurno' | 'nocturno',
    app: AppCuenta,
    mini: boolean
  ) => {
    const { leadId, conductorId, nombre } = slotCuentas(prog, slot)
    if (!tipoPersonaSlot(leadId, conductorId, nombre)) {
      return <span className="prog-sin-conductor">-</span>
    }
    const codigo = estadoCuentaApp(prog, slot, app)
    return (
      <select
        className={`${mini ? 'prog-inline-select-mini' : 'prog-inline-select'} cabify ${codigo || 'sin_dato'}`}
        value={codigo || ''}
        onChange={(e) => handleCuentaAppChange(prog, slot, app, e.target.value as EstadoCuentaApp | '')}
        title={`Cuenta ${LABEL_APP[app]}${leadId ? ' (se guarda en el lead)' : ''}`}
      >
        <option value="">-</option>
        {ESTADOS_CUENTA_APP.map((e) => (
          <option key={e.codigo} value={e.codigo}>{e.label}</option>
        ))}
      </select>
    )
  }

  /** Celda Cabify / DiDi: dos desplegables en TURNO (D y N), uno en A CARGO. */
  const celdaCuentaApp = (prog: ProgramacionOnboardingCompleta, app: AppCuenta) => {
    if (prog.modalidad === 'turno') {
      return (
        <div className="prog-cabify-turno">
          <div className="prog-cabify-row">{renderCuentaApp(prog, 'diurno', app, true)}</div>
          <div className="prog-cabify-row">{renderCuentaApp(prog, 'nocturno', app, true)}</div>
        </div>
      )
    }
    return renderCuentaApp(prog, 'diurno', app, false)
  }

  /** Valor para buscar/filtrar/ordenar la columna Cabify / DiDi. */
  const valorCuentaApp = (prog: ProgramacionOnboardingCompleta, app: AppCuenta): string => {
    const slots: Array<'diurno' | 'nocturno'> = prog.modalidad === 'turno' ? ['diurno', 'nocturno'] : ['diurno']
    return slots
      .map((s) => {
        const c = estadoCuentaApp(prog, s, app)
        return c ? labelCuentaApp(c) : '-'
      })
      .join(' / ')
  }

  // Enviar devolución - Crear registro en tabla devoluciones (sin asignación)
  // No se pregunta quién devuelve: eso se define al confirmar en Asignaciones
  const handleEnviarDevolucion = async (prog: ProgramacionOnboardingCompleta) => {
    if (!prog.vehiculo_entregar_id) {
      showError('Error', 'La programación no tiene vehículo asignado')
      return
    }

    // Validar que no exista ya una devolución para esta programación
    const { data: devExistente } = await (supabase.from('devoluciones') as any)
      .select('id')
      .eq('programacion_id', prog.id)
      .in('estado', ['pendiente', 'completado'])
      .limit(1)
    if (devExistente && devExistente.length > 0) {
      // Un envío anterior creó la devolución pero se cortó (pestaña cerrada)
      // antes de completar la programación: se completa ahora.
      await (supabase.from('programaciones_onboarding') as any)
        .update({ estado: 'completado', fecha_asignacion_creada: new Date().toISOString() })
        .eq('id', prog.id)
        .neq('estado', 'completado')
      setProgramaciones(prev => prev.filter(p => p.id !== prog.id))
      Alerta.fire('Atención', 'Ya existe una devolución creada para esta programación. Se marcó como enviada.', 'warning')
      return
    }

    // Construir fecha programada
    let fechaProgramada: string
    if (prog.fecha_cita) {
      const soloFecha = prog.fecha_cita.split('T')[0]
      const hora = prog.hora_cita && prog.hora_cita.trim() !== '' ? prog.hora_cita.substring(0, 5) : '10:00'
      fechaProgramada = new Date(`${soloFecha}T${hora}:00-03:00`).toISOString()
    } else {
      fechaProgramada = new Date().toISOString()
    }

    const result = await Alerta.fire({
      title: 'Crear Devolución',
      html: `
        <div style="text-align: left; font-size: 14px;">
          <p><strong>Vehículo:</strong> ${prog.vehiculo_entregar_patente || 'N/A'}</p>
          <p><strong>Fecha:</strong> ${prog.fecha_cita ? formatFecha(prog.fecha_cita) : 'Hoy'}</p>
          <p style="margin-top: 10px; color: #6B7280; font-size: 12px;">Se creará un registro de devolución (no se genera asignación).</p>
        </div>
      `,
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#10B981',
      confirmButtonText: 'Crear Devolución',
      cancelButtonText: 'Cancelar',
      width: 440,
    })

    if (!result.isConfirmed) return

    setEnviandoEntrega(true)
    try {
      // Buscar conductor respetando la modalidad de la programación
      // TURNO: priorizar conductor_diurno, luego nocturno, luego legacy
      // A CARGO: priorizar conductor_id (legacy), luego diurno como fallback
      const esTurnoProg = prog.modalidad === 'turno'
      let conductorId = esTurnoProg
        ? (prog.conductor_diurno_id || prog.conductor_nocturno_id || prog.conductor_id || null)
        : (prog.conductor_id || prog.conductor_diurno_id || prog.conductor_nocturno_id || null)
      let conductorNombre = esTurnoProg
        ? (prog.conductor_diurno_nombre || prog.conductor_nocturno_nombre || prog.conductor_nombre?.trim() || prog.conductor_display?.trim() || null)
        : (prog.conductor_nombre?.trim() || prog.conductor_display?.trim() || prog.conductor_diurno_nombre || prog.conductor_nocturno_nombre || null)

      if (!conductorNombre) {
        // Fallback 2: buscar en la tabla programaciones_onboarding
        const { data: progDB } = await (supabase.from('programaciones_onboarding') as any)
          .select('conductor_id, conductor_nombre, conductor_diurno_id, conductor_diurno_nombre, conductor_nocturno_id, conductor_nocturno_nombre')
          .eq('id', prog.id)
          .single()
        if (progDB) {
          conductorId = conductorId || progDB.conductor_id || progDB.conductor_diurno_id || progDB.conductor_nocturno_id || null
          conductorNombre = progDB.conductor_nombre || progDB.conductor_diurno_nombre || progDB.conductor_nocturno_nombre || null
        }
      }

      if (!conductorNombre && prog.vehiculo_entregar_id) {
        // Fallback 3: buscar conductor de la asignación activa del vehículo
        const { data: asigActivas } = await (supabase as any)
          .from('asignaciones')
          .select('asignaciones_conductores(conductor_id, estado, conductores(nombres, apellidos))')
          .eq('vehiculo_id', prog.vehiculo_entregar_id)
          .in('estado', ['activa', 'activo'])
        if (asigActivas) {
          for (const asig of asigActivas) {
            for (const ac of (asig.asignaciones_conductores || [])) {
              if (ac.conductores && ac.estado !== 'cancelado') {
                conductorId = conductorId || ac.conductor_id
                conductorNombre = `${ac.conductores.nombres || ''} ${ac.conductores.apellidos || ''}`.trim()
                break
              }
            }
            if (conductorNombre) break
          }
        }
      }

      // Fallback 4: buscar en la asignación más reciente completada/finalizada del vehículo
      if (!conductorNombre && prog.vehiculo_entregar_id) {
        const { data: asigsCompletadas } = await (supabase as any)
          .from('asignaciones')
          .select('asignaciones_conductores(conductor_id, estado, conductores(nombres, apellidos))')
          .eq('vehiculo_id', prog.vehiculo_entregar_id)
          .in('estado', ['completada', 'finalizada'])
          .order('created_at', { ascending: false })
          .limit(1)
        if (asigsCompletadas) {
          for (const asig of asigsCompletadas) {
            for (const ac of (asig.asignaciones_conductores || [])) {
              if (ac.conductores && ac.estado !== 'cancelado') {
                conductorId = conductorId || ac.conductor_id
                conductorNombre = `${ac.conductores.nombres || ''} ${ac.conductores.apellidos || ''}`.trim()
                break
              }
            }
            if (conductorNombre) break
          }
        }
      }

      const { error: devError } = await (supabase.from('devoluciones') as any)
        .insert({
          vehiculo_id: prog.vehiculo_entregar_id,
          conductor_id: conductorId,
          conductor_nombre: conductorNombre,
          programacion_id: prog.id,
          programado_por: prog.created_by_name || profile?.full_name || 'Sistema',
          fecha_programada: fechaProgramada,
          estado: 'pendiente',
          observaciones: prog.observaciones || null,
          created_by: user?.id || null,
          created_by_name: profile?.full_name || 'Sistema',
          sede_id: prog.sede_id || sedeActualId || sedeUsuario?.id,
        })

      if (devError) throw devError

      // Marcar programación como completada ENSEGUIDA de crear la devolución
      // (antes iba después de la visita): si se corta acá, el reenvío lo repara.
      const { error: progError } = await (supabase.from('programaciones_onboarding') as any)
        .update({
          estado: 'completado',
          fecha_asignacion_creada: new Date().toISOString(),
        })
        .eq('id', prog.id)
      if (progError) throw progError

      // Crear visita automática con categoría "Asignaciones"
      try {
        const CATEGORIA_ASIGNACIONES_ID = '76514b14-b403-4587-993e-d64bad874594'
        const sedeVisita = prog.sede_id || sedeActualId || sedeUsuario?.id || null
        const atendedorIdResuelto = await resolverAtendedorActivo(sedeVisita)

        // Resolver nombre real desde tabla conductores para evitar que quede el DNI
        let visitanteNombre = conductorNombre || ''
        let visitanteDni = prog.conductor_dni || prog.conductor_diurno_dni || prog.conductor_nocturno_dni || null

        if (conductorId) {
          const { data: conductorDB } = await (supabase.from('conductores') as any)
            .select('nombres, apellidos, numero_dni')
            .eq('id', conductorId)
            .single()
          if (conductorDB) {
            const nombreReal = `${conductorDB.nombres || ''} ${conductorDB.apellidos || ''}`.trim()
            if (nombreReal) visitanteNombre = nombreReal
            if (conductorDB.numero_dni) visitanteDni = conductorDB.numero_dni
          }
        }

        if (!visitanteNombre) visitanteNombre = 'Conductor por definir'

        if (prog.fecha_cita && atendedorIdResuelto) {
          const soloFechaCita = prog.fecha_cita.split('T')[0]
          const horaCita = prog.hora_cita && prog.hora_cita.trim() !== ''
            ? prog.hora_cita.substring(0, 5)
            : '10:00'
          const fechaHoraVisita = new Date(`${soloFechaCita}T${horaCita}:00-03:00`).toISOString()

          await (supabase.from('visitas') as any).insert({
            categoria_id: CATEGORIA_ASIGNACIONES_ID,
            motivo_id: null,
            atendedor_id: atendedorIdResuelto,
            sede_id: prog.sede_id || sedeActualId || sedeUsuario?.id,
            nombre_visitante: visitanteNombre,
            dni_visitante: visitanteDni,
            patente: prog.vehiculo_entregar_patente || null,
            fecha_hora: fechaHoraVisita,
            duracion_minutos: 30,
            nota: `Devolución de Vehículo — ${prog.modalidad || ''} — ${prog.vehiculo_entregar_patente || ''}`,
            estado: 'pendiente',
            citador_id: user?.id || null,
            citador_nombre: profile?.full_name || 'Sistema',
          })
        }
      } catch {
        // No bloquear el flujo principal si falla la creación de visita
      }

      setProgramaciones(prev => prev.filter(p => p.id !== prog.id))
      showSuccess('Devolución Creada', `${prog.vehiculo_entregar_patente}`)
    } catch (err: any) {
      showError('Error', err.message || 'Error al crear devolución')
    } finally {
      setEnviandoEntrega(false)
    }
  }

  // Enviar recupero: queda pendiente en Asignaciones. Hasta que se confirme ahí no
  // cambia nada (el auto sigue En uso). Ver sql/recuperos_vehiculos.sql.
  const handleEnviarRecupero = async (prog: ProgramacionOnboardingCompleta) => {
    if (!prog.vehiculo_entregar_id) {
      showError('Error', 'La programación no tiene vehículo asignado')
      return
    }
    const esc = (t: string) => t.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string))
    const conductores = [prog.conductor_diurno_nombre, prog.conductor_nocturno_nombre, prog.conductor_nombre]
      .map(n => (n || '').trim())
      .filter(Boolean)
    const result = await Alerta.fire({
      title: 'Crear Recupero',
      html: `
        <div style="text-align: left; font-size: 14px;">
          <p><strong>Vehículo:</strong> ${esc(prog.vehiculo_entregar_patente || 'N/A')}</p>
          ${conductores.length > 0 ? `<p><strong>Conductores:</strong> ${esc(conductores.join(', '))}</p>` : ''}
          <p><strong>Fecha:</strong> ${prog.fecha_cita ? formatFecha(prog.fecha_cita) : 'Hoy'} ${esc(prog.hora_cita?.substring(0, 5) || '')}</p>
          <p style="margin-top: 10px; color: #6B7280; font-size: 12px;">
            Queda pendiente en Asignaciones. El vehículo sigue En uso hasta que se confirme el recupero.
          </p>
        </div>
      `,
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#10B981',
      confirmButtonText: 'Crear Recupero',
      cancelButtonText: 'Cancelar',
      width: 440,
    })
    if (!result.isConfirmed) return

    setEnviandoEntrega(true)
    try {
      await crearRecupero(prog.id)
      setProgramaciones(prev => prev.filter(p => p.id !== prog.id))
      showSuccess('Recupero creado', `${prog.vehiculo_entregar_patente || ''} quedó pendiente en Asignaciones`)
    } catch (err) {
      console.error('No se pudo crear el recupero:', err)
      showError('No se pudo crear el recupero', err instanceof Error ? err.message : 'Error al crear el recupero')
    } finally {
      setEnviandoEntrega(false)
    }
  }

  // Enviar a entrega - Crear asignacion
  /**
   * Turnos de esta programacion que todavia estan ocupados por un LEAD.
   * Mientras quede alguno no se puede enviar a entrega: la asignacion necesita
   * un `conductores.id` real (asignaciones_conductores.conductor_id es FK).
   */
  const leadsPendientes = (prog: ProgramacionOnboardingCompleta): LeadPendiente[] => {
    const pendientes: LeadPendiente[] = []
    if (prog.lead_diurno_id) {
      pendientes.push({
        leadId: prog.lead_diurno_id,
        slot: 'diurno',
        label: 'Diurno',
        nombre: prog.conductor_diurno_nombre || 'Sin nombre',
      })
    }
    if (prog.lead_nocturno_id) {
      pendientes.push({
        leadId: prog.lead_nocturno_id,
        slot: 'nocturno',
        label: 'Nocturno',
        nombre: prog.conductor_nocturno_nombre || 'Sin nombre',
      })
    }
    if (prog.lead_cargo_id) {
      pendientes.push({
        leadId: prog.lead_cargo_id,
        slot: 'cargo',
        label: 'A Cargo',
        nombre: prog.conductor_nombre || prog.conductor_display || 'Sin nombre',
      })
    }
    return pendientes
  }

  // P3 (revisión del 20/11/2026): la lista se carga al abrir la pantalla y no se
  // actualiza sola. Antes de enviar se vuelve a leer la programación de la base: si
  // otra persona la eliminó, la envió o cambió algo que va a la asignación, se frena
  // y se actualiza la pantalla, en vez de crear la asignación con datos viejos.
  const CAMPOS_QUE_SE_ENVIAN = [
    'vehiculo_entregar_id', 'modalidad', 'tipo_asignacion', 'fecha_cita', 'hora_cita',
    'conductor_id', 'conductor_diurno_id', 'conductor_nocturno_id',
    'tipo_documento', 'documento_diurno', 'documento_nocturno',
    'tipo_asignacion_diurno', 'tipo_asignacion_nocturno',
    'confirmacion_diurno', 'confirmacion_nocturno', 'ultimo_dia_cobro', 'zona', 'observaciones',
  ] as const

  const releerParaEnviar = async (
    enPantalla: ProgramacionOnboardingCompleta,
  ): Promise<ProgramacionOnboardingCompleta | null> => {
    const { data, error } = await supabase
      .from('v_programaciones_onboarding')
      .select('*')
      .eq('id', enPantalla.id)
      .maybeSingle()
    if (error) {
      console.error('[Programaciones] No se pudo releer la programación antes de enviar:', error)
      showError('Error', 'No se pudo verificar la programación. Revisá tu conexión y volvé a intentar.')
      return null
    }
    const enBase = data as (ProgramacionOnboardingCompleta & { eliminado?: boolean | null }) | null
    if (!enBase || enBase.eliminado) {
      await avisar('La programación ya no existe', 'Otra persona la eliminó. Se actualizó la lista.', 'warning')
      loadProgramaciones()
      return null
    }
    if (enBase.estado === 'completado' || enBase.asignacion_id) {
      await avisar('Ya fue enviada', 'Otra persona ya envió esta programación a Entrega. Se actualizó la lista.', 'info')
      loadProgramaciones()
      return null
    }
    const valor = (p: object, campo: string) => String((p as Record<string, unknown>)[campo] ?? '')
    const cambio = CAMPOS_QUE_SE_ENVIAN.some(campo => valor(enPantalla, campo) !== valor(enBase, campo))
    if (cambio) {
      const [actualizada] = await adjuntarCuentasApps(await adjuntarLeadIds([enBase]))
      setProgramaciones(prev => prev.map(p => (p.id === enPantalla.id ? actualizada : p)))
      setPreviewProgramacion(prev => (prev && prev.id === enPantalla.id ? actualizada : prev))
      await avisar(
        'La programación cambió',
        'Otra persona la modificó después de que abriste la pantalla. Ya se muestra actualizada: revisala y volvé a enviar.',
        'warning',
      )
      return null
    }
    return enPantalla
  }

  const handleEnviarAEntrega = async (enPantalla: ProgramacionOnboardingCompleta) => {
    const prog = await releerParaEnviar(enPantalla)
    if (!prog) return

    // Si es devolución, usar flujo separado
    if (prog.tipo_asignacion === 'devolucion_vehiculo') {
      return handleEnviarDevolucion(prog)
    }
    // Recupero: crea el recupero pendiente en Asignaciones (no genera asignación ni documentos)
    if (prog.tipo_asignacion === 'recupero_vehiculo') {
      return handleEnviarRecupero(prog)
    }

    // ANTES que cualquier otra validacion: si un turno lo ocupa un lead, hay
    // que convertirlo. El modal repunta la programacion al conductor nuevo y
    // vuelve a entrar aca con los datos ya actualizados.
    const pendientes = leadsPendientes(prog)
    if (pendientes.length > 0) {
      setAvisoLeads({ prog, pendientes })
      return
    }

    // Tarifa de cobro: leer SIEMPRE de la tabla base (la vista
    // v_programaciones_onboarding no expone las columnas nuevas).
    let tarifaProg: { tipo_tarifa?: string | null; tipo_tarifa_diurno?: string | null; tipo_tarifa_nocturno?: string | null } = {}
    try {
      const { data: tarifaRow } = await (supabase.from('programaciones_onboarding') as any)
        .select('tipo_tarifa, tipo_tarifa_diurno, tipo_tarifa_nocturno')
        .eq('id', prog.id)
        .single()
      if (tarifaRow) tarifaProg = tarifaRow
    } catch { /* fallback: todo queda en antigua */ }

    // Verificar qué conductores son "asignacion_companero" (informativo, no bloquea)
    const diurnoEsCompanero = prog.tipo_asignacion_diurno === 'asignacion_companero'
    const nocturnoEsCompanero = prog.tipo_asignacion_nocturno === 'asignacion_companero'
    const legacyEsCompanero = prog.tipo_asignacion === 'asignacion_companero'

    // NOTA: Ya no bloqueamos la creación de asignación para "asignacion_companero"
    // Siempre se crea/actualiza la asignación para que quede en el histórico
    // El tipo "asignacion_companero" solo es informativo

    // Validar que tenga los datos minimos
    if (!prog.vehiculo_entregar_id && !prog.vehiculo_entregar_patente) {
      showError('Error', 'La programacion no tiene vehiculo asignado')
      return
    }

    // Validar conductor según modalidad
    const tieneConductorLegacy = prog.conductor_id || prog.conductor_nombre
    const tieneConductorDiurno = prog.conductor_diurno_id || prog.conductor_diurno_nombre
    const tieneConductorNocturno = prog.conductor_nocturno_id || prog.conductor_nocturno_nombre

    if (!tieneConductorLegacy && !tieneConductorDiurno && !tieneConductorNocturno) {
      showError('Error', 'La programacion no tiene conductor asignado')
      return
    }

    // GNC del vehículo: define qué concepto de alquiler aplica (P001/P014, etc.).
    // Se resuelve junto con la validación de campos y se reusa más abajo.
    let vehiculoTieneGnc = false

    // ─── Validar campos obligatorios de vehículo y conductor(es) ───
    // Antes de crear la asignación, verificar que los datos necesarios para
    // las plantillas de contrato estén completos en la base de datos.
    {
      // Documento con tarifa nueva (OCT-26): usa la plantilla Toshipass, que
      // imprime los datos de la póliza, así que esos datos pasan a ser obligatorios.
      const generaDoc = (doc?: string | null) => !!doc && doc !== 'na'
      const usaTarifaNueva = prog.modalidad === 'a_cargo'
        ? generaDoc(prog.tipo_documento) && tarifaProg.tipo_tarifa === 'nueva'
        : (generaDoc(prog.documento_diurno)
            && (tarifaProg.tipo_tarifa_diurno || tarifaProg.tipo_tarifa) === 'nueva')
          || (generaDoc(prog.documento_nocturno)
            && (tarifaProg.tipo_tarifa_nocturno || tarifaProg.tipo_tarifa) === 'nueva')

      const conductoresAValidar: ConductorAValidar[] = []
      if (prog.conductor_id) conductoresAValidar.push({ id: prog.conductor_id, label: 'Conductor' })
      if (prog.conductor_diurno_id) conductoresAValidar.push({ id: prog.conductor_diurno_id, label: 'Conductor Diurno' })
      if (prog.conductor_nocturno_id) conductoresAValidar.push({ id: prog.conductor_nocturno_id, label: 'Conductor Nocturno' })

      const validacion = await validarDatosDocumento({
        vehiculoId: prog.vehiculo_entregar_id,
        usaTarifaNueva,
        conductores: conductoresAValidar,
      })
      vehiculoTieneGnc = validacion.vehiculoTieneGnc

      if (validacion.camposFaltantes.length > 0) {
        await avisarDatosIncompletos(
          validacion.camposFaltantes,
          'enviar la programación',
          'Complete estos datos en el módulo correspondiente (Vehículos o Conductores) antes de enviar, para generar el documento Carta Oferta.',
        )
        return
      }
    }

    // Para TURNO, en "Enviar a Entrega" se elige con checks a quién se envía; los dos
    // vienen marcados. El que se destilda no va a la asignación ni queda pendiente
    // (decisión del 23/11/2026, P2): queda anotado en las notas de la asignación.
    let enviarDiurno = true
    let enviarNocturno = true
    const etiquetaConfirmacion = (c?: string | null) =>
      c === 'confirmo' ? 'Confirmó' : c === 'no_confirmo' ? 'No confirmó' : c === 'reprogramar' ? 'Reprogramar' : 'Sin confirmar'

    // ─── Determinar si corresponde generar documentos ───
    // Bariloche no tiene plantillas para turnos, se excluye de la generación.
    // Se resuelve acá (y no al momento de generar) porque la validación de
    // tarifas de más abajo depende de esto.
    const sedeDelProg = prog.sede_id || sedeActualId || sedeUsuario?.id || null

    const needsDocGeneration = esBarilocheTurno(sedeDelProg, prog.modalidad) ? false : (
      prog.modalidad === 'a_cargo'
        ? (prog.tipo_documento && prog.tipo_documento !== 'na')
        : ((prog.documento_diurno && prog.documento_diurno !== 'na') ||
           (prog.documento_nocturno && prog.documento_nocturno !== 'na'))
    )

    // ─── Validar tarifas antes de crear nada ───
    // La generación del documento aborta si el concepto de alquiler del período
    // vigente no tiene cargado "Total por semana (Sin IVA)". Se verifica ACÁ,
    // antes de crear la asignación, para que un precio sin cargar no deje una
    // asignación creada y sin Carta Oferta (la programación pasa a 'completado'
    // y desaparece de Pendientes, sin forma de reintentar).
    if (needsDocGeneration) {
      const tarifasRequeridas: TarifaRequerida[] = []

      if (prog.modalidad === 'a_cargo') {
        if (prog.conductor_id && prog.tipo_documento && prog.tipo_documento !== 'na') {
          tarifasRequeridas.push({
            modalidad: 'cargo',
            tarifa: (tarifaProg.tipo_tarifa as TipoTarifa) || 'antigua',
            label: 'Conductor',
          })
        }
      } else {
        if (enviarDiurno && prog.conductor_diurno_id && prog.documento_diurno && prog.documento_diurno !== 'na') {
          tarifasRequeridas.push({
            modalidad: 'diurno',
            tarifa: (tarifaProg.tipo_tarifa_diurno as TipoTarifa) || (tarifaProg.tipo_tarifa as TipoTarifa) || 'antigua',
            label: 'Conductor Diurno',
          })
        }
        if (enviarNocturno && prog.conductor_nocturno_id && prog.documento_nocturno && prog.documento_nocturno !== 'na') {
          tarifasRequeridas.push({
            modalidad: 'nocturno',
            tarifa: (tarifaProg.tipo_tarifa_nocturno as TipoTarifa) || (tarifaProg.tipo_tarifa as TipoTarifa) || 'antigua',
            label: 'Conductor Nocturno',
          })
        }
      }

      const tarifasFaltantes = await validarTarifasDocumento(tarifasRequeridas, vehiculoTieneGnc)

      if (tarifasFaltantes.length > 0) {
        await avisarTarifasFaltantes(
          tarifasFaltantes,
          'enviar la programación',
          'Cargue el importe en Facturación → Conceptos antes de enviar.',
        )
        return
      }
    }

    // Formatear hora para mostrar
    const horaDisplay = prog.hora_cita ? prog.hora_cita.substring(0, 5) : 'Sin definir'

    // Conductores: en TURNO, un check por conductor (marcados por defecto) con su
    // confirmación al lado; en A CARGO, el nombre.
    const esTurnoEnvio = prog.modalidad === 'turno'
    const checkConductor = (id: string, letra: string, nombre: string, confirmacion?: string | null) => {
      const confirmo = confirmacion === 'confirmo'
      return `
        <label style="display: flex; align-items: center; gap: 8px; padding: 6px 8px; border: 1px solid #E5E7EB; border-radius: 6px; margin-top: 6px; cursor: pointer;">
          <input type="checkbox" id="${id}" checked style="width: 16px; height: 16px;">
          <span><strong>${letra}:</strong> ${nombre}
            <span style="color: ${confirmo ? '#10B981' : '#ff0033'};"> - ${etiquetaConfirmacion(confirmacion)}</span></span>
        </label>`
    }
    let conductorDisplay = '-'
    if (esTurnoEnvio) {
      const filas = []
      if (prog.conductor_diurno_nombre) filas.push(checkConductor('enviar-diurno', 'D', prog.conductor_diurno_nombre, prog.confirmacion_diurno))
      if (prog.conductor_nocturno_nombre) filas.push(checkConductor('enviar-nocturno', 'N', prog.conductor_nocturno_nombre, prog.confirmacion_nocturno))
      conductorDisplay = filas.length > 0
        ? `${filas.join('')}<span style="display: block; margin-top: 6px; color: #6B7280; font-size: 12px;">Destildá al que no se envía: no va a la asignación ni queda pendiente.</span>`
        : '-'
    } else {
      conductorDisplay = prog.conductor_display || prog.conductor_nombre || '-'
    }

    const result = await Alerta.fire({
      title: 'Enviar a Entrega',
      html: `
        <div style="text-align: left; font-size: 14px;">
          <p><strong>Vehiculo:</strong> ${prog.vehiculo_entregar_patente || prog.vehiculo_entregar_patente_sistema || '-'}</p>
          <div style="margin: 0 0 8px 0;"><strong>Conductor${esTurnoEnvio ? 'es' : ''}:</strong>${esTurnoEnvio ? '' : '<br>'}${conductorDisplay}</div>
          <p><strong>Modalidad:</strong> ${prog.modalidad === 'turno' ? 'Turno' : 'A Cargo'}</p>
          <p><strong>Fecha:</strong> ${prog.fecha_cita ? formatFecha(prog.fecha_cita) : 'Sin definir'}</p>
          <p><strong>Hora:</strong> ${horaDisplay}</p>
        </div>
        <p style="margin-top: 16px; color: #6B7280;">Se creara una asignacion en estado <strong>Programado</strong></p>
        <p style="margin-top: 8px; color: #6B7280; font-size: 13px;">Se creará el documento carta oferta correspondiente por cada conductor.</p>
      `,
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#10B981',
      confirmButtonText: 'Crear Asignacion',
      cancelButtonText: 'Cancelar',
      preConfirm: () => {
        if (!esTurnoEnvio) return true
        const marcado = (id: string) => (document.getElementById(id) as HTMLInputElement | null)?.checked ?? false
        const elegido = { diurno: marcado('enviar-diurno'), nocturno: marcado('enviar-nocturno') }
        if (!elegido.diurno && !elegido.nocturno) throw new Error('Marcá al menos un conductor para enviar.')
        return elegido
      },
    })

    if (!result.isConfirmed) return
    if (esTurnoEnvio) {
      const elegido = result.value as { diurno: boolean; nocturno: boolean }
      enviarDiurno = elegido.diurno
      enviarNocturno = elegido.nocturno
    }

    setEnviandoEntrega(true)
    try {
      // Helper para mapear documento de programación a asignación
      const mapDocumento = (doc: string | undefined) => {
        if (doc === 'carta_oferta') return 'CARTA_OFERTA'
        if (doc === 'anexo') return 'ANEXO'
        return 'N/A'
      }

      // NOTA: La lógica de "asignacion_companero" se maneja al CONFIRMAR la asignación,
      // no aquí. Aquí creamos la asignación con TODOS los conductores visibles.
      // Al confirmar (handleConfirmar), se agrega el conductor nuevo a la asignación existente
      // y se finaliza esta asignación nueva.

      // Crear nueva asignación normalmente (mostrando TODOS los conductores)
      // Generar codigo de asignacion único (incluye segundos y ms para evitar duplicados)
      const fecha = new Date()
      const codigo = `ASG-${fecha.getFullYear()}${String(fecha.getMonth() + 1).padStart(2, '0')}${String(fecha.getDate()).padStart(2, '0')}-${String(fecha.getHours()).padStart(2, '0')}${String(fecha.getMinutes()).padStart(2, '0')}${String(fecha.getSeconds()).padStart(2, '0')}`

      // Crear asignacion
      // modalidad en programacion es 'turno' o 'a_cargo', en asignacion también es 'turno' o 'a_cargo'
      const esTurno = prog.modalidad === 'turno'

      // Construir fecha_programada correctamente con la hora de la cita en timezone Argentina (UTC-3)
      let fechaProgramada: string
      if (prog.fecha_cita) {
        // Extraer solo la fecha (YYYY-MM-DD) en caso de que venga con timezone
        const soloFecha = prog.fecha_cita.split('T')[0]
        const hora = prog.hora_cita && prog.hora_cita.trim() !== ''
          ? prog.hora_cita.substring(0, 5)
          : '10:00'
        // Forzar timezone Argentina (UTC-3) para que la hora sea siempre la de Argentina
        fechaProgramada = new Date(`${soloFecha}T${hora}:00-03:00`).toISOString()
      } else {
        fechaProgramada = new Date().toISOString()
      }

      // Construir notas con metadata de companeros para que al confirmar sepamos quién es quién
      let notasBase = prog.observaciones || `Creado desde programacion. Tipo: ${TIPO_ASIGNACION_LABELS[prog.tipo_asignacion || ''] || prog.tipo_asignacion}`

      // Agregar metadata de companeros al final
      const companeroMeta: string[] = []
      if (diurnoEsCompanero && prog.conductor_diurno_id) {
        companeroMeta.push(`[COMPANERO:diurno:${prog.conductor_diurno_id}]`)
      }
      if (nocturnoEsCompanero && prog.conductor_nocturno_id) {
        companeroMeta.push(`[COMPANERO:nocturno:${prog.conductor_nocturno_id}]`)
      }
      if (companeroMeta.length > 0) {
        notasBase = `${notasBase}\n${companeroMeta.join('\n')}`
      }
      // Conductor destildado al enviar: queda anotado (no va a la asignación)
      const noEnviados: string[] = []
      if (esTurno && !enviarDiurno && prog.conductor_diurno_nombre) noEnviados.push(`diurno ${prog.conductor_diurno_nombre}`)
      if (esTurno && !enviarNocturno && prog.conductor_nocturno_nombre) noEnviados.push(`nocturno ${prog.conductor_nocturno_nombre}`)
      if (noEnviados.length > 0) {
        notasBase = `${notasBase}\nNo enviado al crear la asignación: ${noEnviados.join(', ')}.`
      }

      // NO finalizar asignaciones activas aquí: la asignación se crea como "programado"
      // y no debe afectar asignaciones existentes. La finalización ocurre en
      // AsignacionesModule.handleConfirmProgramacion cuando la asignación pasa a "activa".

      // Conductores de la asignacion segun modalidad. Solo los que se envian
      // (confirmaron, o todos si no hay filtro). La logica especial de
      // companero se ejecuta al CONFIRMAR la asignacion.
      const conductoresAsignacion: { conductor_id: string; horario: string; documento: string; tipo_tarifa: string }[] = []
      if (prog.conductor_diurno_id && enviarDiurno) {
        conductoresAsignacion.push({
          conductor_id: prog.conductor_diurno_id,
          horario: 'diurno',
          documento: mapDocumento(documentoSegunTarifa(prog.documento_diurno, tarifaProg.tipo_tarifa_diurno || tarifaProg.tipo_tarifa)),
          tipo_tarifa: tarifaProg.tipo_tarifa_diurno || tarifaProg.tipo_tarifa || 'antigua',
        })
      }
      if (prog.conductor_nocturno_id && enviarNocturno) {
        conductoresAsignacion.push({
          conductor_id: prog.conductor_nocturno_id,
          horario: 'nocturno',
          documento: mapDocumento(documentoSegunTarifa(prog.documento_nocturno, tarifaProg.tipo_tarifa_nocturno || tarifaProg.tipo_tarifa)),
          tipo_tarifa: tarifaProg.tipo_tarifa_nocturno || tarifaProg.tipo_tarifa || 'antigua',
        })
      }
      // Si no hay conductores duales, conductor legacy (A CARGO), salvo companero
      if (conductoresAsignacion.length === 0 && prog.conductor_id && !legacyEsCompanero) {
        conductoresAsignacion.push({
          conductor_id: prog.conductor_id,
          horario: 'todo_dia',
          documento: mapDocumento(documentoSegunTarifa(prog.tipo_documento, tarifaProg.tipo_tarifa)),
          tipo_tarifa: tarifaProg.tipo_tarifa || 'antigua',
        })
      }

      // Asignacion + conductores + programacion 'completado' en UNA transaccion
      // (sql/crear_asignacion_desde_programacion.sql). Antes eran 3 pedidos: si se
      // cerraba la pestaña en el medio quedaba la asignacion sin programacion y
      // la programacion pendiente, y reenviarla duplicaba la asignacion.
      const { data: asignacionRpc, error: asignacionError } = await (supabase as any)
        .rpc('crear_asignacion_desde_programacion', {
          p_programacion_id: prog.id,
          p_asignacion: {
            codigo,
            vehiculo_id: prog.vehiculo_entregar_id,
            modalidad: esTurno ? 'turno' : 'a_cargo',
            horario: esTurno ? 'turno' : 'todo_dia',
            fecha_programada: fechaProgramada,
            notas: notasBase,
            // Tarifa de cobro heredada de la programacion (default 'antigua')
            tipo_tarifa: tarifaProg.tipo_tarifa_diurno || tarifaProg.tipo_tarifa || 'antigua',
            zona: prog.zona || prog.zona_diurno || prog.zona_nocturno || null,
            created_by: user?.id || null,
            created_by_name: profile?.full_name || 'Sistema',
            sede_id: prog.sede_id || sedeActualId || sedeUsuario?.id || null,
          },
          p_conductores: conductoresAsignacion,
        })

      if (asignacionError) throw asignacionError
      const asignacion = asignacionRpc as { id: string; codigo: string; ya_existia: boolean }

      // Ya se habia enviado (otra pestaña, otro usuario o un reintento): no se
      // repite la visita ni el documento.
      if (asignacion.ya_existia) {
        setProgramaciones(prev => prev.filter(p => p.id !== prog.id))
        setEnviandoEntrega(false)
        await new Promise((r) => setTimeout(r, 0))
        await Alerta.fire({
          icon: 'info',
          title: 'Ya estaba enviada',
          html: `Esta programación ya tenía la asignación <strong>${asignacion.codigo}</strong>. No se creó otra.`,
          confirmButtonText: 'Entendido',
        })
        return
      }

      // Crear visita automática con categoría "Asignaciones"
      try {
        const visitanteNombres: string[] = []
        const visitanteDnis: string[] = []
        if (esTurno) {
          if (prog.conductor_diurno_nombre && enviarDiurno) {
            visitanteNombres.push(prog.conductor_diurno_nombre)
            visitanteDnis.push(prog.conductor_diurno_dni || '')
          }
          if (prog.conductor_nocturno_nombre && enviarNocturno) {
            visitanteNombres.push(prog.conductor_nocturno_nombre)
            visitanteDnis.push(prog.conductor_nocturno_dni || '')
          }
        } else if (prog.conductor_nombre) {
          visitanteNombres.push(prog.conductor_nombre)
          visitanteDnis.push(prog.conductor_dni || '')
        }

        const tipoLabel = TIPO_ASIGNACION_LABELS[prog.tipo_asignacion || ''] || prog.tipo_asignacion || 'Asignación'

        const CATEGORIA_ASIGNACIONES_ID = '76514b14-b403-4587-993e-d64bad874594'
        const sedeVisita = prog.sede_id || sedeActualId || sedeUsuario?.id || null
        const atendedorIdResuelto = await resolverAtendedorActivo(sedeVisita)

        if (visitanteNombres.length > 0 && prog.fecha_cita && atendedorIdResuelto) {
          const soloFechaCita = prog.fecha_cita.split('T')[0]
          const horaCita = prog.hora_cita && prog.hora_cita.trim() !== ''
            ? prog.hora_cita.substring(0, 5)
            : '10:00'
          const fechaHoraVisita = new Date(`${soloFechaCita}T${horaCita}:00-03:00`).toISOString()

          await (supabase.from('visitas') as any).insert({
            categoria_id: CATEGORIA_ASIGNACIONES_ID,
            motivo_id: null,
            atendedor_id: atendedorIdResuelto,
            sede_id: prog.sede_id || sedeActualId || sedeUsuario?.id,
            nombre_visitante: visitanteNombres.join('; '),
            dni_visitante: visitanteDnis.join('; ') || null,
            patente: prog.vehiculo_entregar_patente || null,
            fecha_hora: fechaHoraVisita,
            duracion_minutos: 30,
            nota: `${tipoLabel} — ${prog.modalidad || ''} — Código: ${asignacion.codigo}`,
            estado: 'pendiente',
            citador_id: user?.id || null,
            citador_nombre: profile?.full_name || 'Sistema',
          })
        }
      } catch {
        // No bloquear el flujo principal si falla la creación de visita
      }

      // Generar documentos si corresponde (needsDocGeneration se resolvió antes
      // de crear la asignación, junto con la validación de tarifas)
      if (needsDocGeneration) {
        // Si la vista no trae propietario, consultar la tabla base
        let propietarioValue = prog.propietario
        if (!propietarioValue) {
          const { data: progDB } = await (supabase.from('programaciones_onboarding') as any)
            .select('propietario')
            .eq('id', prog.id)
            .single()
          propietarioValue = progDB?.propietario || ''
        }

        const contractParams = {
          conductor_id: prog.modalidad === 'a_cargo' ? prog.conductor_id : null,
          conductor_diurno_id: (prog.modalidad === 'turno' && enviarDiurno) ? prog.conductor_diurno_id : null,
          conductor_nocturno_id: (prog.modalidad === 'turno' && enviarNocturno) ? prog.conductor_nocturno_id : null,
          vehiculo_id: prog.vehiculo_entregar_id as string,
          // Tarifa nueva: "anexo" viaja como "carta_oferta" (misma plantilla).
          tipo_documento: prog.modalidad === 'a_cargo' ? documentoSegunTarifa(prog.tipo_documento, tarifaProg.tipo_tarifa) : null,
          documento_diurno: (prog.modalidad === 'turno' && enviarDiurno) ? documentoSegunTarifa(prog.documento_diurno, tarifaProg.tipo_tarifa_diurno || tarifaProg.tipo_tarifa) : null,
          documento_nocturno: (prog.modalidad === 'turno' && enviarNocturno) ? documentoSegunTarifa(prog.documento_nocturno, tarifaProg.tipo_tarifa_nocturno || tarifaProg.tipo_tarifa) : null,
          // Tarifa: define el concepto de alquiler del que sale el importe del
          // documento. En turno va por conductor, con respaldo en la de la
          // programación (mismo criterio que el insert de asignaciones).
          tipo_tarifa: prog.modalidad === 'a_cargo'
            ? (tarifaProg.tipo_tarifa || 'antigua')
            : null,
          tipo_tarifa_diurno: (prog.modalidad === 'turno' && enviarDiurno)
            ? (tarifaProg.tipo_tarifa_diurno || tarifaProg.tipo_tarifa || 'antigua')
            : null,
          tipo_tarifa_nocturno: (prog.modalidad === 'turno' && enviarNocturno)
            ? (tarifaProg.tipo_tarifa_nocturno || tarifaProg.tipo_tarifa || 'antigua')
            : null,
          // Plantilla OCT-26: "Tipo de acta" y vehículo devuelto (en un cambio de
          // auto la BD guarda vehiculo_cambio = el que se devuelve).
          tipo_asignacion: prog.tipo_asignacion || null,
          tipo_asignacion_diurno: prog.tipo_asignacion_diurno || prog.tipo_asignacion || null,
          tipo_asignacion_nocturno: prog.tipo_asignacion_nocturno || prog.tipo_asignacion || null,
          vehiculo_devuelto_id: prog.vehiculo_cambio_id || null,
          modalidad: (prog.modalidad || 'turno') as 'turno' | 'a_cargo',
          sede_id: prog.sede_id || sedeActualId || sedeUsuario?.id || null,
          programacion_id: prog.id,
          propietario: propietarioValue,
          created_by: user?.id || null,
          created_by_name: profile?.full_name || 'Sistema'
        }

        // Se ESPERA a proposito (antes era fire-and-forget). Dos razones:
        //  - el overlay de carga tiene que cubrir tambien la generacion, que es
        //    la parte lenta;
        //  - el aviso de documentos tiene que salir ANTES del "Asignacion
        //    Creada", que es el final del flujo.
        // `generateContracts` ya atrapa sus propios errores y devuelve
        // success:false; el try/catch es por si falla algo fuera de eso.
        let contractResult: { success: boolean; documents: GeneratedDocument[]; error?: string }
        try {
          contractResult = await generateContracts(contractParams)
        } catch (err) {
          console.error('[Contract] Error:', err)
          contractResult = { success: false, documents: [], error: 'Ocurrio un error al generar los documentos.' }
        }

        // El overlay esta en z-index 9999 y SweetAlert2 en 1060: si no se baja
        // primero, el modal queda DEBAJO y su boton no se puede tocar. El tick
        // le da a React el respiro para desmontarlo antes de abrir el modal.
        setEnviandoEntrega(false)
        await new Promise((r) => setTimeout(r, 0))

        if (contractResult.success && contractResult.documents.length > 0) {
          const docLinks = contractResult.documents.map((d: GeneratedDocument) => {
            const label = d.turno ? `${d.conductor_nombre} (${d.turno})` : d.conductor_nombre
            return `<li><strong>${label}</strong>: <a href="${d.folderUrl}" target="_blank" rel="noopener">Ver carpeta en Drive</a></li>`
          }).join('')

          await Alerta.fire({
            icon: 'success',
            title: 'Documentos generados',
            html: `<p>Se generaron los siguientes documentos:</p><ul style="text-align:left;margin-top:8px">${docLinks}</ul>`,
            confirmButtonText: 'Entendido'
          })
        } else if (!contractResult.success) {
          // La asignacion YA quedo creada en la base: el fallo es solo del
          // documento. Se dice las dos cosas para que nadie crea que se perdio
          // todo, y se sigue mostrando el exito abajo.
          await Alerta.fire({
            icon: 'warning',
            title: 'Error al generar documentos',
            html: `<p>${contractResult.error || 'No se pudieron generar los documentos.'}</p>`
              + '<p style="margin-top:10px"><b>La asignación se creó igual.</b> El documento queda pendiente: '
              + 'la asignación va a figurar sin carpeta en el módulo de Asignaciones.</p>',
            confirmButtonText: 'Entendido'
          })
        }
      }

      // Remover de la lista local (ya no debe aparecer)
      setProgramaciones(prev => prev.filter(p => p.id !== prog.id))

      showSuccess('Asignación Creada', `Código: ${asignacion.codigo}`)

    } catch (err: any) {
      showError('Error', err.message || 'Error al crear asignacion')
    } finally {
      setEnviandoEntrega(false)
    }
  }

  // Handler para cambiar tipo de asignación (auto-setea documento a 'na' para devolucion)
  const handleTipoAsignacionChange = (progId: string, tipoField: string, docField: string, value: string) => {
    handleUpdateField(progId, tipoField, value || null)
    if (value === 'devolucion_vehiculo') {
      handleUpdateField(progId, docField, 'na')
    } else if (value === 'actualizacion_carta_oferta') {
      // Paso de tarifa antigua a nueva: firma carta oferta
      handleUpdateField(progId, docField, 'carta_oferta')
    }
  }

  // Columnas de la tabla
  const columns = useMemo<ColumnDef<ProgramacionOnboardingCompleta, any>[]>(() => [
    {
      accessorKey: 'vehiculo_entregar_patente',
      header: 'Vehiculo',
      cell: ({ row }) => (
        <div className="prog-vehiculo-cell">
          <span>
            <PatenteBadge patente={row.original.vehiculo_entregar_patente || row.original.vehiculo_entregar_patente_sistema} size="sm" />
          </span>
          <span className="prog-modelo">
            {row.original.vehiculo_entregar_id && vehiculosRC.has(row.original.vehiculo_entregar_id) && <RcBadge style={{ marginRight: 6 }} />}
            {row.original.vehiculo_entregar_modelo || row.original.vehiculo_entregar_modelo_sistema || ''}
          </span>
        </div>
      )
    },
    {
      id: 'programados',
      header: 'Programados',
      accessorFn: (row) => {
        // Para modalidad A CARGO, usar el conductor legacy o el diurno
        if (row.modalidad === 'a_cargo' || !row.modalidad) {
          return row.conductor_display || row.conductor_nombre || row.conductor_diurno_nombre || ''
        }
        // Para TURNO, concatenar ambos conductores para busqueda
        const d = row.conductor_diurno_nombre || row.conductor_nombre || ''
        const n = row.conductor_nocturno_nombre || ''
        return `${d} ${n}`.trim()
      },
      cell: ({ row }) => {
        const { modalidad, conductor_diurno_nombre, conductor_nocturno_nombre, conductor_display, conductor_nombre, turno } = row.original

        // Si es A CARGO, mostrar solo el conductor
        if (modalidad === 'a_cargo' || !modalidad) {
          const nombre = conductor_display || conductor_nombre || conductor_diurno_nombre
          if (nombre) {
            return <span className="prog-conductor-cell">{nombre}</span>
          }
          return <span className="prog-sin-conductor">Sin asignar</span>
        }

        // Si es TURNO con nuevo sistema dual
        if (conductor_diurno_nombre || conductor_nocturno_nombre) {
          return (
            <div className="prog-conductores-compact">
              <span className={conductor_diurno_nombre ? 'prog-conductor-turno prog-turno-diurno' : 'prog-turno-vacante prog-turno-diurno'}>
                <TurnoBadge turno="diurno" size={12} />
                {conductor_diurno_nombre || 'Vacante'}
              </span>
              <span className={conductor_nocturno_nombre ? 'prog-conductor-turno prog-turno-nocturno' : 'prog-turno-vacante prog-turno-nocturno'}>
                <TurnoBadge turno="nocturno" size={12} />
                {conductor_nocturno_nombre || 'Vacante'}
              </span>
            </div>
          )
        }

        // Fallback: sistema legacy con un solo conductor y turno
        const nombre = conductor_display || conductor_nombre
        if (nombre && turno) {
          const isDiurno = turno === 'diurno'
          return (
            <div className="prog-conductores-compact">
              <span className={isDiurno ? 'prog-conductor-turno prog-turno-diurno' : 'prog-turno-vacante prog-turno-diurno'}>
                <TurnoBadge turno="diurno" size={12} />
                {isDiurno ? nombre : 'Vacante'}
              </span>
              <span className={!isDiurno ? 'prog-conductor-turno prog-turno-nocturno' : 'prog-turno-vacante prog-turno-nocturno'}>
                <TurnoBadge turno="nocturno" size={12} />
                {!isDiurno ? nombre : 'Vacante'}
              </span>
            </div>
          )
        }

        return <span className="prog-sin-conductor">Sin asignar</span>
      }
    },
    {
      id: 'tipo_persona',
      header: 'Tip. Persona',
      // Valor para buscar y filtrar: alcanza con que UN slot sea lead para que
      // la programacion cuente como "Lead", que es como se la busca en la
      // practica ("cuales tienen un lead sin convertir").
      accessorFn: (row) => {
        const esCargo = row.modalidad === 'a_cargo' || !row.modalidad
        const tipos = esCargo
          ? [tipoPersonaSlot(row.lead_cargo_id, row.conductor_id, row.conductor_nombre || row.conductor_display)]
          : [
              tipoPersonaSlot(row.lead_diurno_id, row.conductor_diurno_id, row.conductor_diurno_nombre),
              tipoPersonaSlot(row.lead_nocturno_id, row.conductor_nocturno_id, row.conductor_nocturno_nombre),
            ]
        if (tipos.includes('lead')) return 'Lead'
        if (tipos.includes('conductor')) return 'Conductor'
        return '-'
      },
      cell: ({ row }) => {
        const prog = row.original
        const esCargo = prog.modalidad === 'a_cargo' || !prog.modalidad

        if (esCargo) {
          const tipo = tipoPersonaSlot(
            prog.lead_cargo_id,
            prog.conductor_id,
            prog.conductor_nombre || prog.conductor_display
          )
          return tipo ? <ChipTipoPersona tipo={tipo} /> : <span className="prog-sin-conductor">-</span>
        }

        const diurno = tipoPersonaSlot(prog.lead_diurno_id, prog.conductor_diurno_id, prog.conductor_diurno_nombre)
        const nocturno = tipoPersonaSlot(prog.lead_nocturno_id, prog.conductor_nocturno_id, prog.conductor_nocturno_nombre)

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              {diurno ? <ChipTipoPersona tipo={diurno} /> : <span className="prog-sin-conductor">-</span>}
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              {nocturno ? <ChipTipoPersona tipo={nocturno} /> : <span className="prog-sin-conductor">-</span>}
            </span>
          </div>
        )
      }
    },
    {
      accessorKey: 'tipo_asignacion',
      header: 'Tipo Asig.',
      cell: ({ row }) => {
        const prog = row.original

        // Recupero: el tipo es fijo (cambiarlo dejaría la programación a medias)
        if (prog.tipo_asignacion === 'recupero_vehiculo') {
          return (
            <span className="prog-inline-select tipo-asignacion recupero_vehiculo" style={{ cursor: 'default', border: 'none' }}>
              Recupero
            </span>
          )
        }

        // Para TURNO: mostrar 2 selects (diurno y nocturno)
        if (prog.modalidad === 'turno') {
          const tipoD = prog.tipo_asignacion_diurno || prog.tipo_asignacion || ''
          const tipoN = prog.tipo_asignacion_nocturno || prog.tipo_asignacion || ''

          return (
            <div className="prog-tipo-asig-turno">
              <div className="prog-tipo-asig-row">
                {slotVacio(prog, 'diurno') ? <span className="prog-sin-conductor">-</span> : (
<select
                  className={`prog-inline-select-mini tipo-asignacion ${tipoD}`}
                  value={tipoD}
                  onChange={(e) => handleTipoAsignacionChange(prog.id, 'tipo_asignacion_diurno', 'documento_diurno', e.target.value)}
                  title="Tipo asignación conductor diurno"
                >
                  <option value="">-</option>
                  <option value="entrega_auto">Entrega auto</option>
                  <option value="asignacion_companero">Asig. compañero</option>
                  <option value="cambio_auto">Cambio auto</option>
                  <option value="cambio_turno">Cambio turno</option>
                  <option value="actualizacion_carta_oferta">Act. carta oferta</option>
                  <option value="devolucion_vehiculo">Devolución</option>
                </select>
)}
              </div>
              <div className="prog-tipo-asig-row">
                {slotVacio(prog, 'nocturno') ? <span className="prog-sin-conductor">-</span> : (
<select
                  className={`prog-inline-select-mini tipo-asignacion ${tipoN}`}
                  value={tipoN}
                  onChange={(e) => handleTipoAsignacionChange(prog.id, 'tipo_asignacion_nocturno', 'documento_nocturno', e.target.value)}
                  title="Tipo asignación conductor nocturno"
                >
                  <option value="">-</option>
                  <option value="entrega_auto">Entrega auto</option>
                  <option value="asignacion_companero">Asig. compañero</option>
                  <option value="cambio_auto">Cambio auto</option>
                  <option value="cambio_turno">Cambio turno</option>
                  <option value="actualizacion_carta_oferta">Act. carta oferta</option>
                  <option value="devolucion_vehiculo">Devolución</option>
                </select>
)}
              </div>
            </div>
          )
        }

        // Para A CARGO: un solo select
        return (
          <select
            className={`prog-inline-select tipo-asignacion ${prog.tipo_asignacion || ''}`}
            value={prog.tipo_asignacion || ''}
            onChange={(e) => handleTipoAsignacionChange(prog.id, 'tipo_asignacion', 'tipo_documento', e.target.value)}
            title="Tipo de asignación"
          >
            <option value="">Sin definir</option>
            <option value="entrega_auto">Entrega de auto</option>
            <option value="asignacion_companero">Asignación compañero</option>
            <option value="cambio_auto">Cambio de auto</option>
            <option value="cambio_turno">Cambio de turno</option>
            <option value="actualizacion_carta_oferta">Actualización carta oferta</option>
            <option value="devolucion_vehiculo">Devolución vehículo</option>
          </select>
        )
      }
    },
    {
      accessorKey: 'modalidad',
      header: 'Modalidad',
      cell: ({ row }) => (
        <span className={`prog-modalidad-badge ${row.original.modalidad?.toLowerCase()}`}>
          {row.original.modalidad === 'turno' ? 'Turno' : 'A Cargo'}
        </span>
      )
    },
    {
      accessorKey: 'fecha_cita',
      header: 'Cita',
      cell: ({ row }) => {
        const fecha = row.original.fecha_cita
        const hora = row.original.hora_cita?.substring(0, 5)
        if (!fecha) return <span className="prog-hora">-</span>
        const fechaCorta = formatFecha(fecha)
        return (
          <div className="prog-fecha-hora">
            <span className="prog-fecha">{fechaCorta}</span>
            {hora && <span className="prog-hora">{hora}</span>}
          </div>
        )
      }
    },
    {
      id: 'capitan',
      header: 'Capitán',
      accessorFn: (row) => primerNombre(capitanDe(row)) || 'Sin dato',
      cell: ({ row }) => (
        <span className="prog-capitan" title={tituloCapitan(row.original)}>
          {primerNombre(capitanDe(row.original)) || '-'}
        </span>
      )
    },
    {
      id: 'tipo_documento_display',
      header: 'Documento',
      cell: ({ row }) => {
        const prog = row.original
        if (esRecuperoProg(prog)) return sinDatoRecupero

        // Para TURNO: mostrar 2 selects (diurno y nocturno)
        if (prog.modalidad === 'turno') {
          // Con tarifa nueva no hay "Anexo": se muestra como Carta oferta (misma plantilla).
          const tarifaDiurno = prog.tipo_tarifa_diurno || prog.tipo_tarifa
          const tarifaNocturno = prog.tipo_tarifa_nocturno || prog.tipo_tarifa
          const docDiurno = documentoSegunTarifa(prog.documento_diurno || '', tarifaDiurno)
          const docNocturno = documentoSegunTarifa(prog.documento_nocturno || '', tarifaNocturno)

          return (
            <div className="prog-documento-turno">
              <div className="prog-documento-row">
                {slotVacio(prog, 'diurno') ? <span className="prog-sin-conductor">-</span> : (
<select
                  className={`prog-inline-select-mini documento ${docDiurno || 'sin_definir'}`}
                  value={docDiurno}
                  onChange={(e) => handleUpdateField(prog.id, 'documento_diurno', e.target.value || null)}
                  title="Documento conductor diurno"
                >
                  <option value="">-</option>
                  <option value="carta_oferta">Carta Oferta</option>
                  {permiteAnexo(tarifaDiurno) && <option value="anexo">Anexo</option>}
                  <option value="na">N/A</option>
                </select>
)}
              </div>
              <div className="prog-documento-row">
                {slotVacio(prog, 'nocturno') ? <span className="prog-sin-conductor">-</span> : (
<select
                  className={`prog-inline-select-mini documento ${docNocturno || 'sin_definir'}`}
                  value={docNocturno}
                  onChange={(e) => handleUpdateField(prog.id, 'documento_nocturno', e.target.value || null)}
                  title="Documento conductor nocturno"
                >
                  <option value="">-</option>
                  <option value="carta_oferta">Carta Oferta</option>
                  {permiteAnexo(tarifaNocturno) && <option value="anexo">Anexo</option>}
                  <option value="na">N/A</option>
                </select>
)}
              </div>
            </div>
          )
        }

        // Para A CARGO: un solo select
        const docCargo = documentoSegunTarifa(prog.tipo_documento || '', prog.tipo_tarifa)
        return (
          <select
            className={`prog-inline-select documento ${docCargo || 'sin_definir'}`}
            value={docCargo}
            onChange={(e) => handleUpdateField(prog.id, 'tipo_documento', e.target.value || null)}
            title="Tipo de documento"
          >
            <option value="">Sin definir</option>
            <option value="carta_oferta">Carta Oferta</option>
            {permiteAnexo(prog.tipo_tarifa) && <option value="anexo">Anexo</option>}
            <option value="na">N/A</option>
          </select>
        )
      }
    },
    // Columnas de gestión diaria
    // NOTA: Se ocultaron las columnas DOC, WPP, CITADO por solicitud del usuario
    {
      accessorKey: 'confirmacion_asistencia',
      header: 'Confirmación',
      cell: ({ row }) => {
        const prog = row.original
        if (esRecuperoProg(prog)) return sinDatoRecupero

        // Para TURNO: mostrar 2 selects (diurno y nocturno)
        if (prog.modalidad === 'turno') {
          const confD = prog.confirmacion_diurno || 'sin_confirmar'
          const confN = prog.confirmacion_nocturno || 'sin_confirmar'

          return (
            <div className="prog-confirmacion-turno">
              <div className="prog-confirmacion-row">
                {slotVacio(prog, 'diurno') ? <span className="prog-sin-conductor">-</span> : (
<select
                  className={`prog-inline-select-mini confirmacion ${confD}`}
                  value={confD}
                  onChange={(e) => handleUpdateField(prog.id, 'confirmacion_diurno', e.target.value)}
                  title="Confirmación conductor diurno"
                >
                  <option value="sin_confirmar">Sin confirmar</option>
                  <option value="confirmo">Confirmó</option>
                  <option value="no_confirmo">No confirmó</option>
                  <option value="reprogramar">Reprogramar</option>
                </select>
)}
              </div>
              <div className="prog-confirmacion-row">
                {slotVacio(prog, 'nocturno') ? <span className="prog-sin-conductor">-</span> : (
<select
                  className={`prog-inline-select-mini confirmacion ${confN}`}
                  value={confN}
                  onChange={(e) => handleUpdateField(prog.id, 'confirmacion_nocturno', e.target.value)}
                  title="Confirmación conductor nocturno"
                >
                  <option value="sin_confirmar">Sin confirmar</option>
                  <option value="confirmo">Confirmó</option>
                  <option value="no_confirmo">No confirmó</option>
                  <option value="reprogramar">Reprogramar</option>
                </select>
)}
              </div>
            </div>
          )
        }

        // Para A CARGO: un solo select
        return (
          <select
            className={`prog-inline-select confirmacion ${prog.confirmacion_diurno || 'sin_confirmar'}`}
            value={prog.confirmacion_diurno || 'sin_confirmar'}
            onChange={(e) => handleUpdateField(prog.id, 'confirmacion_diurno', e.target.value)}
            title="Confirmación de asistencia"
          >
            <option value="sin_confirmar">Sin confirmar</option>
            <option value="confirmo">Confirmó</option>
            <option value="no_confirmo">No confirmó</option>
            <option value="reprogramar">Reprogramar</option>
          </select>
        )
      }
    },
    {
      id: 'estado_cabify',
      header: 'Cabify',
      accessorFn: (row) => valorCuentaApp(row, 'cabify'),
      cell: ({ row }) => esRecuperoProg(row.original) ? sinDatoRecupero : celdaCuentaApp(row.original, 'cabify'),
    },
    {
      id: 'estado_didi',
      header: 'DiDi',
      accessorFn: (row) => valorCuentaApp(row, 'didi'),
      cell: ({ row }) => esRecuperoProg(row.original) ? sinDatoRecupero : celdaCuentaApp(row.original, 'didi'),
    },
    {
      id: 'acciones',
      header: 'Acciones',
      cell: ({ row }) => (
        <div className="prog-actions">
          <button
            className="prog-btn prog-btn-view"
            title="Ver detalles"
            onClick={() => handleOpenPreview(row.original)}
          >
            <Eye size={16} />
          </button>
          <button
            className="prog-btn prog-btn-send"
            title={(row.original.asignacion_id || row.original.fecha_asignacion_creada) ? 'Ya enviado' : 'Enviar a Entrega'}
            onClick={() => handleEnviarAEntrega(row.original)}
            disabled={!!(row.original.asignacion_id || row.original.fecha_asignacion_creada)}
          >
            <Send size={16} />
          </button>
          {!esRecuperoProg(row.original) && (
            <button
              className="prog-btn prog-btn-copy"
              title="Generar mensaje WhatsApp"
              onClick={() => handleCopiarMensaje(row.original)}
            >
              <MessageSquareText size={16} />
            </button>
          )}
          <button
            className="prog-btn prog-btn-edit"
            title="Editar"
            onClick={() => handleEdit(row.original)}
            disabled={!!row.original.asignacion_id}
          >
            <Edit2 size={16} />
          </button>
          <button
            className="prog-btn prog-btn-delete"
            title={row.original.asignacion_id ? 'Eliminar (ya enviada a Entrega)' : 'Eliminar'}
            onClick={() => handleDelete(row.original.id, !!row.original.asignacion_id)}
          >
            <Trash2 size={16} />
          </button>
        </div>
      )
    }
    // cuentasLead: las columnas Cabify / DiDi muestran el dato del lead, que vive en ese estado.
  ], [canCreate, canEdit, canDelete, cuentasLead, vehiculosRC, capitanRecupero])

  // Columnas para Enviados (igual que pendientes pero solo botón Ver)
  const enviadosColumns = useMemo<ColumnDef<ProgramacionOnboardingCompleta, any>[]>(() => [
    {
      accessorKey: 'vehiculo_entregar_patente',
      header: 'Vehiculo',
      cell: ({ row }) => (
        <div className="prog-vehiculo-cell">
          <span>
            <PatenteBadge patente={row.original.vehiculo_entregar_patente || row.original.vehiculo_entregar_patente_sistema} size="sm" />
          </span>
          <span className="prog-modelo" style={{ fontSize: '11px' }}>
            {row.original.vehiculo_entregar_id && vehiculosRC.has(row.original.vehiculo_entregar_id) && <RcBadge style={{ marginRight: 6 }} />}
            {row.original.vehiculo_entregar_modelo || row.original.vehiculo_entregar_modelo_sistema || ''}
          </span>
        </div>
      )
    },
    {
      id: 'programados',
      header: 'Programados',
      accessorFn: (row) => {
        if (row.modalidad === 'a_cargo' || !row.modalidad) {
          return row.conductor_display || row.conductor_nombre || row.conductor_diurno_nombre || ''
        }
        const d = row.conductor_diurno_nombre || row.conductor_nombre || ''
        const n = row.conductor_nocturno_nombre || ''
        return `${d} ${n}`.trim()
      },
      cell: ({ row }) => {
        const { modalidad, conductor_diurno_nombre, conductor_nocturno_nombre, conductor_display, conductor_nombre, turno } = row.original

        if (modalidad === 'a_cargo' || !modalidad) {
          const nombre = conductor_display || conductor_nombre || conductor_diurno_nombre
          if (nombre) {
            return <span className="prog-conductor-cell" style={{ fontSize: '12px' }}>{nombre}</span>
          }
          return <span className="prog-sin-conductor">Sin asignar</span>
        }

        if (conductor_diurno_nombre || conductor_nocturno_nombre) {
          return (
            <div className="prog-conductores-compact" style={{ fontSize: '12px' }}>
              <span className={conductor_diurno_nombre ? 'prog-conductor-turno prog-turno-diurno' : 'prog-turno-vacante prog-turno-diurno'}>
                <TurnoBadge turno="diurno" size={12} />
                {conductor_diurno_nombre || 'Vacante'}
              </span>
              <span className={conductor_nocturno_nombre ? 'prog-conductor-turno prog-turno-nocturno' : 'prog-turno-vacante prog-turno-nocturno'}>
                <TurnoBadge turno="nocturno" size={12} />
                {conductor_nocturno_nombre || 'Vacante'}
              </span>
            </div>
          )
        }

        const nombre = conductor_display || conductor_nombre
        if (nombre && turno) {
          const isDiurno = turno === 'diurno'
          return (
            <div className="prog-conductores-compact" style={{ fontSize: '12px' }}>
              <span className={isDiurno ? 'prog-conductor-turno prog-turno-diurno' : 'prog-turno-vacante prog-turno-diurno'}>
                <TurnoBadge turno="diurno" size={12} />
                {isDiurno ? nombre : 'Vacante'}
              </span>
              <span className={!isDiurno ? 'prog-conductor-turno prog-turno-nocturno' : 'prog-turno-vacante prog-turno-nocturno'}>
                <TurnoBadge turno="nocturno" size={12} />
                {!isDiurno ? nombre : 'Vacante'}
              </span>
            </div>
          )
        }

        return <span className="prog-sin-conductor">Sin asignar</span>
      }
    },
    {
      id: 'tipo_persona',
      header: 'Tip. Persona',
      // Valor para buscar y filtrar: alcanza con que UN slot sea lead para que
      // la programacion cuente como "Lead", que es como se la busca en la
      // practica ("cuales tienen un lead sin convertir").
      accessorFn: (row) => {
        const esCargo = row.modalidad === 'a_cargo' || !row.modalidad
        const tipos = esCargo
          ? [tipoPersonaSlot(row.lead_cargo_id, row.conductor_id, row.conductor_nombre || row.conductor_display)]
          : [
              tipoPersonaSlot(row.lead_diurno_id, row.conductor_diurno_id, row.conductor_diurno_nombre),
              tipoPersonaSlot(row.lead_nocturno_id, row.conductor_nocturno_id, row.conductor_nocturno_nombre),
            ]
        if (tipos.includes('lead')) return 'Lead'
        if (tipos.includes('conductor')) return 'Conductor'
        return '-'
      },
      cell: ({ row }) => {
        const prog = row.original
        const esCargo = prog.modalidad === 'a_cargo' || !prog.modalidad

        if (esCargo) {
          const tipo = tipoPersonaSlot(
            prog.lead_cargo_id,
            prog.conductor_id,
            prog.conductor_nombre || prog.conductor_display
          )
          return tipo ? <ChipTipoPersona tipo={tipo} /> : <span className="prog-sin-conductor">-</span>
        }

        const diurno = tipoPersonaSlot(prog.lead_diurno_id, prog.conductor_diurno_id, prog.conductor_diurno_nombre)
        const nocturno = tipoPersonaSlot(prog.lead_nocturno_id, prog.conductor_nocturno_id, prog.conductor_nocturno_nombre)

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              {diurno ? <ChipTipoPersona tipo={diurno} /> : <span className="prog-sin-conductor">-</span>}
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              {nocturno ? <ChipTipoPersona tipo={nocturno} /> : <span className="prog-sin-conductor">-</span>}
            </span>
          </div>
        )
      }
    },
    {
      accessorKey: 'tipo_asignacion',
      header: 'Tipo Asig.',
      cell: ({ row }) => {
        const prog = row.original

        const tipoLabelsShort: Record<string, string> = {
          entrega_auto: 'Entrega aut.',
          asignacion_companero: 'Asig. comp.',
          cambio_auto: 'Cambio aut.',
          cambio_turno: 'Cambio turno',
          devolucion_vehiculo: 'Devolución',
          recupero_vehiculo: 'Recupero',
          actualizacion_carta_oferta: 'Act. carta oferta',
          asignacion_auto_cargo: 'Asig. cargo',
          entrega_auto_cargo: 'Entrega cargo'
        }

        if (prog.modalidad === 'turno') {
          const tieneDiurno = !!(prog.conductor_diurno_id || prog.conductor_diurno_nombre)
          const tieneNocturno = !!(prog.conductor_nocturno_id || prog.conductor_nocturno_nombre)
          const tipoD = tieneDiurno ? (prog.tipo_asignacion_diurno || prog.tipo_asignacion || '') : ''
          const tipoN = tieneNocturno ? (prog.tipo_asignacion_nocturno || prog.tipo_asignacion || '') : ''

          return (
            <div className="prog-tipo-asig-turno">
              <div className="prog-tipo-asig-row">
                <span className={`prog-inline-select-mini tipo-asignacion ${tipoD}`} style={{ cursor: 'default', border: 'none' }}>
                  {tipoD ? (tipoLabelsShort[tipoD] || tipoD) : '-'}
                </span>
              </div>
              <div className="prog-tipo-asig-row">
                <span className={`prog-inline-select-mini tipo-asignacion ${tipoN}`} style={{ cursor: 'default', border: 'none' }}>
                  {tipoN ? (tipoLabelsShort[tipoN] || tipoN) : '-'}
                </span>
              </div>
            </div>
          )
        }

        const tipo = prog.tipo_asignacion || ''

        return (
          <span className={`prog-inline-select tipo-asignacion ${tipo}`} style={{ cursor: 'default', border: 'none' }}>
            {tipoLabelsShort[tipo] || tipo || '-'}
          </span>
        )
      }
    },
    {
      accessorKey: 'modalidad',
      header: 'Modalidad',
      cell: ({ row }) => (
        <span className={`prog-modalidad-badge ${row.original.modalidad?.toLowerCase()}`}>
          {row.original.modalidad === 'turno' ? 'Turno' : 'A Cargo'}
        </span>
      )
    },
    {
      accessorKey: 'fecha_cita',
      header: 'Cita',
      cell: ({ row }) => {
        const fecha = row.original.fecha_cita
        const hora = row.original.hora_cita?.substring(0, 5)
        if (!fecha) return <span className="prog-hora">-</span>
        const fechaCorta = formatFecha(fecha)
        return (
          <div className="prog-fecha-hora" style={{ fontSize: '11px' }}>
            <span className="prog-fecha">{fechaCorta}</span>
            {hora && <span className="prog-hora">{hora}</span>}
          </div>
        )
      }
    },
    {
      id: 'capitan',
      header: 'Capitán',
      accessorFn: (row) => primerNombre(capitanDe(row)) || 'Sin dato',
      cell: ({ row }) => (
        <span className="prog-capitan" title={tituloCapitan(row.original)}>
          {primerNombre(capitanDe(row.original)) || '-'}
        </span>
      )
    },
    {
      id: 'tipo_documento_display',
      header: 'Documento',
      cell: ({ row }) => {
        const prog = row.original
        if (esRecuperoProg(prog)) return sinDatoRecupero

        const docLabels: Record<string, string> = {
          carta_oferta: 'Carta Ofert.',
          anexo: 'Anexo',
          na: 'N/A',
          contrato: 'Carta Oferta'
        }

        if (prog.modalidad === 'turno') {
          // Con tarifa nueva no hay "Anexo": se muestra como Carta oferta (misma plantilla).
          const tarifaDiurno = prog.tipo_tarifa_diurno || prog.tipo_tarifa
          const tarifaNocturno = prog.tipo_tarifa_nocturno || prog.tipo_tarifa
          const docDiurno = documentoSegunTarifa(prog.documento_diurno || '', tarifaDiurno)
          const docNocturno = documentoSegunTarifa(prog.documento_nocturno || '', tarifaNocturno)

          return (
            <div className="prog-documento-turno">
              <div className="prog-documento-row">
                <span className={`prog-inline-select-mini documento ${docDiurno || 'sin_definir'}`} style={{ cursor: 'default', border: 'none' }}>
                  {docLabels[docDiurno] || docDiurno || '-'}
                </span>
              </div>
              <div className="prog-documento-row">
                <span className={`prog-inline-select-mini documento ${docNocturno || 'sin_definir'}`} style={{ cursor: 'default', border: 'none' }}>
                  {docLabels[docNocturno] || docNocturno || '-'}
                </span>
              </div>
            </div>
          )
        }

        const doc = documentoSegunTarifa(prog.tipo_documento || '', prog.tipo_tarifa)

        return (
          <span className={`prog-inline-select documento ${doc || 'sin_definir'}`} style={{ cursor: 'default', border: 'none' }}>
            {docLabels[doc] || doc || '-'}
          </span>
        )
      }
    },
    {
      accessorKey: 'confirmacion_asistencia',
      header: 'Confirmación',
      cell: ({ row }) => {
        const prog = row.original
        if (esRecuperoProg(prog)) return sinDatoRecupero

        const confLabels: Record<string, { label: string; color: string }> = {
          confirmo: { label: 'Confirmó', color: '#10B981' },
          no_confirmo: { label: 'No confirmó', color: '#EF4444' },
          reprogramar: { label: 'Reprogramar', color: '#F59E0B' },
          sin_confirmar: { label: 'Sin confirmar', color: '#9CA3AF' }
        }

        // Para TURNO: mostrar ambas confirmaciones
        if (prog.modalidad === 'turno') {
          const confD = prog.confirmacion_diurno || 'sin_confirmar'
          const confN = prog.confirmacion_nocturno || 'sin_confirmar'
          const confDInfo = confLabels[confD] || confLabels.sin_confirmar
          const confNInfo = confLabels[confN] || confLabels.sin_confirmar

          return (
            <div className="prog-confirmacion-turno">
              <div className="prog-confirmacion-row">
                <span style={{ color: confDInfo.color, fontSize: '12px' }}>{confDInfo.label}</span>
              </div>
              <div className="prog-confirmacion-row">
                <span style={{ color: confNInfo.color, fontSize: '12px' }}>{confNInfo.label}</span>
              </div>
            </div>
          )
        }

        // Para A CARGO: un solo valor
        const conf = prog.confirmacion_diurno || 'sin_confirmar'
        const confInfo = confLabels[conf] || confLabels.sin_confirmar

        return (
          <span style={{ color: confInfo.color, fontSize: '12px' }}>{confInfo.label}</span>
        )
      }
    },
    {
      id: 'acciones',
      header: 'Acciones',
      cell: ({ row }) => (
        <div className="prog-actions">
          <button
            className="prog-btn prog-btn-view"
            title="Ver detalles"
            onClick={() => handleOpenPreview(row.original)}
          >
            <Eye size={18} />
          </button>
        </div>
      )
    }
  ], [vehiculosRC, capitanRecupero])

  // Stats cards ocultas temporalmente - mostrar todas las programaciones
  const deCapitan = (lista: ProgramacionOnboardingCompleta[]) =>
    capitanFiltro
      ? lista.filter(p => {
          const capitan = capitanDe(p)
          return !!capitan && claveEmail(capitan) === claveEmail(capitanFiltro)
        })
      : lista
  const filteredData = deCapitan(programaciones)
  const enviadosFiltrados = deCapitan(programacionesHistorico)

  const selectorCapitan = (
    <select
      className="prog-capitan-select"
      value={capitanFiltro}
      onChange={e => {
        capitanElegidoAMano.current = true
        setCapitanFiltro(e.target.value)
      }}
      aria-label="Filtrar por capitán"
      title="Capitán que hizo la programación"
    >
      <option value="">Todos los capitanes</option>
      {GUIAS_ACTIVOS.map(g => <option key={g} value={g}>{primerNombre(g)}</option>)}
    </select>
  )

  return (
    <div className="prog-module">
      {/* Loading Overlay - bloquea toda la pantalla */}
      <LoadingOverlay show={loading} message="Cargando programaciones..." size="lg" />
      {/* Envio a Asignaciones: tapa la pantalla hasta que vuelve la respuesta,
          para que no se toque el boton dos veces mientras se crean la
          asignacion y los documentos. */}
      <LoadingOverlay
        show={enviandoEntrega}
        message="Creando asignación y generando documentos…"
        submessage="No cierre ni recargue la ventana hasta la confirmación"
        size="lg"
      />

      {/* Stats Cards - Ocultos temporalmente
      <div className="prog-stats">
        <div className="prog-stats-grid">
          <div 
            className={`stat-card stat-card-clickable ${activeFilter === 'por_agendar' ? 'stat-card-active' : ''}`}
            onClick={() => handleStatClick('por_agendar')}
          >
            <ClipboardList size={20} className="stat-icon" />
            <div className="stat-content">
              <span className="stat-value">{stats.porAgendar}</span>
              <span className="stat-label">Por Agendar</span>
            </div>
          </div>
          <div 
            className={`stat-card stat-card-clickable ${activeFilter === 'agendados' ? 'stat-card-active' : ''}`}
            onClick={() => handleStatClick('agendados')}
          >
            <Calendar size={20} className="stat-icon" />
            <div className="stat-content">
              <span className="stat-value">{stats.agendados}</span>
              <span className="stat-label">Agendados</span>
            </div>
          </div>
          <div 
            className={`stat-card stat-card-clickable ${activeFilter === 'completados' ? 'stat-card-active' : ''}`}
            onClick={() => handleStatClick('completados')}
          >
            <CheckCircle size={20} className="stat-icon" />
            <div className="stat-content">
              <span className="stat-value">{stats.enviadas}</span>
              <span className="stat-label">Enviadas</span>
            </div>
          </div>
          <div 
            className={`stat-card stat-card-clickable ${activeFilter === 'cond_nuevos' ? 'stat-card-active' : ''}`}
            onClick={() => handleStatClick('cond_nuevos')}
          >
            <UserPlus size={20} className="stat-icon" />
            <div className="stat-content">
              <span className="stat-value">{stats.condNuevos}</span>
              <span className="stat-label">Cond. Nuevos</span>
            </div>
          </div>
          <div 
            className={`stat-card stat-card-clickable ${activeFilter === 'cond_anexo' ? 'stat-card-active' : ''}`}
            onClick={() => handleStatClick('cond_anexo')}
          >
            <FileText size={20} className="stat-icon" />
            <div className="stat-content">
              <span className="stat-value">{stats.condAnexo}</span>
              <span className="stat-label">Cond. Anexo</span>
            </div>
          </div>
        </div>
      </div>
      */}

      {/* Tabs - controlados por permisos de tab */}
      <TabsBar
        tabs={[
          ...(canViewTab('programacion:pendientes')
            ? [{ id: 'pendientes' as const, label: 'Pendientes', icon: Calendar, count: programaciones.length }]
            : []),
          ...(canViewTab('programacion:historico')
            ? [{ id: 'historico' as const, label: 'Enviados', icon: Send, count: programacionesHistorico.length > 0 ? programacionesHistorico.length : undefined }]
            : []),
        ]}
        active={activeTab}
        onChange={setActiveTab}
      />

      {/* DataTable - Pendientes */}
      {activeTab === 'pendientes' && (
        <DataTable
          data={filteredData}
          columns={columns}
          stickyLeftColumns={6}
          loading={loading}
          error={error}
          searchPlaceholder="Buscar por patente, conductor..."
          emptyIcon={<Calendar size={48}
        />}
          emptyTitle="No hay programaciones"
          emptyDescription={canCreate ? "Crea una nueva programacion para comenzar" : "No tienes programaciones asignadas"}
          pageSize={100}
          pageSizeOptions={[10, 20, 50, 100]}
          headerAction={(
            <div style={{ display: 'flex', gap: '8px' }}>
              {selectorCapitan}
              <button
                className="btn-secondary"
                onClick={() => loadProgramaciones()}
                title="Recargar datos"
                disabled={loading}
              >
                <RefreshCw size={16} className={loading ? 'spin' : ''} />
              </button>
              <button className="btn-primary" onClick={handleCreate}>
                <Plus size={16} />
                Nueva Programación
              </button>
            </div>
          )}
        />
      )}

      {/* DataTable - Enviados */}
      {activeTab === 'historico' && (
        <DataTable
          data={enviadosFiltrados}
          columns={enviadosColumns}
          stickyLeftColumns={6}
          loading={loadingHistorico}
          searchPlaceholder="Buscar en enviados..."
          headerAction={selectorCapitan}
          emptyIcon={<Send size={48}
        />}
          emptyTitle="No hay programaciones enviadas"
          emptyDescription="Las programaciones enviadas a Entrega aparecerán aquí"
          pageSize={100}
          pageSizeOptions={[10, 20, 50, 100]}
        />
      )}

      {/* Wizard Modal para CREAR (nuevo diseño visual) */}
      {showCreateWizard && (
        <ProgramacionAssignmentWizardV2
          precarga={precargaPar}
          onClose={() => { setShowCreateWizard(false); setPrecargaPar(null) }}
          onSuccess={() => {
            loadProgramaciones()
            setShowCreateWizard(false)
            setPrecargaPar(null)
          }}
        />
      )}

      {/* Aviso previo: cuantos leads hay que convertir */}
      {avisoLeads && !conversionLead && (
        <AvisoLeadsPendientes
          pendientes={avisoLeads.pendientes}
          onCancelar={() => setAvisoLeads(null)}
          onElegir={(pendiente) => {
            // El aviso NO se limpia: queda debajo para que "Atrás" pueda
            // volver a el sin rearmar la lista.
            setConversionLead({ prog: avisoLeads.prog, ...pendiente })
          }}
        />
      )}

      {/* Conversion de un lead, disparada al enviar a entrega */}
      {conversionLead && (
        <ConvertirLeadModal
          leadId={conversionLead.leadId}
          turnoLabel={conversionLead.label}
          usuario={profile?.full_name || 'Sistema'}
          sedeFallbackId={conversionLead.prog.sede_id || sedeActualId || sedeUsuario?.id}
          onCancel={() => {
            setConversionLead(null)
            setAvisoLeads(null)
          }}
          onVolver={() => setConversionLead(null)}
          onConvertido={async (conductorId, nombreConductor, esFusion) => {
            const pendiente = conversionLead
            // Se desmontan los modales ANTES de cualquier Alerta: mientras estan
            // montados (z-index 10001) tapan a SweetAlert2 (1060) y el dialogo
            // queda invisible esperando un click imposible.
            setConversionLead(null)
            setAvisoLeads(null)
            try {
              // El nombre y el DNI se releen del CONDUCTOR, no se copian del
              // lead. Dos razones:
              //
              //  1. `conductores` guarda el nombre en MAYUSCULA (ver
              //     conversionLeadAConductor), asi que copiar el del lead
              //     dejaria la fila escrita distinto al resto de la tabla.
              //  2. En una FUSION el conductor ya existia: el nombre bueno es
              //     el suyo, no el que venia cargado en el lead.
              //
              // Si la lectura falla se usa el del lead en mayuscula, que es lo
              // mas parecido a lo correcto.
              let nombreFinal = (nombreConductor || '').toUpperCase()
              let dniFinal: string | null = null
              try {
                const { data: conductorDB } = await (supabase.from('conductores') as any)
                  .select('nombres, apellidos, numero_dni')
                  .eq('id', conductorId)
                  .single()
                if (conductorDB) {
                  const real = `${conductorDB.nombres || ''} ${conductorDB.apellidos || ''}`.trim()
                  if (real) nombreFinal = real
                  dniFinal = conductorDB.numero_dni || null
                }
              } catch {
                // se conserva el fallback
              }

              // Repuntar la programacion: el turno pasa a tener un conductor
              // real y deja de tener lead. Sin esto la columna "Tip. Persona"
              // seguiria diciendo Lead y el envio volveria a frenarse.
              const campos: Record<string, unknown> =
                pendiente.slot === 'diurno'
                  ? {
                      conductor_diurno_id: conductorId,
                      conductor_diurno_nombre: nombreFinal,
                      conductor_diurno_dni: dniFinal,
                      lead_diurno_id: null,
                    }
                  : pendiente.slot === 'nocturno'
                    ? {
                        conductor_nocturno_id: conductorId,
                        conductor_nocturno_nombre: nombreFinal,
                        conductor_nocturno_dni: dniFinal,
                        lead_nocturno_id: null,
                      }
                    : {
                        conductor_id: conductorId,
                        conductor_nombre: nombreFinal,
                        conductor_dni: dniFinal,
                        lead_cargo_id: null,
                      }

              const { error: errProg } = await (supabase.from('programaciones_onboarding') as any)
                .update(campos)
                .eq('id', pendiente.prog.id)
              if (errProg) throw errProg

              await loadProgramaciones()

              // Se relee la fila desde la BD: el `prog` que teniamos en memoria
              // todavia dice que el turno es un lead. Si quedan mas leads, el
              // propio handleEnviarAEntrega vuelve a abrir el modal.
              const { data: progActualizada } = await supabase
                .from('v_programaciones_onboarding')
                .select('*')
                .eq('id', pendiente.prog.id)
                .single()

              await Alerta.fire({
                icon: 'success',
                title: esFusion ? 'Fusionado con un conductor existente' : 'Convertido a conductor',
                text: esFusion
                  ? `Ya existía un conductor con ese documento: se completaron sus campos vacíos y el turno ${pendiente.label} apunta a él.`
                  : `${nombreFinal} ya es conductor y el turno ${pendiente.label} apunta a él.`,
                confirmButtonColor: '#16a34a',
              })

              const base = (progActualizada || pendiente.prog) as ProgramacionOnboardingCompleta
              const [conLeads] = await adjuntarLeadIds([base])
              handleEnviarAEntrega(conLeads)
            } catch (e) {
              Alerta.fire(
                'Conductor creado, pero no se actualizó la programación',
                e instanceof Error ? e.message : 'Reintentá el envío desde el tablero.',
                'warning'
              )
              loadProgramaciones()
            }
          }}
        />
      )}

      {/* Modal Edicion Rapida */}
      {showQuickEdit && editingProgramacion && (
        <div className="modal-overlay" onClick={handleCloseQuickEdit}>
          <div className="modal-content prog-modal-editar" onClick={e => e.stopPropagation()}>
            {/* Mismo marco que el resto de los modales (modal-*, src/styles/modules.css) */}
            <div className="modal-header prog-det-header">
              <h2>Editar programación</h2>
              <button className="modal-close" onClick={handleCloseQuickEdit} aria-label="Cerrar">
                <X size={18} />
              </button>
              <div className="prog-det-cabecera">
                <div className="prog-det-auto">
                  <span className="prog-det-modelo">
                    Capitán: {primerNombre(capitanDe(editingProgramacion)) || '-'}
                  </span>
                </div>
                <div className="prog-det-badges">
                  <span className={`prog-estado-badge ${editingProgramacion.estado}`}>
                    {PROGRAMACION_ESTADO_LABELS[editingProgramacion.estado] || editingProgramacion.estado}
                  </span>
                  <span className={`prog-modalidad-badge ${editingProgramacion.modalidad?.toLowerCase()}`}>
                    {editingProgramacion.modalidad === 'turno' ? 'Turno' : 'A Cargo'}
                  </span>
                </div>
              </div>
            </div>
            <div className="modal-body">
              {esRecuperoProg(editingProgramacion) ? (
                <div className="prog-modal-section">
                  <h3><Car size={16} /> Vehiculo</h3>
                  <p style={{ margin: 0, fontSize: '13px' }}>
                    <strong>{editingProgramacion.vehiculo_entregar_patente || editingProgramacion.vehiculo_entregar_patente_sistema || '-'}</strong>
                    {' '}{editingProgramacion.vehiculo_entregar_modelo || ''}
                  </p>
                  <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-secondary)' }}>
                    En un recupero el vehículo y sus conductores no se cambian: si es otro auto, borrá esta programación y creá una nueva.
                  </p>
                </div>
              ) : (
              /* Vehiculo - Editable con busqueda */
              <div className="prog-modal-section">
                <h3><Car size={16} /> Vehiculo</h3>
                <div className="prog-searchable-select">
                  <input
                    type="text"
                    value={selectedVehiculo ? `${selectedVehiculo.patente} - ${selectedVehiculo.marca} ${selectedVehiculo.modelo}` : vehiculoSearch}
                    onChange={(e) => {
                      setVehiculoSearch(e.target.value)
                      setQuickEditData(prev => ({ ...prev, vehiculo_id: undefined }))
                    }}
                    onFocus={() => setShowVehiculoDropdown(true)}
                    onBlur={() => setTimeout(() => setShowVehiculoDropdown(false), 200)}
                    placeholder={loadingVehiculos ? 'Cargando vehiculos...' : 'Buscar por patente, marca o modelo...'}
                    className="form-input"
                    disabled={loadingVehiculos}
                  />
                  {showVehiculoDropdown && !loadingVehiculos && (
                    <div className="prog-searchable-dropdown">
                      {filteredVehiculos.length > 0 ? (
                        filteredVehiculos.map(v => (
                          <div
                            key={v.id}
                            className={`prog-searchable-option ${quickEditData.vehiculo_id === v.id ? 'selected' : ''}`}
                            onClick={() => {
                              setQuickEditData(prev => ({ ...prev, vehiculo_id: v.id }))
                              setVehiculoSearch('')
                              setShowVehiculoDropdown(false)
                            }}
                          >
                            <strong>{v.patente}</strong> - {v.marca} {v.modelo}
                          </div>
                        ))
                      ) : (
                        <div className="prog-searchable-no-results">
                          {vehiculoSearch ? 'No se encontraron vehiculos' : 'Escribe para buscar...'}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
              )}

              {/* Fecha y Hora */}
              <div className="prog-modal-section">
                <h3><Calendar size={16} /> Cita</h3>
                <div className="prog-modal-grid">
                  <div>
                    <label>Fecha *</label>
                    <input
                      type="date"
                      value={quickEditData.fecha_cita || ''}
                      onChange={e => setQuickEditData(prev => ({ ...prev, fecha_cita: e.target.value }))}
                      className="form-input"
                    />
                  </div>
                  <div>
                    <label>Hora *</label>
                    <input
                      type="time"
                      value={quickEditData.hora_cita || ''}
                      onChange={e => setQuickEditData(prev => ({ ...prev, hora_cita: e.target.value }))}
                      className="form-input"
                    />
                  </div>
                </div>
              </div>

              {esRecuperoProg(editingProgramacion) && (
                <div className="prog-modal-section">
                  <h3><MapPin size={16} /> Dónde está el vehículo *</h3>
                  <AddressAutocomplete
                    value={ubicacionRecuperoEdicion.direccion}
                    lat={ubicacionRecuperoEdicion.lat}
                    lng={ubicacionRecuperoEdicion.lng}
                    onChange={(direccion, lat, lng) => setUbicacionRecuperoEdicion({ direccion, lat: lat ?? null, lng: lng ?? null })}
                    placeholder="Buscar dirección o marcar en el mapa..."
                  />
                </div>
              )}

              {/* Campos segun modalidad */}
              {esRecuperoProg(editingProgramacion) ? null : editingProgramacion.modalidad === 'turno' ? (
                <>
                  {/* Conductor Diurno */}
                  <div className="prog-modal-section prog-edit-turno diurno">
                    <h3><Sun size={16} /> Conductor diurno</h3>
                    {/* Selector de conductor / lead diurno */}
                    <div style={{ marginBottom: '12px' }}>
                      {renderEncabezadoPersona('diurno')}
                      {tipoPersonaEdicion.diurno === 'lead' ? renderBuscadorLead('diurno') : (
                      <div className="prog-searchable-select">
                        <input
                          type="text"
                          value={selectedConductorDiurno ? selectedConductorDiurno.nombre : conductorDiurnoSearch}
                          onChange={(e) => {
                            setConductorDiurnoSearch(e.target.value)
                            limpiarSlotEdicion('diurno')
                          }}
                          onFocus={() => setShowConductorDiurnoDropdown(true)}
                          onBlur={() => setTimeout(() => setShowConductorDiurnoDropdown(false), 200)}
                          placeholder={placeholderConductorEdicion('diurno')}
                          className="form-input"
                          disabled={loadingConductores}
                        />
                        {showConductorDiurnoDropdown && !loadingConductores && (
                          <div className="prog-searchable-dropdown">
                            {filteredConductoresDiurno.length > 0 ? (
                              filteredConductoresDiurno.slice(0, 50).map(c => (
                                <div
                                  key={c.id}
                                  className={`prog-searchable-option ${quickEditData.conductor_diurno_id === c.id ? 'selected' : ''}`}
                                  onClick={() => {
                                    // Un conductor reemplaza al lead que hubiera en el turno;
                                    // el tipo de candidato 'lead' deja de valer.
                                    setQuickEditData(prev => ({
                                      ...prev,
                                      conductor_diurno_id: c.id,
                                      conductor_diurno_nombre: c.nombre,
                                      conductor_diurno_dni: c.dni,
                                      lead_diurno_id: null,
                                      ...(prev.lead_diurno_id || prev.tipo_candidato_diurno === ('lead' as any) ? { tipo_candidato_diurno: '' as any } : {}),
                                      ...resetDistanciaSiCambiaPersona(prev, 'diurno', c.id, ''),
                                    }))
                                    setConductorDiurnoSearch('')
                                    setShowConductorDiurnoDropdown(false)
                                  }}
                                >
                                  <strong>{c.nombre}</strong> {c.dni && <span style={{ color: 'var(--text-tertiary)' }}>- DNI: {c.dni}</span>}
                                </div>
                              ))
                            ) : (
                              <div className="prog-searchable-no-results">
                                {conductorDiurnoSearch ? 'No se encontraron conductores' : 'Escribe para buscar...'}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                      )}
                    </div>
                    <div className="prog-modal-grid">
                      <div>
                        <label>Tipo Candidato *</label>
                        <select
                          value={quickEditData.lead_diurno_id ? 'lead' : (quickEditData.tipo_candidato_diurno || '')}
                          onChange={e => setQuickEditData(prev => ({ ...prev, tipo_candidato_diurno: e.target.value as any }))}
                          className="form-input"
                          disabled={!!quickEditData.lead_diurno_id}
                        >
                          <option value="">Seleccionar...</option>
                          {quickEditData.lead_diurno_id && <option value="lead">Lead</option>}
                          <option value="nuevo">Nuevo</option>
                          <option value="antiguo">Antiguo</option>
                          <option value="reingreso">Reingreso</option>
                        </select>
                      </div>
                      <div>
                        <label>Tipo Asignación *</label>
                        <select
                          value={quickEditData.tipo_asignacion_diurno || 'entrega_auto'}
                          onChange={e => {
                            const val = e.target.value as any
                            setQuickEditData(prev => ({ ...prev, tipo_asignacion_diurno: val, ...(val === 'devolucion_vehiculo' ? { documento_diurno: 'na' } : {}) }))
                          }}
                          className="form-input"
                        >
                          <option value="entrega_auto">Entrega de auto</option>
                          <option value="asignacion_companero">Asignación compañero</option>
                          <option value="cambio_auto">Cambio de auto</option>
                          <option value="cambio_turno">Cambio de turno</option>
                          <option value="actualizacion_carta_oferta">Actualización carta oferta</option>
                          <option value="devolucion_vehiculo">Devolución vehículo</option>
                          {editingProgramacion?.tipo_asignacion === 'recupero_vehiculo' && (
                            <option value="recupero_vehiculo">Recupero vehículo</option>
                          )}
                        </select>
                      </div>
                      <div>
                        <label>Documento *</label>
                        <select
                          value={documentoSegunTarifa(quickEditData.documento_diurno || '', quickEditData.tipo_tarifa_diurno)}
                          onChange={e => setQuickEditData(prev => ({ ...prev, documento_diurno: e.target.value as any }))}
                          className="form-input"
                        >
                          <option value="">Seleccionar...</option>
                          <option value="contrato">Carta Oferta</option>
                          <option value="carta_oferta">Carta Oferta</option>
                          {permiteAnexo(quickEditData.tipo_tarifa_diurno) && <option value="anexo">Anexo</option>}
                          <option value="na">N/A</option>
                        </select>
                      </div>
                      <div>
                        <label>Zona *</label>
                        <input
                          type="text"
                          value={quickEditData.zona_diurno || ''}
                          onChange={e => setQuickEditData(prev => ({ ...prev, zona_diurno: e.target.value }))}
                          className="form-input"
                          placeholder="Ej: Norte, Sur, CABA..."
                        />
                      </div>
                      <div>
                        <label>Distancia (min)</label>
                        <input
                          type="number"
                          value={quickEditData.distancia_diurno || ''}
                          onChange={e => setQuickEditData(prev => ({ ...prev, distancia_diurno: e.target.value ? parseInt(e.target.value) : undefined }))}
                          className="form-input"
                          placeholder="Minutos"
                        />
                      </div>
                      <div>
                        <label>Tarifa *</label>
                        <select
                          value={quickEditData.tipo_tarifa_diurno || 'antigua'}
                          onChange={e => setQuickEditData(prev => ({ ...prev, tipo_tarifa_diurno: e.target.value as TipoTarifa, documento_diurno: documentoSegunTarifa(prev.documento_diurno, e.target.value) }))}
                          className="form-input"
                          title="Esquema de precios del alquiler para este conductor"
                        >
                          <option value="antigua">{getEtiquetaTarifa(conceptosTarifa, 'diurno', gncVehiculoEdicion, 'antigua')}</option>
                          <option value="nueva">{getEtiquetaTarifa(conceptosTarifa, 'diurno', gncVehiculoEdicion, 'nueva')}</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Conductor Nocturno */}
                  <div className="prog-modal-section prog-edit-turno nocturno">
                    <h3><Moon size={16} /> Conductor nocturno</h3>
                    {/* Selector de conductor / lead nocturno */}
                    <div style={{ marginBottom: '12px' }}>
                      {renderEncabezadoPersona('nocturno')}
                      {tipoPersonaEdicion.nocturno === 'lead' ? renderBuscadorLead('nocturno') : (
                      <div className="prog-searchable-select">
                        <input
                          type="text"
                          value={selectedConductorNocturno ? selectedConductorNocturno.nombre : conductorNocturnoSearch}
                          onChange={(e) => {
                            setConductorNocturnoSearch(e.target.value)
                            limpiarSlotEdicion('nocturno')
                          }}
                          onFocus={() => setShowConductorNocturnoDropdown(true)}
                          onBlur={() => setTimeout(() => setShowConductorNocturnoDropdown(false), 200)}
                          placeholder={placeholderConductorEdicion('nocturno')}
                          className="form-input"
                          disabled={loadingConductores}
                        />
                        {showConductorNocturnoDropdown && !loadingConductores && (
                          <div className="prog-searchable-dropdown">
                            {filteredConductoresNocturno.length > 0 ? (
                              filteredConductoresNocturno.slice(0, 50).map(c => (
                                <div
                                  key={c.id}
                                  className={`prog-searchable-option ${quickEditData.conductor_nocturno_id === c.id ? 'selected' : ''}`}
                                  onClick={() => {
                                    setQuickEditData(prev => ({
                                      ...prev,
                                      conductor_nocturno_id: c.id,
                                      conductor_nocturno_nombre: c.nombre,
                                      conductor_nocturno_dni: c.dni,
                                      lead_nocturno_id: null,
                                      ...(prev.lead_nocturno_id || prev.tipo_candidato_nocturno === ('lead' as any) ? { tipo_candidato_nocturno: '' as any } : {}),
                                      ...resetDistanciaSiCambiaPersona(prev, 'nocturno', c.id, ''),
                                    }))
                                    setConductorNocturnoSearch('')
                                    setShowConductorNocturnoDropdown(false)
                                  }}
                                >
                                  <strong>{c.nombre}</strong> {c.dni && <span style={{ color: 'var(--text-tertiary)' }}>- DNI: {c.dni}</span>}
                                </div>
                              ))
                            ) : (
                              <div className="prog-searchable-no-results">
                                {conductorNocturnoSearch ? 'No se encontraron conductores' : 'Escribe para buscar...'}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                      )}
                    </div>
                    <div className="prog-modal-grid">
                      <div>
                        <label>Tipo Candidato *</label>
                        <select
                          value={quickEditData.lead_nocturno_id ? 'lead' : (quickEditData.tipo_candidato_nocturno || '')}
                          onChange={e => setQuickEditData(prev => ({ ...prev, tipo_candidato_nocturno: e.target.value as any }))}
                          className="form-input"
                          disabled={!!quickEditData.lead_nocturno_id}
                        >
                          <option value="">Seleccionar...</option>
                          {quickEditData.lead_nocturno_id && <option value="lead">Lead</option>}
                          <option value="nuevo">Nuevo</option>
                          <option value="antiguo">Antiguo</option>
                          <option value="reingreso">Reingreso</option>
                        </select>
                      </div>
                      <div>
                        <label>Tipo Asignación *</label>
                        <select
                          value={quickEditData.tipo_asignacion_nocturno || 'entrega_auto'}
                          onChange={e => {
                            const val = e.target.value as any
                            setQuickEditData(prev => ({ ...prev, tipo_asignacion_nocturno: val, ...(val === 'devolucion_vehiculo' ? { documento_nocturno: 'na' } : {}) }))
                          }}
                          className="form-input"
                        >
                          <option value="entrega_auto">Entrega de auto</option>
                          <option value="asignacion_companero">Asignación compañero</option>
                          <option value="cambio_auto">Cambio de auto</option>
                          <option value="cambio_turno">Cambio de turno</option>
                          <option value="actualizacion_carta_oferta">Actualización carta oferta</option>
                          <option value="devolucion_vehiculo">Devolución vehículo</option>
                          {editingProgramacion?.tipo_asignacion === 'recupero_vehiculo' && (
                            <option value="recupero_vehiculo">Recupero vehículo</option>
                          )}
                        </select>
                      </div>
                      <div>
                        <label>Documento *</label>
                        <select
                          value={documentoSegunTarifa(quickEditData.documento_nocturno || '', quickEditData.tipo_tarifa_nocturno)}
                          onChange={e => setQuickEditData(prev => ({ ...prev, documento_nocturno: e.target.value as any }))}
                          className="form-input"
                        >
                          <option value="">Seleccionar...</option>
                          <option value="contrato">Carta Oferta</option>
                          <option value="carta_oferta">Carta Oferta</option>
                          {permiteAnexo(quickEditData.tipo_tarifa_nocturno) && <option value="anexo">Anexo</option>}
                          <option value="na">N/A</option>
                        </select>
                      </div>
                      <div>
                        <label>Zona *</label>
                        <input
                          type="text"
                          value={quickEditData.zona_nocturno || ''}
                          onChange={e => setQuickEditData(prev => ({ ...prev, zona_nocturno: e.target.value }))}
                          className="form-input"
                          placeholder="Ej: Norte, Sur, CABA..."
                        />
                      </div>
                      <div>
                        <label>Distancia (min)</label>
                        <input
                          type="number"
                          value={quickEditData.distancia_nocturno || ''}
                          onChange={e => setQuickEditData(prev => ({ ...prev, distancia_nocturno: e.target.value ? parseInt(e.target.value) : undefined }))}
                          className="form-input"
                          placeholder="Minutos"
                          />
                        </div>
                      <div>
                        <label>Tarifa *</label>
                        <select
                          value={quickEditData.tipo_tarifa_nocturno || 'antigua'}
                          onChange={e => setQuickEditData(prev => ({ ...prev, tipo_tarifa_nocturno: e.target.value as TipoTarifa, documento_nocturno: documentoSegunTarifa(prev.documento_nocturno, e.target.value) }))}
                          className="form-input"
                          title="Esquema de precios del alquiler para este conductor"
                        >
                          <option value="antigua">{getEtiquetaTarifa(conceptosTarifa, 'nocturno', gncVehiculoEdicion, 'antigua')}</option>
                          <option value="nueva">{getEtiquetaTarifa(conceptosTarifa, 'nocturno', gncVehiculoEdicion, 'nueva')}</option>
                        </select>
                      </div>
                      </div>
                    </div>
                </>
              ) : (
                /* A Cargo - campos legacy */
                <div className="prog-modal-section prog-edit-turno">
                  <h3><User size={16} /> Conductor</h3>
                  {/* Selector de conductor / lead */}
                  <div style={{ marginBottom: '12px' }}>
                    {renderEncabezadoPersona('cargo')}
                    {tipoPersonaEdicion.cargo === 'lead' ? renderBuscadorLead('cargo') : (
                    <div className="prog-searchable-select">
                      <input
                        type="text"
                        value={selectedConductor ? selectedConductor.nombre : conductorSearch}
                        onChange={(e) => {
                          setConductorSearch(e.target.value)
                          limpiarSlotEdicion('cargo')
                        }}
                        onFocus={() => setShowConductorDropdown(true)}
                        onBlur={() => setTimeout(() => setShowConductorDropdown(false), 200)}
                        placeholder={placeholderConductorEdicion('cargo')}
                        className="form-input"
                        disabled={loadingConductores}
                      />
                      {showConductorDropdown && !loadingConductores && (
                        <div className="prog-searchable-dropdown">
                          {filteredConductores.length > 0 ? (
                            filteredConductores.slice(0, 50).map(c => (
                              <div
                                key={c.id}
                                className={`prog-searchable-option ${quickEditData.conductor_id === c.id ? 'selected' : ''}`}
                                onClick={() => {
                                  setQuickEditData(prev => ({
                                    ...prev,
                                    conductor_id: c.id,
                                    conductor_nombre: c.nombre,
                                    conductor_dni: c.dni,
                                    lead_cargo_id: null,
                                    ...(prev.lead_cargo_id || prev.tipo_candidato === ('lead' as any) ? { tipo_candidato: '' as any } : {}),
                                  }))
                                  setConductorSearch('')
                                  setShowConductorDropdown(false)
                                }}
                              >
                                <strong>{c.nombre}</strong> {c.dni && <span style={{ color: 'var(--text-tertiary)' }}>- DNI: {c.dni}</span>}
                              </div>
                            ))
                          ) : (
                            <div className="prog-searchable-no-results">
                              {conductorSearch ? 'No se encontraron conductores' : 'Escribe para buscar...'}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    )}
                  </div>
                  <div className="prog-modal-grid">
                    <div>
                      <label>Tipo Candidato *</label>
                      <select
                        value={quickEditData.lead_cargo_id ? 'lead' : (quickEditData.tipo_candidato || '')}
                        onChange={e => setQuickEditData(prev => ({ ...prev, tipo_candidato: e.target.value as any }))}
                        className="form-input"
                        disabled={!!quickEditData.lead_cargo_id}
                      >
                        <option value="">Seleccionar...</option>
                        {quickEditData.lead_cargo_id && <option value="lead">Lead</option>}
                        <option value="nuevo">Nuevo</option>
                        <option value="antiguo">Antiguo</option>
                        <option value="reingreso">Reingreso</option>
                      </select>
                    </div>
                    <div>
                      <label>Documento *</label>
                      <select
                        value={documentoSegunTarifa(quickEditData.tipo_documento || '', quickEditData.tipo_tarifa)}
                        onChange={e => setQuickEditData(prev => ({ ...prev, tipo_documento: e.target.value as any }))}
                        className="form-input"
                      >
                        <option value="">Seleccionar...</option>
                        <option value="contrato">Carta Oferta</option>
                        <option value="carta_oferta">Carta Oferta</option>
                        {permiteAnexo(quickEditData.tipo_tarifa) && <option value="anexo">Anexo</option>}
                        <option value="na">N/A</option>
                      </select>
                    </div>
                    <div>
                      <label>Zona *</label>
                      <input
                        type="text"
                        value={quickEditData.zona || ''}
                        onChange={e => setQuickEditData(prev => ({ ...prev, zona: e.target.value as any }))}
                        className="form-input"
                        placeholder="Ej: Norte, Sur, CABA..."
                      />
                    </div>
                    <div>
                      <label>Distancia (min)</label>
                      <input
                        type="number"
                        value={quickEditData.distancia_minutos || ''}
                        onChange={e => setQuickEditData(prev => ({ ...prev, distancia_minutos: e.target.value ? parseInt(e.target.value) : undefined }))}
                        className="form-input"
                        placeholder="Minutos"
                      />
                    </div>
                    <div>
                      <label>Tarifa *</label>
                      <select
                        value={quickEditData.tipo_tarifa || 'antigua'}
                        onChange={e => setQuickEditData(prev => ({ ...prev, tipo_tarifa: e.target.value as TipoTarifa, tipo_documento: documentoSegunTarifa(prev.tipo_documento, e.target.value) }))}
                        className="form-input"
                        title="Esquema de precios del alquiler para este conductor"
                      >
                        <option value="antigua">{getEtiquetaTarifa(conceptosTarifa, 'cargo', gncVehiculoEdicion, 'antigua')}</option>
                        <option value="nueva">{getEtiquetaTarifa(conceptosTarifa, 'cargo', gncVehiculoEdicion, 'nueva')}</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* Observaciones */}
              <div className="prog-modal-section" style={{ marginTop: '12px' }}>
                <h3><FileText size={16} /> Observaciones</h3>
                <textarea
                  value={quickEditData.observaciones || ''}
                  onChange={e => setQuickEditData(prev => ({ ...prev, observaciones: e.target.value }))}
                  className="form-input"
                  rows={3}
                  placeholder="Notas adicionales..."
                  style={{ width: '100%', resize: 'vertical' }}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button
                className="btn-secondary"
                onClick={handleCloseQuickEdit}
              >
                Cancelar
              </button>
              <button
                className="btn-primary"
                onClick={handleSaveQuickEdit}
                disabled={savingQuickEdit}
              >
                {savingQuickEdit ? 'Guardando...' : 'Guardar cambios'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Preview Modal */}
      {previewProgramacion && (
        <div className="modal-overlay" onClick={handleClosePreview}>
          <div className="modal-content prog-modal-detalle" onClick={e => e.stopPropagation()}>
            {/* Mismo marco que el resto de los modales (modal-*, src/styles/modules.css):
                título centrado, cerrar arriba a la derecha y un resumen con auto, estado,
                modalidad y quién la programó. */}
            <div className="modal-header prog-det-header">
              <h2>Detalle de programación</h2>
              <button className="modal-close" onClick={handleClosePreview} aria-label="Cerrar">
                <X size={18} />
              </button>
              <div className="prog-det-cabecera">
                <div className="prog-det-auto">
                  <PatenteBadge patente={previewProgramacion.vehiculo_entregar_patente || previewProgramacion.vehiculo_entregar_patente_sistema} />
                  <span className="prog-det-modelo">
                    {previewProgramacion.vehiculo_entregar_modelo || previewProgramacion.vehiculo_entregar_modelo_sistema || ''}
                  </span>
                </div>
                <div className="prog-det-badges">
                  <span className={`prog-estado-badge ${previewProgramacion.estado}`}>
                    {PROGRAMACION_ESTADO_LABELS[previewProgramacion.estado] || previewProgramacion.estado}
                  </span>
                  <span className={`prog-modalidad-badge ${previewProgramacion.modalidad?.toLowerCase()}`}>
                    {previewProgramacion.modalidad === 'turno' ? 'Turno' : 'A Cargo'}
                  </span>
                </div>
              </div>
            </div>
            <div className="modal-body">
              {/* Vehiculo: el auto ya va en la cabecera; acá solo el cambio de vehículo */}
              {(previewProgramacion as any).cambio_vehiculo && (previewProgramacion as any).vehiculo_cambio_patente && (
              <div className="prog-modal-section">
                <h3><Car size={16} /> Cambio de vehículo</h3>
                {(previewProgramacion as any).cambio_vehiculo && (previewProgramacion as any).vehiculo_cambio_patente ? (
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 0' }}>
                      <div style={{ flex: 1, padding: '10px 14px', background: 'rgba(251, 191, 36, 0.15)', borderRadius: 'var(--radius-md)', border: '1px solid rgba(251, 191, 36, 0.3)' }}>
                        <label style={{ fontSize: '10px', color: 'var(--text-secondary)', fontWeight: '600', display: 'block', marginBottom: '2px' }}>VEHÍCULO ANTERIOR</label>
                        <p style={{ margin: 0 }}><PatenteBadge patente={(previewProgramacion as any).vehiculo_cambio_patente} /></p>
                        <p style={{ margin: '2px 0 0', fontSize: '11px', color: 'var(--text-tertiary)' }}>{(previewProgramacion as any).vehiculo_cambio_modelo || ''}</p>
                      </div>
                      <ArrowLeftRight size={20} style={{ color: 'var(--text-tertiary)', flexShrink: 0 }} />
                      <div style={{ flex: 1, padding: '10px 14px', background: 'rgba(16, 185, 129, 0.15)', borderRadius: 'var(--radius-md)', border: '1px solid rgba(16, 185, 129, 0.3)' }}>
                        <label style={{ fontSize: '10px', color: 'var(--text-secondary)', fontWeight: '600', display: 'block', marginBottom: '2px' }}>VEHÍCULO NUEVO</label>
                        <p style={{ margin: 0 }}><PatenteBadge patente={previewProgramacion.vehiculo_entregar_patente || previewProgramacion.vehiculo_entregar_patente_sistema} /></p>
                        <p style={{ margin: '2px 0 0', fontSize: '11px', color: 'var(--text-tertiary)' }}>{previewProgramacion.vehiculo_entregar_modelo || previewProgramacion.vehiculo_entregar_modelo_sistema || ''}</p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="prog-modal-grid">
                    <div>
                      <label>Patente</label>
                      <p><PatenteBadge patente={previewProgramacion.vehiculo_entregar_patente || previewProgramacion.vehiculo_entregar_patente_sistema} /></p>
                    </div>
                    <div>
                      <label>Modelo</label>
                      <p>{previewProgramacion.vehiculo_entregar_modelo || previewProgramacion.vehiculo_entregar_modelo_sistema || '-'}</p>
                    </div>
                  </div>
                )}
              </div>
              )}

              {/* Conductores */}
              <div className="prog-modal-section">
                <h3><User size={16} /> {previewProgramacion.modalidad === 'turno' ? 'Conductores' : 'Conductor'}</h3>
                {previewProgramacion.modalidad === 'turno' ? (
                  <>
                    <div className="prog-modal-grid">
                      <div>
                        <label>Conductor Diurno</label>
                        <p>
                          {previewProgramacion.conductor_diurno_nombre || 'Sin asignar'}
                          {previewProgramacion.conductor_diurno_id && conductoresBajaIds.has(previewProgramacion.conductor_diurno_id) && (
                            <span style={{ marginLeft: 8, padding: '2px 8px', fontSize: '11px', fontWeight: 600, color: '#fff', background: '#DC2626', borderRadius: 'var(--radius-lg)' }}>De baja</span>
                          )}
                        </p>
                      </div>
                      {previewProgramacion.conductor_diurno_dni && (
                        <div>
                          <label>DNI Diurno</label>
                          <p>{previewProgramacion.conductor_diurno_dni}</p>
                        </div>
                      )}
                    </div>
                    <div className="prog-modal-grid" style={{ marginTop: 8 }}>
                      <div>
                        <label>Conductor Nocturno</label>
                        <p>
                          {previewProgramacion.conductor_nocturno_nombre || 'Sin asignar'}
                          {previewProgramacion.conductor_nocturno_id && conductoresBajaIds.has(previewProgramacion.conductor_nocturno_id) && (
                            <span style={{ marginLeft: 8, padding: '2px 8px', fontSize: '11px', fontWeight: 600, color: '#fff', background: '#DC2626', borderRadius: 'var(--radius-lg)' }}>De baja</span>
                          )}
                        </p>
                      </div>
                      {previewProgramacion.conductor_nocturno_dni && (
                        <div>
                          <label>DNI Nocturno</label>
                          <p>{previewProgramacion.conductor_nocturno_dni}</p>
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="prog-modal-grid">
                    <div>
                      <label>Nombre</label>
                      <p>
                        {previewProgramacion.conductor_display || previewProgramacion.conductor_nombre || '-'}
                        {previewProgramacion.conductor_id && conductoresBajaIds.has(previewProgramacion.conductor_id) && (
                          <span style={{ marginLeft: 8, padding: '2px 8px', fontSize: '11px', fontWeight: 600, color: '#fff', background: '#DC2626', borderRadius: 'var(--radius-lg)' }}>De baja</span>
                        )}
                      </p>
                    </div>
                    {previewProgramacion.conductor_dni && (
                      <div>
                        <label>DNI</label>
                        <p>{previewProgramacion.conductor_dni}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Tipo y Modalidad */}
              <div className="prog-modal-section">
                <h3><FileText size={16} /> Asignacion</h3>
                <div className="prog-modal-grid">
                  <div>
                    <label>Tipo</label>
                    <p>{TIPO_ASIGNACION_LABELS[previewProgramacion.tipo_asignacion || ''] || '-'}</p>
                  </div>
                  <div>
                    <label>Modalidad</label>
                    <p>{previewProgramacion.modalidad === 'turno' ? 'Turno' : 'A Cargo'}</p>
                  </div>
                  {esRecuperoProg(previewProgramacion) ? null : previewProgramacion.modalidad === 'turno' ? (
                    <>
                      <div>
                        <label>Tarifa Diurno</label>
                        <p>{textoTarifa(previewProgramacion.tipo_tarifa_diurno || previewProgramacion.tipo_tarifa)}</p>
                      </div>
                      <div>
                        <label>Tarifa Nocturno</label>
                        <p>{textoTarifa(previewProgramacion.tipo_tarifa_nocturno || previewProgramacion.tipo_tarifa)}</p>
                      </div>
                    </>
                  ) : (
                    <div>
                      <label>Tarifa</label>
                      <p>{textoTarifa(previewProgramacion.tipo_tarifa)}</p>
                    </div>
                  )}
                  {previewProgramacion.turno && (
                    <div>
                      <label>Turno</label>
                      <p>{previewProgramacion.turno === 'diurno' ? 'Diurno' : 'Nocturno'}</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Cita */}
              <div className="prog-modal-section">
                <h3><Calendar size={16} /> Cita</h3>
                <div className="prog-modal-grid">
                  <div>
                    <label>Fecha</label>
                    <p>{previewProgramacion.fecha_cita ? formatFecha(previewProgramacion.fecha_cita) : '-'}</p>
                  </div>
                  <div>
                    <label>Hora</label>
                    <p>{previewProgramacion.hora_cita?.substring(0, 5) || '-'}</p>
                  </div>
                  {previewProgramacion.zona && (
                    <div>
                      <label>Zona</label>
                      <p>{previewProgramacion.zona}</p>
                    </div>
                  )}
                  <div>
                    <label>Capitán</label>
                    <p title={tituloCapitan(previewProgramacion)}>
                      {primerNombre(capitanDe(previewProgramacion)) || '-'}
                    </p>
                  </div>
                  {esRecuperoProg(previewProgramacion) && (
                    <div>
                      <label>Programado por</label>
                      <p>{previewProgramacion.created_by_name || '-'}</p>
                    </div>
                  )}
                  <div>
                    <label>Programada el</label>
                    <p>{previewProgramacion.created_at ? formatFecha(previewProgramacion.created_at) : '-'}</p>
                  </div>
                </div>
                {previewProgramacion.asignacion_id && (
                  <p className="prog-asignacion-info">
                    <CheckCircle size={14} />
                    Asignacion creada: <strong>{previewProgramacion.asignacion_codigo}</strong>
                  </p>
                )}
              </div>

              {/* Observaciones */}
              {previewProgramacion.observaciones && (
                <div className="prog-modal-section">
                  <h3>Observaciones</h3>
                  <p className="prog-observaciones">{previewProgramacion.observaciones}</p>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={handleClosePreview}>
                Cerrar
              </button>
              {!previewProgramacion.asignacion_id && canEdit && (
                <>
                  <button
                    className="btn-secondary"
                    onClick={handlePreviewEdit}
                    style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                  >
                    <Edit2 size={16} />
                    Editar
                  </button>
                  <button
                    className="btn-primary"
                    onClick={handlePreviewEnviar}
                    disabled={!!(previewProgramacion.asignacion_id || previewProgramacion.fecha_asignacion_creada)}
                    title={(previewProgramacion.asignacion_id || previewProgramacion.fecha_asignacion_creada) ? 'Ya enviado' : 'Enviar a Entrega'}
                    style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                  >
                    <Send size={16} />
                    {(previewProgramacion.asignacion_id || previewProgramacion.fecha_asignacion_creada) ? 'Ya Enviado' : 'Enviar a Entrega'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Copiar Mensaje */}
      {showMensajeModal && mensajeModalProg && (
        <div className="prog-modal-overlay" onClick={handleCloseMensaje}>
          <div className="prog-modal" onClick={e => e.stopPropagation()}>
            <div className="prog-modal-header">
              <h2>Mensaje de Agenda</h2>
              <button onClick={handleCloseMensaje}>
                <XCircle size={20} />
              </button>
            </div>
            <div className="prog-modal-body">
              <div className="prog-modal-info">
                {mensajeModalProg.modalidad === 'turno' ? (
                  <>
                    <p><strong>Conductor Diurno:</strong> {mensajeModalProg.conductor_diurno_nombre || 'Sin asignar'}</p>
                    <p><strong>Conductor Nocturno:</strong> {mensajeModalProg.conductor_nocturno_nombre || 'Sin asignar'}</p>
                  </>
                ) : (
                  <p><strong>Conductor:</strong> {mensajeModalProg.conductor_display || mensajeModalProg.conductor_nombre || 'Sin asignar'}</p>
                )}
                <p><strong>Modalidad:</strong> {mensajeModalProg.modalidad === 'turno' ? 'Turno' : 'A Cargo'}</p>
              </div>
              <div className="prog-mensaje-preview">
                <pre>{generarMensajeAgenda(mensajeModalProg)}</pre>
              </div>
            </div>
            <div className="prog-modal-footer">
              <button className="btn-secondary" onClick={handleCloseMensaje}>
                Cerrar
              </button>
              <button className="btn-primary" onClick={handleCopiarAlPortapapeles}>
                <Copy size={16} />
                Copiar Mensaje
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
