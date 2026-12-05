/**
 * Toshify Production Server
 * Serves static files + Google Drive API
 */

import express from 'express'
import compression from 'compression'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import { google } from 'googleapis'
import PizZip from 'pizzip'
import Docxtemplater from 'docxtemplater'
import { Readable } from 'stream'
import crypto from 'node:crypto'
// Análisis con IA del Dashboard Directivo (Gemini, clave solo en el servidor)
import { insightsDirectivoRouter } from './server-insights-directivo.js'
// Integración 2Chat: contactos para llamadas + historial de llamadas (clave solo en el servidor)
import { twoChatRouter } from './server-2chat.js'
import { cabifyRouter, obtenerTokenCabifyParaCompany, requireUsuario } from './server-cabify.js'
// Facturación Cabify: escribe la semana en la hoja de Google de Cabify de cada grupo (cuenta de servicio)
import { cabifyHojaRouter, iniciarReintentosCabifyHoja } from './server-cabify-hoja.js'
// Facturación DiDi: trae el Excel de retenciones del correo semanal de DiDi (Gmail solo lectura)
import { didiCorreoRouter } from './server-didi-correo.js'
// Integración Cresium -> Alegra: movimientos bancarios y carga en Alegra (claves solo en el servidor)
import { cresiumRouter, iniciarSyncAutomaticoCresium } from './server-cresium.js'
// Integraciones > Alegra: Excel de ARCA (comprobantes recibidos) -> Alegra (token solo en el servidor)
import { alegraRouter } from './server-alegra.js'
// Leads: consulta automática a la Central de Deudores del BCRA (API pública, sin clave)
import { iniciarConsultaAutomaticaBcra, bcraRouter } from './server-bcra.js'
// Administración > Integraciones & Tokens: credenciales y monitor de edge functions
import { adminIntegracionesRouter } from './server-admin-integraciones.js'
// API REST removida - reemplazada por MCP Server (mcp/server.js)

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const app = express()
const PORT = process.env.PORT || 80

// Compresion gzip/brotli de las respuestas (JS/CSS/JSON viajan ~75% mas chicos).
// Va PRIMERO para comprimir todo lo que sigue (estaticos y APIs).
app.use(compression())

// Rutas /api/alegra (Integraciones > Alegra). Va antes del express.json() general
// porque recibe el Excel de ARCA (más de 100 kb): usa su propio límite.
app.use('/api/alegra', alegraRouter)

app.use(express.json())
app.use(express.urlencoded({ extended: true }))

// Security headers (los que el browser ignora cuando van en <meta>)
app.use((_req, res, next) => {
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'")
  next()
})

// Rutas /api/insights-directivo (Dashboard Directivo, archivo aparte)
app.use('/api/insights-directivo', insightsDirectivoRouter)

// Rutas /api/2chat (Integraciones > 2Chat, archivo aparte)
app.use('/api/2chat', twoChatRouter)
// Token de Cabify pedido desde el servidor (las credenciales no van al navegador)
app.use('/api/cabify', cabifyRouter)
// Hoja de Google de Cabify por grupo (Preview Cabify > Enviar a hoja Cabify)
app.use('/api/cabify-hoja', cabifyHojaRouter)
// Envíos a la hoja de Cabify que quedaron pendientes o cortados: se retoman cada 5 minutos
iniciarReintentosCabifyHoja()
// Correo semanal de DiDi con las retenciones (Facturación > Traer pagos DiDi)
app.use('/api/didi-correo', didiCorreoRouter)

// Rutas /api/cresium (Integraciones > Cresium, archivo aparte)
app.use('/api/cresium', cresiumRouter)
// Movimientos de Cresium (44 Dreams y Grupo CG) cada 10 minutos, las 24 h. Solo la tabla
// cresium_movimientos: no toca Alegra. CRESIUM_SYNC_AUTO=0 la apaga.
iniciarSyncAutomaticoCresium()
// Consulta al BCRA de un lead en el momento (la ficha la pide al guardar DNI o CUIT)
app.use('/api/bcra', bcraRouter)
// Leads nuevos con CUIT: situación en el BCRA cada 5 minutos. BCRA_CONSULTA_AUTO=0 la apaga.
iniciarConsultaAutomaticaBcra()

// Google Drive service
function getDriveService(writeAccess = false) {
  const clientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL
  const privateKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/g, '\n')

  if (!clientEmail || !privateKey) {
    throw new Error('Missing Google Service Account credentials')
  }

  const scopes = writeAccess
    ? ['https://www.googleapis.com/auth/drive.file']
    : ['https://www.googleapis.com/auth/drive.readonly']

  const auth = new google.auth.GoogleAuth({
    credentials: {
      client_email: clientEmail,
      private_key: privateKey
    },
    scopes
  })

  return google.drive({ version: 'v3', auth })
}

// Drive service con scope completo (lectura + escritura de cualquier archivo compartido)
// Se usa exclusivamente para generación de contratos, donde se necesita leer plantillas
// que no fueron creadas por el service account.
function getDriveServiceFull() {
  const clientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL
  const privateKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/g, '\n')

  if (!clientEmail || !privateKey) {
    throw new Error('Missing Google Service Account credentials')
  }

  const auth = new google.auth.GoogleAuth({
    credentials: {
      client_email: clientEmail,
      private_key: privateKey
    },
    scopes: ['https://www.googleapis.com/auth/drive']
  })

  return google.drive({ version: 'v3', auth })
}

function extractFolderId(input) {
  if (!input) return null
  if (!input.includes('/')) return input
  const match = input.match(/folders\/([a-zA-Z0-9_-]+)/)
  return match ? match[1] : null
}

// API: Prueba carga — sube una foto a una carpeta fija de Drive.
// La foto llega como cuerpo binario (no JSON) y el nombre en el header X-Nombre-Archivo.
// La credencial de Google queda solo en el servidor.
// Tiene que ser una carpeta de una unidad compartida: la cuenta de servicio no tiene espacio
// propio y Google rechaza archivos nuevos en un Mi unidad personal. Acepta ID o URL.
const PRUEBA_CARGA_FOLDER_ID = extractFolderId(process.env.GOOGLE_DRIVE_PRUEBA_CARGA_FOLDER_ID) || '1lRutJLsCefzYDBfG6-D4kc48n1hcB9de'
const PRUEBA_CARGA_MAX_BYTES = 25 * 1024 * 1024

app.post(
  '/api/prueba-carga/subir-foto',
  express.raw({ type: 'image/*', limit: PRUEBA_CARGA_MAX_BYTES }),
  async (req, res) => {
    try {
      const usuario = await requireUsuario(req, res)
      if (!usuario) return

      const tipo = String(req.headers['content-type'] || '')
      if (!tipo.startsWith('image/') || !Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: 'Adjuntá una foto (imagen)' })
      }

      let nombre = 'foto'
      try {
        nombre = decodeURIComponent(String(req.headers['x-nombre-archivo'] || 'foto'))
      } catch {
        // nombre mal codificado: se usa el genérico
      }
      nombre = nombre.replace(/[\\/:*?"<>|\r\n]/g, '_').slice(0, 120) || 'foto'
      // Fecha y hora de Argentina, ej. 2026-11-20 14-02-03
      const sello = new Date()
        .toLocaleString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' })
        .replace(/:/g, '-')

      const drive = getDriveServiceFull()
      const archivo = await drive.files.create({
        requestBody: {
          name: `${sello} ${nombre}`,
          parents: [PRUEBA_CARGA_FOLDER_ID],
          description: `Subida desde Toshibase (Prueba carga) por ${usuario.email || usuario.id}`,
        },
        media: { mimeType: tipo, body: Readable.from(req.body) },
        fields: 'id, name, webViewLink',
        supportsAllDrives: true,
      })
      res.json({ id: archivo.data.id, nombre: archivo.data.name, url: archivo.data.webViewLink })
    } catch (error) {
      // Se devuelve también el mensaje real de Google para poder diagnosticar
      const detalle = String(error?.errors?.[0]?.message || error?.message || '')
      console.error('[prueba-carga] Error subiendo foto:', detalle)
      let mensaje = 'No se pudo subir la foto a Drive'
      let estado = 500
      if (/storage quota/i.test(detalle)) {
        mensaje = 'La carpeta tiene que estar en una unidad compartida (la cuenta de servicio no tiene espacio propio en Mi unidad)'
        estado = 403
      } else if (/not found|insufficient|permission/i.test(detalle)) {
        mensaje = 'El servidor no tiene acceso a la carpeta de Drive'
        estado = 403
      }
      res.status(estado).json({ error: mensaje, detalle })
    }
  }
)

// Foto demasiado pesada (límite de express.raw)
app.use('/api/prueba-carga', (err, _req, res, next) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'La foto pesa más de 25 MB' })
  }
  next(err)
})

// API: List Drive files
app.post('/api/list-drive-files', async (req, res) => {
  try {
    const { folderId, folderUrl } = req.body
    const targetFolderId = folderId || extractFolderId(folderUrl)

    if (!targetFolderId) {
      return res.status(400).json({ error: 'Falta parametro: folderId o folderUrl' })
    }

    const drive = getDriveService()
    const response = await drive.files.list({
      q: `'${targetFolderId}' in parents and trashed=false`,
      fields: 'files(id, name, mimeType, size, modifiedTime, webViewLink, thumbnailLink, iconLink)',
      orderBy: 'name'
    })

    res.json({
      success: true,
      files: response.data.files || [],
      count: (response.data.files || []).length
    })
  } catch (error) {
    console.error('Error listing drive files:', error.message)

    if (error.code === 404) {
      return res.status(404).json({ error: 'Carpeta no encontrada o sin acceso' })
    }
    if (error.code === 403) {
      return res.status(403).json({ error: 'Sin permisos para acceder a esta carpeta' })
    }

    res.status(500).json({ error: error.message })
  }
})

// API: Create Drive folder
app.post('/api/create-drive-folder', async (req, res) => {
  try {
    const { tipo = 'conductor', conductorId, conductorNombre, vehiculoId, vehiculoPatente } = req.body

    // Get parent folder ID based on type
    const parentFolderId = tipo === 'vehiculo'
      ? process.env.GOOGLE_DRIVE_VEHICULOS_FOLDER_ID
      : process.env.GOOGLE_DRIVE_CONDUCTORES_FOLDER_ID

    if (!parentFolderId) {
      return res.status(500).json({ error: `Falta configurar GOOGLE_DRIVE_${tipo.toUpperCase()}S_FOLDER_ID` })
    }

    let folderName
    if (tipo === 'vehiculo') {
      if (!vehiculoPatente) {
        return res.status(400).json({ error: 'Falta parametro: vehiculoPatente' })
      }
      folderName = vehiculoPatente.toUpperCase().trim()
    } else {
      if (!conductorNombre) {
        return res.status(400).json({ error: 'Falta parametro: conductorNombre' })
      }
      // Solo NOMBRE COMPLETO en MAYUSCULAS (sin DNI)
      folderName = conductorNombre.toUpperCase().trim().replace(/\s+/g, ' ')
    }

    // Config para persistir URL en BD (Supabase REST)
    const supabaseUrl = process.env.VITE_SUPABASE_URL
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    const supabaseEnabled = !!(supabaseUrl && serviceKey)
    const tabla = tipo === 'vehiculo' ? 'vehiculos' : 'conductores'
    const recordId = tipo === 'vehiculo' ? vehiculoId : conductorId
    // Conductores y vehículos guardan el link en url_documentacion (vehículos dejó de usar
    // drive_folder_url / drive_folder_id: sql/vehiculos_quitar_drive_folder.sql)

    // 1) Drive es la fuente de verdad: buscar carpeta con mismo nombre dentro del parent
    const drive = getDriveService(true)
    const escapedName = folderName.replace(/'/g, "\\'")
    const searchQ = `name='${escapedName}' and '${parentFolderId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`
    const searchRes = await drive.files.list({
      q: searchQ,
      fields: 'files(id, webViewLink, name)',
      pageSize: 1,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true
    })
    const existing = searchRes.data.files && searchRes.data.files[0]
    if (existing) {
      console.log(`[create-drive-folder] Drive ya tiene carpeta '${folderName}': ${existing.id}`)
      // Persistir en BD para que el frontend pueda mostrar el link sin re-consultar Drive
      if (supabaseEnabled && recordId) {
        try {
          await fetch(`${supabaseUrl}/rest/v1/${tabla}?id=eq.${recordId}`, {
            method: 'PATCH',
            headers: {
              apikey: serviceKey,
              Authorization: `Bearer ${serviceKey}`,
              'Content-Type': 'application/json',
              Prefer: 'return=minimal'
            },
            body: JSON.stringify({ url_documentacion: existing.webViewLink })
          })
        } catch (dbErr) {
          console.warn('[create-drive-folder] No se pudo persistir URL existente:', dbErr.message)
        }
      }
      return res.json({
        success: true,
        folderId: existing.id,
        folderUrl: existing.webViewLink,
        folderName,
        source: 'drive'
      })
    }

    // 2) No existe en Drive: crear nueva
    const response = await drive.files.create({
      requestBody: {
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentFolderId]
      },
      fields: 'id, webViewLink',
      supportsAllDrives: true
    })

    const folder = response.data

    // Persistir en BD
    if (supabaseEnabled && recordId) {
      try {
        await fetch(`${supabaseUrl}/rest/v1/${tabla}?id=eq.${recordId}`, {
          method: 'PATCH',
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            'Content-Type': 'application/json',
            Prefer: 'return=minimal'
          },
          body: JSON.stringify({ url_documentacion: folder.webViewLink })
        })
      } catch (dbErr) {
        console.warn('[create-drive-folder] No se pudo persistir URL nueva:', dbErr.message)
      }
    }

    res.json({
      success: true,
      folderId: folder.id,
      folderUrl: folder.webViewLink,
      folderName,
      source: 'created'
    })
  } catch (error) {
    console.error('Error creating folder:', error.message)
    res.status(500).json({ error: error.message })
  }
})

// API: Buscar o crear carpeta de documentación para lead (usa carpeta raíz específica de leads)
app.post('/api/create-lead-drive-folder', async (req, res) => {
  try {
    const { leadId, leadNombre } = req.body

    const parentFolderId = process.env.GOOGLE_DRIVE_LEADS_FOLDER_ID
    if (!parentFolderId) {
      return res.status(500).json({ error: 'Falta configurar GOOGLE_DRIVE_LEADS_FOLDER_ID en .env' })
    }
    if (!leadNombre) {
      return res.status(400).json({ error: 'Falta parametro: leadNombre' })
    }

    const folderName = leadNombre.toUpperCase().trim().replace(/\s+/g, ' ')
    const drive = getDriveService(true)
    const escapedName = folderName.replace(/'/g, "\\'")

    // Buscar carpeta existente
    const searchRes = await drive.files.list({
      q: `name='${escapedName}' and '${parentFolderId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
      fields: 'files(id, webViewLink, name)',
      pageSize: 1,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true
    })

    const existing = searchRes.data.files && searchRes.data.files[0]
    if (existing) {
      console.log(`[create-lead-drive-folder] Carpeta encontrada '${folderName}': ${existing.id}`)
      return res.json({
        success: true,
        folderId: existing.id,
        folderUrl: existing.webViewLink || `https://drive.google.com/drive/folders/${existing.id}`,
        folderName,
        source: 'drive'
      })
    }

    // Crear carpeta nueva
    const createRes = await drive.files.create({
      requestBody: {
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentFolderId]
      },
      fields: 'id, webViewLink',
      supportsAllDrives: true
    })

    const folder = createRes.data
    console.log(`[create-lead-drive-folder] Carpeta creada '${folderName}': ${folder.id}`)

    // Compartir con dominio toshify
    try {
      await drive.permissions.create({
        fileId: folder.id,
        requestBody: { role: 'writer', type: 'domain', domain: 'toshify.com.ar' },
        supportsAllDrives: true,
        sendNotificationEmail: false
      })
    } catch (permErr) {
      console.warn(`[create-lead-drive-folder] No se pudo compartir carpeta: ${permErr.message}`)
    }

    res.json({
      success: true,
      folderId: folder.id,
      folderUrl: folder.webViewLink || `https://drive.google.com/drive/folders/${folder.id}`,
      folderName,
      source: 'created'
    })
  } catch (error) {
    console.error('[create-lead-drive-folder] Error:', error.message)
    res.status(500).json({ error: error.message })
  }
})

// Al convertir un lead a conductor: COPIA los documentos de su carpeta de "Sellium Docs"
// (la carga el bot de documentos en leads.url_folder) a la carpeta del conductor, que se
// busca o crea igual que /api/create-lead-drive-folder (NOMBRE COMPLETO en mayúsculas
// dentro de GOOGLE_DRIVE_CONDUCTORES_FOLDER_ID). Si se pasa destinoUrl (conductor que ya
// tenía carpeta) copia ahí. La carpeta de Sellium queda intacta. No copia dos veces un
// archivo con el mismo nombre. Si la carpeta de origen no es de Sellium Docs: omitido.
const SELLIUM_DOCS_FOLDER_ID = process.env.GOOGLE_DRIVE_SELLIUM_DOCS_FOLDER_ID || '1y7yCvVxPwm1LRfTECxyK8BSM7q_uAxV3'
const idCarpetaDrive = (url) => (String(url || '').match(/folders\/([\w-]{10,})/) || [])[1] || null

app.post('/api/copiar-documentos-lead-conductor', async (req, res) => {
  try {
    const { leadNombre, origenUrl, destinoUrl } = req.body
    const parentFolderId = process.env.GOOGLE_DRIVE_CONDUCTORES_FOLDER_ID
    if (!parentFolderId) {
      return res.status(500).json({ error: 'Falta configurar GOOGLE_DRIVE_CONDUCTORES_FOLDER_ID' })
    }
    const origenId = idCarpetaDrive(origenUrl)
    if (!leadNombre || !origenId) {
      return res.status(400).json({ error: 'Faltan parametros: leadNombre y origenUrl (carpeta de Drive)' })
    }

    const drive = getDriveServiceFull()
    const comun = { supportsAllDrives: true, includeItemsFromAllDrives: true }
    const CARPETA = 'application/vnd.google-apps.folder'

    const origen = await drive.files.get({ fileId: origenId, fields: 'id, parents, mimeType', supportsAllDrives: true })
    if (origen.data.mimeType !== CARPETA || !(origen.data.parents || []).includes(SELLIUM_DOCS_FOLDER_ID)) {
      return res.json({ success: false, omitido: true, motivo: 'La carpeta del lead no es de Sellium Docs' })
    }

    const listar = async (carpetaId) => {
      const archivos = []
      let pageToken
      do {
        const r = await drive.files.list({
          q: `'${carpetaId}' in parents and trashed=false`,
          fields: 'nextPageToken, files(id, name, mimeType)',
          pageSize: 200,
          pageToken,
          ...comun
        })
        archivos.push(...(r.data.files || []))
        pageToken = r.data.nextPageToken
      } while (pageToken)
      return archivos
    }
    const buscarOCrearCarpeta = async (nombre, padreId, compartir) => {
      const escapado = nombre.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
      const r = await drive.files.list({
        q: `name='${escapado}' and '${padreId}' in parents and mimeType='${CARPETA}' and trashed=false`,
        fields: 'files(id, webViewLink)',
        pageSize: 1,
        ...comun
      })
      if (r.data.files?.[0]) return { ...r.data.files[0], creada: false }
      const c = await drive.files.create({
        requestBody: { name: nombre, mimeType: CARPETA, parents: [padreId] },
        fields: 'id, webViewLink',
        supportsAllDrives: true
      })
      if (compartir) {
        try {
          await drive.permissions.create({
            fileId: c.data.id,
            requestBody: { role: 'writer', type: 'domain', domain: 'toshify.com.ar' },
            supportsAllDrives: true,
            sendNotificationEmail: false
          })
        } catch (permErr) {
          console.warn(`[copiar-documentos-lead-conductor] No se pudo compartir carpeta: ${permErr.message}`)
        }
      }
      return { ...c.data, creada: true }
    }

    // Carpeta destino: la que ya tenía el conductor o la de siempre por nombre
    const folderName = leadNombre.toUpperCase().trim().replace(/\s+/g, ' ')
    let destino = null
    const destinoId = idCarpetaDrive(destinoUrl)
    if (destinoId) {
      try {
        const d = await drive.files.get({ fileId: destinoId, fields: 'id, webViewLink, mimeType, trashed', supportsAllDrives: true })
        if (d.data.mimeType === CARPETA && !d.data.trashed && d.data.id !== origenId) destino = { ...d.data, creada: false }
      } catch (e) {
        console.warn(`[copiar-documentos-lead-conductor] Carpeta del conductor no accesible (${e.message}), se usa la de siempre`)
      }
    }
    if (!destino) destino = await buscarOCrearCarpeta(folderName, parentFolderId, true)

    // Copia recursiva (las subcarpetas se recrean con el mismo nombre)
    const conteo = { copiados: 0, omitidos: 0, errores: [] }
    const copiar = async (desdeId, haciaId) => {
      const yaEstan = new Set((await listar(haciaId)).filter(f => f.mimeType !== CARPETA).map(f => f.name))
      for (const f of await listar(desdeId)) {
        if (f.mimeType === CARPETA) {
          const sub = await buscarOCrearCarpeta(f.name, haciaId, false)
          await copiar(f.id, sub.id)
        } else if (yaEstan.has(f.name)) {
          conteo.omitidos++
        } else {
          try {
            await drive.files.copy({ fileId: f.id, requestBody: { name: f.name, parents: [haciaId] }, fields: 'id', supportsAllDrives: true })
            conteo.copiados++
          } catch (e) {
            conteo.errores.push(`${f.name}: ${e.message}`)
          }
        }
      }
    }
    await copiar(origenId, destino.id)

    const folderUrl = destino.webViewLink || `https://drive.google.com/drive/folders/${destino.id}`
    console.log(`[copiar-documentos-lead-conductor] '${folderName}' -> ${destino.id} (${destino.creada ? 'creada' : 'existente'}): ` +
      `${conteo.copiados} copiados, ${conteo.omitidos} ya estaban, ${conteo.errores.length} errores`)
    res.json({
      success: conteo.errores.length === 0,
      folderId: destino.id,
      folderUrl,
      folderName,
      ...conteo,
      error: conteo.errores.length ? `No se pudieron copiar ${conteo.errores.length} archivo(s): ${conteo.errores.join('; ')}` : undefined
    })
  } catch (error) {
    console.error('[copiar-documentos-lead-conductor] Error:', error.message)
    res.status(500).json({ error: error.message })
  }
})

// El token de Cabify ahora lo entrega /api/cabify/token (server-cabify.js).
// Se quitó /cabify-auth: recibía usuario y contraseña desde el navegador.

// Cabify GraphQL proxy (for production - in dev Vite proxy handles this)
app.post('/cabify-graphql', async (req, res) => {
  try {
    const headers = { 'Content-Type': 'application/json' }
    if (req.headers.authorization) {
      headers['Authorization'] = req.headers.authorization
    }
    const response = await fetch('https://partners.cabify.com/api/graphql', {
      method: 'POST',
      headers,
      body: JSON.stringify(req.body),
    })
    const data = await response.json()
    res.status(response.status).json(data)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// Cabify efectivo toggle - activar/desactivar en un solo request
app.post('/api/cabify-efectivo', async (req, res) => {
  try {
    const { cabify_driver_id, cabify_company_id, accion, conductor_dni, conductor_nombre, alquiler, garantia, cobro_app } = req.body

    if (!cabify_driver_id || !cabify_company_id || !accion) {
      return res.status(400).json({ error: 'Faltan campos requeridos: cabify_driver_id, cabify_company_id, accion' })
    }

    if (accion !== 'activar' && accion !== 'desactivar') {
      return res.status(400).json({ error: 'accion debe ser "activar" o "desactivar"' })
    }

    // 1. Solo usuarios con sesión en Toshify, y token de Cabify pedido desde el servidor
    //    (las credenciales salen únicamente del .env: ver server-cabify.js)
    const usuario = await requireUsuario(req, res)
    if (!usuario) return
    //    Se usa la cuenta de la flota del conductor (Grupo CG, 44 Dreams...) según su company.
    let token
    let cuentaCabify
    try {
      const t = await obtenerTokenCabifyParaCompany(cabify_company_id)
      token = t.access_token
      cuentaCabify = t.cuenta
    } catch (authError) {
      return res.status(401).json({ error: 'Error de autenticación con Cabify', detail: authError.message })
    }

    // 2. Ejecutar mutation GraphQL
    const enabled = accion === 'activar'
    const mutation = `
      mutation ($driverId: String!, $companyId: String, $name: PreferenceName!, $enabled: Boolean!, $canWrite: Boolean) {
        updateDriverPreference(driverId: $driverId, companyId: $companyId, name: $name, enabled: $enabled, canWrite: $canWrite) {
          driverId name enabled canWrite
        }
      }
    `

    const gqlResponse = await fetch('https://partners.cabify.com/api/graphql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify({
        query: mutation,
        variables: {
          driverId: cabify_driver_id,
          companyId: cabify_company_id,
          name: 'PAYMENT_CASH',
          enabled,
          canWrite: enabled, // false al desactivar = muestra candado 🔒; true al activar = habilita normal
        },
      }),
    })

    const gqlData = await gqlResponse.json()
    const result = gqlData?.data?.updateDriverPreference

    if (!result || result.enabled !== enabled) {
      const errorMsg = gqlData?.errors?.[0]?.message || 'Respuesta inesperada de Cabify'
      return res.status(500).json({ error: errorMsg, detail: gqlData })
    }

    // 3. Registrar en log via Supabase
    const supabaseUrl = process.env.VITE_SUPABASE_URL
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

    if (supabaseUrl && serviceKey) {
      await fetch(`${supabaseUrl}/rest/v1/cabify_efectivo_log`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': serviceKey,
          'Authorization': `Bearer ${serviceKey}`,
        },
        body: JSON.stringify({
          conductor_dni: conductor_dni || null,
          conductor_nombre: conductor_nombre || null,
          cabify_driver_id,
          cabify_company_id,
          accion: accion === 'activar' ? 'activacion' : 'desactivacion',
          estado_anterior: enabled ? 'Desactivado' : 'Activado',
          resultado: 'ok',
          alquiler: alquiler || 0,
          garantia: garantia || 0,
          cobro_app: cobro_app || 0,
        }),
      })
    }

    res.json({ success: true, enabled: result.enabled, driverId: result.driverId, cuenta: cuentaCabify })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

// Integraciones & Tokens (credenciales, monitor y activar/desactivar edge functions):
// rutas en server-admin-integraciones.js (también las monta vite.config.ts en dev).
app.use('/api/admin', adminIntegracionesRouter)

// =====================================================
// GESTION DE USUARIOS (Administracion > Gestion de Usuarios)
// =====================================================
//
// Alta por invitacion: el admin carga nombre, email y rol; Supabase Auth manda el
// correo "Invite user" (SMTP propio, remitente noreply@toshify.com.ar) y el usuario
// define su contraseña en /reset-password. El admin nunca ve ni escribe la clave.
//
// Desactivar = is_active false en user_profiles + ban en Auth: el usuario no
// puede volver a iniciar sesion ni refrescar el token.

/** Ban "permanente" de GoTrue (100 años). 'none' lo levanta. */
const BAN_USUARIO_INACTIVO = '876000h'

function supabaseAdminConfig() {
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return {
    url,
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
  }
}

/**
 * Valida que el request venga de un usuario con rol admin.
 * Devuelve { cfg, adminId } o responde el error y devuelve null.
 */
async function requireAdmin(req, res) {
  const cfg = supabaseAdminConfig()
  if (!cfg) {
    res.status(500).json({ error: 'Configuracion del servidor incompleta' })
    return null
  }
  const authHeader = req.headers.authorization
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'No autorizado' })
    return null
  }
  const userRes = await fetch(`${cfg.url}/auth/v1/user`, {
    headers: { Authorization: authHeader, apikey: cfg.headers.apikey },
  })
  if (!userRes.ok) {
    res.status(401).json({ error: 'Sesion invalida, volve a iniciar sesion' })
    return null
  }
  const user = await userRes.json()
  const profileRes = await fetch(
    `${cfg.url}/rest/v1/user_profiles?id=eq.${user.id}&select=is_active,roles(name)`,
    { headers: cfg.headers }
  )
  const profiles = profileRes.ok ? await profileRes.json() : []
  if (profiles[0]?.roles?.name !== 'admin' || profiles[0]?.is_active === false) {
    res.status(403).json({ error: 'Solo un administrador puede gestionar usuarios' })
    return null
  }
  return { cfg, adminId: user.id }
}

/** Origin del frontend para armar el link del correo (Supabase lo valida contra su allow-list). */
function origenApp(origin) {
  return typeof origin === 'string' && /^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(origin)
    ? origin
    : 'https://app.toshify.com.ar'
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function leerErrorGotrue(resp) {
  const body = await resp.json().catch(() => ({}))
  return body.msg || body.message || body.error_description || body.error || `HTTP ${resp.status}`
}

/** Manda el correo de invitacion (usuario nuevo o que todavia no confirmo). */
async function enviarInvitacion(cfg, email, fullName, origin) {
  const redirect = encodeURIComponent(`${origenApp(origin)}/reset-password`)
  return fetch(`${cfg.url}/auth/v1/invite?redirect_to=${redirect}`, {
    method: 'POST',
    headers: cfg.headers,
    body: JSON.stringify({ email, data: { full_name: fullName } }),
  })
}

/** Manda el correo de restablecer contraseña (Supabase "Reset password"). */
async function enviarRecuperacion(cfg, email, origin) {
  const redirect = encodeURIComponent(`${origenApp(origin)}/reset-password`)
  return fetch(`${cfg.url}/auth/v1/recover?redirect_to=${redirect}`, {
    method: 'POST',
    headers: cfg.headers,
    body: JSON.stringify({ email }),
  })
}

async function obtenerUsuarioAuth(cfg, userId) {
  const r = await fetch(`${cfg.url}/auth/v1/admin/users/${userId}`, { headers: cfg.headers })
  if (!r.ok) return null
  return r.json()
}

// Estado de Auth de todos los usuarios: si ya activaron la cuenta y si estan bloqueados.
app.get('/api/admin/users/auth-status', async (req, res) => {
  try {
    const ctx = await requireAdmin(req, res)
    if (!ctx) return
    const estado = {}
    for (let page = 1; page <= 20; page++) {
      const r = await fetch(`${ctx.cfg.url}/auth/v1/admin/users?per_page=200&page=${page}`, {
        headers: ctx.cfg.headers,
      })
      if (!r.ok) throw new Error(await leerErrorGotrue(r))
      const { users = [] } = await r.json()
      for (const u of users) {
        estado[u.id] = {
          last_sign_in_at: u.last_sign_in_at || null,
          invited_at: u.invited_at || null,
          banned: !!u.banned_until && new Date(u.banned_until) > new Date(),
        }
      }
      if (users.length < 200) break
    }
    res.json({ success: true, usuarios: estado })
  } catch (error) {
    console.error('[usuarios] auth-status:', error)
    res.status(500).json({ error: 'No se pudo leer el estado de los usuarios' })
  }
})

// Alta de usuario por invitacion
app.post('/api/admin/users/invite', async (req, res) => {
  try {
    const ctx = await requireAdmin(req, res)
    if (!ctx) return
    const { cfg } = ctx
    const email = String(req.body?.email || '').trim().toLowerCase()
    const fullName = String(req.body?.fullName || '').trim()
    const roleId = req.body?.roleId || null
    const sedeId = req.body?.sedeId || null

    if (!fullName) return res.status(400).json({ error: 'El nombre es obligatorio' })
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return res.status(400).json({ error: 'El email no tiene un formato valido' })
    }
    if ((roleId && !UUID_RE.test(roleId)) || (sedeId && !UUID_RE.test(sedeId))) {
      return res.status(400).json({ error: 'Rol o sede invalidos' })
    }

    const existeRes = await fetch(
      `${cfg.url}/rest/v1/user_profiles?email=ilike.${encodeURIComponent(email)}&select=id`,
      { headers: cfg.headers }
    )
    const existentes = existeRes.ok ? await existeRes.json() : []
    if (existentes.length > 0) {
      return res.status(409).json({ error: 'Ya existe un usuario con ese email' })
    }

    const inviteRes = await enviarInvitacion(cfg, email, fullName, req.body?.origin)
    if (!inviteRes.ok) {
      const msg = await leerErrorGotrue(inviteRes)
      const yaRegistrado = /already|registered|exists/i.test(msg)
      return res.status(yaRegistrado ? 409 : 502).json({
        error: yaRegistrado
          ? 'Ese email ya tiene una cuenta en Auth (sin perfil en Toshify). Revisarlo con sistemas.'
          : `No se pudo enviar la invitacion: ${msg}`,
      })
    }
    const authUser = await inviteRes.json()

    // Perfil de Toshify. No se fuerza el cambio de contraseña: la define el propio
    // usuario al aceptar la invitacion.
    const perfil = {
      id: authUser.id,
      email,
      full_name: fullName,
      role_id: roleId,
      sede_id: sedeId,
      is_active: true,
      must_change_password: false,
    }
    const profileRes = await fetch(`${cfg.url}/rest/v1/user_profiles?on_conflict=id`, {
      method: 'POST',
      headers: { ...cfg.headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(perfil),
    })
    if (!profileRes.ok) {
      // Sin perfil el usuario no sirve: se deshace el alta en Auth.
      const detalle = await profileRes.text()
      await fetch(`${cfg.url}/auth/v1/admin/users/${authUser.id}`, {
        method: 'DELETE',
        headers: cfg.headers,
      }).catch(() => {})
      console.error('[usuarios] invite: perfil no creado:', detalle)
      return res.status(500).json({ error: 'No se pudo crear el perfil del usuario' })
    }

    res.json({ success: true, id: authUser.id })
  } catch (error) {
    console.error('[usuarios] invite:', error)
    res.status(500).json({ error: 'Error interno al crear el usuario' })
  }
})

// Reenviar acceso: invitacion si nunca activo la cuenta, si no, correo de restablecer contraseña.
app.post('/api/admin/users/send-access', async (req, res) => {
  try {
    const ctx = await requireAdmin(req, res)
    if (!ctx) return
    const { cfg } = ctx
    const userId = req.body?.userId
    if (!UUID_RE.test(String(userId || ''))) return res.status(400).json({ error: 'Usuario invalido' })

    const authUser = await obtenerUsuarioAuth(cfg, userId)
    if (!authUser?.email) return res.status(404).json({ error: 'El usuario no existe en Auth' })
    if (authUser.banned_until && new Date(authUser.banned_until) > new Date()) {
      return res.status(400).json({ error: 'El usuario esta desactivado. Activalo antes de enviarle acceso.' })
    }

    // Usuarios invitados que todavia no confirmaron: se reenvia la invitacion.
    // Los ya confirmados (incluidos los creados con contraseña) reciben el de restablecer.
    const pendienteInvitacion = !authUser.email_confirmed_at && !authUser.last_sign_in_at
    const resp = pendienteInvitacion
      ? await enviarInvitacion(cfg, authUser.email, authUser.user_metadata?.full_name, req.body?.origin)
      : await enviarRecuperacion(cfg, authUser.email, req.body?.origin)

    if (!resp.ok) {
      const msg = await leerErrorGotrue(resp)
      const limite = resp.status === 429 || /rate|seconds|security purposes/i.test(msg)
      return res.status(limite ? 429 : 502).json({
        error: limite
          ? 'Ya se envio un correo hace poco a este usuario. Espera un minuto y volve a intentar.'
          : `No se pudo enviar el correo: ${msg}`,
      })
    }
    res.json({ success: true, tipo: pendienteInvitacion ? 'invitacion' : 'recuperacion', email: authUser.email })
  } catch (error) {
    console.error('[usuarios] send-access:', error)
    res.status(500).json({ error: 'Error interno al enviar el correo' })
  }
})

// Editar usuario: nombre, correo, rol y foto (el estado va por set-active).
// El correo se cambia en Auth (sin pedir confirmacion al usuario) y en el perfil.
// La foto llega en base64 (JPEG de 256x256 armado en el navegador, unos 30 KB, entra
// en el límite de express.json) y se sube
// al bucket "avatars" con la service role.
app.post('/api/admin/users/update', async (req, res) => {
  try {
    const ctx = await requireAdmin(req, res)
    if (!ctx) return
    const { cfg } = ctx
    const userId = String(req.body?.userId || '')
    const fullName = String(req.body?.fullName || '').trim()
    const email = String(req.body?.email || '').trim().toLowerCase()
    const roleId = req.body?.roleId || null
    const avatarBase64 = typeof req.body?.avatarBase64 === 'string' ? req.body.avatarBase64 : null
    const quitarAvatar = req.body?.quitarAvatar === true

    if (!UUID_RE.test(userId)) return res.status(400).json({ error: 'Usuario invalido' })
    if (!fullName) return res.status(400).json({ error: 'El nombre es obligatorio' })
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return res.status(400).json({ error: 'El email no tiene un formato valido' })
    }
    if (roleId && !UUID_RE.test(roleId)) return res.status(400).json({ error: 'Rol invalido' })

    const actualRes = await fetch(`${cfg.url}/rest/v1/user_profiles?id=eq.${userId}&select=email,avatar_url`, { headers: cfg.headers })
    const [actual] = actualRes.ok ? await actualRes.json() : []
    if (!actual) return res.status(404).json({ error: 'El usuario no existe' })

    // Correo: no puede repetirse y se cambia primero en Auth (es con el que inicia sesion)
    const cambiaEmail = email !== String(actual.email || '').toLowerCase()
    if (cambiaEmail) {
      const dupRes = await fetch(
        `${cfg.url}/rest/v1/user_profiles?email=ilike.${encodeURIComponent(email)}&id=neq.${userId}&select=id`,
        { headers: cfg.headers }
      )
      const dup = dupRes.ok ? await dupRes.json() : []
      if (dup.length > 0) return res.status(409).json({ error: 'Ya existe otro usuario con ese email' })
      const authRes = await fetch(`${cfg.url}/auth/v1/admin/users/${userId}`, {
        method: 'PUT',
        headers: cfg.headers,
        body: JSON.stringify({ email, email_confirm: true }),
      })
      if (!authRes.ok) {
        return res.status(502).json({ error: `No se pudo cambiar el correo: ${await leerErrorGotrue(authRes)}` })
      }
    }

    // Foto
    let avatarUrl
    if (avatarBase64) {
      const datos = avatarBase64.replace(/^data:image\/\w+;base64,/, '')
      const buffer = Buffer.from(datos, 'base64')
      if (buffer.length > 2 * 1024 * 1024) return res.status(400).json({ error: 'La foto es muy pesada' })
      const ruta = `avatars/${userId}-${Date.now()}.jpg`
      const subida = await fetch(`${cfg.url}/storage/v1/object/avatars/${ruta}`, {
        method: 'POST',
        headers: { apikey: cfg.headers.apikey, Authorization: cfg.headers.Authorization, 'Content-Type': 'image/jpeg', 'x-upsert': 'true' },
        body: buffer,
      })
      if (!subida.ok) {
        const detalle = await subida.text()
        console.error('[usuarios] update: foto no subida:', detalle)
        return res.status(502).json({ error: 'No se pudo subir la foto' })
      }
      avatarUrl = `${cfg.url}/storage/v1/object/public/avatars/${ruta}`
    } else if (quitarAvatar) {
      avatarUrl = null
    }
    // La foto anterior se borra (si era del bucket) para no acumular archivos
    if (avatarUrl !== undefined && actual.avatar_url) {
      const anterior = String(actual.avatar_url).split('/storage/v1/object/public/avatars/')[1]
      if (anterior) {
        await fetch(`${cfg.url}/storage/v1/object/avatars`, {
          method: 'DELETE',
          headers: cfg.headers,
          body: JSON.stringify({ prefixes: [anterior] }),
        }).catch(() => {})
      }
    }

    const cambios = { full_name: fullName, email, role_id: roleId, updated_at: new Date().toISOString() }
    if (avatarUrl !== undefined) cambios.avatar_url = avatarUrl
    const profileRes = await fetch(`${cfg.url}/rest/v1/user_profiles?id=eq.${userId}`, {
      method: 'PATCH',
      headers: { ...cfg.headers, Prefer: 'return=minimal' },
      body: JSON.stringify(cambios),
    })
    if (!profileRes.ok) {
      console.error('[usuarios] update: perfil no actualizado:', await profileRes.text())
      return res.status(500).json({ error: 'No se pudo guardar el usuario' })
    }

    res.json({ success: true, avatarUrl: avatarUrl ?? actual.avatar_url ?? null })
  } catch (error) {
    console.error('[usuarios] update:', error)
    res.status(500).json({ error: 'Error interno al guardar el usuario' })
  }
})

// Activar / desactivar: perfil + ban en Auth
app.post('/api/admin/users/set-active', async (req, res) => {
  try {
    const ctx = await requireAdmin(req, res)
    if (!ctx) return
    const { cfg, adminId } = ctx
    const { userId, isActive } = req.body || {}
    if (!UUID_RE.test(String(userId || '')) || typeof isActive !== 'boolean') {
      return res.status(400).json({ error: 'Parametros invalidos' })
    }
    if (!isActive && userId === adminId) {
      return res.status(400).json({ error: 'No podes desactivar tu propio usuario' })
    }

    const banRes = await fetch(`${cfg.url}/auth/v1/admin/users/${userId}`, {
      method: 'PUT',
      headers: cfg.headers,
      body: JSON.stringify({ ban_duration: isActive ? 'none' : BAN_USUARIO_INACTIVO }),
    })
    if (!banRes.ok) {
      return res.status(502).json({ error: `No se pudo actualizar el acceso: ${await leerErrorGotrue(banRes)}` })
    }

    const profileRes = await fetch(`${cfg.url}/rest/v1/user_profiles?id=eq.${userId}`, {
      method: 'PATCH',
      headers: { ...cfg.headers, Prefer: 'return=minimal' },
      body: JSON.stringify({ is_active: isActive, updated_at: new Date().toISOString() }),
    })
    if (!profileRes.ok) {
      // Se vuelve el ban atras para no dejar Auth y perfil desalineados.
      await fetch(`${cfg.url}/auth/v1/admin/users/${userId}`, {
        method: 'PUT',
        headers: cfg.headers,
        body: JSON.stringify({ ban_duration: isActive ? BAN_USUARIO_INACTIVO : 'none' }),
      }).catch(() => {})
      return res.status(500).json({ error: 'No se pudo actualizar el estado del usuario' })
    }

    res.json({ success: true })
  } catch (error) {
    console.error('[usuarios] set-active:', error)
    res.status(500).json({ error: 'Error interno al cambiar el estado' })
  }
})

/**
 * Tablas que guardan al usuario como autor o responsable y NO se borran con el.
 * Algunas bloquean el borrado en la BD y otras perderian el dato (SET NULL):
 * en ambos casos se pide desactivarlo, para no perder la trazabilidad.
 * Perfil, permisos y sesiones se borran solos en cascada desde auth.users.
 */
const REFERENCIAS_USUARIO = [
  { tabla: 'programaciones_onboarding', columna: 'created_by', etiqueta: 'Programaciones' },
  { tabla: 'programaciones_onboarding', columna: 'especialista_id', etiqueta: 'Programaciones (especialista)' },
  { tabla: 'asignaciones', columna: 'created_by', etiqueta: 'Asignaciones' },
  { tabla: 'devoluciones', columna: 'created_by', etiqueta: 'Devoluciones' },
  { tabla: 'garantias_conductores', columna: 'created_by', etiqueta: 'Garantías' },
  { tabla: 'abonos_conductores', columna: 'created_by', etiqueta: 'Abonos' },
  { tabla: 'tickets_favor', columna: 'created_by', etiqueta: 'Tickets a favor' },
  { tabla: 'siniestros_seguimientos', columna: 'created_by', etiqueta: 'Seguimientos de siniestros' },
  { tabla: 'penalidades_rechazos', columna: 'created_by', etiqueta: 'Penalidades' },
  { tabla: 'penalidades_rechazos', columna: 'updated_by', etiqueta: 'Penalidades' },
  { tabla: 'penalidades_rechazos', columna: 'rechazado_por', etiqueta: 'Penalidades' },
  { tabla: 'visitas', columna: 'citador_id', etiqueta: 'Visitas' },
  { tabla: 'visitas_atendedores', columna: 'user_id', etiqueta: 'Visitas (atendedor)' },
  { tabla: 'titulares', columna: 'updated_by', etiqueta: 'Titulares' },
  { tabla: 'ofertas_locacion', columna: 'updated_by', etiqueta: 'Ofertas de locación' },
  { tabla: 'periodos_facturacion', columna: 'created_by', etiqueta: 'Períodos de facturación' },
  { tabla: 'periodos_facturacion', columna: 'cerrado_por', etiqueta: 'Períodos de facturación' },
  { tabla: 'movimientos', columna: 'usuario_id', etiqueta: 'Movimientos de inventario' },
  { tabla: 'movimientos', columna: 'usuario_aprobador_id', etiqueta: 'Movimientos de inventario' },
  { tabla: 'pedidos_inventario', columna: 'usuario_registro_id', etiqueta: 'Pedidos de inventario' },
  { tabla: 'productos', columna: 'created_by', etiqueta: 'Productos' },
  { tabla: 'categorias', columna: 'created_by', etiqueta: 'Categorías' },
  { tabla: 'proveedores', columna: 'created_by', etiqueta: 'Proveedores' },
  { tabla: 'productos_proveedores', columna: 'created_by', etiqueta: 'Productos de proveedores' },
  { tabla: 'zonas_peligrosas', columna: 'created_by', etiqueta: 'Zonas peligrosas' },
  { tabla: 'hellosign_envios', columna: 'enviado_por', etiqueta: 'Envíos HelloSign' },
  { tabla: 'user_menu_permissions', columna: 'created_by', etiqueta: 'Permisos otorgados' },
  { tabla: 'user_submenu_permissions', columna: 'created_by', etiqueta: 'Permisos otorgados' },
]

// Eliminar usuario: solo si no tiene registros a su nombre (si los tiene, se desactiva)
app.post('/api/admin/users/delete', async (req, res) => {
  try {
    const ctx = await requireAdmin(req, res)
    if (!ctx) return
    const { cfg, adminId } = ctx
    const { userId } = req.body || {}
    if (!UUID_RE.test(String(userId || ''))) {
      return res.status(400).json({ error: 'Parametros invalidos' })
    }
    if (userId === adminId) {
      return res.status(400).json({ error: 'No podes eliminar tu propio usuario' })
    }

    const usos = await Promise.all(REFERENCIAS_USUARIO.map(async ({ tabla, columna, etiqueta }) => {
      const r = await fetch(
        `${cfg.url}/rest/v1/${tabla}?${columna}=eq.${userId}&select=${columna}&limit=1`,
        { headers: cfg.headers }
      )
      if (!r.ok) throw new Error(`No se pudo verificar ${tabla}.${columna}: HTTP ${r.status}`)
      const filas = await r.json()
      return filas.length > 0 ? etiqueta : null
    }))
    const conRegistros = [...new Set(usos.filter(Boolean))]
    if (conRegistros.length > 0) {
      return res.status(409).json({
        error: `El usuario tiene registros a su nombre (${conRegistros.join(', ')}). Desactivalo en lugar de eliminarlo.`,
        registros: conRegistros,
      })
    }

    // Borrar en Auth arrastra en cascada el perfil, los permisos y las sesiones.
    const delRes = await fetch(`${cfg.url}/auth/v1/admin/users/${userId}`, {
      method: 'DELETE',
      headers: cfg.headers,
    })
    if (delRes.status === 404) {
      // Perfil sin usuario de Auth (quedo huerfano): se borra directo.
      const profRes = await fetch(`${cfg.url}/rest/v1/user_profiles?id=eq.${userId}`, {
        method: 'DELETE',
        headers: { ...cfg.headers, Prefer: 'return=minimal' },
      })
      if (!profRes.ok) {
        return res.status(409).json({ error: 'No se pudo eliminar el perfil: tiene registros asociados. Desactivalo en lugar de eliminarlo.' })
      }
    } else if (!delRes.ok) {
      const detalle = await leerErrorGotrue(delRes)
      console.error('[usuarios] delete auth:', detalle)
      return res.status(409).json({ error: 'No se pudo eliminar: el usuario tiene registros asociados. Desactivalo en lugar de eliminarlo.' })
    }

    res.json({ success: true })
  } catch (error) {
    console.error('[usuarios] delete:', error)
    res.status(500).json({ error: 'Error interno al eliminar el usuario' })
  }
})

// =====================================================
// CONTRACT GENERATION
// =====================================================

const CONTRACT_CONFIG = {
  // Flag para alternar entre plantillas de producción y de prueba (TB)
  // true = usa plantillas TB (prueba) | false = usa plantillas de producción
  useTestTemplates: true,
  templates: {
    cartaOfertaTurno: '1nhZY3Lk4V-3PhaBAiFr-_0B-4oAkTxIdI5DWmzDS9Gk',
    actualizacionTurno: '1dIF48_QchY5mPl3H4SaE8KoZMdM_OjL6O667HENXEKw',
    cartaOfertaAutoCargo: '1IYK4z_0L8m0vM49FI_IKR-EmSnYOIs9WxYtlLdRU7XQ',
    actualizacionAutoCargo: '197gvFlYzb2csrjyzJ_r40OCv-1pEBjYO0uaOmYKLZXI',
    cartaOfertaPedidosYa: '1Zo6INIVFjdZWhuOF8F91iEjAWkIBg61lcxMCxcoRRQY',
    cartaOfertaAutoCargoBariloche: '1hAVB6eQ6LcCE_7YfB9llQLdGXN7EByHLvy0lG5YRQ5I',
    actualizacionAutoCargoBariloche: '1b2XCDQ2CYZJbQBYWuBfU3wV_MVqnPt7c36RxKuTqhMU',
    // Tarifa nueva (OCT-26 / Toshipass): una sola plantilla para todo documento
    // con tarifa nueva (Carta Oferta y Anexo, Turno y A cargo, cualquier sede).
    cartaOfertaToshipass: '1HX7OzmSlbVz8zu-MI_D3P0EwRIyMt1sycnktSztsYRM',
    // Tarifa nueva con vehiculo de cobertura Responsabilidad Civil (Mobility Management).
    cartaOfertaToshipassRC: '1iJ0VmzyDQ0Ms1W36HclF1uE8CEx3iJWHGyK9j5gN54Y',
    // Plantillas de prueba (TB)
    cartaOfertaTurnoTB: '1rjSKaYDUqls9T-NQU22CvR6TDfhCeX_rSlPREXh8CRQ',
    actualizacionTurnoTB: '1xSfKu0QzyOUBiP3tSBoQkm79pFK1b9XVr0-JNlNdOoo',
    cartaOfertaAutoCargoTB: '1_amfmBuFNIS_JtiAVvVAmWJXWET2tPhqpxQdORqMEOM',
    actualizacionAutoCargoTB: '1IB7Dstd_9t8JDSjHIBsiaIsZfKbhknLQWNWzktU2iyY',
    cartaOfertaAutoCargoBarilocheTB: '1_4DID8aqv3JvB7Xri1OV3EOHNfSi-0nDWC0rxTMDeVE',
    actualizacionAutoCargoBarilocheTB: '1b2XCDQ2CYZJbQBYWuBfU3wV_MVqnPt7c36RxKuTqhMU'
  },
  folders: {
    principal: '1qQCnLb5OB1RioLcZOK8s5nKqaIhA7Kt7',
    pedidosYa: '1UkINzRmBvmwEVZRtoa61V4EtNl3dRNRY',
    bariloche: '1RZfsv-xU_zJSBX26Vwj3-0hHuI9qV1M4'
  },
  nameToshify: 'MARCIAL JOSUE CARIDE GUZMAN',
  amounts: { diurno: '299.000', nocturno: '229.000' },
  // Periodo de la tarifa historica. Sus conceptos tienen el monto redondo del
  // lado CON IVA, asi que el documento lo arma con precio_final x 7 y sin
  // leyenda. Cualquier otro periodo tiene el redondo del lado SIN IVA y se
  // imprime como precio_semanal + " + IVA".
  // Mantener en sincronia con PERIODO_TARIFA_LEGACY en
  // src/modules/onboarding/tarifaConceptos.ts.
  periodoLegacy: 'ENE-26',
  propietarios: {
    'GRUPO CG S.A.S.': {
      owner: 'GRUPO CG S.A.S.',
      cuit_owner: '30-71834000-0',
      name_owner: 'MARCIAL JOSUE CARIDE GUZMAN',
      dni_owner: '36.802.416'
    },
    '44 DREAMS S.R.L.': {
      owner: '44 DREAMS S.R.L.',
      cuit_owner: '30-71934409-3',
      name_owner: 'RAUL GONZALO QUILODRAN LLAMAS',
      dni_owner: '27.175.143'
    }
  }
}

/**
 * Busca datos de un grupo de flota desde la tabla grupos_flota por razon_social.
 * Retorna null si no se encuentra (el caller debe usar fallback hardcodeado).
 */
async function getGrupoFlotaData(lookupField, lookupValue) {
  const supabaseUrl = process.env.VITE_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_KEY
  if (!supabaseUrl || !serviceKey || !lookupValue) return null
  try {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/grupos_flota?${lookupField}=eq.${encodeURIComponent(lookupValue)}&activo=eq.true&select=*&limit=1`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
    )
    if (!res.ok) return null
    const rows = await res.json()
    return rows && rows.length > 0 ? rows[0] : null
  } catch {
    return null
  }
}

/**
 * Resuelve el ID de la plantilla según la key y el flag useTestTemplates.
 * Si useTestTemplates es true, busca key + 'TB'. Si no existe, usa la original como fallback.
 */
function getTemplateId(templateKey) {
  if (CONTRACT_CONFIG.useTestTemplates) {
    const testKey = templateKey + 'TB'
    if (CONTRACT_CONFIG.templates[testKey]) {
      console.log(`[Contract] Usando plantilla TB: ${testKey}`)
      return CONTRACT_CONFIG.templates[testKey]
    }
    console.log(`[Contract] Plantilla TB no encontrada para ${testKey}, usando producción: ${templateKey}`)
  }
  return CONTRACT_CONFIG.templates[templateKey]
}

const TEMPLATE_TARIFA_NUEVA = 'cartaOfertaToshipass'
// Misma estructura que la Toshipass, para vehiculos con cobertura Responsabilidad Civil
const TEMPLATE_TARIFA_NUEVA_RC = 'cartaOfertaToshipassRC'

/** Plantillas OCT-26: comparten campos, validacion de poliza, correlativo y Completar Control. */
function esPlantillaTarifaNueva(templateKey) {
  return templateKey === TEMPLATE_TARIFA_NUEVA || templateKey === TEMPLATE_TARIFA_NUEVA_RC
}

/** Cobertura del vehiculo de tipo Responsabilidad Civil (vehiculos.cobertura es texto libre). */
function esResponsabilidadCivil(cobertura) {
  return /responsabilidad\s*civil/i.test(String(cobertura || ''))
}

/**
 * {{TYPE_OF_MINUTES}} (Anexo II, "Tipo de acta") segun el tipo de asignacion
 * elegido en Programacion.
 */
const TIPO_ACTA_POR_ASIGNACION = {
  entrega_auto: 'Entrega inicial',
  entrega_auto_cargo: 'Entrega inicial',
  asignacion_auto_cargo: 'Entrega inicial',
  asignacion_companero: 'Entrega inicial',
  cambio_auto: 'Cambio de vehículo',
  cambio_turno: 'Cambio de turno o modalidad',
  actualizacion_carta_oferta: 'Nuevo contrato (mismo vehículo)'
}

/**
 * Documento OCT-26 de un cambio de vehiculo: lleva los datos del vehiculo
 * devuelto ({{PLATE_CHANGE}} / {{KM_CHANGE}}), que se completan en Completar Control.
 * Mismo criterio en generate-contract y complete-control.
 */
function esCambioDeVehiculo(tipoAsignacion, vehiculoDevueltoId) {
  return tipoAsignacion === 'cambio_auto' && !!vehiculoDevueltoId
}

/** Numero de poliza valido: solo digitos (admite espacios, guiones, puntos y barras). */
function esNumeroPoliza(valor) {
  const v = String(valor || '').trim()
  return /^[\d\s\-./]+$/.test(v) && /\d/.test(v)
}

/** 'YYYY-MM-DD' -> 'DD/MM/YYYY' sin pasar por Date (evita el corrimiento de zona horaria). */
function formatFechaSolo(fecha) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(fecha || ''))
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

/**
 * Proximo correlativo de documentos con tarifa nueva del conductor (000001, 000002...).
 * Cada conductor tiene su propia secuencia y solo cuentan los documentos OCT-26.
 */
async function siguienteCorrelativo(conductorId) {
  const supabaseUrl = process.env.VITE_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const headers = { 'apikey': serviceKey, 'Authorization': `Bearer ${serviceKey}` }
  const res = await fetch(
    `${supabaseUrl}/rest/v1/documentos_generados?conductor_id=eq.${conductorId}&correlativo=not.is.null&select=correlativo&order=correlativo.desc&limit=1`,
    { headers }
  )
  if (!res.ok) throw new Error(`No se pudo calcular el correlativo del documento: ${await res.text()}`)
  const data = await res.json()
  return (Number(data?.[0]?.correlativo) || 0) + 1
}

/**
 * Determina qué plantilla usar según tipo_documento + modalidad + sede (+ tarifa)
 * esRC: el vehiculo tiene cobertura Responsabilidad Civil (solo cambia la tarifa nueva).
 */
function resolveTemplateKey(tipoDocumento, modalidad, sedeCode, tipoTarifa, esRC = false) {
  if (tipoDocumento === 'na') return null

  const isBariloche = sedeCode && sedeCode.toUpperCase() === 'BRC'

  // Bariloche no tiene modalidad turno, no generar contrato
  if (isBariloche && modalidad === 'turno') return null

  // Tarifa nueva (OCT-26): todo documento sale de la plantilla Toshipass,
  // o de su variante RC si el vehiculo tiene cobertura Responsabilidad Civil.
  // La tarifa antigua no cambia aunque el vehiculo sea RC.
  if (tipoTarifa === 'nueva' && (tipoDocumento === 'carta_oferta' || tipoDocumento === 'anexo')) {
    return esRC ? TEMPLATE_TARIFA_NUEVA_RC : TEMPLATE_TARIFA_NUEVA
  }

  if (tipoDocumento === 'carta_oferta') {
    if (isBariloche) return 'cartaOfertaAutoCargoBariloche'
    if (modalidad === 'a_cargo') return 'cartaOfertaAutoCargo'
    return 'cartaOfertaTurno'
  }

  if (tipoDocumento === 'anexo') {
    if (isBariloche) return 'actualizacionAutoCargoBariloche'
    if (modalidad === 'a_cargo') return 'actualizacionAutoCargo'
    return 'actualizacionTurno'
  }

  return null
}

/**
 * Determina la carpeta raíz según sede
 */
function resolveRootFolder(sedeCode) {
  if (sedeCode && sedeCode.toUpperCase() === 'BRC') return CONTRACT_CONFIG.folders.bariloche
  return CONTRACT_CONFIG.folders.principal
}

/**
 * Busca o crea la carpeta del conductor en Drive
 */
async function findOrCreateConductorFolder(drive, conductorDni, conductorNombre, rootFolderId) {
  const folderName = conductorNombre
  const folderNameLegacy = `${conductorDni} - ${conductorNombre}`

  // Buscar carpeta con formato nuevo (solo nombre)
  const searchRes = await drive.files.list({
    q: `name='${folderName.replace(/'/g, "\\'")}' and '${rootFolderId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
    fields: 'files(id, name)',
    supportsAllDrives: true,
    includeItemsFromAllDrives: true
  })

  if (searchRes.data.files && searchRes.data.files.length > 0) {
    const folder = searchRes.data.files[0]
    return { folderId: folder.id, folderUrl: `https://drive.google.com/drive/folders/${folder.id}`, folderName: folder.name, created: false }
  }

  // Buscar carpeta con formato legacy (DNI - nombre) para no crear duplicados
  if (conductorDni) {
    const searchLegacy = await drive.files.list({
      q: `name='${folderNameLegacy.replace(/'/g, "\\'")}' and '${rootFolderId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
      fields: 'files(id, name)',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true
    })

    if (searchLegacy.data.files && searchLegacy.data.files.length > 0) {
      const folder = searchLegacy.data.files[0]
      return { folderId: folder.id, folderUrl: `https://drive.google.com/drive/folders/${folder.id}`, folderName: folder.name, created: false }
    }
  }

  // Crear carpeta nueva (solo nombre, sin DNI)
  const createRes = await drive.files.create({
    requestBody: {
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [rootFolderId]
    },
    fields: 'id',
    supportsAllDrives: true
  })

  // Compartir carpeta con el dominio toshify.com.ar
  try {
    await drive.permissions.create({
      fileId: createRes.data.id,
      requestBody: {
        role: 'writer',
        type: 'domain',
        domain: 'toshify.com.ar'
      },
      supportsAllDrives: true,
      sendNotificationEmail: false
    })
  } catch (permErr) {
    console.warn(`[Drive] No se pudo compartir carpeta ${createRes.data.id}: ${permErr.message}`)
  }

  return {
    folderId: createRes.data.id,
    folderUrl: `https://drive.google.com/drive/folders/${createRes.data.id}`,
    folderName,
    created: true
  }
}

/**
 * Obtiene datos del conductor desde Supabase (con JOINs para estado_civil y nacionalidad)
 */
async function fetchConductorData(conductorId) {
  const supabaseUrl = process.env.VITE_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  const res = await fetch(
    `${supabaseUrl}/rest/v1/conductores?id=eq.${conductorId}&select=*,estados_civiles(descripcion),nacionalidades(descripcion)`,
    {
      headers: {
        'apikey': serviceKey,
        'Authorization': `Bearer ${serviceKey}`
      }
    }
  )

  if (!res.ok) throw new Error(`Error fetching conductor: ${res.statusText}`)
  const data = await res.json()
  if (!data || data.length === 0) throw new Error(`Conductor ${conductorId} no encontrado`)
  return data[0]
}

/**
 * Obtiene datos del vehículo desde Supabase
 */
async function fetchVehiculoData(vehiculoId) {
  const supabaseUrl = process.env.VITE_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  const res = await fetch(
    `${supabaseUrl}/rest/v1/vehiculos?id=eq.${vehiculoId}&select=patente,marca,modelo,color,anio,numero_motor,numero_chasis,kilometraje_actual,gnc,cobertura,seguro_numero,seguro_vigencia,notas`,
    {
      headers: {
        'apikey': serviceKey,
        'Authorization': `Bearer ${serviceKey}`
      }
    }
  )

  if (!res.ok) throw new Error(`Error fetching vehiculo: ${res.statusText}`)
  const data = await res.json()
  if (!data || data.length === 0) throw new Error(`Vehiculo ${vehiculoId} no encontrado`)
  return data[0]
}

/**
 * Obtiene el código de la sede desde Supabase
 */
async function fetchSedeCode(sedeId) {
  if (!sedeId) return 'BSAS'
  const supabaseUrl = process.env.VITE_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  const res = await fetch(
    `${supabaseUrl}/rest/v1/sedes?id=eq.${sedeId}&select=codigo`,
    {
      headers: {
        'apikey': serviceKey,
        'Authorization': `Bearer ${serviceKey}`
      }
    }
  )

  if (!res.ok) {
    console.error(`[fetchSedeCode] Error al consultar sede ${sedeId}: HTTP ${res.status}`)
    return 'BSAS'
  }
  const data = await res.json()
  return data[0]?.codigo || 'BSAS'
}

/**
 * Actualiza drive_contract_folder_url del conductor en Supabase
 * (carpeta de contratos, separada de la carpeta de documentación)
 */
async function updateConductorDriveUrl(conductorId, folderUrl) {
  const supabaseUrl = process.env.VITE_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  await fetch(
    `${supabaseUrl}/rest/v1/conductores?id=eq.${conductorId}`,
    {
      method: 'PATCH',
      headers: {
        'apikey': serviceKey,
        'Authorization': `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal'
      },
      body: JSON.stringify({ drive_contract_folder_url: folderUrl })
    }
  )
}

/**
 * Registra el documento generado en la tabla documentos_generados
 */
async function saveDocumentoGenerado(record) {
  const supabaseUrl = process.env.VITE_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  const res = await fetch(
    `${supabaseUrl}/rest/v1/documentos_generados`,
    {
      method: 'POST',
      headers: {
        'apikey': serviceKey,
        'Authorization': `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=representation'
      },
      body: JSON.stringify(record)
    }
  )

  if (!res.ok) {
    console.error('Error saving documento_generado:', await res.text())
  }
}

/**
 * Formatea fecha de nacimiento a DD/MM/YYYY
 */
function formatDate(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return dateStr
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
}

// Equivalencia de codigos de alquiler en Tarifa Nueva. Replica del mapa de
// src/modules/onboarding/tarifaConceptos.ts, useCobroTeoricoData y
// ReporteFacturacionTab.
const CODIGO_TARIFA_NUEVA = {
  P001: 'P021', P002: 'P022', P013: 'P023', P014: 'P024', P015: 'P025', P016: 'P026'
}

/**
 * Determina el código del concepto de facturación según turno, modalidad, GNC
 * del vehículo y tipo de tarifa.
 * Mapeo (tarifa antigua):
 *   Diurno  + GNC → P001 | Diurno  sin GNC → P014
 *   Nocturno + GNC → P013 | Nocturno sin GNC → P015
 *   A Cargo + GNC → P002 | A Cargo sin GNC → P016
 * Con tipoTarifa === 'nueva' se traduce al equivalente P021-P026.
 */
function resolveConceptoCodigo(turno, modalidad, gnc, tipoTarifa) {
  const tieneGnc = !!gnc
  let codigo
  if (modalidad === 'a_cargo' || !turno) {
    codigo = tieneGnc ? 'P002' : 'P016'
  } else if (turno === 'nocturno') {
    codigo = tieneGnc ? 'P013' : 'P015'
  } else {
    // diurno (default)
    codigo = tieneGnc ? 'P001' : 'P014'
  }
  return tipoTarifa === 'nueva' ? (CODIGO_TARIFA_NUEVA[codigo] || codigo) : codigo
}

/** Periodo del final de la descripcion: "... DIURNO ENE-26" -> "ENE-26".
 *  Replica de extraerPeriodo() en src/modules/onboarding/tarifaConceptos.ts. */
function extraerPeriodoConcepto(descripcion) {
  const ultimo = (descripcion || '').trim().split(/\s+/).pop() || ''
  return /^[A-Za-zÁÉÍÓÚÑ]{3}-\d{2}$/i.test(ultimo) ? ultimo.toUpperCase() : ''
}

/** Formatea en pesos argentinos: 299000 -> "$299.000,00". */
function formatearImporteSemanal(valor) {
  return '$' + valor.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/**
 * Consulta conceptos_nomina y devuelve el importe ya formateado que va en el
 * documento, según el período del concepto:
 *   - periodoLegacy (ENE-26): precio_final (diario c/IVA) × 7 → "$299.000,00"
 *   - cualquier otro: precio_semanal (semanal s/IVA) → "$548.000,00 + IVA"
 * Lanza si un período no legacy no tiene precio_semanal cargado.
 */
async function fetchAmountFromConceptos(turno, modalidad, gnc, tipoTarifa) {
  const codigo = resolveConceptoCodigo(turno, modalidad, gnc, tipoTarifa)
  const supabaseUrl = process.env.VITE_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  const res = await fetch(
    `${supabaseUrl}/rest/v1/conceptos_nomina?codigo=eq.${codigo}&select=*`,
    {
      headers: {
        'apikey': serviceKey,
        'Authorization': `Bearer ${serviceKey}`
      }
    }
  )

  if (!res.ok) {
    console.error(`[Contract] Error fetching concepto ${codigo}: ${res.statusText}`)
    return null
  }

  const data = await res.json()
  if (!data || data.length === 0) {
    console.error(`[Contract] Concepto ${codigo} no encontrado`)
    return null
  }

  const concepto = data[0]
  // Período de la vigencia del concepto; si no está cargado, el sufijo del nombre.
  const periodo = (concepto.periodo || '').trim().toUpperCase() || extraerPeriodoConcepto(concepto.descripcion)

  // Tarifa historica (periodoLegacy): el monto redondo esta del lado CON IVA,
  // se recompone desde el precio diario. Comportamiento original, sin cambios.
  if (periodo === CONTRACT_CONFIG.periodoLegacy) {
    if (concepto.precio_final == null) {
      console.error(`[Contract] Concepto ${codigo} (${periodo}) sin precio_final`)
      return null
    }
    // Multiplicar x 7 (valor diario → total semanal que va en el documento)
    // Redondear a entero para evitar decimales por aritmética de punto flotante
    const precioFinal = Math.round(concepto.precio_final * 7)
    const formatted = formatearImporteSemanal(precioFinal)
    console.log(`[Contract] AMOUNT: concepto ${codigo} (${periodo}) → diario $${concepto.precio_final} x 7 = ${formatted} (con IVA)`)
    return formatted
  }

  // Periodos posteriores: el monto redondo esta del lado SIN IVA y el documento
  // lo expresa como neto + leyenda. Sin precio_semanal no hay neto confiable
  // (precio_final incluye IVA), asi que se aborta en vez de imprimir un importe
  // con IVA rotulado "+ IVA".
  const precioSemanal = Number(concepto.precio_semanal)
  if (!precioSemanal || precioSemanal <= 0) {
    throw new Error(
      `El concepto ${codigo} (${periodo || 'sin periodo'}) no tiene cargado "Total por semana (Sin IVA)". ` +
      'Cargalo en Facturacion → Conceptos antes de generar el documento.'
    )
  }

  const formatted = `${formatearImporteSemanal(precioSemanal)} + IVA`
  console.log(`[Contract] AMOUNT: concepto ${codigo} (${periodo}) → semanal sin IVA = ${formatted}`)
  return formatted
}

/**
 * Genera un documento (docx + pdf) para un conductor específico
 * Retorna { googleDocUrl, pdfUrl, folderUrl, folderId }
 */
async function generateContractForConductor({
  drive, conductor, vehiculo, templateKey, turno, sedeCode, modalidad, propietario, tipoTarifa,
  tipoDocumento, tipoAsignacion, vehiculoDevueltoId
}) {
  const templateId = getTemplateId(templateKey)
  if (!templateId) throw new Error(`Template no encontrada para key: ${templateKey}`)
  const esTarifaNueva = esPlantillaTarifaNueva(templateKey)

  // Plantilla OCT-26: la poliza es obligatoria y el numero tiene que ser numerico
  // (Programacion ya lo valida antes de enviar; esto cubre cualquier otro camino).
  if (esTarifaNueva) {
    const faltan = []
    if (!vehiculo.cobertura?.trim()) faltan.push('Cobertura')
    if (!esNumeroPoliza(vehiculo.seguro_numero)) faltan.push('Número de Póliza (debe ser numérico)')
    if (!formatFechaSolo(vehiculo.seguro_vigencia)) faltan.push('Vigencia Seguro')
    if (faltan.length > 0) {
      throw new Error(`Revisar datos del seguro del vehículo ${vehiculo.patente}: ${faltan.join(', ')}`)
    }
  }
  // Correlativo por conductor, solo documentos OCT-26
  const correlativo = esTarifaNueva ? await siguienteCorrelativo(conductor.id) : null

  console.log(`[Contract] Generando ${templateKey} para ${conductor.nombres} ${conductor.apellidos}`)

  // 1. Exportar plantilla como .docx desde Drive
  const exportRes = await drive.files.export(
    { fileId: templateId, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
    { responseType: 'arraybuffer' }
  )

  const templateBuffer = Buffer.from(exportRes.data)

  // 2. Reemplazar variables con docxtemplater
  //    Las plantillas usan {{VARIABLE}}, docxtemplater por defecto usa { y }
  //    Configuramos delimitadores personalizados
  const zip = new PizZip(templateBuffer)
  const doc = new Docxtemplater(zip, {
    delimiters: { start: '{{', end: '}}' },
    paragraphLoop: true,
    linebreaks: true,
    nullGetter: (part) => `{{${part.value}}}`  // Variables sin dato se dejan como placeholder
  })

  const fullName = `${conductor.nombres || ''} ${conductor.apellidos || ''}`.trim().toUpperCase()
  const amount = await fetchAmountFromConceptos(turno, modalidad, vehiculo.gnc, tipoTarifa)

  // Solo incluir variables que tengan dato real, las vacías las maneja nullGetter
  const renderData = {}
  const addIfPresent = (key, value) => { if (value) renderData[key] = value }

  addIfPresent('NAME', fullName)
  addIfPresent('DNI', conductor.numero_dni?.toUpperCase())
  addIfPresent('ADDRESS', conductor.direccion?.toUpperCase())
  addIfPresent('MAIL', conductor.email?.toUpperCase())
  addIfPresent('PHONENUMBER', conductor.telefono_contacto?.toUpperCase())
  addIfPresent('DATEOFBIRTH', formatDate(conductor.fecha_nacimiento))
  addIfPresent('CITIZEN', conductor.nacionalidades?.descripcion?.toUpperCase())
  addIfPresent('MARITALSTATUS', conductor.estados_civiles?.descripcion?.toUpperCase())
  addIfPresent('PLATE', vehiculo.patente?.toUpperCase())
  addIfPresent('SHIFT', turno?.toUpperCase())
  addIfPresent('MAKE', vehiculo.marca?.toUpperCase())
  addIfPresent('MODEL', vehiculo.modelo?.toUpperCase())
  addIfPresent('COLOR', vehiculo.color?.toUpperCase())
  addIfPresent('YEAR', vehiculo.anio ? String(vehiculo.anio) : null)
  addIfPresent('ENGINE NUMBER', vehiculo.numero_motor?.toUpperCase())
  addIfPresent('CHASSIS NUMBER', vehiculo.numero_chasis?.toUpperCase())
  addIfPresent('AMOUNT', amount)
  addIfPresent('AMMOUNT', amount)
  addIfPresent('COVERAGE', vehiculo.cobertura?.toUpperCase())
  if (esTarifaNueva) {
    addIfPresent('NUM_COVERAGE', String(vehiculo.seguro_numero).trim())
    addIfPresent('VALIDITY_COVERAGE', formatFechaSolo(vehiculo.seguro_vigencia))
    addIfPresent('VERSION', String(correlativo).padStart(6, '0'))
    addIfPresent('TYPE_OF_MINUTES', TIPO_ACTA_POR_ASIGNACION[tipoAsignacion] || 'Entrega inicial')
    // Vehiculo devuelto: en un cambio de vehiculo {{PLATE_CHANGE}} / {{KM_CHANGE}}
    // quedan pendientes y se completan en /api/complete-control con el km real de
    // la entrega. Si no es cambio de vehiculo van directamente como N/A.
    if (!esCambioDeVehiculo(tipoAsignacion, vehiculoDevueltoId)) {
      addIfPresent('PLATE_CHANGE', 'N/A')
      addIfPresent('KM_CHANGE', 'N/A')
    }
  }
  addIfPresent('MODE', modalidad === 'a_cargo' ? 'A CARGO' : (turno === 'nocturno' ? 'NOCTURNO' : 'DIURNO'))
  // {{OBSERVATIONS}} NO se llena al generar el contrato: se completa en
  // /api/complete-control con lo que el usuario confirma en el modal
  // "Completar Control" (que precarga vehiculos.notas como sugerencia).
  // Antes se llenaba aca con vehiculo.notas y eso consumia el placeholder:
  // las observaciones del control nunca llegaban al documento.
  addIfPresent('NAMETOSHIFY', CONTRACT_CONFIG.nameToshify)
  addIfPresent('ACTUALYEAR', String(new Date().getFullYear()))
  // {{KM}} se rellena en /api/complete-control al momento de la entrega real del vehículo,
  // no al generar el contrato. Dejarlo como placeholder via nullGetter.

  // Variables de propietario (busca en grupos_flota, fallback a hardcode)
  const grupoFlotaDB = await getGrupoFlotaData('razon_social', propietario)
  const ownerData = grupoFlotaDB
    ? { owner: grupoFlotaDB.razon_social, cuit_owner: grupoFlotaDB.cuit, name_owner: grupoFlotaDB.representante_nombre, dni_owner: grupoFlotaDB.representante_dni }
    : (CONTRACT_CONFIG.propietarios[propietario] || CONTRACT_CONFIG.propietarios['GRUPO CG S.A.S.'])
  addIfPresent('OWNER', ownerData.owner)
  addIfPresent('CUIT_OWNER', ownerData.cuit_owner)
  addIfPresent('NAME_OWNER', ownerData.name_owner)
  addIfPresent('DNI_OWNER', ownerData.dni_owner)
  // Mantener NAMETOSHIFY por compatibilidad con plantillas existentes
  addIfPresent('NAMETOSHIFY', ownerData.name_owner)

  try {
    doc.render(renderData)
  } catch (renderErr) {
    // docxtemplater guarda el detalle de cada error en properties.errors
    if (renderErr.properties && renderErr.properties.errors) {
      const details = renderErr.properties.errors.map((e, i) => {
        const props = e.properties || {}
        return `  [${i + 1}] ${e.message} | tag: "${props.tag || props.xtag || '?'}" | offset: ${props.offset ?? '?'}`
      }).join('\n')
      console.error(`[Contract] Template render errors (${templateKey}):\n${details}`)
      throw new Error(`Error en plantilla "${templateKey}": ${renderErr.properties.errors.length} error(es).\n${details}`)
    }
    throw renderErr
  }

  const docxBuffer = doc.getZip().generate({ type: 'nodebuffer' })

  // 3. Buscar o crear carpeta del conductor
  const rootFolderId = resolveRootFolder(sedeCode)
  const folder = await findOrCreateConductorFolder(
    drive,
    conductor.numero_dni || '',
    fullName,
    rootFolderId
  )

  // 4. Generar nombre de archivo
  // Formato: "TIPO - MODALIDAD[ - TURNO] - NOMBRE"
  // Ejemplos:
  //   Carta Oferta - A Cargo - NOMBRE
  //   Carta Oferta - Turno - Diurno - NOMBRE
  //   Actualizacion Carta Oferta - Auto a Cargo Bariloche - NOMBRE
  const tipoLabel = esTarifaNueva
    ? `${tipoDocumento === 'anexo' ? 'Actualizacion Carta Oferta' : 'Carta Oferta'} OCT-26 N° ${String(correlativo).padStart(6, '0')}`
    : templateKey.includes('cartaOferta') ? 'Carta Oferta' : 'Actualizacion Carta Oferta'
  const sedeLabel = sedeCode?.toUpperCase() === 'BRC' ? ' Bariloche' : ''
  const isAutoCargo = modalidad === 'a_cargo'
  const modalidadLabel = isAutoCargo ? `Auto a Cargo${sedeLabel}` : `Turno${sedeLabel}`
  const turnoLabel = (!isAutoCargo && turno) ? (turno === 'diurno' ? 'Diurno' : 'Nocturno') : ''
  const fileName = turnoLabel
    ? `${tipoLabel} - ${modalidadLabel} - ${turnoLabel} - ${fullName}`
    : `${tipoLabel} - ${modalidadLabel} - ${fullName}`

  // 5. Subir como Google Doc (documento definitivo, editable por Apps Script)
  const googleDoc = await drive.files.create({
    requestBody: {
      name: fileName,
      parents: [folder.folderId],
      mimeType: 'application/vnd.google-apps.document'
    },
    media: {
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      body: Readable.from(docxBuffer)
    },
    fields: 'id, webViewLink',
    supportsAllDrives: true
  })

  // 6. (PDF deshabilitado por ahora - se implementará más adelante)

  // 7. Siempre actualizar drive_folder_url del conductor
  const finalFolderUrl = `https://drive.google.com/drive/folders/${folder.folderId}`
  await updateConductorDriveUrl(conductor.id, finalFolderUrl)

  console.log(`[Contract] OK: ${fileName} → doc: ${googleDoc.data.id}`)

  return {
    correlativo,
    googleDocUrl: googleDoc.data.webViewLink,
    googleDocId: googleDoc.data.id,
    pdfUrl: null,
    folderUrl: `https://drive.google.com/drive/folders/${folder.folderId}`,
    folderId: folder.folderId
  }
}

// API: Generate contract documents
app.post('/api/generate-contract', async (req, res) => {
  try {
    const {
      conductor_id,        // UUID (modo a_cargo) o null
      conductor_diurno_id, // UUID (modo turno) o null
      conductor_nocturno_id, // UUID (modo turno) o null
      vehiculo_id,
      tipo_documento,      // 'carta_oferta' | 'anexo' (modo a_cargo)
      documento_diurno,    // 'carta_oferta' | 'anexo' | 'na' (modo turno)
      documento_nocturno,  // 'carta_oferta' | 'anexo' | 'na' (modo turno)
      tipo_tarifa,           // 'antigua' | 'nueva' (modo a_cargo)
      tipo_tarifa_diurno,    // 'antigua' | 'nueva' (modo turno)
      tipo_tarifa_nocturno,  // 'antigua' | 'nueva' (modo turno)
      tipo_asignacion,          // tipo de asignacion de Programacion (modo a_cargo)
      tipo_asignacion_diurno,   // (modo turno)
      tipo_asignacion_nocturno, // (modo turno)
      vehiculo_devuelto_id,     // vehiculo que se devuelve en un cambio de auto
      modalidad,           // 'turno' | 'a_cargo'
      sede_id,
      programacion_id,     // UUID de la programación creada
      propietario,         // razon_social del grupo de flota
      created_by,
      created_by_name
    } = req.body

    if (!vehiculo_id) {
      return res.status(400).json({ error: 'Falta vehiculo_id' })
    }

    const drive = getDriveServiceFull()
    const sedeCode = await fetchSedeCode(sede_id)
    const vehiculo = await fetchVehiculoData(vehiculo_id)
    const vehiculoEsRC = esResponsabilidadCivil(vehiculo.cobertura)

    const results = []

    if (modalidad === 'a_cargo' && conductor_id) {
      // Modo A CARGO: un solo conductor
      if (tipo_documento && tipo_documento !== 'na') {
        const templateKey = resolveTemplateKey(tipo_documento, 'a_cargo', sedeCode, tipo_tarifa || 'antigua', vehiculoEsRC)
        if (templateKey) {
          const conductor = await fetchConductorData(conductor_id)
          const result = await generateContractForConductor({
            drive, conductor, vehiculo, templateKey, turno: null, sedeCode, modalidad: 'a_cargo', propietario,
            tipoTarifa: tipo_tarifa || 'antigua',
            tipoDocumento: tipo_documento,
            tipoAsignacion: tipo_asignacion,
            vehiculoDevueltoId: vehiculo_devuelto_id
          })

          await saveDocumentoGenerado({
            programacion_id,
            conductor_id,
            tipo_documento,
            plantilla_usada: templateKey,
            ...(result.correlativo ? { correlativo: result.correlativo } : {}),
            turno: null,
            url_docx: result.googleDocUrl,
            url_pdf: result.pdfUrl,
            google_doc_id: result.googleDocId,
            drive_folder_url: result.folderUrl,
            drive_folder_id: result.folderId,
            estado: 'generado',
            sede_id,
            created_by,
            created_by_name
          })

          results.push({
            conductor_id,
            conductor_nombre: `${conductor.nombres} ${conductor.apellidos}`,
            turno: null,
            ...result
          })
        }
      }
    } else if (modalidad === 'turno') {
      // Modo TURNO: hasta 2 conductores
      const turnoConfigs = [
        { id: conductor_diurno_id, doc: documento_diurno, turno: 'diurno', tarifa: tipo_tarifa_diurno || tipo_tarifa || 'antigua',
          tipoAsignacion: tipo_asignacion_diurno || tipo_asignacion },
        { id: conductor_nocturno_id, doc: documento_nocturno, turno: 'nocturno', tarifa: tipo_tarifa_nocturno || tipo_tarifa || 'antigua',
          tipoAsignacion: tipo_asignacion_nocturno || tipo_asignacion }
      ]

      for (const cfg of turnoConfigs) {
        if (cfg.id && cfg.doc && cfg.doc !== 'na') {
          const templateKey = resolveTemplateKey(cfg.doc, 'turno', sedeCode, cfg.tarifa, vehiculoEsRC)
          if (templateKey) {
            const conductor = await fetchConductorData(cfg.id)
            const result = await generateContractForConductor({
              drive, conductor, vehiculo, templateKey, turno: cfg.turno, sedeCode, modalidad: 'turno', propietario,
              tipoTarifa: cfg.tarifa,
              tipoDocumento: cfg.doc,
              tipoAsignacion: cfg.tipoAsignacion,
              vehiculoDevueltoId: vehiculo_devuelto_id
            })

            await saveDocumentoGenerado({
              programacion_id,
              conductor_id: cfg.id,
              tipo_documento: cfg.doc,
              plantilla_usada: templateKey,
              ...(result.correlativo ? { correlativo: result.correlativo } : {}),
              turno: cfg.turno,
              url_docx: result.googleDocUrl,
              url_pdf: result.pdfUrl,
              google_doc_id: result.googleDocId,
              drive_folder_url: result.folderUrl,
              drive_folder_id: result.folderId,
              estado: 'generado',
              sede_id,
              created_by,
              created_by_name
            })

            results.push({
              conductor_id: cfg.id,
              conductor_nombre: `${conductor.nombres} ${conductor.apellidos}`,
              turno: cfg.turno,
              ...result
            })
          }
        }
      }
    }

    if (results.length === 0) {
      return res.json({
        success: true,
        message: 'No se generaron documentos (tipo_documento es "na" o no se proporcionaron conductores)',
        documents: []
      })
    }

    res.json({ success: true, documents: results })
  } catch (error) {
    console.error('[Contract] Error:', error.message)
    res.status(500).json({ error: error.message, details: error.message })
  }
})

// Servicio Google Docs API (para editar documentos existentes)
function getDocsService() {
  const clientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL
  const privateKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/g, '\n')
  if (!clientEmail || !privateKey) throw new Error('Missing Google Service Account credentials')

  const auth = new google.auth.GoogleAuth({
    credentials: { client_email: clientEmail, private_key: privateKey },
    scopes: ['https://www.googleapis.com/auth/documents', 'https://www.googleapis.com/auth/drive']
  })

  return google.docs({ version: 'v1', auth })
}

// API: Completar Control — edita el Google Doc existente y genera PDF
app.post('/api/complete-control', async (req, res) => {
  try {
    const {
      conductor_id,
      asignacion_id,
      // Campos de control
      km,
      ltnafta,
      observations,
      cristal_status,
      carter,
      tires,
      others_docs,
      other_accesory,
      make_chains,
      status_chains,
      tensioners_chains,
      others_kit,
      // Plantilla OCT-26, solo en cambio de vehiculo: km del vehiculo devuelto
      km_change
    } = req.body

    if (!conductor_id) {
      return res.status(400).json({ error: 'Falta campo requerido: conductor_id' })
    }
    if (!km || !ltnafta) {
      return res.status(400).json({ error: 'KM y LTNAFTA son obligatorios' })
    }

    // 1. Buscar el documento generado para este conductor en la programación correcta
    const supabaseUrl = process.env.VITE_SUPABASE_URL
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    const authHeaders = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }

    if (!asignacion_id) {
      return res.status(400).json({ error: 'Falta campo requerido: asignacion_id' })
    }

    // 1.a — Defensa en profundidad: si el `documento` de este conductor en la asignación es
    // N/A, no aplica generar nada. Devolvemos OK con skipped:true para que el frontend
    // pueda continuar con los otros conductores sin romper el flujo.
    const acQuery = await fetch(
      `${supabaseUrl}/rest/v1/asignaciones_conductores?asignacion_id=eq.${asignacion_id}&conductor_id=eq.${conductor_id}&select=documento`,
      { headers: authHeaders }
    )
    const acData = await acQuery.json()
    const documentoAC = String((Array.isArray(acData) && acData[0]?.documento) || '').toUpperCase().trim()
    if (documentoAC === 'N/A' || documentoAC === 'NA' || documentoAC === '') {
      console.log(`[Control] Conductor ${conductor_id} tiene documento "${documentoAC || '(vacío)'}" en la asignación — se omite (no aplica generar contrato).`)
      return res.json({ success: true, skipped: true, reason: 'documento_na' })
    }

    // 1.b — Buscar la programación origen vía la FK inversa (programaciones_onboarding.asignacion_id).
    // OJO: `asignaciones` NO tiene columna `programacion_id`. La relación es solo desde la programación.
    const progQuery = await fetch(
      `${supabaseUrl}/rest/v1/programaciones_onboarding?asignacion_id=eq.${asignacion_id}&select=id,tipo_asignacion,tipo_asignacion_diurno,tipo_asignacion_nocturno,vehiculo_cambio_id&limit=1`,
      { headers: authHeaders }
    )
    const progData = await progQuery.json()
    const progRow = (Array.isArray(progData) && progData[0]) || null
    const progId = progRow?.id || null
    if (!progId) {
      return res.status(404).json({ error: 'La asignación no tiene programación origen registrada. No se puede determinar el contrato correspondiente.' })
    }

    // 1.c — Buscar el documento de ESTE conductor en ESTA programación (sin fallback peligroso).
    const docQueryUrl = `${supabaseUrl}/rest/v1/documentos_generados?conductor_id=eq.${conductor_id}&programacion_id=eq.${progId}&google_doc_id=not.is.null&limit=1`
    console.log(`[Control] Buscando documento programacion_id=${progId} conductor_id=${conductor_id}`)

    const docQuery = await fetch(docQueryUrl, { headers: authHeaders })
    const docs = await docQuery.json()
    if (!docs || docs.length === 0) {
      return res.status(404).json({ error: 'No se encontró documento generado para este conductor en la programación. Primero debe generarse el contrato desde Programaciones.' })
    }

    const docRecord = docs[0]
    const googleDocId = docRecord.google_doc_id
    const plantillaUsada = docRecord.plantilla_usada

    console.log(`[Control] Editando doc ${googleDocId} (plantilla: ${plantillaUsada}) para conductor ${conductor_id}`)

    // 2. Usar Google Docs API para reemplazar placeholders en el documento existente
    const docsService = getDocsService()

    // Construir lista de reemplazos
    const replacements = [
      { find: '{{KM}}', replace: `${km} KM` },
      { find: '{{LTNAFTA}}', replace: ltnafta },
      { find: '{{OBSERVATIONS}}', replace: observations || '-' }
    ]

    // Plantilla OCT-26: vehiculo devuelto. La patente sale de la programacion (no
    // se edita); el km lo carga el usuario en el modal. Si no es cambio de
    // vehiculo el documento ya salio con N/A y estos reemplazos no encuentran nada.
    if (esPlantillaTarifaNueva(plantillaUsada)) {
      const tipoAsig = (docRecord.turno === 'diurno' && progRow.tipo_asignacion_diurno)
        || (docRecord.turno === 'nocturno' && progRow.tipo_asignacion_nocturno)
        || progRow.tipo_asignacion
      if (esCambioDeVehiculo(tipoAsig, progRow.vehiculo_cambio_id)) {
        if (!String(km_change || '').trim()) {
          return res.status(400).json({ error: 'Falta el kilometraje del vehículo devuelto' })
        }
        const devuelto = await fetchVehiculoData(progRow.vehiculo_cambio_id)
        replacements.push(
          { find: '{{PLATE_CHANGE}}', replace: String(devuelto.patente || 'N/A').toUpperCase() },
          { find: '{{KM_CHANGE}}', replace: `${String(km_change).trim()} KM` }
        )
      } else {
        replacements.push(
          { find: '{{PLATE_CHANGE}}', replace: 'N/A' },
          { find: '{{KM_CHANGE}}', replace: 'N/A' }
        )
      }
    }

    // Campos adicionales para Bariloche
    const isBariloche = plantillaUsada && plantillaUsada.toLowerCase().includes('bariloche')
    if (isBariloche) {
      replacements.push(
        { find: '{{CRISTAL STATUS}}', replace: cristal_status || '-' },
        { find: '{{CARTER}}', replace: carter || '-' },
        { find: '{{TIRES}}', replace: tires || '-' },
        { find: '{{OTHERS DOCS}}', replace: others_docs || '-' },
        { find: '{{OTHER ACCESORY}}', replace: other_accesory || '-' },
        { find: '{{MAKE CHAINS}}', replace: make_chains || '-' },
        { find: '{{STATUS CAHINS}}', replace: status_chains || '-' },
        { find: '{{TENSIONERS CHAINS}}', replace: tensioners_chains || '-' },
        { find: '{{OTHERS KIT}}', replace: others_kit || '-' }
      )
    }

    // Separar observations de los demás reemplazos: observations puede tener
    // saltos de línea y texto largo, replaceAllText no genera párrafos reales
    // en Google Docs, así que usamos insertText para ese campo.
    const observationsReplacement = replacements.find(r => r.find === '{{OBSERVATIONS}}')
    const otherReplacements = replacements.filter(r => r.find !== '{{OBSERVATIONS}}')

    // Ejecutar replaceAllText para los campos simples (KM, LTNAFTA, Bariloche, etc.)
    const requests = otherReplacements.map(r => ({
      replaceAllText: {
        containsText: { text: r.find, matchCase: false },
        replaceText: r.replace
      }
    }))

    if (requests.length > 0) {
      await docsService.documents.batchUpdate({
        documentId: googleDocId,
        requestBody: { requests }
      })
    }

    // Para observations: buscar el placeholder, eliminarlo e insertar el texto
    // con insertText para que los \n generen párrafos reales.
    //
    // La búsqueda recorre el cuerpo, las tablas (también anidadas), los
    // encabezados y los pies de página, y arma el texto de cada párrafo
    // completo antes de buscar: así encuentra el placeholder aunque esté dentro
    // de una celda o partido en varios fragmentos de formato. Reemplaza todas
    // las apariciones, igual que replaceAllText con los demás campos.
    const warnings = []
    if (observationsReplacement) {
      const docContent = await docsService.documents.get({ documentId: googleDocId })
      const PLACEHOLDER_OBS = /\{\{\s*OBSERVATIONS\s*\}\}/gi
      const matches = [] // { segmentId, start, end }

      const buscarEnContenido = (content, segmentId) => {
        for (const element of content || []) {
          if (element.paragraph?.elements?.length) {
            const els = element.paragraph.elements
            const base = els[0].startIndex ?? 0
            // Texto del párrafo alineado 1:1 con los índices del documento:
            // los elementos sin texto (imágenes, saltos) se rellenan con un
            // carácter neutro del mismo largo.
            let texto = ''
            for (const el of els) {
              const largo = (el.endIndex ?? 0) - (el.startIndex ?? 0)
              const contenido = el.textRun?.content
              texto += (typeof contenido === 'string' && contenido.length === largo)
                ? contenido
                : '\u0000'.repeat(Math.max(largo, 0))
            }
            PLACEHOLDER_OBS.lastIndex = 0
            let m
            while ((m = PLACEHOLDER_OBS.exec(texto)) !== null) {
              matches.push({ segmentId, start: base + m.index, end: base + m.index + m[0].length })
            }
          }
          if (element.table?.tableRows) {
            for (const row of element.table.tableRows) {
              for (const cell of row.tableCells || []) {
                buscarEnContenido(cell.content, segmentId)
              }
            }
          }
          if (element.tableOfContents?.content) {
            buscarEnContenido(element.tableOfContents.content, segmentId)
          }
        }
      }

      buscarEnContenido(docContent.data.body?.content, undefined)
      for (const [headerId, header] of Object.entries(docContent.data.headers || {})) {
        buscarEnContenido(header.content, headerId)
      }
      for (const [footerId, footer] of Object.entries(docContent.data.footers || {})) {
        buscarEnContenido(footer.content, footerId)
      }

      if (matches.length > 0) {
        // De atrás hacia adelante dentro de cada segmento para que borrar e
        // insertar no corra los índices de las apariciones pendientes.
        matches.sort((a, b) =>
          (a.segmentId || '') === (b.segmentId || '') ? b.start - a.start : (a.segmentId || '').localeCompare(b.segmentId || '')
        )
        const obsRequests = []
        for (const mt of matches) {
          const seg = mt.segmentId ? { segmentId: mt.segmentId } : {}
          obsRequests.push(
            { deleteContentRange: { range: { ...seg, startIndex: mt.start, endIndex: mt.end } } },
            { insertText: { location: { ...seg, index: mt.start }, text: observationsReplacement.replace } }
          )
        }
        await docsService.documents.batchUpdate({
          documentId: googleDocId,
          requestBody: { requests: obsRequests }
        })
        console.log(`[Control] {{OBSERVATIONS}} reemplazado en ${matches.length} lugar(es)`)
      } else {
        // No se corta el control: KM y nafta ya quedaron en el documento y el
        // PDF se genera igual. Se avisa para que el usuario sepa que las
        // observaciones no están en el PDF.
        console.warn(`[Control] No se encontró {{OBSERVATIONS}} en el doc ${googleDocId}`)
        warnings.push('observations_placeholder_not_found')
      }
    }

    console.log(`[Control] Placeholders reemplazados: ${replacements.length} variables`)

    // 3. Exportar como PDF y subir a Drive (o reemplazar si ya existe — idempotente)
    const drive = getDriveServiceFull()
    let pdfUrl = null
    try {
      const pdfExport = await drive.files.export(
        { fileId: googleDocId, mimeType: 'application/pdf' },
        { responseType: 'arraybuffer' }
      )
      const pdfBuffer = Buffer.from(pdfExport.data)

      // Obtener info del archivo para el nombre del PDF
      const fileInfo = await drive.files.get({
        fileId: googleDocId,
        fields: 'name, parents',
        supportsAllDrives: true
      })
      const pdfName = `${fileInfo.data.name}.pdf`
      const parentId = (fileInfo.data.parents || [])[0]

      // Buscar si ya existe un PDF con el mismo nombre en la misma carpeta.
      // Si existe, REEMPLAZAR su contenido (update) en vez de crear un duplicado.
      let existingPdfId = null
      if (parentId) {
        const safeName = pdfName.replace(/'/g, "\\'")
        const searchExisting = await drive.files.list({
          q: `name='${safeName}' and '${parentId}' in parents and mimeType='application/pdf' and trashed=false`,
          fields: 'files(id, webViewLink)',
          supportsAllDrives: true,
          includeItemsFromAllDrives: true,
        })
        if (searchExisting.data.files && searchExisting.data.files.length > 0) {
          existingPdfId = searchExisting.data.files[0].id
          // Si por algún error pasado hay duplicados, mover los extras a papelera (deja el primero)
          for (let i = 1; i < searchExisting.data.files.length; i++) {
            try {
              await drive.files.update({
                fileId: searchExisting.data.files[i].id,
                requestBody: { trashed: true },
                supportsAllDrives: true,
              })
              console.log(`[Control] Duplicado previo enviado a papelera: ${searchExisting.data.files[i].id}`)
            } catch (cleanupErr) {
              console.warn(`[Control] No se pudo limpiar duplicado: ${cleanupErr.message}`)
            }
          }
        }
      }

      if (existingPdfId) {
        // Reemplazar contenido del PDF existente (mismo fileId, sin duplicar)
        const pdfFile = await drive.files.update({
          fileId: existingPdfId,
          media: {
            mimeType: 'application/pdf',
            body: Readable.from(pdfBuffer)
          },
          fields: 'id, webViewLink',
          supportsAllDrives: true
        })
        pdfUrl = pdfFile.data.webViewLink
        console.log(`[Control] PDF existente actualizado: ${existingPdfId}`)
      } else {
        // No existía: crear nuevo
        const pdfFile = await drive.files.create({
          requestBody: {
            name: pdfName,
            parents: fileInfo.data.parents || [],
            mimeType: 'application/pdf'
          },
          media: {
            mimeType: 'application/pdf',
            body: Readable.from(pdfBuffer)
          },
          fields: 'id, webViewLink',
          supportsAllDrives: true
        })
        pdfUrl = pdfFile.data.webViewLink
      }
    } catch (pdfErr) {
      console.warn(`[Control] No se pudo generar PDF: ${pdfErr.message}`)
    }

    // 4. Actualizar registro en documentos_generados con la URL del PDF
    if (pdfUrl) {
      await fetch(
        `${supabaseUrl}/rest/v1/documentos_generados?id=eq.${docRecord.id}`,
        {
          method: 'PATCH',
          headers: {
            'apikey': serviceKey,
            'Authorization': `Bearer ${serviceKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ url_pdf: pdfUrl, estado: 'completado' })
        }
      )
    }

    // 5. Marcar control_completado en la asignación
    if (asignacion_id) {
      await fetch(
        `${supabaseUrl}/rest/v1/asignaciones?id=eq.${asignacion_id}`,
        {
          method: 'PATCH',
          headers: {
            'apikey': serviceKey,
            'Authorization': `Bearer ${serviceKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ control_completado: true })
        }
      )
    }

    console.log(`[Control] OK: doc ${googleDocId} actualizado, pdf: ${pdfUrl ? 'si' : 'no'}`)

    res.json({
      success: true,
      document: {
        googleDocId,
        pdfUrl,
        plantillaUsada
      },
      // Avisos no bloqueantes (ej. el documento no tenia {{OBSERVATIONS}}).
      warnings
    })
  } catch (error) {
    console.error('[Control] Error:', error.message)
    res.status(500).json({ error: error.message })
  }
})

// =====================================================
// BACKFILL: Sincronizar carpetas de contratos en Drive
// =====================================================

/**
 * Busca (sin crear) la carpeta del conductor en Drive.
 * Retorna { folderId, folderUrl } o null si no existe.
 */
async function findConductorContractFolder(drive, conductorDni, conductorNombre, rootFolderId) {
  const folderName = conductorNombre
  const folderNameLegacy = `${conductorDni} - ${conductorNombre}`

  // Formato nuevo (solo nombre)
  const searchRes = await drive.files.list({
    q: `name='${folderName.replace(/'/g, "\\'")}' and '${rootFolderId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
    fields: 'files(id, name)',
    supportsAllDrives: true,
    includeItemsFromAllDrives: true
  })

  if (searchRes.data.files && searchRes.data.files.length > 0) {
    const folder = searchRes.data.files[0]
    return { folderId: folder.id, folderUrl: `https://drive.google.com/drive/folders/${folder.id}` }
  }

  // Formato legacy (DNI - nombre)
  if (conductorDni) {
    const searchLegacy = await drive.files.list({
      q: `name='${folderNameLegacy.replace(/'/g, "\\'")}' and '${rootFolderId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
      fields: 'files(id, name)',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true
    })

    if (searchLegacy.data.files && searchLegacy.data.files.length > 0) {
      const folder = searchLegacy.data.files[0]
      return { folderId: folder.id, folderUrl: `https://drive.google.com/drive/folders/${folder.id}` }
    }
  }

  return null
}

app.post('/api/backfill-contract-folders', async (req, res) => {
  try {
    const supabaseUrl = process.env.VITE_SUPABASE_URL
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

    if (!supabaseUrl || !serviceKey) {
      return res.status(500).json({ error: 'Supabase no configurado' })
    }

    // 1. Obtener el ID del estado "activo"
    const estadosRes = await fetch(
      `${supabaseUrl}/rest/v1/conductores_estados?codigo=eq.ACTIVO&select=id`,
      { headers: { 'apikey': serviceKey, 'Authorization': `Bearer ${serviceKey}` } }
    )
    const estados = await estadosRes.json()
    if (!estados || estados.length === 0) {
      return res.status(404).json({ error: 'No se encontró estado "activo"' })
    }
    const activoId = estados[0].id

    // 2. Obtener conductores activos sin drive_contract_folder_url
    const conductoresRes = await fetch(
      `${supabaseUrl}/rest/v1/conductores?estado_id=eq.${activoId}&drive_contract_folder_url=is.null&select=id,nombres,apellidos,numero_dni,sede_id`,
      { headers: { 'apikey': serviceKey, 'Authorization': `Bearer ${serviceKey}` } }
    )
    const conductores = await conductoresRes.json()

    if (!conductores || conductores.length === 0) {
      return res.json({ success: true, message: 'Todos los conductores activos ya tienen su carpeta de contratos', updated: 0, notFound: 0, total: 0 })
    }

    // 3. Obtener conductores que tienen asignación activa
    const conductorIds = conductores.map(c => c.id)
    const asigRes = await fetch(
      `${supabaseUrl}/rest/v1/asignaciones_conductores?conductor_id=in.(${conductorIds.join(',')})&select=conductor_id`,
      { headers: { 'apikey': serviceKey, 'Authorization': `Bearer ${serviceKey}` } }
    )
    const asignaciones = await asigRes.json()
    const conductoresConAsignacion = new Set((asignaciones || []).map(a => a.conductor_id))

    // Filtrar solo los que tienen asignación
    const conductoresFiltrados = conductores.filter(c => conductoresConAsignacion.has(c.id))

    if (conductoresFiltrados.length === 0) {
      return res.json({ success: true, message: 'No hay conductores activos con asignación que necesiten actualización', updated: 0, notFound: 0, total: 0 })
    }

    // 4. Buscar carpetas en Drive y actualizar
    const drive = getDriveServiceFull()
    const results = { updated: [], notFound: [], errors: [] }

    for (const conductor of conductoresFiltrados) {
      try {
        const fullName = `${conductor.nombres || ''} ${conductor.apellidos || ''}`.trim().toUpperCase()
        if (!fullName) {
          results.errors.push({ id: conductor.id, reason: 'Sin nombre' })
          continue
        }

        // Determinar carpeta raíz por sede
        const sedeCode = await fetchSedeCode(conductor.sede_id)
        const rootFolderId = sedeCode.toUpperCase() === 'BRC'
          ? CONTRACT_CONFIG.folders.bariloche
          : CONTRACT_CONFIG.folders.principal

        const folder = await findConductorContractFolder(drive, conductor.numero_dni || '', fullName, rootFolderId)

        if (folder) {
          await fetch(
            `${supabaseUrl}/rest/v1/conductores?id=eq.${conductor.id}`,
            {
              method: 'PATCH',
              headers: {
                'apikey': serviceKey,
                'Authorization': `Bearer ${serviceKey}`,
                'Content-Type': 'application/json',
                'Prefer': 'return=minimal'
              },
              body: JSON.stringify({ drive_contract_folder_url: folder.folderUrl })
            }
          )
          results.updated.push({ id: conductor.id, nombre: fullName, url: folder.folderUrl })
        } else {
          results.notFound.push({ id: conductor.id, nombre: fullName })
        }

        // Pequeña pausa para no saturar Drive API
        await new Promise(r => setTimeout(r, 200))
      } catch (err) {
        results.errors.push({ id: conductor.id, nombre: `${conductor.nombres} ${conductor.apellidos}`, reason: err.message })
      }
    }

    console.log(`[Backfill] Completado: ${results.updated.length} actualizados, ${results.notFound.length} sin carpeta, ${results.errors.length} errores`)

    res.json({
      success: true,
      total: conductoresFiltrados.length,
      updated: results.updated.length,
      notFound: results.notFound.length,
      errors: results.errors.length,
      details: results
    })
  } catch (error) {
    console.error('[Backfill] Error:', error.message)
    res.status(500).json({ error: error.message })
  }
})

// =====================================================
// SYNC CONDUCTORES DOCUMENTACION
// Vincula carpetas existentes en Drive (GOOGLE_DRIVE_CONDUCTORES_FOLDER_ID)
// al campo conductores.url_documentacion. Match por nombre exacto
// (uppercase + trim + collapse spaces). Sobrescribe valores existentes.
// =====================================================

let syncDocumentacionEnCurso = false

app.post('/api/sync-conductores-documentacion', async (req, res) => {
  if (syncDocumentacionEnCurso) {
    return res.status(409).json({ error: 'Ya hay una sincronización en curso. Esperá a que termine.' })
  }
  syncDocumentacionEnCurso = true
  const startedAt = Date.now()
  try {
    const { sedeId } = req.body || {}
    if (!sedeId) {
      return res.status(400).json({ error: 'Falta sedeId en el body' })
    }

    const parentFolderId = process.env.GOOGLE_DRIVE_CONDUCTORES_FOLDER_ID
    if (!parentFolderId) {
      return res.status(500).json({ error: 'Falta GOOGLE_DRIVE_CONDUCTORES_FOLDER_ID en .env' })
    }

    const supabaseUrl = process.env.VITE_SUPABASE_URL
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!supabaseUrl || !serviceKey) {
      return res.status(500).json({ error: 'Supabase no configurado' })
    }

    // ===== FASE 1: Listar TODAS las carpetas del folder padre en Drive (paginado)
    const phase1Start = Date.now()
    const drive = getDriveService(true)
    const carpetas = new Map() // nombreNormalizado -> webViewLink
    const allFolderNames = [] // todos los nombres encontrados (para el resumen)
    let totalFoldersDrive = 0
    let pageCount = 0
    let pageToken = undefined
    do {
      pageCount++
      const listRes = await drive.files.list({
        q: `'${parentFolderId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
        fields: 'nextPageToken, files(id, name, webViewLink, owners(emailAddress), createdTime)',
        pageSize: 1000,
        pageToken,
        corpora: 'allDrives',
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      })
      const filesPage = listRes.data.files || []
      totalFoldersDrive += filesPage.length
      for (const f of filesPage) {
        const normalizado = (f.name || '').toUpperCase().trim().replace(/\s+/g, ' ')
        if (normalizado) {
          const ownerEmail = (f.owners && f.owners[0] && f.owners[0].emailAddress) || 'desconocido'
          allFolderNames.push({ nombre: normalizado, owner: ownerEmail, creada: f.createdTime })
          // Si hay carpetas con el mismo nombre normalizado, la última gana (raro)
          carpetas.set(normalizado, f.webViewLink || `https://drive.google.com/drive/folders/${f.id}`)
        }
      }
      pageToken = listRes.data.nextPageToken
    } while (pageToken)

    // Agrupar por owner para diagnóstico
    const ownersStats = {}
    for (const item of allFolderNames) {
      ownersStats[item.owner] = (ownersStats[item.owner] || 0) + 1
    }
    const phase1Ms = Date.now() - phase1Start
    console.log(`[sync-conductores-documentacion] Fase1 (Drive): ${totalFoldersDrive} carpetas en ${pageCount} páginas, ${carpetas.size} únicas normalizadas (${phase1Ms}ms)`)

    // ===== FASE 2: Obtener conductores de la sede actual
    const phase2Start = Date.now()
    const condRes = await fetch(
      `${supabaseUrl}/rest/v1/conductores?sede_id=eq.${encodeURIComponent(sedeId)}&select=id,nombres,apellidos`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
    )
    if (!condRes.ok) {
      const errText = await condRes.text()
      return res.status(500).json({ error: `Error consultando conductores: ${errText}` })
    }
    const conductores = await condRes.json()
    const phase2Ms = Date.now() - phase2Start
    console.log(`[sync-conductores-documentacion] Fase2 (Conductores BD): ${conductores.length} conductores (${phase2Ms}ms)`)

    // ===== FASE 3: Para cada conductor, intentar match contra el map de carpetas
    const phase3Start = Date.now()
    const actualizaciones = []
    const sinCoincidencia = []
    for (const c of conductores) {
      const fullName = `${c.nombres || ''} ${c.apellidos || ''}`
        .toUpperCase()
        .trim()
        .replace(/\s+/g, ' ')
      if (!fullName) {
        sinCoincidencia.push({ id: c.id, nombre: '(sin nombre)' })
        continue
      }
      const url = carpetas.get(fullName)
      if (url) {
        actualizaciones.push({ id: c.id, nombre: fullName, url })
      } else {
        sinCoincidencia.push({ id: c.id, nombre: fullName })
      }
    }
    const phase3Ms = Date.now() - phase3Start

    // ===== FASE 4: Aplicar UPDATEs en chunks paralelos
    const phase4Start = Date.now()
    const CHUNK = 20
    let errores = 0
    const erroresDetails = []
    for (let i = 0; i < actualizaciones.length; i += CHUNK) {
      const chunk = actualizaciones.slice(i, i + CHUNK)
      await Promise.all(chunk.map(async (m) => {
        try {
          const r = await fetch(
            `${supabaseUrl}/rest/v1/conductores?id=eq.${m.id}`,
            {
              method: 'PATCH',
              headers: {
                apikey: serviceKey,
                Authorization: `Bearer ${serviceKey}`,
                'Content-Type': 'application/json',
                Prefer: 'return=minimal',
              },
              body: JSON.stringify({ url_documentacion: m.url }),
            }
          )
          if (!r.ok) {
            errores++
            erroresDetails.push({ nombre: m.nombre, status: r.status })
          }
        } catch (err) {
          errores++
          erroresDetails.push({ nombre: m.nombre, error: String(err?.message || err) })
        }
      }))
    }
    const phase4Ms = Date.now() - phase4Start
    const totalMs = Date.now() - startedAt
    console.log(`[sync-conductores-documentacion] DONE: total ${totalMs}ms — Fase1:${phase1Ms}ms Fase2:${phase2Ms}ms Fase3:${phase3Ms}ms Fase4:${phase4Ms}ms`)

    return res.json({
      success: true,
      version: 'v4-owners',
      total: conductores.length,
      actualizados: actualizaciones.length - errores,
      sin_coincidencia: sinCoincidencia.length,
      errores,
      duracion_ms: totalMs,
      fases_ms: {
        drive_list: phase1Ms,
        conductores_query: phase2Ms,
        matching: phase3Ms,
        updates: phase4Ms,
      },
      debug: {
        parentFolderId,
        totalFoldersDriveRaw: totalFoldersDrive,
        totalFoldersUnique: carpetas.size,
        pageCount,
        sampleFolderNames: allFolderNames.slice(0, 10),
        ownersStats, // { 'account-toshify@...': 18, 'humano@gmail.com': 200, ... }
      },
      details: {
        // Lista completa de carpetas encontradas en Drive (hasta 500 para no inflar)
        foldersInDrive: allFolderNames.slice(0, 500),
        // Lista de conductores actualizados (con nombre)
        actualizadosLista: actualizaciones.slice(0, 500).map(a => a.nombre),
        // Sin coincidencia
        sinCoincidencia: sinCoincidencia.slice(0, 500),
        // Errores con detalle
        erroresDetalle: erroresDetails.slice(0, 100),
      },
    })
  } catch (error) {
    console.error('[sync-conductores-documentacion] Error:', error.message)
    return res.status(500).json({ error: error.message })
  } finally {
    syncDocumentacionEnCurso = false
  }
})

// =====================================================
// INTERCOM INTEGRATION
// =====================================================

app.post('/api/intercom/create-contact', async (req, res) => {
  try {
    const accessToken = process.env.INTERCOM_ACCESS_TOKEN
    if (!accessToken) {
      return res.status(500).json({ error: 'INTERCOM_ACCESS_TOKEN no configurado en el servidor' })
    }

    const { conductor_id, email, name, user_id, phone, patente, turno, companero, direccion, tiempo_de_antiguedad, dni, primer_nombre } = req.body

    if (!email || !name || !user_id || !phone) {
      return res.status(400).json({ error: 'Faltan campos obligatorios: email, name, user_id, phone' })
    }

    const userData = {
      email,
      name,
      external_id: user_id,
      phone,
      role: 'user',
      custom_attributes: {
        'Patente': patente || 'N/A',
        'Turno': turno || 'N/A',
        'Compañero': companero || 'N/A',
        'Dirección': direccion || 'N/A',
        'Tiempo de antiguedad': tiempo_de_antiguedad || 'N/A',
        'DNI': dni || '',
        'Primer nombre': primer_nombre || '',
        'Cliente': true
      }
    }

    console.log(`[Intercom] Creando contacto para conductor ${conductor_id}: ${name}`)

    const intercomRes = await fetch('https://api.intercom.io/contacts', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'Intercom-Version': '2.10'
      },
      body: JSON.stringify(userData)
    })

    const responseText = await intercomRes.text()
    let responseData
    try { responseData = JSON.parse(responseText) } catch { responseData = null }

    if (intercomRes.status === 409) {
      const existingId = extractIdFrom409(responseData)
      if (existingId) {
        console.log(`[Intercom] Contacto ya existe (${existingId}), actualizando...`)
        const updateData = { name, phone, custom_attributes: userData.custom_attributes }
        const updateRes = await fetch(`https://api.intercom.io/contacts/${existingId}`, {
          method: 'PUT',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Accept': 'application/json',
            'Content-Type': 'application/json',
            'Intercom-Version': '2.10'
          },
          body: JSON.stringify(updateData)
        })

        if (updateRes.status >= 400) {
          const updateError = await updateRes.text()
          console.error(`[Intercom] Error al actualizar: ${updateError}`)
          return res.status(updateRes.status).json({ error: `Error al actualizar contacto existente: ${simplifyIntercomError(updateError)}` })
        }

        const updateResult = await updateRes.json()
        return res.json({
          intercom_id: updateResult.id || existingId,
          status: 'Actualizado',
          message: 'El contacto ya existía en Intercom y fue actualizado con los datos actuales'
        })
      }
    }

    if (intercomRes.status >= 400) {
      console.error(`[Intercom] Error ${intercomRes.status}: ${responseText}`)
      // Extraer mensaje legible de la respuesta de Intercom
      let errorMsg = simplifyIntercomError(responseText)
      if (responseData?.errors?.length > 0) {
        errorMsg = responseData.errors.map(e => `${e.code || 'error'}: ${e.message || ''}`).join(' | ')
      }
      return res.status(intercomRes.status).json({ error: errorMsg })
    }

    console.log(`[Intercom] Contacto creado: ${responseData?.id}`)
    return res.json({
      intercom_id: responseData?.id,
      status: 'Creado',
      message: 'Contacto creado exitosamente en Intercom'
    })
  } catch (error) {
    console.error('[Intercom] Error:', error.message)
    res.status(500).json({ error: error.message })
  }
})

function extractIdFrom409(errorObj) {
  try {
    if (errorObj?.errors?.length > 0) {
      const msg = errorObj.errors[0].message || ''
      const match = msg.match(/id[=:\s]+([a-f0-9]+)/i)
      if (match) return match[1]
    }
  } catch { /* ignore */ }
  return null
}

function simplifyIntercomError(text) {
  if (typeof text !== 'string') text = JSON.stringify(text)
  if (text.includes('409') && text.includes('conflict')) return 'Conflicto: contacto duplicado'
  if (text.includes('400')) return 'Datos inválidos enviados a Intercom'
  if (text.includes('401')) return 'Error de autorización con Intercom. Verificar token.'
  if (text.includes('422')) return 'Formato de datos no válido para Intercom'
  if (text.includes('429')) return 'Límite de solicitudes excedido. Intentar más tarde.'
  if (text.includes('500')) return 'Error interno del servidor de Intercom'
  if (text.length > 100) return text.substring(0, 97) + '...'
  return text
}

// ======================== OFERTA DE LOCACIÓN ========================

/**
 * Convierte un número entero a su representación en palabras (español).
 * Ej: 1500000 → "un millón quinientos mil"
 */
function numeroALetras(numero) {
  if (numero === 0) return 'cero'
  if (numero < 0) return 'menos ' + numeroALetras(-numero)

  const unidades = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve']
  const especiales = ['diez', 'once', 'doce', 'trece', 'catorce', 'quince']
  const decenas = ['', 'diez', 'veinte', 'treinta', 'cuarenta', 'cincuenta',
                   'sesenta', 'setenta', 'ochenta', 'noventa']
  const centenas = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos',
                    'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos']

  function convertirGrupo(n) {
    if (n === 0) return ''
    if (n === 100) return 'cien'
    let resultado = ''
    if (n >= 100) {
      resultado += centenas[Math.floor(n / 100)] + ' '
      n = n % 100
    }
    if (n >= 1 && n <= 9) {
      resultado += unidades[n]
    } else if (n >= 10 && n <= 15) {
      resultado += especiales[n - 10]
    } else if (n >= 16 && n <= 19) {
      resultado += 'dieci' + unidades[n - 10]
    } else if (n === 20) {
      resultado += 'veinte'
    } else if (n >= 21 && n <= 29) {
      resultado += 'veinti' + unidades[n - 20]
    } else if (n >= 30) {
      resultado += decenas[Math.floor(n / 10)]
      if (n % 10 !== 0) {
        resultado += ' y ' + unidades[n % 10]
      }
    }
    return resultado.trim()
  }

  let resultado = ''
  if (numero >= 1000000) {
    const millones = Math.floor(numero / 1000000)
    resultado += millones === 1 ? 'un millón ' : convertirGrupo(millones) + ' millones '
    numero = numero % 1000000
  }
  if (numero >= 1000) {
    const miles = Math.floor(numero / 1000)
    resultado += miles === 1 ? 'mil ' : convertirGrupo(miles) + ' mil '
    numero = numero % 1000
  }
  if (numero > 0) {
    resultado += convertirGrupo(numero)
  }
  return resultado.trim()
}

/**
 * Formatea número como pesos argentinos con punto de miles: 1500000 → "$1.500.000"
 */
function formatearMontoAR(num) {
  return '$' + Math.round(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

/**
 * Aplica las transformaciones de formato del MAPA_VARIABLES del script original.
 * Recibe los datos de la oferta y retorna el mapa {VARIABLE: valor_formateado}.
 */
function buildOfertaReemplazos(o) {
  const data = {}
  const add = (key, val) => { if (val != null && val !== '') data[key] = val }

  // --- Datos del titular ---
  add('OWNER', (o.titular_nombre || '').toUpperCase())
  add('DNI', (o.titular_dni_cuit || '').toUpperCase())
  add('ADDRESS', o.titular_domicilio || '')
  add('EMAIL', o.titular_email || '')
  add('CUIT', (o.titular_cuit || '').toUpperCase())
  add('DOCUMENT_TYPE', o.titular_tipo === 'empresa' ? 'CUIT' : 'DNI')

  // Cónyuge: formato especial
  const conyugue = (o.titular_conyugue || '').trim()
  if (conyugue.length > 0) {
    add('SPOUSE', 'Se declara el cónyuge ' + conyugue.toUpperCase())
  } else {
    add('SPOUSE', 'No se declara cónyuge')
  }

  // --- Datos del contrato ---
  add('RENTAL START DATE', (o.fecha_inicio_alquiler ? formatDate(o.fecha_inicio_alquiler) : '').toUpperCase())

  const canon = o.canon_mensual != null ? Math.round(o.canon_mensual) : 0
  add('AMMOUNT', formatearMontoAR(canon))
  add('AMMOUNT IN WORDS', numeroALetras(canon).toUpperCase())

  add('PLATE AMMOUNT', o.costo_patente != null ? formatearMontoAR(o.costo_patente) : '')

  // --- Datos del vehículo ---
  add('PLATE', (o.patente || '').toUpperCase())
  add('MARKE', (o.marca || '').toUpperCase())
  add('MODEL', (o.modelo || '').toUpperCase())
  add('YEAR CAR', (o.anio || '').toUpperCase())
  add('ENGINE NUMBER', (o.numero_motor || '').toUpperCase())
  add('CHASSIS NUMBER', (o.numero_chasis || '').toUpperCase())
  add('KM', o.kilometraje != null ? String(o.kilometraje) : '')

  // Nafta: fracción
  const nafta = (o.nivel_nafta || '').trim()
  const fracciones = { '0.25': '1/4', '0.5': '1/2', '0.75': '3/4', '1': 'Full',
                       '1/4': '1/4', '1/2': '1/2', '3/4': '3/4', 'full': 'Full', 'Full': 'Full' }
  add('NAFTA', fracciones[nafta] || nafta.toUpperCase())

  // VTV
  add('DATE VTV', (o.vto_vtv ? formatDate(o.vto_vtv) : '').toUpperCase())

  // --- Limpieza ---
  const fmtLimpieza = (val) => {
    const upper = (val || '').toUpperCase().trim()
    return (upper === 'SI' || upper === 'SÍ' || upper === 'OK') ? 'OK' : 'observado'
  }
  add('INSIDE CLEAN', fmtLimpieza(o.limpieza_interior))
  add('OUTSIDE CLEAN', fmtLimpieza(o.limpieza_exterior))

  // --- Elementos de seguridad (booleanos → Sí/No) ---
  const siNo = (val) => {
    if (val === 'Entregado') return 'Entregado'
    if (val === 'Pendiente') return 'Pendiente'
    if (val === true) return 'Entregado'
    if (val === false) return 'Pendiente'
    return val || 'Pendiente'
  }
  add('CRIQUET', siNo(o.criquet))
  add('BUTTERFLY', siNo(o.mariposa))
  // llave_tuercas no tiene variable en la plantilla original, pero lo incluimos por si acaso
  add('SPARE TIRE', siNo(o.rueda_auxilio))
  add('BEACONS', siNo(o.balizas))
  add('REFLECTIVE VEST', siNo(o.chaleco_reflectivo))
  add('GLOVES', siNo(o.guantes))
  add('KIT', siNo(o.botiquin))

  // Matafuego: en el script original usa vto_matafuego como indicador
  const matafuego = (o.vto_matafuego || '').trim()
  if (matafuego && matafuego.toUpperCase() !== 'SIN GNC') {
    add('FIREWORKS', 'Sí')
  } else {
    add('FIREWORKS', 'No')
  }

  // --- Gravámenes ---
  const grav = (o.gravamenes || '').trim()
  if (grav.toUpperCase() === 'LIBRE' || grav === '') {
    add('TAXES', 'Libre de prendas y embargos')
  } else {
    add('TAXES', 'Posee Prenda a favor de: ' + grav)
  }

  // --- Relevamiento de daños ---
  const fmtDanio = (val) => {
    const cleaned = (val || '')
      .replace(/\r\n/g, ' ')
      .replace(/\n/g, ' ')
      .replace(/\r/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim()
      .replace(/\.$/, '')
    return cleaned || 'Sin detalles'
  }
  add('FRONT BUMPER', fmtDanio(o.detalle_parte_frontal))
  add('REAR BUMPER', fmtDanio(o.detalle_parte_trasera))
  add('RIGHT SIDE', fmtDanio(o.detalle_lateral_derecho))
  add('LEFT SIDE', fmtDanio(o.detalle_lateral_izquierdo))
  add('HOOD', fmtDanio(o.detalle_capot_techo))
  add('INSIDE', fmtDanio(o.detalle_interior))
  add('OTHERS', fmtDanio(o.detalle_otros))

  return data
}

// Configuración de carpetas y plantillas para Oferta de Locación
const OFERTA_LOCACION_CONFIG = {
  // Plantilla única (por ahora) - Google Doc ID
  templateDocId: '1eIOgzQxDVP_wLKXk54M6RgRIzSARmF0YYp0Eq7wIjFY',
  // Carpetas padre por socio (key = razon_social)
  folders: {
    'GRUPO CG S.A.S.': '1f4PMF-9GpUIdQuNk8yCF3Wm3-3eYhw18',
    '44 DREAMS S.R.L.': '1epZywKt7Pmcj988L65-BW2rkDu7mvJay'
  },
  // Prefijo del nombre del documento por socio (key = razon_social)
  prefijo: {
    'GRUPO CG S.A.S.': 'Oferta de Locación',
    '44 DREAMS S.R.L.': 'Oferta de Locación 44 Dream'
  }
}

/**
 * Genera documento de Oferta de Locación para una oferta específica.
 * Flujo: descarga plantilla → reemplaza variables con docxtemplater → crea carpeta → sube a Drive
 */
async function generateOfertaLocacionDoc(drive, oferta) {
  const socio = oferta.socio
  // Buscar datos del grupo desde la tabla, fallback a hardcode
  const grupoFlotaDB = await getGrupoFlotaData('razon_social', socio)
  const parentFolderId = grupoFlotaDB?.drive_folder_ofertas || OFERTA_LOCACION_CONFIG.folders[socio]
  const prefijo = grupoFlotaDB?.prefijo_oferta || OFERTA_LOCACION_CONFIG.prefijo[socio]

  if (!parentFolderId) {
    throw new Error(`Socio invalido o sin carpeta Drive configurada: "${socio}"`)
  }

  const templateId = OFERTA_LOCACION_CONFIG.templateDocId

  const titular = (oferta.titular_nombre || '').toUpperCase().trim()
  const patente = (oferta.patente || '').toUpperCase().trim()

  if (!patente) throw new Error('La oferta no tiene patente')

  console.log(`[OfertaLocacion] Generando para ${patente} - ${titular} (socio: ${socio})`)

  // 1. Exportar plantilla como .docx desde Drive
  const exportRes = await drive.files.export(
    { fileId: templateId, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
    { responseType: 'arraybuffer' }
  )
  const templateBuffer = Buffer.from(exportRes.data)

  // 2. Reemplazar variables con docxtemplater
  const zip = new PizZip(templateBuffer)
  const doc = new Docxtemplater(zip, {
    delimiters: { start: '{{', end: '}}' },
    paragraphLoop: true,
    linebreaks: true,
    nullGetter: (part) => `{{${part.value}}}`
  })

  const renderData = buildOfertaReemplazos(oferta)

  // Datos del socio desde grupos_flota
  if (grupoFlotaDB) {
    renderData['SOCIO'] = (grupoFlotaDB.razon_social || grupoFlotaDB.nombre_comercial || '').toUpperCase()
    renderData['FLEET_GROUP'] = (grupoFlotaDB.razon_social || grupoFlotaDB.nombre_comercial || '').toUpperCase()
    renderData['CUIT_FLEET_GROUP'] = grupoFlotaDB.cuit || ''
    renderData['FLEET_GROUP_LEGAL_REPRESENTATIVE'] = (grupoFlotaDB.representante_nombre || '').toUpperCase()
    renderData['FLEET_GROUP_LEGAL_REPRESENTATIVE_DNI'] = grupoFlotaDB.representante_dni || ''
  } else {
    // Fallback hardcodeado (keys = razon_social)
    const propietarioData = CONTRACT_CONFIG.propietarios[socio]
    renderData['SOCIO'] = propietarioData?.owner || socio || ''
    renderData['FLEET_GROUP'] = propietarioData?.owner || socio || ''
    renderData['CUIT_FLEET_GROUP'] = propietarioData?.cuit_owner || ''
    renderData['FLEET_GROUP_LEGAL_REPRESENTATIVE'] = propietarioData?.name_owner || ''
    renderData['FLEET_GROUP_LEGAL_REPRESENTATIVE_DNI'] = propietarioData?.dni_owner || ''
  }

  // Manejar el bloque {{SPOUSE SIGN}} (cónyuge para persona, representante para empresa)
  const conyugueNombre = (oferta.titular_conyugue || '').trim()
  if (conyugueNombre.length > 0) {
    const esEmpresa = oferta.titular_tipo === 'empresa'
    const tituloBloque = esEmpresa ? 'POR EL REPRESENTANTE ADMINISTRATIVO:' : 'POR EL CÓNYUGE:'
    const dniConyugue = (oferta.titular_dni_conyugue || '').trim()
    const dniLinea = dniConyugue ? 'DNI: ' + dniConyugue : 'DNI: ________________________'
    renderData['SPOUSE SIGN'] = tituloBloque + '\n\nFirma: ________________________\n\nAclaración: ' + conyugueNombre.toUpperCase() + '\n\n' + dniLinea
  } else {
    renderData['SPOUSE SIGN'] = '__REMOVE_SPOUSE__'
  }

  try {
    doc.render(renderData)
  } catch (renderErr) {
    if (renderErr.properties && renderErr.properties.errors) {
      const details = renderErr.properties.errors.map((e, i) => {
        const props = e.properties || {}
        return `  [${i + 1}] ${e.message} | tag: "${props.tag || props.xtag || '?'}" | offset: ${props.offset ?? '?'}`
      }).join('\n')
      console.error(`[OfertaLocacion] Template render errors:\n${details}`)
      throw new Error(`Error en plantilla oferta locación: ${renderErr.properties.errors.length} error(es).\n${details}`)
    }
    throw renderErr
  }

  // Si no hay cónyuge, eliminar el párrafo vacío que quedó del bloque SPOUSE SIGN
  if (conyugueNombre.length === 0) {
    const renderedZip = doc.getZip()
    const docXml = renderedZip.file('word/document.xml')
    if (docXml) {
      let xml = docXml.asText()
      // Buscar párrafos que contengan el marcador __REMOVE_SPOUSE__ y eliminarlos
      xml = xml.replace(/<w:p\b[^>]*>(?:(?!<w:p\b)[\s\S])*?__REMOVE_SPOUSE__(?:(?!<w:p\b)[\s\S])*?<\/w:p>/g, '')
      renderedZip.file('word/document.xml', xml)
    }
  }

  const docxBuffer = doc.getZip().generate({ type: 'nodebuffer' })

  // 3. Buscar o crear subcarpeta con nombre de PATENTE dentro de la carpeta del socio
  const escapedPatente = patente.replace(/'/g, "\\'")
  const searchQ = `name='${escapedPatente}' and '${parentFolderId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`
  const folderSearch = await drive.files.list({
    q: searchQ,
    fields: 'files(id, name)',
    supportsAllDrives: true,
    includeItemsFromAllDrives: true
  })

  let subFolderId
  if (folderSearch.data.files && folderSearch.data.files.length > 0) {
    subFolderId = folderSearch.data.files[0].id
    console.log(`[OfertaLocacion] Carpeta existente: ${patente} (${subFolderId})`)
  } else {
    const newFolder = await drive.files.create({
      requestBody: {
        name: patente,
        parents: [parentFolderId],
        mimeType: 'application/vnd.google-apps.folder'
      },
      fields: 'id',
      supportsAllDrives: true
    })
    subFolderId = newFolder.data.id
    console.log(`[OfertaLocacion] Carpeta creada: ${patente} (${subFolderId})`)
  }

  // 4. Nombre del documento: "Oferta de Locación - TITULAR - PATENTE"
  const nombreDoc = `${prefijo} - ${titular} - ${patente}`

  // 5. Subir como Google Doc
  const googleDoc = await drive.files.create({
    requestBody: {
      name: nombreDoc,
      parents: [subFolderId],
      mimeType: 'application/vnd.google-apps.document'
    },
    media: {
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      body: Readable.from(docxBuffer)
    },
    fields: 'id, webViewLink',
    supportsAllDrives: true
  })

  // 6. Exportar como PDF
  const pdfExport = await drive.files.export(
    { fileId: googleDoc.data.id, mimeType: 'application/pdf' },
    { responseType: 'arraybuffer' }
  )
  const pdfBlob = Buffer.from(pdfExport.data)
  await drive.files.create({
    requestBody: {
      name: nombreDoc + '.pdf',
      parents: [subFolderId],
      mimeType: 'application/pdf'
    },
    media: {
      mimeType: 'application/pdf',
      body: Readable.from(pdfBlob)
    },
    fields: 'id',
    supportsAllDrives: true
  })

  const folderUrl = `https://drive.google.com/drive/folders/${subFolderId}`
  console.log(`[OfertaLocacion] OK: ${nombreDoc} → doc: ${googleDoc.data.id}, folder: ${folderUrl}`)

  return {
    googleDocUrl: googleDoc.data.webViewLink,
    googleDocId: googleDoc.data.id,
    folderUrl,
    folderId: subFolderId
  }
}

// API: Generar documento de Oferta de Locación
app.post('/api/generate-oferta-locacion', async (req, res) => {
  try {
    const { oferta_id } = req.body

    if (!oferta_id) {
      return res.status(400).json({ error: 'Falta oferta_id' })
    }

    const supabaseUrl = process.env.VITE_SUPABASE_URL
    const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY

    // 1. Leer oferta de Supabase
    const ofertaRes = await fetch(
      `${supabaseUrl}/rest/v1/ofertas_locacion?id=eq.${oferta_id}&select=*`,
      {
        headers: {
          'apikey': supabaseKey,
          'Authorization': `Bearer ${supabaseKey}`
        }
      }
    )
    const ofertas = await ofertaRes.json()
    if (!ofertas || ofertas.length === 0) {
      return res.status(404).json({ error: 'Oferta no encontrada' })
    }
    const oferta = ofertas[0]

    if (!oferta.socio) {
      return res.status(400).json({ error: 'La oferta no tiene socio seleccionado. Edite la oferta y seleccione un socio.' })
    }

    // 2. Generar documento
    const drive = getDriveServiceFull()
    const result = await generateOfertaLocacionDoc(drive, oferta)

    // 3. Actualizar estado y drive_folder_url en ofertas_locacion
    await fetch(
      `${supabaseUrl}/rest/v1/ofertas_locacion?id=eq.${oferta_id}`,
      {
        method: 'PATCH',
        headers: {
          'apikey': supabaseKey,
          'Authorization': `Bearer ${supabaseKey}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=minimal'
        },
        body: JSON.stringify({
          estado: 'documento_generado',
          drive_folder_url: result.folderUrl,
          updated_at: new Date().toISOString()
        })
      }
    )

    res.json({
      success: true,
      googleDocUrl: result.googleDocUrl,
      folderUrl: result.folderUrl,
      message: `Documento generado: ${oferta.patente} - ${oferta.titular_nombre}`
    })
  } catch (error) {
    console.error('[OfertaLocacion] Error:', error.message)
    res.status(500).json({ error: error.message })
  }
})

function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function buildPedidoProveedorHtml(payload) {
  const items = Array.isArray(payload.items) ? payload.items : []
  const rows = items.map((item, index) => `
    <tr>
      <td style="padding:10px;border-bottom:1px solid #e5e7eb;color:#111827;">${index + 1}</td>
      <td style="padding:10px;border-bottom:1px solid #e5e7eb;color:#111827;">
        <strong>${escapeHtml(item.codigo || '-')}</strong><br>
        <span style="color:#4b5563;">${escapeHtml(item.nombre || '-')}</span>
      </td>
      <td style="padding:10px;border-bottom:1px solid #e5e7eb;text-align:center;color:#111827;font-weight:700;">
        ${escapeHtml(item.cantidad || '0')}
      </td>
      <td style="padding:10px;border-bottom:1px solid #e5e7eb;color:#4b5563;">
        ${escapeHtml(item.unidad || 'Unidad')}
      </td>
    </tr>
  `).join('')

  const fechaEstimada = payload.fechaEstimada
    ? escapeHtml(payload.fechaEstimada)
    : 'A confirmar'

  return `
    <div style="font-family:Arial,sans-serif;background:#f8fafc;padding:24px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:760px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;">
        <tr>
          <td style="padding:22px 26px;border-bottom:3px solid #ff0033;">
            <div style="font-size:12px;color:#6b7280;text-transform:uppercase;font-weight:700;">Toshify Logistica</div>
            <h1 style="margin:6px 0 0 0;font-size:22px;color:#111827;">Pedido ${escapeHtml(payload.numeroPedido)}</h1>
          </td>
        </tr>
        <tr>
          <td style="padding:20px 26px;">
            <p style="margin:0 0 16px 0;color:#111827;">Hola ${escapeHtml(payload.proveedorNombre)},</p>
            <p style="margin:0 0 18px 0;color:#374151;line-height:1.5;">
              Solicitamos por favor cotizar/preparar los siguientes productos para la sede ${escapeHtml(payload.sede || 'operativa')}.
            </p>
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom:18px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;">
              <tr>
                <td style="padding:12px;color:#6b7280;font-size:12px;">Fecha pedido</td>
                <td style="padding:12px;color:#111827;font-weight:700;">${escapeHtml(payload.fechaPedido || '')}</td>
                <td style="padding:12px;color:#6b7280;font-size:12px;">Fecha estimada</td>
                <td style="padding:12px;color:#111827;font-weight:700;">${fechaEstimada}</td>
              </tr>
              <tr>
                <td style="padding:12px;color:#6b7280;font-size:12px;">Solicitante</td>
                <td style="padding:12px;color:#111827;font-weight:700;" colspan="3">${escapeHtml(payload.solicitante || 'Toshify')}</td>
              </tr>
            </table>
            <table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;">
              <thead>
                <tr style="background:#f3f4f6;">
                  <th style="padding:10px;text-align:left;color:#6b7280;font-size:11px;text-transform:uppercase;">#</th>
                  <th style="padding:10px;text-align:left;color:#6b7280;font-size:11px;text-transform:uppercase;">Producto</th>
                  <th style="padding:10px;text-align:center;color:#6b7280;font-size:11px;text-transform:uppercase;">Cantidad</th>
                  <th style="padding:10px;text-align:left;color:#6b7280;font-size:11px;text-transform:uppercase;">Unidad</th>
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
            ${payload.observaciones ? `
              <div style="margin-top:18px;padding:12px;background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;color:#7c2d12;">
                <strong>Observaciones:</strong> ${escapeHtml(payload.observaciones)}
              </div>
            ` : ''}
            <p style="margin:20px 0 0 0;color:#374151;line-height:1.5;">
              Quedamos atentos a confirmacion de disponibilidad, precio y fecha de entrega.
            </p>
          </td>
        </tr>
        <tr>
          <td style="padding:14px 26px;background:#f9fafb;border-top:1px solid #e5e7eb;color:#9ca3af;font-size:11px;text-align:center;">
            Pedido generado desde Toshify. Por favor responder a este correo para coordinar la entrega.
          </td>
        </tr>
      </table>
    </div>
  `
}

app.post('/api/logistica/enviar-pedido-proveedor', async (req, res) => {
  try {
    const resendApiKey = process.env.RESEND_API_KEY || process.env.VITE_RESEND_API_KEY
    const fromEmail = process.env.RESEND_FROM_EMAIL || 'Toshify <no-reply@toshify.com.ar>'
    const {
      to,
      proveedorNombre,
      numeroPedido,
      fechaPedido,
      fechaEstimada,
      sede,
      solicitante,
      observaciones,
      items,
      replyTo
    } = req.body || {}

    if (!resendApiKey) {
      return res.status(500).json({ error: 'Falta configurar RESEND_API_KEY en el servidor' })
    }

    if (!to || !proveedorNombre || !numeroPedido || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Faltan datos obligatorios del pedido' })
    }

    const html = buildPedidoProveedorHtml({
      proveedorNombre,
      numeroPedido,
      fechaPedido,
      fechaEstimada,
      sede,
      solicitante,
      observaciones,
      items
    })

    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [to],
        subject: `Pedido ${numeroPedido} - Toshify`,
        html,
        ...(replyTo ? { reply_to: replyTo } : {})
      })
    })

    const result = await response.json().catch(() => ({}))
    if (!response.ok) {
      return res.status(response.status).json({
        error: result?.message || result?.error || 'No se pudo enviar el correo'
      })
    }

    res.json({ success: true, id: result?.id || null })
  } catch (error) {
    console.error('[LogisticaEmail] Error:', error.message)
    res.status(500).json({ error: error.message || 'Error interno enviando correo' })
  }
})

// =====================================================
// Portal Conductor: "Olvidé mi contraseña"
// =====================================================
// Mismas reglas de normalizacion que src/utils/normalizeDocuments.ts y
// sql/portal_conductor_password_auth.sql (portal_normalize_dni/cuit), para
// que la busqueda del conductor sea consistente en los 3 lugares.
function portalNormalizeDni(value) {
  if (value == null || value === '') return ''
  return String(value).trim().replace(/[.,\-\s]/g, '').replace(/^0+/, '') || ''
}

function portalNormalizeCuit(value) {
  if (value == null || value === '') return ''
  return String(value).trim().replace(/[-.\s]/g, '')
}

// Enmascara un email para mostrarlo en el frontend sin revelarlo completo,
// ej. "genesis.pretell@gmail.com" -> "g***********@gmail.com"
function maskEmail(email) {
  const at = String(email || '').indexOf('@')
  if (at <= 0) return email
  const user = email.slice(0, at)
  const domain = email.slice(at + 1)
  const visible = user.slice(0, 1)
  return `${visible}${'*'.repeat(Math.max(user.length - 1, 3))}@${domain}`
}

function buildPortalResetPasswordHtml({ resetLink }) {
  return `
    <div style="font-family:Arial,sans-serif;background:#f8fafc;padding:24px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;">
        <tr>
          <td style="padding:22px 26px;border-bottom:3px solid #ff0033;">
            <div style="font-size:12px;color:#6b7280;text-transform:uppercase;font-weight:700;">Toshify · Portal de Conductores</div>
            <h1 style="margin:6px 0 0 0;font-size:20px;color:#111827;">Recuperá tu contraseña</h1>
          </td>
        </tr>
        <tr>
          <td style="padding:20px 26px;">
            <p style="margin:0 0 16px 0;color:#374151;line-height:1.5;">
              Recibimos un pedido para restablecer tu contraseña del Portal de Conductores. Si fuiste vos, tocá el botón de abajo para crear una nueva. El link vence en 1 hora y solo se puede usar una vez.
            </p>
            <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 auto 16px;">
              <tr>
                <td style="border-radius:999px;background:#ff0033;">
                  <a href="${resetLink}" style="display:inline-block;padding:12px 28px;color:#ffffff;font-weight:700;text-decoration:none;font-size:15px;">Crear nueva contraseña</a>
                </td>
              </tr>
            </table>
            <p style="margin:0;color:#9ca3af;font-size:12px;line-height:1.5;">
              Si no pediste este cambio, podés ignorar este correo — tu contraseña actual sigue funcionando.
            </p>
          </td>
        </tr>
      </table>
    </div>
  `
}

app.post('/api/portal/forgot-password', async (req, res) => {
  try {
    const supabaseUrl = process.env.VITE_SUPABASE_URL
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    const resendApiKey = process.env.RESEND_API_KEY || process.env.VITE_RESEND_API_KEY
    const fromEmail = process.env.RESEND_FROM_EMAIL || 'Toshify <no-reply@toshify.com.ar>'

    const { documento, origin } = req.body || {}
    const documentoTrim = String(documento || '').trim()

    if (!documentoTrim) {
      return res.status(400).json({ success: false, error: 'Ingresá tu DNI' })
    }
    if (!supabaseUrl || !serviceKey) {
      return res.status(500).json({ success: false, error: 'Falta configurar Supabase en el servidor' })
    }
    if (!resendApiKey) {
      return res.status(500).json({ success: false, error: 'Falta configurar RESEND_API_KEY en el servidor' })
    }

    const dni = portalNormalizeDni(documentoTrim)
    const cuit = portalNormalizeCuit(documentoTrim)
    if (!dni && !cuit) {
      return res.status(400).json({ success: false, error: 'DNI inválido' })
    }

    // 1) Buscar conductor. RPC privada: solo la service_role key puede llamarla.
    const lookupRes = await fetch(`${supabaseUrl}/rest/v1/rpc/portal_buscar_conductor_reset`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ p_documento: documentoTrim })
    })
    if (!lookupRes.ok) {
      throw new Error(`No se pudo verificar el documento (HTTP ${lookupRes.status})`)
    }
    const lookup = await lookupRes.json()

    // Sin revelar si el DNI existe o no: mismo shape de respuesta para "no
    // encontrado" que para "encontrado pero sin email" — el frontend decide
    // qué mensaje mostrar en cada caso.
    if (!lookup?.found) {
      return res.json({ success: false, error: 'no_encontrado' })
    }
    if (!lookup.email) {
      return res.json({ success: false, error: 'sin_email' })
    }

    // 2) Cooldown: no permitir mas de 1 pedido cada 5 minutos por conductor,
    //    para que no se pueda spamear el formulario y generar emails en cadena.
    const cincoMinAtras = new Date(Date.now() - 5 * 60 * 1000).toISOString()
    const cooldownRes = await fetch(
      `${supabaseUrl}/rest/v1/portal_password_resets?conductor_id=eq.${lookup.conductor_id}&created_at=gte.${cincoMinAtras}&select=id&limit=1`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
    )
    const cooldownRows = cooldownRes.ok ? await cooldownRes.json() : []
    if (Array.isArray(cooldownRows) && cooldownRows.length > 0) {
      return res.status(429).json({ success: false, error: 'ya_solicitado' })
    }

    // 3) Generar token de un solo uso. El token crudo SOLO va en el email;
    //    acá guardamos únicamente su hash.
    const token = crypto.randomBytes(32).toString('hex')
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex')
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString() // 1 hora

    const insertRes = await fetch(`${supabaseUrl}/rest/v1/portal_password_resets`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify({
        conductor_id: lookup.conductor_id,
        token_hash: tokenHash,
        expires_at: expiresAt
      })
    })
    if (!insertRes.ok) {
      throw new Error(`No se pudo generar el link de recuperación (HTTP ${insertRes.status})`)
    }

    // 4) Armar el link con el origin que mandó el frontend (mismo patrón que
    //    ya usa AuthContext/LoginPage con window.location.origin), validando
    //    que tenga forma de URL antes de meterlo en el email.
    const origenValido = typeof origin === 'string' && /^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(origin)
      ? origin
      : 'https://app.toshify.com.ar'
    const resetLink = `${origenValido}/mi-espacio?reset=${token}`

    const emailRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [lookup.email],
        subject: 'Recuperá tu contraseña - Portal de Conductores Toshify',
        html: buildPortalResetPasswordHtml({ resetLink })
      })
    })
    const emailResult = await emailRes.json().catch(() => ({}))
    if (!emailRes.ok) {
      throw new Error(emailResult?.message || emailResult?.error || 'No se pudo enviar el correo')
    }

    res.json({ success: true, email_masked: maskEmail(lookup.email) })
  } catch (error) {
    console.error('[PortalForgotPassword] Error:', error.message)
    res.status(500).json({ success: false, error: 'Error de conexión. Intentá de nuevo.' })
  }
})

// =====================================================
// CARTAS OFERTA FIRMADAS (DocuSeal): carpeta del conductor
// =====================================================
// Lo usa el Apps Script "Cartas oferta DocuSeal" (casilla de Josue): por cada correo de
// DocuSeal "Carta Oferta ... ha sido completado por ..." pregunta en qué carpeta guardar los
// PDF. Devuelve la carpeta del botón "Ver historial contratos" de la ficha (conductores.drive_contract_folder_url),
// así no depende de buscar por nombre en Drive (fallaba con carpetas duplicadas, 2026-11-23).
// Protegido con la clave CARTAS_OFERTA_API_KEY (header x-api-key). Solo lee: no crea ni cambia nada.

const PALABRAS_NOMBRE_IGNORADAS = new Set(['DE', 'DEL', 'LA', 'LAS', 'LOS', 'Y'])
const DOMINIOS_INTERNOS_FIRMA = ['toshify.com.ar', '44dreams.com']

function palabrasNombre(texto) {
  return String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ').trim().split(' ')
    .filter(p => p && !PALABRAS_NOMBRE_IGNORADAS.has(p))
}

/** Mismo nombre (en cualquier orden) o todas las palabras de uno están en el otro (mín. 2). */
function coincideNombre(a, b) {
  const pa = palabrasNombre(a)
  const pb = palabrasNombre(b)
  if (pa.length === 0 || pb.length === 0) return null
  if ([...pa].sort().join(' ') === [...pb].sort().join(' ')) return 'exacto'
  const [corto, largo] = pa.length <= pb.length ? [pa, pb] : [pb, pa]
  if (corto.length < 2) return null
  const restantes = [...largo]
  for (const p of corto) {
    const i = restantes.indexOf(p)
    if (i < 0) return null
    restantes.splice(i, 1)
  }
  return 'parcial'
}

/**
 * "Carta Oferta OCT-26 N° 000002 - Turno - Nocturno - MARTIN SEBASTIAN MARTINEZ ha sido
 * completado por a@x.com, b@y.com" -> { nombre, numero: 2, turno: 'nocturno', firmantes }
 * También: "... - Auto a Cargo - NOMBRE", formato viejo sin N°, y el "(1)" que agrega DocuSeal.
 */
function leerAsuntoCartaOferta(asunto) {
  const texto = String(asunto || '').replace(/\s+/g, ' ').trim()
  const m = texto.match(/-\s*([^-]+?)\s+ha\s+sido\s+completad[oa]/i)
  const nombre = m ? m[1].replace(/\(\d+\)\s*$/, '').trim() : ''
  const numero = Number(texto.match(/N[°º]\s*0*(\d+)/i)?.[1]) || null
  const turnoTxt = texto.match(/-\s*(Diurno|Nocturno)\s*-/i)?.[1]
  const turno = turnoTxt ? turnoTxt.toLowerCase() : null
  const porMatch = texto.match(/completad[oa]\s+por\s+(.+)$/i)
  const firmantes = porMatch
    ? (porMatch[1].match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) || []).map(e => e.toLowerCase())
    : []
  return { nombre, numero, turno, firmantes }
}

function idCarpetaDeUrl(url) {
  const s = String(url || '')
  return s.match(/folders\/([\w-]{10,})/)?.[1] || s.match(/[?&]id=([\w-]{10,})/)?.[1] || null
}

app.post('/api/carpeta-carta-oferta', async (req, res) => {
  try {
    const clave = process.env.CARTAS_OFERTA_API_KEY
    if (!clave) return res.status(503).json({ ok: false, motivo: 'sin_configurar', detalle: 'Falta CARTAS_OFERTA_API_KEY en el servidor' })
    const recibida = String(req.headers['x-api-key'] || '')
    const a = Buffer.from(recibida)
    const b = Buffer.from(clave)
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ ok: false, motivo: 'no_autorizado' })
    }

    const asunto = String(req.body?.asunto || '')
    const { nombre, numero, turno, firmantes } = leerAsuntoCartaOferta(asunto)
    if (palabrasNombre(nombre).length < 2) {
      return res.json({ ok: false, motivo: 'sin_nombre', detalle: 'No se pudo leer el nombre del conductor del asunto' })
    }

    const supabaseUrl = process.env.VITE_SUPABASE_URL
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
    const COLS = 'id,nombres,apellidos,numero_dni,email,drive_contract_folder_url'
    const leer = async (ruta) => {
      const r = await fetch(`${supabaseUrl}/rest/v1/${ruta}`, { headers })
      if (!r.ok) throw new Error(`Supabase ${r.status}: ${await r.text()}`)
      return r.json()
    }
    const nombreDe = c => `${c.nombres || ''} ${c.apellidos || ''}`.trim()
    const unicos = lista => [...new Map(lista.map(c => [c.id, c])).values()]

    let conductor = null
    let motivo = ''
    let candidatos = []

    // 1) La carta generada en Toshibase: mismo N° (y turno) + nombre del conductor
    if (numero) {
      let ruta = `documentos_generados?correlativo=eq.${numero}&conductor_id=not.is.null&select=turno,conductores(${COLS})`
      if (turno) ruta += `&turno=eq.${turno}`
      const docs = await leer(ruta)
      const porNombre = unicos(docs.map(d => d.conductores).filter(c => c && coincideNombre(nombreDe(c), nombre)))
      if (porNombre.length === 1) { conductor = porNombre[0]; motivo = `carta N° ${numero} generada en Toshibase` }
      else if (porNombre.length > 1) candidatos = porNombre
    }

    // 2) Email del conductor que firmó (sin las casillas internas de Toshify / 44 Dreams)
    const externos = firmantes.filter(e => !DOMINIOS_INTERNOS_FIRMA.some(d => e.endsWith('@' + d)))
    if (!conductor && externos.length) {
      const lista = externos.map(e => `email.ilike.${encodeURIComponent(e)}`).join(',')
      const porEmail = unicos(await leer(`conductores?select=${COLS}&or=(${lista})`))
      const confirmados = porEmail.filter(c => coincideNombre(nombreDe(c), nombre))
      const elegidos = confirmados.length ? confirmados : porEmail
      if (elegidos.length === 1) { conductor = elegidos[0]; motivo = `email del firmante (${elegidos[0].email})` }
      else if (elegidos.length > 1 && !candidatos.length) candidatos = elegidos
    }

    // 3) Nombre exacto (en cualquier orden) entre todos los conductores
    if (!conductor && !candidatos.length) {
      const apellido = palabrasNombre(nombre).slice(-1)[0]
      const posibles = await leer(`conductores?select=${COLS}&apellidos=ilike.*${encodeURIComponent(apellido)}*`)
      const exactos = posibles.filter(c => coincideNombre(nombreDe(c), nombre) === 'exacto')
      if (exactos.length === 1) { conductor = exactos[0]; motivo = 'mismo nombre en Toshibase' }
      else if (exactos.length > 1) candidatos = exactos
    }

    if (!conductor) {
      return res.json(candidatos.length
        ? { ok: false, motivo: 'ambiguo', nombre, detalle: `Varios conductores posibles: ${candidatos.slice(0, 5).map(c => `${nombreDe(c)} (DNI ${c.numero_dni || '?'})`).join(' / ')}` }
        : { ok: false, motivo: 'no_encontrado', nombre, detalle: 'No hay un conductor en Toshibase para esta carta' })
    }

    const resumen = { nombre: nombreDe(conductor), dni: conductor.numero_dni || null }
    const folderId = idCarpetaDeUrl(conductor.drive_contract_folder_url)
    if (!folderId) {
      return res.json({ ok: false, motivo: 'sin_carpeta', conductor: resumen, detalle: 'La ficha del conductor no tiene carpeta en "Ver historial contratos"' })
    }

    // La carpeta tiene que existir y no estar en la papelera
    try {
      const drive = getDriveService(false)
      const f = await drive.files.get({ fileId: folderId, fields: 'id,name,mimeType,trashed', supportsAllDrives: true })
      if (f.data.trashed || f.data.mimeType !== 'application/vnd.google-apps.folder') {
        return res.json({ ok: false, motivo: 'carpeta_invalida', conductor: resumen, detalle: 'La carpeta de "Ver historial contratos" está en la papelera o no es una carpeta' })
      }
      return res.json({
        ok: true,
        folderId,
        folderUrl: `https://drive.google.com/drive/folders/${folderId}`,
        carpeta: f.data.name,
        conductor: resumen,
        motivo,
      })
    } catch (driveErr) {
      return res.json({ ok: false, motivo: 'carpeta_invalida', conductor: resumen, detalle: `No se pudo abrir la carpeta de "Ver historial contratos": ${driveErr.message}` })
    }
  } catch (error) {
    console.error('[carpeta-carta-oferta] Error:', error.message)
    res.status(500).json({ ok: false, motivo: 'error', detalle: error.message })
  }
})

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

// Serve static files from dist.
// Los archivos de /assets tienen hash en el nombre (ej. index-DNj5pJjJ.js): si cambia el
// contenido cambia el hash, asi que se pueden cachear 1 ano de forma segura (immutable).
// El resto (index.html, favicon) NO se cachea para que siempre tome la ultima version.
app.use(express.static(join(__dirname, 'dist'), {
  setHeaders: (res, filePath) => {
    if (filePath.includes(`${join('dist', 'assets')}`) || /[/\\]assets[/\\]/.test(filePath)) {
      // assets hasheados: cache larga e inmutable
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    } else {
      // index.html y demas: no cachear (siempre la ultima version)
      res.setHeader('Cache-Control', 'no-cache')
    }
  }
}))

// SPA fallback - all routes go to index.html (nunca cachear el HTML de entrada)
app.get('*', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache')
  res.sendFile(join(__dirname, 'dist', 'index.html'))
})

app.listen(PORT, () => {
  console.log(`Toshify running on port ${PORT}`)
})
