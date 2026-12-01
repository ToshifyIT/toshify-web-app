// src/modules/leads/components/LeadDetailView.tsx
import { useState, useEffect, useRef, type ReactNode } from 'react'
import { Video, UserPlus, Edit2, MapPin, AlertTriangle, ExternalLink, RefreshCw } from 'lucide-react'
import { GoogleMap, Marker, Polygon } from '@react-google-maps/api'
import type { Lead, VerificacionDocumentos } from '../../../types/leads.types'
import { TabsBar, type TabsBarItem } from '../../../components/ui/TabsBar'
import { GOOGLE_MAPS_SCRIPT_URL } from '../../../lib/googleMaps'
import { supabase } from '../../../lib/supabase'
import { useConductoresEmbajador } from '../../../hooks/useConductoresEmbajador'
import { clasificarMotivoDesinteres } from '../leadMotivos'
import { estadoMonotributo } from '../monotributo'
import { formatFechaHora, formatPlata } from '../../../utils/format'
import { alertasLicencia, clasesDeLicencia } from '../licenciaLead'
import { AlertasLicencia } from './AlertasLicencia'
import { TurnoBadge } from '../../../components/ui/TurnoBadge'
import '../LeadsModule.css'

const detailMapStyle = {
  width: '100%',
  height: '170px',
  borderRadius: 'var(--radius-md)',
}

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

interface ZonaRestringida {
  id: string
  nombre: string
  poligono: { lat: number; lng: number }[]
}

// `fecha_de_nacimiento` y `vencimiento_licencia` son columnas date-only ("YYYY-MM-DD").
// Antes se formateaban con new Date(...) + timeZone de AR: eso interpreta el valor como
// medianoche UTC y al pasarlo a UTC-3 cae el DIA ANTERIOR a las 21:00 (por eso se veia
// "11/01/1994 21:00" para un nacimiento del 12/01/1994). Se leen los componentes del
// texto, sin construir un Date, que es el mismo criterio que usa formatDateOnly en
// LeadsModule.
function parseDateOnly(dateStr: string | undefined | null): { y: number; m: number; d: number } | null {
  if (!dateStr) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr))
  if (!match) return null
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) }
}

function formatDateOnly(dateStr: string | undefined | null): string {
  const p = parseDateOnly(dateStr)
  if (!p) return '-'
  return `${String(p.d).padStart(2, '0')}/${String(p.m).padStart(2, '0')}/${p.y}`
}

/** Edad en años cumplidos a partir de la fecha de nacimiento. null si no se puede calcular. */
function calcularEdad(dateStr: string | undefined | null): number | null {
  const p = parseDateOnly(dateStr)
  if (!p) return null
  const hoy = new Date()
  let edad = hoy.getFullYear() - p.y
  const difMes = hoy.getMonth() + 1 - p.m
  if (difMes < 0 || (difMes === 0 && hoy.getDate() < p.d)) edad--
  return edad >= 0 && edad < 120 ? edad : null
}

function getProcesoClass(proceso: string | undefined | null): string {
  if (!proceso) return 'lead-estado-pendiente'
  const p = proceso.toLowerCase()
  if (p.includes('ex conductor')) return 'lead-estado-ex-conductor'
  if (p.includes('descartado')) return 'lead-estado-descartado'
  if (p.includes('convertido')) return 'lead-estado-convertido'
  if (p.includes('proceso')) return 'lead-estado-proceso'
  return 'lead-estado-pendiente'
}

// Etiqueta visible del estado del lead. "No cumple edad" se muestra como "Descartado".
// Es SOLO visual: el valor real (estado_de_lead) no cambia, y los conteos/filtros
// siguen usando el estado real, no esta etiqueta.
function displayEstadoLead(estado: string | undefined | null): string {
  if (estado === 'No cumple edad') return 'Descartado'
  return estado || '-'
}

type PestanaFicha = 'personal' | 'contacto' | 'documentos' | 'verificacion' | 'operativo' | 'proceso'

/** Mismas partes y orden que el formulario de carga (LeadWizard), más la verificación del bot. */
const PESTANAS_FICHA: TabsBarItem<PestanaFicha>[] = [
  { id: 'personal', label: 'Personal' },
  { id: 'contacto', label: 'Contacto' },
  { id: 'documentos', label: 'Documentos' },
  { id: 'verificacion', label: 'Verificación documentos' },
  { id: 'operativo', label: 'Operativo' },
  { id: 'proceso', label: 'Proceso' },
]

const DOCUMENTOS_VERIFICADOS: { clave: keyof VerificacionDocumentos['documentos']; label: string }[] = [
  { clave: 'dni', label: 'DNI' },
  { clave: 'licencia', label: 'Licencia de conducir' },
  { clave: 'antecedentes', label: 'Antecedentes penales' },
  { clave: 'certificado', label: 'Certificado de domicilio' },
]

/** Observaciones una debajo de la otra, con guion. */
function ListaObservaciones({ items }: { items: string[] }) {
  if (!items.length) return null
  return (
    <ul style={{ margin: '4px 0 0', padding: 0, listStyle: 'none', fontSize: '12px', color: 'var(--text-secondary)' }}>
      {items.map((o, i) => <li key={i} style={{ marginTop: '2px' }}>- {o}</li>)}
    </ul>
  )
}

type FuenteLectura = 'gemini' | 'python' | 'pospuesto' | 'repetido' | 'error' | 'anterior'

/** Etiqueta de cada forma de lectura del bot (leads_documentos_lecturas.fuente). */
const FUENTES_LECTURA: Record<FuenteLectura, { label: string; color: string; titulo: string }> = {
  gemini: { label: '✨ Gemini', color: '#7C3AED', titulo: 'Leído con Gemini (IA, con costo)' },
  python: { label: '🐍 Python', color: 'var(--color-success)', titulo: 'Leído con Python (sin costo)' },
  pospuesto: { label: '⏳ Espera Gemini', color: 'var(--color-warning)', titulo: 'Python no pudo leer todo: se lee con Gemini cuando haya cupo' },
  repetido: { label: '♻️ Repetido', color: 'var(--text-tertiary)', titulo: 'Copia de otro archivo: se usó la lectura del otro' },
  error: { label: '⚠️ Error', color: 'var(--color-danger)', titulo: 'No se pudo leer' },
  anterior: { label: 'Anterior', color: 'var(--text-tertiary)', titulo: 'Leído antes del control por archivo' },
}
const ORDEN_FUENTES: FuenteLectura[] = ['gemini', 'python', 'pospuesto', 'repetido', 'error', 'anterior']

interface ArchivoLeido {
  nombre: string
  fuentes: FuenteLectura[]
  /** Última lectura con Gemini, si la hubo. */
  geminiEn: string | null
}

/**
 * Cómo leyó el bot cada archivo de la carpeta. Un mismo archivo puede tener varias
 * filas (una por tipo de documento que se buscó en él): se juntan por nombre.
 */
function useArchivosLeidos(leadId: string): ArchivoLeido[] | null {
  const [archivos, setArchivos] = useState<ArchivoLeido[] | null>(null)
  useEffect(() => {
    let activo = true
    setArchivos(null)
    supabase
      .from('leads_documentos_lecturas')
      .select('nombre, fuente, leido_en')
      .eq('lead_id', leadId)
      .eq('prueba', false)
      .then(({ data, error }) => {
        if (!activo) return
        // Sin la tabla (p. ej. modo demo) la tarjeta simplemente no se muestra
        if (error) {
          console.error('[Leads] No se pudieron leer las lecturas de documentos:', error)
          setArchivos([])
          return
        }
        const porNombre = new Map<string, ArchivoLeido>()
        for (const f of (data || []) as { nombre: string; fuente: FuenteLectura; leido_en: string | null }[]) {
          let a = porNombre.get(f.nombre)
          if (!a) porNombre.set(f.nombre, (a = { nombre: f.nombre, fuentes: [], geminiEn: null }))
          if (!a.fuentes.includes(f.fuente)) a.fuentes.push(f.fuente)
          if (f.fuente === 'gemini' && f.leido_en && (!a.geminiEn || f.leido_en > a.geminiEn)) a.geminiEn = f.leido_en
        }
        const lista = [...porNombre.values()]
        for (const a of lista) {
          a.fuentes.sort((x, y) => ORDEN_FUENTES.indexOf(x) - ORDEN_FUENTES.indexOf(y))
          // Ya leído con Gemini: lo que antes esperaba a Gemini quedó resuelto
          if (a.fuentes.includes('gemini')) a.fuentes = a.fuentes.filter(x => x !== 'pospuesto')
        }
        setArchivos(lista.sort((x, y) => x.nombre.localeCompare(y.nombre)))
      })
    return () => { activo = false }
  }, [leadId])
  return archivos
}

function TarjetaArchivosLeidos({ leadId }: { leadId: string }) {
  const archivos = useArchivosLeidos(leadId)
  if (!archivos?.length) return null
  const conGemini = archivos.filter(a => a.fuentes.includes('gemini')).length
  return (
    <Tarjeta titulo={`Lectura de archivos (${conGemini} de ${archivos.length} con Gemini)`}>
      {archivos.map(a => (
        <div key={a.nombre} className="lead-detail-item lead-detail-item--largo">
          <span className="lead-detail-item-label" style={{ wordBreak: 'break-word' }}>{a.nombre}</span>
          <span className="lead-detail-item-value" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'baseline' }}>
            {a.fuentes.map(f => (
              <span key={f} title={FUENTES_LECTURA[f].titulo} style={{ fontWeight: 600, fontSize: '12px', color: FUENTES_LECTURA[f].color }}>
                {FUENTES_LECTURA[f].label}
              </span>
            ))}
            {a.geminiEn && (
              <span style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>
                {formatFechaHora(a.geminiEn, { segundos: false })}
              </span>
            )}
          </span>
        </div>
      ))}
    </Tarjeta>
  )
}

/** Pestaña "Verificación documentos": qué encontró el bot en la carpeta de Drive del lead. */
function VerificacionDocumentosVista({ leadId, verificacion }: { leadId: string; verificacion: VerificacionDocumentos | null | undefined }) {
  if (!verificacion?.documentos) {
    return (
      <Tarjeta titulo="Verificación documentos">
        <div style={{ fontSize: '13px', color: 'var(--text-tertiary)' }}>
          Todavía no se revisaron los documentos de este lead (el bot revisa la carpeta de Sellium Docs cada 30 minutos).
        </div>
      </Tarjeta>
    )
  }
  return (
    <>
      <Tarjeta titulo="Documentos en la carpeta">
        {DOCUMENTOS_VERIFICADOS.map(({ clave, label }) => {
          const doc = verificacion.documentos[clave]
          // Sin leer todavía (y nada leído de ese documento): "Pendiente", no "No"
          const enLectura = !doc?.encontrado && !!doc?.pendiente
          return (
            <div key={clave} className="lead-detail-item lead-detail-item--largo">
              <span className="lead-detail-item-label">{label}</span>
              <span className="lead-detail-item-value">
                <span style={{
                  fontWeight: 600,
                  color: doc?.encontrado ? 'var(--color-success)' : enLectura ? 'var(--color-warning)' : 'var(--color-danger)',
                }}>
                  {doc?.encontrado ? 'Sí' : enLectura ? 'Pendiente de lectura' : 'No'}
                </span>
                <ListaObservaciones items={doc?.observaciones || []} />
              </span>
            </div>
          )
        })}
      </Tarjeta>
      <Tarjeta titulo="Revisión">
        <Item label="Última revisión" valor={formatFechaHora(verificacion.actualizado, { segundos: false })} />
        {verificacion.estado_auto ? (
          <Item
            label="Estado (automático)"
            valor={`${verificacion.estado_auto.de || 'Sin estado'} → ${verificacion.estado_auto.a} · ${formatFechaHora(verificacion.estado_auto.fecha, { segundos: false })}`}
            largo
          />
        ) : null}
        <Item
          label="Carpeta"
          valor={verificacion.carpeta ? (
            <a href={verificacion.carpeta} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--color-primary)' }}>
              Abrir en Drive <ExternalLink size={11} style={{ verticalAlign: 'middle' }} />
            </a>
          ) : null}
        />
        {verificacion.generales?.length ? (
          <div className="lead-detail-item lead-detail-item--largo">
            <span className="lead-detail-item-label">Otras observaciones</span>
            <span className="lead-detail-item-value"><ListaObservaciones items={verificacion.generales} /></span>
          </div>
        ) : null}
      </Tarjeta>
      <TarjetaArchivosLeidos leadId={leadId} />
    </>
  )
}

const siNo = (v: boolean | null | undefined) => (v === true ? 'Sí' : v === false ? 'No' : null)

function Tarjeta({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="lead-detail-card">
      <div className="lead-detail-card-title">{titulo}</div>
      {children}
    </div>
  )
}

const SITUACIONES_BCRA: Record<number, string> = {
  0: 'Sin deudas',
  1: 'Normal',
  2: 'Riesgo bajo',
  3: 'Riesgo medio',
  4: 'Riesgo alto',
  5: 'Irrecuperable',
  6: 'Irrecuperable por disposición técnica',
}

/** Nivel de alerta (Parámetros > Riesgo BCRA): solo texto en color, sin fondo. */
const NIVELES_BCRA: Record<'verde' | 'amarillo' | 'rojo', { label: string; color: string }> = {
  verde: { label: 'Verde', color: 'var(--color-success)' },
  amarillo: { label: 'Amarillo', color: 'var(--color-warning)' },
  rojo: { label: 'Rojo', color: 'var(--color-danger)' },
}

/** Color del texto de la situación (sin fondo): verde normal, amarillo 2-3, rojo 4 a 6. */
function colorSituacionBcra(situacion: number): string {
  if (situacion <= 1) return 'var(--color-success)'
  if (situacion <= 3) return 'var(--color-warning)'
  return 'var(--color-danger)'
}

/** "27289938724" -> "27-28993872-4" */
function formatCuil(cuil: string): string {
  return /^\d{11}$/.test(cuil) ? `${cuil.slice(0, 2)}-${cuil.slice(2, 10)}-${cuil.slice(10)}` : cuil
}

/** "202609" -> "09/2026" */
function periodoBcra(periodo: string | null | undefined): string | null {
  return periodo && /^\d{6}$/.test(periodo) ? `${periodo.slice(4)}/${periodo.slice(0, 4)}` : null
}

/**
 * Resumen de la consulta automática a la Central de Deudores del BCRA
 * (server-bcra.js): situación, deuda, cheques y detalle por entidad.
 */
function TarjetaBcra({ lead }: { lead: Lead }) {
  if (!lead.bcra_consultado_at) {
    return (
      <Tarjeta titulo="BCRA">
        <Item
          label="Situación"
          valor={!lead.cuit && !lead.dni
            ? 'Sin CUIT ni DNI: se consulta cuando se cargue alguno'
            : 'Pendiente: se consulta en los próximos minutos'}
          largo
        />
      </Tarjeta>
    )
  }
  if (lead.bcra_error) {
    return (
      <Tarjeta titulo="BCRA">
        <Item
          label="Situación"
          valor={<span style={{ color: 'var(--color-warning)' }}>Sin validar: {lead.bcra_error}</span>}
          largo
        />
        {lead.bcra_cuil && <Item label="CUIL consultado" valor={formatCuil(lead.bcra_cuil)} />}
        <Item label="Consulta" valor={formatFechaHora(lead.bcra_consultado_at, { segundos: false })} />
      </Tarjeta>
    )
  }
  const situacion = lead.bcra_situacion ?? 0
  const entidades = lead.bcra_detalle?.entidades ?? []
  const judicial = entidades.some(e => e.proceso_judicial)
  const deudaAtraso = entidades.filter(e => e.situacion >= 2).reduce((acc, e) => acc + e.monto, 0)
  const nivel = lead.bcra_nivel ? NIVELES_BCRA[lead.bcra_nivel] : null
  return (
    <Tarjeta titulo="BCRA">
      {nivel && (
        <Item
          label="Alerta"
          largo
          valor={
            <span>
              <span style={{ color: nivel.color, fontWeight: 600 }}>{nivel.label}</span>
              {lead.bcra_nivel_motivo ? ` - ${lead.bcra_nivel_motivo}` : ''}
            </span>
          }
        />
      )}
      <Item
        label="Situación"
        valor={
          <span style={{ color: colorSituacionBcra(situacion), fontWeight: 600 }}>
            {situacion > 0 ? `${situacion} - ` : ''}{SITUACIONES_BCRA[situacion] ?? '-'}
          </span>
        }
      />
      <Item label="Deuda con atraso" valor={formatPlata(deudaAtraso)} />
      <Item label="Deuda total" valor={formatPlata(lead.bcra_deuda_total ?? 0)} />
      <Item label="Entidades" valor={entidades.length} />
      <Item label="Cheques rechazados" valor={lead.bcra_cheques ? lead.bcra_cheques : 'No'} />
      <Item label="Proceso judicial" valor={judicial ? 'Sí' : 'No'} />
      {entidades.length > 0 && (
        <Item
          label="Por entidad"
          largo
          valor={entidades.map(e => (
            <div key={e.entidad}>
              {e.entidad}:{' '}
              <span style={{ color: colorSituacionBcra(e.situacion) }}>situación {e.situacion}</span>
              , {formatPlata(e.monto)}
            </div>
          ))}
        />
      )}
      {lead.bcra_nombre && <Item label="Nombre en el BCRA" valor={lead.bcra_nombre} />}
      {lead.bcra_cuil && (
        <Item
          label="CUIL consultado"
          valor={`${formatCuil(lead.bcra_cuil)}${lead.bcra_cuil_origen === 'dni' ? ' (armado desde el DNI)' : ''}`}
        />
      )}
      <Item label="Período informado" valor={periodoBcra(lead.bcra_detalle?.periodo)} />
      <Item label="Consulta" valor={formatFechaHora(lead.bcra_consultado_at, { segundos: false })} />
    </Tarjeta>
  )
}

/** Fila etiqueta / valor. `largo`: textos de varias líneas. Vacío = guion. */
function Item({ label, valor, largo, mono }: {
  label: string
  valor: ReactNode | null | undefined
  largo?: boolean
  mono?: boolean
}) {
  const vacio = valor === null || valor === undefined || valor === '' || valor === '-'
  return (
    <div className={`lead-detail-item${largo ? ' lead-detail-item--largo' : ''}`}>
      <span className="lead-detail-item-label">{label}</span>
      <span
        className={`lead-detail-item-value${vacio ? ' lead-detail-item-value--vacio' : ''}`}
        style={mono ? { fontSize: '11px', fontFamily: 'var(--font-mono)' } : undefined}
      >
        {vacio ? '-' : valor}
      </span>
    </div>
  )
}

/** Turno del resumen: los valores normalizados de Leads van con el TurnoBadge sobrio. */
function turnoResumen(turno: string | null | undefined): ReactNode {
  const t = (turno || '').trim().toLowerCase()
  if (!t) return '-'
  if (t === 'diurno' || t === 'nocturno') return <TurnoBadge turno={t} conTexto />
  if (t.includes('cargo')) return <TurnoBadge turno="a_cargo" conTexto />
  if (t.startsWith('sin pref')) return <TurnoBadge turno={null} />
  return turno
}

/** Dato del resumen de arriba. */
function Dato({ label, valor, tono }: { label: string; valor: ReactNode; tono?: 'bien' | 'mal' }) {
  return (
    <div className={`lead-detail-dato${tono ? ` lead-detail-dato--${tono}` : ''}`}>
      <span className="lead-detail-dato-label">{label}</span>
      <span className="lead-detail-dato-valor" title={typeof valor === 'string' ? valor : undefined}>{valor}</span>
    </div>
  )
}

interface LeadDetailViewProps {
  lead: Lead
  onEdit?: () => void
  onConvert?: () => void
  zonasRestringidas?: ZonaRestringida[]
  enZonaRestringida?: string | null
  onRecalcularUbicacion?: (lead: Lead) => Promise<void>
  /** Botón "Ver Videocuestionario" (Hireflix). Distribución en mapa lo oculta. */
  mostrarVideocuestionario?: boolean
}

export function LeadDetailView({ lead, onEdit, onConvert, zonasRestringidas = [], enZonaRestringida, onRecalcularUbicacion, mostrarVideocuestionario = true }: LeadDetailViewProps) {
  const mapRef = useRef<google.maps.Map | null>(null)
  const [recalculando, setRecalculando] = useState(false)
  const { nombrePorId: embajadorPorId } = useConductoresEmbajador()
  const [pestana, setPestana] = useState<PestanaFicha>('personal')

  const handleRecenter = () => {
    if (mapRef.current && lead.latitud != null && lead.longitud != null) {
      mapRef.current.panTo({ lat: lead.latitud, lng: lead.longitud })
      mapRef.current.setZoom(14)
    }
  }

  const handleRecalcular = async () => {
    if (!onRecalcularUbicacion || recalculando) return
    setRecalculando(true)
    try {
      await onRecalcularUbicacion(lead)
    } finally {
      setRecalculando(false)
    }
  }

  const mapaYUbicacion = (
    <>
      {lead.latitud != null && lead.longitud != null && (
        <>
          <LeadDetailMap
            lat={lead.latitud}
            lng={lead.longitud}
            zonasRestringidas={zonasRestringidas}
            enZonaRestringida={!!enZonaRestringida}
            nombreZona={enZonaRestringida || undefined}
            mapRef={mapRef}
          />
          {lead.direccion && onRecalcularUbicacion && (
            <div style={{ marginTop: '6px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                type="button"
                onClick={handleRecalcular}
                disabled={recalculando}
                style={{ fontSize: '11px', color: 'var(--color-primary)', background: 'none', border: '1px solid var(--color-primary)', borderRadius: 'var(--radius-sm)', padding: '3px 8px', cursor: recalculando ? 'default' : 'pointer', opacity: recalculando ? 0.6 : 1, display: 'flex', alignItems: 'center', gap: '4px' }}
              >
                <RefreshCw size={12} /> {recalculando ? 'Recalculando...' : 'Recalcular ubicación'}
              </button>
              {lead.direccion_geocode_estado === 'aproximado' && (
                <span style={{ fontSize: '11px', color: '#B45309' }}>Ubicación aproximada</span>
              )}
            </div>
          )}
        </>
      )}
      {lead.direccion && lead.latitud == null && lead.direccion_geocode_estado !== 'sin_resultado' && (
        <div style={{ marginTop: '8px', padding: '8px 12px', background: '#FEF3C7', borderRadius: 'var(--radius-sm)', fontSize: '11px', color: '#92400E', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <MapPin size={12} /> Geocodificando dirección...
        </div>
      )}
      {lead.direccion && lead.latitud == null && lead.direccion_geocode_estado === 'sin_resultado' && (
        <div style={{ marginTop: '8px', padding: '8px 12px', background: '#FEF3C7', borderRadius: 'var(--radius-sm)', fontSize: '11px', color: '#92400E', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <MapPin size={12} /> No se pudo ubicar la dirección
          </span>
          {onRecalcularUbicacion && (
            <button
              type="button"
              onClick={handleRecalcular}
              disabled={recalculando}
              style={{ fontSize: '11px', color: '#92400E', background: 'none', border: '1px solid #92400E', borderRadius: 'var(--radius-sm)', padding: '3px 8px', cursor: recalculando ? 'default' : 'pointer', opacity: recalculando ? 0.6 : 1, display: 'flex', alignItems: 'center', gap: '4px' }}
            >
              <RefreshCw size={12} /> {recalculando ? 'Recalculando...' : 'Reintentar'}
            </button>
          )}
        </div>
      )}
    </>
  )

  return (
    <div className="lead-detail">
      <div className="lead-detail-header">
        <div>
          <p className="lead-detail-id">ID: {lead.id.slice(0, 8)}...</p>
          <h3>{lead.nombre_completo || 'Sin nombre'}</h3>
          {lead.proceso && (
            <span className={`lead-estado-badge ${getProcesoClass(lead.proceso)}`} style={{ marginTop: '4px' }}>
              {lead.proceso}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          {mostrarVideocuestionario && (() => {
            const guiaMap: Record<string, string> = { marina: '687169f1bda19bb1e7faa1bc', manuel: '6877eeff3042007628cd1ad7' }
            const entrevistador = (lead.entrevistador_asignado || '').trim().toLowerCase()
            const idGuia = guiaMap[entrevistador] || null
            const idHireflix = lead.id_hireflix?.trim() || null
            const faltantes: string[] = []
            if (!idGuia) faltantes.push('No tiene capitán asignado')
            if (!idHireflix) faltantes.push('No tiene videocuestionario')
            const habilitado = !!idGuia && !!idHireflix
            const url = habilitado ? `https://admin.hireflix.com/es/jobs/${idGuia}/interview/${idHireflix}` : ''
            return (
              <span style={{ position: 'relative', display: 'inline-block' }} className="hireflix-btn-wrapper">
                <button
                  className={`btn-sm ${habilitado ? 'btn-primary' : 'btn-secondary'}`}
                  disabled={!habilitado}
                  onClick={() => { if (habilitado) window.open(url, '_blank') }}
                >
                  <Video size={14} /> Ver Videocuestionario
                </button>
                {!habilitado && (
                  <div className="hireflix-tooltip">
                    {faltantes.map((f, i) => <div key={i}>{f}</div>)}
                  </div>
                )}
              </span>
            )
          })()}
          {onConvert && (
            <button className="btn-primary btn-sm" onClick={onConvert}>
              <UserPlus size={14} /> Convertir a Conductor
            </button>
          )}
          {onEdit && (
            <button className="btn-secondary btn-sm" onClick={onEdit}>
              <Edit2 size={14} /> Editar
            </button>
          )}
        </div>
      </div>

      {/* Resumen: lo que más se mira, visible en todas las pestañas */}
      <div className="lead-detail-resumen">
        <Dato label="Estado" valor={displayEstadoLead(lead.estado_de_lead)} />
        <Dato
          label="Zona"
          valor={lead.latitud != null && lead.longitud != null
            ? (enZonaRestringida ? `Restringida · ${lead.zona || '-'}` : `Aprobada · ${lead.zona || '-'}`)
            : (lead.zona || '-')}
          tono={lead.latitud != null && lead.longitud != null ? (enZonaRestringida ? 'mal' : 'bien') : undefined}
        />
        <Dato label="Turno" valor={turnoResumen(lead.turno)} />
        <Dato label="Licencia" valor={lead.licencia || '-'} />
        <Dato label="Teléfono" valor={lead.phone || lead.whatsapp_number || '-'} />
        <Dato label="Capitán" valor={lead.entrevistador_asignado || '-'} />
      </div>

      {/* Leads de «Registrá tu auto» (web): dueño que ofrece su auto. Los datos del
          auto no son de conductor, así que van aparte y a la vista, arriba de las pestañas. */}
      {(lead.tipo === 'auto' || lead.marca_y_modelo_de_vehiculo || lead.km_de_auto) && (
        <div className="lead-detail-cards" style={{ height: 'auto', overflow: 'visible' }}>
          <Tarjeta titulo="Auto ofrecido">
            <Item label="Vehículo" valor={lead.marca_y_modelo_de_vehiculo} />
            <Item label="Kilometraje" valor={lead.km_de_auto ? `${Number(lead.km_de_auto).toLocaleString('es-AR')} km` : null} />
            <Item label="Ciudad" valor={lead.city} />
          </Tarjeta>
        </div>
      )}

      {/* Mismas partes que el formulario de carga (LeadWizard) */}
      <TabsBar tabs={PESTANAS_FICHA} active={pestana} onChange={setPestana} className="tabs-bar--modal" ariaLabel="Secciones del lead" />

      <div className="lead-detail-cards">
        {pestana === 'personal' && (
          <>
            <Tarjeta titulo="Identidad">
              <Item label="DNI" valor={lead.dni} />
              <Item label={estadoMonotributo(lead.monotributo) === 'no' ? 'CUIL' : 'CUIT'} valor={lead.cuit} />
              <Item label="Fecha de nacimiento" valor={formatDateOnly(lead.fecha_de_nacimiento)} />
              <Item label="Edad" valor={calcularEdad(lead.fecha_de_nacimiento) ?? lead.edad} />
              <Item label="Nacionalidad" valor={lead.nacionalidad} />
              <Item label="Estado civil" valor={lead.estado_civil} />
              <Item label="Sede" valor={lead.sede} />
            </Tarjeta>
            <Tarjeta titulo="Perfil">
              <Item label="Antecedentes penales" valor={siNo(lead.antecedentes_penales)} />
              <Item label="Experiencia previa" valor={lead.experiencia_previa} />
              <Item label="Experiencia de manejo" valor={lead.experiencia_manejo} largo />
              <Item label="Disponibilidad" valor={lead.disponibilidad} />
              <Item label="BCRA" valor={lead.bcra} />
              <Item label="Monotributo" valor={lead.monotributo} />
              {estadoMonotributo(lead.monotributo) === 'no' && (
                <Item label="Motivo sin monotributo" valor={lead.motivo_sin_monotributo} largo />
              )}
            </Tarjeta>
          </>
        )}

        {pestana === 'contacto' && (
          <>
            <Tarjeta titulo="Contacto">
              <Item label="Teléfono (WhatsApp)" valor={lead.phone || lead.whatsapp_number} />
              <Item label="Teléfono secundario" valor={lead.telefono_secundario} />
              <Item label="Email app (Cabify)" valor={lead.email} />
              <Item label="Mail de respaldo" valor={lead.mail_de_respaldo} />
              <div className="lead-detail-subtitulo">Contacto de emergencia</div>
              <Item label="Nombre" valor={lead.contacto_de_emergencia || lead.datos_de_emergencia} />
              <Item label="Teléfono" valor={lead.telefono_emergencia} />
              <Item label="Parentesco" valor={lead.parentesco_emergencia} />
              <Item label="Dirección" valor={lead.direccion_emergencia} largo />
              <Item
                label="Verificado"
                valor={lead.verificacion_emergencia == null ? null : lead.verificacion_emergencia ? 'Sí' : 'No'}
              />
            </Tarjeta>
            <Tarjeta titulo="Dirección">
              <Item label="Zona" valor={lead.zona} />
              <div className="lead-detail-item">
                <span className="lead-detail-item-label">Dirección</span>
                <span className="lead-detail-item-value">
                  {lead.direccion && lead.latitud != null && lead.longitud != null ? (
                    <span onClick={handleRecenter} style={{ color: 'var(--color-primary)', cursor: 'pointer' }}>
                      {lead.direccion}
                    </span>
                  ) : (lead.direccion || '-')}
                </span>
              </div>
              <Item label="Complemento" valor={lead.direccion_complementaria} />
              {mapaYUbicacion}
            </Tarjeta>
          </>
        )}

        {pestana === 'documentos' && (
          <>
            <AlertasLicencia mensajes={alertasLicencia(clasesDeLicencia(lead.categorias_licencia || [], lead.categoria_licencia, lead.categoria_licencia_otra))} />
            <Tarjeta titulo="Licencia">
              <Item label="¿Tiene licencia?" valor={lead.licencia} />
              <Item label="Nro. licencia" valor={lead.numero_licencia} />
              <Item
                label="Categoría"
                valor={lead.categoria_licencia === 'Otros' ? `Otros: ${lead.categoria_licencia_otra || '-'}` : lead.categoria_licencia}
              />
              <Item label="Obtención de la categoría" valor={formatDateOnly(lead.fecha_categoria_licencia)} />
              <Item label="Obtención B1" valor={formatDateOnly(lead.fecha_licencia_b1)} />
              <Item label="Obtención D1" valor={formatDateOnly(lead.fecha_licencia_d1)} />
              {lead.categorias_licencia?.length ? (
                <Item label="Categorías (histórico)" valor={lead.categorias_licencia.join(', ')} />
              ) : null}
              <Item label="Estado" valor={lead.estado_licencia} />
              <Item label="Tipo" valor={lead.tipo_licencia} />
              <Item label="Vencimiento" valor={formatDateOnly(lead.vencimiento_licencia)} />
            </Tarjeta>
            <Tarjeta titulo="Otros documentos">
              <Item label="RNR" valor={lead.rnr} />
              <Item label="Fecha RNR" valor={formatDateOnly(lead.fecha_rnr)} />
              <Item label="Certificado de dirección" valor={lead.certificado_direccion} />
              <Item label="CBU" valor={lead.cbu} mono />
            </Tarjeta>
          </>
        )}

        {pestana === 'verificacion' && <VerificacionDocumentosVista leadId={lead.id} verificacion={lead.verificacion_documentos} />}

        {pestana === 'operativo' && (
          <Tarjeta titulo="Datos operativos">
            <Item label="Turno" valor={lead.turno} />
            <Item label="Cuenta Cabify" valor={lead.cuenta_cabify} />
            <Item label="Cuenta DiDi" valor={lead.cuenta_didi} />
            <Item label="Cochera" valor={lead.cochera} />
          </Tarjeta>
        )}

        {pestana === 'proceso' && (
          <>
            <Tarjeta titulo="Proceso">
              <Item label="Estado de lead" valor={displayEstadoLead(lead.estado_de_lead)} />
              {lead.estado_de_lead === 'No le interesa' && (
                <div className="lead-detail-item">
                  <span className="lead-detail-item-label">Motivo desinterés</span>
                  <span className="lead-detail-item-value">
                    {clasificarMotivoDesinteres(lead.causal_de_cierre)}
                    {lead.motivo_desinteres && <span> - {lead.motivo_desinteres}</span>}
                    {lead.causal_de_cierre && lead.causal_de_cierre !== clasificarMotivoDesinteres(lead.causal_de_cierre) && (
                      <span style={{ display: 'block', fontSize: '11px', color: 'var(--text-tertiary)', marginTop: '2px' }}>({lead.causal_de_cierre})</span>
                    )}
                  </span>
                </div>
              )}
              <Item label="Capitán" valor={lead.entrevistador_asignado} />
              <Item label="Fuente" valor={lead.fuente_de_lead} />
              <Item label="Fuente pauta" valor={lead.fuente_pauta} />
              <div className="lead-detail-item">
                <span className="lead-detail-item-label">Id fuente</span>
                <span className="lead-detail-item-value" style={{ maxWidth: '300px', textAlign: 'right', wordBreak: 'break-all' }}>
                  {lead.id_fuente
                    ? <a href={lead.id_fuente} target="_blank" rel="noopener noreferrer">{lead.id_fuente}</a>
                    : '-'}
                </span>
              </div>
              <Item label="Referido" valor={siNo(lead.referido)} />
              <Item label="Embajador" valor={lead.embajador_id ? embajadorPorId.get(lead.embajador_id) : null} />
            </Tarjeta>
            <Tarjeta titulo="Notas">
              <Item label="Detalle Hireflix" valor={lead.resumen_hireflix} largo />
              <Item label="Observaciones" valor={lead.observaciones} largo />
            </Tarjeta>
            <TarjetaBcra lead={lead} />
          </>
        )}
      </div>
    </div>
  )
}

// =====================================================
// LEAD DETAIL MAP (mapa interactivo con zonas restringidas)
// =====================================================

interface LeadDetailMapProps {
  lat: number
  lng: number
  zonasRestringidas: ZonaRestringida[]
  enZonaRestringida: boolean
  nombreZona?: string
  mapRef?: React.MutableRefObject<google.maps.Map | null>
}

function LeadDetailMap({ lat, lng, zonasRestringidas, enZonaRestringida, nombreZona, mapRef }: LeadDetailMapProps) {
  const [mapsReady, setMapsReady] = useState(false)

  useEffect(() => {
    if ((window as any).google?.maps) {
      setMapsReady(true)
      return
    }
    // Cargar el script si aún no está
    loadGoogleMapsAPI().then(() => setMapsReady(true)).catch(() => {})
  }, [])

  if (!mapsReady) {
    return (
      <div style={{ marginTop: '8px', height: '170px', borderRadius: 'var(--radius-md)', border: '1px solid #e5e7eb', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f9fafb' }}>
        <span style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>Cargando mapa...</span>
      </div>
    )
  }

  return (
    <div style={{ marginTop: '8px' }}>
      {enZonaRestringida && nombreZona && (
        <div style={{ marginBottom: '6px', padding: '6px 10px', background: 'var(--badge-red-bg)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--badge-red-text)', fontSize: '12px', color: 'var(--badge-red-text)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
          <AlertTriangle size={14} /> Zona Restringida: {nombreZona}
        </div>
      )}
      <div style={{ borderRadius: 'var(--radius-md)', overflow: 'hidden', border: `2px solid ${enZonaRestringida ? 'var(--color-primary)' : 'var(--badge-green-text)'}` }}>
        <GoogleMap
          mapContainerStyle={detailMapStyle}
          center={{ lat, lng }}
          zoom={14}
          onLoad={(map) => { if (mapRef) mapRef.current = map }}
          onUnmount={() => { if (mapRef) mapRef.current = null }}
          options={{
            disableDefaultUI: true,
            zoomControl: true,
            mapTypeControl: false,
            streetViewControl: false,
            // Sin los lugares de Google (plazas, comercios): al tocarlos abrían un
            // cartel "No se ha podido cargar la información del sitio"
            clickableIcons: false,
            fullscreenControl: false,
          }}
        >
          <Marker
            position={{ lat, lng }}
            icon={{
              path: 0, // google.maps.SymbolPath.CIRCLE
              scale: 10,
              fillColor: enZonaRestringida ? '#FF0033' : '#22C55E',
              fillOpacity: 1,
              strokeColor: '#FFFFFF',
              strokeWeight: 3,
            }}
            title={enZonaRestringida ? 'Zona Restringida' : 'Ubicación del lead'}
          />
          {zonasRestringidas.map(zona => (
            zona.poligono && (
              <Polygon
                key={zona.id}
                paths={zona.poligono.map(p => ({ lat: p.lat, lng: p.lng }))}
                options={{
                  fillColor: '#FF0033',
                  fillOpacity: 0.15,
                  strokeColor: '#FF0033',
                  strokeOpacity: 0.6,
                  strokeWeight: 2,
                }}
              />
            )
          ))}
        </GoogleMap>
      </div>
      <div style={{ marginTop: '6px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        {!enZonaRestringida ? (
          <span style={{ fontSize: '11px', color: '#16A34A', fontWeight: 500 }}>Zona Aprobada</span>
        ) : <span />}
        <a
          href={`https://www.google.com/maps?q=${lat},${lng}`}
          target="_blank"
          rel="noopener noreferrer"
          style={{ fontSize: '11px', color: 'var(--color-primary)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '4px' }}
        >
          <ExternalLink size={12} /> Abrir en Google Maps
        </a>
      </div>
    </div>
  )
}

export type { LeadDetailViewProps }
