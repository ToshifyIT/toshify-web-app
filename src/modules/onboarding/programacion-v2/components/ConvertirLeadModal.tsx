// src/modules/onboarding/components/ConvertirLeadModal.tsx
//
// Convierte un lead en conductor desde el envio a entrega de una programacion.
//
// Por que existe: una programacion puede tener un turno ocupado por un LEAD
// (ver sql/programaciones_leads_columns.sql). Al enviarla a entrega hace falta
// un conductor real, porque asignaciones_conductores.conductor_id es FK a
// `conductores`. Este modal completa los datos que la conversion exige y la
// ejecuta; quien lo llama se encarga de repuntar la programacion al conductor
// nuevo.
//
// Muestra los 16 campos obligatorios precargados y editables, no solo los que
// faltan: asi tambien se puede corregir un dato mal cargado sin salir de aca.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { X, Loader2, AlertTriangle, ChevronLeft, User, IdCard, Phone, Briefcase, FileText } from 'lucide-react'
import { TabsBar, type TabsBarItem } from '../../../../components/ui/TabsBar'
import { supabase } from '../../../../lib/supabase'
import { showWarning } from '../../../../utils/toast'
import {
  buscarConductorExistente,
  convertirLeadAConductor,
  validarCamposConversion,
  type CatalogosConversion,
  type OpcionCatalogo,
} from '../../../leads/conversionLeadAConductor'
import { avisarTrazaBcra, pedirExcepcionBcra } from '../../../leads/ingresoBcra'
import { estadoMonotributo } from '../../../leads/monotributo'
import { alertasLicencia, CATEGORIAS_LICENCIA_LEAD, clasesDeLicencia, licenciaSiNo, normalizarLicenciaAlGuardar } from '../../../leads/licenciaLead'
import { PARENTESCOS_EMERGENCIA } from '../../../leads/contactoEmergencia'
import { GUIAS_ACTIVOS } from '../../../leads/guias'
import { useConductoresEmbajador } from '../../../../hooks/useConductoresEmbajador'
import { ConductorAutocomplete } from '../../../../components/ui/ConductorAutocomplete'
import { AlertasLicencia } from '../../../leads/components/AlertasLicencia'
import type { Lead } from '../../../../types/leads.types'
import {
  validarCuit,
  validarDireccion,
  validarDni,
  validarEmail,
  validarFechaNacimiento,
  validarFechaVencimiento,
  validarNombreCompleto,
  validarNumeroLicencia,
  validarTelefono,
  validarUrl,
} from '../../../../utils/validacionesCampos'

interface Props {
  leadId: string
  /** Turno que ocupa, solo para el titulo. */
  turnoLabel: string
  usuario: string
  sedeFallbackId?: string | null
  onCancel: () => void
  /** Volver al aviso de leads pendientes, guardando lo editado. */
  onVolver: () => void
  /**
   * Se llama con el conductor resultante (creado o fusionado).
   *
   * El aviso de exito lo da QUIEN LLAMA, despues de desmontar este modal:
   * SweetAlert2 se dibuja en z-index 1060 y este modal esta en 10001, asi que
   * un Swal lanzado desde aca queda TAPADO y su `await` no termina nunca
   * (el usuario no puede clickear un boton que no ve).
   */
  onConvertido: (conductorId: string, nombreConductor: string, esFusion: boolean) => void
}

const CATALOGO_VACIO: CatalogosConversion = {
  estadosLicencia: [],
  tiposLicencia: [],
  nacionalidades: [],
  estadosCiviles: [],
  categoriasLicencia: [],
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '8px 10px',
  border: '1px solid var(--border-primary)',
  borderRadius: 'var(--radius-sm)',
  fontSize: '13px',
  fontFamily: 'inherit',
  background: 'var(--modal-bg)',
  color: 'var(--text-primary)',
}

/**
 * A nivel de modulo A PROPOSITO.
 *
 * Definido dentro del componente, cada render creaba un tipo de componente
 * nuevo: React desmontaba el subarbol y lo volvia a montar, asi que el input
 * perdia el foco en cada tecla. Declarado aca la identidad es estable y se
 * puede escribir de corrido.
 */
type Pestana = 'personal' | 'contacto' | 'licencia' | 'operativo' | 'documentacion'

const PESTANAS: TabsBarItem<Pestana>[] = [
  { id: 'personal', label: 'Personal', icon: User },
  { id: 'contacto', label: 'Contacto', icon: Phone },
  { id: 'licencia', label: 'Licencia', icon: IdCard },
  { id: 'operativo', label: 'Operativo', icon: Briefcase },
  { id: 'documentacion', label: 'Documentación', icon: FileText },
]

/** Pestaña de un campo faltante (por el texto que devuelve la validación). */
function pestanaDeFaltante(texto: string): Pestana {
  if (/tel[eé]fono|email|direcci[oó]n|emergencia/i.test(texto)) return 'contacto'
  if (/licencia|obtenci[oó]n|categor[ií]a|vencimiento/i.test(texto)) return 'licencia'
  if (/experiencia|cochera|capit[aá]n|referido|embajador/i.test(texto)) return 'operativo'
  if (/documentaci[oó]n|drive/i.test(texto)) return 'documentacion'
  return 'personal'
}

/** Pestaña de cada campo con error de formato. */
const PESTANA_DE_CAMPO: Partial<Record<keyof Lead, Pestana>> = {
  nombre_completo: 'personal', dni: 'personal', cuit: 'personal', fecha_de_nacimiento: 'personal',
  phone: 'contacto', email: 'contacto', direccion: 'contacto',
  numero_licencia: 'licencia', vencimiento_licencia: 'licencia',
  url_folder: 'documentacion',
}

const tituloSeccion: React.CSSProperties = {
  fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)',
  paddingBottom: '8px', marginBottom: '14px', borderBottom: '1px solid var(--border-primary)',
}

function Campo({
  label,
  obligatorio,
  error,
  children,
}: {
  label: string
  obligatorio?: boolean
  /** Mensaje de formato invalido. Pinta el campo y se muestra debajo. */
  error?: string
  children: React.ReactNode
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }} data-error={error ? 'si' : undefined}>
      <label style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)' }}>
        {label} {obligatorio && <span style={{ color: '#ff0033' }}>*</span>}
      </label>
      {children}
      {error && (
        <span style={{ fontSize: '11px', color: '#DC2626', lineHeight: 1.3 }}>{error}</span>
      )}
    </div>
  )
}

export function ConvertirLeadModal({
  leadId,
  turnoLabel,
  usuario,
  sedeFallbackId,
  onCancel,
  onVolver,
  onConvertido,
}: Props) {
  const [cargando, setCargando] = useState(true)
  const [guardando, setGuardando] = useState(false)
  // Paso en curso: si algo se traba, el boton dice DONDE se trabo.
  const [paso, setPaso] = useState('')
  const [errorConversion, setErrorConversion] = useState<string | null>(null)
  const [guardadoOk, setGuardadoOk] = useState(false)
  // Copia del lead tal como vino de la BD. Sirve para no escribir si el
  // operador solo miro y se fue: un UPDATE sin cambios es ruido en la tabla.
  const leadOriginal = useRef<Lead | null>(null)
  const [saliendo, setSaliendo] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lead, setLead] = useState<Lead | null>(null)
  const [catalogos, setCatalogos] = useState<CatalogosConversion>(CATALOGO_VACIO)
  // Conductores para elegir el Embajador (si el lead es referido)
  const embajadores = useConductoresEmbajador()
  const [sedes, setSedes] = useState<Array<{ id: string; nombre: string }>>([])

  // Se trae la ficha COMPLETA del lead: la conversion mapea muchos campos que
  // este modal no muestra (CBU, contacto de emergencia, monotributo...) y se
  // perderian si se editara sobre un subconjunto.
  useEffect(() => {
    let cancelado = false
    ;(async () => {
      setCargando(true)
      setError(null)
      try {
        const [leadRes, catRes, estLicRes, tipLicRes, nacRes, ecRes, sedesRes] = await Promise.all([
          supabase.from('leads').select('*').eq('id', leadId).single(),
          supabase.from('licencias_categorias').select('id, codigo, descripcion').order('descripcion'),
          supabase.from('licencias_estados').select('id, codigo, descripcion').order('descripcion'),
          supabase.from('licencias_tipos').select('id, codigo, descripcion').order('descripcion'),
          supabase.from('nacionalidades').select('id, codigo, descripcion').order('descripcion'),
          supabase.from('estados_civiles').select('id, codigo, descripcion').order('descripcion'),
          (supabase as any).from('sedes').select('id, nombre').eq('activa', true).order('nombre'),
        ])
        if (cancelado) return
        if (leadRes.error) throw leadRes.error

        const cargado = leadRes.data as unknown as Lead
        leadOriginal.current = cargado
        setLead(cargado)
        setCatalogos({
          categoriasLicencia: (catRes.data || []) as OpcionCatalogo[],
          estadosLicencia: (estLicRes.data || []) as OpcionCatalogo[],
          tiposLicencia: (tipLicRes.data || []) as OpcionCatalogo[],
          nacionalidades: (nacRes.data || []) as OpcionCatalogo[],
          estadosCiviles: (ecRes.data || []) as OpcionCatalogo[],
        })
        setSedes((sedesRes.data || []) as Array<{ id: string; nombre: string }>)
      } catch (e) {
        if (!cancelado) setError(e instanceof Error ? e.message : 'No se pudo cargar el lead')
      } finally {
        if (!cancelado) setCargando(false)
      }
    })()
    return () => {
      cancelado = true
    }
  }, [leadId])

  const set = (campo: keyof Lead, valor: unknown) => {
    // El cartel de "guardado" deja de ser cierto en cuanto se toca algo.
    setGuardadoOk(false)
    setLead((prev) => (prev ? ({ ...prev, [campo]: valor } as Lead) : prev))
  }

  // Mismos obligatorios que el botón "Convertir" del módulo Leads (link de Drive,
  // estado y tipo de licencia incluidos): ver validarCamposConversion.
  const faltantes = useMemo(() => (lead ? validarCamposConversion(lead) : []), [lead])

  /**
   * Errores de FORMATO, campo por campo. Distinto de `faltantes`: esto mira
   * si lo escrito tiene forma valida, no si hay algo escrito. Un campo vacio
   * nunca da error de formato (de eso se ocupa `faltantes`).
   */
  const errores = useMemo((): Partial<Record<keyof Lead, string>> => {
    if (!lead) return {}
    const e: Partial<Record<keyof Lead, string>> = {}
    const poner = (campo: keyof Lead, msg: string | null) => {
      if (msg) e[campo] = msg
    }
    poner('nombre_completo', validarNombreCompleto(lead.nombre_completo))
    poner('dni', validarDni(lead.dni))
    poner('cuit', validarCuit(lead.cuit))
    poner('fecha_de_nacimiento', validarFechaNacimiento(lead.fecha_de_nacimiento))
    poner('phone', validarTelefono(lead.phone))
    poner('email', validarEmail(lead.email))
    poner('direccion', validarDireccion(lead.direccion))
    poner('numero_licencia', validarNumeroLicencia(lead.numero_licencia))
    poner('vencimiento_licencia', validarFechaVencimiento(lead.vencimiento_licencia))
    poner('url_folder', validarUrl(lead.url_folder))
    return e
  }, [lead])

  const [pestana, setPestana] = useState<Pestana>('personal')
  // Campos faltantes o con error de formato por pestaña (contador de cada pestaña)
  const pendientesPorPestana = useMemo(() => {
    const n: Record<Pestana, number> = { personal: 0, contacto: 0, licencia: 0, operativo: 0, documentacion: 0 }
    for (const f of faltantes) n[pestanaDeFaltante(f)]++
    for (const campo of Object.keys(errores) as Array<keyof Lead>) n[PESTANA_DE_CAMPO[campo] || 'personal']++
    return n
  }, [faltantes, errores])

  const hayErroresFormato = Object.keys(errores).length > 0
  const puedeConvertir = !!lead && faltantes.length === 0 && !hayErroresFormato && !guardando
  // Guardar SI admite campos incompletos: lo unico que bloquea es un dato mal escrito.
  const puedeGuardar = !!lead && !hayErroresFormato && !guardando

  /**
   * Persiste lo editado en `leads`. Se usa en los dos botones:
   *
   *  - "Guardar": guarda lo que haya y cierra nada; el operador puede volver
   *    despues y lo cargado sigue ahi.
   *  - "Convertir y continuar": guarda primero y despues convierte, porque la
   *    conversion trabaja sobre el objeto en memoria pero el lead tiene que
   *    quedar corregido en la base igual.
   *
   * Los campos vacios se guardan como null y no como '': un string vacio en la
   * base parece un dato cargado y rompe los chequeos de "¿esta completo?".
   */
  const guardarLead = async (l: Lead, omitir: Set<string> = new Set()) => {
    const texto = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null)
    const campos: Record<string, unknown> = {
      nombre_completo: texto(l.nombre_completo),
      dni: texto(l.dni),
      cuit: texto(l.cuit),
      monotributo: texto(l.monotributo),
      motivo_sin_monotributo: estadoMonotributo(l.monotributo) === 'no' ? texto(l.motivo_sin_monotributo) : null,
      fecha_de_nacimiento: l.fecha_de_nacimiento || null,
      nacionalidad: texto(l.nacionalidad),
      estado_civil: texto(l.estado_civil),
      sede_id: l.sede_id || null,
      phone: texto(l.phone),
      email: texto(l.email),
      direccion: texto(l.direccion),
      licencia: texto(l.licencia),
      numero_licencia: texto(l.numero_licencia),
      vencimiento_licencia: l.vencimiento_licencia || null,
      categoria_licencia: l.categoria_licencia || null,
      categoria_licencia_otra: texto(l.categoria_licencia_otra),
      fecha_categoria_licencia: l.fecha_categoria_licencia || null,
      fecha_licencia_b1: l.fecha_licencia_b1 || null,
      fecha_licencia_d1: l.fecha_licencia_d1 || null,
      estado_licencia: texto(l.estado_licencia),
      tipo_licencia: texto(l.tipo_licencia),
      experiencia_previa: texto(l.experiencia_previa),
      cochera: texto(l.cochera),
      entrevistador_asignado: texto(l.entrevistador_asignado),
      referido: l.referido ?? null,
      embajador_id: l.referido === true ? l.embajador_id || null : null,
      url_folder: texto(l.url_folder),
      datos_de_emergencia: texto(l.datos_de_emergencia ?? l.contacto_de_emergencia),
      telefono_emergencia: texto(l.telefono_emergencia),
      parentesco_emergencia: texto(l.parentesco_emergencia),
      direccion_emergencia: texto(l.direccion_emergencia),
    }

    // Un campo con formato invalido no se guarda: en una columna `date` ni
    // siquiera entraria, y en una de texto dejaria basura. Se conserva todo lo
    // demas, que es lo que importa para no perder el trabajo cargado.
    for (const campo of omitir) delete campos[campo]
    normalizarLicenciaAlGuardar(campos)

    const { error: errUpdate } = await (supabase.from('leads') as any)
      .update(campos)
      .eq('id', l.id)
    if (errUpdate) throw errUpdate
  }

  /** ¿Se edito algo respecto de lo que vino de la base? */
  const hayCambios = useCallback((): boolean => {
    const a = leadOriginal.current
    if (!a || !lead) return false
    const campos: Array<keyof Lead> = [
      'nombre_completo', 'dni', 'cuit', 'monotributo', 'motivo_sin_monotributo', 'fecha_de_nacimiento', 'nacionalidad',
      'estado_civil', 'sede_id', 'phone', 'email', 'direccion', 'licencia', 'numero_licencia',
      'vencimiento_licencia', 'categoria_licencia', 'categoria_licencia_otra', 'fecha_categoria_licencia',
      'fecha_licencia_b1', 'fecha_licencia_d1',
      'estado_licencia', 'tipo_licencia',
      'experiencia_previa', 'cochera', 'entrevistador_asignado', 'referido', 'embajador_id', 'url_folder',
      'datos_de_emergencia', 'telefono_emergencia', 'parentesco_emergencia', 'direccion_emergencia',
    ]
    for (const c of campos) {
      const va = (a[c] ?? '') as string
      const vb = (lead[c] ?? '') as string
      if (String(va).trim() !== String(vb).trim()) return true
    }
    return false
  }, [lead])

  /**
   * Salida del modal con autoguardado.
   *
   * Todo lo que se escribio se guarda antes de irse, sea por "Atrás", por la
   * X, por "Cancelar envío" o por Escape: lo que se carga no se pierde nunca.
   * Los campos con formato invalido se omiten (ver guardarLead).
   *
   * Si el guardado falla no se sale: se muestra el error y el operador decide,
   * en vez de cerrar y perder el trabajo en silencio.
   */
  const salir = useCallback(
    async (destino: 'volver' | 'cerrar') => {
      if (guardando || saliendo) return
      const ir = () => (destino === 'volver' ? onVolver() : onCancel())

      if (!lead || !hayCambios()) {
        ir()
        return
      }

      setSaliendo(true)
      try {
        await guardarLead(lead, new Set(Object.keys(errores)))
        ir()
      } catch (e) {
        setErrorConversion(
          `No se pudieron guardar los cambios: ${e instanceof Error ? e.message : 'error desconocido'}`
        )
        setSaliendo(false)
      }
    },
    [lead, guardando, saliendo, hayCambios, onVolver, onCancel, errores]
  )

  /** Escape cierra el modal (guardando lo editado, como cualquier salida). */
  useEffect(() => {
    const alPresionar = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      salir('cerrar')
    }
    window.addEventListener('keydown', alPresionar)
    return () => window.removeEventListener('keydown', alPresionar)
  }, [salir])

  /** Guarda sin convertir: sirve para dejar avanzado lo que ya se sabe. */
  const handleGuardar = async () => {
    if (!lead || !puedeGuardar) return
    setGuardando(true)
    setErrorConversion(null)
    setGuardadoOk(false)
    setPaso('Guardando...')
    try {
      await guardarLead(lead)
      setGuardadoOk(true)
    } catch (e) {
      setErrorConversion(e instanceof Error ? e.message : 'No se pudieron guardar los datos')
    } finally {
      setGuardando(false)
      setPaso('')
    }
  }

  const handleConvertir = async () => {
    if (!lead || !puedeConvertir) return
    setGuardando(true)
    setErrorConversion(null)
    setGuardadoOk(false)
    setPaso('Guardando datos del lead...')
    try {
      await guardarLead(lead)

      // El duplicado se resuelve antes para poder avisar que se fusiona en
      // vez de crear, igual que en el modulo de Leads.
      setPaso('Buscando conductor duplicado...')
      const conductorExistente = await buscarConductorExistente(lead)

      // Si el lead está en rojo en el BCRA, pide la excepción con su motivo
      setPaso('Revisando BCRA...')
      const pedido = await pedirExcepcionBcra(lead.id, conductorExistente)
      if (!pedido.seguir) {
        setGuardando(false)
        setPaso('')
        return
      }

      setPaso('Creando conductor...')

      const { conductorId, esFusion, avisoCarpeta, trazaBcraGuardada } = await convertirLeadAConductor({
        lead,
        catalogos,
        usuario,
        sedeFallbackId,
        conductorExistente,
        origen: 'programacion',
        excepcionBcra: pedido.excepcion,
      })

      if (avisoCarpeta) showWarning('Documentos de Drive', avisoCarpeta)
      if (!trazaBcraGuardada) avisarTrazaBcra()
      onConvertido(conductorId, lead.nombre_completo || 'Conductor', esFusion)
    } catch (e) {
      // El error se muestra DENTRO del modal, no en un Swal: asi el operador
      // se queda en el formulario y puede corregir y reintentar.
      setErrorConversion(e instanceof Error ? e.message : 'No se pudo convertir el lead')
      setGuardando(false)
      setPaso('')
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 'calc(var(--z-modal-nested) + 1)',
        background: 'rgba(0,0,0,0.6)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
      }}
    >
      <div
        style={{
          background: 'var(--modal-bg, #fff)',
          borderRadius: 'var(--radius-lg)',
          width: '100%',
          maxWidth: '820px',
          // Alto fijo: el modal no cambia de tamaño al pasar de pestaña; si una sección
          // tiene más campos, se desplaza por dentro del cuerpo.
          height: 'min(90vh, 760px)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Encabezado */}
        <div
          style={{
            padding: '20px 24px',
            borderBottom: '1px solid var(--border-primary)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '16px',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: 'var(--text-primary)' }}>
              Convertir lead a conductor
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-secondary)' }}>
              Turno {turnoLabel}. Para enviar la programación a entrega esta persona tiene que
              ser un conductor.
            </p>
          </div>
          <button
            onClick={() => salir('cerrar')}
            disabled={guardando || saliendo}
            style={{ background: 'none', border: 'none', cursor: guardando || saliendo ? 'not-allowed' : 'pointer', color: 'var(--text-secondary)' }}
            title="Cerrar (se guarda lo cargado)"
          >
            <X size={22} />
          </button>
        </div>

        {/* Cuerpo */}
        <div style={{ padding: '20px 24px', overflowY: 'auto', flex: 1 }}>
          {cargando ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px', padding: '40px' }}>
              <Loader2 size={28} style={{ color: '#ff0033', animation: 'spin 1s linear infinite' }} />
              <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>Cargando datos del lead...</span>
            </div>
          ) : error ? (
            <div style={{ padding: '20px', color: '#DC2626', fontSize: '13px' }}>{error}</div>
          ) : lead ? (
            <>
              {guardadoOk && (
                <div
                  style={{
                    padding: '10px 14px',
                    borderRadius: 'var(--radius-md)',
                    background: 'rgba(22, 163, 74, 0.1)',
                    border: '1px solid rgba(22, 163, 74, 0.35)',
                    marginBottom: '18px',
                    fontSize: '12px',
                    color: '#15803D',
                  }}
                >
                  <strong>Datos guardados.</strong> Podés cerrar y seguir después: lo cargado
                  queda en el lead.
                </div>
              )}

              {hayErroresFormato && (
                <div
                  style={{
                    display: 'flex',
                    gap: '10px',
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-md)',
                    background: 'rgba(220, 38, 38, 0.08)',
                    border: '1px solid rgba(220, 38, 38, 0.3)',
                    marginBottom: '18px',
                  }}
                >
                  <AlertTriangle size={18} style={{ color: '#DC2626', flexShrink: 0, marginTop: '1px' }} />
                  <div style={{ fontSize: '12px', color: '#B91C1C' }}>
                    Hay {Object.keys(errores).length} campo(s) con formato inválido. Revisá los
                    mensajes en rojo.
                  </div>
                </div>
              )}

              {errorConversion && (
                <div
                  style={{
                    display: 'flex',
                    gap: '10px',
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-md)',
                    background: 'rgba(220, 38, 38, 0.1)',
                    border: '1px solid rgba(220, 38, 38, 0.35)',
                    marginBottom: '18px',
                  }}
                >
                  <AlertTriangle size={18} style={{ color: '#DC2626', flexShrink: 0, marginTop: '1px' }} />
                  <div style={{ fontSize: '12px', color: '#B91C1C' }}>
                    <strong>No se pudo convertir:</strong> {errorConversion}
                  </div>
                </div>
              )}

              {faltantes.length > 0 && (
                <div
                  style={{
                    display: 'flex',
                    gap: '10px',
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-md)',
                    background: 'rgba(245, 158, 11, 0.12)',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                    marginBottom: '18px',
                  }}
                >
                  <AlertTriangle size={18} style={{ color: '#B45309', flexShrink: 0, marginTop: '1px' }} />
                  <div style={{ fontSize: '12px', color: '#92400E' }}>
                    <strong>Faltan {faltantes.length} campos para poder convertir:</strong>{' '}
                    {faltantes.join(', ')}.
                  </div>
                </div>
              )}

              {/* Secciones como en Conductores (Editar conductor). El contador de cada
                  pestaña dice cuántos campos le faltan o tienen error. */}
              <TabsBar
                className="tabs-bar--modal"
                ariaLabel="Secciones del lead"
                tabs={PESTANAS.map(t => {
                  const n = pendientesPorPestana[t.id]
                  return n > 0
                    ? { ...t, count: n, countVariant: 'danger' as const, countTitle: `${n} campo(s) por completar o corregir` }
                    : t
                })}
                active={pestana}
                onChange={setPestana}
              />
              <div style={{ marginTop: '16px' }}>
                {pestana === 'personal' && (
                  <>
                    <div style={tituloSeccion}>Información Personal</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '14px' }}>
                <Campo label="Nombre completo" obligatorio error={errores.nombre_completo}>
                  <input style={inputStyle} value={lead.nombre_completo || ''} onChange={(e) => set('nombre_completo', e.target.value)} />
                </Campo>
                <Campo label="DNI" obligatorio error={errores.dni}>
                  <input style={inputStyle} value={lead.dni || ''} onChange={(e) => set('dni', e.target.value)} />
                </Campo>
                {/* Monotributo Si → CUIT obligatorio; No → solo DNI y el motivo (ver leads/monotributo.ts) */}
                <Campo label="Monotributo" obligatorio>
                  <select
                    style={inputStyle}
                    value={lead.monotributo === 'Sí' ? 'Si' : lead.monotributo || ''}
                    onChange={(e) => set('monotributo', e.target.value)}
                  >
                    <option value="">Seleccionar...</option>
                    <option value="Si">Si</option>
                    <option value="No">No</option>
                  </select>
                </Campo>
                {estadoMonotributo(lead.monotributo) === 'no' && (
                  <Campo label="Motivo sin monotributo" obligatorio>
                    <input
                      style={inputStyle}
                      value={lead.motivo_sin_monotributo || ''}
                      onChange={(e) => set('motivo_sin_monotributo', e.target.value)}
                      placeholder="Por qué se le permite ingresar sin monotributo"
                    />
                  </Campo>
                )}
                <Campo label="CUIT" obligatorio={estadoMonotributo(lead.monotributo) !== 'no'} error={errores.cuit}>
                  <input style={inputStyle} value={lead.cuit || ''} onChange={(e) => set('cuit', e.target.value)} />
                </Campo>
                <Campo label="Fecha de nacimiento" obligatorio error={errores.fecha_de_nacimiento}>
                  <input type="date" style={inputStyle} value={(lead.fecha_de_nacimiento || '').substring(0, 10)} onChange={(e) => set('fecha_de_nacimiento', e.target.value)} />
                </Campo>
                <Campo label="Nacionalidad" obligatorio>
                  <select style={inputStyle} value={lead.nacionalidad || ''} onChange={(e) => set('nacionalidad', e.target.value)}>
                    <option value="">Seleccionar...</option>
                    {catalogos.nacionalidades.map((o) => (
                      <option key={o.id} value={o.descripcion}>{o.descripcion}</option>
                    ))}
                  </select>
                </Campo>
                <Campo label="Estado civil" obligatorio>
                  <select style={inputStyle} value={lead.estado_civil || ''} onChange={(e) => set('estado_civil', e.target.value)}>
                    <option value="">Seleccionar...</option>
                    {catalogos.estadosCiviles.map((o) => (
                      <option key={o.id} value={o.descripcion}>{o.descripcion}</option>
                    ))}
                  </select>
                </Campo>
                <Campo label="Sede" obligatorio>
                  <select style={inputStyle} value={lead.sede_id || ''} onChange={(e) => set('sede_id', e.target.value)}>
                    <option value="">Seleccionar...</option>
                    {sedes.map((s) => (
                      <option key={s.id} value={s.id}>{s.nombre}</option>
                    ))}
                  </select>
                </Campo>
              </div>
                  </>
                )}
                {pestana === 'contacto' && (
                  <>
                    <div style={tituloSeccion}>Contacto</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '14px' }}>
                <Campo label="Teléfono" obligatorio error={errores.phone}>
                  <input style={inputStyle} value={lead.phone || ''} onChange={(e) => set('phone', e.target.value)} />
                </Campo>
                <Campo label="Email" obligatorio error={errores.email}>
                  <input type="email" style={inputStyle} value={lead.email || ''} onChange={(e) => set('email', e.target.value)} />
                </Campo>
                <Campo label="Dirección" obligatorio error={errores.direccion}>
                  <input style={inputStyle} value={lead.direccion || ''} onChange={(e) => set('direccion', e.target.value)} />
                </Campo>
              </div>
                    <div style={{ ...tituloSeccion, marginTop: '20px' }}>Contacto de Emergencia</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '14px' }}>
                <Campo label="Nombre contacto" obligatorio>
                  <input style={inputStyle} value={lead.datos_de_emergencia ?? lead.contacto_de_emergencia ?? ''} onChange={(e) => set('datos_de_emergencia', e.target.value)} />
                </Campo>
                <Campo label="Teléfono emergencia" obligatorio>
                  <input style={inputStyle} value={lead.telefono_emergencia || ''} onChange={(e) => set('telefono_emergencia', e.target.value)} />
                </Campo>
                <Campo label="Parentesco" obligatorio>
                  <select style={inputStyle} value={lead.parentesco_emergencia || ''} onChange={(e) => set('parentesco_emergencia', e.target.value)}>
                    <option value="">Seleccionar...</option>
                    {PARENTESCOS_EMERGENCIA.map((p) => (
                      <option key={p.value} value={p.value}>{p.label}</option>
                    ))}
                  </select>
                </Campo>
                <Campo label="Dirección emergencia" obligatorio>
                  <input style={inputStyle} value={lead.direccion_emergencia || ''} onChange={(e) => set('direccion_emergencia', e.target.value)} />
                </Campo>
              </div>
                  </>
                )}
                {pestana === 'licencia' && (
                  <>
                    <div style={tituloSeccion}>Licencia de Conducir</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '14px' }}>
                <Campo label="¿Tiene licencia?" obligatorio>
                  <select style={inputStyle} value={licenciaSiNo(lead.licencia)} onChange={(e) => set('licencia', e.target.value)}>
                    <option value="">Seleccionar...</option>
                    <option value="Si">Si</option>
                    <option value="No">No</option>
                  </select>
                </Campo>
                <Campo label="Categoría de licencia" obligatorio>
                  <select style={inputStyle} value={lead.categoria_licencia || ''} onChange={(e) => set('categoria_licencia', e.target.value)}>
                    <option value="">Seleccionar...</option>
                    {CATEGORIAS_LICENCIA_LEAD.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </Campo>
                {lead.categoria_licencia === 'Otros' && (
                  <Campo label="Detalle de la licencia" obligatorio>
                    <input style={inputStyle} placeholder="Ej: D3, B2" value={lead.categoria_licencia_otra || ''} onChange={(e) => set('categoria_licencia_otra', e.target.value)} />
                  </Campo>
                )}
                {lead.categoria_licencia === 'D1' && (
                  <Campo label="Fecha de obtención D1" obligatorio>
                    <input type="date" style={inputStyle} value={(lead.fecha_licencia_d1 || '').substring(0, 10)} onChange={(e) => set('fecha_licencia_d1', e.target.value)} />
                  </Campo>
                )}
                {lead.categoria_licencia === 'B1' && (
                  <Campo label="Fecha de obtención B1" obligatorio>
                    <input type="date" style={inputStyle} value={(lead.fecha_licencia_b1 || '').substring(0, 10)} onChange={(e) => set('fecha_licencia_b1', e.target.value)} />
                  </Campo>
                )}
                {lead.categoria_licencia === 'Otros' && (
                  <Campo label="Fecha de obtención de la categoría" obligatorio>
                    <input type="date" style={inputStyle} value={(lead.fecha_categoria_licencia || '').substring(0, 10)} onChange={(e) => set('fecha_categoria_licencia', e.target.value)} />
                  </Campo>
                )}
                <Campo label="Nro. de licencia" obligatorio error={errores.numero_licencia}>
                  <input style={inputStyle} value={lead.numero_licencia || ''} onChange={(e) => set('numero_licencia', e.target.value)} />
                </Campo>
                <Campo label="Vencimiento de licencia" obligatorio error={errores.vencimiento_licencia}>
                  <input type="date" style={inputStyle} value={(lead.vencimiento_licencia || '').substring(0, 10)} onChange={(e) => set('vencimiento_licencia', e.target.value)} />
                </Campo>
                <Campo label="Estado de licencia" obligatorio>
                  <select style={inputStyle} value={lead.estado_licencia || ''} onChange={(e) => set('estado_licencia', e.target.value)}>
                    <option value="">Seleccionar...</option>
                    {catalogos.estadosLicencia.map((o) => (
                      <option key={o.id} value={o.descripcion}>{o.descripcion}</option>
                    ))}
                  </select>
                </Campo>
                <Campo label="Tipo de licencia" obligatorio>
                  <select style={inputStyle} value={lead.tipo_licencia || ''} onChange={(e) => set('tipo_licencia', e.target.value)}>
                    <option value="">Seleccionar...</option>
                    {catalogos.tiposLicencia.map((o) => (
                      <option key={o.id} value={o.descripcion}>{o.descripcion}</option>
                    ))}
                  </select>
                </Campo>
              </div>
                    <div style={{ marginTop: '14px', display: 'grid', gap: '14px' }}>
                <AlertasLicencia mensajes={alertasLicencia(clasesDeLicencia(lead.categorias_licencia || [], lead.categoria_licencia, lead.categoria_licencia_otra))} />
                {(lead.categorias_licencia?.length ?? 0) > 0 && (
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    Categorías cargadas antes (histórico): <strong>{lead.categorias_licencia?.join(', ')}</strong>
                  </span>
                )}
              
                    </div>
                  </>
                )}
                {pestana === 'operativo' && (
                  <>
                    <div style={tituloSeccion}>Operativo</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '14px' }}>
                <Campo label="Cochera" obligatorio>
                  <select style={inputStyle} value={lead.cochera || ''} onChange={(e) => set('cochera', e.target.value)}>
                    <option value="">Seleccionar...</option>
                    <option value="Si">Si</option>
                    <option value="No">No</option>
                  </select>
                </Campo>
                <Campo label="Experiencia previa" obligatorio>
                  <input style={inputStyle} value={lead.experiencia_previa || ''} onChange={(e) => set('experiencia_previa', e.target.value)} />
                </Campo>
                <Campo label="Capitán" obligatorio>
                  <select style={inputStyle} value={lead.entrevistador_asignado || ''} onChange={(e) => set('entrevistador_asignado', e.target.value)}>
                    <option value="">Seleccionar...</option>
                    {/* Guía que ya no está en la lista: se conserva como opción */}
                    {lead.entrevistador_asignado &&
                      !GUIAS_ACTIVOS.some((g) => g.toLowerCase() === (lead.entrevistador_asignado || '').trim().toLowerCase()) && (
                        <option value={lead.entrevistador_asignado}>{lead.entrevistador_asignado}</option>
                      )}
                    {GUIAS_ACTIVOS.map((g) => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                </Campo>
                <Campo label="Referido" obligatorio>
                  <select
                    style={inputStyle}
                    value={lead.referido === true ? 'Si' : lead.referido === false ? 'No' : ''}
                    onChange={(e) => {
                      const referido = e.target.value === 'Si' ? true : e.target.value === 'No' ? false : null
                      set('referido', referido)
                      // Sin referido no hay embajador
                      if (!referido) set('embajador_id', null)
                    }}
                  >
                    <option value="">Seleccionar...</option>
                    <option value="Si">Si</option>
                    <option value="No">No</option>
                  </select>
                </Campo>
                {lead.referido === true && (
                  <Campo label="Embajador (quién lo refirió)" obligatorio>
                    <ConductorAutocomplete
                      value={lead.embajador_id || ''}
                      onChange={(v) => set('embajador_id', v || null)}
                      options={embajadores.opciones}
                      placeholder={embajadores.loading ? 'Cargando conductores...' : 'Escribí nombre o DNI...'}
                    />
                  </Campo>
                )}
              </div>
                  </>
                )}
                {pestana === 'documentacion' && (
                  <>
                    <div style={tituloSeccion}>Documentación</div>
                    <div style={{ display: 'grid', gap: '14px' }}>
                <Campo label="Link de Documentación (Drive)" obligatorio error={errores.url_folder}>
                  <input
                    style={inputStyle}
                    placeholder="https://drive.google.com/..."
                    value={lead.url_folder || ''}
                    onChange={(e) => set('url_folder', e.target.value)}
                  />
                </Campo>
                    </div>
                  </>
                )}
              </div>
            </>
          ) : null}
        </div>

        {/* Pie */}
        <div
          style={{
            padding: '16px 24px',
            borderTop: '1px solid var(--border-primary)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <button
            onClick={() => salir('volver')}
            disabled={guardando || saliendo}
            title="Volver a la lista de leads. Lo cargado se guarda solo."
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '10px 18px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-primary)',
              background: 'var(--modal-bg)',
              color: 'var(--text-primary)',
              fontSize: '14px',
              fontWeight: 600,
              cursor: guardando || saliendo ? 'not-allowed' : 'pointer',
            }}
          >
            <ChevronLeft size={16} /> {saliendo ? 'Guardando...' : 'Atrás'}
          </button>

          <div style={{ display: 'flex', gap: '10px' }}>
          <button
            onClick={() => salir('cerrar')}
            disabled={guardando || saliendo}
            style={{
              padding: '10px 20px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-primary)',
              background: 'var(--modal-bg)',
              color: 'var(--text-primary)',
              fontSize: '14px',
              fontWeight: 600,
              cursor: guardando ? 'not-allowed' : 'pointer',
            }}
          >
            Cancelar envío
          </button>
          <button
            onClick={handleGuardar}
            disabled={!puedeGuardar}
            title="Guarda lo cargado sin convertir. Podés volver más tarde y seguir."
            style={{
              padding: '10px 20px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-primary)',
              background: 'var(--modal-bg)',
              color: puedeGuardar ? 'var(--text-primary)' : '#9CA3AF',
              fontSize: '14px',
              fontWeight: 600,
              cursor: puedeGuardar ? 'pointer' : 'not-allowed',
            }}
          >
            Guardar
          </button>
          <button
            onClick={handleConvertir}
            disabled={!puedeConvertir}
            style={{
              padding: '10px 22px',
              borderRadius: 'var(--radius-md)',
              border: 'none',
              background: puedeConvertir ? '#16a34a' : '#9CA3AF',
              color: 'white',
              fontSize: '14px',
              fontWeight: 700,
              cursor: puedeConvertir ? 'pointer' : 'not-allowed',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            {guardando && <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} />}
            {guardando ? paso || 'Convirtiendo...' : 'Convertir y continuar'}
          </button>
          </div>
        </div>
      </div>
    </div>
  )
}
