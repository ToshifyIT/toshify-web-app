// src/modules/leads/conversionLeadAConductor.ts
//
// Conversion de un LEAD en CONDUCTOR.
//
// Vivia dentro de LeadsModule como funcion privada del componente. Se extrajo
// tal cual para poder reusarla desde el envio a entrega de una programacion,
// donde un turno puede estar ocupado por un lead que hay que convertir antes.
//
// La logica es la misma; lo unico que cambio es de donde vienen las
// dependencias: antes eran estado del componente (catalogos, perfil, sede) y
// ahora se pasan por parametro. La presentacion (dialogos de confirmacion,
// avisos de exito y de error) NO esta aca: queda en quien la llama, porque
// cada pantalla la muestra a su manera.

import { supabase } from '../../lib/supabase'
import { copiarDocumentosLeadAConductor, createLeadDriveFolder } from '../../services/driveService'
import { inferZona, inferZonaFromCoords } from '../../utils/zonaUtils'
import { cargarGoogleMaps, ubicacionDeComponentes, ubicacionDesdeCoordenadas } from '../../utils/ubicacionGoogle'
import type { UbicacionDireccion } from '../../utils/ubicacionGoogle'
import type { Lead } from '../../types/leads.types'
import { guiaParaConductor } from './guias'
import { estadoMonotributo, faltantesMonotributo } from './monotributo'
import { codigosCategoriaParaConductor, estadoLicencia, faltantesLicencia, licenciaSiNo } from './licenciaLead'
import { faltantesEmergenciaLead, nombreContactoEmergenciaLead } from './contactoEmergencia'
import { nombresDelLead } from './nombreLead'
import { registrarIngresoBcra } from './ingresoBcra'
import type { ExcepcionBcra } from './ingresoBcra'

/**
 * Tope para la geocodificacion. Es una llamada a Google que puede quedarse sin
 * contestar; si eso pasa se sigue sin coordenadas en vez de colgar la pantalla.
 */
const TIMEOUT_GEOCODING_MS = 8000

/**
 * País y ciudad de un punto, para cuando el lead trae coordenadas pero no
 * ubicación (leads ubicados antes de que existieran esos campos). Si Google
 * falla devuelve null y la conversión sigue: no se bloquea por esto.
 */
async function calcularUbicacionDesdeCoordenadas(lat: number, lng: number): Promise<UbicacionDireccion | null> {
  try {
    await cargarGoogleMaps()
    const resultado = await ubicacionDesdeCoordenadas(lat, lng)
    return resultado.ok ? resultado.ubicacion : null
  } catch {
    console.warn('[Lead -> Conductor] No se pudo calcular país/ciudad desde coordenadas.')
    return null
  }
}

/** Fila de cualquiera de los catalogos que resuelve `matchCatalogo`. */
export interface OpcionCatalogo {
  id: string
  codigo: string
  descripcion: string
}

export interface CatalogosConversion {
  estadosLicencia: OpcionCatalogo[]
  tiposLicencia: OpcionCatalogo[]
  nacionalidades: OpcionCatalogo[]
  estadosCiviles: OpcionCatalogo[]
  categoriasLicencia: OpcionCatalogo[]
}

export interface ParametrosConversion {
  lead: Lead
  catalogos: CatalogosConversion
  /** Nombre que queda registrado en `leads.usuario`. */
  usuario: string
  /** Sede a usar cuando el lead no trae la suya. */
  sedeFallbackId?: string | null
  /**
   * Conductor duplicado ya resuelto por quien llama. Se pasa cuando la
   * pantalla necesita saber ANTES si va a fusionar o a crear, para mostrar un
   * dialogo u otro. `undefined` = que lo busque esta funcion.
   */
  conductorExistente?: Record<string, unknown> | null
  /** Pantalla desde donde se convierte: queda en `leads.convertido_desde`. */
  origen: OrigenConversion
  /** Excepción aprobada si el lead estaba en rojo en el BCRA (ver ingresoBcra.ts). */
  excepcionBcra?: ExcepcionBcra | null
}

/** Desde dónde se convirtió el lead (sql/leads_convertido_desde.sql). */
export type OrigenConversion = 'leads' | 'programacion'

export interface ResultadoConversion {
  conductorId: string
  /** true = se completaron los campos vacios de un conductor que ya existia. */
  esFusion: boolean
  /** true = el conductor existente no estaba ACTIVO y se reactivó (reingreso). */
  reactivado: boolean
  /** Problema al copiar los documentos de Sellium Docs a la carpeta del conductor (la conversión se hizo igual). */
  avisoCarpeta?: string
  /**
   * false = el conductor quedó creado pero no se pudo guardar la traza del BCRA al
   * ingresar (conductores_ingreso_bcra). Quien llama avisa.
   */
  trazaBcraGuardada: boolean
}

/**
 * Cómo queda el lead cuando la persona YA era conductor (fusión). No cuenta
 * como conversión de marketing: no se completa fecha_convertido, que es lo que
 * usan los dashboards para contar convertidos.
 *  - Reingreso: el conductor estaba de baja (u otro estado) y se reactivó.
 *  - Ya era conductor: el conductor seguía activo; el lead era un duplicado.
 */
export const PROCESO_REINGRESO = 'Reingreso'
export const PROCESO_YA_ERA_CONDUCTOR = 'Ya era conductor'

/** Match flexible: compara lowercase e intenta coincidencia parcial */
function matchCatalogo(
  catalogo: OpcionCatalogo[],
  texto: string | null | undefined,
  nombreCampo?: string
): string | null {
  if (!texto || catalogo.length === 0) return null
  const t = texto.trim().toLowerCase()
  // Primero buscar coincidencia exacta (case-insensitive)
  const exacto = catalogo.find(c => c.descripcion.toLowerCase() === t)
  if (exacto) return exacto.id
  // Luego buscar si el texto contiene la descripcion o viceversa
  const parcial = catalogo.find(c =>
    t.includes(c.descripcion.toLowerCase()) || c.descripcion.toLowerCase().includes(t)
  )
  if (parcial) return parcial.id
  // Ultimo intento: comparar por codigo
  const porCodigo = catalogo.find(c => c.codigo.toLowerCase() === t)
  if (porCodigo) return porCodigo.id
  // Sin equivalente en el catalogo: se avisa para que el valor no se pierda
  // en silencio al convertir el lead (caso historico: "EN CONCUBINATO" del
  // lead no existia como "Conviviente" en estados_civiles).
  console.warn(
    `[Lead -> Conductor] Sin equivalente${nombreCampo ? ` en el catalogo de ${nombreCampo}` : ''} para el valor "${texto}". El campo queda vacio.`
  )
  return null
}


/**
 * Campos que exige la conversion. Devuelve las ETIQUETAS de los que faltan;
 * vacio = el lead se puede convertir.
 */
export function validarCamposConversion(lead: Lead): string[] {
    // Validar todos los campos obligatorios para conductores
    const camposFaltantes: string[] = []
    if (!lead.nombre_completo?.trim()) camposFaltantes.push('Nombre completo')
    // Guía obligatorio: queda en conductores.guia (ver guias.ts)
    if (!lead.entrevistador_asignado?.trim()) camposFaltantes.push('Capitán')
    if (!lead.dni?.trim()) camposFaltantes.push('DNI')
    // Con monotributo: CUIT obligatorio. Sin monotributo: el motivo (ver ./monotributo.ts)
    camposFaltantes.push(...faltantesMonotributo(lead))
    if (!lead.fecha_de_nacimiento) camposFaltantes.push('Fecha de nacimiento')
    if (!lead.nacionalidad?.trim()) camposFaltantes.push('Nacionalidad')
    if (!lead.estado_civil?.trim()) camposFaltantes.push('Estado civil')
    if (!lead.sede_id && !lead.sede) camposFaltantes.push('Sede')
    if (!lead.phone?.trim()) camposFaltantes.push('Teléfono')
    // Referido: hay que indicar sí o no (y si es sí, quién lo refirió)
    if (lead.referido !== true && lead.referido !== false) camposFaltantes.push('Referido (sí o no)')
    else if (lead.referido === true && !lead.embajador_id) camposFaltantes.push('Embajador (quién lo refirió)')
    if (!lead.email?.trim()) camposFaltantes.push('Email app móvil (Cabify)')
    if (!lead.direccion?.trim()) camposFaltantes.push('Dirección')
    // Contacto de emergencia completo (ver ./contactoEmergencia.ts)
    camposFaltantes.push(...faltantesEmergenciaLead(lead))
    // Licencia (ver ./licenciaLead.ts): para ser conductor tiene que tenerla
    if (estadoLicencia(lead.licencia) === 'no') camposFaltantes.push('Licencia (el lead indica que no tiene)')
    else {
      camposFaltantes.push(...faltantesLicencia(lead))
      // Alimentan licencia_estado_id / licencia_tipo_id del conductor
      if (!lead.estado_licencia?.trim()) camposFaltantes.push('Estado de licencia')
      if (!lead.tipo_licencia?.trim()) camposFaltantes.push('Tipo de licencia')
    }
    if (!lead.experiencia_previa?.trim()) camposFaltantes.push('Experiencia previa')
    if (!lead.cochera?.trim()) camposFaltantes.push('Cochera')
    if (!lead.url_folder?.trim()) camposFaltantes.push('Link de Documentación (Drive)')
  return camposFaltantes
}

/**
 * Busca un conductor que ya represente a esta persona, comparando DNI y CUIT
 * solo por sus digitos (el DNI tambien puede venir dentro del CUIT).
 */
export async function buscarConductorExistente(lead: Lead): Promise<Record<string, unknown> | null> {
    // Verificar si ya existe un conductor con el mismo DNI o CUIT
    // Normalizamos dejando solo digitos (sin puntos, espacios ni guiones)
    const normalizarDoc = (val: string) => val.replace(/\D/g, '')
    let conductorExistente: Record<string, unknown> | null = null

    const dniLimpio = lead.dni?.trim() ? normalizarDoc(lead.dni.trim()) : ''
    const cuitLimpio = lead.cuit?.trim() ? normalizarDoc(lead.cuit.trim()) : ''

    if (dniLimpio || cuitLimpio) {
      // Traer candidatos que contengan los digitos del DNI o CUIT
      let query = supabase.from('conductores').select('*')
      if (dniLimpio && cuitLimpio) {
        query = query.or(`numero_dni.ilike.%${dniLimpio}%,numero_cuit.ilike.%${dniLimpio}%,numero_dni.ilike.%${cuitLimpio}%,numero_cuit.ilike.%${cuitLimpio}%`)
      } else if (dniLimpio) {
        query = query.or(`numero_dni.ilike.%${dniLimpio}%,numero_cuit.ilike.%${dniLimpio}%`)
      } else {
        query = query.or(`numero_dni.ilike.%${cuitLimpio}%,numero_cuit.ilike.%${cuitLimpio}%`)
      }
      const { data: candidatos } = await query.limit(10)

      if (candidatos && candidatos.length > 0) {
        // Comparar normalizado para encontrar match exacto
        // DNI match directo, o DNI contenido dentro del CUIT (CUIT = prefijo + DNI + digito verificador)
        conductorExistente = candidatos.find((c: Record<string, unknown>) => {
          const cDni = normalizarDoc(String(c.numero_dni || ''))
          const cCuit = normalizarDoc(String(c.numero_cuit || ''))
          if (dniLimpio && (cDni === dniLimpio || cCuit.includes(dniLimpio))) return true
          if (cuitLimpio && (cCuit === cuitLimpio || cDni === cuitLimpio)) return true
          return false
        }) || null
      }
    }

  return conductorExistente
}

/**
 * Convierte el lead en conductor, o fusiona sus datos con el conductor que ya
 * exista con ese documento. Devuelve el id del conductor resultante.
 *
 * NO valida: llamar antes a `validarCamposConversion`.
 * NO es transaccional: si falla despues de crear el conductor, el lead queda
 * sin marcar como convertido (se conserva el comportamiento original).
 */
/** Columnas nuevas opcionales: si su SQL todavía no se corrió, se guarda sin ellas. */
const COLUMNAS_OPCIONALES = [
  'guia', 'correo_personal',
  // sql/licencia_categoria_conductores.sql
  'tiene_licencia', 'categoria_licencia', 'categoria_licencia_otra', 'fecha_categoria_licencia',
  'fecha_licencia_b1', 'fecha_licencia_d1',
] as const

/** Columna opcional que falta en la base (según el error), o null. */
function columnaFaltante(err: { message?: string; code?: string } | null, datos: Record<string, unknown>): string | null {
  const m = String(err?.message || '')
  if (!(err?.code === 'PGRST204' || err?.code === '42703' || /column/i.test(m))) return null
  return COLUMNAS_OPCIONALES.find(c => c in datos && new RegExp(`\\b${c}\\b`).test(m)) ?? null
}

/** Columnas de licencia nueva del conductor a partir del lead (vacías se filtran después). */
function camposLicenciaParaConductor(lead: Lead): Record<string, string | null> {
  return {
    tiene_licencia: licenciaSiNo(lead.licencia) || null,
    categoria_licencia: lead.categoria_licencia || null,
    categoria_licencia_otra: lead.categoria_licencia === 'Otros' ? lead.categoria_licencia_otra?.trim() || null : null,
    fecha_categoria_licencia: lead.fecha_categoria_licencia || null,
    fecha_licencia_b1: lead.fecha_licencia_b1 || null,
    fecha_licencia_d1: lead.fecha_licencia_d1 || null,
  }
}

// Conversiones en curso en este navegador (por lead y por DNI): evita que un doble
// clic, o el mismo lead abierto en Leads y en Programación, cree el conductor dos veces.
const conversionesEnCurso = new Set<string>()

export async function convertirLeadAConductor(
  params: ParametrosConversion
): Promise<ResultadoConversion> {
  const dni = (params.lead.dni || '').replace(/\D/g, '')
  const claves = [`lead:${params.lead.id}`, ...(dni ? [`dni:${dni}`] : [])]
  if (claves.some(c => conversionesEnCurso.has(c))) {
    throw new Error('Este lead ya se está convirtiendo. Esperá a que termine.')
  }
  claves.forEach(c => conversionesEnCurso.add(c))
  try {
    return await convertirLeadAConductorSinFreno(params)
  } finally {
    claves.forEach(c => conversionesEnCurso.delete(c))
  }
}

async function convertirLeadAConductorSinFreno(
  params: ParametrosConversion
): Promise<ResultadoConversion> {
  const { lead, catalogos, usuario, sedeFallbackId, origen } = params
  const { estadosLicencia, tiposLicencia, nacionalidades, estadosCiviles, categoriasLicencia } = catalogos

  const conductorExistente =
    params.conductorExistente !== undefined
      ? params.conductorExistente
      : await buscarConductorExistente(lead)
  const esFusion = !!conductorExistente


    // Nombres y apellidos del lead (campos propios; si faltan, separados del nombre completo)
    const { nombres, apellidos } = nombresDelLead(lead)

    let turnoMapped = 'SIN_PREFERENCIA'
    const turnoLead = (lead.turno || '').toLowerCase()
    if (turnoLead.includes('diurno')) turnoMapped = 'DIURNO'
    else if (turnoLead.includes('nocturno')) turnoMapped = 'NOCTURNO'
    else if (turnoLead.includes('cargo')) turnoMapped = 'A_CARGO'

    // Resolver textos a IDs usando match flexible
    const licenciaEstadoId = matchCatalogo(estadosLicencia, lead.estado_licencia, 'estado de licencia')
    const licenciaTipoId = matchCatalogo(tiposLicencia, lead.tipo_licencia, 'tipo de licencia')
    const nacionalidadId = matchCatalogo(nacionalidades, lead.nacionalidad, 'nacionalidad')
    const estadoCivilId = matchCatalogo(estadosCiviles, lead.estado_civil, 'estado civil')

    // Recalcular zona desde coordenadas o geocodificando la dirección
    let zonaCalculada = ''
    let latFinal = lead.latitud ?? null
    let lngFinal = lead.longitud ?? null
    // País y ciudad: se copian del lead (salieron de Google al ubicarlo). Si
    // acá se geocodifica de nuevo, se toman de esa misma respuesta.
    let paisFinal: string | null = latFinal != null && lngFinal != null ? (lead.direccion_pais ?? null) : null
    let ciudadFinal: string | null = latFinal != null && lngFinal != null ? (lead.direccion_ciudad ?? null) : null

    if (latFinal != null && lngFinal != null) {
      zonaCalculada = inferZona(lead.direccion || '', latFinal, lngFinal)
    } else if (lead.direccion?.trim()) {
      try {
        const geocoder = new google.maps.Geocoder()
        // Con tope de tiempo A PROPOSITO: si la API de Google esta caida, sin
        // cuota o con la clave restringida, el callback de geocode() puede no
        // llamarse NUNCA. Sin este tope la promesa no se resuelve jamas y toda
        // la conversion queda colgada sin error ni forma de salir.
        const geoResult = await new Promise<{ lat: number; lng: number; address: string; pais: string | null; ciudad: string | null } | null>((resolve) => {
          const timeout = setTimeout(() => {
            console.warn('[Lead -> Conductor] Geocoding sin respuesta: se sigue sin coordenadas.')
            resolve(null)
          }, TIMEOUT_GEOCODING_MS)

          geocoder.geocode({ address: lead.direccion!, region: 'AR' }, (results, status) => {
            clearTimeout(timeout)
            if (status === 'OK' && results && results[0]) {
              resolve({
                lat: results[0].geometry.location.lat(),
                lng: results[0].geometry.location.lng(),
                address: results[0].formatted_address,
                ...ubicacionDeComponentes(results[0].address_components),
              })
            } else {
              resolve(null)
            }
          })
        })
        if (geoResult) {
          latFinal = geoResult.lat
          lngFinal = geoResult.lng
          paisFinal = geoResult.pais
          ciudadFinal = geoResult.ciudad
          zonaCalculada = inferZonaFromCoords(geoResult.lat, geoResult.lng)
        }
      } catch {
        zonaCalculada = inferZona(lead.direccion || '')
      }
    }

    // Hay punto pero el lead no traía país/ciudad: se calculan desde ese punto
    // (que salió de geocodificar su dirección).
    if (latFinal != null && lngFinal != null && (!paisFinal || !ciudadFinal)) {
      const ubicacion = await calcularUbicacionDesdeCoordenadas(latFinal, lngFinal)
      if (ubicacion) {
        paisFinal = paisFinal || ubicacion.pais
        ciudadFinal = ciudadFinal || ubicacion.ciudad
      }
    }

    if (!zonaCalculada) zonaCalculada = lead.zona || ''

    // Datos del lead mapeados a campos de conductor
    const leadMappedData: Record<string, unknown> = {
      nombres: (nombres || '').toUpperCase(),
      apellidos: (apellidos || '').toUpperCase(),
      numero_dni: (lead.dni || '').replace(/\D/g, ''),
      numero_cuit: (lead.cuit || '').replace(/\D/g, ''),
      telefono_contacto: lead.phone || '',
      // Número secundario (sql/telefono_secundario.sql): solo si el lead lo tiene
      ...(lead.telefono_secundario ? { telefono_secundario: lead.telefono_secundario } : {}),
      email: lead.email || '',
      direccion: lead.direccion || '',
      zona: zonaCalculada,
      preferencia_turno: turnoMapped,
      licencia_vencimiento: lead.vencimiento_licencia || null,
      numero_licencia: lead.numero_licencia || '',
      // Licencia nueva (ver ./licenciaLead.ts y conductores/licenciaConductor.ts)
      ...camposLicenciaParaConductor(lead),
      licencia_estado_id: licenciaEstadoId,
      licencia_tipo_id: licenciaTipoId,
      nacionalidad_id: nacionalidadId,
      estado_civil_id: estadoCivilId,
      cbu: lead.cbu || '',
      monotributo: estadoMonotributo(lead.monotributo) === 'si',
      motivo_sin_monotributo: estadoMonotributo(lead.monotributo) === 'no' ? lead.motivo_sin_monotributo?.trim() || null : null,
      fecha_nacimiento: lead.fecha_de_nacimiento || null,
      direccion_lat: latFinal,
      direccion_lng: lngFinal,
      direccion_pais: paisFinal,
      direccion_ciudad: ciudadFinal,
      sede_id: lead.sede_id || sedeFallbackId || null,
      url_documentacion: lead.url_folder || null,
      intercom_id: lead.id_lead || null,
      id_conversation: lead.id_conversation || null,
      contacto_emergencia: nombreContactoEmergenciaLead(lead) || null,
      telefono_emergencia: lead.telefono_emergencia || null,
      parentesco_emergencia: lead.parentesco_emergencia || null,
      direccion_emergencia: lead.direccion_emergencia || null,
      experiencia_previa: lead.experiencia_previa || null,
      observaciones: lead.observaciones || null,
      cochera_propia: lead.cochera?.toLowerCase() === 'si' || lead.cochera?.toLowerCase() === 'sí' || false,
      antecedentes_penales: lead.antecedentes_penales ?? false,
      // Referido / Embajador pasan tal cual al conductor
      referido: lead.referido ?? null,
      embajador_id: lead.referido === true ? lead.embajador_id || null : null,
      // De qué pauta / anuncio vino (sql/conductores_origen_pauta.sql)
      fuente_pauta: lead.fuente_pauta || null,
      id_fuente: lead.id_fuente || null,
      lead_origen_id: lead.id || null,
      // Guía del lead (Ali, Manuel, Marina, Carla o Eunice) o, si no, quien lo convierte
      guia: guiaParaConductor(lead.entrevistador_asignado, usuario),
      // Mismos datos en lead y conductor: email = el de la app (Cabify),
      // mail de respaldo del lead = correo personal del conductor
      ...(lead.mail_de_respaldo?.trim() ? { correo_personal: lead.mail_de_respaldo.trim() } : {}),
    }

    let conductorId: string
    let reactivado = false
    let avisoCarpeta: string | undefined

    if (esFusion && conductorExistente) {
      // FUSION: solo actualizar campos vacios/nulos del conductor existente
      conductorId = conductorExistente.id as string
      const updateData: Record<string, unknown> = {}

      // Campos que no se deben pisar en fusion (estado, motivo_baja, etc)
      const camposExcluidos = ['estado_id', 'motivo_baja', 'fecha_terminacion', 'fecha_reincorpoaracion']

      for (const [key, leadValue] of Object.entries(leadMappedData)) {
        if (camposExcluidos.includes(key)) continue
        const existingValue = conductorExistente[key]
        // Solo llenar si el conductor tiene el campo vacio/nulo
        const isEmpty = existingValue === null || existingValue === undefined || existingValue === '' || existingValue === 0
        const leadHasValue = leadValue !== null && leadValue !== undefined && leadValue !== ''
        if (isEmpty && leadHasValue) {
          updateData[key] = leadValue
        }
      }

      // Licencia: la del lead es la que se verificó ahora (puede haber pasado de B1 a D1),
      // así que si el lead tiene categoría pisa la del conductor.
      if (lead.categoria_licencia) Object.assign(updateData, camposLicenciaParaConductor(lead))

      // País/ciudad describen el punto del LEAD: solo se copian si en esta fusión
      // también se copian sus coordenadas. Si el conductor ya tenía su propio
      // punto y le falta país/ciudad, se calculan desde ESE punto.
      if (!('direccion_lat' in updateData)) {
        delete updateData.direccion_pais
        delete updateData.direccion_ciudad
        const latConductor = conductorExistente.direccion_lat
        const lngConductor = conductorExistente.direccion_lng
        const faltaUbicacion = !conductorExistente.direccion_pais || !conductorExistente.direccion_ciudad
        if (typeof latConductor === 'number' && typeof lngConductor === 'number' && faltaUbicacion) {
          const ubicacion = await calcularUbicacionDesdeCoordenadas(latConductor, lngConductor)
          if (ubicacion?.pais && !conductorExistente.direccion_pais) updateData.direccion_pais = ubicacion.pais
          if (ubicacion?.ciudad && !conductorExistente.direccion_ciudad) updateData.direccion_ciudad = ubicacion.ciudad
        }
      }

      // REINGRESO: si el conductor no está ACTIVO (baja, etc.) se reactiva y
      // queda la fecha de reincorporación. La baja anterior (fecha_terminacion y
      // motivo) se conserva como historial.
      const { data: estadosActivo } = await supabase
        .from('conductores_estados')
        .select('id')
        .eq('codigo', 'ACTIVO')
        .limit(1)
      const estadoActivoId = estadosActivo?.[0]?.id
      if (estadoActivoId && conductorExistente.estado_id !== estadoActivoId) {
        updateData.estado_id = estadoActivoId
        updateData.fecha_reincorpoaracion = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' })
        reactivado = true
      }

      if (Object.keys(updateData).length > 0) {
        let { error: errUpdate } = await supabase
          .from('conductores')
          .update(updateData)
          .eq('id', conductorId)
        for (let intento = 0; errUpdate && intento < COLUMNAS_OPCIONALES.length; intento++) {
          const col = columnaFaltante(errUpdate, updateData)
          if (!col) break
          delete updateData[col]
          ;({ error: errUpdate } = await supabase.from('conductores').update(updateData).eq('id', conductorId))
        }
        if (errUpdate) throw errUpdate
      }
    } else {
      // CREACION: flujo normal de insert
      const { data: estados } = await supabase
        .from('conductores_estados')
        .select('id')
        .eq('codigo', 'ACTIVO')
        .limit(1)
      const estadoId = estados?.[0]?.id

      if (!estadoId) {
        throw new Error('No se encontró el estado ACTIVO para conductores. Verifique la tabla conductores_estados.')
      }

      const conductorData: Record<string, unknown> = { ...leadMappedData, estado_id: estadoId }

      // Filtrar campos vacíos (salvo requeridos)
      Object.keys(conductorData).forEach(key => {
        const v = conductorData[key]
        if (v === '' || v === null || v === undefined) {
          if (!['numero_licencia', 'estado_id', 'nombres', 'apellidos', 'numero_dni'].includes(key)) {
            delete conductorData[key]
          }
        }
      })

      // Última verificación justo antes de crear: si entre que se abrió el modal y
      // ahora alguien ya creó el conductor (otra pestaña u otra persona), no duplicar.
      const yaCreado = await buscarConductorExistente(lead)
      if (yaCreado) {
        throw new Error('Ya existe un conductor con este DNI/CUIT (se acaba de crear). Recargá la página y volvé a intentar: se van a completar sus datos en vez de crear otro.')
      }

      let { data: createdConductor, error: errCond } = await supabase
        .from('conductores')
        .insert(conductorData)
        .select('id')
        .single()
      for (let intento = 0; errCond && intento < COLUMNAS_OPCIONALES.length; intento++) {
        const col = columnaFaltante(errCond, conductorData)
        if (!col) break
        delete conductorData[col]
        ;({ data: createdConductor, error: errCond } = await supabase
          .from('conductores')
          .insert(conductorData)
          .select('id')
          .single())
      }

      if (errCond?.code === '23505' && String(errCond.message).includes('conductores_dni_unico')) {
        throw new Error('Ya existe un conductor con este DNI. Recargá la página y volvé a convertir: se van a completar sus datos en vez de crear otro.')
      }
      if (errCond || !createdConductor) throw errCond ?? new Error('No se pudo crear el conductor.')
      conductorId = createdConductor.id
    }

    // Carpeta de Drive del conductor
    let folderUrl = lead.url_folder?.trim() || null
    if (conductorId) {
      const existingUrl = esFusion
        ? (conductorExistente?.url_documentacion || conductorExistente?.drive_folder_url) as string | null | undefined
        : null
      const nombreCompleto = (lead.nombre_completo || '').trim()
      // url_folder de Sellium Docs (la carga el bot de documentos): se COPIAN los documentos a
      // la carpeta del conductor (la que ya tenía o la de siempre por nombre) y el conductor
      // queda con esa. Si la copia falla del todo se deja el link de Sellium y se avisa.
      let carpetaResuelta = false
      if (folderUrl && nombreCompleto) {
        const copia = await copiarDocumentosLeadAConductor(nombreCompleto, folderUrl, existingUrl)
        if (copia.folderUrl) {
          carpetaResuelta = true
          if (copia.folderUrl !== existingUrl) {
            await supabase.from('conductores').update({ url_documentacion: copia.folderUrl }).eq('id', conductorId)
          }
          if (!copia.success) avisoCarpeta = copia.error || 'No se pudieron copiar todos los documentos.'
        } else if (!copia.omitido) {
          avisoCarpeta = `No se pudieron copiar los documentos de Sellium Docs a la carpeta del conductor: ${copia.error || 'error desconocido'}`
        }
      }
      if (!carpetaResuelta) {
        // Buscar o crear carpeta en Drive (sin carpeta de Sellium: como siempre)
        if (!folderUrl && nombreCompleto) {
          const driveResult = await createLeadDriveFolder(lead.id, nombreCompleto)
          if (driveResult.success && driveResult.folderUrl) {
            folderUrl = driveResult.folderUrl
            await supabase.from('leads').update({ url_folder: folderUrl }).eq('id', lead.id)
          }
        }
        // Solo guardar URL si el conductor no tiene una
        if (folderUrl && !existingUrl) {
          await supabase.from('conductores').update({ url_documentacion: folderUrl }).eq('id', conductorId)
        }
      }
    }

    // Insertar categorías de licencia (sin duplicar). La categoría actual del lead (B1 / D1 /
    // Otros); los leads anteriores a 2026-11 que no la tienen usan las del histórico.
    const descripcionesCategorias = lead.categoria_licencia
      ? codigosCategoriaParaConductor(lead.categoria_licencia, lead.categoria_licencia_otra, categoriasLicencia.map(c => c.codigo))
        .map(codigo => categoriasLicencia.find(c => c.codigo === codigo)?.descripcion)
        .filter((d): d is string => !!d)
      : lead.categorias_licencia || []
    if (conductorId && descripcionesCategorias.length && categoriasLicencia.length > 0) {
      // Obtener categorias que ya tiene el conductor
      const { data: categoriasExistentes } = await (supabase as any)
        .from('conductores_licencias_categorias')
        .select('licencia_categoria_id')
        .eq('conductor_id', conductorId)
      const idsExistentes = new Set((categoriasExistentes || []).map((c: { licencia_categoria_id: string }) => c.licencia_categoria_id))

      const categoriasRelacion: Array<{ conductor_id: string; licencia_categoria_id: string }> = []
      for (const desc of descripcionesCategorias) {
        const cat = categoriasLicencia.find(c => c.descripcion === desc)
        if (cat && !idsExistentes.has(cat.id)) {
          categoriasRelacion.push({ conductor_id: conductorId, licencia_categoria_id: cat.id })
        }
      }
      if (categoriasRelacion.length > 0) {
        await (supabase as any).from('conductores_licencias_categorias').insert(categoriasRelacion)
      }
    }

    await supabase.from('leads').update(
      esFusion
        ? {
          // Ya era conductor: no es una conversión de marketing (sin fecha_convertido)
          proceso: reactivado ? PROCESO_REINGRESO : PROCESO_YA_ERA_CONDUCTOR,
          estado_de_lead: reactivado ? PROCESO_REINGRESO : 'Conductor',
          usuario: usuario || 'Sistema',
          convertido_desde: origen,
        }
        : {
          proceso: 'Convertido',
          estado_de_lead: 'Conductor',
          fecha_convertido: new Date().toLocaleString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' }).replace(' ', 'T'),
          usuario: usuario || 'Sistema',
          convertido_desde: origen,
        },
    ).eq('id', lead.id)

  // Traza del BCRA con el que entra (alta o reingreso). Si ya era conductor activo no
  // es un ingreso y no se registra.
  let trazaBcraGuardada = true
  if (conductorId && (!esFusion || reactivado)) {
    trazaBcraGuardada = await registrarIngresoBcra({
      conductorId,
      leadId: lead.id,
      sedeId: (conductorExistente?.sede_id as string | null | undefined) || lead.sede_id || sedeFallbackId || null,
      tipo: esFusion ? 'reingreso' : 'alta',
      excepcion: params.excepcionBcra ?? null,
    })
  }

  return { conductorId, esFusion, reactivado, avisoCarpeta, trazaBcraGuardada }
}
