/**
 * Facturación Cabify: escribe la semana cerrada en la hoja de Google de Cabify de cada grupo.
 *
 * Reemplaza lo que hacía Gandhy a mano: exportar el Preview Cabify y pegar las columnas
 * al final de la hoja editable de Cabify (una por grupo). Lo hace la cuenta de servicio
 * de Google (GOOGLE_SERVICE_ACCOUNT_*), que tiene que ser EDITORA de cada hoja.
 *
 * Flujo:
 *   1. Al cerrar el período, la app arma las filas de cada grupo (con la facturación ya
 *      recalculada y revisada) y las manda a POST /api/cabify-hoja/enviar.
 *   2. El servidor las guarda en cabify_hoja_envios y responde enseguida. Desde ahí el envío
 *      es del servidor: termina aunque se cierre la pestaña o se corte internet del usuario.
 *   3. Escribe cada grupo en su hoja en UNA sola operación de Google (formato, valores y
 *      filtro juntos): o queda todo escrito o no queda nada, nunca a medias.
 *   4. Si falla por conexión o porque Google no respondió, reintenta solo (al momento y
 *      cada 5 minutos, hasta MAX_INTENTOS). Si falla por algo que hay que arreglar (permisos,
 *      hoja no encontrada, falta una semana en la hoja), queda en error con el motivo.
 *   5. GET /api/cabify-hoja/estado dice cómo quedó cada grupo; la app avisa si hay error y
 *      ofrece "Volver a realizar envío Cabify" (vuelve a llamar a /enviar).
 *
 * Nunca duplica: un grupo que ya quedó enviado no se vuelve a escribir, y antes de escribir
 * se revisa la hoja: si la semana ya está, se marca como enviada sin tocar nada. Además la
 * última semana de la hoja tiene que ser justo la anterior (semana ISO: 52 -> 53 -> 1).
 *
 * Escribe solo las columnas que llena Toshify (A..J, y K METAFLOTA en Grupo CG). No toca
 * las filas existentes ni las columnas de Cabify. El filtro de la hoja queda igual: solo se
 * extiende su rango para que incluya las filas nuevas.
 *
 * Hojas en el .env (ID o URL), así se pasa de las copias de prueba a producción sin tocar código:
 *   CABIFY_HOJA_CG_ID,  CABIFY_HOJA_CG_GID  (pestaña, por defecto 0 = "Semanal")
 *   CABIFY_HOJA_44D_ID, CABIFY_HOJA_44D_GID (pestaña, por defecto 0 = "Estado Semanal - Saldo a pagar")
 *   CABIFY_HOJA_DESDE  (YYYY-MM-DD) semanas cerradas desde ese día cuentan como "falta enviar"
 *                      si no tienen envío. Las cerradas antes no se reclaman.
 *   CABIFY_HOJA_AUTO=0 apaga los reintentos automáticos.
 *
 * Lo monta server.js en producción y vite.config.ts en desarrollo. Los reintentos
 * automáticos los arranca solo server.js (iniciarReintentosCabifyHoja).
 */
import express from 'express'
import { google } from 'googleapis'
import { requireUsuario } from './server-cabify.js'

/* ------------------------------ Configuración ------------------------------ */

const DIA_MS = 86_400_000
const MAX_INTENTOS = 6
const REINTENTO_CADA_MIN = 5
/** Un envío "enviando" sin novedades por más de esto se da por cortado (el servidor se reinició). */
const ENVIANDO_VENCIDO_MS = 10 * 60 * 1000

/**
 * Columnas que escribe Toshify, en orden, a partir de la columna A.
 * Grupo CG tiene además METAFLOTA en la K; en 44 Dreams la K ya es de Cabify.
 */
const GRUPOS = {
  CG: {
    nombre: 'Grupo CG',
    envId: 'CABIFY_HOJA_CG_ID',
    envGid: 'CABIFY_HOJA_CG_GID',
    metaflota: 'Buenos Aires ', // con el espacio final, igual que las filas que ya están
  },
  '44D': {
    nombre: '44 Dreams',
    envId: 'CABIFY_HOJA_44D_ID',
    envGid: 'CABIFY_HOJA_44D_GID',
    metaflota: null,
  },
}

function idDeHoja(valor) {
  if (!valor) return null
  const m = String(valor).match(/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)
  return m ? m[1] : String(valor).trim()
}

function configGrupo(grupo) {
  const g = GRUPOS[grupo]
  if (!g) return null
  const spreadsheetId = idDeHoja(process.env[g.envId])
  const gid = Number(process.env[g.envGid] ?? 0)
  return { ...g, grupo, spreadsheetId, gid: Number.isFinite(gid) ? gid : 0 }
}

function sheetsCliente() {
  const clientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL
  const privateKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/g, '\n')
  if (!clientEmail || !privateKey) {
    throw new ErrorEnvio('El servidor no tiene cargadas las credenciales de Google (cuenta de servicio). Avisá a sistemas.', false)
  }
  const auth = new google.auth.GoogleAuth({
    credentials: { client_email: clientEmail, private_key: privateKey },
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  })
  return google.sheets({ version: 'v4', auth })
}

/* -------------------------------- Supabase --------------------------------- */

/** Llamada a la API REST de Supabase con la service role. */
async function db(ruta, { method = 'GET', body, prefer } = {}) {
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Falta VITE_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en el .env del servidor')
  const res = await fetch(`${url}/rest/v1/${ruta}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const texto = await res.text()
  if (!res.ok) {
    if (res.status === 404 && texto.includes('cabify_hoja_envios')) {
      throw new Error('Falta crear la tabla cabify_hoja_envios (sql/cabify_hoja_envios.sql)')
    }
    throw new Error(`Supabase ${res.status}: ${texto.slice(0, 300)}`)
  }
  return texto ? JSON.parse(texto) : null
}

const ahora = () => new Date().toISOString()

async function actualizarEnvio(id, cambios) {
  await db(`cabify_hoja_envios?id=eq.${id}`, { method: 'PATCH', body: { ...cambios, updated_at: ahora() } })
}

/* --------------------------------- Fechas ---------------------------------- */

/** "YYYY-MM-DD" -> número de fecha de Google Sheets (días desde 30/12/1899). */
function serialDeFecha(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / DIA_MS)
}

/** Número de fecha de Google Sheets -> "YYYY-MM-DD". */
function fechaDeSerial(serial) {
  return new Date(Date.UTC(1899, 11, 30) + Math.round(serial) * DIA_MS).toISOString().slice(0, 10)
}

/** Semana ISO de una fecha "YYYY-MM-DD" (igual que src/utils/semanaISO.ts). */
function semanaISO(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d))
  const diaSemana = t.getUTCDay() || 7
  t.setUTCDate(t.getUTCDate() + 4 - diaSemana)
  const anio = t.getUTCFullYear()
  const semana = Math.ceil(((t.getTime() - Date.UTC(anio, 0, 1)) / DIA_MS + 1) / 7)
  return { semana, anio }
}

/** Lunes y domingo ("YYYY-MM-DD") de una semana ISO. */
function rangoSemanaISO(semana, anio) {
  const cuatroEnero = new Date(Date.UTC(anio, 0, 4))
  const lunes1 = cuatroEnero.getTime() - ((cuatroEnero.getUTCDay() || 7) - 1) * DIA_MS
  const inicio = new Date(lunes1 + (semana - 1) * 7 * DIA_MS)
  const fin = new Date(inicio.getTime() + 6 * DIA_MS)
  return { inicio: inicio.toISOString().slice(0, 10), fin: fin.toISOString().slice(0, 10) }
}

/** Semana ISO siguiente a la que empieza el lunes dado. Resuelve 52 -> 53 -> 1 por fechas. */
function semanaSiguiente(lunesIso) {
  const [y, m, d] = lunesIso.split('-').map(Number)
  const siguiente = new Date(Date.UTC(y, m - 1, d) + 7 * DIA_MS).toISOString().slice(0, 10)
  return semanaISO(siguiente)
}

/* --------------------------------- Errores --------------------------------- */

class ErrorValidacion extends Error {}

/** Error de envío con mensaje para el usuario. reintentable: se puede resolver solo. */
class ErrorEnvio extends Error {
  constructor(mensaje, reintentable) {
    super(mensaje)
    this.reintentable = reintentable
  }
}

const CODIGOS_RED = new Set(['ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'EPIPE', 'UND_ERR_CONNECT_TIMEOUT'])

/** Traduce un error de Google o de red a un mensaje para el usuario. */
function explicarError(err, cfg) {
  if (err instanceof ErrorEnvio) return err
  const status = Number(err?.code ?? err?.response?.status ?? err?.status)
  const codigoRed = err?.code && typeof err.code === 'string' ? err.code : err?.cause?.code
  const cuenta = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || 'la cuenta de servicio de Toshify'
  const nombre = cfg?.nombre || 'Cabify'
  if (status === 403) {
    return new ErrorEnvio(`Toshify no tiene permiso para editar la hoja de ${nombre}. Hay que compartirla como Editora con ${cuenta}.`, false)
  }
  if (status === 404) {
    return new ErrorEnvio(`No se encontró la hoja de ${nombre}: puede que la hayan borrado, movido o cambiado. Revisá el enlace configurado.`, false)
  }
  if (status === 400) {
    return new ErrorEnvio(`Google rechazó la escritura en la hoja de ${nombre} (${err?.message || 'pedido inválido'}). Puede que hayan cambiado la estructura de la hoja.`, false)
  }
  if (status === 429) {
    return new ErrorEnvio(`Google está limitando los pedidos en este momento. Se reintenta solo en unos minutos.`, true)
  }
  if (status >= 500 || CODIGOS_RED.has(codigoRed) || /fetch failed|network|socket|timeout/i.test(String(err?.message))) {
    return new ErrorEnvio(`No hubo conexión con Google para escribir en la hoja de ${nombre}. Se reintenta solo en unos minutos.`, true)
  }
  return new ErrorEnvio(`Error inesperado al escribir en la hoja de ${nombre}: ${err?.message || String(err)}`, true)
}

/* ------------------------------- Validación -------------------------------- */

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/

function redondear2(n) {
  return Math.round(n * 100) / 100
}

/** Valida las filas de un grupo y devuelve las limpias. Tira ErrorValidacion si algo falla. */
function validarFilas(filas, nombreGrupo) {
  if (!Array.isArray(filas)) throw new ErrorValidacion(`${nombreGrupo}: faltan las filas`)
  if (filas.length > 500) throw new ErrorValidacion(`${nombreGrupo}: demasiadas filas en un solo envío`)
  return filas.map((f, i) => {
    const n = i + 1
    const texto = (v) => (typeof v === 'string' ? v.trim() : '')
    const conductor = texto(f?.conductor)
    if (!conductor) throw new ErrorValidacion(`${nombreGrupo}, fila ${n}: falta el conductor`)
    const dni = texto(f?.dni)
    if (dni && !/^\d+$/.test(dni)) throw new ErrorValidacion(`${nombreGrupo}, ${conductor}: el DNI tiene que ser solo números`)
    const importe = f?.importeContrato
    const excedentes = f?.excedentes
    if (typeof importe !== 'number' || !Number.isFinite(importe) || importe < 0) {
      throw new ErrorValidacion(`${nombreGrupo}, ${conductor}: importe de contrato inválido o negativo`)
    }
    if (typeof excedentes !== 'number' || !Number.isFinite(excedentes) || excedentes < 0) {
      throw new ErrorValidacion(`${nombreGrupo}, ${conductor}: excedentes inválidos o negativos`)
    }
    return {
      conductor,
      email: texto(f?.email),
      patente: texto(f?.patente),
      dni,
      importeContrato: redondear2(importe),
      excedentes: redondear2(excedentes),
    }
  })
}

/* ----------------------------- Lectura de hoja ----------------------------- */

/**
 * Lee la pestaña y arma el plan: en qué fila escribir y si la semana se puede cargar.
 * Devuelve { yaCargada } si la semana ya está, o el plan. Tira ErrorEnvio si no se puede.
 */
async function planificar(sheets, cfg, envio) {
  if (!cfg.spreadsheetId) {
    throw new ErrorEnvio(`El servidor no tiene configurada la hoja de ${cfg.nombre} (${cfg.envId}). Avisá a sistemas.`, false)
  }
  const meta = await sheets.spreadsheets.get({
    spreadsheetId: cfg.spreadsheetId,
    fields: 'properties(title),sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)),basicFilter)',
  })
  const hoja = meta.data.sheets?.find((s) => s.properties?.sheetId === cfg.gid)
  if (!hoja) {
    throw new ErrorEnvio(`No se encontró la pestaña de la semana en la hoja de ${cfg.nombre} (puede que la hayan renombrado o borrado).`, false)
  }
  const titulo = hoja.properties.title

  // Valores sin formato: fechas como número, montos como número. No dependen del filtro.
  const lectura = await sheets.spreadsheets.values.get({
    spreadsheetId: cfg.spreadsheetId,
    range: `'${titulo.replace(/'/g, "''")}'!A2:J`,
    valueRenderOption: 'UNFORMATTED_VALUE',
  })
  const filas = lectura.data.values || []

  let ultimaIdx = -1
  for (let i = filas.length - 1; i >= 0; i -= 1) {
    if ((filas[i] || []).some((v) => v !== '' && v != null)) { ultimaIdx = i; break }
  }
  const ultimaFila = ultimaIdx >= 0 ? ultimaIdx + 2 : 1 // fila real en la hoja (A2 = índice 0)

  // ¿La semana ya está cargada? Entonces no se escribe de nuevo.
  const yaCargadas = filas.filter((f) => Number(f?.[0]) === envio.anio && Number(f?.[1]) === envio.semana).length
  if (yaCargadas > 0) return { yaCargada: true, cantidad: yaCargadas }

  if (ultimaIdx >= 0) {
    const ultima = filas[ultimaIdx]
    const ultimaAnio = Number(ultima[0])
    const ultimaSemana = Number(ultima[1])
    const ultimaInicio = typeof ultima[2] === 'number' ? fechaDeSerial(ultima[2]) : null
    if (!Number.isInteger(ultimaAnio) || !Number.isInteger(ultimaSemana) || !ultimaInicio) {
      throw new ErrorEnvio(`La última fila con datos de la hoja de ${cfg.nombre} (fila ${ultimaFila}) no tiene año, semana o fecha válidos. Hay que revisarla antes de reintentar.`, false)
    }
    const esperada = semanaSiguiente(ultimaInicio)
    if (esperada.anio !== envio.anio || esperada.semana !== envio.semana) {
      throw new ErrorEnvio(
        `En la hoja de ${cfg.nombre} la última semana cargada es la ${ultimaSemana}/${ultimaAnio}: ` +
        `falta cargar la ${esperada.semana}/${esperada.anio} antes de la ${envio.semana}/${envio.anio}. No se escribió nada.`,
        false,
      )
    }
  }

  // Formato de la última fila cargada (fechas, $, fuente, alineación), para repetirlo en las
  // nuevas. Se lee y se escribe celda por celda: copiar con copyPaste falla si esa fila está
  // oculta por el filtro (44 Dreams filtra las semanas viejas).
  let formatos = []
  if (ultimaIdx >= 0) {
    const fmt = await sheets.spreadsheets.get({
      spreadsheetId: cfg.spreadsheetId,
      ranges: [`'${titulo.replace(/'/g, "''")}'!A${ultimaFila}:K${ultimaFila}`],
      includeGridData: true,
      fields: 'sheets(data(rowData(values(userEnteredFormat))))',
    })
    formatos = fmt.data.sheets?.[0]?.data?.[0]?.rowData?.[0]?.values?.map((v) => v?.userEnteredFormat ?? null) ?? []
  }

  return {
    yaCargada: false,
    formatos,
    pestania: titulo,
    hojaTitulo: meta.data.properties?.title,
    sheetId: cfg.gid,
    ultimaFilaConDatos: ultimaFila,
    filaDesde: ultimaFila + 1,
    filaHasta: ultimaFila + envio.filas.length,
    rowCount: hoja.properties.gridProperties?.rowCount ?? 0,
    basicFilter: hoja.basicFilter ?? null,
  }
}

/** Columna en letra (0 = A). */
function letra(col) {
  let s = ''
  let n = col + 1
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26) }
  return s
}

/* --------------------------------- Escritura -------------------------------- */

/**
 * Celda para updateCells: número como número y texto como texto (sin interpretar comas),
 * con el formato de la misma columna en la última fila cargada.
 */
function celda(v, formato) {
  const valor = typeof v === 'number' ? { numberValue: v } : { stringValue: String(v ?? '') }
  return formato ? { userEnteredValue: valor, userEnteredFormat: formato } : { userEnteredValue: valor }
}

/**
 * Escribe las filas en UNA sola operación (batchUpdate): si algo falla, Google no aplica
 * nada. Así nunca quedan filas a medias, con valores sin formato o el filtro sin extender.
 */
async function escribir(sheets, cfg, envio, plan) {
  // Lunes y domingo de la semana ISO (la tabla guarda año y semana; /enviar ya validó las fechas).
  const { inicio, fin } = rangoSemanaISO(envio.semana, envio.anio)
  const inicioSerial = serialDeFecha(inicio)
  const finSerial = serialDeFecha(fin)
  const conMetaflota = cfg.metaflota != null
  const ultimaCol = conMetaflota ? 10 : 9 // K o J
  const { filaDesde, filaHasta, sheetId } = plan

  const filasCeldas = envio.filas.map((f) => {
    const fila = [envio.anio, envio.semana, inicioSerial, finSerial, f.conductor, f.email, f.patente, f.dni, f.importeContrato, f.excedentes]
    if (conMetaflota) fila.push(cfg.metaflota)
    return { values: fila.map((v, col) => celda(v, plan.formatos[col])) }
  })

  const pedidos = []
  // Si la pestaña no tiene filas suficientes, se agregan al final.
  if (filaHasta > plan.rowCount) {
    pedidos.push({ appendDimension: { sheetId, dimension: 'ROWS', length: filaHasta - plan.rowCount } })
  }
  // Valores y formato (DNI como texto; fechas y montos como número con el formato de la
  // última fila cargada).
  pedidos.push({
    updateCells: {
      start: { sheetId, rowIndex: filaDesde - 1, columnIndex: 0 },
      rows: filasCeldas,
      fields: plan.formatos.length > 0 ? 'userEnteredValue,userEnteredFormat' : 'userEnteredValue',
    },
  })
  // El filtro queda igual; solo se extiende para que abarque las filas nuevas.
  const bf = plan.basicFilter
  if (bf?.range && (bf.range.endRowIndex ?? 0) < filaHasta) {
    const filtro = { range: { ...bf.range, sheetId, endRowIndex: filaHasta } }
    if (bf.sortSpecs) filtro.sortSpecs = bf.sortSpecs
    if (bf.filterSpecs) filtro.filterSpecs = bf.filterSpecs
    else if (bf.criteria) filtro.criteria = bf.criteria
    pedidos.push({ setBasicFilter: { filter: filtro } })
  }

  await sheets.spreadsheets.batchUpdate({ spreadsheetId: cfg.spreadsheetId, requestBody: { requests: pedidos } })
  return `'${plan.pestania}'!A${filaDesde}:${letra(ultimaCol)}${filaHasta}`
}

/* ------------------------------ Procesamiento ------------------------------ */

const esperar = (ms) => new Promise((r) => setTimeout(r, ms))
const enCurso = new Set() // ids que este proceso está escribiendo

/**
 * Toma un envío y lo escribe. Solo lo toma si sigue pendiente (o con error, o "enviando"
 * vencido): si otro proceso ya lo tomó, no hace nada. Reintenta al momento los cortes de red.
 */
async function procesarEnvio(id) {
  if (enCurso.has(id)) return
  enCurso.add(id)
  try {
    // Se toma en dos pasos: PostgREST rechaza un PATCH con or(...) sobre updated_at
    // ("column updated_at does not exist"), aunque el mismo filtro anda en un GET.
    const vencido = new Date(Date.now() - ENVIANDO_VENCIDO_MS).toISOString()
    const tomar = (filtro) => db(`cabify_hoja_envios?id=eq.${id}&${filtro}`, {
      method: 'PATCH', body: { estado: 'enviando', updated_at: ahora() }, prefer: 'return=representation',
    })
    const envio = (await tomar('estado=in.(pendiente,error)'))?.[0]
      ?? (await tomar(`estado=eq.enviando&updated_at=lt.${vencido}`))?.[0]
    if (!envio) {
      console.log(`[cabify-hoja] Envío ${id}: ya lo está procesando otro proceso o ya terminó`)
      return
    }
    const cfg = configGrupo(envio.grupo)
    let intentos = envio.intentos || 0

    for (const pausa of [0, 15_000, 45_000]) {
      if (pausa) await esperar(pausa)
      intentos += 1
      try {
        if (!envio.filas?.length) {
          await actualizarEnvio(id, { estado: 'ok', intentos, error: null, reintentable: false, nota: 'No hubo conductores de este grupo en la semana.', enviado_en: ahora() })
          return
        }
        const sheets = sheetsCliente()
        const plan = await planificar(sheets, cfg, envio)
        if (plan.yaCargada) {
          await actualizarEnvio(id, { estado: 'ok', intentos, error: null, reintentable: false, nota: `La semana ya estaba cargada en la hoja (${plan.cantidad} filas): no se volvió a escribir.`, enviado_en: ahora() })
          console.log(`[cabify-hoja] ${cfg.nombre} S${envio.semana}/${envio.anio}: ya estaba cargada, no se escribió`)
          return
        }
        const rango = await escribir(sheets, cfg, envio, plan)
        await actualizarEnvio(id, { estado: 'ok', intentos, error: null, reintentable: false, rango, nota: null, enviado_en: ahora() })
        console.log(`[cabify-hoja] ${cfg.nombre} S${envio.semana}/${envio.anio}: ${envio.filas.length} filas en ${plan.hojaTitulo} ${rango}`)
        return
      } catch (err) {
        const e = explicarError(err, cfg)
        console.error(`[cabify-hoja] ${cfg.nombre} S${envio.semana}/${envio.anio} intento ${intentos}:`, err?.message || err)
        if (!e.reintentable || intentos >= MAX_INTENTOS) {
          await actualizarEnvio(id, { estado: 'error', intentos, error: e.message, reintentable: e.reintentable && intentos < MAX_INTENTOS })
          return
        }
        // Reintentable: se guarda el motivo por si el proceso se corta, y se reintenta.
        await actualizarEnvio(id, { estado: 'enviando', intentos, error: e.message, reintentable: true }).catch(() => {})
      }
    }
    // Se agotaron los reintentos inmediatos: queda en error y lo retoma el reintento automático.
    await actualizarEnvio(id, { estado: 'error', intentos, reintentable: intentos < MAX_INTENTOS })
  } catch (err) {
    console.error('[cabify-hoja] No se pudo procesar el envío', id, err?.message || err)
  } finally {
    enCurso.delete(id)
  }
}

/** Grupos con hoja configurada en este servidor. */
function gruposConfigurados() {
  return Object.keys(GRUPOS).map(configGrupo).filter((c) => c.spreadsheetId)
}

/* ---------------------------------- Rutas ---------------------------------- */

// express() y no Router(): en desarrollo vite lo monta como middleware suelto y sin la app
// de express no existirían req.query ni res.status/res.json (igual que cresiumRouter).
export const cabifyHojaRouter = express()
cabifyHojaRouter.use(express.json({ limit: '2mb' }))

/**
 * POST /enviar  { periodoId, anio, semana, fechaInicio, fechaFin, grupos: { CG: filas[], '44D': filas[] } }
 * Guarda el envío de cada grupo y lo procesa en segundo plano. Responde enseguida.
 * Un grupo ya enviado no se toca (no duplica); uno con error se reintenta con las filas nuevas.
 */
cabifyHojaRouter.post('/enviar', async (req, res) => {
  try {
    const usuario = await requireUsuario(req, res)
    if (!usuario) return
    const { periodoId, anio, semana, fechaInicio, fechaFin, grupos, solicitante } = req.body || {}
    if (!/^[0-9a-f-]{36}$/i.test(String(periodoId || ''))) return res.status(400).json({ ok: false, motivo: 'Período inválido' })
    if (!Number.isInteger(anio) || !Number.isInteger(semana) || !FECHA_RE.test(fechaInicio || '') || !FECHA_RE.test(fechaFin || '')) {
      return res.status(400).json({ ok: false, motivo: 'Año, semana o fechas inválidos' })
    }
    const rango = rangoSemanaISO(semana, anio)
    if (rango.inicio !== fechaInicio || rango.fin !== fechaFin) {
      return res.status(400).json({ ok: false, motivo: `Las fechas no corresponden a la semana ${semana}/${anio}` })
    }
    const [periodo] = await db(`periodos_facturacion?id=eq.${periodoId}&select=id,semana,anio,fecha_inicio,fecha_fin,estado`)
    if (!periodo) return res.status(404).json({ ok: false, motivo: 'No se encontró el período' })
    if (String(periodo.estado).toLowerCase() !== 'cerrado') {
      return res.status(409).json({ ok: false, motivo: 'Solo se envía a la hoja de Cabify una semana cerrada.' })
    }
    if (Number(periodo.semana) !== semana || Number(periodo.anio) !== anio || periodo.fecha_inicio !== fechaInicio) {
      return res.status(400).json({ ok: false, motivo: 'Los datos no corresponden al período indicado' })
    }

    const configurados = gruposConfigurados()
    if (configurados.length === 0) {
      // Envío a la hoja todavía no activado en este servidor (faltan los IDs de las hojas):
      // no es un error, no hay nada que enviar.
      return res.json({ ok: true, desactivado: true })
    }

    // Validar todo antes de guardar nada.
    const filasPorGrupo = {}
    try {
      for (const cfg of configurados) filasPorGrupo[cfg.grupo] = validarFilas(grupos?.[cfg.grupo] ?? [], cfg.nombre)
    } catch (err) {
      if (err instanceof ErrorValidacion) return res.status(400).json({ ok: false, motivo: err.message })
      throw err
    }
    const revision = (body) => (Array.isArray(body) ? body.filter((x) => typeof x === 'string') : [])

    const ids = []
    for (const cfg of configurados) {
      const base = `cabify_hoja_envios?periodo_id=eq.${periodoId}&grupo=eq.${cfg.grupo}&hoja_id=eq.${cfg.spreadsheetId}`
      const [existente] = await db(`${base}&select=id,estado,updated_at`)
      const datos = {
        anio, semana,
        filas: filasPorGrupo[cfg.grupo],
        filas_revision: revision(req.body?.revision?.[cfg.grupo]),
        solicitado_por: usuario.id,
        solicitado_por_nombre: typeof solicitante === 'string' ? solicitante.slice(0, 120) : (usuario.email || null),
      }
      if (!existente) {
        const creados = await db('cabify_hoja_envios?on_conflict=periodo_id,grupo,hoja_id', {
          method: 'POST',
          body: { periodo_id: periodoId, grupo: cfg.grupo, hoja_id: cfg.spreadsheetId, estado: 'pendiente', ...datos },
          prefer: 'return=representation,resolution=ignore-duplicates',
        })
        if (creados?.[0]?.id) ids.push(creados[0].id)
      } else if (existente.estado === 'error' || existente.estado === 'pendiente') {
        // Reintento: nuevo intento con las filas de ahora y el contador en 0.
        await db(`${base}&estado=in.(error,pendiente)`, {
          method: 'PATCH',
          body: { ...datos, estado: 'pendiente', error: null, reintentable: false, intentos: 0, updated_at: ahora() },
        })
        ids.push(existente.id)
      } else if (existente.estado === 'enviando' && Date.now() - new Date(existente.updated_at).getTime() > ENVIANDO_VENCIDO_MS) {
        ids.push(existente.id)
      }
      // 'ok' o 'enviando' en curso: no se toca (no se duplica).
    }

    res.status(202).json({ ok: true })
    // En segundo plano: ya no depende de la pestaña del usuario.
    for (const id of ids) void procesarEnvio(id)
  } catch (err) {
    console.error('[cabify-hoja] /enviar:', err?.message || err)
    if (!res.headersSent) res.status(500).json({ ok: false, motivo: err?.message || 'No se pudo registrar el envío' })
  }
})

/**
 * GET /estado?periodoId=...  Cómo quedó el envío de cada grupo (de las hojas de este servidor).
 * reclamar: true si la semana cerró después de CABIFY_HOJA_DESDE (un grupo sin envío es un problema).
 */
cabifyHojaRouter.get('/estado', async (req, res) => {
  try {
    const usuario = await requireUsuario(req, res)
    if (!usuario) return
    const periodoId = String(req.query.periodoId || '')
    if (!/^[0-9a-f-]{36}$/i.test(periodoId)) return res.status(400).json({ ok: false, motivo: 'Período inválido' })
    const [periodo] = await db(`periodos_facturacion?id=eq.${periodoId}&select=estado,fecha_cierre`)
    const desde = process.env.CABIFY_HOJA_DESDE
    const cerrado = String(periodo?.estado || '').toLowerCase() === 'cerrado'
    const reclamar = cerrado && !!desde && FECHA_RE.test(desde) && !!periodo?.fecha_cierre && periodo.fecha_cierre.slice(0, 10) >= desde

    const configurados = gruposConfigurados()
    const envios = configurados.length
      ? await db(`cabify_hoja_envios?periodo_id=eq.${periodoId}&select=grupo,hoja_id,estado,error,nota,reintentable,intentos,rango,filas_revision,enviado_en,updated_at`)
      : []
    const grupos = configurados.map((cfg) => {
      const e = envios.find((x) => x.grupo === cfg.grupo && x.hoja_id === cfg.spreadsheetId)
      return {
        grupo: cfg.grupo,
        nombre: cfg.nombre,
        estado: e?.estado ?? 'sin_envio',
        error: e?.error ?? null,
        nota: e?.nota ?? null,
        reintentable: e?.reintentable ?? false,
        intentos: e?.intentos ?? 0,
        rango: e?.rango ?? null,
        filasRevision: e?.filas_revision ?? [],
        enviadoEn: e?.enviado_en ?? null,
      }
    })
    res.json({ ok: true, cerrado, reclamar, grupos })
  } catch (err) {
    console.error('[cabify-hoja] /estado:', err?.message || err)
    res.status(500).json({ ok: false, motivo: err?.message || 'No se pudo leer el estado del envío' })
  }
})

/* --------------------------- Reintentos automáticos --------------------------- */

/** Retoma los envíos pendientes, los cortados y los errores de conexión. */
async function reintentarPendientes() {
  const configurados = gruposConfigurados()
  if (configurados.length === 0) return
  const vencido = new Date(Date.now() - ENVIANDO_VENCIDO_MS).toISOString()
  const hojas = configurados.map((c) => c.spreadsheetId).join(',')
  const filtro = `or=(estado.eq.pendiente,and(estado.eq.error,reintentable.is.true,intentos.lt.${MAX_INTENTOS}),and(estado.eq.enviando,updated_at.lt.${vencido}))`
  const lista = await db(`cabify_hoja_envios?hoja_id=in.(${hojas})&${filtro}&select=id&order=created_at.asc&limit=20`)
  for (const { id } of lista || []) await procesarEnvio(id)
}

/** Cada 5 minutos retoma lo que quedó pendiente. La arranca server.js. CABIFY_HOJA_AUTO=0 la apaga. */
export function iniciarReintentosCabifyHoja() {
  if (process.env.CABIFY_HOJA_AUTO === '0') {
    console.log('[cabify-hoja] Reintentos automáticos apagados (CABIFY_HOJA_AUTO=0)')
    return
  }
  if (globalThis.__cabifyHojaAuto) return
  globalThis.__cabifyHojaAuto = true
  const correr = () => {
    reintentarPendientes().catch((err) => console.error('[cabify-hoja] Reintento automático falló:', err?.message || err))
  }
  setTimeout(correr, 30_000).unref?.()
  setInterval(correr, REINTENTO_CADA_MIN * 60 * 1000).unref?.()
  console.log(`[cabify-hoja] Reintentos automáticos activos: cada ${REINTENTO_CADA_MIN} minutos`)
}
