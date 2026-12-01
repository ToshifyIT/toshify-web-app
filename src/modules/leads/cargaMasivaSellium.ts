// src/modules/leads/cargaMasivaSellium.ts
/**
 * Carga masiva — formato SELLIUM (reporte "Todos los leads" exportado del CRM).
 *
 * Este archivo es lógica pura (sin Supabase ni UI) para poder probarla aislada.
 * La orquestación (consultas, confirmación, escritura) está en procesarCargaSellium.ts.
 *
 * REGLAS DE NEGOCIO (acordadas 2026-09-29)
 * - Cruce: por teléfono (Móvil ↔ phone / whatsapp_number) o por Correo electrónico.
 *   Si existe → se actualiza; si no existe → se crea. Si una fila coincide con más de
 *   un lead, o dos filas apuntan al mismo lead, no se toca: queda como conflicto.
 * - Teléfono: se compara el número nacional (sin 54, sin 9, sin 0, sin 15). Si en la
 *   base está incompleto (p.ej. 68861520) coincide por sufijo, mínimo 8 dígitos.
 *   Los números extranjeros solo coinciden exactos y no reciben formato argentino.
 * - Estado del lead (prioridad de mayor a menor):
 *     1. Causal de cierre con valor      → Descartado (+ causal a Observaciones)
 *     2. Datos de vehículo con valor     → Auto del pueblo
 *     3. Document Status                 → Completa: Documentos enviados; otro: Documentos pendientes
 *     4. Estado de la postulación        → MAPA_ESTADOS (vacío o Inactivo: no se toca el estado)
 *   Al CREAR se aplica ese estado. En leads EXISTENTES, ver "ESTADO" más abajo.
 *   Los leads Conductor no se tocan.
 * - Dirección: "Calle, Ciudad, Provincia", solo si viene la calle.
 * - Casillas (0/1): 1 → Sí; 0 → no se toca (el CRM pone 0 también cuando no hay dato).
 * - Leads EXISTENTES (2026-09-30): solo se completan campos vacíos del lead; lo que ya
 *   tiene valor no se toca (nombre, fuente y observaciones incluidos).
 * - ESTADO en leads existentes (2026-11-02): se actualiza al de Sellium si es distinto,
 *   salvo que el lead esté en Documentos enviados, Convocatoria Inducción, Apto
 *   Inducción, Listo Emparejar o Descartado (ESTADOS_PROTEGIDOS): esos no se pisan. Tampoco
 *   pasa a Documentos enviados si el bot de documentos ya vio que falta alguno (2026-11-30). Excepción:
 *   created_at y fecha_carga, que siempre toman la fecha de creación del Excel.
 * - Leads NUEVOS: fuente SELLIUM, created_at y fecha_carga = fecha de creación del Excel.
 * - Fecha de creación (2026-11-06): se usa "Fecha y hora de alta" (fecha Y hora). Si no
 *   viene, "Llegó por pauta el" (2026-10-28); si tampoco, "Fecha de creación" (solo día →
 *   00:00 hora Argentina). Como en leads existentes created_at siempre se toma del Excel,
 *   volver a subir el reporte corrige la hora de los que habían quedado a las 00:00.
 * - Guía (2026-10-07): "Propietario del contacto" → entrevistador_asignado, solo si es
 *   Ali, Eunice o Carla (por primer nombre). Otro propietario: no se carga. En leads
 *   existentes sigue la regla general (solo si la Guía está vacía).
 *   Desde 2026-10-22 se guarda con el nombre homologado (guias.ts): Ali Verenzuela,
 *   Eunice D'Urso, Carla Noguera.
 * - RECONTACTO (2026-10-22): lead EXISTENTE que venía de otra fuente (Intercom, Web,
 *   etc.) y vuelve a aparecer en el reporte de Sellium:
 *     · fuente_de_lead pasa a SELLIUM;
 *     · toma el estado que trae Sellium (si trae alguno), aunque ya tuviera otro;
 *     · se agrega a Observaciones una línea "Recontacto Sellium (fecha): ..." con la
 *       fuente y el estado anteriores. Esa línea cuenta en la tarjeta "Recontacto".
 *   Si ya era de Sellium, no es recontacto (el mismo lead aparece en cada reporte).
 * - Se ignoran: Interés, Mayor de 21, Equipo asignado, Requires Human Intervention,
 *   Last Lead Interaction, Última modificación por, Última actividad,
 *   Anuncio de origen (pauta), Asignación, Valoración.
 *   ("Llegó por pauta el" sí se usa: es la fecha y hora de creación, ver arriba.)
 */
import { inferirSedeDeLead, normalizarTexto, type SedeRef } from '../../utils/sedeMatch'
import { homologarGuia } from './guias'
import { estadoLicencia } from './licenciaLead'
import { ESTADO_DESCARTADO, motivoDesdeCausalSellium } from './motivoDescarte'

/** Valor de fuente_de_lead para los leads creados Y actualizados por esta carga. */
export const FUENTE_SELLIUM = 'SELLIUM'
/** Valor que usaron las primeras cargas (2026-09-29); se sigue reconociendo como Sellium. */
export const FUENTE_SELLIUM_ANTERIOR = 'fuente_Sellium'

type Fila = Record<string, unknown>

/**
 * Estados que la carga de Sellium NO pisa: los maneja el equipo en Toshify
 * (pedido 2026-11-02). Cualquier otro estado se actualiza al que trae Sellium.
 */
export const ESTADOS_PROTEGIDOS = [
  'Documentos enviados', 'Convocatoria Inducción', 'Apto Inducción', 'Listo Emparejar', 'Descartado',
] as const

function estadoProtegido(estado: unknown): boolean {
  const e = normalizarTexto(String(estado ?? ''))
  return ESTADOS_PROTEGIDOS.some(x => normalizarTexto(x) === e)
}

/**
 * Estados anteriores a los documentos (2026-11-24). El bot de documentos del servidor
 * (scripts/leads-documentos) pasa a "Documentos pendientes" a los leads que ya subieron
 * documentos: Sellium no los devuelve a uno de estos (si no, se pisarían en cada carga).
 * Sí los puede llevar a Documentos enviados, Descartado, Auto del pueblo, etc.
 */
export const ESTADOS_PREVIOS_A_DOCUMENTOS = [
  'Inicio conversación', 'Contactado Sellium', 'Edad aprobada', 'Zona aprobada', 'Propuesta enviada',
  'Acepta oferta', 'Video recibido', 'Pendiente - Hireflix', 'Ayuda - Hireflix', 'Apto - Hireflix',
] as const

/**
 * "Documentos enviados" son los 4 documentos (2026-11-30). Si el bot de documentos ya revisó
 * la carpeta (verificacion_documentos) y falta alguno, Sellium no lo pasa a enviados aunque
 * diga "Completa": el bot lo devolvería a pendientes en la próxima corrida.
 */
function faltanDocumentosSegunBot(lead: LeadExistente, nuevo: string): boolean {
  if (normalizarTexto(nuevo) !== normalizarTexto('Documentos enviados')) return false
  const docs = (lead.verificacion_documentos as { documentos?: Record<string, { encontrado?: boolean }> } | null)?.documentos
  return !!docs && Object.values(docs).some(d => !d.encontrado)
}

function retrocedeDeDocumentos(actual: unknown, nuevo: string): boolean {
  if (normalizarTexto(String(actual ?? '')) !== normalizarTexto('Documentos pendientes')) return false
  return ESTADOS_PREVIOS_A_DOCUMENTOS.some(x => normalizarTexto(x) === normalizarTexto(nuevo))
}

// ───────────────────────── Lectura del archivo ─────────────────────────

/**
 * El "xls" de Sellium es en realidad una tabla HTML en ISO-8859-1. Si se lo pasa a
 * SheetJS como bytes, las tildes rompen los encabezados y los datos quedan corridos
 * de columna. Se decodifica primero con el charset declarado. Los .xlsx reales
 * siguen por el camino binario de siempre.
 */
export function leerLibroExcel(XLSX: typeof import('xlsx'), buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer)
  const inicio = new TextDecoder('latin1')
    .decode(bytes.slice(0, 4096))
    .replace(/^(\uFEFF|\u00EF\u00BB\u00BF)/, '') // BOM UTF-8 (nativo o leído como latin1)
    .trimStart()
    .toLowerCase()
  if (!inicio.startsWith('<')) return XLSX.read(buffer, { type: 'array' })

  const charset = inicio.match(/charset\s*=\s*["']?([\w-]+)/)?.[1] || 'utf-8'
  let texto: string
  try {
    texto = new TextDecoder(charset).decode(bytes)
  } catch {
    texto = new TextDecoder('windows-1252').decode(bytes)
  }
  // raw: las celdas quedan como texto. Sin esto SheetJS convierte "11/10/2026" a fecha
  // leyéndola como mes/día (10 de noviembre); fechaISO ya interpreta día/mes.
  return XLSX.read(texto, { type: 'string', raw: true })
}

// ───────────────────────── Columnas ─────────────────────────

/** Encabezados del reporte, normalizados (minúsculas, sin tildes). */
const COL = {
  fecha: 'fecha de creacion',
  alta: 'fecha y hora de alta',
  nombre: 'nombre',
  apellidos: 'apellidos',
  movil: 'movil',
  email: 'correo electronico',
  sede: 'sede',
  zona: 'zona',
  estado: 'estado de la postulacion',
  causal: 'causal de cierre',
  turno: 'turno',
  edad: 'edad',
  calle: 'calle de correo',
  ciudad: 'ciudad de correo',
  provincia: 'estado o provincia de correo',
  aceptaOferta: 'acepta oferta',
  licenciaD1: 'licencia d1',
  expApps: 'experiencia previa en apps',
  expManejo: 'experiencia de manejo',
  monotributo: 'monotributo',
  docStatus: 'document status',
  vehMarca: 'marca y modelo del vehiculo ofrecido',
  vehAnio: 'ano del auto',
  vehKm: 'km del auto',
  vehPatente: 'patente',
  link: 'link del anuncio (pauta)',
  llegoPauta: 'llego por pauta el',
  propietario: 'propietario del contacto',
} as const

/**
 * Guías que se toman de "Propietario del contacto" (pedido 2026-10-07), por primer
 * nombre normalizado. Cualquier otro propietario se ignora. Se guardan con el nombre
 * homologado (guias.ts), igual que quedó la base: "Ali" → "Ali Verenzuela".
 */
const PROPIETARIOS_GUIA = new Set(['ali', 'eunice', 'carla'])

/** "Ali" o "Ali Verenzuela" → "Ali Verenzuela"; "Juan Manuel Garrido" → null. */
export function guiaDesdePropietario(propietario: string | null): string | null {
  const primerNombre = normalizarTexto(propietario || '').split(/\s+/)[0]
  return PROPIETARIOS_GUIA.has(primerNombre) ? homologarGuia(primerNombre) : null
}

/** Columnas exclusivas que identifican el formato (no existen en Original ni Damaro). */
export function esFormatoSellium(headers: string[]): boolean {
  const set = new Set(headers.map(h => normalizarTexto(h)))
  return set.has(COL.movil) && set.has(COL.estado) && set.has(COL.apellidos)
}

/** Lector de celdas por nombre normalizado de columna. */
function crearLector(headers: string[]) {
  const mapa = new Map<string, string>()
  for (const h of headers) mapa.set(normalizarTexto(h), h)
  return (fila: Fila, col: string): unknown => {
    const real = mapa.get(col)
    return real === undefined ? undefined : fila[real]
  }
}

function texto(v: unknown): string | null {
  if (v == null) return null
  const s = decodificarEntidades(String(v)).trim()
  return s === '' ? null : s
}

/**
 * El reporte de Sellium es HTML en Latin-1: los emojis vienen como entidades numéricas
 * (&#129327;) y SheetJS no las traduce. Se convierten al carácter real.
 */
export function decodificarEntidades(s: string): string {
  if (!s.includes('&#')) return s
  const aChar = (n: number, original: string) => {
    try { return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : original } catch { return original }
  }
  return s
    .replace(/&#(\d+);/g, (m, d: string) => aChar(Number(d), m))
    .replace(/&#x([0-9a-f]+);/gi, (m, h: string) => aChar(parseInt(h, 16), m))
}

/** Casilla del CRM: solo un 1 / true / "sí" cuenta. 0 = "sin dato" → null. */
function casilla(v: unknown): true | null {
  if (v === true || v === 1) return true
  const s = normalizarTexto(texto(v))
  return s === '1' || s === 'true' || s === 'si' || s === 'verdadero' ? true : null
}

function entero(v: unknown): number | null {
  if (v == null || v === '') return null
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'))
  return Number.isFinite(n) ? Math.round(n) : null
}

/**
 * Fecha del CRM → "YYYY-MM-DD". Acepta lo que puede venir según cómo se guardó el archivo:
 *   texto "29/9/2026", "29/9/2026, 13:24", "18/09/26" (año de 2 dígitos → 20xx),
 *   número de serie de Excel (celda con formato fecha en un .xlsx) u objeto Date.
 */
export function fechaISO(v: unknown): string | null {
  const iso = (a: number, m: number, d: number) =>
    m >= 1 && m <= 12 && d >= 1 && d <= 31 && a >= 1900 && a <= 2100
      ? `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      : null
  if (v instanceof Date) return isNaN(v.getTime()) ? null : iso(v.getFullYear(), v.getMonth() + 1, v.getDate())
  if (typeof v === 'number') {
    // Serie de Excel: días desde 1899-12-30 (fecha sin zona horaria → se leen partes UTC).
    const f = new Date(Math.round((v - 25569) * 86400000))
    return isNaN(f.getTime()) ? null : iso(f.getUTCFullYear(), f.getUTCMonth() + 1, f.getUTCDate())
  }
  const s = texto(v)
  if (!s) return null
  const isoTxt = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (isoTxt) return iso(Number(isoTxt[1]), Number(isoTxt[2]), Number(isoTxt[3]))
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/)
  if (!m) return null
  const anio = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])
  return iso(anio, Number(m[2]), Number(m[1]))
}

/**
 * Fecha y hora del CRM → created_at en hora Argentina ("YYYY-MM-DDTHH:mm:00-03:00").
 * Acepta "27/10/2026, 20:23", "27/10/2026 20:23", serie de Excel con hora u objeto Date.
 * Sin hora → null (para eso está createdAtDesdeFecha).
 */
export function fechaHoraISO(v: unknown): string | null {
  const armar = (fecha: string | null, h: number, m: number) =>
    fecha && h >= 0 && h <= 23 && m >= 0 && m <= 59
      ? `${fecha}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00-03:00`
      : null
  if (v instanceof Date) {
    if (isNaN(v.getTime())) return null
    return armar(fechaISO(v), v.getHours(), v.getMinutes())
  }
  if (typeof v === 'number') {
    const minutos = Math.round((v - Math.floor(v)) * 24 * 60)
    return armar(fechaISO(Math.floor(v)), Math.floor(minutos / 60) % 24, minutos % 60)
  }
  const s = texto(v)
  if (!s) return null
  const hora = s.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(a\.?\s*m\.?|p\.?\s*m\.?)?\s*$/i)
  if (!hora) return null
  let h = Number(hora[1])
  const ampm = (hora[3] || '').toLowerCase().replace(/[\s.]/g, '')
  if (ampm === 'pm' && h < 12) h += 12
  if (ampm === 'am' && h === 12) h = 0
  return armar(fechaISO(s), h, Number(hora[2]))
}

/**
 * "YYYY-MM-DD" → created_at a las 00:00 hora Argentina (la tabla muestra en ART, así
 * el lead aparece con el mismo día que en el CRM). El reporte no trae la hora.
 */
export function createdAtDesdeFecha(fecha: string): string {
  return `${fecha}T00:00:00-03:00`
}

function mismoInstante(a: unknown, b: string): boolean {
  if (a == null || a === '') return false
  const ta = new Date(String(a)).getTime()
  return !isNaN(ta) && ta === new Date(b).getTime()
}

export function escaparHtml(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string
  ))
}

// ───────────────────────── Teléfono ─────────────────────────

export interface Telefono {
  /** Clave de comparación: número nacional AR (10 dígitos o menos si está incompleto) o dígitos completos si es extranjero. */
  clave: string
  argentino: boolean
  /** Dígitos tal como vinieron. */
  digitos: string
}

/**
 * Normaliza un teléfono a su clave de comparación. Se aplica igual a los datos del
 * Excel y de la base, así formatos distintos del mismo número dan la misma clave:
 *   +5491168861520, 5491168861520, 541168861520, 01168861520, 91168861520,
 *   1168861520, 11 15 68861520  → "1168861520"
 *   68861520 (sin código de área) → "68861520" (incompleto: coincide por sufijo)
 *   +33686251232 → "33686251232" (extranjero)
 */
export function analizarTelefono(raw: unknown): Telefono | null {
  if (raw == null) return null
  const digitos = (typeof raw === 'number' ? Math.round(raw).toString() : String(raw)).replace(/\D/g, '')
  if (digitos.length < 6) return null

  let d = digitos
  if (d.startsWith('54') && d.length >= 12) d = d.slice(2)       // código de país
  if (d.startsWith('0')) d = d.slice(1)                          // prefijo troncal (011…)
  if (d.startsWith('9') && d.length >= 11) d = d.slice(1)       // 9 de celular internacional
  if (d.length === 12) d = quitar15(d)                           // 15 intercalado
  if (d.length === 10 && d.startsWith('15')) d = d.slice(2)      // 15 + número local sin área

  // Un número nacional argentino tiene como máximo 10 dígitos.
  if (d.length <= 10) return { clave: d, argentino: true, digitos }
  return { clave: digitos, argentino: false, digitos }
}

/** Mismo criterio y orden que formatPhoneAR (LeadsModule). */
function quitar15(d: string): string {
  if (/^[23]\d{3}15\d+/.test(d)) return d.slice(0, 4) + d.slice(6)
  if (/^[23]\d{2}15\d+/.test(d)) return d.slice(0, 3) + d.slice(5)
  if (/^1115\d+/.test(d)) return '11' + d.slice(4)
  return d
}

/**
 * Formato en que se guarda un teléfono NUEVO. Tiene que volver a dar la MISMA clave al
 * leerlo de la base; si no, la próxima carga no lo encuentra y lo crea otra vez.
 * Un número argentino incompleto (menos de 10 dígitos, p. ej. "+54 9 15 5887-7683") se
 * guarda tal como vino: con "+549" delante, "+54958877683" se leía como extranjero
 * (2026-11-21: así se había duplicado un lead 49 veces).
 */
export function telefonoParaGuardar(t: Telefono): string {
  if (!t.argentino) return `+${t.digitos}`
  if (t.clave.length < 10) return t.digitos.startsWith('54') ? `+${t.digitos}` : t.digitos
  return `+549${t.clave}`
}

/** Mismo criterio que limpiar_nombre_persona de la base: puntos fuera, espacios simples, vacío = null. */
function nombrePersona(v: string | null | undefined): string | null {
  const limpio = (v ?? '').replace(/\./g, ' ').replace(/\s+/g, ' ').trim()
  return limpio || null
}

const LARGO_MIN_SUFIJO = 8

// ───────────────────────── Estado ─────────────────────────

/** Estado de la postulación (Sellium, normalizado) → estado de lead (Toshify). null = no tocar. */
const MAPA_ESTADOS: Record<string, string | null> = {
  'inicio': 'Inicio conversación',
  'datos personales': 'Inicio conversación',
  'no cumple edad': 'No cumple edad',
  'inactivo': null,
  'edad aprobada': 'Edad aprobada',
  'documentacion': 'Documentos enviados',
  'direccion validada': 'Zona aprobada',
  'propuesta enviada': 'Propuesta enviada',
  'video recibido': 'Video recibido',
}

export interface ResultadoEstado {
  estado: string | null
  /** Regla que lo decidió (para el resumen). */
  regla: 'causal' | 'vehiculo' | 'documentos' | 'postulacion' | 'vacio' | 'ignorado' | 'no_reconocido'
  /** Valor original si no se reconoció. */
  valorOriginal?: string
}

function calcularEstado(causal: string | null, tieneVehiculo: boolean, docStatus: string | null, postulacion: string | null): ResultadoEstado {
  if (causal) return { estado: 'Descartado', regla: 'causal' }
  if (tieneVehiculo) return { estado: 'Auto del pueblo', regla: 'vehiculo' }
  if (docStatus) {
    return normalizarTexto(docStatus) === 'completa'
      ? { estado: 'Documentos enviados', regla: 'documentos' }
      : { estado: 'Documentos pendientes', regla: 'documentos' }
  }
  if (!postulacion) return { estado: null, regla: 'vacio' }
  const clave = normalizarTexto(postulacion)
  if (!(clave in MAPA_ESTADOS)) return { estado: null, regla: 'no_reconocido', valorOriginal: postulacion }
  const estado = MAPA_ESTADOS[clave]
  return estado ? { estado, regla: 'postulacion' } : { estado: null, regla: 'ignorado' }
}

/** El estado solo avanza (o se mueve dentro del mismo nivel); nunca retrocede. */
export function puedeAplicarEstado(actual: string | null | undefined, nuevo: string | null, orden: Record<string, number>): boolean {
  if (!nuevo || actual === nuevo) return false
  if (!actual) return true
  return (orden[nuevo] ?? 0) >= (orden[actual] ?? 0)
}

// ───────────────────────── Id fuente ─────────────────────────

/** Canal de la pauta a partir del link del anuncio (se guarda en fuente_pauta). */
export function derivarCanalPauta(link: string | null): string | null {
  if (!link) return null
  const l = link.toLowerCase()
  if (l.includes('tiktok')) return 'TikTok'
  if (/(^|[/.])wa\.me\b|whatsapp/.test(l)) return 'Estado'
  if (l.includes('instagram') || l.includes('instagr.am')) return 'Instagram'
  if (/fb\.me|fb\.com|facebook/.test(l)) return 'Facebook'
  return null
}

// ───────────────────────── Mapeo de filas ─────────────────────────

export interface FilaSellium {
  /** Número de fila en el Excel (1 = encabezado). */
  numero: number
  nombre: string | null
  apellido: string | null
  nombreCompleto: string | null
  telefono: Telefono | null
  email: string | null
  causal: string | null
  estado: ResultadoEstado
  fechaCreacion: string | null
  /** "Fecha y hora de alta" (ISO con -03:00); manda sobre llegadaPauta y fechaCreacion. */
  altaConHora: string | null
  /** "Llegó por pauta el" con hora (ISO con -03:00); manda sobre fechaCreacion. */
  llegadaPauta: string | null
  /** Datos para inferir sede (no se guardan ciudad/provincia por separado). */
  ubicacion: { sede: string | null; zona: string | null; direccion: string | null; city: string | null; region: string | null }
  /** Columnas que se escriben tal cual cuando tienen valor. */
  campos: Record<string, string | number>
  /** Casillas en 1: se escriben solo si el lead no las tiene ya en "sí". */
  casillas: Partial<Record<'acepta_oferta' | 'd1' | 'monotributo' | 'experiencia_previa', true>>
  /** Fila tal cual vino en el archivo (para re-exportarla en el mismo formato). */
  original: Fila
}

export function mapearFilasSellium(filas: Fila[], headers: string[]): FilaSellium[] {
  const leer = crearLector(headers)
  return filas.map((fila, i) => {
    const t = (c: string) => texto(leer(fila, c))

    const nombre = t(COL.nombre)
    const apellido = t(COL.apellidos)
    const nombreCompleto = [nombre, apellido].filter(Boolean).join(' ').trim() || null
    const email = t(COL.email)?.toLowerCase() ?? null

    const calle = t(COL.calle)
    const ciudad = t(COL.ciudad)
    const provincia = t(COL.provincia)
    // Sin calle, ciudad/provincia son el valor por defecto del CRM: no se arma dirección
    // (evita que el mapa ubique el lead en el centro de CABA y le apruebe la zona).
    const direccion = calle ? [calle, ciudad, provincia].filter(Boolean).join(', ') : null

    const vehMarca = t(COL.vehMarca)
    const vehAnio = entero(leer(fila, COL.vehAnio))
    const vehKm = t(COL.vehKm)
    const vehPatente = t(COL.vehPatente)
    const tieneVehiculo = !!(vehMarca || vehAnio != null || vehKm || vehPatente)

    const causal = t(COL.causal)
    const link = t(COL.link)
    const edad = entero(leer(fila, COL.edad))

    const campos: Record<string, string | number> = {}
    const poner = (k: string, v: string | number | null) => { if (v != null && v !== '') campos[k] = v }
    poner('zona', t(COL.zona))
    poner('turno', t(COL.turno))
    poner('edad', edad != null && edad > 0 && edad < 120 ? edad : null)
    poner('experiencia_manejo', t(COL.expManejo))
    poner('direccion', direccion)
    poner('marca_y_modelo_de_vehiculo', vehMarca)
    poner('anio_de_auto', vehAnio != null ? String(vehAnio) : null)
    poner('km_de_auto', vehKm)
    poner('patente', vehPatente)
    // fuente_pauta = canal (Facebook/Instagram/TikTok/Estado); id_fuente = link del anuncio (cambio 2026-09-30).
    poner('fuente_pauta', derivarCanalPauta(link))
    poner('id_fuente', link)
    // Guía: solo Ali, Eunice y Carla; el resto de propietarios queda en blanco.
    poner('entrevistador_asignado', guiaDesdePropietario(t(COL.propietario)))

    const casillas: FilaSellium['casillas'] = {}
    if (casilla(leer(fila, COL.aceptaOferta))) casillas.acepta_oferta = true
    if (casilla(leer(fila, COL.licenciaD1))) casillas.d1 = true
    if (casilla(leer(fila, COL.monotributo))) casillas.monotributo = true
    if (casilla(leer(fila, COL.expApps))) casillas.experiencia_previa = true

    return {
      numero: i + 2,
      nombre,
      apellido,
      nombreCompleto,
      telefono: analizarTelefono(leer(fila, COL.movil)),
      email,
      causal,
      estado: calcularEstado(causal, tieneVehiculo, t(COL.docStatus), t(COL.estado)),
      fechaCreacion: fechaISO(leer(fila, COL.fecha)),
      // Si "Fecha de creación" trae hora (algunos reportes la exportan así), también sirve.
      altaConHora: fechaHoraISO(leer(fila, COL.alta)) ?? fechaHoraISO(leer(fila, COL.fecha)),
      llegadaPauta: fechaHoraISO(leer(fila, COL.llegoPauta)),
      ubicacion: { sede: t(COL.sede), zona: t(COL.zona), direccion, city: ciudad, region: provincia },
      campos,
      casillas,
      original: fila,
    }
  })
}

// ───────────────────────── Cruce con la base ─────────────────────────

/**
 * Se leen todas las columnas: además de cruzar, hacen falta los valores actuales de
 * cada campo que el Excel puede modificar, para escribir solo lo que cambia y poder
 * mostrar "antes → después" en el detalle. (No depende de que ya existan las
 * columnas nuevas fuente_pauta / id_fuente.)
 */
export const COLUMNAS_INDICE = '*'

export interface LeadExistente {
  id: string
  phone?: string | null
  whatsapp_number?: string | null
  email?: string | null
  estado_de_lead?: string | null
  proceso?: string | null
  nombre_completo?: string | null
  primer_nombre?: string | null
  apellido?: string | null
  observaciones?: string | null
  direccion?: string | null
  acepta_oferta?: boolean | null
  d1?: string | null
  monotributo?: string | null
  experiencia_previa?: string | null
  [campo: string]: unknown
}

export interface IndiceLeads {
  leads: Map<string, LeadExistente>
  porClave: Map<string, Set<string>>
  /** Sufijos de 8 y 9 dígitos de claves completas (para Excel con número incompleto). */
  porSufijo: Map<string, Set<string>>
  porEmail: Map<string, Set<string>>
}

function agregar(m: Map<string, Set<string>>, k: string, id: string) {
  const s = m.get(k)
  if (s) s.add(id)
  else m.set(k, new Set([id]))
}

export function construirIndice(leads: LeadExistente[]): IndiceLeads {
  const idx: IndiceLeads = { leads: new Map(), porClave: new Map(), porSufijo: new Map(), porEmail: new Map() }
  for (const l of leads) {
    idx.leads.set(l.id, l)
    for (const raw of [l.phone, l.whatsapp_number]) {
      const t = analizarTelefono(raw)
      if (!t) continue
      agregar(idx.porClave, t.clave, l.id)
      if (t.argentino && t.clave.length === 10) {
        agregar(idx.porSufijo, t.clave.slice(-8), l.id)
        agregar(idx.porSufijo, t.clave.slice(-9), l.id)
      }
    }
    const e = texto(l.email)?.toLowerCase()
    if (e) agregar(idx.porEmail, e, l.id)
  }
  return idx
}

export type TipoCruce = 'telefono' | 'telefono_parcial' | 'email'

export interface Cruce {
  ids: string[]
  tipo: TipoCruce | null
}

export function buscarLead(f: FilaSellium, idx: IndiceLeads): Cruce {
  const exactos = new Set<string>()
  const parciales = new Set<string>()
  const t = f.telefono
  if (t) {
    idx.porClave.get(t.clave)?.forEach(id => exactos.add(id))
    if (t.argentino && t.clave.length === 10) {
      // Base con el número incompleto (68861520): clave de 8/9 dígitos = sufijo del Excel.
      for (let largo = LARGO_MIN_SUFIJO; largo < 10; largo++) {
        idx.porClave.get(t.clave.slice(-largo))?.forEach(id => { if (!exactos.has(id)) parciales.add(id) })
      }
    } else if (t.argentino && t.clave.length >= LARGO_MIN_SUFIJO) {
      // Excel incompleto, base completa.
      idx.porSufijo.get(t.clave)?.forEach(id => { if (!exactos.has(id)) parciales.add(id) })
    }
  }
  const porEmail = f.email ? idx.porEmail.get(f.email) : undefined

  const ids = new Set<string>([...exactos, ...parciales, ...(porEmail ?? [])])
  if (ids.size === 0) return { ids: [], tipo: null }
  const tipo: TipoCruce = exactos.size > 0 ? 'telefono' : parciales.size > 0 ? 'telefono_parcial' : 'email'
  return { ids: [...ids], tipo }
}

// ───────────────────────── Plan de carga ─────────────────────────

export type Accion =
  | { tipo: 'crear'; fila: FilaSellium; payload: Record<string, unknown> }
  | { tipo: 'actualizar'; fila: FilaSellium; lead: LeadExistente; cruce: TipoCruce; payload: Record<string, unknown>; estadoBloqueado: boolean }
  | { tipo: 'sin_cambios'; fila: FilaSellium; lead: LeadExistente; cruce: TipoCruce; estadoBloqueado: boolean }
  | { tipo: 'conductor'; fila: FilaSellium; lead: LeadExistente }
  | { tipo: 'conflicto'; fila: FilaSellium; motivo: string }
  | { tipo: 'invalida'; fila: FilaSellium; motivo: string }

/** Campo sin dato: null, undefined o texto vacío. false / "No" / 0 SÍ son datos. */
function vacio(v: unknown): boolean {
  return v == null || (typeof v === 'string' && v.trim() === '')
}

function esConductor(l: LeadExistente): boolean {
  const proceso = (l.proceso || '').toLowerCase()
  return l.estado_de_lead === 'Conductor' || proceso === 'convertido' || proceso === 'conductor'
}

function lineaCausal(causal: string): string {
  return `Causal de cierre: ${causal}`
}

/**
 * Texto con el que empieza la marca de recontacto en Observaciones. LeadsModule lo
 * busca para la tarjeta "Recontacto" (tieneAlertaRecontacto).
 */
export const MARCA_RECONTACTO_SELLIUM = 'Recontacto Sellium'

/** Lead que ya vino por Sellium (valor actual o el viejo 'fuente_Sellium'). */
function esFuenteSelliumLead(fuente: unknown): boolean {
  const f = (texto(fuente) || '').toLowerCase()
  return f === FUENTE_SELLIUM.toLowerCase() || f === FUENTE_SELLIUM_ANTERIOR.toLowerCase()
}

function lineaRecontacto(fecha: string | null, fuenteAnterior: string, estadoAnterior: string | null): string {
  const cuando = fecha ? ` (${fecha.split('-').reverse().join('/')})` : ''
  const estado = estadoAnterior ? ` Estado anterior: ${estadoAnterior}.` : ''
  return `${MARCA_RECONTACTO_SELLIUM}${cuando}: volvió a contactarse. Fuente anterior: ${fuenteAnterior}.${estado}`
}

/**
 * Creación del lead según el Excel: "Fecha y hora de alta" si viene; si no, "Llegó por
 * pauta el" (con hora); si no, "Fecha de creación" a las 00:00. fecha_carga = el día de
 * esa misma fecha.
 */
export function creacionDeFila(
  f: Pick<FilaSellium, 'fechaCreacion' | 'altaConHora' | 'llegadaPauta'>,
): { createdAt: string; fecha: string } | null {
  if (f.altaConHora) return { createdAt: f.altaConHora, fecha: f.altaConHora.slice(0, 10) }
  if (f.llegadaPauta) return { createdAt: f.llegadaPauta, fecha: f.llegadaPauta.slice(0, 10) }
  if (f.fechaCreacion) return { createdAt: createdAtDesdeFecha(f.fechaCreacion), fecha: f.fechaCreacion }
  return null
}

function payloadCreacion(f: FilaSellium, sedes: SedeRef[]): Record<string, unknown> {
  const p: Record<string, unknown> = {
    ...f.campos,
    nombre_completo: f.nombreCompleto || f.apellido || f.nombre || 'Sin nombre',
    fuente_de_lead: FUENTE_SELLIUM,
  }
  if (f.nombre) p.primer_nombre = f.nombre
  if (f.apellido) p.apellido = f.apellido
  if (f.email) p.email = f.email
  if (f.telefono) p.phone = telefonoParaGuardar(f.telefono)
  const creacion = creacionDeFila(f)
  if (creacion) {
    p.fecha_carga = creacion.fecha
    p.created_at = creacion.createdAt
  }
  if (f.estado.estado) p.estado_de_lead = f.estado.estado
  if (f.causal) p.observaciones = lineaCausal(f.causal)
  if (f.causal && p.estado_de_lead === ESTADO_DESCARTADO) p.motivo_descarte = motivoDesdeCausalSellium(f.causal)
  if (f.casillas.acepta_oferta) p.acepta_oferta = true
  // Casilla "Licencia D1": tiene licencia y su categoría es D1 (ver licenciaLead.ts).
  // Sin la casilla no se deduce nada: puede tener B1 o no tener licencia.
  if (f.casillas.d1) Object.assign(p, { d1: 'Si', licencia: 'Si', categoria_licencia: 'D1' })
  if (f.casillas.monotributo) p.monotributo = 'Si'
  if (f.casillas.experiencia_previa) p.experiencia_previa = 'Si'
  const sede = inferirSedeDeLead(f.ubicacion, sedes)
  if (sede) { p.sede_id = sede.id; p.sede = sede.nombre }
  return p
}

/**
 * Lead EXISTENTE (regla 2026-09-30): solo se completan campos VACÍOS del lead; lo que
 * ya tiene valor no se toca (un "No" o false también es un valor). Excepción:
 * created_at y fecha_carga, que siempre toman la "Fecha de creación" del Excel.
 */
function payloadActualizacion(
  f: FilaSellium, l: LeadExistente, sedes: SedeRef[],
): { payload: Record<string, unknown>; estadoBloqueado: boolean } {
  const p: Record<string, unknown> = {}
  const completar = (campo: string, valor: unknown) => {
    if (valor != null && valor !== '' && vacio(l[campo])) p[campo] = valor
  }

  // created_at: siempre (se compara por instante; la base lo devuelve en otro formato).
  const creacion = creacionDeFila(f)
  if (creacion && !mismoInstante(l.created_at, creacion.createdAt)) p.created_at = creacion.createdAt
  // fecha_carga: misma regla que created_at (guardan la misma fecha del Excel).
  if (creacion && !mismoInstante(l.fecha_carga, creacion.fecha)) p.fecha_carga = creacion.fecha

  // Columnas directas del Excel (zona, turno, edad, dirección, vehículo, pauta…).
  for (const [campo, valor] of Object.entries(f.campos)) completar(campo, valor)
  // Dirección cargada ahora: coordenadas en blanco para que se recalculen desde
  // la dirección (latitud/longitud es la única ubicación oficial, regla 2026-10-05).
  if (p.direccion !== undefined) {
    Object.assign(p, { latitud: null, longitud: null, direccion_geocode_estado: null, direccion_geocode_fecha: null })
  }

  // Nombres limpios como los deja la base (trigger leads_limpiar_nombres): un nombre que
  // es solo puntos (".", "....") queda vacío y no se propone en cada carga como cambio.
  completar('nombre_completo', nombrePersona(f.nombreCompleto))
  completar('primer_nombre', nombrePersona(f.nombre))
  completar('apellido', nombrePersona(f.apellido))
  completar('email', f.email)

  if (f.casillas.acepta_oferta) completar('acepta_oferta', true)
  if (f.casillas.d1) {
    completar('d1', 'Si')
    completar('licencia', 'Si')
    // Solo si el lead no dice que no tiene licencia: no se pisa un dato cargado a mano.
    if (estadoLicencia(l.licencia as string | null) !== 'no') completar('categoria_licencia', 'D1')
  }
  if (f.casillas.monotributo) completar('monotributo', 'Si')
  if (f.casillas.experiencia_previa) completar('experiencia_previa', 'Si')

  // Recontacto: el lead venía de otra fuente (Intercom, Web…) y vuelve por Sellium.
  const fuenteAnterior = texto(l.fuente_de_lead)
  const esRecontacto = !!fuenteAnterior && !esFuenteSelliumLead(fuenteAnterior)

  // Fuente: se completa si está vacía, y el valor viejo 'fuente_Sellium' se corrige
  // SIEMPRE a SELLIUM (pedido 2026-09-30: nunca debe quedar "fuente_Sellium").
  // En un recontacto también pasa a SELLIUM (pedido 2026-10-22).
  const fuenteActual = (fuenteAnterior || '').toLowerCase()
  if (fuenteActual === FUENTE_SELLIUM_ANTERIOR.toLowerCase() || esRecontacto) p.fuente_de_lead = FUENTE_SELLIUM
  else completar('fuente_de_lead', FUENTE_SELLIUM)

  if (f.ubicacion.sede && vacio(l.sede_id)) {
    const sede = inferirSedeDeLead(f.ubicacion, sedes)
    if (sede) { p.sede_id = sede.id; p.sede = sede.nombre }
  }

  // Estado (2026-11-02): se actualiza al de Sellium si es distinto, SALVO que el lead
  // ya esté en un estado que se maneja en Toshify (ESTADOS_PROTEGIDOS): ese no se pisa
  // y se informa como "no aplicado".
  let estadoBloqueado = false
  const nuevo = f.estado.estado
  if (nuevo && l.estado_de_lead !== nuevo) {
    if (estadoProtegido(l.estado_de_lead) || retrocedeDeDocumentos(l.estado_de_lead, nuevo) || faltanDocumentosSegunBot(l, nuevo)) {
      estadoBloqueado = true
    }
    else p.estado_de_lead = nuevo
  }
  // Pasa a Descartado por la causal de Sellium: se guarda también la categoría.
  if (f.causal && p.estado_de_lead === ESTADO_DESCARTADO) p.motivo_descarte = motivoDesdeCausalSellium(f.causal)

  if (esRecontacto) {
    // Se AGREGA a las observaciones que ya tenga (no se pisan), con la causal si viene.
    const lineas = [lineaRecontacto(f.fechaCreacion, fuenteAnterior!, texto(l.estado_de_lead))]
    if (f.causal) lineas.push(lineaCausal(f.causal))
    const previas = texto(l.observaciones)
    p.observaciones = previas ? `${previas}\n${lineas.join('\n')}` : lineas.join('\n')
  } else if (f.causal) {
    completar('observaciones', lineaCausal(f.causal))
  }

  return { payload: p, estadoBloqueado }
}

export interface PlanCarga {
  acciones: Accion[]
  crear: Extract<Accion, { tipo: 'crear' }>[]
  actualizar: Extract<Accion, { tipo: 'actualizar' }>[]
  sinCambios: Extract<Accion, { tipo: 'sin_cambios' }>[]
  conductores: Extract<Accion, { tipo: 'conductor' }>[]
  conflictos: Extract<Accion, { tipo: 'conflicto' }>[]
  invalidas: Extract<Accion, { tipo: 'invalida' }>[]
}

export function planificarCarga(
  filas: FilaSellium[], idx: IndiceLeads, sedes: SedeRef[],
): PlanCarga {
  // 1) Cruce de cada fila.
  const cruces = filas.map(f => ({ f, c: buscarLead(f, idx) }))

  // 2) Filas del archivo que compiten por el mismo lead o el mismo teléfono nuevo.
  const porDestino = new Map<string, number>()
  for (const { f, c } of cruces) {
    const destino = c.ids.length === 1 ? `lead:${c.ids[0]}` : c.ids.length === 0 && f.telefono ? `nuevo:${f.telefono.clave}` : null
    if (destino) porDestino.set(destino, (porDestino.get(destino) ?? 0) + 1)
  }

  const acciones: Accion[] = cruces.map(({ f, c }): Accion => {
    if (!f.telefono && !f.email) return { tipo: 'invalida', fila: f, motivo: 'Sin teléfono ni correo' }
    if (c.ids.length > 1) return { tipo: 'conflicto', fila: f, motivo: `Coincide con ${c.ids.length} leads distintos` }

    if (c.ids.length === 0) {
      if (f.telefono && (porDestino.get(`nuevo:${f.telefono.clave}`) ?? 0) > 1) {
        return { tipo: 'conflicto', fila: f, motivo: 'Teléfono repetido en el archivo' }
      }
      return { tipo: 'crear', fila: f, payload: payloadCreacion(f, sedes) }
    }

    const lead = idx.leads.get(c.ids[0])!
    if ((porDestino.get(`lead:${lead.id}`) ?? 0) > 1) {
      return { tipo: 'conflicto', fila: f, motivo: 'Varias filas del archivo apuntan al mismo lead' }
    }
    if (esConductor(lead)) return { tipo: 'conductor', fila: f, lead }
    const { payload, estadoBloqueado } = payloadActualizacion(f, lead, sedes)
    return Object.keys(payload).length === 0
      ? { tipo: 'sin_cambios', fila: f, lead, cruce: c.tipo!, estadoBloqueado }
      : { tipo: 'actualizar', fila: f, lead, cruce: c.tipo!, payload, estadoBloqueado }
  })

  return {
    acciones,
    crear: acciones.filter((a): a is Extract<Accion, { tipo: 'crear' }> => a.tipo === 'crear'),
    actualizar: acciones.filter((a): a is Extract<Accion, { tipo: 'actualizar' }> => a.tipo === 'actualizar'),
    sinCambios: acciones.filter((a): a is Extract<Accion, { tipo: 'sin_cambios' }> => a.tipo === 'sin_cambios'),
    conductores: acciones.filter((a): a is Extract<Accion, { tipo: 'conductor' }> => a.tipo === 'conductor'),
    conflictos: acciones.filter((a): a is Extract<Accion, { tipo: 'conflicto' }> => a.tipo === 'conflicto'),
    invalidas: acciones.filter((a): a is Extract<Accion, { tipo: 'invalida' }> => a.tipo === 'invalida'),
  }
}
