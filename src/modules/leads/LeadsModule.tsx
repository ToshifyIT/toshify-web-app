// src/modules/leads/LeadsModule.tsx
import { useState, useEffect, useMemo, useCallback, useRef, useLayoutEffect } from 'react'
import { fechaISOART, hoyART } from '../../utils/fechaArgentina'
import { traerTodasLasPaginas } from '../../utils/paginacionSupabase'
import { inferZona } from '../../utils/zonaUtils'
import { normalizarCelularAR, validarCelularAR } from '../../utils/validacionesCampos'
import {
  buscarConductorExistente,
  convertirLeadAConductor,
  validarCamposConversion,
} from './conversionLeadAConductor'
import { avisarTrazaBcra, pedirExcepcionBcra } from './ingresoBcra'
import type { ExcepcionBcra } from './ingresoBcra'
import { inferirSedeDeLead, normalizarTexto } from '../../utils/sedeMatch'
import { createPortal } from 'react-dom'
import {
  Eye, Edit2, Trash2, Users, UserPlus, Link2,
  AlertTriangle, X, Download, Upload, FolderOpen, Car, Bell, PhoneCall, IdCard, UserCheck,
  Handshake, CalendarCheck, MessageCircle, Truck,
  MapPin, CreditCard, Calculator, ShieldCheck, FileClock, FileCheck,
} from 'lucide-react'
import { ActionsMenu } from '../../components/ui/ActionsMenu'
import { supabase } from '../../lib/supabase'
import { FILTRO_SIN_INTERNOS } from '../../utils/conductorUtils'
import { usePermissions } from '../../contexts/PermissionsContext'
import { useAuth } from '../../contexts/AuthContext'
import { useSede } from '../../contexts/SedeContext'
import { useConductoresEmbajador } from '../../hooks/useConductoresEmbajador'
import { Alerta } from '../../components/ui/alertas'
import { ESTADO_DESCARTADO, lineaDescarte, pedirMotivoDescarte } from './motivoDescarte'
import { ComparacionSemana, useFotoSemanaAnterior } from '../../components/ui/ComparacionSemana'
import { showError, showInfo, showSuccess, showWarning } from '../../utils/toast'
import type { Lead, LeadFormData } from '../../types/leads.types'
import { type ColumnDef } from '@tanstack/react-table'
import { DataTable } from '../../components/ui/DataTable'
import { LoadingOverlay } from '../../components/ui/LoadingOverlay'
import { ExcelColumnFilter } from '../../components/ui/DataTable/ExcelColumnFilter'
import { ExcelDateRangeFilter } from '../../components/ui/DataTable/ExcelDateRangeFilter'
import './LeadsModule.css'
import { LeadWizard } from './components/LeadWizard'
import { LeadDetailView } from './components/LeadDetailView'
import { clasificarMotivoDesinteres } from './leadMotivos'
import { esGuiaActivo, GUIAS_ACTIVOS, homologarGuia } from './guias'
import { ESTADO_GESTION_FLOTA, ESTADO_LISTO_EMPAREJAR, ESTADOS_LEAD_FILTRO, ESTADOS_SIN_PAREJA } from './leadEstados'
import { LABELS_CUENTA_APP } from './cuentasApps'
import { CalculadoraNetoModal } from './components/CalculadoraNetoModal'
import { precargarDatosCalculadora } from './calculadoraNeto'
import { situacionBcra } from './bcraSituaciones'
import { InfoSituacionesBcra } from './components/InfoSituacionesBcra'
import { ChatLeadModal } from './components/ChatLeadModal'
import { nombresDelLead } from './nombreLead'
import { FUENTE_SELLIUM, FUENTE_SELLIUM_ANTERIOR, MARCA_RECONTACTO_SELLIUM, esFormatoSellium, leerLibroExcel } from './cargaMasivaSellium'
import { procesarCargaSellium } from './procesarCargaSellium'
import { cambioDatosBcra, pedirConsultaBcra } from './bcraConsultaService'
import type { ConductorSinCompanero, LeadCercaHtml, ParejaLead, ProgramacionesActivas } from './parejasLeads'
import { cargarLeadsCercaPorCalle, cargarParejasCalle, procesarLeadsNuevos } from './rutasLeadsService'
import type { ParejasCalle } from './rutasLeadsService'
import {
  activarPaginacionOpciones, cargarConductoresSinCompanero, cargarProgramacionesActivas, detallePareja, escaparHtml, htmlOpcionesPareja,
  mejorPareja,
  sinTurnosTomados, textoProgramacion,
} from './parejasLeads'
import { GOOGLE_MAPS_SCRIPT_URL } from '../../lib/googleMaps'
import { categoriaDesdeTexto, d1DesdeCategoria, estadoLicencia, licenciaSiNo, normalizarLicenciaAlGuardar } from './licenciaLead'
import { StatsGrid } from '../../components/ui/StatsGrid'
import { LicenciaBadge } from '../../components/ui/LicenciaBadge'
import { TurnoBadge } from '../../components/ui/TurnoBadge'
import { formatNumero } from '../../utils/format'
import { formatFecha, formatFechaHora, formatHora } from '../../utils/format'

// La calculadora de neto queda solo para uso interno en local (24/11/2026): en
// app.toshify.com.ar no se ve el botón ni se precargan sus datos. El código queda.
const CALCULADORA_VISIBLE =
  typeof window !== 'undefined' &&
  ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)

// =====================================================
// GOOGLE MAPS GEOCODING
// =====================================================

// Google Maps se carga via loadGoogleMapsAPI() — usa la URL canónica de
// src/lib/googleMaps.ts para no chocar con el useJsApiLoader de otros módulos.

function loadGoogleMapsAPI(): Promise<void> {
  return new Promise((resolve, reject) => {
    // Con loading=async, google.maps.Map NO está disponible inmediatamente
    // después del onload del script — hay que importar las libs explícitamente
    // vía google.maps.importLibrary(...). Esta función espera a que estén listas.
    const ensureMapLib = async () => {
      const g = (window as any).google
      // Path síncrono: la clase Map ya está disponible (loader viejo, o lib ya importada)
      if (g?.maps?.Map) {
        resolve()
        return
      }
      // Path async (URL con loading=async): importar las libs que usa el módulo
      if (g?.maps?.importLibrary) {
        try {
          await Promise.all([
            g.maps.importLibrary('maps'),
            g.maps.importLibrary('places'),
            g.maps.importLibrary('geocoding'),
          ])
          resolve()
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)))
        }
        return
      }
      // El script aún cargando — reintentar en 50ms
      setTimeout(ensureMapLib, 50)
    }

    if ((window as any).google?.maps) {
      ensureMapLib()
      return
    }
    const existingScript = document.querySelector('script[src*="maps.googleapis.com"]')
    if (existingScript) {
      existingScript.addEventListener('load', () => ensureMapLib())
      return
    }
    const script = document.createElement('script')
    script.src = GOOGLE_MAPS_SCRIPT_URL
    script.async = true
    script.onload = () => ensureMapLib()
    script.onerror = () => reject(new Error('Error cargando Google Maps'))
    document.head.appendChild(script)
  })
}

// Normaliza el texto crudo de la dirección (viene de Intercom, suele estar mal
// formado: "Croacia 1074.jose c paz. Bs.as"). El geocoder no parsea ese texto y
// cae al centroide de la localidad; normalizándolo resuelve la calle correcta.
function normalizarDireccion(direccion: string): string {
  let d = ` ${direccion.trim()} `
  // Abreviaturas frecuentes PRIMERO (antes de tocar los puntos, si no "Bs.as" se parte)
  d = d.replace(/\bBs\.?\s*as\.?\b/gi, 'Buenos Aires')
  d = d.replace(/\bpcia\.?\b/gi, 'Provincia')
  d = d.replace(/\bprov\.?\b/gi, 'Provincia')
  d = d.replace(/\bcaba\b/gi, 'CABA')
  // Punto pegado entre dos caracteres alfanuméricos -> ", " (separa "1074.jose")
  d = d.replace(/([0-9A-Za-zÁÉÍÓÚáéíóúÑñ])\.(?=[0-9A-Za-zÁÉÍÓÚáéíóúÑñ])/g, '$1, ')
  // Puntos sueltos restantes -> coma
  d = d.replace(/\s*\.\s*/g, ', ')
  // Colapsar comas y espacios repetidos
  d = d.replace(/\s+/g, ' ').replace(/\s*,\s*/g, ', ').replace(/(,\s*)+/g, ', ')
  d = d.trim().replace(/^,\s*/, '').replace(/,\s*$/, '')
  if (!/argentina/i.test(d)) d = `${d}, Argentina`
  return d
}

// Fallback: Places findPlaceFromQuery, el mismo motor tolerante que usa la web de
// Google Maps. Se usa cuando el geocoder devuelve un resultado aproximado.
function buscarEnPlaces(query: string): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    const g = (window as any).google
    if (!g?.maps?.places?.PlacesService) { resolve(null); return }
    try {
      const service = new g.maps.places.PlacesService(document.createElement('div'))
      service.findPlaceFromQuery(
        { query, fields: ['geometry'] },
        (results: any, status: string) => {
          if (status === g.maps.places.PlacesServiceStatus.OK && results && results[0]?.geometry?.location) {
            const loc = results[0].geometry.location
            resolve({ lat: loc.lat(), lng: loc.lng() })
          } else {
            resolve(null)
          }
        }
      )
    } catch {
      resolve(null)
    }
  })
}

// resultado del geocoder:
//  - coords presentes -> encontrado (estado 'ok' | 'aproximado')
//  - coords null + sinResultado true  -> Google devolvió ZERO_RESULTS (permanente)
//  - coords null + sinResultado false -> error transitorio (cuota, red): NO marcar permanente
type GeocodeResultado =
  | { lat: number; lng: number; estado: string; pais: string | null; ciudad: string | null }
  | { lat: null; lng: null; estado: null; sinResultado: boolean; pais: null; ciudad: null }

/**
 * Corte del backfill de pais/ciudad.
 *
 * Un lead ya geocodificado se vuelve a geocodificar UNA sola vez para
 * completarle pais y ciudad: solo si su ultimo geocoding es anterior a esta
 * fecha. Sin este corte, un lead que Google resuelve pero para el que no
 * devuelve pais se reintentaria en cada carga para siempre.
 *
 * Es una marca de agua fija: no se mueve salvo que haya que forzar otra
 * pasada sobre todos los leads.
 */
const CORTE_BACKFILL_UBICACION = '2026-10-02T00:00:00.000Z'

/**
 * Pais y ciudad del `address_components` que devuelve el geocoder.
 *
 * Google ya separa estos datos y hasta ahora se descartaban, obligando al mapa
 * a parsear el texto de la direccion (que en leads esta escrito a mano y casi
 * nunca trae el pais). Leerlos de aca no cuesta ninguna llamada extra.
 *
 * Que se toma como "ciudad":
 *  - CABA: Google pone `administrative_area_level_1` =
 *    "Ciudad Autonoma de Buenos Aires" y `locality` = "Buenos Aires". Se usa el
 *    primero para que coincida con la etiqueta del mapa y la misma ciudad no
 *    quede partida en dos nombres distintos en el filtro.
 *  - Resto: `locality` (la localidad) y, si no vino, el partido
 *    (`administrative_area_level_2`), que es el nivel con el que se habla en
 *    provincia de Buenos Aires.
 */
function ubicacionDeComponentes(
  componentes: any[] | undefined
): { pais: string | null; ciudad: string | null } {
  if (!Array.isArray(componentes)) return { pais: null, ciudad: null }
  const porTipo = (tipo: string) =>
    componentes.find((c: any) => Array.isArray(c?.types) && c.types.includes(tipo))?.long_name || null

  const pais = porTipo('country')
  const admin1 = porTipo('administrative_area_level_1')
  const sinAcentos = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

  if (admin1 && sinAcentos(admin1).includes('autonoma de buenos aires')) {
    return { pais, ciudad: 'Ciudad Autónoma de Buenos Aires' }
  }
  return { pais, ciudad: porTipo('locality') || porTipo('administrative_area_level_2') }
}

function geocodificarConGeocoder(direccion: string): Promise<{ status: string; lat: number | null; lng: number | null; preciso: boolean; pais: string | null; ciudad: string | null }> {
  return new Promise((resolve) => {
    const geocoder = new (window as any).google.maps.Geocoder()
    geocoder.geocode(
      { address: direccion, region: 'ar' },
      (results: any, status: string) => {
        if (status === 'OK' && results && results[0]) {
          const r = results[0]
          const location = r.geometry.location
          const locType: string = r.geometry?.location_type || ''
          const preciso = (locType === 'ROOFTOP' || locType === 'RANGE_INTERPOLATED') && !r.partial_match
          const { pais, ciudad } = ubicacionDeComponentes(r.address_components)
          resolve({ status, lat: location.lat(), lng: location.lng(), preciso, pais, ciudad })
        } else {
          resolve({ status, lat: null, lng: null, preciso: false, pais: null, ciudad: null })
        }
      }
    )
  })
}

async function geocodificarDireccion(direccion: string): Promise<GeocodeResultado> {
  const normalizada = normalizarDireccion(direccion)

  // 1) Geocoder con el texto normalizado (mejor precisión de altura)
  const geo = await geocodificarConGeocoder(normalizada)
  if (geo.lat != null && geo.lng != null && geo.preciso) {
    return { lat: geo.lat, lng: geo.lng, estado: 'ok', pais: geo.pais, ciudad: geo.ciudad }
  }

  // 2) Fallback a Places cuando el geocoder no ubicó la calle (aproximado o ZERO_RESULTS)
  //    Places se pide solo con `geometry`, asi que no trae componentes: si el
  //    geocoder alcanzo a resolver pais/ciudad se conservan esos.
  const place = await buscarEnPlaces(normalizada)
  if (place) {
    return { lat: place.lat, lng: place.lng, estado: 'aproximado', pais: geo.pais, ciudad: geo.ciudad }
  }

  // 3) Sin Places: si el geocoder al menos dio un punto aproximado, lo usamos
  if (geo.lat != null && geo.lng != null) {
    return { lat: geo.lat, lng: geo.lng, estado: 'aproximado', pais: geo.pais, ciudad: geo.ciudad }
  }

  // 4) Nada. Solo ZERO_RESULTS es permanente; el resto se reintenta.
  return { lat: null, lng: null, estado: null, sinResultado: geo.status === 'ZERO_RESULTS', pais: null, ciudad: null }
}

// =====================================================
// ZONA PELIGROSA – Ray casting algorithm
// =====================================================

interface ZonaRestringida {
  id: string
  nombre: string
  poligono: { lat: number; lng: number }[]
}

function isPointInPolygon(point: { lat: number; lng: number }, polygon: { lat: number; lng: number }[]): boolean {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].lat, yi = polygon[i].lng
    const xj = polygon[j].lat, yj = polygon[j].lng
    const intersect = ((yi > point.lng) !== (yj > point.lng)) &&
      (point.lat < (xj - xi) * (point.lng - yi) / (yj - yi) + xi)
    if (intersect) inside = !inside
  }
  return inside
}

// =====================================================
// HELPERS
// =====================================================

/** Normaliza el valor de turno a Diurno/Nocturno/A Cargo/Sin Pref. o '-' (Indiferente se homologó a Sin Pref., 2026-10-22) */
const TURNO_SIN_PREF = 'Sin Pref.'
const TURNO_A_CARGO = 'A Cargo'

function normalizarTurno(turno: string | null | undefined): string {
  const t = (turno || '').toLowerCase().trim()
  if (!t) return '-'
  if (t.includes('diurno') || t === 'dia' || t === 'day') return 'Diurno'
  if (t.includes('nocturno') || t.includes('noche') || t === 'night') return 'Nocturno'
  if (t.includes('cargo')) return TURNO_A_CARGO
  if (t.includes('indiferente') || t.includes('any') || t.includes('ambos') || t.includes('cualquier') || t.includes('sin pref')) return TURNO_SIN_PREF
  return turno || '-'
}

/** Turnos normalizados que se muestran con el TurnoBadge sobrio (el resto, como texto) */
const TURNOS_BADGE = new Set(['Diurno', 'Nocturno', TURNO_A_CARGO, TURNO_SIN_PREF])
function turnoParaBadge(turno: string): string {
  return turno === TURNO_A_CARGO ? 'a_cargo' : turno
}

/**
 * Normaliza un número de teléfono argentino al formato +549XXXXXXXXXX (13 dígitos total).
 * Formato final: +54 9 [código área sin 0] [número sin 15]
 * Ejemplos:
 *   02944140422   -> +5492944140422  (0 removido)
 *   02944-15-140422 -> +5492944140422 (0 y 15 removidos)
 *   1155551234    -> +5491155551234
 *   +54 9 11 5555 1234 -> +5491155551234
 */
// Detecta si un lead tiene una observación de "se está intentando comunicar
// nuevamente" (recontacto). Hoy vive como texto libre dentro de `observaciones`,
// que puede acumular varias entradas con fecha, por eso se busca por subcadena.
// También cuenta el lead que volvió por Sellium desde otra fuente: la carga masiva le
// deja la marca "Recontacto Sellium" (ver MARCA_RECONTACTO_SELLIUM, 2026-10-22).
const ALERTA_RECONTACTO_TEXTO = 'intentando comunicar'
function tieneAlertaRecontacto(observaciones?: string | null): boolean {
  if (!observaciones) return false
  const o = observaciones.toLowerCase()
  return o.includes(ALERTA_RECONTACTO_TEXTO) || o.includes(MARCA_RECONTACTO_SELLIUM.toLowerCase())
}

/** Lead que llegó por un archivo de Sellium (carga masiva formato Sellium). */
function esFuenteSellium(l: Lead): boolean {
  const fuente = (l.fuente_de_lead || '').trim().toLowerCase()
  return fuente === FUENTE_SELLIUM.toLowerCase() || fuente === FUENTE_SELLIUM_ANTERIOR.toLowerCase()
}

/* ---------- Leads que ya fueron conductores ---------- */

interface ConductorPrevio {
  id: string
  nombres: string | null
  apellidos: string | null
  numero_dni: string | null
  telefono_contacto: string | null
  estado_id: string | null
  fecha_terminacion: string | null
  motivo_baja: string | null
}

interface CoincidenciaConductor {
  conductor: ConductorPrevio
  /** Por qué dato coincidió (DNI y teléfono son seguros; el nombre conviene verificarlo) */
  por: 'DNI' | 'teléfono' | 'nombre'
  /** Estado del conductor (ACTIVO, BAJA, ...) */
  estado: string
  activo: boolean
}

const soloDigitosLead = (s: string | null | undefined) => String(s ?? '').replace(/\D/g, '')
/** Últimos 10 dígitos: igual con o sin +54 9 / 0 / 15 */
const claveTelefono = (s: string | null | undefined) => {
  const d = soloDigitosLead(s)
  return d.length >= 8 ? d.slice(-10) : ''
}
/** Nombre sin acentos, en mayúsculas y con las palabras ordenadas (para nombre/apellido invertidos) */
const claveNombre = (s: string | null | undefined) => {
  const palabras = String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
    .replace(/[^A-ZÑ ]/g, ' ').split(' ').filter(w => w.length > 1)
  return palabras.length >= 2 ? [...new Set(palabras)].sort().join(' ') : ''
}

/** Tarjeta "Contactado Sellium": leads de fuente Sellium + los que tienen ese estado. */
function esContactadoSellium(l: Lead): boolean {
  return l.estado_de_lead === 'Contactado Sellium' || esFuenteSellium(l)
}

/** Rango por defecto del filtro de creación: hoy y el mismo día del mes anterior
 *  (si ese día no existe, el último día de ese mes). Fechas 'YYYY-MM-DD' en ART. */
function rangoUltimoMesART(): { desde: string; hasta: string } {
  const hasta = fechaISOART(new Date().toISOString()) as string
  const [anio, mes, dia] = hasta.split('-').map(Number)
  const anioDesde = mes === 1 ? anio - 1 : anio
  const mesDesde = mes === 1 ? 12 : mes - 1
  const ultimoDiaMes = new Date(Date.UTC(anioDesde, mesDesde, 0)).getUTCDate()
  const diaDesde = Math.min(dia, ultimoDiaMes)
  const desde = `${anioDesde}-${String(mesDesde).padStart(2, '0')}-${String(diaDesde).padStart(2, '0')}`
  return { desde, hasta }
}

/** Clave del rango de creación que se descargó (para el caché). Sin rango = todo el histórico. */
function claveRango(desde: string | null, hasta: string | null): string {
  return `${desde || ''}|${hasta || ''}`
}

/** «2026-12-04» (día ART) → inicio de ese día en ART, como timestamp para filtrar created_at. */
function inicioDiaART(dia: string): string {
  return `${dia}T00:00:00-03:00`
}

/** «2026-12-04» → «2026-12-05». */
function diaSiguiente(dia: string): string {
  const [a, m, d] = dia.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, d + 1)).toISOString().slice(0, 10)
}

/** Tarjeta "Aptos": solo los que pasaron la inducción (entrevista). */
function esAptoInduccion(l: Lead): boolean {
  return l.estado_de_lead === 'Apto Inducción' || l.estado_de_lead === 'Apto Induccion'
}

/** Tarjeta "Intercom": todo lo que no es Damaro ni Sellium. */
function esFuenteIntercom(l: Lead): boolean {
  return (l.fuente_de_lead || '').toLowerCase() !== 'damaro' && !esFuenteSellium(l)
}


function formatPhoneAR(raw: unknown): string | null {
  if (raw == null) return null
  let digits = String(raw).replace(/[^\d]/g, '')
  if (!digits || digits.length < 6) return String(raw).trim() || null

  // Si empieza con 54, quitarlo para normalizar
  if (digits.startsWith('54')) {
    digits = digits.slice(2)
  }

  // Quitar 9 del inicio (marcador de celular en formato internacional)
  if (digits.startsWith('9') && digits.length >= 11) {
    digits = digits.slice(1)
  }

  // Quitar 0 del código de área (011, 0351, 02944, etc.)
  if (digits.startsWith('0')) {
    digits = digits.slice(1)
  }

  // Detectar y quitar el 15 intercalado (código de área + 15 + número)
  // Códigos de área de 2 dígitos: 11
  // Códigos de área de 3 dígitos: 2xx, 3xx (ej: 351, 261, 299)
  // Códigos de área de 4 dígitos: 2xxx, 3xxx (ej: 2944, 3541)
  // Después del código de área, si hay un 15, se quita
  if (digits.length >= 12) {
    // Probar con código de área de 4 dígitos (ej: 2944-15-XXXXXX)
    if (/^[23]\d{3}15\d+/.test(digits)) {
      digits = digits.slice(0, 4) + digits.slice(6)
    }
    // Probar con código de área de 3 dígitos (ej: 351-15-XXXXXXX)
    else if (/^[23]\d{2}15\d+/.test(digits)) {
      digits = digits.slice(0, 3) + digits.slice(5)
    }
    // Probar con código de área de 2 dígitos (ej: 11-15-XXXXXXXX)
    else if (/^11\s*15\d+/.test(digits)) {
      digits = '11' + digits.slice(4)
    }
  }

  // El número nacional debe tener 10 dígitos (código área + número)
  // Si tiene más, puede ser que el 15 no se haya detectado, truncar no es seguro
  // Si tiene menos de 10, dejarlo tal cual

  return `+549${digits}`
}

/**
 * Columnas que trae la lista: las que usan la tabla, sus filtros, el buscador, las
 * tarjetas, el cálculo de estado, las parejas y las zonas. La tabla `leads` tiene más
 * de 120 columnas y traerlas todas para más de 10.000 leads eran ~35 MB; el resto se
 * pide recién al abrir un lead (detalle, edición, conversión) o al exportar.
 * Si una columna nueva se muestra o filtra en la tabla, hay que sumarla acá.
 */
/** Grupo de la categoría de licencia para filtrar y ordenar la columna Categoría. */
function grupoCategoriaLicencia(categoria?: string | null): string {
  return categoria === 'B1' || categoria === 'D1' || categoria === 'Otros' ? categoria : 'Sin dato'
}
const OPCIONES_CATEGORIA_LIC = ['B1', 'D1', 'Otros', 'Sin dato']
/** Zona como se muestra: siempre en mayúsculas («Norte» y «NORTE» son la misma) */
function zonaVisible(zona: string | null | undefined): string {
  return (zona || '').trim().toUpperCase()
}

// Opciones del desplegable de Categoría en la lista (valores de categoria_licencia)
const OPCIONES_CATEGORIA_INLINE = [
  { val: 'B1', label: 'B1', dot: '#2563eb' },
  { val: 'D1', label: 'D1', dot: '#16a34a' },
  { val: 'Otros', label: 'Otros…', dot: '#9ca3af' },
]

const COLUMNAS_LISTA = [
  'id', 'created_at', 'updated_at', 'sede', 'sede_id',
  'nombre_completo', 'nombre_completo_2', 'dni', 'cuit', 'edad', 'fecha_de_nacimiento', 'email', 'phone',
  'direccion', 'direccion_ciudad', 'direccion_pais', 'zona', 'latitud', 'longitud',
  'direccion_geocode_estado', 'direccion_geocode_fecha',
  'licencia', 'categoria_licencia', 'categoria_licencia_otra', 'turno', 'cuenta_cabify', 'cuenta_didi', 'cochera', 'experiencia_previa', 'experiencia_manejo',
  'disponibilidad', 'proceso', 'entrevista_ia', 'estado_de_lead', 'estado_manual_at', 'fase_de_preguntas',
  'causal_de_cierre', 'motivo_descarte', 'entrevistador_asignado', 'observaciones', 'referido', 'embajador_id', 'ayuda_entrevista',
  'url_folder', 'fuente_de_lead', 'companero', 'patente',
  // tipo: lo usa calcularEstadoLead ('auto' → Auto del pueblo, 'flota' → Gestión flota)
  'tipo',
  'bcra_nivel', 'bcra_nivel_motivo', 'bcra_error', 'bcra_consultado_at', 'bcra_situacion',
].join(', ')

/** Grupo BCRA del lead para la columna y su filtro (ver server-bcra.js y Parámetros > Riesgo BCRA). */
const OPCIONES_BCRA = ['Verde', 'Amarillo', 'Rojo', 'Sin validar', 'Pendiente', 'Sin CUIT ni DNI']
const COLOR_BCRA: Record<string, string> = {
  Verde: 'var(--color-success)',
  Amarillo: 'var(--color-warning)',
  Rojo: 'var(--color-danger)',
  'Sin validar': 'var(--color-warning)',
}
function grupoBcra(l: Lead): string {
  if (l.bcra_consultado_at) {
    if (l.bcra_error) return 'Sin validar'
    if (l.bcra_nivel === 'verde') return 'Verde'
    if (l.bcra_nivel === 'amarillo') return 'Amarillo'
    if (l.bcra_nivel === 'rojo') return 'Rojo'
  }
  return l.cuit || l.dni ? 'Pendiente' : 'Sin CUIT ni DNI'
}

/** El lead con todas sus columnas (la lista trae solo COLUMNAS_LISTA). */
async function leadCompleto(lead: Lead): Promise<Lead> {
  const { data, error } = await supabase.from('leads').select('*').eq('id', lead.id).maybeSingle()
  if (error) throw error
  return (data as Lead | null) ?? lead
}

/** Varios leads con todas sus columnas, en tandas (para exportar). */
async function leadsCompletos(ids: string[]): Promise<Map<string, Lead>> {
  const out = new Map<string, Lead>()
  const TANDA = 200
  const tandas: string[][] = []
  for (let i = 0; i < ids.length; i += TANDA) tandas.push(ids.slice(i, i + TANDA))
  // De a 4 pedidos a la vez
  for (let i = 0; i < tandas.length; i += 4) {
    const respuestas = await Promise.all(tandas.slice(i, i + 4).map(t => supabase.from('leads').select('*').in('id', t)))
    for (const r of respuestas) {
      if (r.error) throw r.error
      for (const l of (r.data || []) as Lead[]) out.set(l.id, l)
    }
  }
  return out
}

function leadToFormData(lead: Lead): LeadFormData {
  return {
    url_folder: lead.url_folder || '',
    nombre_completo: lead.nombre_completo || '',
    // Si el lead no tiene nombres/apellidos por separado, se precargan separando el nombre completo
    primer_nombre: nombresDelLead(lead).nombres,
    apellido: nombresDelLead(lead).apellidos,
    email: lead.email || '',
    phone: lead.phone || '',
    // Solo si la columna existe (sql/telefono_secundario.sql): si no, no se manda al guardar
    ...('telefono_secundario' in lead ? { telefono_secundario: lead.telefono_secundario || '' } : {}),
    dni: lead.dni || '',
    cuit: lead.cuit || '',
    edad: lead.edad ?? undefined,
    fecha_de_nacimiento: lead.fecha_de_nacimiento || '',
    estado_civil: lead.estado_civil || '',
    nacionalidad: lead.nacionalidad || '',
    proceso: lead.proceso || '',
    entrevista_ia: lead.entrevista_ia || '',
    induccion: lead.induccion || '',
    disponibilidad: lead.disponibilidad || '',
    estado_de_lead: lead.estado_de_lead || '',
    direccion: lead.direccion || '',
    direccion_complementaria: lead.direccion_complementaria || '',
    zona: lead.zona || '',
    sede: lead.sede || '',
    sede_id: lead.sede_id || '',
    latitud: lead.latitud ?? undefined,
    longitud: lead.longitud ?? undefined,
    estado_direccion: lead.estado_direccion || '',
    clasificacion_domicilio: lead.clasificacion_domicilio || '',
    licencia: licenciaSiNo(lead.licencia),
    vencimiento_licencia: lead.vencimiento_licencia || '',
    numero_licencia: lead.numero_licencia || '',
    categorias_licencia: lead.categorias_licencia || [],
    categoria_licencia: lead.categoria_licencia || '',
    categoria_licencia_otra: lead.categoria_licencia_otra || '',
    fecha_categoria_licencia: lead.fecha_categoria_licencia || '',
    fecha_licencia_b1: lead.fecha_licencia_b1 || '',
    fecha_licencia_d1: lead.fecha_licencia_d1 || '',
    estado_licencia: lead.estado_licencia || '',
    tipo_licencia: lead.tipo_licencia || '',
    rnr: lead.rnr || '',
    fecha_rnr: lead.fecha_rnr || '',
    dni_archivo: lead.dni_archivo || '',
    d1: lead.d1 || '',
    certificado_direccion: lead.certificado_direccion || '',
    turno: lead.turno || '',
    cuenta_cabify: lead.cuenta_cabify || '',
    cuenta_didi: lead.cuenta_didi || '',
    cochera: lead.cochera || '',
    rueda: lead.rueda || '',
    monotributo: lead.monotributo || '',
    motivo_sin_monotributo: lead.motivo_sin_monotributo || '',
    bcra: lead.bcra || '',
    experiencia_previa: lead.experiencia_previa || '',
    cbu: lead.cbu || '',
    fecha_de_inicio: lead.fecha_de_inicio || '',
    mail_de_respaldo: lead.mail_de_respaldo || '',
    agente_asignado: lead.agente_asignado || '',
    entrevistador_asignado: lead.entrevistador_asignado || '',
    datos_de_emergencia: lead.datos_de_emergencia || '',
    telefono_emergencia: lead.telefono_emergencia || '',
    parentesco_emergencia: lead.parentesco_emergencia || '',
    direccion_emergencia: lead.direccion_emergencia || '',
    verificacion_emergencia: lead.verificacion_emergencia ?? false,
    observaciones: lead.observaciones || '',
    fuente_de_lead: lead.fuente_de_lead || '',
    codigo_referido: lead.codigo_referido || '',
    referido: lead.referido ?? null,
    embajador_id: lead.embajador_id || '',
  }
}

/**
 * Ubicacion al guardar el formulario (regla 2026-10-05: latitud/longitud es la
 * unica ubicacion oficial y se resuelve en el momento del guardado).
 *
 * - Pin nuevo o movido en el mapa del formulario -> se guarda ese punto como
 *   ubicacion 'manual' (lo eligio el operador; el recalculo en lote lo respeta).
 * - Direccion cambiada sin pin nuevo (Google no la ubico en el formulario) ->
 *   se vacia el punto viejo y se pide recalcular desde el texto al terminar.
 * - Direccion borrada -> se vacia la ubicacion.
 *
 * Muta `fields` y devuelve true si hay que geocodificar despues de guardar.
 */
function aplicarReglaUbicacion(fields: Record<string, unknown>, original: Lead | null): boolean {
  const norm = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const dirNueva = norm(fields.direccion)
  const cambioDireccion = dirNueva !== norm(original?.direccion)
  const latNueva = num(fields.latitud)
  const lngNueva = num(fields.longitud)
  const cambioPin = latNueva !== num(original?.latitud) || lngNueva !== num(original?.longitud)
  const ahora = new Date().toISOString()
  const limpiar = () => Object.assign(fields, {
    latitud: null, longitud: null,
    direccion_geocode_estado: null, direccion_geocode_fecha: null,
    direccion_pais: null, direccion_ciudad: null,
  })

  if (!dirNueva) {
    if (cambioDireccion) limpiar()
    return false
  }
  if (cambioPin && latNueva != null && lngNueva != null) {
    fields.direccion_geocode_estado = 'manual'
    fields.direccion_geocode_fecha = ahora
    // Pais/ciudad de la direccion anterior ya no valen.
    if (cambioDireccion) Object.assign(fields, { direccion_pais: null, direccion_ciudad: null })
    return false
  }
  if (cambioDireccion) {
    limpiar()
    return true
  }
  return false
}

// Las keys de LeadFormData ya coinciden con las columnas de la tabla.
// Esta función normaliza valores vacíos a null para evitar guardar strings
// vacíos en la DB.
function formDataToDbFields(fd: LeadFormData): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  Object.entries(fd).forEach(([k, v]) => {
    if (v === '' || v === undefined) {
      out[k] = null
    } else if (Array.isArray(v) && v.length === 0) {
      out[k] = null
    } else {
      out[k] = v
    }
  })
  return out
}

const emptyFormData: LeadFormData = {
  nombre_completo: '',
  // Lead cargado a mano: Sellium por defecto (Intercom ya no se usa)
  fuente_de_lead: FUENTE_SELLIUM,
}

function formatDate(dateStr: string | undefined | null): string {
  return formatFechaHora(dateStr)
}

// Fecha sin hora, para columnas date-only (fecha_de_nacimiento, vencimiento_licencia).
// No usa timeZone: un valor "YYYY-MM-DD" parseado con new Date() se interpreta como
// UTC y al convertirlo a AR (UTC-3) mostraria el dia anterior.
function formatDateOnly(dateStr: string | undefined | null): string {
  if (!dateStr) return ''
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr))
  if (m) return `${m[3]}/${m[2]}/${m[1]}`
  const txt = formatFecha(dateStr)
  return txt === '-' ? '' : txt
}

// Valor de filtro para columnas Si/No de texto (licencia, experiencia previa,
// cochera): "si", "Sí", "SI ", etc. -> "Si" (mismo valor que carga Sellium) y
// "no"/"NO" -> "No", para que el filtro muestre una sola opción por valor.
// Cualquier otro texto se deja tal cual (recortado); vacío -> "-".
function siNoParaFiltro(v: string | null | undefined): string {
  const t = (v || '').trim()
  if (!t) return '-'
  const n = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  if (n === 'si') return 'Si'
  if (n === 'no') return 'No'
  return t
}

// Filtro "tiene / no tiene" para columnas de texto libre (observaciones, experiencia).
function conSinDato(v: string | null | undefined): string {
  return (v || '').trim() ? 'Tiene' : 'No tiene'
}

// Booleano nullable -> etiqueta para Excel ('' cuando no hay dato).
function siNoLabel(v: boolean | null | undefined): string {
  return v === true ? 'Sí' : v === false ? 'No' : ''
}

function formatDateParts(dateStr: string | undefined | null): { date: string; time: string } {
  if (!dateStr) return { date: '-', time: '' }
  try {
    const d = new Date(dateStr)
    if (isNaN(d.getTime())) return { date: '-', time: '' }
    const date = formatFecha(dateStr)
    // 00:00:00.000 exacto en hora Argentina = fecha sin hora (la carga de Sellium solo
    // trae el día). No se muestra una hora que no existe.
    const hms = formatHora(dateStr)
    if (hms === '00:00:00' && d.getMilliseconds() === 0) return { date, time: '' }
    return { date, time: hms }
  } catch {
    return { date: '-', time: '' }
  }
}

function getDateTime(dateStr: string | undefined | null): number {
  if (!dateStr) return 0
  const time = new Date(dateStr).getTime()
  return isNaN(time) ? 0 : time
}

// Etiqueta visible del estado del lead. "No cumple edad" se muestra como "Descartado".
// Es SOLO visual: el valor real (estado_de_lead) no cambia, y los conteos/filtros
// siguen usando el estado real, no esta etiqueta.
function displayEstadoLead(estado: string | undefined | null): string {
  if (estado === 'No cumple edad') return 'Descartado'
  return estado || '-'
}

// Motivo de descarte a mostrar: solo si el lead está descartado (si volvió a otro
// estado, el motivo viejo queda guardado pero no se muestra).
function motivoDescarteVisible(l: Lead): string {
  if (l.estado_de_lead !== 'Descartado' && l.estado_de_lead !== 'No cumple edad') return ''
  return l.motivo_descarte || ''
}

// =====================================================
// LEADS MODULE
// =====================================================

// Caché en memoria a nivel módulo: sobrevive a desmontes/remontes del componente
// (p.ej. cuando el usuario navega fuera de /leads y regresa). Se invalida al cambiar
// de sede o al recargar la página. Permite mostrar datos instantáneamente y refrescar
// en background sin mostrar el overlay "Cargando leads...".
type CatalogoItem = { id: string; codigo: string; descripcion: string }
type LeadsCache = {
  sedeKey: string
  /** Rango de creación descargado (claveRango): con otro rango hay que volver a pedir. */
  rango: string
  leads: Lead[]
  categoriasLicencia: CatalogoItem[]
  estadosLicencia: CatalogoItem[]
  tiposLicencia: CatalogoItem[]
  nacionalidades: CatalogoItem[]
  estadosCiviles: CatalogoItem[]
}
let leadsCache: LeadsCache | null = null


/** Sección "Otros leads a 40 min o menos por calle" del popup de parejas. */
const MOSTRAR_LEADS_CERCA = true

/**
 * Grupo de cada tarjeta: las de un mismo grupo no se combinan (se reemplazan).
 * Sin grupo (recontacto, ya fue conductor, con pareja) se combinan con cualquiera.
 */
const GRUPO_TARJETA: Record<string, 'estado' | 'zona' | 'fuente' | 'vista'> = {
  inicio: 'estado',
  contactadoSellium: 'estado',
  aptos: 'estado',
  listoEmparejar: 'estado',
  noAptos: 'estado',
  convocatoria: 'estado',
  autoPueblo: 'estado',
  gestionFlota: 'estado',
  docsEnCurso: 'estado',
  docsCompletados: 'estado',
  zonaSegura: 'zona',
  zonaRestringida: 'zona',
  intercom: 'fuente',
  damaro: 'fuente',
  descartados: 'vista',
  todos: 'vista',
}

/** «2026-10-20» → «20/10» (con año solo si no es el actual); sin fecha, «…» */
function fechaCorta(iso: string | null): string {
  if (!iso) return '…'
  const [a, m, d] = iso.slice(0, 10).split('-')
  if (!a || !m || !d) return iso
  return a === String(new Date().getFullYear()) ? `${d}/${m}` : `${d}/${m}/${a.slice(2)}`
}

export function LeadsModule() {
  const { canCreateInMenu, canEditInMenu, canDeleteInMenu, isAdmin } = usePermissions()
  const { profile } = useAuth()
  const { sedes, sedeActual, sedeActualId, verTodas, aplicarFiltroSede } = useSede()
  // Nombre del conductor embajador para la columna Embajador
  const { nombrePorId: embajadorPorId } = useConductoresEmbajador()
  const sedeKey = verTodas ? 'all' : (sedeActualId || 'none')
  // Al entrar el filtro de creación arranca en el último mes: el caché sirve si es de ese rango
  const cacheHit = leadsCache?.sedeKey === sedeKey
    && leadsCache.rango === claveRango(rangoUltimoMesART().desde, rangoUltimoMesART().hasta)
    ? leadsCache : null
  const canCreate = canCreateInMenu('leads')
  const canEdit = canEditInMenu('leads')
  const canDelete = canDeleteInMenu('leads')
  // Recalcular coordenadas en lote: solo administradores (gasta cuota de Google).
  const esAdmin = isAdmin()

  // Zonas peligrosas
  const [zonasRestringidas, setZonasPeligrosas] = useState<ZonaRestringida[]>([])
  // Conductores a los que les falta compañero (para la etiqueta "Pareja cerca/posible")
  const [conductoresSinCompanero, setConductoresSinCompanero] = useState<ConductorSinCompanero[]>([])
  // Programaciones pendientes: leads ya programados y turnos que ya no hay que ofrecer
  const [programaciones, setProgramaciones] = useState<ProgramacionesActivas | null>(null)
  // Recorridos por calle de los leads nuevos ya procesados (parejas_lead)
  const [parejasCalle, setParejasCalle] = useState<ParejasCalle | null>(null)

  // State principal — hidratar desde caché module-level si está disponible para la sede actual
  const [leads, setLeads] = useState<Lead[]>(() => cacheHit?.leads || [])
  const [loading, setLoading] = useState(() => !cacheHit)
  const [error, setError] = useState('')
  const retryRef = useRef(false)
  const cargaRef = useRef(0)

  // Modales
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [showEditModal, setShowEditModal] = useState(false)
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [showDetailsModal, setShowDetailsModal] = useState(false)
  // Chat de WhatsApp (2Chat) del lead abierto desde la lista
  const [chatLead, setChatLead] = useState<{ id: string; nombre: string } | null>(null)
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null)
  const [formData, setFormData] = useState<LeadFormData>({ ...emptyFormData })
  const [saving, setSaving] = useState(false)
  const [editErrors, setEditErrors] = useState<Record<string, string>>({})

  // Filtros de columna
  const [nombreFilter, setNombreFilter] = useState<string[]>([])
  const [zonaFilter, setZonaFilter] = useState<string[]>([])
  /** Filtro de la columna Categoría (B1 / D1 / Otros / Sin dato). */
  const [categoriaLicFilter, setCategoriaLicFilter] = useState<string[]>([])
  const [bcraFilter, setBcraFilter] = useState<string[]>([])
  const [turnoFilter, setTurnoFilter] = useState<string[]>([])
  const [disponibilidadFilter, setDisponibilidadFilter] = useState<string[]>([])
  const [fuenteFilter, setFuenteFilter] = useState<string[]>([])
  const [estadoFilter, setEstadoFilter] = useState<string[]>([])
  const [openFilterId, setOpenFilterId] = useState<string | null>(null)
  // Rango de fecha de creación (YYYY-MM-DD, inclusivo en ambos extremos).
  // Por defecto: leads creados en el último mes (hace un mes → hoy, día ART).
  // "Limpiar todos" o quitar el chip vuelve a mostrar todo el histórico.
  const [creacionDesde, setCreacionDesde] = useState<string | null>(() => rangoUltimoMesART().desde)
  const [creacionHasta, setCreacionHasta] = useState<string | null>(() => rangoUltimoMesART().hasta)

  // Tarjetas activas (stat cards). Se pueden combinar (Y): ej. Zona Aprobada + Con pareja
  // posible. Las de un mismo grupo se reemplazan entre sí (ver GRUPO_TARJETA).
  const [activeStatCards, setActiveStatCards] = useState<string[]>([])
  const esActiva = (card: string) => activeStatCards.includes(card)
  // Filas que el DataTable deja pasar (búsqueda + filtros) SIN la tarjeta activa: base de "Ver todos" / "Descartados".
  const [leadsMetricas, setLeadsMetricas] = useState<Lead[] | null>(null)
  // Filas visibles en la tabla (búsqueda + filtros + tarjeta activa): base de las tarjetas de métricas.
  const [leadsVisibles, setLeadsVisibles] = useState<Lead[] | null>(null)

  // Modal de conciliación Lead ↔ Conductor (solo lectura)
  const [verCalculadora, setVerCalculadora] = useState(false)

  // Inline estado dropdown
  const [estadoDropdownId, setEstadoDropdownId] = useState<string | null>(null)
  const [sinoDropdownKey, setSinoDropdownKey] = useState<string | null>(null) // "leadId::field"

  // Catálogos (mismos que conductores)
  const [categoriasLicencia, setCategoriasLicencia] = useState<Array<{ id: string; codigo: string; descripcion: string }>>(() => cacheHit?.categoriasLicencia || [])
  const [estadosLicencia, setEstadosLicencia] = useState<Array<{ id: string; codigo: string; descripcion: string }>>(() => cacheHit?.estadosLicencia || [])
  const [tiposLicencia, setTiposLicencia] = useState<Array<{ id: string; codigo: string; descripcion: string }>>(() => cacheHit?.tiposLicencia || [])
  const [nacionalidades, setNacionalidades] = useState<Array<{ id: string; codigo: string; descripcion: string }>>(() => cacheHit?.nacionalidades || [])
  const [estadosCiviles, setEstadosCiviles] = useState<Array<{ id: string; codigo: string; descripcion: string }>>(() => cacheHit?.estadosCiviles || [])

  // Estados vigentes para filtros y cambio manual: catálogo único en leadEstados.ts
  // (lo comparte Distribución en mapa, así ambos muestran los mismos estados).
  const ESTADOS_FILTRO = ESTADOS_LEAD_FILTRO

  /** Pipeline de progresion de estados: indice mayor = mas avanzado.
   *  calcularEstadoLead y la carga masiva Sellium solo pueden AVANZAR, nunca retroceder.
   *  Los decimales ubican los estados que vienen del embudo de Sellium
   *  (Edad aprobada → Zona aprobada → Propuesta enviada → Acepta oferta → Video recibido). */
  const ESTADO_ORDEN: Record<string, number> = {
    'Inicio conversación': 0,
    'Contactado Sellium': 1,
    'Edad aprobada': 1.1,
    'Zona aprobada': 1.2,
    'Propuesta enviada': 1.3,
    'Acepta oferta': 1.5,
    'Video recibido': 2,
    'Pendiente - Hireflix': 2,
    'Ayuda - Hireflix': 3,
    'Apto - Hireflix': 4,
    'No Apto - Hireflix': 4,
    'Documentos enviados': 5,
    'Documentos pendientes': 5,
    'Auto del pueblo': 5,
    [ESTADO_GESTION_FLOTA]: 5,
    'No le interesa': 5,
    'No cumple edad': 5,
    'Convocatoria Inducción': 6,
    'Apto Inducción': 7,
    [ESTADO_LISTO_EMPAREJAR]: 7.5,
    'Conductor': 8,
    'Descartado': 5,
  }

  /** Calcula el estado correcto de un lead basandose en proceso y entrevista_ia.
   *  Regla: solo puede avanzar en el pipeline, nunca retroceder.
   *  Si el lead ya esta en un estado mas avanzado, lo respeta. */
  function calcularEstadoLead(lead: Lead): string {
    const proceso = (lead.proceso || '').toLowerCase()
    const entrevista = lead.entrevista_ia || ''
    const estadoActual = lead.estado_de_lead || 'Inicio conversación'
    const nivelActual = ESTADO_ORDEN[estadoActual] ?? 0

    // Conductor siempre gana (nivel 8, maximo)
    if (proceso === 'convertido' || proceso === 'conductor') return 'Conductor'

    // Leads del formulario web «Registrá tu auto» (tipo 'auto'): son dueños de auto,
    // no candidatos a conductor. Van a «Auto del pueblo», fuera del embudo de ventas.
    if ((lead.tipo || '').toLowerCase() === 'auto' && (!lead.estado_de_lead || estadoActual === 'Inicio conversación')) {
      return 'Auto del pueblo'
    }
    // Pedidos web de demo de flota (tipo 'flota'): empresas, no conductores. Fuera del embudo.
    if ((lead.tipo || '').toLowerCase() === 'flota' && (!lead.estado_de_lead || estadoActual === 'Inicio conversación')) {
      return ESTADO_GESTION_FLOTA
    }

    // Calcular estado sugerido por las reglas automaticas
    let estadoSugerido = estadoActual

    if (entrevista === 'No Apto') {
      estadoSugerido = 'No Apto - Hireflix'
    } else if (entrevista === 'Apto') {
      estadoSugerido = 'Apto - Hireflix'
    } else if (lead.ayuda_entrevista && lead.ayuda_entrevista.trim() !== '') {
      estadoSugerido = 'Ayuda - Hireflix'
    } else if (lead.fase_de_preguntas === 'Video Entrevista' && estadoActual === 'Acepta oferta') {
      estadoSugerido = 'Pendiente - Hireflix'
    } else if (estadoActual) {
      // Normalizar formatos invertidos (ej: "Hireflix - Apto" -> "Apto - Hireflix")
      const el = estadoActual.toLowerCase()
      if (el.includes('hireflix') && el.includes('no apto')) estadoSugerido = 'No Apto - Hireflix'
      else if (el.includes('hireflix') && el.includes('apto')) estadoSugerido = 'Apto - Hireflix'
      else if (el.includes('hireflix') && el.includes('ayuda')) estadoSugerido = 'Ayuda - Hireflix'
    }

    // Solo avanzar, nunca retroceder
    const nivelSugerido = ESTADO_ORDEN[estadoSugerido] ?? 0
    if (nivelSugerido < nivelActual) return estadoActual

    return estadoSugerido || 'Inicio conversación'
  }

  async function handleInlineUpdate(leadId: string, field: keyof Lead, value: string) {
    try {
      const updateData: Record<string, unknown> = { [field]: value || null, updated_at: new Date().toISOString() }
      // Si se edita el campo sede, resolver sede_id
      if (field === 'sede' && value && sedes.length > 0) {
        const textoSede = value.trim().toLowerCase()
        const sedeMatch = sedes.find(s => s.nombre?.toLowerCase() === textoSede || s.codigo?.toLowerCase() === textoSede)
        if (sedeMatch) {
          updateData.sede_id = sedeMatch.id
          updateData.sede = sedeMatch.nombre
        }
      }
      const { error } = await supabase
        .from('leads')
        .update(updateData)
        .eq('id', leadId)
      if (error) throw error
      setLeads(prev => prev.map(l => l.id === leadId ? { ...l, ...updateData } as Lead : l))
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error desconocido'
      showError('Error', `No se pudo actualizar: ${msg}`)
    }
  }

  // Categoría desde la lista: B1/D1 limpian el detalle de «Otros»; «Otros» pide cuál es
  async function handleCambiarCategoriaInline(leadId: string, _field: keyof Lead, categoria: string) {
    let otra: string | null = null
    if (categoria === 'Otros') {
      const lead = leads.find(l => l.id === leadId)
      const r = await Alerta.fire({
        title: 'Categoría de licencia',
        text: '¿Qué categoría tiene? (por ejemplo A2, B2, C1, E1)',
        input: 'text',
        inputValue: lead?.categoria_licencia_otra || '',
        showCancelButton: true,
        confirmButtonText: 'Guardar',
        cancelButtonText: 'Cancelar',
        inputValidator: (v: string) => (v || '').trim() ? null : 'Escribí la categoría',
      })
      if (!r.isConfirmed) return
      otra = String(r.value || '').trim().toUpperCase()
    }
    try {
      const updateData = { categoria_licencia: categoria, categoria_licencia_otra: otra, updated_at: new Date().toISOString() }
      const { error } = await supabase.from('leads').update(updateData).eq('id', leadId)
      if (error) throw error
      setLeads(prev => prev.map(l => l.id === leadId ? { ...l, ...updateData } as Lead : l))
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error desconocido'
      showError('Error', `No se pudo cambiar la categoría: ${msg}`)
    }
  }

  async function handleChangeEstadoInline(leadId: string, nuevoEstado: string) {
    setEstadoDropdownId(null)
    // Descartado: el motivo es obligatorio. Si se cancela, el estado no cambia.
    let extra: Partial<Lead> = {}
    if (nuevoEstado === ESTADO_DESCARTADO) {
      const lead = leads.find(l => l.id === leadId)
      const descarte = await pedirMotivoDescarte(lead?.nombre_completo)
      if (!descarte) return
      const linea = lineaDescarte(descarte, profile?.full_name)
      const previas = (lead?.observaciones || '').trim()
      extra = { motivo_descarte: descarte.motivo, observaciones: previas ? `${previas}\n${linea}` : linea }
    }
    try {
      const now = new Date().toISOString()
      // Marcar estado_manual_at para que loadLeads respete este cambio manual
      // y no lo sobrescriba con el auto-cálculo de calcularEstadoLead.
      const { error } = await supabase
        .from('leads')
        .update({ estado_de_lead: nuevoEstado, estado_manual_at: now, updated_at: now, ...extra })
        .eq('id', leadId)
      if (error) throw error
      setLeads(prev => prev.map(l => l.id === leadId ? { ...l, estado_de_lead: nuevoEstado, estado_manual_at: now, updated_at: now, ...extra } : l))
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error desconocido'
      showError('Error', `No se pudo cambiar el estado: ${msg}`)
    }
  }

  // ---------- DATA LOADING ----------
  const loadLeads = useCallback(async () => {
    // Silent refresh si ya hay datos cacheados para esta sede y rango; sino, mostrar overlay.
    const rango = claveRango(creacionDesde, creacionHasta)
    const silent = leadsCache?.sedeKey === sedeKey && leadsCache.rango === rango
    // Si se cambia el rango mientras carga, la respuesta vieja se descarta
    const idCarga = ++cargaRef.current
    if (!silent) setLoading(true)
    setError('')
    try {
      // Por páginas: antes era un .limit(10000) en un solo pedido, y con más de
      // 10.000 leads los más antiguos no aparecían (además, Supabase corta cada
      // respuesta en su "Max rows" sin avisar). Ver utils/paginacionSupabase.
      // Mismo orden que antes (creación desc); `id` desempata para paginar estable.
      // Filtro por sede usando la FK sede_id (UUID), igual que el resto del sistema.
      // aplicarFiltroSede respeta el modo "Todas las sedes" para usuarios admin.
      // Solo el rango del filtro de Creación (2026-12-04): antes se bajaban los ~14.500
      // leads (~19 MB) y recién después se filtraba, y con internet lenta se cortaba
      // por timeout. Sin rango (chip quitado / "Limpiar todos") se baja todo, como antes.
      const pedirLeads = (desde: number, hasta: number, contar: boolean) => {
        let q = (supabase.from('leads') as any)
          .select(COLUMNAS_LISTA, contar ? { count: 'exact' } : undefined)
          .or('proceso.is.null,proceso.not.in.(Convertido,Reingreso,"Ya era conductor")')
        if (creacionDesde) q = q.gte('created_at', inicioDiaART(creacionDesde))
        if (creacionHasta) q = q.lt('created_at', inicioDiaART(diaSiguiente(creacionHasta)))
        return aplicarFiltroSede(
          q.order('created_at', { ascending: false }).order('id', { ascending: true }),
          'sede_id'
        ).range(desde, hasta)
      }

      const [leadsRes, catRes, estLicRes, tipLicRes, nacRes, ecRes] = await Promise.all([
        traerTodasLasPaginas<Lead>(pedirLeads),
        supabase.from('licencias_categorias').select('id, codigo, descripcion').order('descripcion'),
        supabase.from('licencias_estados').select('id, codigo, descripcion').order('descripcion'),
        supabase.from('licencias_tipos').select('id, codigo, descripcion').order('descripcion'),
        supabase.from('nacionalidades').select('id, codigo, descripcion').order('descripcion'),
        supabase.from('estados_civiles').select('id, codigo, descripcion').order('descripcion'),
      ])
      if (idCarga !== cargaRef.current) return
      if (leadsRes.error) throw leadsRes.error
      const catData = catRes.data || []
      const estLicData = estLicRes.data || []
      const tipLicData = tipLicRes.data || []
      const nacData = nacRes.data || []
      const ecData = ecRes.data || []
      setCategoriasLicencia(catData)
      setEstadosLicencia(estLicData)
      setTiposLicencia(tipLicData)
      setNacionalidades(nacData)
      setEstadosCiviles(ecData)
      const leadsData = (leadsRes.data || []) as Lead[]

      // Calcular estado correcto y detectar desactualizados.
      // Leads con estado_manual_at seteado conservan su estado (cambio del operador),
      // excepto cuando proceso pasa a "convertido"/"conductor" (transición de proceso, gana).
      const leadsConEstado: Lead[] = []
      const actualizaciones: { id: string; estado: string }[] = []

      for (const lead of leadsData) {
        const proceso = (lead.proceso || '').toLowerCase()
        const esConductor = proceso === 'convertido' || proceso === 'conductor'
        const esPendienteHireflix = lead.fase_de_preguntas === 'Video Entrevista' && lead.estado_de_lead === 'Acepta oferta'

        if (lead.estado_manual_at && !esConductor && !esPendienteHireflix) {
          // Cambio manual del operador — respetar siempre (excepto conductor y pendiente hireflix)
          leadsConEstado.push(lead)
          continue
        }

        const estadoCorrecto = calcularEstadoLead(lead)
        if (lead.estado_de_lead !== estadoCorrecto) {
          actualizaciones.push({ id: lead.id, estado: estadoCorrecto })
          leadsConEstado.push({ ...lead, estado_de_lead: estadoCorrecto })
        } else {
          leadsConEstado.push(lead)
        }
      }

      setLeads(leadsConEstado)

      // Actualizar caché module-level para próximos remontes silenciosos del componente
      leadsCache = {
        sedeKey,
        rango,
        leads: leadsConEstado,
        categoriasLicencia: catData,
        estadosLicencia: estLicData,
        tiposLicencia: tipLicData,
        nacionalidades: nacData,
        estadosCiviles: ecData,
      }

      // La data ya está lista y cacheada: ocultar el overlay AHORA.
      // La sincronización de estados en DB (abajo) corre en segundo plano y no
      // debe bloquear la UI. Antes se await-eaba antes del `finally`, lo que
      // mantenía el overlay "Cargando leads..." hasta terminar todos los UPDATE.
      setLoading(false)

      // Sincronizar en DB en lotes de 100 (en background, sin bloquear UI).
      // Fire-and-forget: mismos writes, mismo agrupamiento y manejo de errores
      // que antes, pero sin retener el spinner.
      if (actualizaciones.length > 0) {
        void (async () => {
          const batchSize = 100
          for (let i = 0; i < actualizaciones.length; i += batchSize) {
            const batch = actualizaciones.slice(i, i + batchSize)
            // Agrupar por estado para hacer menos queries
            const porEstado = batch.reduce<Record<string, string[]>>((acc, b) => {
              if (!acc[b.estado]) acc[b.estado] = []
              acc[b.estado].push(b.id)
              return acc
            }, {})
            for (const [estado, batchIds] of Object.entries(porEstado)) {
              const { error: syncErr } = await supabase
                .from('leads')
                .update({ estado_de_lead: estado, updated_at: new Date().toISOString() })
                .in('id', batchIds)
              if (syncErr) {
                console.error(`Error sincronizando estado "${estado}" para ${batchIds.length} leads:`, syncErr.message)
              }
            }
          }
        })()
      }

    } catch (err) {
      if (idCarga !== cargaRef.current) return
      // Reintento automatico una vez
      if (!retryRef.current) {
        retryRef.current = true
        setTimeout(() => {
          loadLeads().finally(() => { retryRef.current = false })
        }, 2000)
        return
      }
      retryRef.current = false
      const msg = err instanceof Error ? err.message : 'Error al cargar leads'
      setError(msg)
    } finally {
      if (!retryRef.current && idCarga === cargaRef.current) setLoading(false)
    }
    // NO agregar `calcularEstadoLead` a estas deps aunque lo pida la regla:
    // es una function declarada dentro del componente, asi que cambia de
    // identidad en cada render. Al entrar en las deps, loadLeads cambiaria
    // siempre y el `useEffect(() => { loadLeads() }, [loadLeads])` de abajo
    // quedaria en un bucle infinito de fetches. Para arreglarlo de verdad hay
    // que sacar calcularEstadoLead fuera del componente o envolverlo en
    // useCallback; mientras tanto, se silencia a proposito.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aplicarFiltroSede, sedeKey, creacionDesde, creacionHasta])

  useEffect(() => { loadLeads() }, [loadLeads])

  // Calculadora de neto: se carga en segundo plano al entrar (y al cambiar de sede) para que
  // el botón la abra al instante. Espera un poco para no competir con la carga de la lista.
  useEffect(() => {
    if (!CALCULADORA_VISIBLE) return
    const t = setTimeout(() => precargarDatosCalculadora(sedeActualId), 1500)
    return () => clearTimeout(t)
  }, [sedeActualId])

  // ---------- TIEMPO REAL ----------
  // Los leads nuevos o modificados (Sellium, formulario web, otros usuarios) aparecen
  // solos. Requiere sql/leads_realtime.sql (tabla leads en la publicación supabase_realtime);
  // sin eso el canal se conecta pero no llegan eventos (verificado el 23/11/2026: ya está).
  // Del evento solo se usa el id: la fila se vuelve a pedir con los mismos filtros que la
  // lista (sede, proceso y RLS), así un lead de otra sede o ya convertido no entra, y uno
  // que deja de cumplirlos se saca. El estado calculado se muestra pero no se escribe en
  // la base (eso lo hace loadLeads), para no generar eventos en cadena.
  const calcularEstadoRef = useRef<(lead: Lead) => string>(() => '')
  calcularEstadoRef.current = (lead: Lead) => calcularEstadoLead(lead)

  useEffect(() => {
    const pendientes = new Set<string>()
    let timer: ReturnType<typeof setTimeout> | null = null
    let cancelado = false

    const conEstado = (lead: Lead): Lead => {
      const proceso = (lead.proceso || '').toLowerCase()
      const esConductor = proceso === 'convertido' || proceso === 'conductor'
      const esPendienteHireflix = lead.fase_de_preguntas === 'Video Entrevista' && lead.estado_de_lead === 'Acepta oferta'
      if (lead.estado_manual_at && !esConductor && !esPendienteHireflix) return lead
      const estado = calcularEstadoRef.current(lead)
      return estado && estado !== lead.estado_de_lead ? { ...lead, estado_de_lead: estado } : lead
    }

    const aplicar = (actualizados: Lead[], quitar: Set<string>) => {
      setLeads(prev => {
        const porId = new Map(actualizados.map(l => [l.id, conEstado(l)]))
        const siguientes = prev
          .filter(l => !quitar.has(l.id))
          .map(l => porId.get(l.id) ?? l)
        const existentes = new Set(prev.map(l => l.id))
        const nuevos = actualizados.filter(l => !existentes.has(l.id)).map(l => porId.get(l.id) as Lead)
        const resultado = nuevos.length
          ? [...nuevos, ...siguientes].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
          : siguientes
        if (leadsCache?.sedeKey === sedeKey) leadsCache = { ...leadsCache, leads: resultado }
        return resultado
      })
    }

    const procesar = async () => {
      timer = null
      const ids = [...pendientes]
      pendientes.clear()
      if (ids.length === 0) return
      try {
        const { data, error } = await aplicarFiltroSede(
          (supabase.from('leads') as any)
            .select(COLUMNAS_LISTA)
            .or('proceso.is.null,proceso.not.in.(Convertido,Reingreso,"Ya era conductor")')
            .in('id', ids),
          'sede_id'
        )
        if (error) throw error
        if (cancelado) return
        const actualizados = (data || []) as Lead[]
        const vigentes = new Set(actualizados.map(l => l.id))
        aplicar(actualizados, new Set(ids.filter(id => !vigentes.has(id))))
      } catch (err) {
        console.error('Leads en tiempo real:', err)
      }
    }

    const channel = supabase
      .channel(`leads_tiempo_real_${sedeKey}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leads' }, (payload: any) => {
        if (payload.eventType === 'DELETE') {
          const id = payload.old?.id
          if (id) aplicar([], new Set([id]))
          return
        }
        const id = payload.new?.id
        if (!id) return
        pendientes.add(id)
        // Se juntan los cambios de 1,5 s en un solo pedido (Sellium carga en tandas).
        if (!timer) timer = setTimeout(procesar, 1500)
      })
      .subscribe()

    return () => {
      cancelado = true
      if (timer) clearTimeout(timer)
      supabase.removeChannel(channel)
    }
  }, [aplicarFiltroSede, sedeKey])

  // Conductores (actuales y antiguos) para avisar si un lead ya fue conductor.
  // Se traen una vez: solo los campos para comparar DNI, teléfono y nombre.
  const [conductoresPrevios, setConductoresPrevios] = useState<ConductorPrevio[]>([])
  const [estadosConductor, setEstadosConductor] = useState<Map<string, string>>(new Map())
  useEffect(() => {
    let vigente = true
    void (async () => {
      const [cond, est] = await Promise.all([
        traerTodasLasPaginas<ConductorPrevio>((desde, hasta, contar) =>
          (supabase.from('conductores') as any)
            .select('id, nombres, apellidos, numero_dni, telefono_contacto, estado_id, fecha_terminacion, motivo_baja', contar ? { count: 'exact' } : undefined).not(...FILTRO_SIN_INTERNOS)
            .order('id', { ascending: true })
            .range(desde, hasta)),
        supabase.from('conductores_estados').select('id, codigo'),
      ])
      if (!vigente) return
      if (!cond.error) setConductoresPrevios(cond.data)
      setEstadosConductor(new Map(((est.data || []) as Array<{ id: string; codigo: string }>).map(e => [String(e.id), String(e.codigo || '')])))
    })()
    return () => { vigente = false }
  }, [])

  /** lead.id -> conductor con el mismo DNI, teléfono o nombre */
  const leadsConductorPrevio = useMemo(() => {
    const out = new Map<string, CoincidenciaConductor>()
    if (conductoresPrevios.length === 0) return out
    const porDni = new Map<string, ConductorPrevio>()
    const porTel = new Map<string, ConductorPrevio>()
    const porNombre = new Map<string, ConductorPrevio>()
    for (const c of conductoresPrevios) {
      const dni = soloDigitosLead(c.numero_dni)
      if (dni.length >= 7) porDni.set(dni, c)
      const tel = claveTelefono(c.telefono_contacto)
      if (tel) porTel.set(tel, c)
      const nom = claveNombre(`${c.nombres ?? ''} ${c.apellidos ?? ''}`)
      if (nom) porNombre.set(nom, c)
    }
    for (const l of leads) {
      const dni = soloDigitosLead(l.dni)
      let c: ConductorPrevio | undefined
      let por: CoincidenciaConductor['por'] = 'DNI'
      if (dni.length >= 7) c = porDni.get(dni)
      if (!c) { c = porTel.get(claveTelefono(l.phone)); por = 'teléfono' }
      if (!c) { c = porNombre.get(claveNombre(l.nombre_completo)); por = 'nombre' }
      if (!c) continue
      const estado = (c.estado_id && estadosConductor.get(String(c.estado_id))) || 'SIN ESTADO'
      out.set(l.id, { conductor: c, por, estado, activo: estado.toUpperCase() === 'ACTIVO' })
    }
    return out
  }, [leads, conductoresPrevios, estadosConductor])

  /** Ficha del conductor que coincide con el lead */
  const verConductorPrevio = useCallback((lead: Lead, m: CoincidenciaConductor) => {
    const c = m.conductor
    const esc = (t: string | null | undefined) => String(t ?? '-').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const fecha = (d: string | null) => (d ? formatFecha(d.slice(0, 10)) : '-')
    void Alerta.fire({
      title: m.activo ? 'Ya es conductor' : 'Ya fue conductor',
      icon: 'info',
      html: `
        <div style="text-align:left;font-size:14px;line-height:1.6">
          <p><b>${esc(`${c.nombres ?? ''} ${c.apellidos ?? ''}`.trim())}</b></p>
          <p>DNI: ${esc(c.numero_dni)}<br/>Teléfono: ${esc(c.telefono_contacto)}</p>
          <p>Estado: <b>${esc(m.estado)}</b>${c.fecha_terminacion ? `<br/>Baja: ${fecha(c.fecha_terminacion)}` : ''}${c.motivo_baja ? `<br/>Motivo: ${esc(c.motivo_baja)}` : ''}</p>
          <p style="color:var(--text-tertiary);font-size:12px">Coincide por <b>${m.por}</b> con el lead ${esc(lead.nombre_completo)}${m.por === 'nombre' ? ' (verificar: puede ser otra persona con el mismo nombre)' : ''}.</p>
        </div>`,
      showCancelButton: true,
      confirmButtonText: 'Ver ficha del conductor',
      cancelButtonText: 'Cerrar',
    }).then((r) => {
      if (r.isConfirmed) window.open(`/conductores/panel/${c.id}`, '_blank')
    })
  }, [])

  // Bloquear scroll del body cuando el modal de detalle está abierto
  useEffect(() => {
    if (showDetailsModal) {
      document.body.style.overflow = 'hidden'
      return () => { document.body.style.overflow = '' }
    }
  }, [showDetailsModal])

  // Cerrar dropdown de estado al hacer click fuera
  useEffect(() => {
    if (!estadoDropdownId) return
    const handleClick = () => setEstadoDropdownId(null)
    document.addEventListener('click', handleClick)
    return () => document.removeEventListener('click', handleClick)
  }, [estadoDropdownId])

  // ---------- GEOCODIFICAR DIRECCIÓN -> COLUMNAS latitud/longitud ----------
  // Regla 2026-10-05: latitud/longitud es la UNICA ubicacion oficial del lead
  // (antes convivia con direccion_latitud/direccion_longitud). Todo lo que
  // ubica al lead escribe y lee de aca.
  //
  // Geocodifica el texto de la direccion y guarda el resultado. Con
  // `conservarCoordenadas` y un lead que YA tiene coordenadas, solo completa
  // pais/ciudad: lo usa el backfill de pais, que no debe mover un punto cargado
  // por otra via (pin del formulario, Excel). Devuelve true si actualizo la fila.
  const geocodificarYGuardarDireccion = useCallback(async (
    lead: Lead,
    opciones: { conservarCoordenadas?: boolean } = {}
  ): Promise<boolean> => {
    if (!lead.direccion) return false
    const res = await geocodificarDireccion(lead.direccion)
    const now = new Date().toISOString()
    const yaTieneCoordenadas = lead.latitud != null && lead.longitud != null
    if (opciones.conservarCoordenadas && yaTieneCoordenadas) {
      if (res.lat == null && !('sinResultado' in res && res.sinResultado)) return false // transitorio: reintentar
      const datos: Record<string, unknown> = { direccion_geocode_fecha: now }
      if (res.pais) datos.direccion_pais = res.pais
      if (res.ciudad) datos.direccion_ciudad = res.ciudad
      await supabase.from('leads').update(datos).eq('id', lead.id)
      return !!(res.pais || res.ciudad)
    }
    if (res.lat != null && res.lng != null) {
      // La zona sale de las coordenadas que acabamos de obtener. Es calculo
      // local (rangos de lat/lng del AMBA, ver inferZonaFromCoords), NO una
      // llamada mas a Google: geocodificar y no derivarla era tirar el dato.
      //
      // Solo se completa si el lead NO la tiene: lo que haya cargado el
      // chatbot o un operador manda sobre lo inferido.
      const datos: Record<string, unknown> = {
        latitud: res.lat,
        longitud: res.lng,
        direccion_geocode_estado: res.estado,
        direccion_geocode_fecha: now,
      }
      // Pais y ciudad salen del address_components de esta misma respuesta:
      // no son una llamada mas. Se pisan siempre que Google los devuelva
      // porque son datos DERIVADOS de la direccion, no cargados a mano: si la
      // direccion cambio, el pais viejo ya no vale.
      if (res.pais) datos.direccion_pais = res.pais
      if (res.ciudad) datos.direccion_ciudad = res.ciudad
      if (!lead.zona?.trim()) {
        const zonaInferida = inferZona(lead.direccion || '', res.lat, res.lng)
        // inferZona devuelve '' fuera del AMBA: en ese caso se deja sin zona
        // en vez de guardar un vacio que despues parece un dato cargado.
        if (zonaInferida) datos.zona = zonaInferida
      }

      await supabase
        .from('leads')
        .update(datos)
        .eq('id', lead.id)
      return true
    }
    if (res.sinResultado) {
      // Permanente: Google no ubicó la dirección. Se marca para no reintentar en bucle.
      await supabase
        .from('leads')
        .update({ direccion_geocode_estado: 'sin_resultado', direccion_geocode_fecha: now })
        .eq('id', lead.id)
    }
    // Error transitorio: no se toca nada, se reintenta en la próxima carga.
    return false
  }, [])

  // ---------- GEOCODIFICAR LEADS SIN COORDENADAS NUEVAS ----------
  const geocodificarLeadsSinCoordenadas = useCallback(async (leadsList: Lead[]) => {
    try {
      // Dos grupos, en este orden de prioridad:
      //  1. Sin coordenadas: es lo que siempre hizo este proceso.
      //  2. Con coordenadas pero SIN pais: leads geocodificados antes de que
      //     se guardaran pais/ciudad. Se los vuelve a geocodificar UNA sola
      //     vez (ver CORTE_BACKFILL_UBICACION) para completarlos.
      const pendientes = (l: Lead) =>
        !!l.direccion && l.direccion_geocode_estado !== 'sin_resultado'

      const sinCoordenadas = leadsList.filter(
        (l) => pendientes(l) && l.latitud == null
      )
      const sinPais = leadsList.filter(
        (l) =>
          pendientes(l) &&
          l.latitud != null &&
          !l.direccion_pais &&
          l.direccion_geocode_estado !== 'manual' &&
          (l.direccion_geocode_fecha || '') < CORTE_BACKFILL_UBICACION
      )

      const sinCoords = [...sinCoordenadas, ...sinPais]
      if (sinCoords.length === 0) return

      try {
        await loadGoogleMapsAPI()
      } catch {
        return
      }

      // Tope de seguridad por pasada (la cuota de Google). Los que entran nuevos
      // son pocos; el tope solo importa si se acumula una tanda grande.
      const LOTE_MAX = 500
      const lote = sinCoords.slice(0, LOTE_MAX)

      let actualizado = false
      for (const lead of lote) {
        try {
          // Los que ya tienen punto solo completan pais/ciudad: no se mueven.
          const ok = await geocodificarYGuardarDireccion(lead, { conservarCoordenadas: true })
          if (ok) actualizado = true
        } catch {
          // silently ignored
        }
        // Pequeño respiro entre llamadas para respetar el rate limit del geocoder
        await new Promise(r => setTimeout(r, 60))
      }

      if (actualizado) {
        loadLeads()
      }
    } catch (err) {
      console.error('[Leads] Error en geocodificarLeadsSinCoordenadas:', err)
    }
  }, [loadLeads, geocodificarYGuardarDireccion])

  // ---------- RECALCULAR UBICACIÓN DE UN LEAD (botón manual) ----------
  const recalcularUbicacionLead = useCallback(async (lead: Lead) => {
    try {
      await loadGoogleMapsAPI()
    } catch {
      return
    }
    try {
      await geocodificarYGuardarDireccion(lead)
      loadLeads()
    } catch (err) {
      console.error('[Leads] Error recalculando ubicación:', err)
    }
  }, [loadLeads, geocodificarYGuardarDireccion])


  // ---------- UBICACIÓN AUTOMÁTICA ----------
  // Ya no hay botones: todo lead con dirección y sin coordenadas (o sin país y
  // ciudad) se ubica solo, en segundo plano, cada vez que cambia la lista: al
  // abrir Leads, al crear o editar, después de la carga masiva y con los leads
  // que entraron por la API. Cada lead se intenta una sola vez por sesión, así
  // una dirección que Google no encuentra no se reintenta en bucle.
  // Leads que ya llegan con coordenadas (p. ej. los de la web) nunca pasan por el
  // geocoding, así que la zona no se calculaba. Se calcula acá con las coordenadas:
  // es cálculo local (inferZona), sin llamadas a Google. No pisa una zona cargada.
  const completarZonasDesdeCoordenadas = useCallback(async (leadsList: Lead[]) => {
    const pendientes = leadsList
      .filter(l => !l.zona?.trim() && l.latitud != null && l.longitud != null)
      .map(l => ({ id: l.id, zona: inferZona(l.direccion || '', Number(l.latitud), Number(l.longitud)) }))
      .filter(p => p.zona)
    if (pendientes.length === 0) return
    const porZona = new Map<string, string[]>()
    pendientes.forEach(p => porZona.set(p.zona, [...(porZona.get(p.zona) || []), p.id]))
    for (const [zona, ids] of porZona) {
      const { error } = await supabase.from('leads').update({ zona }).in('id', ids).or('zona.is.null,zona.eq.')
      if (error) { console.error('No se pudo completar la zona:', error); return }
    }
    const zonaPorId = new Map(pendientes.map(p => [p.id, p.zona]))
    setLeads(prev => prev.map(l => zonaPorId.has(l.id) && !l.zona?.trim() ? { ...l, zona: zonaPorId.get(l.id)! } : l))
  }, [])

  const leadsActualesRef = useRef<Lead[]>([])
  leadsActualesRef.current = leads
  const geocodIntentadosRef = useRef<Set<string>>(new Set())
  const geocodEnCursoRef = useRef(false)
  const procesarUbicacionesPendientes = useCallback(async () => {
    if (geocodEnCursoRef.current) return
    geocodEnCursoRef.current = true
    try {
      // Vuelve a mirar al terminar: los que llegaron mientras procesaba
      for (let vuelta = 0; vuelta < 5; vuelta++) {
        const nuevos = leadsActualesRef.current.filter((l) => !geocodIntentadosRef.current.has(l.id))
        if (nuevos.length === 0) break
        nuevos.forEach((l) => geocodIntentadosRef.current.add(l.id))
        await completarZonasDesdeCoordenadas(nuevos)
        await geocodificarLeadsSinCoordenadas(nuevos)
      }
    } finally {
      geocodEnCursoRef.current = false
    }
  }, [geocodificarLeadsSinCoordenadas, completarZonasDesdeCoordenadas])
  useEffect(() => {
    if (leads.length > 0) void procesarUbicacionesPendientes()
  }, [leads, procesarUbicacionesPendientes])

  // ---------- SINCRONIZAR SEDE Y FUENTE DE LEADS ----------
  const sincronizarSedeLeads = useCallback(async () => {
    try {
      if (sedes.length === 0) return

      // Traer TODOS los leads no convertidos, paginando con orden estable por id.
      // Antes era un .limit(5000) sin .order(): Postgres devolvia un subconjunto
      // arbitrario, asi que los leads que quedaban afuera nunca se corregian
      // (asi quedo el lead de Jorge Farias con sede_id en NULL, invisible en el
      // modulo pese a tener "buenos aires" escrito en el campo `sede`).
      // Se suman direccion/city/region: son los campos donde suele estar la
      // ubicacion real cuando `sede` trae la respuesta cruda del chatbot.
      type LeadSync = {
        id: string
        sede: string | null
        sede_id: string | null
        fuente_de_lead: string | null
        turno: string | null
        estado_de_lead: string | null
        zona: string | null
        direccion: string | null
        city: string | null
        region: string | null
      }
      const PAGE_SYNC = 1000
      const allLeads: LeadSync[] = []
      for (let from = 0, guard = 0; guard < 50; guard++, from += PAGE_SYNC) {
        const { data, error } = await supabase
          .from('leads')
          .select('id, sede, sede_id, fuente_de_lead, turno, estado_de_lead, zona, direccion, city, region')
          .or('proceso.is.null,proceso.not.in.(Convertido,Reingreso,"Ya era conductor")')
          .order('id', { ascending: true })
          .range(from, from + PAGE_SYNC - 1)
        if (error) throw error
        const rows = (data || []) as unknown as LeadSync[]
        allLeads.push(...rows)
        if (rows.length < PAGE_SYNC) break
      }

      if (allLeads.length === 0) return

      // La inferencia vive en utils/sedeMatch: normaliza acentos, mira los cinco
      // campos de ubicacion y usa un diccionario de localidades. Lo que no
      // reconoce cae en Buenos Aires (default de negocio: ningun lead queda sin
      // sede, porque sin sede_id no se ve en el modulo).
      const sedeMap = new Map(sedes.map(s => [s.id, normalizarTexto(s.nombre)]))
      const actualizaciones: Array<{ id: string; payload: Record<string, unknown> }> = []

      for (const lead of allLeads) {
        const updateData: Record<string, unknown> = {}

        // --- Sede: asignar o corregir ---
        // Regla: si el lead no tiene sede_id (o tiene un texto inconsistente),
        // inferimos la sede a partir de `sede` + `zona`. Si hay alguna referencia
        // a Bariloche → Bariloche; en cualquier otro caso → Buenos Aires (default).
        const textoSede = normalizarTexto(lead.sede)
        const sedeActualNombre = lead.sede_id ? sedeMap.get(lead.sede_id) : null
        const necesitaUpdateSede = !lead.sede_id || (!!textoSede && !!sedeActualNombre && !sedeActualNombre.includes(textoSede) && !textoSede.includes(sedeActualNombre))

        if (necesitaUpdateSede) {
          const sedeAsignada = inferirSedeDeLead(lead, sedes)
          if (sedeAsignada && lead.sede_id !== sedeAsignada.id) {
            updateData.sede_id = sedeAsignada.id
            updateData.sede = sedeAsignada.nombre
          }
        }

        // --- Fuente: asignar Sellium si está vacía (Intercom ya no se usa) ---
        if (!lead.fuente_de_lead) {
          updateData.fuente_de_lead = FUENTE_SELLIUM
        }

        // --- Turno: normalizar valores sucios ---
        if (lead.turno) {
          const tl = lead.turno.toLowerCase()
          let turnoNorm: string | null = null
          if (tl.includes('diurno') || tl === 'dia' || tl === 'day') turnoNorm = 'Diurno'
          else if (tl.includes('nocturno') || tl.includes('noche') || tl === 'night') turnoNorm = 'Nocturno'
          else if (tl.includes('cargo')) turnoNorm = TURNO_A_CARGO
          // "Indiferente" y variantes se guardan como "Sin Pref." (homologación 2026-10-22)
          else if (tl.includes('indiferente') || tl.includes('any') || tl.includes('ambos') || tl.includes('cualquier') || tl.includes('sin pref')) turnoNorm = TURNO_SIN_PREF
          if (turnoNorm && turnoNorm !== lead.turno) {
            updateData.turno = turnoNorm
          }
        }

        // --- Zona: normalizar variantes (quitar prefijo "Zona") ---
        if (lead.zona) {
          const zl = lead.zona.trim()
          const zonaNorm = zl.replace(/^zona\s+/i, '')
          if (zonaNorm !== lead.zona) {
            updateData.zona = zonaNorm
          }
        }

        // --- Estado: normalizar formatos invertidos (ej: "Hireflix - Apto" -> "Apto - Hireflix") ---
        if (lead.estado_de_lead) {
          const el = lead.estado_de_lead.toLowerCase()
          let estadoNorm: string | null = null
          if (el.includes('hireflix') && el.includes('no apto')) estadoNorm = 'No Apto - Hireflix'
          else if (el.includes('hireflix') && el.includes('apto')) estadoNorm = 'Apto - Hireflix'
          else if (el.includes('hireflix') && el.includes('ayuda')) estadoNorm = 'Ayuda - Hireflix'
          if (estadoNorm && estadoNorm !== lead.estado_de_lead) {
            updateData.estado_de_lead = estadoNorm
          }
          // Normalizar tilde: "Convocatoria Induccion" -> "Convocatoria Inducción"
          if (el === 'convocatoria induccion' && lead.estado_de_lead !== 'Convocatoria Inducción') {
            updateData.estado_de_lead = 'Convocatoria Inducción'
          }
        }

        // Si no hay nada que actualizar, seguir
        if (Object.keys(updateData).length === 0) continue
        actualizaciones.push({ id: lead.id, payload: updateData })
      }

      if (actualizaciones.length === 0) return

      // Updates EN LOTE. Antes era un await por lead dentro del for: con miles de
      // leads eran miles de round-trips secuenciales, y si el operador recargaba o
      // navegaba fuera de /leads el barrido quedaba a medias (el effect corre una
      // sola vez por montaje, no reintenta). Agrupando por payload identico —la
      // mayoria comparte el mismo {sede_id, sede, fuente_de_lead}— quedan unas
      // pocas queries.
      const porPayload = new Map<string, { payload: Record<string, unknown>; ids: string[] }>()
      for (const { id, payload } of actualizaciones) {
        const clave = JSON.stringify(payload)
        const grupo = porPayload.get(clave)
        if (grupo) grupo.ids.push(id)
        else porPayload.set(clave, { payload, ids: [id] })
      }

      let actualizado = false
      const CHUNK_IDS = 200
      for (const { payload, ids } of porPayload.values()) {
        for (let i = 0; i < ids.length; i += CHUNK_IDS) {
          const lote = ids.slice(i, i + CHUNK_IDS)
          // IMPORTANTE: el cliente de Supabase NO lanza excepcion ante un error de
          // base, resuelve con { data, error }. El try/catch anterior no atrapaba
          // nada y marcaba el update como exitoso aunque hubiera fallado (RLS,
          // constraint, lo que sea). Ahora se lee el error.
          const { error } = await supabase.from('leads').update(payload).in('id', lote)
          if (error) {
            console.error(`[Leads] No se pudo sincronizar ${lote.length} leads:`, error.message, payload)
          } else {
            actualizado = true
          }
        }
      }

      if (actualizado) {
        loadLeads()
      }
    } catch (err) {
      console.error('[Leads] Error en sincronizarSedeLeads:', err)
    }
  }, [sedes, loadLeads])

  // Recorre todos los leads (12 pedidos seguidos): corre después de que la lista ya
  // cargó, para no competir con ella, y como mucho cada 6 h por navegador. Lo que
  // corrige (sede, fuente, turno, zona) cambia poco y entra por cargas masivas.
  const sedeSincronizada = useRef(false)
  useEffect(() => {
    if (sedes.length === 0 || loading || sedeSincronizada.current) return
    sedeSincronizada.current = true
    const CLAVE = 'leads-sincronizar-sede-at'
    const CADA_MS = 6 * 60 * 60 * 1000
    try {
      const ultima = Number(localStorage.getItem(CLAVE) || 0)
      if (Date.now() - ultima < CADA_MS) return
      localStorage.setItem(CLAVE, String(Date.now()))
    } catch {
      // Sin localStorage: se sincroniza igual
    }
    void sincronizarSedeLeads()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sedes.length > 0, loading])

  // ---------- CARGAR ZONAS PELIGROSAS ----------
  useEffect(() => {
    async function loadZonas() {
      const { data } = await supabase
        .from('zonas_peligrosas')
        .select('id, nombre, poligono')
        .eq('activo', true)
      if (data) setZonasPeligrosas(data as ZonaRestringida[])
    }
    loadZonas()
  }, [])

  // ---------- PAREJA POSIBLE: conductores sin compañero de la sede ----------
  useEffect(() => {
    let activo = true
    const filtro = aplicarFiltroSede as <T>(q: T) => T
    cargarConductoresSinCompanero(filtro)
      .then(lista => { if (activo) setConductoresSinCompanero(lista) })
      .catch(err => console.error('[Leads] No se pudieron cargar los conductores sin compañero:', err))
    cargarProgramacionesActivas(filtro)
      .then(p => { if (activo) setProgramaciones(p) })
      .catch(err => console.error('[Leads] No se pudieron cargar las programaciones:', err))
    // Recorridos por calle ya guardados; después, en segundo plano, se procesan
    // los leads nuevos pendientes (una sola vez cada uno) y se vuelve a leer.
    const leerCalle = () => cargarParejasCalle()
      .then(p => { if (activo) setParejasCalle(p) })
      .catch(err => console.error('[Leads] No se pudieron cargar las parejas por calle:', err))
    leerCalle()
    procesarLeadsNuevos().then(r => { if (r.procesados > 0) leerCalle() })
    return () => { activo = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sedeActualId])

  // ---------- MAPA: lead_id -> nombre de zona restringida ----------
  const leadsEnZona = useMemo(() => {
    const map = new Map<string, string>()
    try {
    if (zonasRestringidas.length === 0) return map
    for (const lead of leads) {
      if (lead.latitud == null || lead.longitud == null) continue
      const punto = { lat: lead.latitud, lng: lead.longitud }
      for (const zona of zonasRestringidas) {
        if (zona.poligono && Array.isArray(zona.poligono) && isPointInPolygon(punto, zona.poligono)) {
          map.set(lead.id, zona.nombre)
          break
        }
      }
    }
    } catch (err) {
      console.error('[Leads] Error en leadsEnZona:', err)
    }
    return map
  }, [leads, zonasRestringidas])

  // lead_id -> mejor pareja. Solo leads que siguen en el proceso, con ubicación y
  // fuera de zona restringida (a esos no se los convoca).
  // Los turnos que ya están programados para otra persona no se ofrecen, y a los
  // leads ya programados no se les busca pareja (muestran "Programado").
  const parejaPorLead = useMemo(() => {
    const map = new Map<string, ParejaLead>()
    const disponibles = sinTurnosTomados(conductoresSinCompanero, programaciones?.turnosTomados ?? new Set())
    if (disponibles.length === 0) return map
    for (const lead of leads) {
      if (ESTADOS_SIN_PAREJA.has(lead.estado_de_lead || '')) continue
      if (leadsEnZona.has(lead.id)) continue
      if (programaciones?.porLead.has(lead.id)) continue
      const porCalle = parejasCalle?.procesados.has(lead.id)
        ? (parejasCalle.conductoresPorLead.get(lead.id) ?? new Map())
        : null
      const pareja = mejorPareja(lead, disponibles, porCalle, parejasCalle?.procesadoEn.get(lead.id))
      if (pareja) map.set(lead.id, pareja)
    }
    return map
  }, [leads, conductoresSinCompanero, programaciones, leadsEnZona, parejasCalle])

  // ---------- UNIQUE VALUES PARA FILTROS ----------
  // Zonas en mayúsculas (en la base conviven «Norte» y «NORTE»)
  const uniqueZonas = useMemo(() =>
    [...new Set(leads.map(l => zonaVisible(l.zona)).filter(Boolean))].sort() as string[]
  , [leads])

  // Opciones del filtro BCRA: solo las que tiene algún lead de la lista (en el orden fijo),
  // más las ya elegidas para poder quitarlas
  const opcionesBcra = useMemo(() => {
    const presentes = new Set(
      leads.filter(l => l.estado_de_lead !== 'Conductor' && l.estado_de_lead !== 'Reingreso').map(grupoBcra),
    )
    return OPCIONES_BCRA.filter(o => presentes.has(o) || bcraFilter.includes(o))
  }, [leads, bcraFilter])

  // Guías existentes (entrevistador_asignado), sin duplicados por mayúsculas/espacios.
  // Son las opciones para asignar: sin los guías inactivos (el lead que ya tiene
  // uno lo sigue mostrando).
  const uniqueGuias = useMemo(() => {
    const porClave = new Map<string, string>()
    for (const l of leads) {
      const g = (l.entrevistador_asignado || '').trim()
      if (g && esGuiaActivo(g) && !porClave.has(g.toLowerCase())) porClave.set(g.toLowerCase(), g)
    }
    // Sede sin ningún lead con guía (ej. Pruebas): la lista quedaba vacía y no se
    // podía asignar. Se ofrecen los guías activos; las sedes con guías no cambian.
    if (porClave.size === 0) return [...GUIAS_ACTIVOS]
    return [...porClave.values()].sort((a, b) => a.localeCompare(b, 'es'))
  }, [leads])

  const uniqueTurnos = useMemo(() =>
    [...new Set(leads.map(l => normalizarTurno(l.turno)).filter(v => v !== '-'))].sort() as string[]
  , [leads])

  const uniqueDisponibilidades = useMemo(() =>
    [...new Set(leads.map(l => l.disponibilidad).filter(Boolean))].sort() as string[]
  , [leads])

  const uniqueNombres = useMemo(() =>
    [...new Set(leads.map(l => l.nombre_completo).filter(Boolean))].sort() as string[]
  , [leads])

  // ---------- FILTERED DATA ----------
  /** Texto del buscador de la tabla: si hay algo escrito, la búsqueda incluye descartados. */
  const [busqueda, setBusqueda] = useState('')
  /** ¿El lead cumple una tarjeta? */
  const cumpleTarjeta = useCallback((l: Lead, card: string): boolean => {
    // Por estado_de_lead; Contactado Sellium / Intercom / Damaro también miran fuente_de_lead
    switch (card) {
      case 'inicio': return l.estado_de_lead === 'Inicio conversación'
      case 'contactadoSellium': return esContactadoSellium(l)
      case 'aptos': return esAptoInduccion(l)
      case 'listoEmparejar': return l.estado_de_lead === ESTADO_LISTO_EMPAREJAR
      case 'noAptos': return l.estado_de_lead === 'No Apto - Hireflix'
      case 'convocatoria': return l.estado_de_lead === 'Convocatoria Inducción' || l.estado_de_lead === 'Convocatoria Induccion'
      case 'zonaSegura': return l.latitud != null && l.longitud != null && !leadsEnZona.has(l.id)
      case 'zonaRestringida': return l.latitud != null && l.longitud != null && leadsEnZona.has(l.id)
      case 'intercom': return esFuenteIntercom(l)
      case 'damaro': return (l.fuente_de_lead || '').toLowerCase() === 'damaro'
      case 'autoPueblo': return l.estado_de_lead === 'Auto del pueblo'
      case 'gestionFlota': return l.estado_de_lead === ESTADO_GESTION_FLOTA
      // Envío de documentos: en curso (faltan) y completados (ya los mandó)
      case 'docsEnCurso': return l.estado_de_lead === 'Documentos pendientes'
      case 'docsCompletados': return l.estado_de_lead === 'Documentos enviados'
      case 'recontacto': return tieneAlertaRecontacto(l.observaciones)
      case 'exConductor': return leadsConductorPrevio.has(l.id)
      // Solo las parejas cerca (violeta, hasta 25 min). Las grises (más lejos) se ven en
      // la etiqueta para tenerlas en cuenta, pero no entran en la tarjeta ni el filtro.
      case 'conLicencia': return siNoParaFiltro(l.licencia) === 'Si'
      // Consultado en el BCRA sin error y en verde (Parámetros > Riesgo BCRA)
      case 'bcraVerde': return !!l.bcra_consultado_at && !l.bcra_error && l.bcra_nivel === 'verde'
      case 'conPareja': return parejaPorLead.get(l.id)?.nivel === 'cerca'
      case 'descartados': return l.estado_de_lead === 'Descartado'
      // 'todos': vista general para busquedas. No filtra por estado, por lo que
      // incluye los descartados junto al resto.
      case 'todos': return true
      default: return true
    }
  }, [leadsEnZona, leadsConductorPrevio, parejaPorLead])

  /** Filtro de las tarjetas activas (stat cards, se combinan con Y). Se aplica encima de leadsBase. */
  const filtroTarjeta = useCallback((l: Lead): boolean => {
    // Los Descartados solo se ven con la tarjeta "Descartados" o al buscar algo
    // puntual (la búsqueda recorre todos los leads). Las demás tarjetas también los
    // excluyen, así el número de la tarjeta no cambia al clickearla
    // (antes: 914 en la vista general → 971 al filtrar por Contactado Sellium).
    const buscando = busqueda.trim() !== ''
    const conDescartados = activeStatCards.includes('descartados') || activeStatCards.includes('todos')
    if (!buscando && !conDescartados && l.estado_de_lead === 'Descartado') return false
    if (activeStatCards.length === 0) return buscando || l.estado_de_lead !== 'Descartado'
    // Varias tarjetas: el lead tiene que cumplir todas
    return activeStatCards.every(card => cumpleTarjeta(l, card))
  }, [activeStatCards, busqueda, cumpleTarjeta])

  /** Leads con los filtros propios del módulo (columnas y fechas), SIN la tarjeta activa. */
  const leadsBase = useMemo(() => {
    // Ocultar leads "Conductor" siempre (ya no son leads)
    let result = leads.filter(l => l.estado_de_lead !== 'Conductor' && l.estado_de_lead !== 'Reingreso')

    // Column filters
    if (nombreFilter.length > 0) {
      const set = new Set(nombreFilter)
      result = result.filter(l => set.has(l.nombre_completo || ''))
    }
    if (zonaFilter.length > 0) {
      const set = new Set(zonaFilter)
      result = result.filter(l => set.has(zonaVisible(l.zona)))
    }
    if (categoriaLicFilter.length > 0) {
      const set = new Set(categoriaLicFilter)
      result = result.filter(l => set.has(grupoCategoriaLicencia(l.categoria_licencia)))
    }
    if (turnoFilter.length > 0) {
      const set = new Set(turnoFilter)
      result = result.filter(l => set.has(normalizarTurno(l.turno)))
    }
    if (bcraFilter.length > 0) {
      const set = new Set(bcraFilter)
      result = result.filter(l => set.has(grupoBcra(l)))
    }
    if (disponibilidadFilter.length > 0) {
      const set = new Set(disponibilidadFilter)
      result = result.filter(l => set.has(l.disponibilidad || ''))
    }
    if (fuenteFilter.length > 0) {
      const set = new Set(fuenteFilter)
      result = result.filter(l => set.has(l.fuente_de_lead || ''))
    }
    if (estadoFilter.length > 0) {
      const set = new Set(estadoFilter)
      result = result.filter(l => set.has(l.estado_de_lead || ''))
    }

    // Fecha de creación: rango inclusivo por día calendario argentino, el mismo
    // que muestra la columna. Un lead sin created_at queda fuera si hay rango.
    if (creacionDesde || creacionHasta) {
      result = result.filter(l => {
        const dia = fechaISOART(l.created_at)
        if (!dia) return false
        if (creacionDesde && dia < creacionDesde) return false
        if (creacionHasta && dia > creacionHasta) return false
        return true
      })
    }

    return result.sort((a, b) => getDateTime(b.created_at) - getDateTime(a.created_at))
  }, [leads, nombreFilter, zonaFilter, categoriaLicFilter, bcraFilter, turnoFilter, disponibilidadFilter, fuenteFilter, estadoFilter, creacionDesde, creacionHasta])

  /** leadsBase + tarjeta activa (lo que se exporta con "Exportar"). */
  const filteredLeads = useMemo(() => leadsBase.filter(filtroTarjeta), [leadsBase, filtroTarjeta])

  // ---------- STATS ----------
  // Las tarjetas cuentan EXACTAMENTE lo que muestra la tabla: búsqueda, filtros de
  // columna, fechas y la tarjeta activa (ej. con "Contactado Sellium" activa,
  // "Inicio conversación" muestra cuántos de Sellium están en inicio).
  // "Ver todos" y "Descartados" son cambios de vista: cuentan lo filtrado SIN la
  // tarjeta activa (si no, "Descartados" daría 0 en la vista por defecto).
  // Ambos conjuntos los reporta el DataTable; hasta que llegan se usan los locales.
  const stats = useMemo(() => {
    const base = leadsVisibles ?? filteredLeads
    const sinTarjeta = leadsMetricas ?? leadsBase
    const buscando = busqueda.trim() !== ''
    // Cada tarjeta cuenta lo que mostraría la tabla AL TOCARLA: con las demás tarjetas
    // activas que se combinan con ella, pero sin las de su mismo grupo (esas se
    // reemplazan) ni las vistas Descartados/Todos (tocar otra tarjeta las quita).
    // Así el número coincide con las filas que aparecen al hacer clic.
    const contar = (card: string): number => {
      const grupo = GRUPO_TARJETA[card]
      const otras = grupo === 'vista'
        ? []
        : activeStatCards.filter(c => c !== card && GRUPO_TARJETA[c] !== 'vista' && (!grupo || GRUPO_TARJETA[c] !== grupo))
      const conDescartados = card === 'descartados' || card === 'todos'
      let n = 0
      for (const l of sinTarjeta) {
        if (!buscando && !conDescartados && l.estado_de_lead === 'Descartado') continue
        if (!otras.every(c => cumpleTarjeta(l, c))) continue
        if (cumpleTarjeta(l, card)) n++
      }
      return n
    }
    return {
      total: base.length,
      contactadoSellium: contar('contactadoSellium'),
      aptos: contar('aptos'),
      noAptos: contar('noAptos'),
      convocatoria: contar('convocatoria'),
      listoEmparejar: contar('listoEmparejar'),
      enZonaRestringida: contar('zonaRestringida'),
      enZonaSegura: contar('zonaSegura'),
      intercom: contar('intercom'),
      damaro: contar('damaro'),
      autoPueblo: contar('autoPueblo'),
      gestionFlota: contar('gestionFlota'),
      docsEnCurso: contar('docsEnCurso'),
      docsCompletados: contar('docsCompletados'),
      descartados: contar('descartados'),
      recontacto: contar('recontacto'),
      exConductor: contar('exConductor'),
      conPareja: contar('conPareja'),
      conLicencia: contar('conLicencia'),
      bcraVerde: contar('bcraVerde'),
      // "Ver todos": todo lo filtrado sin tarjeta (ya excluye a los Conductor).
      todos: sinTarjeta.length,
    }
  }, [leadsVisibles, filteredLeads, leadsMetricas, leadsBase, busqueda, activeStatCards, cumpleTarjeta])

  // Foto diaria de las tarjetas (traza) y la de hace 7 días para las flechas.
  // Solo con la vista por defecto (último mes, sin filtros, búsqueda ni tarjeta activa):
  // con filtros los números no son comparables de una semana a otra.
  const vistaPorDefecto = useMemo(() => {
    const def = rangoUltimoMesART()
    return !nombreFilter.length && !zonaFilter.length && !categoriaLicFilter.length && !bcraFilter.length && !turnoFilter.length && !disponibilidadFilter.length
      && !fuenteFilter.length && !estadoFilter.length && activeStatCards.length === 0
      && creacionDesde === def.desde && creacionHasta === def.hasta
      && (leadsVisibles === null || leadsVisibles.length === filteredLeads.length)
  }, [nombreFilter, zonaFilter, categoriaLicFilter, bcraFilter, turnoFilter, disponibilidadFilter, fuenteFilter, estadoFilter, activeStatCards,
    creacionDesde, creacionHasta, leadsVisibles, filteredLeads])
  const fotoAnteriorLeads = useFotoSemanaAnterior('leads', {
    contactadoSellium: stats.contactadoSellium,
    aptos: stats.aptos,
    listoEmparejar: stats.listoEmparejar,
    convocatoria: stats.convocatoria,
    enZonaSegura: stats.enZonaSegura,
    autoPueblo: stats.autoPueblo,
    gestionFlota: stats.gestionFlota,
    recontacto: stats.recontacto,
    docsEnCurso: stats.docsEnCurso,
    docsCompletados: stats.docsCompletados,
  }, !loading && leads.length > 0 && vistaPorDefecto)
  const fotoAnterior = vistaPorDefecto ? fotoAnteriorLeads : null

  // ---------- HANDLERS ----------
  /** La lista trae solo algunas columnas: el detalle, la edición y la conversión piden el lead completo. */
  async function conLeadCompleto(lead: Lead, accion: (completo: Lead) => void | Promise<void>) {
    let completo: Lead
    try {
      completo = await leadCompleto(lead)
    } catch (err) {
      console.error('No se pudo cargar el lead completo:', err)
      showError('Error', 'No se pudo cargar el lead')
      return
    }
    await accion(completo)
  }

  function handleOpenDetails(lead: Lead) {
    void conLeadCompleto(lead, completo => {
      setSelectedLead(completo)
      setShowDetailsModal(true)
    })
  }

  // Abierto desde la ficha de Distribución en mapa: /leads?editar=<id> abre el
  // formulario de edición de ese lead apenas cargan los leads.
  const editarDesdeUrlRef = useRef(new URLSearchParams(window.location.search).get('editar'))
  useEffect(() => {
    const id = editarDesdeUrlRef.current
    if (!id || loading) return
    editarDesdeUrlRef.current = null
    const url = new URL(window.location.href)
    url.searchParams.delete('editar')
    window.history.replaceState(window.history.state, '', url.pathname + url.search)
    if (!canEdit) {
      showWarning('No tenés permiso para editar leads')
      return
    }
    const lead = leads.find(l => l.id === id)
    if (lead) {
      handleOpenEdit(lead)
      return
    }
    // Fuera del rango de Creación descargado: se pide ese lead solo, con los mismos
    // filtros de la lista (sede y proceso)
    void (async () => {
      const { data, error } = await aplicarFiltroSede(
        (supabase.from('leads') as any)
          .select(COLUMNAS_LISTA)
          .or('proceso.is.null,proceso.not.in.(Convertido,Reingreso,"Ya era conductor")')
          .eq('id', id),
        'sede_id'
      ).maybeSingle()
      if (error) console.error('[Leads] No se pudo leer el lead para editar:', error)
      if (data) handleOpenEdit(data as Lead)
      else showWarning('No se encontró el lead para editar')
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, loading])

  function handleOpenEdit(lead: Lead) {
    void conLeadCompleto(lead, completo => {
      setSelectedLead(completo)
      setFormData(leadToFormData(completo))
      setEditErrors({})
      setShowEditModal(true)
    })
  }

  function handleOpenCreate() {
    setFormData({ ...emptyFormData })
    setEditErrors({})
    setShowCreateModal(true)
  }

  function handleOpenDelete(lead: Lead) {
    setSelectedLead(lead)
    setShowDeleteModal(true)
  }

  // Abrir la ficha de un lead por enlace: /leads?lead=<id>
  // (lo usa Integraciones > 2Chat para "Ver lead" en una pestaña nueva)
  const leadDeEnlaceAbierto = useRef(false)
  useEffect(() => {
    if (leadDeEnlaceAbierto.current) return
    const leadId = new URLSearchParams(window.location.search).get('lead')
    if (!leadId) return
    leadDeEnlaceAbierto.current = true
    void (async () => {
      const { data, error } = await supabase.from('leads').select('*').eq('id', leadId).maybeSingle()
      if (error || !data) {
        Alerta.fire('Lead no encontrado', 'El enlace no corresponde a un lead existente.', 'warning')
        return
      }
      handleOpenDetails(data as Lead)
    })()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps


  // Calcula la ubicacion desde la direccion justo despues de guardar (evento),
  // cuando el formulario no trajo un pin. Si Google falla, el lead queda sin
  // punto y lo retoman el proceso del modulo o el boton de administrador.
  async function ubicarLeadGuardado(lead: Lead) {
    try {
      await loadGoogleMapsAPI()
      if (await geocodificarYGuardarDireccion(lead)) loadLeads()
    } catch (err) {
      console.error('[Leads] Error ubicando lead guardado:', err)
    }
  }

  /**
   * Valida y normaliza los celulares antes de guardar (+549 + area + numero).
   * Al editar solo se exige el formato si el numero cambio: un lead viejo con
   * el telefono mal cargado no tiene que trabar la edicion de otros campos.
   * Devuelve false (y marca el error) si alguno es invalido.
   */
  function prepararTelefonos(fields: Record<string, unknown>, original: Lead | null): boolean {
    const errores: Record<string, string> = {}
    for (const campo of ['phone', 'telefono_secundario'] as const) {
      const valor = String(fields[campo] ?? '').trim()
      if (!valor) continue
      if (original && valor === String(original[campo] || '').trim()) continue
      const normalizado = normalizarCelularAR(valor)
      if (normalizado) fields[campo] = normalizado
      else errores[campo] = validarCelularAR(valor) || 'Celular invalido'
    }
    setEditErrors(errores)
    if (Object.keys(errores).length === 0) return true
    const etiquetas: Record<string, string> = { phone: 'Teléfono (WhatsApp)', telefono_secundario: 'Teléfono secundario' }
    Alerta.fire(
      'Celular inválido',
      Object.entries(errores).map(([campo, msg]) => `${etiquetas[campo]}: ${msg}`).join('<br>'),
      'warning'
    )
    return false
  }

  /**
   * Sin referido no se guarda embajador. Guardar no exige obligatorios (ni el
   * embajador ni el contacto de emergencia): eso lo pide recién la conversión a
   * conductor (validarCamposConversion).
   */
  function limpiarEmbajador(fields: Record<string, unknown>): void {
    if (fields.referido !== true) fields.embajador_id = null
  }

  /** Consulta el BCRA del lead recién guardado sin esperar la vuelta de 5 minutos. */
  function consultarBcraAhora(leadId: string, nombre: unknown) {
    void pedirConsultaBcra(leadId).then(estado => {
      if (estado !== 'ok' && estado !== 'invalido') return
      showInfo('BCRA consultado', `Se actualizó el BCRA de ${String(nombre || 'el lead')}`)
      loadLeads()
    })
  }

  async function handleSaveCreate() {
    const fields = formDataToDbFields(formData)
    normalizarLicenciaAlGuardar(fields)
    if (!prepararTelefonos(fields, null)) return
    limpiarEmbajador(fields)
    setSaving(true)
    try {
      // Asignar sede actual (UUID) al crear
      if (sedeActual?.id) {
        fields.sede_id = sedeActual.id
        fields.sede = sedeActual.nombre
      }
      const recalcular = aplicarReglaUbicacion(fields, null)
      const { data: creado, error: err } = await supabase.from('leads').insert(fields).select('id').single()
      if (err) throw err
      showSuccess('Lead creado', 'El lead se registró correctamente')
      setShowCreateModal(false)
      loadLeads()
      if (recalcular && creado?.id) void ubicarLeadGuardado({ ...(fields as Partial<Lead>), id: creado.id } as Lead)
      if (creado?.id && cambioDatosBcra(fields, null)) consultarBcraAhora(creado.id, fields.nombre_completo)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo crear el lead'
      showError('Error', msg)
    } finally {
      setSaving(false)
    }
  }

  async function handleSaveEdit() {
    if (!selectedLead) return
    const fields = formDataToDbFields(formData)
    normalizarLicenciaAlGuardar(fields)
    if (!prepararTelefonos(fields, selectedLead)) return
    limpiarEmbajador(fields)
    setSaving(true)
    try {
      // Resolver sede_id si el campo sede texto cambió
      const textoSede = (formData.sede || '').trim().toLowerCase()
      if (textoSede && sedes.length > 0) {
        const sedeMatch = sedes.find(s => s.nombre?.toLowerCase() === textoSede || s.codigo?.toLowerCase() === textoSede)
        if (sedeMatch) {
          fields.sede_id = sedeMatch.id
          fields.sede = sedeMatch.nombre
        }
      }
      const recalcular = aplicarReglaUbicacion(fields, selectedLead)
      // Estado cambiado a mano desde el formulario: igual que el selector de la lista, se marca
      // estado_manual_at para que ni el cálculo automático ni el bot de documentos lo pisen.
      if ('estado_de_lead' in fields && (fields.estado_de_lead || null) !== (selectedLead.estado_de_lead || null)) {
        fields.estado_manual_at = new Date().toISOString()
      }
      const { error: err } = await supabase.from('leads').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', selectedLead.id)
      if (err) throw err
      showSuccess('Lead actualizado', 'Los cambios se guardaron correctamente')
      setShowEditModal(false)
      loadLeads()
      if (recalcular) void ubicarLeadGuardado({ ...selectedLead, ...(fields as Partial<Lead>) } as Lead)
      if (cambioDatosBcra(fields, selectedLead)) consultarBcraAhora(selectedLead.id, fields.nombre_completo)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo actualizar'
      showError('Error', msg)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!selectedLead) return
    setSaving(true)
    try {
      const { error: err } = await supabase.from('leads').delete().eq('id', selectedLead.id)
      if (err) throw err
      showSuccess('Lead eliminado', 'El registro fue eliminado')
      setShowDeleteModal(false)
      setSelectedLead(null)
      loadLeads()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo eliminar'
      showError('Error', msg)
    } finally {
      setSaving(false)
    }
  }

  // ---------- CONVERTIR A CONDUCTOR ----------
  //
  // La conversion vive en ./conversionLeadAConductor. Aca queda solo la
  // presentacion: validar, avisar que falta, preguntar y contar como salio.

  async function handleConvertir(leadLista: Lead) {
    let lead: Lead
    try {
      lead = await leadCompleto(leadLista)
    } catch {
      showError('Error', 'No se pudo cargar el lead')
      return
    }
    const camposFaltantes = validarCamposConversion(lead)

    if (camposFaltantes.length > 0) {
      await Alerta.fire({
        icon: 'warning',
        title: 'Faltan campos obligatorios',
        html: `<p>Para convertir a conductor se requieren los siguientes campos:</p>
          <ul style="text-align:left; margin-top:8px; color:#DC2626;">
            ${camposFaltantes.map(c => `<li>${c}</li>`).join('')}
          </ul>
          <p style="margin-top:12px; font-size:13px; color:#6B7280;">Edite el lead para completar estos datos antes de convertirlo.</p>`,
        confirmButtonText: 'Entendido'
      })
      return
    }

    const nombre = lead.nombre_completo || 'Sin nombre'
    const dni = lead.dni || 'Sin DNI'

    // El duplicado se resuelve ANTES de preguntar: si el conductor ya existe no
    // se pide confirmacion, se avisa que se va a fusionar.
    const conductorExistente = await buscarConductorExistente(lead)
    const esFusion = !!conductorExistente
    // Si el lead está en rojo en el BCRA, la excepción con su motivo (ingresoBcra.ts)
    let excepcionBcra: ExcepcionBcra | null = null

    if (esFusion && conductorExistente) {
      const pedido = await pedirExcepcionBcra(lead.id, conductorExistente)
      if (!pedido.seguir) return
      excepcionBcra = pedido.excepcion
      // Mensaje informativo no bloqueante: se muestra mientras la fusion se ejecuta
      const ce = conductorExistente
      Alerta.fire({
        icon: 'info',
        title: 'El conductor ya existe',
        html: `
          <p>Se realizará la fusión de datos de este lead con el conductor existente.</p>
          <div style="text-align:left; padding:12px; background:#f0f9ff; border:1px solid #bae6fd; border-radius:8px; margin-top:12px;">
            <p style="margin:4px 0;"><strong>Nombre:</strong> ${ce.nombres || ''} ${ce.apellidos || ''}</p>
            <p style="margin:4px 0;"><strong>DNI:</strong> ${ce.numero_dni || '-'}</p>
            <p style="margin:4px 0;"><strong>CUIT:</strong> ${ce.numero_cuit || '-'}</p>
            <p style="margin:4px 0;"><strong>Teléfono:</strong> ${ce.telefono_contacto || '-'}</p>
            <p style="margin:4px 0;"><strong>Email:</strong> ${ce.email || '-'}</p>
            <p style="margin:4px 0;"><strong>Dirección:</strong> ${ce.direccion || '-'}</p>
          </div>
          <p style="margin-top:12px; font-size:13px; color:#6B7280;">Solo se completarán los campos vacíos del conductor con los datos del lead. Si estaba de baja se reactiva y el lead queda como «Reingreso» (no cuenta como conversión).</p>
        `,
        showConfirmButton: false,
        allowOutsideClick: false,
        didOpen: () => { Alerta.showLoading() },
      })
    } else {
      // Flujo normal: confirmar creación
      const result = await Alerta.fire({
        icon: 'question',
        title: 'Convertir Lead a Conductor',
        html: `
          <p>Se creará un nuevo conductor con los datos de este lead:</p>
          <div style="text-align:left; padding:12px; background:#f9fafb; border-radius:8px; margin-top:12px;">
            <p style="margin:4px 0;"><strong>Nombre:</strong> ${nombre}</p>
            <p style="margin:4px 0;"><strong>DNI:</strong> ${dni}</p>
            <p style="margin:4px 0;"><strong>Teléfono:</strong> ${lead.phone || '-'}</p>
            <p style="margin:4px 0;"><strong>Zona:</strong> ${lead.zona || '-'}</p>
            <p style="margin:4px 0;"><strong>Turno:</strong> ${lead.turno || '-'}</p>
          </div>
          <p style="margin-top:12px; color:#92400e; font-size:13px;">El lead se marcará como "Convertido".</p>
        `,
        showCancelButton: true,
        confirmButtonText: 'Convertir',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#16a34a',
      })

      if (!result.isConfirmed) return
      const pedido = await pedirExcepcionBcra(lead.id, null)
      if (!pedido.seguir) return
      excepcionBcra = pedido.excepcion
    }

    setSaving(true)
    try {
      const res = await convertirLeadAConductor({
        lead,
        catalogos: { estadosLicencia, tiposLicencia, nacionalidades, estadosCiviles, categoriasLicencia },
        usuario: profile?.full_name || 'Sistema',
        sedeFallbackId: sedeActual?.id,
        conductorExistente,
        origen: 'leads',
        excepcionBcra,
      })

      if (esFusion) Alerta.close()
      const msgExito = !esFusion
        ? `El lead "${nombre}" fue convertido a conductor exitosamente.`
        : res.reactivado
          ? `El conductor fue reactivado (ACTIVO) y el lead "${nombre}" quedó como Reingreso.`
          : `El lead "${nombre}" ya era un conductor activo: se completaron sus datos.`
      showSuccess(!esFusion ? 'Convertido' : res.reactivado ? 'Reingreso' : 'Ya era conductor', msgExito)
      if (res.avisoCarpeta) showWarning('Documentos de Drive', res.avisoCarpeta)
      if (!res.trazaBcraGuardada) avisarTrazaBcra()
      loadLeads()
    } catch (err) {
      if (esFusion) Alerta.close()
      const msg = err instanceof Error ? err.message : 'No se pudo convertir el lead a conductor'
      showError('Error', msg)
    } finally {
      setSaving(false)
    }
  }

  // ---------- REACTIVAR CONDUCTOR (el lead ya fue conductor) ----------
  //
  // Usa el conductor que detectó el indicador «Ya fue conductor» (por DNI,
  // teléfono o nombre). No crea un conductor nuevo: completa los datos vacíos,
  // lo pasa a ACTIVO con fecha de reincorporación y deja el lead como
  // «Reingreso», que no suma como conversión de marketing.
  async function handleReactivar(leadLista: Lead, previo: CoincidenciaConductor) {
    let lead: Lead
    try {
      lead = await leadCompleto(leadLista)
    } catch {
      showError('Error', 'No se pudo cargar el lead')
      return
    }
    const { data: conductor, error: errC } = await supabase
      .from('conductores').select('*').eq('id', previo.conductor.id).maybeSingle()
    if (errC || !conductor) {
      showError('Error', 'No se encontró el conductor')
      return
    }
    const c = conductor as Record<string, unknown>
    const esc = (t: unknown) => String(t ?? '-').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const r = await Alerta.fire({
      icon: 'question',
      title: 'Reactivar conductor',
      html: `
        <div style="text-align:left; padding:12px; background:#f0f9ff; border:1px solid #bae6fd; border-radius:8px;">
          <p style="margin:4px 0;"><strong>Conductor:</strong> ${esc(`${c.nombres ?? ''} ${c.apellidos ?? ''}`.trim())}</p>
          <p style="margin:4px 0;"><strong>DNI:</strong> ${esc(c.numero_dni)}</p>
          <p style="margin:4px 0;"><strong>Estado actual:</strong> ${esc(previo.estado)}</p>
          ${c.fecha_terminacion ? `<p style="margin:4px 0;"><strong>Baja:</strong> ${esc(formatFecha(String(c.fecha_terminacion).slice(0, 10)))}${c.motivo_baja ? ` · ${esc(c.motivo_baja)}` : ''}</p>` : ''}
        </div>
        <p style="margin-top:12px; font-size:13px;">Pasa a <b>ACTIVO</b> con fecha de reincorporación de hoy. Se completan los datos que le falten con los del lead.</p>
        <p style="margin-top:8px; font-size:13px; color:#92400e;">El lead queda como «Reingreso»: no cuenta como conversión de marketing.</p>
`,
      showCancelButton: true,
      confirmButtonText: 'Reactivar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#16a34a',
    })
    if (!r.isConfirmed) return
    const pedido = await pedirExcepcionBcra(lead.id, c)
    if (!pedido.seguir) return
    setSaving(true)
    try {
      const res = await convertirLeadAConductor({
        lead,
        catalogos: { estadosLicencia, tiposLicencia, nacionalidades, estadosCiviles, categoriasLicencia },
        usuario: profile?.full_name || 'Sistema',
        sedeFallbackId: sedeActual?.id,
        conductorExistente: c,
        origen: 'leads',
        excepcionBcra: pedido.excepcion,
      })
      showSuccess('Conductor reactivado', `${lead.nombre_completo || 'El lead'} quedó como Reingreso`)
      if (res.avisoCarpeta) showWarning('Documentos de Drive', res.avisoCarpeta)
      if (!res.trazaBcraGuardada) avisarTrazaBcra()
      loadLeads()
    } catch (err) {
      showError('Error', err instanceof Error ? err.message : 'No se pudo reactivar')
    } finally {
      setSaving(false)
    }
  }

  // ---------- EXPORT EXCEL ----------
  // Exporta los leads filtrados (mismo alcance que la tabla: stat card + filtros
  // de columna, no solo la pagina visible) con todos los campos que muestra el
  // modal de detalle (LeadDetailView).
  // Las 14 columnas historicas se mantienen al inicio y en el mismo orden para no
  // romper planillas que las consumen por posicion; los campos del detalle se
  // agregan a continuacion, agrupados como en el modal.
  async function handleExportExcel() {
    try {
      Alerta.fire({
        title: 'Generando Excel...',
        html: `<p>${filteredLeads.length} leads</p>`,
        allowOutsideClick: false,
        didOpen: () => Alerta.showLoading(),
      })
      const XLSX = await import('xlsx')
      // La lista trae solo algunas columnas: para el Excel se piden completos
      const completos = await leadsCompletos(filteredLeads.map(l => l.id))
      const data = filteredLeads.map(base => {
        const l = completos.get(base.id) ?? base
        const zonaRestringida = leadsEnZona.get(l.id) || ''
        const tieneCoordenadas = l.latitud != null && l.longitud != null
        return {
          // --- Columnas historicas (orden original, no mover) ---
          'Fecha': formatDate(l.created_at),
          'Nombre': l.nombre_completo || '',
          'DNI': l.dni || '',
          'Teléfono': l.phone || '',
          'Email': l.email || '',
          'Proceso': l.proceso || '',
          'Entrevista IA': l.entrevista_ia || '',
          'Disponibilidad': l.disponibilidad || '',
          'Zona': l.zona || '',
          'Turno': l.turno || '',
          'Licencia': l.licencia || '',
          'Venc. Licencia': formatDateOnly(l.vencimiento_licencia),
          'Fuente': l.fuente_de_lead || '',
          'Fuente Pauta': l.fuente_pauta || '',
          'Id Fuente': l.id_fuente || '',
          'Observaciones': l.observaciones || '',

          // --- Datos personales (detalle) ---
          'ID': l.id,
          'CUIT': l.cuit || '',
          'Edad': l.edad ?? '',
          'Fecha Nacimiento': formatDateOnly(l.fecha_de_nacimiento),
          'Nacionalidad': l.nacionalidad || '',
          'Estado Civil': l.estado_civil || '',
          'Antecedentes Penales': siNoLabel(l.antecedentes_penales),
          'Experiencia Previa': l.experiencia_previa || '',
          'Experiencia Manejo': l.experiencia_manejo || '',
          'BCRA': l.bcra || '',

          // --- Contacto y direccion (detalle) ---
          'Teléfono secundario': l.telefono_secundario || '',
          'Dirección': l.direccion || '',
          'Zona Restringida': tieneCoordenadas ? (zonaRestringida ? 'Sí' : 'No') : '',
          'Nombre Zona Restringida': zonaRestringida,

          // --- Proceso y evaluacion (detalle) ---
          'Estado de Lead': l.estado_de_lead ? displayEstadoLead(l.estado_de_lead) : '',
          'Motivo Desinterés': l.estado_de_lead === 'No le interesa' ? clasificarMotivoDesinteres(l.causal_de_cierre) : '',
          'Detalle Motivo Desinterés': l.motivo_desinteres || '',
          'Motivo Descarte': motivoDescarteVisible(l),
          'Causal de Cierre': l.causal_de_cierre || '',
          'Capitán': l.entrevistador_asignado || '',
          'Detalle Hireflix': l.resumen_hireflix || '',

          // --- Documentacion (detalle) ---
          'Nro. Licencia': l.numero_licencia || '',
          'Categoría Licencia': l.categoria_licencia === 'Otros' ? `Otros: ${l.categoria_licencia_otra || ''}` : l.categoria_licencia || '',
          'Fecha Obtención Categoría': formatDateOnly(l.fecha_categoria_licencia),
          'Fecha Obtención B1': formatDateOnly(l.fecha_licencia_b1),
          'Fecha Obtención D1': formatDateOnly(l.fecha_licencia_d1),
          'Categorías Licencia (histórico)': l.categorias_licencia?.length ? l.categorias_licencia.join(', ') : '',
          'Estado Licencia': l.estado_licencia || '',
          'Tipo Licencia': l.tipo_licencia || '',
          'RNR': l.rnr || '',
          'Monotributo': l.monotributo || '',
          'CBU': l.cbu || '',
          'Cta. Cabify': l.cuenta_cabify || '',
          'Cta. DiDi': l.cuenta_didi || '',

          // --- Contacto de emergencia (detalle) ---
          'Contacto Emergencia': l.datos_de_emergencia || l.contacto_de_emergencia || '',
          'Teléfono Emergencia': l.telefono_emergencia || '',
          'Parentesco Emergencia': l.parentesco_emergencia || '',
          'Dirección Emergencia': l.direccion_emergencia || '',
          'Verificación Emergencia': siNoLabel(l.verificacion_emergencia),
        }
      })
      const ws = XLSX.utils.json_to_sheet(data)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Leads')
      XLSX.writeFile(wb, `leads_export_${hoyART()}.xlsx`)
      Alerta.close()
    } catch {
      showError('Error', 'No se pudo exportar')
    }
  }

  // ---------- CARGA MASIVA EXCEL ----------
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Mapeo formato Damaro: columna Excel → columna DB
  const DAMARO_TO_DB_MAP: Record<string, string> = {
    'NOMBRE': 'nombre_completo',
    'CIUDAD': 'sede',
    'DNI': 'dni',
    'CELULAR': 'phone',
    'OBSERVACIONES': 'observaciones',
    'FEEDBACK DAMARO': '_feedback_damaro',
  }

  // Mapeo estricto formato original: columna Excel → columna DB
  const EXCEL_TO_DB_MAP: Record<string, string> = {
    'Fecha': 'fecha_carga',
    'NOMBRE CANDIDATO': 'nombre_completo',
    'CONTACTO': 'phone',
    'PROCESO': 'proceso',
    'ENTREVISTA IA': 'entrevista_ia',
    'INDUCCIÓN': 'induccion',
    'DISPONIBILIDAD': 'disponibilidad',
    'DIRECCIÓN': 'direccion',
    'DIRECCION COMPLEMENTARIA': 'direccion_complementaria',
    'ZONA': 'zona',
    'TURNO': 'turno',
    'N° DNI': 'dni',
    'EXP.': 'experiencia_previa',
    'EDAD': 'edad',
    'FECHA DE NACIMIENTO': 'fecha_de_nacimiento',
    'DNI': 'dni_archivo',
    'D1': 'd1',
    'LICENCIA - CLASES': 'licencia',
    'VENCIMIENTO LICENCIA': 'vencimiento_licencia',
    'RNR': 'rnr',
    'FECHA RNR': 'fecha_rnr',
    'CERTIFICADO DIRECCIÓN': 'certificado_direccion',
    'CTA CABIFY': 'cuenta_cabify',
    'CTA DIDI': 'cuenta_didi',
    'COCHERA': 'cochera',
    'RUEDA': 'rueda',
    'MONOTRIBUTO': 'monotributo',
    'CORREO': 'email',
    'OBSERVACIONES': 'observaciones',
    'PROCEDENCIA': 'fuente_de_lead',
    'ASESOR': 'agente_asignado',
    'ENTREVISTADOR': 'entrevistador_asignado',
    'DESCARTADO': 'causal_de_cierre',
    'DOMICILIO': 'clasificacion_domicilio',
    'BCRA': 'bcra',
    'CUIT': 'cuit',
    'CBU': 'cbu',
    'FECHA DE INICIO': 'fecha_de_inicio',
    'MAIL DE RESPALDO': 'mail_de_respaldo',
    'DATOS DE EMERGENCIA': 'datos_de_emergencia',
    'TEL. EMERGENCIA': 'telefono_emergencia',
    'PARENTESCO EMERGENCIA': 'parentesco_emergencia',
    'DIRECCION DE EMERGENCIA': 'direccion_emergencia',
    'Llamada de corroborrar Cont. de Emerg.': 'verificacion_emergencia',
    'LATITUD': 'latitud',
    'LONGITUD': 'longitud',
    'ESTADO DIRECCIÓN': 'estado_direccion',
    'ESTADO CIVIL': 'estado_civil',
    'NACIONALIDAD': 'nacionalidad',
  }

  function formatExcelDate(value: unknown): string | null {
    if (value == null || value === '') return null
    // Si es número (serial date de Excel), convertir
    if (typeof value === 'number') {
      const date = new Date((value - 25569) * 86400 * 1000)
      if (!isNaN(date.getTime())) {
        const y = date.getUTCFullYear()
        // Descartar años inválidos (muy antiguos o futuros lejanos)
        if (y < 1900 || y > 2100) return null
        return date.toISOString().split('T')[0]
      }
      return null
    }
    // Si es string, intentar parsear
    if (typeof value === 'string') {
      const s = value.trim()
      // Descartar basura evidente (guiones, letras sueltas, símbolos)
      if (s.length < 6 || /^[^0-9]+$/.test(s)) return null
      // Intentar parsear dd/mm/yyyy o d/m/yyyy (con posibles errores de formato)
      const match = s.match(/^(\d{1,2})\/?(\d{1,2})\/?(\d{2,5})$/)
      if (match) {
        const day = parseInt(match[1])
        const month = parseInt(match[2])
        let year = parseInt(match[3])
        // Corregir años con dígitos extra (ej: 20025 → 2025, 0205 → 2005)
        if (year > 2100) year = parseInt(String(year).substring(0, 4))
        if (year < 100) year += 2000
        if (year < 1900 || year > 2100) return null
        if (month < 1 || month > 12) return null
        if (day < 1 || day > 31) return null
        return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      }
      // Intentar formato ISO directo
      const d = new Date(s)
      if (!isNaN(d.getTime())) {
        const y = d.getFullYear()
        if (y >= 1900 && y <= 2100) return d.toISOString().split('T')[0]
      }
      // Si no se puede parsear, devolver null en vez de un string inválido
      return null
    }
    return null
  }

  function normalizeExcelValue(dbCol: string, value: unknown): unknown {
    if (value == null || value === '') return null
    // Columnas que son fechas
    const dateCols = ['fecha_carga', 'fecha_de_nacimiento', 'vencimiento_licencia', 'fecha_rnr', 'fecha_de_inicio']
    if (dateCols.includes(dbCol)) return formatExcelDate(value)
    // Columnas numéricas
    if (dbCol === 'edad') {
      const n = typeof value === 'number' ? value : Number(value)
      return !isNaN(n) && n > 0 && n < 150 ? n : null
    }
    // Lat/Lng: pueden venir como enteros sin punto decimal (ej: -347790167 → -34.7790167)
    if (dbCol === 'latitud' || dbCol === 'longitud') {
      let n = typeof value === 'number' ? value : Number(value)
      if (isNaN(n)) return null
      // Si el valor absoluto es mayor a 180, probablemente le falta el punto decimal
      if (Math.abs(n) > 180) {
        // Normalizar: dividir progresivamente hasta que esté en rango válido
        while (Math.abs(n) > 180) n = n / 10
      }
      return n
    }
    // CBU puede venir como número científico, siempre guardar como string
    if (dbCol === 'cbu') {
      if (typeof value === 'number') {
        try { return BigInt(Math.round(value)).toString() } catch { return String(value) }
      }
      return String(value).trim()
    }
    // CUIT y DNI siempre como string
    // El DNI se guarda siempre solo con números
    if (dbCol === 'dni') return String(value).trim().replace(/\D/g, '')
    if (dbCol === 'cuit') return String(value).trim()
    // Campo 'licencia' del lead: SIEMPRE solo 'Si', 'No' o null
    // - 'NO' / 'NÓ' / 'FALSE' / '0' (cualquier capitalización) → 'No'
    // - Cualquier otro valor con contenido (incluso códigos como 'A1.4', 'D1') → 'Si'
    //   (la presencia de texto/categoría implica que tiene licencia)
    // Guía: con el nombre homologado (Ali → Ali Verenzuela, etc.; ver guias.ts)
    if (dbCol === 'entrevistador_asignado') return homologarGuia(String(value))
    if (dbCol === 'licencia') {
      if (typeof value === 'boolean') return value ? 'Si' : 'No'
      const s = String(value).trim()
      if (!s) return null
      const upper = s.toUpperCase()
      if (upper === 'NO' || upper === 'NÓ' || upper === 'FALSE' || upper === '0') return 'No'
      return 'Si'
    }
    // Columnas boolean en la DB: convertir "Si"/"No"/"TRUE"/"FALSE" a true/false
    const boolCols = ['verificacion_emergencia', 'antecedentes_penales', 'acepta_oferta', 'cerrado_timeout_wpp']
    if (boolCols.includes(dbCol)) {
      if (typeof value === 'boolean') return value
      const s = String(value).trim().toUpperCase()
      if (s === 'SI' || s === 'SÍ' || s === 'TRUE' || s === '1') return true
      if (s === 'NO' || s === 'FALSE' || s === '0') return false
      return null
    }
    return String(value).trim()
  }

  async function handleCargaMasiva(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    // Reset el input para permitir cargar el mismo archivo de nuevo
    if (fileInputRef.current) fileInputRef.current.value = ''
    if (!file) return

    try {
      // Mostrar loading mientras se lee y procesa el archivo
      Alerta.fire({
        title: 'Leyendo archivo...',
        html: `<p>${file.name}</p>`,
        allowOutsideClick: false,
        didOpen: () => Alerta.showLoading(),
      })
      const XLSX = await import('xlsx')
      const buffer = await file.arrayBuffer()
      // leerLibroExcel: igual que XLSX.read salvo para "xls" que son HTML (Sellium),
      // que se decodifican con su charset para no romper las tildes.
      const wb = leerLibroExcel(XLSX, buffer)
      const ws = wb.Sheets[wb.SheetNames[0]]
      let jsonData = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: null })

      if (jsonData.length === 0) {
        showError('Error', 'El archivo está vacío o no tiene datos.')
        return
      }

      // Detectar si la primera fila es un título/banner (headers son todos __EMPTY)
      // En ese caso, re-parsear saltando la primera fila para que los headers reales se usen
      const rawHeaders = Object.keys(jsonData[0])
      const allEmpty = rawHeaders.every(h => h.startsWith('__EMPTY') || h.trim() === '' || h === 'null')
      if (allEmpty && jsonData.length > 1) {
        jsonData = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: null, range: 1 })
        if (jsonData.length === 0) {
          showError('Error', 'El archivo está vacío o no tiene datos.')
          return
        }
      }

      Alerta.close() // Cerrar loading de lectura

      // Obtener headers del Excel, trimear espacios (excluir columnas vacías, null, y __EMPTY)
      const excelHeadersRaw = Object.keys(jsonData[0]).filter(h =>
        h != null && h !== 'null' && h.trim() !== '' && !h.startsWith('__EMPTY')
      )
      // Crear mapa de header trimmed -> header original para acceder a los datos
      const headerTrimMap = new Map<string, string>()
      for (const h of excelHeadersRaw) {
        headerTrimMap.set(h.trim(), h)
      }
      const excelHeaders = [...headerTrimMap.keys()]

      // Re-mapear jsonData para usar headers trimmed
      jsonData = jsonData.map(row => {
        const newRow: Record<string, unknown> = {}
        for (const [trimmed, original] of headerTrimMap.entries()) {
          newRow[trimmed] = row[original]
        }
        return newRow
      })

      // Formato Sellium (reporte del CRM): se detecta ANTES que Damaro porque también
      // trae una columna "Nombre". Tiene su propio flujo de crear/actualizar por teléfono o correo.
      if (esFormatoSellium(excelHeaders)) {
        const escribio = await procesarCargaSellium({
          filas: jsonData,
          headers: excelHeaders,
          sedes,
        })
        if (escribio) loadLeads()
        return
      }

      // Detectar formato usando columnas EXCLUSIVAS de cada formato
      // Damaro tiene: NOMBRE, CIUDAD, CELULAR, FEEDBACK DAMARO (no existen en Original)
      // Original tiene: NOMBRE CANDIDATO, CONTACTO, PROCESO (no existen en Damaro)
      const headersNorm = excelHeaders.map(h => h.trim().toUpperCase())
      const columnasExclusivasDamaro = ['NOMBRE', 'CELULAR', 'CIUDAD', 'FEEDBACK DAMARO']
      const isDamaro = columnasExclusivasDamaro.some(c => headersNorm.includes(c.toUpperCase()))
      const originalKeys = Object.keys(EXCEL_TO_DB_MAP)

      // Para formato Damaro: solo validar que haya al menos NOMBRE o DNI (los campos son flexibles)
      // Para formato Original: validación estricta como antes
      if (isDamaro) {
        const tieneNombre = headersNorm.includes('NOMBRE')
        const tieneDni = headersNorm.includes('DNI')
        if (!tieneNombre && !tieneDni) {
          showError('Error', 'El archivo formato Damaro debe tener al menos la columna NOMBRE o DNI.')
          return
        }
      } else {
        const columnasNoReconocidas = excelHeaders.filter(h => !originalKeys.includes(h))
        const columnasFaltantes = originalKeys.filter(h => !excelHeaders.includes(h))

        if (columnasNoReconocidas.length > 0 || columnasFaltantes.length > 0) {
          let html = '<div style="text-align: left; font-size: 13px; max-height: 350px; overflow-y: auto;">'
          html += '<p style="font-weight: 600; color: #2563EB; margin-bottom: 8px;">Formato detectado: <strong>Original</strong></p>'
          if (columnasNoReconocidas.length > 0) {
            html += '<p style="font-weight: 600; color: #EF4444; margin-bottom: 6px;">Columnas no reconocidas en el Excel:</p>'
            html += '<ul style="margin: 0 0 12px 0; padding-left: 20px;">'
            html += columnasNoReconocidas.map(c => `<li>${c}</li>`).join('')
            html += '</ul>'
          }
          if (columnasFaltantes.length > 0) {
            html += '<p style="font-weight: 600; color: #F59E0B; margin-bottom: 6px;">Columnas faltantes en el Excel:</p>'
            html += '<ul style="margin: 0 0 12px 0; padding-left: 20px;">'
            html += columnasFaltantes.map(c => `<li>${c}</li>`).join('')
            html += '</ul>'
          }
          html += '<p style="color: #6B7280; margin-top: 8px;">Todas las columnas del Excel deben coincidir exactamente con el formato esperado.</p>'
          html += '</div>'

          Alerta.fire({
            title: 'Columnas incorrectas',
            html,
            icon: 'error',
            confirmButtonText: 'Entendido',
            width: 520,
          })
          return
        }
      }

      // Mapear datos Excel → DB (excluyendo filas completamente vacías)
      // Para Damaro: crear mapa de header real del Excel -> header esperado (case-insensitive)
      let resolveHeader: (key: string) => string | undefined
      if (isDamaro) {
        const headerMap = new Map<string, string>()
        for (const realHeader of excelHeaders) {
          const upper = realHeader.trim().toUpperCase()
          for (const damaroKey of Object.keys(DAMARO_TO_DB_MAP)) {
            if (upper === damaroKey.toUpperCase()) {
              headerMap.set(damaroKey, realHeader)
              break
            }
          }
        }
        resolveHeader = (key: string) => headerMap.get(key)
      } else {
        resolveHeader = (key: string) => key
      }

      const nombreCol = isDamaro ? (resolveHeader('NOMBRE') || 'NOMBRE') : 'NOMBRE CANDIDATO'
      const dniCol = isDamaro ? (resolveHeader('DNI') || 'DNI') : 'N° DNI'
      const activeMap = isDamaro ? DAMARO_TO_DB_MAP : EXCEL_TO_DB_MAP

      const dbRows = jsonData
        .filter(row => {
          const nombre = row[nombreCol]
          const dni = row[dniCol]
          return (nombre != null && String(nombre).trim() !== '') ||
                 (dni != null && String(dni).trim() !== '')
        })
        .map(row => {
          const dbRow: Record<string, unknown> = {}
          for (const [excelCol, dbCol] of Object.entries(activeMap)) {
            if (dbCol === '_feedback_damaro') continue
            const realCol = isDamaro ? resolveHeader(excelCol) : excelCol
            if (!realCol || !(realCol in row)) continue
            dbRow[dbCol] = normalizeExcelValue(dbCol, row[realCol])
          }

          // Formato original: la categoría sale del texto de "LICENCIA - CLASES" (o de la
          // columna D1). El texto se pierde al normalizar `licencia` a Si/No, por eso se lee
          // de la fila (ver licenciaLead.ts).
          if (!isDamaro) {
            const desdeTexto = categoriaDesdeTexto(row['LICENCIA - CLASES'] == null ? null : String(row['LICENCIA - CLASES']))
              ?? (dbRow.d1 && estadoLicencia(String(dbRow.d1)) === 'si' ? { categoria: 'D1' as const, otra: null } : null)
            if (desdeTexto && dbRow.licencia !== 'No') {
              dbRow.licencia = 'Si'
              dbRow.categoria_licencia = desdeTexto.categoria
              dbRow.categoria_licencia_otra = desdeTexto.otra
              dbRow.d1 = d1DesdeCategoria(desdeTexto.categoria, desdeTexto.otra)
            }
          }

          // Formato Damaro: concatenar FEEDBACK DAMARO en observaciones y setear fuente
          if (isDamaro) {
            const obsCol = resolveHeader('OBSERVACIONES')
            const feedbackCol = resolveHeader('FEEDBACK DAMARO')
            const obs = obsCol && row[obsCol] != null ? String(row[obsCol]).trim() : ''
            const feedback = feedbackCol && row[feedbackCol] != null ? String(row[feedbackCol]).trim() : ''
            if (obs && feedback) {
              dbRow.observaciones = `${obs}\n\nFeedback Damaro: ${feedback}`
            } else if (feedback) {
              dbRow.observaciones = `Feedback Damaro: ${feedback}`
            } else if (obs) {
              dbRow.observaciones = obs
            }
            dbRow.fuente_de_lead = 'DAMARO'
            dbRow.estado_de_lead = 'Apto - Hireflix'
          }

          // Asignar sede: para Damaro usar CIUDAD para buscar la sede correcta
          if (isDamaro) {
            const ciudadCol = resolveHeader('CIUDAD')
            const ciudad = ciudadCol && row[ciudadCol] ? String(row[ciudadCol]).trim().toLowerCase() : ''
            if (ciudad) {
              const sedeMatch = sedes.find(s => s.nombre?.toLowerCase() === ciudad || s.codigo?.toLowerCase() === ciudad)
              if (sedeMatch) {
                dbRow.sede_id = sedeMatch.id
                dbRow.sede = sedeMatch.nombre
              } else {
                // Si no matchea ninguna sede, guardar el texto y dejar sin sede_id para que se asigne después
                dbRow.sede = ciudadCol ? String(row[ciudadCol]).trim() : ''
              }
            } else if (sedeActual?.id) {
              dbRow.sede_id = sedeActual.id
              dbRow.sede = sedeActual.nombre
            }
          } else {
            if (sedeActual?.id) {
              dbRow.sede_id = sedeActual.id
              dbRow.sede = sedeActual.nombre
            }
          }

          // Calcular edad automáticamente si hay fecha de nacimiento y no hay edad
          if (dbRow.fecha_de_nacimiento && !dbRow.edad) {
            const fechaStr = String(dbRow.fecha_de_nacimiento)
            const nac = new Date(fechaStr + 'T00:00:00')
            if (!isNaN(nac.getTime())) {
              const hoy = new Date()
              let edad = hoy.getFullYear() - nac.getFullYear()
              if (hoy.getMonth() < nac.getMonth() || (hoy.getMonth() === nac.getMonth() && hoy.getDate() < nac.getDate())) {
                edad--
              }
              if (edad >= 0 && edad < 150) dbRow.edad = edad
            }
          }

          // Formatear teléfono con prefijo argentino +549
          if (dbRow.phone) {
            dbRow.phone = formatPhoneAR(dbRow.phone)
          }

          return dbRow
        })

      if (dbRows.length === 0) {
        showError('Error', 'No se encontraron filas con datos válidos en el archivo.')
        return
      }

      // ─── Validar DNI obligatorio ───
      const sinDni = dbRows
        .map((r, idx) => ({ idx: idx + 1, nombre: String(r.nombre_completo || r.nombre_completo_2 || 'Sin nombre'), dni: String(r.dni || '').trim() }))
        .filter(r => !r.dni || r.dni === 'null')
      if (sinDni.length > 0) {
        const listaItems = sinDni.length <= 30
          ? sinDni.map(r => `<li>Fila ${r.idx}: <strong>${r.nombre}</strong></li>`).join('')
          : sinDni.slice(0, 30).map(r => `<li>Fila ${r.idx}: <strong>${r.nombre}</strong></li>`).join('')
            + `<li style="color:#9CA3AF;">... y ${sinDni.length - 30} más</li>`
        Alerta.fire({
          title: `${sinDni.length} lead${sinDni.length > 1 ? 's' : ''} sin DNI`,
          html: `
            <div style="text-align:left;font-size:13px;">
              <p style="margin-bottom:8px;color:#6B7280;">Todos los leads deben tener DNI para poder ser cargados.</p>
              <div style="max-height:280px;overflow-y:auto;">
                <ul style="margin:0;padding-left:20px;list-style:disc;">${listaItems}</ul>
              </div>
              <p style="margin-top:12px;color:#EF4444;font-weight:600;">Corrige el archivo y vuelve a intentar.</p>
            </div>
          `,
          icon: 'error',
          confirmButtonText: 'Entendido',
          width: 520,
        })
        return
      }

      // ─── Detectar duplicados por DNI ───
      Alerta.fire({
        title: 'Verificando duplicados...',
        html: '<p>Comparando registros con la base de datos</p>',
        allowOutsideClick: false,
        didOpen: () => Alerta.showLoading(),
      })
      const excelDnis = dbRows
        .map(r => String(r.dni || '').trim())
        .filter(d => d !== '' && d !== 'null')
      const uniqueExcelDnis = [...new Set(excelDnis)]

      let duplicados: { dni: string; nombre: string }[] = []

      if (uniqueExcelDnis.length > 0) {
        // Consultar en batches de 100 DNIs (límite de Supabase para .in())
        const existingDnis = new Map<string, string>()
        for (let i = 0; i < uniqueExcelDnis.length; i += 100) {
          const dniBatch = uniqueExcelDnis.slice(i, i + 100)
          const { data: existentes } = await supabase
            .from('leads')
            .select('dni, nombre_completo')
            .in('dni', dniBatch)
          if (existentes) {
            for (const e of existentes) {
              if (e.dni) existingDnis.set(String(e.dni).trim(), e.nombre_completo || 'Sin nombre')
            }
          }
        }

        duplicados = uniqueExcelDnis
          .filter(d => existingDnis.has(d))
          .map(d => ({ dni: d, nombre: existingDnis.get(d) || 'Sin nombre' }))
      }

      Alerta.close() // Cerrar loading de verificación

      // Variable para controlar el modo de inserción
      let modoInsercion: 'insertar' | 'reemplazar' | 'duplicar' = 'insertar'

      if (duplicados.length > 0) {
        // Mostrar lista de duplicados con opciones
        const listaHtml = duplicados.length <= 20
          ? duplicados.map(d => `<li><strong>${d.nombre}</strong> — DNI: ${d.dni}</li>`).join('')
          : duplicados.slice(0, 20).map(d => `<li><strong>${d.nombre}</strong> — DNI: ${d.dni}</li>`).join('')
            + `<li style="color: var(--text-tertiary);">... y ${duplicados.length - 20} más</li>`

        const dupResult = await Alerta.fire({
          title: `${duplicados.length} lead${duplicados.length > 1 ? 's' : ''} ya existe${duplicados.length > 1 ? 'n' : ''} en la base de datos`,
          html: `
            <div style="text-align: left; font-size: 13px; max-height: 300px; overflow-y: auto;">
              <p style="margin-bottom: 8px; color: #6B7280;">Los siguientes leads del Excel ya están registrados:</p>
              <ul style="margin: 0 0 12px 0; padding-left: 20px; list-style: disc;">${listaHtml}</ul>
              <p style="margin-top: 12px; color: #6B7280; font-size: 12px;">
                Total en el archivo: <strong>${dbRows.length}</strong> registros
                (${dbRows.length - duplicados.length} nuevos + ${duplicados.length} duplicados)
              </p>
            </div>
          `,
          icon: 'warning',
          showCancelButton: true,
          showDenyButton: true,
          confirmButtonColor: '#10B981',
          denyButtonColor: '#3B82F6',
          confirmButtonText: 'Subir y reemplazar',
          denyButtonText: 'Subir y duplicar',
          cancelButtonText: 'Cancelar subida',
          width: 540,
        })

        if (dupResult.isDismissed) return
        modoInsercion = dupResult.isConfirmed ? 'reemplazar' : 'duplicar'
      } else {
        // Sin duplicados — confirmar carga normal
        const confirmResult = await Alerta.fire({
          title: '¿Estás seguro que quieres subir los datos?',
          html: `<p style="font-size: 14px;">Se cargarán <strong>${formatNumero(jsonData.length)}</strong> registros a la base de datos.</p>`,
          icon: 'question',
          showCancelButton: true,
          confirmButtonColor: '#10B981',
          confirmButtonText: 'Sí, subir datos',
          cancelButtonText: 'Cancelar',
        })
        if (!confirmResult.isConfirmed) return
      }

      // ─── Ejecutar inserción según modo ───
      const duplicadoDnis = new Set(duplicados.map(d => d.dni))
      const rowsNuevos = duplicadoDnis.size > 0
        ? dbRows.filter(r => !duplicadoDnis.has(String(r.dni || '').trim()))
        : dbRows
      const rowsDuplicados = duplicadoDnis.size > 0
        ? dbRows.filter(r => duplicadoDnis.has(String(r.dni || '').trim()))
        : []

      const BATCH_SIZE = 500
      let insertados = 0
      let actualizados = 0
      let errores = 0
      const erroresDetalle: string[] = [] // Guardar errores descriptivos (max 10)
      const totalOps = modoInsercion === 'reemplazar'
        ? rowsNuevos.length + rowsDuplicados.length
        : dbRows.length

      Alerta.fire({
        title: 'Cargando datos...',
        html: `<p>Procesando 0 de ${totalOps} registros</p>`,
        allowOutsideClick: false,
        didOpen: () => Alerta.showLoading(),
      })

      // Insertar registros nuevos
      const rowsToInsert = modoInsercion === 'reemplazar' ? rowsNuevos : dbRows
      for (let i = 0; i < rowsToInsert.length; i += BATCH_SIZE) {
        const batch = rowsToInsert.slice(i, i + BATCH_SIZE)
        const { error: insertError } = await supabase.from('leads').insert(batch as any)
        if (insertError) {
          console.error(`[CargaMasiva] Error en batch insert ${i}:`, insertError)
          // Si el batch falla, reintentar las primeras filas para identificar el error
          // y marcar el resto como error sin reintentarlas (para no demorar)
          const maxRetry = Math.min(batch.length, erroresDetalle.length < 10 ? 20 : 0)
          for (let j = 0; j < batch.length; j++) {
            if (j < maxRetry) {
              const { error: rowError } = await supabase.from('leads').insert(batch[j] as any)
              if (rowError) {
                errores++
                if (erroresDetalle.length < 10) {
                  const nombre = batch[j].nombre_completo || 'Sin nombre'
                  const dni = batch[j].dni || 'Sin DNI'
                  erroresDetalle.push(`<strong>${nombre}</strong> (DNI: ${dni}): ${rowError.message}`)
                }
              } else {
                insertados++
              }
            } else {
              errores++
            }
          }
        } else {
          insertados += batch.length
        }
        Alerta.update({
          html: `<p>Procesando ${Math.min(insertados + actualizados + errores, totalOps)} de ${totalOps} registros</p>`,
        })
      }

      // Si modo "reemplazar", actualizar los duplicados por DNI
      if (modoInsercion === 'reemplazar' && rowsDuplicados.length > 0) {
        for (const row of rowsDuplicados) {
          const dni = String(row.dni || '').trim()
          if (!dni) continue
          const updateFields: Record<string, unknown> = { ...row, updated_at: new Date().toISOString() }
          delete updateFields.dni // No actualizar el campo clave
          const { error: updateError } = await supabase
            .from('leads')
            .update(updateFields as any)
            .eq('dni', dni)
          if (updateError) {
            console.error(`[CargaMasiva] Error al actualizar DNI ${dni}:`, updateError)
            errores++
            if (erroresDetalle.length < 10) {
              const nombre = String(row.nombre_completo || 'Sin nombre')
              erroresDetalle.push(`<strong>${nombre}</strong> (DNI: ${dni}): ${updateError.message}`)
            }
          } else {
            actualizados++
          }
          if ((actualizados + errores) % 50 === 0) {
            Alerta.update({
              html: `<p>Procesando ${insertados + actualizados + errores} de ${totalOps} registros</p>`,
            })
          }
        }
      }

      Alerta.close()

      // Resultado final
      if (errores > 0) {
        const detalleHtml = erroresDetalle.length > 0
          ? `<div style="margin-top: 12px; padding: 10px; background: #FEF2F2; border: 1px solid #FECACA; border-radius: 6px; font-size: 12px; color: #991B1B; text-align: left; max-height: 200px; overflow-y: auto;">
              <p style="font-weight: 600; margin-bottom: 6px;">Detalle de errores:</p>
              <ul style="margin: 0; padding-left: 16px; list-style: disc;">
                ${erroresDetalle.map(e => `<li style="margin-bottom: 4px; word-break: break-word;">${e}</li>`).join('')}
              </ul>
              ${errores > erroresDetalle.length ? `<p style="margin-top: 6px; color: #9CA3AF;">...y ${errores - erroresDetalle.length} errores más</p>` : ''}
            </div>`
          : ''

        Alerta.fire({
          title: insertados > 0 || actualizados > 0 ? 'Carga parcial' : 'Error en la carga',
          html: `
            <div style="font-size: 14px; text-align: left;">
              ${insertados > 0 ? `<p>Insertados: <strong>${insertados}</strong></p>` : ''}
              ${actualizados > 0 ? `<p>Actualizados: <strong>${actualizados}</strong></p>` : ''}
              <p style="color: #EF4444;">Errores: <strong>${errores}</strong></p>
              ${detalleHtml}
            </div>
          `,
          icon: 'warning',
          width: 560,
        })
      } else {
        const resumenParts = []
        if (insertados > 0) resumenParts.push(`<strong>${formatNumero(insertados)}</strong> insertados`)
        if (actualizados > 0) resumenParts.push(`<strong>${formatNumero(actualizados)}</strong> actualizados`)

        await Alerta.fire({
          title: 'Carga exitosa',
          html: `<p style="font-size: 14px;">${resumenParts.join(' y ')} correctamente.</p>`,
          icon: 'success',
          confirmButtonColor: '#10B981',
        })
      }

      loadLeads()
    } catch (err) {
      Alerta.close()
      const msg = err instanceof Error ? err.message : 'Error al procesar el archivo'
      showError('Error', msg)
    }
  }

  // ---------- STAT CARD CLICK ----------
  // Se pueden combinar tarjetas (Y). Las de un mismo grupo se excluyen entre sí (no
  // hay lead que esté en dos estados a la vez): elegir una reemplaza a la otra.
  // "Descartados" y "Todos" son vistas: reemplazan a todas las demás.
  function handleStatClick(card: string) {
    setActiveStatCards(prev => {
      if (prev.includes(card)) return prev.filter(c => c !== card)
      const grupo = GRUPO_TARJETA[card]
      if (grupo === 'vista') return [card]
      return [...prev.filter(c => GRUPO_TARJETA[c] !== 'vista' && (!grupo || GRUPO_TARJETA[c] !== grupo)), card]
    })
  }

  // ---------- COLUMNS ----------
  const columns = useMemo<ColumnDef<Lead>[]>(() => {
    const leadColumns: ColumnDef<Lead>[] = [
    // 2026-10-22: sin Fuente Pauta, Id Fuente, Teléfono (ya va bajo el nombre), RNR ni
    // Cert. Dir. Después de Fuente: Guía, Cta. Cabify, Cta. DiDi, Exp. previa,
    // Exp. manejo y Edad.
    {
      id: 'fecha_creacion',
      accessorFn: (row) => row.created_at,
      // Header propio: el DataTable NO envuelve las columnas cuyo header es una
      // función, así que el filtro de fechas lo maneja el módulo y se compara
      // por día argentino (ver fechaISOART / filteredLeads).
      header: () => (
        <ExcelDateRangeFilter
          label="Creación"
          startDate={creacionDesde}
          endDate={creacionHasta}
          onRangeChange={(desde, hasta) => {
            setCreacionDesde(desde)
            setCreacionHasta(hasta)
          }}
          filterId="lead_creacion"
          openFilterId={openFilterId}
          onOpenChange={setOpenFilterId}
          // Sin "(*)": la columna queda más angosta; el filtro activo ya se ve en
          // el ícono del calendario y en "Filtros activos".
          mostrarIndicador={false}
        />
      ),
      cell: ({ row }) => {
        const { date, time } = formatDateParts(row.original.created_at)
        return (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', lineHeight: 1.25, textAlign: 'center' }}>
            <span>{date}</span>
            {time && <span>{time}</span>}
          </div>
        )
      },
      size: 120,
      meta: { cellAlign: 'center' },
      enableSorting: true,
    },
    {
      id: 'nombre',
      accessorFn: (row) => row.nombre_completo || '-',
      size: 220,
      maxSize: 240,
      header: () => (
        <ExcelColumnFilter
          label="Candidato"
          options={uniqueNombres}
          selectedValues={nombreFilter}
          onSelectionChange={setNombreFilter}
          filterId="lead_nombre"
          openFilterId={openFilterId}
          onOpenChange={setOpenFilterId}
          selectAll
        />
      ),
      cell: ({ row }) => {
        const nombre = (row.original.nombre_completo || '-').toUpperCase()
        const phone = row.original.phone || ''
        const direccion = row.original.direccion || ''
        const alertaRecontacto = tieneAlertaRecontacto(row.original.observaciones)
        const zonaRestringida = leadsEnZona.get(row.original.id)
        const enZonaRestringida = !!zonaRestringida
        const tieneCoordenadas = row.original.latitud != null && row.original.longitud != null

        return (
          <div
            title={enZonaRestringida ? `Zona Restringida: ${zonaRestringida}` : tieneCoordenadas ? 'Zona Aprobada' : undefined}
            style={{
              // Zona restringida: solo la raya roja (sin fondo), para no agrandar la fila
              borderLeft: `3px solid ${enZonaRestringida ? 'var(--color-primary)' : 'transparent'}`,
              padding: '2px 8px',
              borderRadius: 'var(--radius-sm)',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                <a
                  href={`/leads?id=${row.original.id}`}
                  onClick={(e) => {
                    if (!e.ctrlKey && !e.metaKey) {
                      e.preventDefault()
                      handleOpenDetails(row.original)
                    }
                  }}
                  title={nombre}
                  style={{
                    fontWeight: 600, color: enZonaRestringida ? 'var(--badge-red-text)' : 'var(--text-primary)',
                    textDecoration: 'none', fontSize: '12px',
                    display: 'block', maxWidth: '220px',
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}
                >
                  {nombre}
                </a>
                {alertaRecontacto && (
                  <span
                    className="lead-alerta-recontacto"
                    title={row.original.observaciones || 'Se está intentando comunicar nuevamente'}
                    style={{
                      display: 'inline-flex', alignItems: 'center', flexShrink: 0,
                      color: 'var(--color-primary)', cursor: 'default',
                    }}
                  >
                    <Bell size={14} />
                  </span>
                )}
                {(() => {
                  const previo = leadsConductorPrevio.get(row.original.id)
                  if (!previo) return null
                  return (
                    <button
                      type="button"
                      className="lead-alerta-conductor"
                      onClick={(e) => { e.stopPropagation(); verConductorPrevio(row.original, previo) }}
                      title={`${previo.activo ? 'Ya es conductor' : 'Ya fue conductor'} (${previo.estado}) · coincide por ${previo.por}`}
                      style={{
                        display: 'inline-flex', alignItems: 'center', flexShrink: 0, padding: 0, border: 'none',
                        background: 'none', cursor: 'pointer',
                        color: previo.por === 'nombre' ? 'var(--text-tertiary)' : '#2563eb',
                      }}
                    >
                      <IdCard size={15} />
                    </button>
                  )
                })()}
                {row.original.bcra_nivel === 'rojo' && !row.original.bcra_error && (
                  <button
                    type="button"
                    className="lead-alerta-bcra"
                    onClick={(e) => { e.stopPropagation(); handleOpenDetails(row.original) }}
                    title={`BCRA en rojo${row.original.bcra_nivel_motivo ? `: ${row.original.bcra_nivel_motivo}` : ''}`}
                    aria-label="BCRA en rojo"
                    style={{
                      display: 'inline-flex', alignItems: 'center', flexShrink: 0, padding: 0, border: 'none',
                      background: 'none', cursor: 'pointer', color: 'var(--color-danger)',
                    }}
                  >
                    <AlertTriangle size={14} />
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
              <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', whiteSpace: 'nowrap' }}>
                {phone || ''}
                {phone && !normalizarCelularAR(phone) && (
                  <span
                    title="El teléfono no tiene formato de celular (+54 9 área número). Corregirlo desde Editar."
                    style={{ marginLeft: '6px', color: 'var(--badge-red-text)', fontWeight: 600 }}
                  >
                    Tel. inválido
                  </span>
                )}
              </span>
              {/* Zona, programado y pareja al lado del teléfono (2026-11-17): la columna queda más angosta */}
              <div className="lead-etiquetas">
              {enZonaRestringida && (
                <span
                  className="lead-zona-badge lead-zona-badge--restringida"
                  title={`Zona Restringida: ${zonaRestringida}${direccion ? ` · ${direccion}` : ''}`}
                >
                  <MapPin size={12} />
                </span>
              )}
              {tieneCoordenadas && !enZonaRestringida && (
                <span
                  className="lead-zona-badge lead-zona-badge--ok"
                  title={`Zona Aprobada${direccion ? ` · ${direccion}` : ''}`}
                >
                  <MapPin size={12} />
                </span>
              )}
              {(() => {
                const prog = programaciones?.porLead.get(row.original.id)
                if (!prog) return null
                const { etiqueta, detalle } = textoProgramacion(prog)
                return (
                  <span className="lead-pareja-badge lead-pareja-badge--programado" title={detalle}>
                    <CalendarCheck size={12} className="ico-inline" />{etiqueta}
                  </span>
                )
              })()}
              {(() => {
                const pareja = parejaPorLead.get(row.original.id)
                if (!pareja) return null
                return (
                  <button
                    type="button"
                    className={`lead-pareja-badge lead-pareja-badge--${pareja.nivel}`}
                    title={`${detallePareja(pareja)} · Click para ver ${pareja.opciones > 1 ? `las ${pareja.opciones} opciones` : 'el detalle'}`}
                    onClick={async (e) => {
                      e.stopPropagation()
                      // Otros leads cerca por calle (sólo si el lead ya se procesó)
                      let leadsCerca: LeadCercaHtml[] = []
                      if (MOSTRAR_LEADS_CERCA && parejasCalle?.procesados.has(row.original.id)) {
                        try {
                          const porId = new Map(leads.map(l => [l.id, l]))
                          const cerca = await cargarLeadsCercaPorCalle(row.original.id)
                          // Los que quedan fuera del rango de Creación descargado se piden
                          // aparte, con los mismos filtros de la lista (sede y proceso)
                          const faltan = cerca.map(x => x.leadId).filter(id => !porId.has(id))
                          if (faltan.length > 0) {
                            const { data, error } = await aplicarFiltroSede(
                              (supabase.from('leads') as any)
                                .select('id, nombre_completo, zona, turno, estado_de_lead')
                                .or('proceso.is.null,proceso.not.in.(Convertido,Reingreso,"Ya era conductor")')
                                .in('id', faltan.slice(0, 100)),
                              'sede_id'
                            )
                            if (error) throw error
                            for (const l of (data || []) as Lead[]) porId.set(l.id, l)
                          }
                          leadsCerca = cerca
                            .map(x => ({ x, l: porId.get(x.leadId) }))
                            .filter(({ l }) => l && !ESTADOS_SIN_PAREJA.has(l.estado_de_lead || ''))
                            .map(({ x, l }) => ({
                              nombre: (l!.nombre_completo || '').toUpperCase(),
                              zona: l!.zona ?? null,
                              turno: l!.turno ?? null,
                              estado: l!.estado_de_lead ?? null,
                              km: x.km,
                              minutos: x.minutos,
                            }))
                        } catch (err) {
                          console.error('[Leads] No se pudieron leer los leads cerca:', err)
                        }
                      }
                      Alerta.fire({
                        // Título más chico (14 px): la tabla va con la letra de la app (ver parejasLeads.ts)
                        title: `<span style="font-size:14px;">Parejas posibles · ${escaparHtml((row.original.nombre_completo || '').toUpperCase())}</span>`,
                        html: htmlOpcionesPareja(pareja, row.original.id, leadsCerca),
                        width: 800,
                        confirmButtonText: 'Cerrar',
                        didOpen: (popup) => {
                          activarPaginacionOpciones(popup)
                          // "Ver en mapa": abre Distribución en mapa en otra pestaña
                          popup.querySelectorAll<HTMLAnchorElement>('a[data-mapa]').forEach(a => {
                            a.addEventListener('click', (ev) => {
                              ev.preventDefault()
                              const ruta = a.dataset.mapa
                              // En otra pestaña, para no perder los filtros de Leads.
                              // Con el prefijo del router (modo demo) si lo hay.
                              const base = window.location.pathname.startsWith('/demo') ? '/demo' : ''
                              if (ruta) window.open(`${base}${ruta}`, '_blank', 'noopener')
                            })
                          })
                        },
                      })
                    }}
                  >
                    {/* Compacto: manitos + minutos; el detalle va en el title y en el popup */}
                    <Handshake size={12} className="ico-inline" />
                    {pareja.fuente === 'calle' ? '' : '~'}{pareja.minutos} min
                    {pareja.opciones > 1 ? ` · ${pareja.opciones}` : ''}
                  </button>
                )
              })()}
              </div>
              </div>
            </div>
          </div>
        )
      },
      enableSorting: true,
    },
    {
      id: 'estado',
      accessorFn: (row) => row.estado_de_lead || '-',
      header: () => (
        <ExcelColumnFilter
          label="Estado"
          options={[...ESTADOS_FILTRO]}
          selectedValues={estadoFilter}
          onSelectionChange={setEstadoFilter}
          filterId="lead_estado"
          openFilterId={openFilterId}
          onOpenChange={setOpenFilterId}
          selectAll
        />
      ),
      cell: ({ row }) => {
        const lead = row.original
        const estado = lead.estado_de_lead
        const isOpen = estadoDropdownId === lead.id

        // "No cumple edad" se muestra visualmente como "Descartado" (solo estilo/etiqueta).
        const estadoVisual = estado === 'No cumple edad' ? 'Descartado' : estado
        const badgeClass = estadoVisual
          ? `lead-estado-badge lead-estado-${estadoVisual.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s/g, '-')}`
          : ''

        return (
          <EstadoDropdownCell
            leadId={lead.id}
            estado={estado}
            badgeClass={badgeClass}
            isOpen={isOpen}
            canEdit={canEdit}
            onToggle={(id) => setEstadoDropdownId(isOpen ? null : id)}
            estados={ESTADOS_FILTRO as unknown as string[]}
            onChangeEstado={handleChangeEstadoInline}
            onClose={() => setEstadoDropdownId(null)}
          />
        )
      },
      size: 130,
      enableSorting: true,
    },
    {
      // Categoría elegida al descartar (lista fija). El detalle está en Observaciones.
      // Solo se muestra en las vistas Descartados / Todos (ver más abajo).
      id: 'motivo_descarte',
      accessorFn: (row) => motivoDescarteVisible(row) || '-',
      header: 'Motivo descarte',
      cell: ({ row }) => {
        const v = motivoDescarteVisible(row.original)
        return v
          ? <span style={{ fontSize: '12px', fontWeight: 500, whiteSpace: 'nowrap' }} title={v}>{v}</span>
          : '-'
      },
      size: 170,
      enableSorting: true,
    },
    /* Columnas Proceso y Entrevista IA ocultas */
    /* Columna Disponibilidad oculta */
    {
      id: 'zona',
      accessorFn: (row) => zonaVisible(row.zona) || '-',
      header: () => (
        <ExcelColumnFilter
          label="Zona"
          options={uniqueZonas}
          selectedValues={zonaFilter}
          onSelectionChange={setZonaFilter}
          filterId="lead_zona"
          openFilterId={openFilterId}
          onOpenChange={setOpenFilterId}
          selectAll
        />
      ),
      cell: ({ row }) => zonaVisible(row.original.zona) || '-',
      size: 90,
      enableSorting: true,
    },
    {
      // Categoría de licencia del lead (B1 / D1 / Otros con su detalle)
      id: 'categoria_licencia',
      accessorFn: (row) => grupoCategoriaLicencia(row.categoria_licencia),
      header: () => (
        <ExcelColumnFilter
          label="Categoría"
          options={OPCIONES_CATEGORIA_LIC}
          selectedValues={categoriaLicFilter}
          onSelectionChange={setCategoriaLicFilter}
          filterId="lead_categoria_licencia"
          openFilterId={openFilterId}
          onOpenChange={setOpenFilterId}
          selectAll
        />
      ),
      // Se puede cambiar desde la lista (B1 / D1 / Otros), igual que Licencia
      cell: ({ row }) => (
        <SiNoDropdownCell
          leadId={row.original.id}
          field="categoria_licencia"
          value={row.original.categoria_licencia}
          isOpen={sinoDropdownKey === `${row.original.id}::categoria_licencia`}
          canEdit={canEdit}
          onToggle={(k) => setSinoDropdownKey(sinoDropdownKey === k ? null : k)}
          onChange={handleCambiarCategoriaInline}
          onClose={() => setSinoDropdownKey(null)}
          opciones={OPCIONES_CATEGORIA_INLINE}
          vista={<LicenciaBadge categoria={row.original.categoria_licencia} otra={row.original.categoria_licencia_otra} sinDato="-" />}
        />
      ),
      size: 90,
      enableSorting: true,
    },
    {
      id: 'turno',
      accessorFn: (row) => normalizarTurno(row.turno),
      header: () => (
        <ExcelColumnFilter
          label="Turno"
          options={uniqueTurnos}
          selectedValues={turnoFilter}
          onSelectionChange={setTurnoFilter}
          filterId="lead_turno"
          openFilterId={openFilterId}
          onOpenChange={setOpenFilterId}
          selectAll
        />
      ),
      cell: ({ row }) => {
        const turno = normalizarTurno(row.original.turno)
        return TURNOS_BADGE.has(turno) ? <TurnoBadge turno={turnoParaBadge(turno)} /> : turno
      },
      size: 90,
      enableSorting: true,
    },
    {
      id: 'licencia',
      // Normaliza para el filtro/orden: "Si"/"Sí"/"SI"/etc -> "Si" (como Sellium), "No"/"NO" -> "No".
      // Así el filtro muestra una sola opción por valor y matchea todas las variantes.
      // La celda sigue mostrando el valor crudo (row.original.licencia).
      accessorFn: (row) => siNoParaFiltro(row.licencia),
      header: 'Licencia',
      cell: ({ row }) => (
        <SiNoDropdownCell
          leadId={row.original.id}
          field="licencia"
          value={row.original.licencia}
          isOpen={sinoDropdownKey === `${row.original.id}::licencia`}
          canEdit={canEdit}
          onToggle={(k) => setSinoDropdownKey(sinoDropdownKey === k ? null : k)}
          onChange={handleInlineUpdate}
          onClose={() => setSinoDropdownKey(null)}
        />
      ),
      size: 70,
      enableSorting: true,
    },
    {
      // DNI en su propia columna, al lado de Fuente
      id: 'dni',
      accessorFn: (row) => row.dni || '-',
      header: 'DNI',
      cell: ({ row }) => <span style={{ fontSize: '11px', whiteSpace: 'nowrap' }}>{row.original.dni || '-'}</span>,
      size: 85,
      enableSorting: true,
    },
    {
      // Nivel de riesgo BCRA (consulta automática). Solo texto en color; el motivo, al pasar el mouse
      id: 'bcra',
      accessorFn: (row) => grupoBcra(row),
      header: () => (
        <ExcelColumnFilter
          label="BCRA"
          options={opcionesBcra}
          selectedValues={bcraFilter}
          onSelectionChange={setBcraFilter}
          filterId="lead_bcra"
          openFilterId={openFilterId}
          onOpenChange={setOpenFilterId}
          selectAll
        />
      ),
      cell: ({ row }) => {
        const grupo = grupoBcra(row.original)
        const color = COLOR_BCRA[grupo]
        const detalle = row.original.bcra_error || row.original.bcra_nivel_motivo || ''
        return (
          <span
            title={detalle || undefined}
            style={{
              fontSize: '11px',
              whiteSpace: 'nowrap',
              color: color ?? 'var(--text-tertiary)',
              fontWeight: color ? 600 : 400,
            }}
          >
            {grupo}
          </span>
        )
      },
      size: 95,
      enableSorting: true,
    },
    {
      // Situación en el BCRA (0 a 6) del lead consultado; la "i" explica cada una
      id: 'bcra_situacion',
      accessorFn: (row) => (row.bcra_consultado_at && !row.bcra_error ? (row.bcra_situacion ?? 0) : -1),
      header: () => (
        <span style={{ display: 'inline-flex', alignItems: 'center', whiteSpace: 'nowrap' }}>
          Sit. BCRA <InfoSituacionesBcra />
        </span>
      ),
      cell: ({ row }) => {
        const l = row.original
        if (!l.bcra_consultado_at || l.bcra_error) {
          return <span style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>-</span>
        }
        const valor = l.bcra_situacion ?? 0
        const sit = situacionBcra(valor)
        const color = COLOR_BCRA[grupoBcra(l)]
        return (
          <span
            title={sit ? `${valor} · ${sit.nombre}: ${sit.detalle}` : undefined}
            style={{ fontSize: '12px', fontWeight: 700, color: color ?? 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}
          >
            {valor}
          </span>
        )
      },
      size: 90,
      enableSorting: true,
    },
    {
      id: 'fuente',
      accessorFn: (row) => row.fuente_de_lead || '-',
      header: 'Fuente',
      cell: ({ row }) => {
        const v = row.original.fuente_de_lead || '-'
        return <span style={{ fontSize: '11px', textTransform: 'uppercase' }}>{v}</span>
      },
      size: 90,
      enableSorting: true,
    },
    {
      id: 'referido',
      accessorFn: (row) => (row.referido === true ? 'Si' : row.referido === false ? 'No' : '-'),
      header: 'Referido',
      cell: ({ getValue }) => <span style={{ fontSize: '11px' }}>{getValue() as string}</span>,
      size: 75,
      meta: { cellAlign: 'center' },
      enableSorting: true,
    },
    {
      id: 'embajador',
      accessorFn: (row) => (row.embajador_id ? embajadorPorId.get(row.embajador_id) || '-' : '-'),
      header: 'Embajador',
      cell: ({ getValue }) => {
        const v = getValue() as string
        return (
          <span
            title={v !== '-' ? v : undefined}
            style={{ fontSize: '11px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block', maxWidth: '160px' }}
          >
            {v}
          </span>
        )
      },
      size: 160,
      enableSorting: true,
    },
    {
      id: 'entrevistador',
      accessorFn: (row) => row.entrevistador_asignado || '-',
      header: 'Capitán',
      cell: ({ row }) => (
        <GuiaDropdownCell
          leadId={row.original.id}
          value={row.original.entrevistador_asignado}
          guias={uniqueGuias}
          isOpen={sinoDropdownKey === `${row.original.id}::entrevistador_asignado`}
          canEdit={canEdit}
          onToggle={(k) => setSinoDropdownKey(sinoDropdownKey === k ? null : k)}
          onChange={handleInlineUpdate}
          onClose={() => setSinoDropdownKey(null)}
        />
      ),
      size: 120,
      enableSorting: true,
    },
    /* Columna Fase oculta */
    /* Columna Hireflix oculta */
    {
      id: 'cta_cabify',
      accessorFn: (row) => row.cuenta_cabify || '-',
      header: 'Cta. Cabify',
      cell: ({ row }) => (
        <GuiaDropdownCell
          leadId={row.original.id}
          field="cuenta_cabify"
          value={row.original.cuenta_cabify}
          guias={LABELS_CUENTA_APP}
          isOpen={sinoDropdownKey === `${row.original.id}::cuenta_cabify`}
          canEdit={canEdit}
          onToggle={(k) => setSinoDropdownKey(sinoDropdownKey === k ? null : k)}
          onChange={handleInlineUpdate}
          onClose={() => setSinoDropdownKey(null)}
        />
      ),
      size: 100,
      enableSorting: true,
    },
    {
      id: 'cta_didi',
      accessorFn: (row) => row.cuenta_didi || '-',
      header: 'Cta. DiDi',
      cell: ({ row }) => (
        <GuiaDropdownCell
          leadId={row.original.id}
          field="cuenta_didi"
          value={row.original.cuenta_didi}
          guias={LABELS_CUENTA_APP}
          isOpen={sinoDropdownKey === `${row.original.id}::cuenta_didi`}
          canEdit={canEdit}
          onToggle={(k) => setSinoDropdownKey(sinoDropdownKey === k ? null : k)}
          onChange={handleInlineUpdate}
          onClose={() => setSinoDropdownKey(null)}
        />
      ),
      size: 100,
      enableSorting: true,
    },
    {
      // Antes se titulaba "Exp. Manejo" pero muestra experiencia_previa (Sí/No),
      // igual que "Experiencia Previa" en el detalle del lead.
      id: 'exp_previa',
      accessorFn: (row) => siNoParaFiltro(row.experiencia_previa),
      header: 'Exp. Previa',
      cell: ({ row }) => (
        <SiNoDropdownCell
          leadId={row.original.id}
          field="experiencia_previa"
          value={row.original.experiencia_previa}
          isOpen={sinoDropdownKey === `${row.original.id}::experiencia_previa`}
          canEdit={canEdit}
          onToggle={(k) => setSinoDropdownKey(sinoDropdownKey === k ? null : k)}
          onChange={handleInlineUpdate}
          onClose={() => setSinoDropdownKey(null)}
        />
      ),
      size: 85,
      enableSorting: true,
    },
    {
      // Texto libre ("Experiencia Manejo" en el detalle del lead).
      id: 'exp_manejo',
      accessorFn: (row) => row.experiencia_manejo || '-',
      // Texto libre: el filtro solo distingue si tiene o no tiene dato.
      meta: { filterValue: (row: Lead) => conSinDato(row.experiencia_manejo) },
      header: 'Exp. Manejo',
      cell: ({ row }) => {
        const txt = (row.original.experiencia_manejo || '').trim()
        return (
          <span
            title={txt || undefined}
            style={{ fontSize: '11px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block', maxWidth: '180px' }}
          >
            {txt ? txt.replace(/\s+/g, ' ') : '-'}
          </span>
        )
      },
      size: 180,
      enableSorting: true,
    },
    /* Columna D1 oculta */
    {
      id: 'edad',
      accessorFn: (row) => row.edad ?? '-',
      header: 'Edad',
      cell: ({ row }) => {
        const v = row.original.edad
        return <span style={{ fontSize: '11px' }}>{v != null ? v : '-'}</span>
      },
      size: 60,
      meta: { cellAlign: 'center' },
      enableSorting: true,
    },
    {
      id: 'email',
      accessorFn: (row) => row.email || '-',
      header: 'Email',
      cell: ({ row }) => {
        const v = row.original.email || '-'
        return <span style={{ fontSize: '11px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block', maxWidth: '160px' }} title={v}>{v}</span>
      },
      size: 170,
      enableSorting: true,
    },
    {
      id: 'cochera',
      accessorFn: (row) => siNoParaFiltro(row.cochera),
      header: 'Cochera',
      cell: ({ row }) => (
        <SiNoDropdownCell
          leadId={row.original.id}
          field="cochera"
          value={row.original.cochera}
          isOpen={sinoDropdownKey === `${row.original.id}::cochera`}
          canEdit={canEdit}
          onToggle={(k) => setSinoDropdownKey(sinoDropdownKey === k ? null : k)}
          onChange={handleInlineUpdate}
          onClose={() => setSinoDropdownKey(null)}
        />
      ),
      size: 70,
      enableSorting: true,
    },
    {
      // Editable inline: un clic abre un cuadro de texto multilínea (el texto
      // puede ser largo y contiene la alerta de recontacto, por eso no es un
      // input de una línea). Usa la misma clave de "abierto" que los Si/No para
      // que haya un solo editor abierto a la vez.
      id: 'observaciones',
      accessorFn: (row) => row.observaciones || '-',
      // Texto libre: el filtro solo distingue si tiene o no tiene dato.
      meta: { filterValue: (row: Lead) => conSinDato(row.observaciones) },
      header: 'Observaciones',
      cell: ({ row }) => (
        <ObservacionesCell
          leadId={row.original.id}
          value={row.original.observaciones}
          isOpen={sinoDropdownKey === `${row.original.id}::observaciones`}
          canEdit={canEdit}
          onToggle={(k) => setSinoDropdownKey(sinoDropdownKey === k ? null : k)}
          onSave={handleInlineUpdate}
          onClose={() => setSinoDropdownKey(null)}
        />
      ),
      size: 220,
      enableSorting: true,
    },
    /* Columna Monotributo oculta */
    /* Columna Guia oculta */
    /* Columna Fecha Entrevista oculta */
    {
      id: 'acciones',
      header: 'Acciones',
      enableSorting: false,
      size: 60,
      cell: ({ row }) => {
        const lead = row.original
        const tieneFolder = !!lead.url_folder?.trim()
        const actions: Array<{ label: string; icon: React.ReactElement; onClick: () => void; variant?: 'default' | 'info' | 'success' | 'warning' | 'danger'; disabled?: boolean }> = []
        // Orden: Ver · Editar · (otras) · Eliminar
        actions.push(
          { label: 'Ver detalle', icon: <Eye size={15} />, onClick: () => handleOpenDetails(lead) },
          {
            label: 'Chat WhatsApp (2Chat)',
            icon: <MessageCircle size={15} />,
            onClick: () => setChatLead({ id: lead.id, nombre: lead.nombre_completo || lead.phone || 'el lead' }),
            variant: 'success',
            disabled: !(lead.phone || lead.whatsapp_number),
          },
        )
        if (canEdit) {
          actions.push({ label: 'Editar', icon: <Edit2 size={15} />, onClick: () => handleOpenEdit(lead), variant: 'info' })
        }
        actions.push({
          label: 'Documentos',
          icon: <FolderOpen size={15} />,
          onClick: () => { if (tieneFolder) window.open(lead.url_folder!, '_blank') },
          variant: tieneFolder ? 'success' : undefined,
          disabled: !tieneFolder,
        })
        const previo = leadsConductorPrevio.get(lead.id)
        // Reactivar solo con coincidencia por DNI (por teléfono o nombre no hay certeza
        // de que sea la misma persona: en ese caso queda «Convertir a Conductor»)
        if (canEdit && lead.proceso !== 'Convertido' && previo && previo.por === 'DNI' && !previo.activo) {
          // Ya fue conductor y está de baja: no es una conversión, es un reingreso
          actions.push({ label: 'Reactivar conductor', icon: <UserCheck size={15} />, onClick: () => handleReactivar(lead, previo), variant: 'success' })
        } else if (canEdit && lead.proceso !== 'Convertido') {
          actions.push({ label: 'Convertir a Conductor', icon: <UserPlus size={15} />, onClick: () => handleConvertir(lead), variant: 'success' })
        }
        if (canDelete) {
          actions.push({ label: 'Eliminar', icon: <Trash2 size={15} />, onClick: () => handleOpenDelete(lead), variant: 'danger' })
        }
        return <ActionsMenu actions={actions} />
      },
    },
    ]

    // "Motivo descarte" solo tiene dato en los descartados: se ve en esas vistas.
    const conMotivo = activeStatCards.includes('descartados') || activeStatCards.includes('todos')
    return leadColumns.filter(c => conMotivo || c.id !== 'motivo_descarte').map(column => ({
      ...column,
      meta: {
        ...(column.meta as Record<string, unknown> | undefined),
        headerAlign: 'center',
      },
    }))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uniqueNombres, nombreFilter, estadoFilter, uniqueDisponibilidades, disponibilidadFilter, uniqueZonas, zonaFilter, categoriaLicFilter, bcraFilter, opcionesBcra, uniqueTurnos, turnoFilter, creacionDesde, creacionHasta, openFilterId, canEdit, canDelete, leadsEnZona, estadoDropdownId, sinoDropdownKey, esAdmin, uniqueGuias, embajadorPorId, leadsConductorPrevio, verConductorPrevio, parejaPorLead, programaciones, activeStatCards])

  // ---------- EXTERNAL FILTERS (chips) ----------
  const hasActiveFilters = nombreFilter.length > 0 || estadoFilter.length > 0 ||
    zonaFilter.length > 0 || categoriaLicFilter.length > 0 || bcraFilter.length > 0 || turnoFilter.length > 0 || disponibilidadFilter.length > 0 || fuenteFilter.length > 0 ||
    creacionDesde !== null || creacionHasta !== null || activeStatCards.length > 0

  function clearAllFilters() {
    setNombreFilter([])
    setEstadoFilter([])
    setZonaFilter([])
    setCategoriaLicFilter([])
    setBcraFilter([])
    setTurnoFilter([])
    setDisponibilidadFilter([])
    setFuenteFilter([])
    setCreacionDesde(null)
    setCreacionHasta(null)
    setActiveStatCards([])
  }

  const externalFilters = useMemo(() => {
    if (!hasActiveFilters) return undefined
    const filters: Array<{ id: string; label: string; onClear: () => void }> = []
    const addFilters = (values: string[], labelPrefix: string, setter: (v: string[]) => void) => {
      values.forEach(val => {
        filters.push({
          id: `${labelPrefix}-${val}`,
          label: `${labelPrefix}: ${val}`,
          onClear: () => setter(values.filter(v => v !== val)),
        })
      })
    }
    addFilters(nombreFilter, 'Candidato', setNombreFilter)
    addFilters(zonaFilter, 'Zona', setZonaFilter)
    addFilters(categoriaLicFilter, 'Categoría', setCategoriaLicFilter)
    addFilters(bcraFilter, 'BCRA', setBcraFilter)
    addFilters(turnoFilter, 'Turno', setTurnoFilter)
    addFilters(disponibilidadFilter, 'Disponibilidad', setDisponibilidadFilter)
    addFilters(fuenteFilter, 'Fuente', setFuenteFilter)
    addFilters(estadoFilter, 'Estado', setEstadoFilter)
    if (creacionDesde || creacionHasta) {
      filters.push({
        id: 'creacion-rango',
        label: `Creación: ${fechaCorta(creacionDesde)} – ${fechaCorta(creacionHasta)}`,
        onClear: () => {
          setCreacionDesde(null)
          setCreacionHasta(null)
        },
      })
    }
    if (activeStatCards.length > 0) {
      const labelMap: Record<string, string> = {
        inicio: 'Inicio conversación',
        contactadoSellium: 'Contactado Sellium',
        aptos: 'Aptos',
        listoEmparejar: 'Listo Emparejar',
        noAptos: 'No aptos',
        zonaSegura: 'Zona Aprobada',
        zonaRestringida: 'Zona Restringida',
        autoPueblo: 'Auto del pueblo',
        gestionFlota: 'Gestión flota',
        docsEnCurso: 'Documentos en curso',
        docsCompletados: 'Documentos completados',
        exConductor: 'Ya fue conductor',
        conPareja: 'Con pareja cerca (≤ 25 min)',
        conLicencia: 'Con licencia',
        bcraVerde: 'BCRA al día',
        descartados: 'Descartados',
        todos: 'Todos (incluye descartados)',
      }
      for (const card of activeStatCards) {
        filters.push({
          id: `stat-${card}`,
          label: labelMap[card] || card,
          onClear: () => setActiveStatCards(prev => prev.filter(c => c !== card)),
        })
      }
    }
    return filters
  }, [hasActiveFilters, nombreFilter, zonaFilter, categoriaLicFilter, bcraFilter, turnoFilter, disponibilidadFilter, fuenteFilter, estadoFilter, creacionDesde, creacionHasta, activeStatCards])

  // ---------- RENDER ----------
  return (
    <div className="leads-module">
      <LoadingOverlay show={loading} message="Cargando leads..." size="lg" />

      {/* Stats */}
      <div className="leads-stats">
        <StatsGrid className="leads-stats-grid" storageKey="LeadsModule" max={9} maxFilas={3}>
          <div
            className={`stat-card stat-card-clickable ${esActiva('contactadoSellium') ? 'stat-card-active' : ''}`}
            onClick={() => handleStatClick('contactadoSellium')}
          >
            <PhoneCall size={18} className="stat-icon" style={{ color: '#DB2777' }} />
            <div className="stat-content">
              <span className="stat-value">{stats.contactadoSellium}</span>
              <span className="stat-label">Contactado Sellium</span>
            </div>
            <ComparacionSemana actual={stats.contactadoSellium} anterior={fotoAnterior?.contactadoSellium} />
          </div>
          <div
            className={`stat-card stat-card-clickable ${esActiva('conLicencia') ? 'stat-card-active' : ''}`}
            onClick={() => handleStatClick('conLicencia')}
            title="Leads que tienen licencia de conducir (Licencia = Sí)"
          >
            <CreditCard size={18} className="stat-icon" style={{ color: '#16a34a' }} />
            <div className="stat-content">
              <span className="stat-value">{stats.conLicencia}</span>
              <span className="stat-label">Con licencia</span>
            </div>
          </div>
          <div
            className={`stat-card stat-card-clickable ${esActiva('bcraVerde') ? 'stat-card-active' : ''}`}
            onClick={() => handleStatClick('bcraVerde')}
            title="Leads consultados en el BCRA sin deudas o con todas las deudas al día (situación 0 o 1, sin cheques rechazados ni proceso judicial). Criterio de Parámetros > Riesgo BCRA"
          >
            <ShieldCheck size={18} className="stat-icon" style={{ color: 'var(--color-success)' }} />
            <div className="stat-content">
              <span className="stat-value">{stats.bcraVerde}</span>
              <span className="stat-label">BCRA al día</span>
            </div>
          </div>
          <div
            className={`stat-card stat-card-clickable ${esActiva('docsEnCurso') ? 'stat-card-active' : ''}`}
            onClick={() => handleStatClick('docsEnCurso')}
            title="Leads con el envío de documentos en curso (estado Documentos pendientes)"
          >
            <FileClock size={18} className="stat-icon" style={{ color: '#d97706' }} />
            <div className="stat-content">
              <span className="stat-value">{stats.docsEnCurso}</span>
              <span className="stat-label">Docs. en curso</span>
            </div>
            <ComparacionSemana actual={stats.docsEnCurso} anterior={fotoAnterior?.docsEnCurso} />
          </div>
          <div
            className={`stat-card stat-card-clickable ${esActiva('docsCompletados') ? 'stat-card-active' : ''}`}
            onClick={() => handleStatClick('docsCompletados')}
            title="Leads que ya mandaron todos los documentos (estado Documentos enviados)"
          >
            <FileCheck size={18} className="stat-icon" style={{ color: '#16a34a' }} />
            <div className="stat-content">
              <span className="stat-value">{stats.docsCompletados}</span>
              <span className="stat-label">Docs. completados</span>
            </div>
            <ComparacionSemana actual={stats.docsCompletados} anterior={fotoAnterior?.docsCompletados} />
          </div>
          <div
            className={`stat-card stat-card-clickable ${esActiva('listoEmparejar') ? 'stat-card-active' : ''}`}
            onClick={() => handleStatClick('listoEmparejar')}
            title="Leads en estado Listo Emparejar (listos para asignarles compañero)"
          >
            <Link2 size={18} className="stat-icon" style={{ color: '#C026D3' }} />
            <div className="stat-content">
              <span className="stat-value">{stats.listoEmparejar}</span>
              <span className="stat-label">Listo Emparejar</span>
            </div>
            <ComparacionSemana actual={stats.listoEmparejar} anterior={fotoAnterior?.listoEmparejar} />
          </div>
          <div
            className={`stat-card stat-card-clickable ${esActiva('convocatoria') ? 'stat-card-active' : ''}`}
            onClick={() => handleStatClick('convocatoria')}
          >
            <UserPlus size={18} className="stat-icon" style={{ color: '#8b5cf6' }} />
            <div className="stat-content">
              <span className="stat-value">{stats.convocatoria}</span>
              <span className="stat-label">Conv. Inducción</span>
            </div>
            <ComparacionSemana actual={stats.convocatoria} anterior={fotoAnterior?.convocatoria} />
          </div>
          <div
            className={`stat-card stat-card-clickable ${esActiva('zonaSegura') ? 'stat-card-active' : ''}`}
            onClick={() => handleStatClick('zonaSegura')}
          >
            <MapPin size={18} className="stat-icon" style={{ color: '#16a34a' }} />
            <div className="stat-content">
              <span className="stat-value">{stats.enZonaSegura}</span>
              <span className="stat-label">Zona Aprobada</span>
            </div>
            <ComparacionSemana actual={stats.enZonaSegura} anterior={fotoAnterior?.enZonaSegura} />
          </div>
          <div
            className={`stat-card stat-card-clickable ${esActiva('autoPueblo') ? 'stat-card-active' : ''}`}
            onClick={() => handleStatClick('autoPueblo')}
          >
            <Car size={18} className="stat-icon" style={{ color: '#d97706' }} />
            <div className="stat-content">
              <span className="stat-value">{stats.autoPueblo}</span>
              <span className="stat-label">Auto del pueblo</span>
            </div>
            <ComparacionSemana actual={stats.autoPueblo} anterior={fotoAnterior?.autoPueblo} invertido />
          </div>
          <div
            className={`stat-card stat-card-clickable ${esActiva('gestionFlota') ? 'stat-card-active' : ''}`}
            onClick={() => handleStatClick('gestionFlota')}
            title="Empresas que pidieron una demo de flota desde la web (fuera del embudo de conductores)"
          >
            <Truck size={18} className="stat-icon" style={{ color: '#0d9488' }} />
            <div className="stat-content">
              <span className="stat-value">{stats.gestionFlota}</span>
              <span className="stat-label">Gestión flota</span>
            </div>
            <ComparacionSemana actual={stats.gestionFlota} anterior={fotoAnterior?.gestionFlota} />
          </div>
          <div
            className={`stat-card stat-card-clickable ${esActiva('recontacto') ? 'stat-card-active' : ''}`}
            onClick={() => handleStatClick('recontacto')}
          >
            <Bell size={18} className="stat-icon" style={{ color: '#dc2626' }} />
            <div className="stat-content">
              <span className="stat-value">{stats.recontacto}</span>
              <span className="stat-label">Recontacto</span>
            </div>
            <ComparacionSemana actual={stats.recontacto} anterior={fotoAnterior?.recontacto} invertido />
          </div>
          <div
            className={`stat-card stat-card-clickable ${esActiva('exConductor') ? 'stat-card-active' : ''}`}
            onClick={() => handleStatClick('exConductor')}
            title="Leads con el mismo DNI, teléfono o nombre que un conductor (actual o antiguo)"
          >
            <IdCard size={18} className="stat-icon" style={{ color: '#2563eb' }} />
            <div className="stat-content">
              <span className="stat-value">{stats.exConductor}</span>
              <span className="stat-label">Ya fue conductor</span>
            </div>
          </div>
          <div
            className={`stat-card stat-card-clickable ${esActiva('conPareja') ? 'stat-card-active' : ''}`}
            onClick={() => handleStatClick('conPareja')}
            title="Leads con un conductor sin compañero a 25 min o menos y con el turno que le falta al auto"
          >
            <Handshake size={18} className="stat-icon" style={{ color: '#7c3aed' }} />
            <div className="stat-content">
              <span className="stat-value">{stats.conPareja}</span>
              <span className="stat-label" title="Leads con un conductor sin compañero a 25 min o menos por calle (etiqueta violeta). Los de más lejos (gris) no se cuentan.">Con pareja cerca</span>
            </div>
          </div>
          <div
            className={`stat-card stat-card-clickable ${esActiva('descartados') ? 'stat-card-active' : ''}`}
            onClick={() => handleStatClick('descartados')}
            title="Leads descartados. No aparecen en la vista general, pero sí al buscar un lead puntual"
          >
            <Trash2 size={18} className="stat-icon" style={{ color: '#dc2626' }} />
            <div className="stat-content">
              <span className="stat-value">{stats.descartados}</span>
              <span className="stat-label">Descartados</span>
            </div>
          </div>
        </StatsGrid>
      </div>

      {/* DataTable */}
      {error && (
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '12px' }}>
          <button
            onClick={() => { setError(''); loadLeads() }}
            style={{ padding: '8px 20px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-primary)', background: 'var(--bg-primary)', color: 'var(--color-primary)', fontWeight: 600, fontSize: '13px', cursor: 'pointer' }}
          >
            Reintentar
          </button>
        </div>
      )}

      <DataTable
        data={leadsBase}
        rowFilter={filtroTarjeta}
        globalFilter={busqueda}
        onGlobalFilterChange={setBusqueda}
        onBaseDataChange={setLeadsMetricas}
        onFilteredDataChange={setLeadsVisibles}
        columns={columns}
        loading={loading}
        error={error}
        stickyLeftColumns={esAdmin ? 4 : 3}
        searchPlaceholder="Buscar lead por nombre, DNI, teléfono..."
        emptyIcon={<Users size={64}
      />}
        emptyTitle="No hay leads"
        emptyDescription="No se encontraron leads con los filtros aplicados"
        headerAction={
          <div className="leads-header-actions">
            {/* Sin botón Recargar: la lista se actualiza sola (ver "TIEMPO REAL"). */}
            <button className="btn-secondary btn-sm" onClick={handleExportExcel} title="Exportar Excel" aria-label="Exportar Excel">
              <Download size={14} /> <span className="leads-btn-label">Exportar</span>
            </button>
            {canCreate && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  style={{ display: 'none' }}
                  onChange={handleCargaMasiva}
                />
                <button className="btn-secondary btn-sm" onClick={() => fileInputRef.current?.click()} title="Carga Masiva" aria-label="Carga Masiva">
                  <Upload size={14} /> <span className="leads-btn-label leads-btn-label--sec">Carga Masiva</span>
                </button>
              </>
            )}
            {canCreate && (
              <button className="btn-primary btn-sm" onClick={handleOpenCreate}>
                <UserPlus size={14} /> <span className="leads-btn-label">Nuevo Lead</span>
              </button>
            )}
            {/* La calculadora ocupa el lugar del botón "Ver Lead/Conductores" (23/11/2026).
                Esa vista (components/LeadsConductoresModal.tsx) queda sin acceso desde acá. */}
            {CALCULADORA_VISIBLE && (
              <button
                className="btn-secondary btn-sm"
                onClick={() => setVerCalculadora(true)}
                aria-label="Calculadora de neto"
                title="Calculadora de neto del conductor: cuánto le queda según los días y las horas que maneje"
              >
                <Calculator size={14} /> <span className="leads-btn-label leads-btn-label--sec">Calculadora</span>
              </button>
            )}
          </div>
        }
        externalFilters={externalFilters}
        onClearAllFilters={hasActiveFilters ? clearAllFilters : undefined}
        disableAutoResetPageIndex
      />

      {/* Modal Crear */}
      {showCreateModal && (
        <div className="modal-overlay" onClick={() => setShowCreateModal(false)}>
          <div className="modal-content modal-lg" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Nuevo Lead</h2>
              <button className="modal-close" onClick={() => setShowCreateModal(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <LeadWizard
                formData={formData}
                setFormData={setFormData}
                onSave={handleSaveCreate}
                onCancel={() => setShowCreateModal(false)}
                saving={saving}
                errors={editErrors}
                categoriasLicencia={categoriasLicencia}
                estadosLicencia={estadosLicencia}
                tiposLicencia={tiposLicencia}
                estadosCiviles={estadosCiviles}
                nacionalidades={nacionalidades}
                guias={uniqueGuias}
                estados={ESTADOS_FILTRO as unknown as string[]}
              />
            </div>
          </div>
        </div>
      )}

      {/* Modal Editar */}
      {showEditModal && selectedLead && (
        <div className="modal-overlay" onClick={() => setShowEditModal(false)}>
          <div className="modal-content modal-lg" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Editar Lead</h2>
              <button className="modal-close" onClick={() => setShowEditModal(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <LeadWizard
                formData={formData}
                setFormData={setFormData}
                onSave={handleSaveEdit}
                onCancel={() => setShowEditModal(false)}
                saving={saving}
                errors={editErrors}
                categoriasLicencia={categoriasLicencia}
                estadosLicencia={estadosLicencia}
                tiposLicencia={tiposLicencia}
                estadosCiviles={estadosCiviles}
                nacionalidades={nacionalidades}
                guias={uniqueGuias}
                estados={ESTADOS_FILTRO as unknown as string[]}
              />
            </div>
          </div>
        </div>
      )}

      {/* Modal Eliminar */}
      {showDeleteModal && selectedLead && (
        <div className="modal-overlay" onClick={() => setShowDeleteModal(false)}>
          <div className="modal-content modal-sm" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Eliminar Lead</h2>
              <button className="modal-close" onClick={() => setShowDeleteModal(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <div style={{ textAlign: 'center', padding: '16px 0' }}>
                <AlertTriangle size={48} style={{ color: '#dc2626', marginBottom: '12px' }} />
                <p style={{ fontSize: '14px', color: 'var(--text-primary)', marginBottom: '8px' }}>
                  Se eliminará el lead de <strong>{selectedLead.nombre_completo}</strong>
                </p>
                <p style={{ fontSize: '13px', color: 'var(--text-tertiary)' }}>
                  Esta acción no se puede deshacer.
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', paddingTop: '16px', borderTop: '1px solid var(--border-primary)' }}>
                <button className="btn-secondary" onClick={() => setShowDeleteModal(false)}>Cancelar</button>
                <button className="btn-danger" onClick={handleDelete} disabled={saving}>
                  {saving ? 'Eliminando...' : 'Eliminar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Detalle */}
      {showDetailsModal && selectedLead && (
        <div className="modal-overlay" onClick={() => setShowDetailsModal(false)}>
          <div className="modal-content modal-lg" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Detalle de Lead</h2>
              <button className="modal-close" onClick={() => setShowDetailsModal(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <LeadDetailView
                lead={selectedLead}
                onEdit={canEdit ? () => {
                  setShowDetailsModal(false)
                  handleOpenEdit(selectedLead)
                } : undefined}
                zonasRestringidas={zonasRestringidas}
                enZonaRestringida={leadsEnZona.get(selectedLead.id) || null}
                onRecalcularUbicacion={recalcularUbicacionLead}
              />
            </div>
          </div>
        </div>
      )}

      {chatLead && (
        <ChatLeadModal leadId={chatLead.id} nombre={chatLead.nombre} onClose={() => setChatLead(null)} />
      )}

      {CALCULADORA_VISIBLE && verCalculadora && <CalculadoraNetoModal onClose={() => setVerCalculadora(false)} />}
    </div>
  )
}

// =====================================================
// SI/NO DROPDOWN CELL (portal-based, reutilizable)
// =====================================================

interface ObservacionesCellProps {
  leadId: string
  value: string | null | undefined
  isOpen: boolean
  canEdit: boolean
  onToggle: (key: string) => void
  onSave: (leadId: string, field: keyof Lead, value: string) => Promise<void>
  onClose: () => void
}

/**
 * Observaciones editables desde la tabla. Muestra el texto en una línea; al
 * hacer clic abre un cuadro flotante con el texto completo para editarlo.
 * Guardar: botón o Ctrl/Cmd+Enter. Cancelar: botón, Esc o clic afuera.
 */
function ObservacionesCell({ leadId, value, isOpen, canEdit, onToggle, onSave, onClose }: ObservacionesCellProps) {
  const cellRef = useRef<HTMLSpanElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ top: 0, left: 0 })
  const [texto, setTexto] = useState(value || '')
  const [guardando, setGuardando] = useState(false)
  const key = `${leadId}::observaciones`
  const obs = (value || '').trim()

  // Al abrir se parte siempre del valor guardado.
  useEffect(() => {
    if (isOpen) setTexto(value || '')
  }, [isOpen, value])

  useLayoutEffect(() => {
    if (!isOpen || !cellRef.current) return
    const rect = cellRef.current.getBoundingClientRect()
    const alto = 170
    const ancho = 320
    let top = rect.bottom + 4
    if (top + alto > window.innerHeight - 8) top = rect.top - alto - 4
    if (top < 8) top = 8
    const left = Math.min(rect.left, window.innerWidth - ancho - 8)
    setPos({ top, left: Math.max(8, left) })
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const handler = (e: MouseEvent) => {
      const t = e.target as HTMLElement
      if (panelRef.current && !panelRef.current.contains(t) && cellRef.current && !cellRef.current.contains(t)) {
        onClose()
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [isOpen, onClose])

  const guardar = async () => {
    if (guardando) return
    if (texto.trim() === obs) {
      onClose()
      return
    }
    setGuardando(true)
    try {
      await onSave(leadId, 'observaciones', texto.trim())
      onClose()
    } finally {
      setGuardando(false)
    }
  }

  return (
    <span style={{ display: 'block' }}>
      <span
        ref={cellRef}
        title={obs || (canEdit ? 'Agregar observación' : undefined)}
        onClick={canEdit ? (e) => { e.stopPropagation(); onToggle(key) } : undefined}
        style={{
          display: 'block',
          maxWidth: '220px',
          fontSize: '11px',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          padding: '2px 6px',
          borderRadius: 'var(--radius-xs)',
          border: canEdit ? '1px dashed transparent' : 'none',
          cursor: canEdit ? 'text' : 'default',
          color: obs ? 'var(--text-primary)' : 'var(--text-tertiary)',
        }}
        onMouseEnter={canEdit ? (e) => { e.currentTarget.style.borderColor = 'var(--border-primary, #d1d5db)' } : undefined}
        onMouseLeave={canEdit ? (e) => { e.currentTarget.style.borderColor = 'transparent' } : undefined}
      >
        {obs ? obs.replace(/\s+/g, ' ') : '-'}
      </span>
      {isOpen && canEdit && createPortal(
        <div
          ref={panelRef}
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'fixed',
            top: pos.top,
            left: pos.left,
            zIndex: 'var(--z-dropdown)',
            width: 320,
            background: 'var(--bg-primary, #fff)',
            border: '1px solid var(--border-primary, #e5e7eb)',
            borderRadius: 'var(--radius-md)',
            boxShadow: '0 4px 20px rgba(0,0,0,.15)',
            padding: '10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <textarea
            autoFocus
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') { e.preventDefault(); onClose() }
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void guardar() }
            }}
            rows={4}
            placeholder="Escribí una observación..."
            disabled={guardando}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              resize: 'vertical',
              fontSize: '12px',
              lineHeight: 1.4,
              padding: '6px 8px',
              border: '1px solid var(--border-primary, #d1d5db)',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-secondary, #fff)',
              color: 'var(--text-primary)',
              fontFamily: 'inherit',
            }}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '10px', color: 'var(--text-tertiary)', marginRight: 'auto' }}>Ctrl+Enter guarda · Esc cancela</span>
            <button
              type="button"
              onClick={onClose}
              disabled={guardando}
              style={{ padding: '4px 10px', fontSize: '12px', fontWeight: 600, border: '1px solid var(--border-primary, #d1d5db)', borderRadius: 'var(--radius-sm)', background: 'var(--bg-primary, #fff)', color: 'var(--text-secondary)', cursor: 'pointer' }}
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void guardar()}
              disabled={guardando}
              style={{ padding: '4px 10px', fontSize: '12px', fontWeight: 600, border: 'none', borderRadius: 'var(--radius-sm)', background: 'var(--color-primary, #ff0033)', color: '#fff', cursor: guardando ? 'wait' : 'pointer' }}
            >
              {guardando ? 'Guardando...' : 'Guardar'}
            </button>
          </div>
        </div>,
        document.body
      )}
    </span>
  )
}

interface SiNoDropdownCellProps {
  leadId: string
  field: keyof Lead
  value: string | null | undefined
  isOpen: boolean
  canEdit: boolean
  onToggle: (key: string) => void
  onChange: (leadId: string, field: keyof Lead, value: string) => void
  onClose: () => void
  /** Opciones propias (por defecto Si / No) y cómo se ve el valor (por defecto el texto) */
  opciones?: { val: string; label: string; dot: string }[]
  vista?: React.ReactNode
}

function SiNoDropdownCell({ leadId, field, value, isOpen, canEdit, onToggle, onChange, onClose, opciones, vista }: SiNoDropdownCellProps) {
  const cellRef = useRef<HTMLSpanElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ top: 0, left: 0 })
  const dropdownKey = `${leadId}::${String(field)}`
  // "Sí", "SI", "si" -> "Si" (algunas fuentes guardan con tilde o en mayúsculas)
  const norm = (() => {
    const v = (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
    if (opciones) return opciones.find(o => o.val === value)?.val ?? null
    return v === 'si' ? 'Si' : v === 'no' ? 'No' : null
  })()
  const display = norm || value || '-'

  useLayoutEffect(() => {
    if (!isOpen || !cellRef.current) return
    const rect = cellRef.current.getBoundingClientRect()
    const dropdownH = 120
    const vh = window.innerHeight
    let top = rect.bottom + 4
    if (top + dropdownH > vh - 8) top = rect.top - dropdownH - 4
    if (top < 8) top = 8
    setPos({ top, left: rect.left })
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const handler = (e: MouseEvent) => {
      const t = e.target as HTMLElement
      if (dropdownRef.current && !dropdownRef.current.contains(t) && cellRef.current && !cellRef.current.contains(t)) {
        onClose()
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [isOpen, onClose])

  const options: { val: string; label: string; dot: string }[] = opciones ?? [
    { val: 'Si', label: 'Si', dot: '#16a34a' },
    { val: 'No', label: 'No', dot: '#dc2626' },
  ]

  return (
    <span style={{ display: 'inline-block' }}>
      <span
        ref={cellRef}
        className={`lead-sino-cell lead-sino-cell--${norm === 'Si' ? 'si' : norm === 'No' ? 'no' : 'vacio'}${canEdit ? ' lead-sino-cell--editable' : ''}`}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '3px',
          fontSize: '11px',
          fontWeight: 600,
          cursor: canEdit ? 'pointer' : 'default',
          padding: '2px 8px',
          borderRadius: 'var(--radius-xs)',
        }}
        onClick={canEdit ? (e) => { e.stopPropagation(); onToggle(dropdownKey) } : undefined}
      >
        {vista ?? display}
        {canEdit && <svg width="10" height="10" viewBox="0 0 10 10" style={{ opacity: 0.4, flexShrink: 0 }}><path d="M2.5 4L5 6.5L7.5 4" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>}
      </span>
      {isOpen && canEdit && createPortal(
        <div
          ref={dropdownRef}
          style={{
            position: 'fixed',
            top: pos.top,
            left: pos.left,
            zIndex: 'var(--z-dropdown)',
            background: 'var(--bg-primary, #fff)',
            borderRadius: 'var(--radius-md)',
            boxShadow: '0 4px 20px rgba(0,0,0,.15)',
            padding: '4px 0',
            minWidth: '70px',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {options.map(opt => (
            <button
              key={opt.val}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                width: '100%',
                padding: '5px 10px',
                border: 'none',
                background: opt.val === norm ? 'var(--bg-tertiary, #F3F4F6)' : 'transparent',
                cursor: 'pointer',
                fontSize: '11px',
                fontWeight: opt.val === norm ? 600 : 400,
                textAlign: 'left',
              }}
              onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-tertiary, #F3F4F6)')}
              onMouseLeave={e => (e.currentTarget.style.background = opt.val === norm ? 'var(--bg-tertiary, #F3F4F6)' : 'transparent')}
              onClick={(e) => {
                e.stopPropagation()
                if (opt.val !== value) onChange(leadId, field, opt.val)
                onClose()
              }}
            >
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: opt.dot, flexShrink: 0 }} />
              {opt.label}
            </button>
          ))}
        </div>,
        document.body
      )}
    </span>
  )
}

// =====================================================
// GUIA DROPDOWN CELL (mismo patrón que SiNoDropdownCell)
// Se reusa para Cta. Cabify / Cta. DiDi pasando `field` y las opciones.
// =====================================================

interface GuiaDropdownCellProps {
  leadId: string
  /** Campo del lead que edita. Por defecto, el guía (entrevistador_asignado). */
  field?: keyof Lead
  value: string | null | undefined
  guias: string[]
  isOpen: boolean
  canEdit: boolean
  onToggle: (key: string) => void
  onChange: (leadId: string, field: keyof Lead, value: string) => void
  onClose: () => void
}

function GuiaDropdownCell({ leadId, field = 'entrevistador_asignado', value, guias, isOpen, canEdit, onToggle, onChange, onClose }: GuiaDropdownCellProps) {
  const cellRef = useRef<HTMLSpanElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ top: 0, left: 0 })
  const dropdownKey = `${leadId}::${String(field)}`
  const actual = (value || '').trim()
  const MAX_H = 260

  useLayoutEffect(() => {
    if (!isOpen || !cellRef.current) return
    const rect = cellRef.current.getBoundingClientRect()
    const alto = Math.min(MAX_H, (guias.length + 1) * 26 + 8)
    const vh = window.innerHeight
    let top = rect.bottom + 4
    if (top + alto > vh - 8) top = rect.top - alto - 4
    if (top < 8) top = 8
    setPos({ top, left: rect.left })
  }, [isOpen, guias.length])

  useEffect(() => {
    if (!isOpen) return
    const handler = (e: MouseEvent) => {
      const t = e.target as HTMLElement
      if (dropdownRef.current && !dropdownRef.current.contains(t) && cellRef.current && !cellRef.current.contains(t)) {
        onClose()
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [isOpen, onClose])

  // '' = sin guía (se guarda null)
  const opciones: { val: string; label: string }[] = [
    { val: '', label: 'Sin asignar' },
    ...guias.map(g => ({ val: g, label: g })),
  ]
  const esActual = (v: string) => v.toLowerCase() === actual.toLowerCase()

  return (
    <span style={{ display: 'inline-block', maxWidth: '110px' }}>
      <span
        ref={cellRef}
        title={actual || undefined}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '3px',
          maxWidth: '110px',
          fontSize: '11px',
          color: actual ? 'var(--text-primary)' : '#9ca3af',
          cursor: canEdit ? 'pointer' : 'default',
          padding: '2px 8px',
          borderRadius: 'var(--radius-xs)',
          border: canEdit ? '1px dashed #d1d5db' : 'none',
        }}
        onClick={canEdit ? (e) => { e.stopPropagation(); onToggle(dropdownKey) } : undefined}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{actual || '-'}</span>
        {canEdit && <svg width="10" height="10" viewBox="0 0 10 10" style={{ opacity: 0.4, flexShrink: 0 }}><path d="M2.5 4L5 6.5L7.5 4" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>}
      </span>
      {isOpen && canEdit && createPortal(
        <div
          ref={dropdownRef}
          style={{
            position: 'fixed',
            top: pos.top,
            left: pos.left,
            zIndex: 'var(--z-dropdown)',
            background: 'var(--bg-primary, #fff)',
            borderRadius: 'var(--radius-md)',
            boxShadow: '0 4px 20px rgba(0,0,0,.15)',
            padding: '4px 0',
            minWidth: '120px',
            maxHeight: MAX_H,
            overflowY: 'auto',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {opciones.map(opt => (
            <button
              key={opt.val || '__sin_guia__'}
              style={{
                display: 'block',
                width: '100%',
                padding: '5px 10px',
                border: 'none',
                background: esActual(opt.val) ? 'var(--bg-tertiary, #F3F4F6)' : 'transparent',
                cursor: 'pointer',
                fontSize: '11px',
                fontWeight: esActual(opt.val) ? 600 : 400,
                color: opt.val ? 'inherit' : '#9ca3af',
                textAlign: 'left',
                whiteSpace: 'nowrap',
              }}
              onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-tertiary, #F3F4F6)')}
              onMouseLeave={e => (e.currentTarget.style.background = esActual(opt.val) ? 'var(--bg-tertiary, #F3F4F6)' : 'transparent')}
              onClick={(e) => {
                e.stopPropagation()
                if (!esActual(opt.val)) onChange(leadId, field, opt.val)
                onClose()
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>,
        document.body
      )}
    </span>
  )
}

// =====================================================
// ESTADO DROPDOWN CELL (portal-based to avoid clipping)
// =====================================================

interface EstadoDropdownCellProps {
  leadId: string
  estado: string | undefined | null
  badgeClass: string
  isOpen: boolean
  canEdit: boolean
  onToggle: (id: string) => void
  estados: string[]
  onChangeEstado: (leadId: string, estado: string) => void
  onClose: () => void
}

function EstadoDropdownCell({ leadId, estado, badgeClass, isOpen, canEdit, onToggle, estados, onChangeEstado, onClose }: EstadoDropdownCellProps) {
  const badgeRef = useRef<HTMLSpanElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ top: 0, left: 0 })

  const [maxH, setMaxH] = useState<number | undefined>(undefined)

  useLayoutEffect(() => {
    if (!isOpen || !badgeRef.current) return
    const rect = badgeRef.current.getBoundingClientRect()
    const vH = window.innerHeight
    const margin = 8
    const gap = 4
    const spaceBelow = vH - rect.bottom - gap - margin
    const spaceAbove = rect.top - gap - margin

    // Measure real dropdown height after first render
    const realH = dropdownRef.current?.scrollHeight || 340

    if (realH <= spaceBelow) {
      // Fits below
      setPos({ top: rect.bottom + gap, left: rect.left })
      setMaxH(undefined)
    } else if (realH <= spaceAbove) {
      // Fits above
      setPos({ top: rect.top - realH - gap, left: rect.left })
      setMaxH(undefined)
    } else {
      // Doesn't fit either way, use the larger space with scroll
      if (spaceBelow >= spaceAbove) {
        setPos({ top: rect.bottom + gap, left: rect.left })
        setMaxH(spaceBelow)
      } else {
        setPos({ top: margin, left: rect.left })
        setMaxH(spaceAbove)
      }
    }
  }, [isOpen])

  // Close on click outside
  useEffect(() => {
    if (!isOpen) return
    const handler = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (
        dropdownRef.current && !dropdownRef.current.contains(target) &&
        badgeRef.current && !badgeRef.current.contains(target)
      ) {
        onClose()
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [isOpen, onClose])

  return (
    <div className="lead-estado-inline">
      <span
        ref={badgeRef}
        className={badgeClass}
        style={{ cursor: canEdit ? 'pointer' : 'default' }}
        onClick={canEdit ? (e) => { e.stopPropagation(); onToggle(leadId) } : undefined}
      >
        {displayEstadoLead(estado)}
      </span>
      {isOpen && canEdit && createPortal(
        <div
          ref={dropdownRef}
          className="lead-estado-dropdown"
          style={{ position: 'fixed', top: pos.top, left: pos.left, zIndex: 'var(--z-dropdown)', maxHeight: maxH, overflowY: maxH ? 'auto' : undefined }}
          onClick={(e) => e.stopPropagation()}
        >
          {estados.map(est => (
            <button
              key={est}
              className={`lead-estado-dropdown-item ${est === estado ? 'active' : ''}`}
              onClick={(e) => {
                e.stopPropagation()
                if (est !== estado) onChangeEstado(leadId, est)
                else onClose()
              }}
            >
              <span className={`lead-estado-dot lead-estado-dot-${est.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s/g, '-')}`} />
              {est}
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  )
}
