// Tipos para el módulo de Onboarding (Kanban de Programaciones)

// Estados del Kanban
export type EstadoKanban = 'por_agendar' | 'agendado' | 'en_curso' | 'completado' | 'cancelado'

// Tipos de asignación
export type TipoAsignacion =
  | 'entrega_auto'
  | 'asignacion_companero'
  | 'cambio_auto'
  | 'asignacion_auto_cargo'
  | 'entrega_auto_cargo'
  | 'cambio_turno'
  | 'devolucion_vehiculo'
  // Toshify va a buscar el auto (conductor en malos términos): sql/recuperos_vehiculos.sql
  | 'recupero_vehiculo'
  // Conductor con asignación en tarifa antigua que pasa a la tarifa nueva: firma carta oferta.
  | 'actualizacion_carta_oferta'

// Tipos de candidato
export type TipoCandidato = 'nuevo' | 'antiguo' | 'reingreso'

/**
 * Tipos de candidato del modulo de programaciones v2, que agrega 'lead'.
 *
 * Se deja aparte de `TipoCandidato` A PROPOSITO: el wizard v1 tiene funciones
 * con switch exhaustivo sobre los tres valores historicos, y ampliar el tipo
 * compartido lo romperia. El v1 nunca ofrece 'lead' en sus selects, asi que
 * ninguna programacion suya puede tener ese valor.
 */
export type TipoCandidatoV2 = TipoCandidato | 'lead'

// Tarifa de cobro del alquiler: decision comercial por programacion,
// independiente del tipo de candidato. Default 'antigua' en toda la BD.
export type TipoTarifa = 'antigua' | 'nueva'

// Turnos
export type TurnoOnboarding = 'diurno' | 'nocturno'

// Modalidad
export type ModalidadOnboarding = 'turno' | 'a_cargo' | 'CAMBIO_VEHICULO'

// Zonas
export type ZonaOnboarding = 'norte' | 'sur' | 'caba' | 'oeste'

// Confirmación asistencia
export type ConfirmacionAsistencia = 'confirmo' | 'no_confirmo' | 'reprogramar' | 'sin_confirmar'

// Estado de la cuenta Cabify / DiDi de la persona (ver src/modules/leads/cuentasApps.ts).
// 'listo_cabify', 'asignar_auto' y 'confirmacion_didi' son valores anteriores:
// los convierte sql/cuentas_cabify_didi.sql y sólo los sigue usando el módulo
// de Programación v1.
export type EstadoCabify =
  | 'crear_cuenta'
  | 'pendiente'
  | 'confirmada'
  | 'listo_cabify'
  | 'asignar_auto'
  | 'confirmacion_didi'

// Tipo documento
export type TipoDocumento = 'carta_oferta' | 'anexo' | 'na'

// Propietario (razon_social del grupo de flota)
export type Propietario = string

// Interfaz principal de Programación Onboarding
export interface ProgramacionOnboarding {
  id: string
  estado: EstadoKanban
  
  // Conductor (legacy - single conductor)
  conductor_id?: string
  conductor_nombre?: string
  conductor_dni?: string
  tipo_candidato?: TipoCandidato
  tipo_tarifa?: TipoTarifa
  turno?: TurnoOnboarding
  
  // Leads programados: el slot lo ocupa alguien que TODAVIA no es conductor.
  // Cuando esto tiene valor, el `conductor_<turno>_id` del mismo turno queda
  // null y solo estan cargados el nombre y el DNI.
  // Ver sql/programaciones_leads_columns.sql
  lead_diurno_id?: string | null
  lead_nocturno_id?: string | null
  lead_cargo_id?: string | null

  // Conductor Diurno (nuevo - dual conductor)
  conductor_diurno_id?: string
  conductor_diurno_nombre?: string
  conductor_diurno_dni?: string
  tipo_candidato_diurno?: TipoCandidato
  tipo_tarifa_diurno?: TipoTarifa
  tipo_asignacion_diurno?: TipoAsignacion
  documento_diurno?: TipoDocumento
  zona_diurno?: string
  distancia_diurno?: number

  // Conductor Nocturno (nuevo - dual conductor)
  conductor_nocturno_id?: string
  conductor_nocturno_nombre?: string
  conductor_nocturno_dni?: string
  tipo_candidato_nocturno?: TipoCandidato
  tipo_tarifa_nocturno?: TipoTarifa
  tipo_asignacion_nocturno?: TipoAsignacion
  documento_nocturno?: TipoDocumento
  zona_nocturno?: string
  distancia_nocturno?: number
  
  // Vehículo a entregar
  vehiculo_entregar_id?: string
  vehiculo_entregar_patente?: string
  vehiculo_entregar_modelo?: string
  vehiculo_entregar_color?: string
  
  // Vehículo a cambio
  vehiculo_cambio_id?: string
  vehiculo_cambio_patente?: string
  vehiculo_cambio_modelo?: string
  
  // Tipo de asignación
  tipo_asignacion?: TipoAsignacion
  modalidad?: ModalidadOnboarding
  
  // Cita
  fecha_cita?: string
  hora_cita?: string
  zona?: ZonaOnboarding
  distancia_minutos?: number
  direccion?: string
  
  // Documentación
  tipo_documento?: TipoDocumento
  documento_listo: boolean
  
  // Checklist
  grupo_whatsapp: boolean
  citado_ypf: boolean
  confirmacion_asistencia?: ConfirmacionAsistencia
  confirmacion_diurno?: ConfirmacionAsistencia
  confirmacion_nocturno?: ConfirmacionAsistencia
  estado_cabify?: EstadoCabify
  estado_cabify_diurno?: EstadoCabify
  estado_cabify_nocturno?: EstadoCabify
  /** Estado de la cuenta DiDi del conductor del turno (A cargo usa _diurno). */
  estado_didi_diurno?: EstadoCabify | null
  estado_didi_nocturno?: EstadoCabify | null
  
  // Especialista
  especialista_id?: string
  especialista_nombre?: string
  
  // Propietario
  propietario?: Propietario

  // Observaciones
  observaciones?: string

  // Relación con asignación
  asignacion_id?: string
  fecha_asignacion_creada?: string
  
  // Sede
  sede_id?: string
  
  // Auditoría
  created_by?: string
  created_by_name?: string
  created_at: string
  updated_at: string
  pais_id?: string
}

// Vista completa con joins
export interface ProgramacionOnboardingCompleta extends ProgramacionOnboarding {
  // Datos del conductor desde BD
  conductor_nombres?: string
  conductor_apellidos?: string
  conductor_dni_sistema?: string
  conductor_display: string
  
  // Datos del vehículo a entregar desde BD
  vehiculo_entregar_patente_sistema?: string
  vehiculo_entregar_marca?: string
  vehiculo_entregar_modelo_sistema?: string
  
  // Datos del vehículo a cambio desde BD
  vehiculo_cambio_patente_sistema?: string
  vehiculo_cambio_marca?: string
  vehiculo_cambio_modelo_sistema?: string
  
  // Especialista desde BD
  especialista_nombre_sistema?: string
  
  // Asignación
  asignacion_codigo?: string
  asignacion_estado?: string
}

// Formulario para crear/editar programación
export interface ProgramacionOnboardingFormData {
  // Conductor (legacy - single conductor)
  conductor_id?: string
  conductor_nombre?: string
  conductor_dni?: string
  tipo_candidato?: TipoCandidato
  tipo_tarifa?: TipoTarifa
  turno?: TurnoOnboarding
  
  // Conductor Diurno (nuevo - dual conductor)
  conductor_diurno_id?: string
  conductor_diurno_nombre?: string
  conductor_diurno_dni?: string
  tipo_candidato_diurno?: TipoCandidato
  tipo_tarifa_diurno?: TipoTarifa
  tipo_asignacion_diurno?: TipoAsignacion
  documento_diurno?: TipoDocumento
  zona_diurno?: string
  distancia_diurno?: number

  // Conductor Nocturno (nuevo - dual conductor)
  conductor_nocturno_id?: string
  conductor_nocturno_nombre?: string
  conductor_nocturno_dni?: string
  tipo_candidato_nocturno?: TipoCandidato
  tipo_tarifa_nocturno?: TipoTarifa
  tipo_asignacion_nocturno?: TipoAsignacion
  documento_nocturno?: TipoDocumento
  zona_nocturno?: string
  distancia_nocturno?: number
  
  // Vehículo a entregar
  vehiculo_entregar_id?: string
  vehiculo_entregar_patente?: string
  vehiculo_entregar_modelo?: string
  vehiculo_entregar_color?: string
  
  // Vehículo a cambio
  vehiculo_cambio_id?: string
  vehiculo_cambio_patente?: string
  vehiculo_cambio_modelo?: string
  
  // Tipo de asignación
  tipo_asignacion?: TipoAsignacion
  modalidad?: ModalidadOnboarding
  
  // Cita
  fecha_cita?: string
  hora_cita?: string
  zona?: ZonaOnboarding
  distancia_minutos?: number
  direccion?: string
  
  // Documentación
  tipo_documento?: TipoDocumento
  documento_listo: boolean
  
  // Checklist
  grupo_whatsapp: boolean
  citado_ypf: boolean
  confirmacion_asistencia?: ConfirmacionAsistencia
  confirmacion_diurno?: ConfirmacionAsistencia
  confirmacion_nocturno?: ConfirmacionAsistencia
  estado_cabify?: EstadoCabify
  estado_cabify_diurno?: EstadoCabify
  estado_cabify_nocturno?: EstadoCabify
  /** Estado de la cuenta DiDi del conductor del turno (A cargo usa _diurno). */
  estado_didi_diurno?: EstadoCabify | null
  estado_didi_nocturno?: EstadoCabify | null
  
  // Especialista
  especialista_id?: string
  especialista_nombre?: string

  // Propietario
  propietario?: Propietario

  // Observaciones
  observaciones?: string
}

// Configuración de columnas del Kanban
export interface KanbanColumn {
  id: EstadoKanban
  titulo: string
  color: string
  icono?: string
}

// Columnas del Kanban
export const KANBAN_COLUMNS: KanbanColumn[] = [
  { id: 'por_agendar', titulo: 'Por Agendar', color: '#6B7280' },
  { id: 'agendado', titulo: 'Agendado', color: '#3B82F6' },
  { id: 'en_curso', titulo: 'En Curso', color: '#F59E0B' },
  { id: 'completado', titulo: 'Completado', color: '#10B981' }
]

// Labels para mostrar en UI
export const TIPO_ASIGNACION_LABELS: Record<TipoAsignacion, string> = {
  entrega_auto: 'Entrega de auto',
  asignacion_companero: 'Asignación de compañero',
  cambio_auto: 'Cambio de auto',
  asignacion_auto_cargo: 'Asignación auto a cargo',
  entrega_auto_cargo: 'Entrega auto a cargo',
  cambio_turno: 'Cambio de turno',
  devolucion_vehiculo: 'Devolución de Vehículo',
  recupero_vehiculo: 'Recupero de Vehículo',
  actualizacion_carta_oferta: 'Actualización carta oferta'
}

export const TIPO_TARIFA_LABELS: Record<TipoTarifa, string> = {
  antigua: 'Tarifa Antigua',
  nueva: 'Tarifa Nueva'
}

// Incluye 'lead' (v2). Indexar con un `TipoCandidato` sigue siendo valido.
export const TIPO_CANDIDATO_LABELS: Record<TipoCandidatoV2, string> = {
  nuevo: 'Nuevo',
  antiguo: 'Antiguo',
  reingreso: 'Reingreso',
  lead: 'Lead'
}

export const ZONA_LABELS: Record<ZonaOnboarding, string> = {
  norte: 'Norte',
  sur: 'Sur',
  caba: 'CABA',
  oeste: 'Oeste'
}

export const CONFIRMACION_LABELS: Record<ConfirmacionAsistencia, string> = {
  confirmo: 'Confirmó',
  no_confirmo: 'No confirmó',
  reprogramar: 'Reprogramar',
  sin_confirmar: 'Sin confirmar'
}

export const ESTADO_CABIFY_LABELS: Record<EstadoCabify, string> = {
  pendiente: 'Pendiente',
  confirmada: 'Confirmada',
  listo_cabify: 'Listo Cabify',
  asignar_auto: 'Asignar auto',
  crear_cuenta: 'Crear cuenta',
  confirmacion_didi: 'Confirmación DIDI',
}

export const DOCUMENTO_LABELS: Record<TipoDocumento, string> = {
  carta_oferta: 'Carta Oferta',
  anexo: 'Anexo',
  na: 'N/A'
}
