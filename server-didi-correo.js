/**
 * Facturación DiDi: trae el Excel de retenciones que DiDi manda por correo cada semana.
 *
 * Reemplaza lo que hacía Gandhy a mano: bajar el adjunto del correo "Retenciones Didi <> Toshify
 * MM_DD" y subirlo con "Pagos DiDi". El servidor lee la casilla con permiso de SOLO LECTURA de
 * Gmail, busca el correo de la semana y devuelve el adjunto; la app lo procesa igual que si lo
 * hubieran subido (cruce por celular y nombre, vista previa y confirmación de Gandhy).
 *
 * Qué correo toma: DiDi lo manda entre 1 y 3 días después de cerrar la semana (el del lunes
 * 30/11 es de la semana del 23 al 29/11). Se buscan los correos que llegaron de lunes a domingo
 * de la semana siguiente y se toma el ÚLTIMO con un Excel adjunto (si DiDi manda una corrección,
 * vale la corrección).
 *
 * Permiso de Gmail (el mismo cliente de OAuth que usan las facturas de herramientas):
 *   DIDI_GMAIL_CASILLA          casilla donde llega el correo (p. ej. maria.f@toshify.com.ar)
 *   DIDI_GMAIL_REFRESH_TOKEN    token de esa casilla; si no está, se toma de HERRAMIENTAS_GMAIL_TOKENS
 *                               (archivo JSON {"casilla": "token"}) que arma `facturas_correo.py autorizar`
 *   HERRAMIENTAS_GMAIL_CLIENT_ID y _SECRET, o HERRAMIENTAS_GMAIL_CLIENTE_JSON (ruta al JSON del cliente)
 *   DIDI_GMAIL_ASUNTO           texto del asunto a buscar (por defecto "Retenciones Didi")
 *
 * Lo monta server.js en producción y vite.config.ts en desarrollo.
 */
import { readFileSync } from 'node:fs'
import os from 'node:os'
import express from 'express'
import { google } from 'googleapis'
import { requireUsuario } from './server-cabify.js'

const DIA_MS = 86_400_000
/** Argentina no tiene horario de verano: siempre UTC-3. */
const OFFSET_AR_MS = 3 * 3_600_000
const EXTENSIONES = /\.(xlsx|xls|csv)$/i

function expandirRuta(ruta) {
  return ruta.startsWith('~') ? ruta.replace('~', os.homedir()) : ruta
}

function clienteOAuth() {
  const ruta = (process.env.HERRAMIENTAS_GMAIL_CLIENTE_JSON || '').trim()
  if (ruta) {
    const datos = JSON.parse(readFileSync(expandirRuta(ruta), 'utf8'))
    const c = datos.installed || datos.web || {}
    return { id: c.client_id, secreto: c.client_secret }
  }
  return {
    id: (process.env.HERRAMIENTAS_GMAIL_CLIENT_ID || '').trim(),
    secreto: (process.env.HERRAMIENTAS_GMAIL_CLIENT_SECRET || '').trim(),
  }
}

function tokenCasilla(casilla) {
  const directo = (process.env.DIDI_GMAIL_REFRESH_TOKEN || '').trim()
  if (directo) return directo
  const ruta = (process.env.HERRAMIENTAS_GMAIL_TOKENS || '').trim()
  if (!ruta) return null
  try {
    const tokens = JSON.parse(readFileSync(expandirRuta(ruta), 'utf8'))
    return tokens[casilla] || null
  } catch {
    return null
  }
}

/** Gmail de la casilla de DiDi, o el motivo por el que no está configurado. */
function gmailDidi() {
  const casilla = (process.env.DIDI_GMAIL_CASILLA || '').trim()
  if (!casilla) return { error: 'Falta configurar la casilla donde llega el correo de DiDi (DIDI_GMAIL_CASILLA).' }
  let cliente
  try {
    cliente = clienteOAuth()
  } catch {
    return { error: 'No se pudo leer el cliente de OAuth de Gmail (HERRAMIENTAS_GMAIL_CLIENTE_JSON).' }
  }
  if (!cliente.id || !cliente.secreto) return { error: 'Falta configurar el cliente de OAuth de Gmail.' }
  const token = tokenCasilla(casilla)
  if (!token) return { error: `Falta el permiso de lectura del correo de ${casilla}.` }
  const auth = new google.auth.OAuth2(cliente.id, cliente.secreto)
  auth.setCredentials({ refresh_token: token })
  return { casilla, gmail: google.gmail({ version: 'v1', auth }) }
}

/** Lunes (UTC) de la semana ISO. */
function lunesSemanaISO(semana, anio) {
  const cuatroEnero = new Date(Date.UTC(anio, 0, 4))
  const lunes1 = cuatroEnero.getTime() - ((cuatroEnero.getUTCDay() || 7) - 1) * DIA_MS
  return lunes1 + (semana - 1) * 7 * DIA_MS
}

function fechaAr(ms) {
  return new Date(ms - OFFSET_AR_MS).toISOString().slice(0, 10).split('-').reverse().join('/')
}

function* partes(p) {
  yield p
  for (const h of p.parts || []) yield* partes(h)
}

function adjuntoExcel(mensaje) {
  for (const p of partes(mensaje.payload || {})) {
    if (EXTENSIONES.test(p.filename || '') && p.body?.attachmentId) {
      return { nombre: p.filename, id: p.body.attachmentId }
    }
  }
  return null
}

function errorGoogle(err) {
  const detalle = err?.response?.data?.error_description || err?.response?.data?.error?.message || err?.message || ''
  if (/invalid_grant/i.test(String(err?.response?.data?.error || detalle))) {
    return 'El permiso de lectura del correo venció o fue revocado: hay que volver a darlo.'
  }
  return `No se pudo leer el correo: ${detalle || 'error de Google'}`
}

// express() y no Router(): en desarrollo vite lo monta como middleware suelto (igual que cabifyHojaRouter).
export const didiCorreoRouter = express()

/**
 * GET /pagos?semana=48&anio=2026
 * Busca el correo de retenciones de esa semana y devuelve el Excel adjunto en base64.
 */
didiCorreoRouter.get('/pagos', async (req, res) => {
  try {
    const usuario = await requireUsuario(req, res)
    if (!usuario) return
    const semana = Number(req.query.semana)
    const anio = Number(req.query.anio)
    if (!Number.isInteger(semana) || semana < 1 || semana > 53 || !Number.isInteger(anio)) {
      return res.status(400).json({ ok: false, motivo: 'Semana o año inválidos' })
    }

    const conexion = gmailDidi()
    if (conexion.error) return res.json({ ok: false, motivo: conexion.error })
    const { gmail } = conexion

    // Correos que llegaron de lunes a domingo de la semana siguiente (hora de Argentina)
    const desde = lunesSemanaISO(semana, anio) + 7 * DIA_MS + OFFSET_AR_MS
    const hasta = desde + 7 * DIA_MS
    const asunto = (process.env.DIDI_GMAIL_ASUNTO || 'Retenciones Didi').replace(/"/g, '')
    const q = `subject:"${asunto}" has:attachment after:${Math.floor(desde / 1000)} before:${Math.floor(hasta / 1000)}`

    let ids
    try {
      const r = await gmail.users.messages.list({ userId: 'me', q, maxResults: 20 })
      ids = (r.data.messages || []).map(m => m.id)
    } catch (err) {
      console.error('[didi-correo] list:', err?.message)
      return res.json({ ok: false, motivo: errorGoogle(err) })
    }

    const ventana = `${fechaAr(desde)} al ${fechaAr(hasta - DIA_MS)}`
    if (ids.length === 0) {
      return res.json({
        ok: false,
        sinCorreo: true,
        motivo: `Todavía no llegó el correo de DiDi con las retenciones de la semana ${semana} (se busca entre el ${ventana}).`,
      })
    }

    const mensajes = []
    for (const id of ids) {
      const r = await gmail.users.messages.get({ userId: 'me', id, format: 'full' })
      const adjunto = adjuntoExcel(r.data)
      if (!adjunto) continue
      const cab = Object.fromEntries((r.data.payload?.headers || []).map(h => [h.name.toLowerCase(), h.value]))
      mensajes.push({
        id,
        fecha: Number(r.data.internalDate),
        asunto: cab.subject || '',
        remitente: cab.from || '',
        adjunto,
      })
    }
    if (mensajes.length === 0) {
      return res.json({
        ok: false,
        sinCorreo: true,
        motivo: `Llegó el correo de DiDi de la semana ${semana} pero no trae un Excel adjunto.`,
      })
    }

    mensajes.sort((a, b) => b.fecha - a.fecha)
    const elegido = mensajes[0]
    const adj = await gmail.users.messages.attachments.get({
      userId: 'me',
      messageId: elegido.id,
      id: elegido.adjunto.id,
    })
    const base64 = String(adj.data.data || '').replace(/-/g, '+').replace(/_/g, '/')

    res.json({
      ok: true,
      semana,
      anio,
      correo: {
        fecha: new Date(elegido.fecha).toISOString(),
        asunto: elegido.asunto,
        remitente: elegido.remitente,
        adjunto: elegido.adjunto.nombre,
      },
      otrosCorreos: mensajes.length - 1,
      archivo: base64,
    })
  } catch (err) {
    console.error('[didi-correo] /pagos:', err)
    res.status(500).json({ ok: false, motivo: errorGoogle(err) })
  }
})
