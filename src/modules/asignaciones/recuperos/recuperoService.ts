// src/modules/asignaciones/recuperos/recuperoService.ts
// Recupero de vehículos (sql/recuperos_vehiculos.sql): Toshify va a buscar el auto a
// un conductor en malos términos.
//
// Se programa en Programación (tipo "Recupero de vehículo"), al Enviar queda pendiente
// en Asignaciones y desde ahí se Confirma, Reprograma o Cancela. Todo lo que escribe
// pasa por funciones de la base, en una sola transacción cada una.
import { supabase } from '../../../lib/supabase'

export type EstadoRecupero = 'pendiente' | 'completado' | 'cancelado'

export interface ConductorRecupero {
  id: string | null
  nombre: string
  turno: 'diurno' | 'nocturno' | 'cargo'
}

export interface Recupero {
  id: string
  programacion_id: string | null
  vehiculo_id: string
  sede_id: string | null
  conductores: ConductorRecupero[]
  fecha_programada: string
  fecha_programada_original: string
  direccion: string | null
  lat: number | null
  lng: number | null
  observaciones: string | null
  estado: EstadoRecupero
  programado_por: string | null
  created_at: string
  created_by_name: string | null
  fecha_recupero: string | null
  responsable_id: string | null
  responsable_nombre: string | null
  estado_vehiculo_codigo: string | null
  obs_vehiculo: string | null
  obs_conductores: string | null
  /** Observación de cada conductor al confirmar. */
  obs_por_conductor: { id: string; nombre: string | null; nota: string }[]
  conductores_con_nota: string[]
  /** Dónde se encontró el auto (si no se cambió, la dirección programada). */
  direccion_recupero: string | null
  lat_recupero: number | null
  lng_recupero: number | null
  asignaciones_cerradas: string[]
  confirmado_at: string | null
  confirmado_por_nombre: string | null
  motivo_cancelacion: string | null
  cancelado_at: string | null
  cancelado_por_nombre: string | null
  vehiculos?: { patente: string; marca: string; modelo: string; cobertura?: string | null } | null
}

export interface ReprogramacionRecupero {
  id: number
  fecha_anterior: string
  fecha_nueva: string
  direccion_anterior: string | null
  direccion_nueva: string | null
  motivo: string
  created_at: string
  usuario_nombre: string | null
}

export interface ResponsableRecupero {
  user_id: string
  nombre: string
}

export interface EstadoVehiculoOpcion {
  codigo: string
  descripcion: string
}

export interface ResultadoConfirmacionRecupero {
  patente: string | null
  cerradas: string[]
  conductoresCerrados: string[]
  programadas: string[]
}

export const ETIQUETA_TURNO_RECUPERO: Record<ConductorRecupero['turno'], string> = {
  diurno: 'Diurno',
  nocturno: 'Nocturno',
  cargo: 'A cargo',
}

/** Estado en que queda el auto al confirmar, salvo que se elija otro. */
export const ESTADO_VEHICULO_RECUPERADO = 'PKG_ON_BASE'

const SQL_FALTANTE = 'Falta correr en la base sql/recuperos_vehiculos.sql. No se cambió nada.'

/**
 * Error legible de una función de la base. P0001 = la función frenó a propósito y su
 * mensaje ya está escrito para el usuario.
 */
function errorDeRpc(error: { code?: string; message?: string } | null, accion: string): Error {
  const mensaje = String(error?.message || '')
  if (error?.code === 'PGRST202' || error?.code === '42883' || error?.code === '42P01') {
    return new Error(SQL_FALTANTE)
  }
  if (error?.code === 'P0001') return new Error(mensaje)
  return new Error(
    `No se pudo ${accion}. Puede ser un corte de conexión: revisá tu internet y volvé a intentar.` +
      (mensaje ? `\n\nDetalle: ${mensaje}` : ''),
  )
}

const SELECT_RECUPERO = '*, vehiculos:vehiculo_id(patente, marca, modelo, cobertura)'

function normalizar(r: Record<string, unknown>): Recupero {
  const fila = r as unknown as Recupero
  return {
    ...fila,
    conductores: Array.isArray(fila.conductores) ? fila.conductores : [],
    conductores_con_nota: fila.conductores_con_nota || [],
    obs_por_conductor: Array.isArray(fila.obs_por_conductor) ? fila.obs_por_conductor : [],
    asignaciones_cerradas: fila.asignaciones_cerradas || [],
  }
}

/**
 * Recuperos para la lista de Asignaciones. Si la tabla todavía no existe (SQL sin
 * correr) devuelve una lista vacía: la pantalla sigue andando como antes.
 */
export async function cargarRecuperos(
  aplicarFiltroSede: <T>(q: T) => T,
): Promise<Recupero[]> {
  const consulta = (supabase as any)
    .from('recuperos')
    .select(SELECT_RECUPERO)
    .order('fecha_programada', { ascending: true })
    .limit(1000)
  const { data, error } = await aplicarFiltroSede(consulta)
  if (error) {
    console.error('No se pudieron cargar los recuperos:', error)
    return []
  }
  return ((data || []) as Record<string, unknown>[]).map(normalizar)
}

export async function cargarRecupero(id: string): Promise<Recupero> {
  const { data, error } = await (supabase as any)
    .from('recuperos')
    .select(SELECT_RECUPERO)
    .eq('id', id)
    .single()
  if (error) throw errorDeRpc(error, 'leer el recupero')
  return normalizar(data)
}

export async function cargarReprogramaciones(recuperoId: string): Promise<ReprogramacionRecupero[]> {
  const { data, error } = await (supabase as any)
    .from('recuperos_reprogramaciones')
    .select('id, fecha_anterior, fecha_nueva, direccion_anterior, direccion_nueva, motivo, created_at, usuario_nombre')
    .eq('recupero_id', recuperoId)
    .order('created_at', { ascending: true })
  if (error) throw errorDeRpc(error, 'leer las reprogramaciones del recupero')
  return (data || []) as ReprogramacionRecupero[]
}

export async function cargarResponsables(): Promise<ResponsableRecupero[]> {
  const { data, error } = await (supabase as any)
    .from('recuperos_responsables')
    .select('user_id, nombre')
    .eq('activo', true)
    .order('nombre')
  if (error) throw errorDeRpc(error, 'leer los responsables del recupero')
  return (data || []) as ResponsableRecupero[]
}

export async function cargarEstadosVehiculo(): Promise<EstadoVehiculoOpcion[]> {
  const { data, error } = await (supabase as any)
    .from('vehiculos_estados')
    .select('codigo, descripcion')
    .eq('activo', true)
    .order('descripcion')
  if (error) throw errorDeRpc(error, 'leer los estados de vehículo')
  return ((data || []) as EstadoVehiculoOpcion[]).filter(e => !!e.codigo)
}

/** Enviar la programación: crea el recupero pendiente y completa la programación. */
export async function crearRecupero(programacionId: string): Promise<string> {
  const { data, error } = await (supabase as any).rpc('crear_recupero', { p_programacion_id: programacionId })
  if (error) throw errorDeRpc(error, 'crear el recupero')
  return data as string
}

export async function reprogramarRecupero(p: {
  recuperoId: string
  fechaNueva: string
  motivo: string
  direccion?: string | null
  lat?: number | null
  lng?: number | null
}): Promise<void> {
  const { error } = await (supabase as any).rpc('reprogramar_recupero', {
    p_recupero_id: p.recuperoId,
    p_fecha_nueva: p.fechaNueva,
    p_motivo: p.motivo,
    p_direccion: p.direccion ?? null,
    p_lat: p.lat ?? null,
    p_lng: p.lng ?? null,
  })
  if (error) throw errorDeRpc(error, 'reprogramar el recupero')
}

export async function cancelarRecupero(recuperoId: string, motivo: string): Promise<void> {
  const { error } = await (supabase as any).rpc('cancelar_recupero', {
    p_recupero_id: recuperoId,
    p_motivo: motivo,
  })
  if (error) throw errorDeRpc(error, 'cancelar el recupero')
}

export async function confirmarRecupero(p: {
  recuperoId: string
  responsableId: string
  estadoCodigo: string
  obsVehiculo: string
  /** Una observación por conductor tildado. */
  notas: { conductorId: string; nota: string }[]
  fecha: string
  /** Dónde se encontró el auto; null = donde estaba programado. */
  ubicacion: { direccion: string; lat: number | null; lng: number | null } | null
}): Promise<ResultadoConfirmacionRecupero> {
  const { data, error } = await (supabase as any).rpc('confirmar_recupero', {
    p_recupero_id: p.recuperoId,
    p_responsable_id: p.responsableId,
    p_estado_codigo: p.estadoCodigo,
    p_obs_vehiculo: p.obsVehiculo,
    p_notas: p.notas.map(n => ({ conductor_id: n.conductorId, nota: n.nota })),
    p_fecha: p.fecha,
    p_direccion: p.ubicacion?.direccion ?? null,
    p_lat: p.ubicacion?.lat ?? null,
    p_lng: p.ubicacion?.lng ?? null,
  })
  if (error) throw errorDeRpc(error, 'confirmar el recupero (no se cambió nada)')
  const r = (data || {}) as Record<string, unknown>
  return {
    patente: (r.patente as string) || null,
    cerradas: (r.cerradas as string[]) || [],
    conductoresCerrados: (r.conductores_cerrados as string[]) || [],
    programadas: (r.programadas as string[]) || [],
  }
}

export async function cambiarResponsableRecupero(recuperoId: string, responsableId: string): Promise<void> {
  const { error } = await (supabase as any).rpc('cambiar_responsable_recupero', {
    p_recupero_id: recuperoId,
    p_responsable_id: responsableId,
  })
  if (error) throw errorDeRpc(error, 'cambiar el responsable')
}

/**
 * Texto con el que arranca la observación de los conductores al confirmar: los
 * intentos que no salieron (las reprogramaciones). Quien confirma lo edita o lo borra.
 */
export function textoIntentos(reprogramaciones: ReprogramacionRecupero[], formatear: (iso: string) => string): string {
  return reprogramaciones
    .map(r => `Intento ${formatear(r.fecha_anterior)}: ${r.motivo}`)
    .join('\n')
}

/** ISO → "YYYY-MM-DDTHH:mm" en hora Argentina, para un <input type="datetime-local">. */
export function aInputART(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  const p: Record<string, string> = {}
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  })
  for (const parte of fmt.formatToParts(d)) p[parte.type] = parte.value
  const hora = p.hour === '24' ? '00' : p.hour
  return `${p.year}-${p.month}-${p.day}T${hora}:${p.minute}`
}

/** "YYYY-MM-DDTHH:mm" (hora Argentina) → ISO con offset -03:00. Argentina no tiene horario de verano. */
export function desdeInputART(valor: string): string {
  const conSegundos = valor.length === 16 ? `${valor}:00` : valor
  return `${conSegundos}-03:00`
}
