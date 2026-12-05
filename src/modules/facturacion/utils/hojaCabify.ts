// src/modules/facturacion/utils/hojaCabify.ts
// Hoja de Google de Cabify de cada grupo (Grupo CG y 44 Dreams).
//
//  - Al cerrar la semana se arman las filas de cada grupo con la facturación guardada y se
//    mandan al servidor (server-cabify-hoja.js), que las escribe con la cuenta de servicio.
//  - El Exportar del Preview Cabify descarga el mismo formato, por si hay que pegarlo a mano.
//
// Reglas:
//   - Cabify no acepta negativos: si el excedente es negativo se resta del importe de
//     contrato y el excedente queda en 0.
//   - Si el excedente negativo es mayor que el contrato, la fila va con 0 y 0 y queda
//     marcada para revisión (no debería pasar).
//   - Contrato de la semana completa (7 días) redondeado a ,00; con menos días, con centavos.
//   - El DNI va sin puntos, en todos los grupos.

import { supabase } from '../../../lib/supabase'
import { normalizeDni } from '../../../utils/normalizeDocuments'

/** Grupo con hoja de Cabify propia. */
export type GrupoHojaCabify = 'CG' | '44D'

/** Qué hoja usa un grupo de flota (razon_social), o null si no tiene hoja de Cabify. */
export function grupoHojaCabify(razonSocial: string | null | undefined): GrupoHojaCabify | null {
  const n = String(razonSocial || '').toUpperCase().replace(/\s+/g, ' ')
  if (n.includes('GRUPO CG')) return 'CG'
  if (/44 ?DREAMS?/.test(n)) return '44D'
  return null
}

export interface FilaPreviewParaHoja {
  conductor: string
  email: string
  patente: string
  dni: string
  importeContrato: number
  excedentes: number
  /** Ya viene marcada para revisión (negativo mayor que el contrato, ver ajustarNegativoCabify). */
  requiereRevision?: boolean
}

/** Fila lista para la hoja: montos sin negativos y DNI sin puntos. */
export type FilaHojaCabify = Omit<FilaPreviewParaHoja, 'requiereRevision'>

export interface ResultadoArmado {
  filas: FilaHojaCabify[]
  /** Filas con excedente negativo que se restó del contrato. */
  ajustadas: string[]
  /** Filas donde el negativo era mayor que el contrato: van en 0 y 0. */
  requierenRevision: string[]
  totalContrato: number
  totalExcedentes: number
}

function redondear2(n: number): number {
  return Math.round(n * 100) / 100
}

/**
 * Cabify no acepta negativos: el excedente negativo (saldo a favor) se resta del contrato
 * y el excedente queda en 0. Si el negativo es mayor que el contrato, van 0 y 0 y la fila
 * queda para revisión (se ajusta a mano).
 */
export function ajustarNegativoCabify(importeContrato: number, excedentes: number): {
  importeContrato: number
  excedentes: number
  ajustada: boolean
  requiereRevision: boolean
} {
  const importe = redondear2(Number(importeContrato) || 0)
  const exced = redondear2(Number(excedentes) || 0)
  if (exced >= 0 && importe >= 0) return { importeContrato: importe, excedentes: exced, ajustada: false, requiereRevision: false }
  if (exced < 0) {
    const neto = redondear2(importe + exced)
    if (neto >= 0) return { importeContrato: neto, excedentes: 0, ajustada: true, requiereRevision: false }
  }
  return { importeContrato: 0, excedentes: 0, ajustada: false, requiereRevision: true }
}

/** Aplica las reglas de Cabify a las filas del Preview. */
export function armarFilasHojaCabify(rows: FilaPreviewParaHoja[]): ResultadoArmado {
  const ajustadas: string[] = []
  const requierenRevision: string[] = []
  const filas = rows.map((r) => {
    const m = ajustarNegativoCabify(r.importeContrato, r.excedentes)
    if (m.ajustada) ajustadas.push(r.conductor)
    if (m.requiereRevision || r.requiereRevision) requierenRevision.push(r.conductor)
    return {
      conductor: (r.conductor || '').trim(),
      email: (r.email || '').trim(),
      patente: (r.patente || '').trim(),
      dni: normalizeDni(r.dni),
      importeContrato: m.importeContrato,
      excedentes: m.excedentes,
    }
  })
  const totalContrato = redondear2(filas.reduce((s, f) => s + f.importeContrato, 0))
  const totalExcedentes = redondear2(filas.reduce((s, f) => s + f.excedentes, 0))
  return { filas, ajustadas, requierenRevision, totalContrato, totalExcedentes }
}

/** Encabezados de la hoja de Cabify de cada grupo (A..J, más K METAFLOTA en CG). */
const ENCABEZADOS_BASE = [
  'Año', 'Semana Fact.', 'Fecha Inicial', 'Fecha Final', 'Conductor', 'Email', 'Patente',
]
const ENCABEZADOS_MONTOS = ['Importe Contrato', 'EXCEDENTES']
const ENCABEZADO_DOCUMENTO: Record<GrupoHojaCabify | 'OTRO', string> = {
  CG: 'DNI',
  '44D': 'CUIT', // así se llama la columna H en la hoja de 44 Dreams (lleva el DNI)
  OTRO: 'DNI',
}
/** METAFLOTA fija de Grupo CG (con el espacio final, igual que en la hoja). */
const METAFLOTA_CG = 'Buenos Aires '

const FORMATO_FECHA = 'd/m/yyyy'
const FORMATO_MONEDA = '"$"#,##0.00'

/** "YYYY-MM-DD" a número de fecha de Excel/Sheets (días desde 30/12/1899), sin husos. */
function serialDeFecha(fechaIso: string): number {
  const [a, m, d] = fechaIso.split('-').map(Number)
  return Math.round((Date.UTC(a, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000)
}

export interface ResultadoDescarga {
  nombreArchivo: string
  ajustadas: string[]
  requierenRevision: string[]
}

/**
 * Descarga el Excel con las mismas columnas, orden y formato que la hoja de Cabify del
 * grupo, listo para pegar a mano si el envío automático falla. Sin grupo con hoja
 * (todos los grupos, otra razón social) sale con A..J, sin METAFLOTA.
 * Las columnas que llena Cabify (#DO, horas, generado...) no van: pegarlas las pisaría.
 */
export async function descargarExcelHojaCabify(
  rows: FilaPreviewParaHoja[],
  grupo: GrupoHojaCabify | null,
  periodo: { anio: number; semana: number; fechaInicio: string; fechaFin: string },
): Promise<ResultadoDescarga> {
  const XLSX = await import('xlsx')
  const { filas, ajustadas, requierenRevision } = armarFilasHojaCabify(rows)
  const conMetaflota = grupo === 'CG'

  const encabezados = [
    ...ENCABEZADOS_BASE,
    ENCABEZADO_DOCUMENTO[grupo ?? 'OTRO'],
    ...ENCABEZADOS_MONTOS,
    ...(conMetaflota ? ['METAFLOTA'] : []),
  ]
  const ini = serialDeFecha(periodo.fechaInicio)
  const fin = serialDeFecha(periodo.fechaFin)
  const datos = filas.map((f) => [
    periodo.anio,
    periodo.semana,
    ini,
    fin,
    f.conductor,
    f.email,
    f.patente,
    f.dni,
    f.importeContrato,
    f.excedentes,
    ...(conMetaflota ? [METAFLOTA_CG] : []),
  ])
  const ws = XLSX.utils.aoa_to_sheet([encabezados, ...datos])

  // Formato fijo por columna: fechas como fecha, DNI como texto, montos como moneda.
  for (let r = 1; r <= datos.length; r++) {
    for (const c of [2, 3]) ws[XLSX.utils.encode_cell({ r, c })].z = FORMATO_FECHA
    const dni = ws[XLSX.utils.encode_cell({ r, c: 7 })]
    dni.t = 's'
    dni.v = String(dni.v ?? '')
    for (const c of [8, 9]) ws[XLSX.utils.encode_cell({ r, c })].z = FORMATO_MONEDA
  }
  ws['!cols'] = [6, 12, 14, 14, 30, 35, 12, 12, 16, 14, ...(conMetaflota ? [14] : [])]
    .map((wch) => ({ wch }))

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Facturación Cabify')
  const sufijo = grupo === 'CG' ? '_GrupoCG' : grupo === '44D' ? '_44Dreams' : ''
  const nombreArchivo = `Facturacion_Cabify${sufijo}_S${periodo.semana}_${periodo.anio}.xlsx`
  XLSX.writeFile(wb, nombreArchivo)
  return { nombreArchivo, ajustadas, requierenRevision }
}

/* ------------------------- Montos de la semana cerrada ------------------------- */

/**
 * Importe de contrato para Cabify: con la semana completa (7 días) va redondeado a ,00
 * (el precio diario x 7 deja centavos: 60.327,14 x 7 = 422.289,98 -> 422.290,00). Con
 * menos días va con sus centavos.
 */
export function contratoCabify(alquiler: number, dias: number): number {
  const monto = Number(alquiler) || 0
  return dias >= 7 ? Math.round(monto) : redondear2(monto)
}

/** Lo que hace falta de la facturación guardada de un conductor. */
export interface FacturaSemanaCabify {
  conductor_nombre: string
  conductor_dni: string
  vehiculo_patente?: string | null
  grupo_flota?: string | null
  subtotal_alquiler: number
  turnos_cobrados: number
  total_a_pagar: number
}

/**
 * Contrato y excedentes de una semana CERRADA, tomados de la facturación guardada al
 * cerrar (ya recalculada y revisada). No usa el saldo de hoy: después del cierre el saldo
 * ya incluye la deuda de la semana y los pagos de Cabify/DiDi, y se contaría dos veces.
 * Excedentes = total a pagar - alquiler (garantía/Toshipass, peajes, excesos, penalidades,
 * descuentos y saldo anterior).
 */
export function montosCabifySemanaCerrada(f: FacturaSemanaCabify): { importeContrato: number; excedentes: number } {
  const alquiler = Number(f.subtotal_alquiler) || 0
  return {
    importeContrato: contratoCabify(alquiler, Number(f.turnos_cobrados) || 0),
    excedentes: redondear2((Number(f.total_a_pagar) || 0) - alquiler),
  }
}

export interface EnvioSemanaCabify {
  periodoId: string
  anio: number
  semana: number
  fechaInicio: string // YYYY-MM-DD
  fechaFin: string // YYYY-MM-DD
  solicitante?: string
  grupos: Partial<Record<GrupoHojaCabify, FilaHojaCabify[]>>
  /** Conductores de cada grupo que van en 0 y 0 (negativo mayor que el contrato). */
  revision: Partial<Record<GrupoHojaCabify, string[]>>
}

/**
 * Arma las filas de cada grupo para la hoja de Cabify a partir de la facturación guardada,
 * en orden alfabético (igual que el Preview). Los conductores de otros grupos no van.
 */
export function armarEnvioSemanaCabify(
  facturas: FacturaSemanaCabify[],
  emailPorDni: Map<string, string>,
): { grupos: EnvioSemanaCabify['grupos']; revision: EnvioSemanaCabify['revision'] } {
  const porGrupo: Record<GrupoHojaCabify, FilaPreviewParaHoja[]> = { CG: [], '44D': [] }
  for (const f of facturas) {
    const grupo = grupoHojaCabify(f.grupo_flota)
    if (!grupo) continue
    porGrupo[grupo].push({
      conductor: f.conductor_nombre || '',
      email: emailPorDni.get(normalizeDni(f.conductor_dni)) || '',
      patente: f.vehiculo_patente || '',
      dni: f.conductor_dni || '',
      ...montosCabifySemanaCerrada(f),
    })
  }
  const grupos: EnvioSemanaCabify['grupos'] = {}
  const revision: EnvioSemanaCabify['revision'] = {}
  for (const g of ['CG', '44D'] as GrupoHojaCabify[]) {
    const ordenadas = [...porGrupo[g]].sort((a, b) => a.conductor.localeCompare(b.conductor, 'es'))
    const armado = armarFilasHojaCabify(ordenadas)
    grupos[g] = armado.filas
    revision[g] = armado.requierenRevision
  }
  return { grupos, revision }
}

/* ------------------------------ Envío al servidor ------------------------------ */

export interface EstadoGrupoHojaCabify {
  grupo: GrupoHojaCabify
  nombre: string
  estado: 'sin_envio' | 'pendiente' | 'enviando' | 'ok' | 'error'
  error: string | null
  nota: string | null
  reintentable: boolean
  intentos: number
  rango: string | null
  filasRevision: string[]
  enviadoEn: string | null
}

export interface EstadoHojaCabify {
  ok: boolean
  motivo?: string
  cerrado?: boolean
  /** La semana cerró con el envío automático ya activo: un grupo sin envío es un problema. */
  reclamar?: boolean
  grupos?: EstadoGrupoHojaCabify[]
}

async function tokenSesion(): Promise<string | null> {
  const { data: { session } } = await supabase.auth.getSession()
  return session?.access_token ?? null
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Manda la semana al servidor. Una vez que el servidor la recibe, el envío es suyo: lo
 * termina aunque se cierre la pestaña. Si no llega (sin internet, servidor reiniciando),
 * reintenta hasta 3 veces antes de devolver el error.
 */
export async function enviarSemanaHojaCabify(envio: EnvioSemanaCabify): Promise<{ ok: boolean; motivo?: string; desactivado?: boolean }> {
  let ultimoMotivo = ''
  for (const pausa of [0, 3000, 10000]) {
    if (pausa) await esperar(pausa)
    try {
      const token = await tokenSesion()
      if (!token) return { ok: false, motivo: 'Tu sesión venció. Volvé a iniciar sesión y reintentá el envío.' }
      const res = await fetch('/api/cabify-hoja/enviar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(envio),
      })
      const cuerpo = (await res.json().catch(() => ({}))) as { ok?: boolean; motivo?: string; desactivado?: boolean }
      if (res.ok) return { ok: true, desactivado: !!cuerpo.desactivado }
      ultimoMotivo = cuerpo.motivo || `El servidor respondió ${res.status}.`
      if (res.status < 500) return { ok: false, motivo: ultimoMotivo } // datos o permisos: no sirve reintentar
    } catch {
      ultimoMotivo = 'No hubo conexión con el servidor (¿se cortó internet?).'
    }
  }
  return { ok: false, motivo: ultimoMotivo }
}

/** Cómo quedó el envío a la hoja de Cabify de cada grupo para un período. */
export async function estadoHojaCabify(periodoId: string): Promise<EstadoHojaCabify> {
  try {
    const token = await tokenSesion()
    if (!token) return { ok: false, motivo: 'Sesión vencida' }
    const res = await fetch(`/api/cabify-hoja/estado?periodoId=${encodeURIComponent(periodoId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    const cuerpo = (await res.json().catch(() => ({ ok: false }))) as EstadoHojaCabify
    return res.ok ? cuerpo : { ok: false, motivo: cuerpo.motivo || `El servidor respondió ${res.status}.` }
  } catch {
    return { ok: false, motivo: 'No hubo conexión con el servidor.' }
  }
}

/* ------------------------ Pagos desde la hoja de Cabify ------------------------ */

/** Una fila de la hoja de solo lectura de Cabify (lo que Cabify descontó esa semana). */
export interface FilaPagoHojaCabify {
  fila: number
  conductor: string
  email: string
  patente: string
  dni: string
  importeContrato: number
  excedentes: number
  disponible: number
  descontado: number
  saldo: number
  /** Por qué la fila no se puede cargar (sin DNI, monto que no es número…). null = está bien. */
  motivo: string | null
  conductorId: string | null
  sedeId: string | null
}

export interface PagosGrupoHojaCabify {
  grupo: GrupoHojaCabify
  nombre: string
  ok: boolean
  error?: string
  filas: FilaPagoHojaCabify[]
  /** Filas que mandamos a la hoja editable al cerrar la semana (null: no hubo envío). */
  enviadas: number | null
  /** Conductores que mandamos y Cabify todavía no cargó. */
  faltan: Array<{ conductor: string; dni: string }>
}

export interface PagosHojaCabify {
  ok: boolean
  motivo?: string
  grupos?: PagosGrupoHojaCabify[]
}

/** Lee lo que Cabify cargó para la semana en sus hojas de solo lectura (Grupo CG y 44 Dreams). */
export async function leerPagosHojaCabify(semana: number, anio: number, periodoId: string | null): Promise<PagosHojaCabify> {
  try {
    const token = await tokenSesion()
    if (!token) return { ok: false, motivo: 'Tu sesión venció. Volvé a iniciar sesión.' }
    const params = new URLSearchParams({ semana: String(semana), anio: String(anio), periodoId: periodoId || '' })
    const res = await fetch(`/api/cabify-hoja/pagos?${params}`, { headers: { Authorization: `Bearer ${token}` } })
    const cuerpo = (await res.json().catch(() => ({ ok: false }))) as PagosHojaCabify
    if (!res.ok) return { ok: false, motivo: cuerpo.motivo || `El servidor respondió ${res.status}.` }
    return cuerpo
  } catch {
    return { ok: false, motivo: 'No hubo conexión con el servidor.' }
  }
}
