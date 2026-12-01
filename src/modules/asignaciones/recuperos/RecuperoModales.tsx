// src/modules/asignaciones/recuperos/RecuperoModales.tsx
// Modales del recupero de vehículo en Asignaciones: Confirmar, Reprogramar, Cancelar y
// Ver detalle. Cada uno relee el recupero al abrir, para no actuar sobre datos viejos.
import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { MapPin } from 'lucide-react'
import { useAuth } from '../../../contexts/AuthContext'
import { registrarHistorialConductor, registrarHistorialVehiculo } from '../../../services/historialService'
import { showSuccess } from '../../../utils/toast'
import { avisar } from '../../../components/ui/alertas'
import { formatFechaHora } from '../../../utils/format'
import { Spinner } from '../../../components/ui/LoadingOverlay'
import { AddressAutocomplete } from '../../../components/ui/AddressAutocomplete'
import {
  aInputART,
  cancelarRecupero,
  cargarEstadosVehiculo,
  cargarRecupero,
  cargarReprogramaciones,
  cargarResponsables,
  confirmarRecupero,
  desdeInputART,
  ESTADO_VEHICULO_RECUPERADO,
  ETIQUETA_TURNO_RECUPERO,
  reprogramarRecupero,
  textoIntentos,
  type EstadoVehiculoOpcion,
  type Recupero,
  type ReprogramacionRecupero,
  type ResponsableRecupero,
} from './recuperoService'
import './Recupero.css'

export type AccionRecupero = 'confirmar' | 'reprogramar' | 'cancelar' | 'detalle'

interface Props {
  accion: AccionRecupero
  recuperoId: string
  sedeId: string | null
  /** Ya no se usa: después de confirmar, el responsable no se cambia. */
  puedeEditar?: boolean
  onClose: () => void
  /** Algo cambió: recargar la lista. */
  onCambio: () => void
}

const ETIQUETA_ESTADO: Record<Recupero['estado'], string> = {
  pendiente: 'Pendiente',
  completado: 'Recuperado',
  cancelado: 'Cancelado',
}

function linkMapa(r: Pick<Recupero, 'direccion' | 'lat' | 'lng'>): string | null {
  if (r.lat != null && r.lng != null) return `https://www.google.com/maps/search/?api=1&query=${r.lat},${r.lng}`
  if (r.direccion) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(r.direccion)}`
  return null
}

function nombresConductores(r: Recupero): string {
  return r.conductores.map(c => `${c.nombre} (${ETIQUETA_TURNO_RECUPERO[c.turno] || c.turno})`).join(', ') || 'Sin conductores'
}

/** Datos de la cabecera, iguales en los cuatro modales. */
function Resumen({ r }: { r: Recupero }) {
  const mapa = linkMapa(r)
  return (
    <div className="rec-resumen">
      <div className="rec-dato">
        <span className="rec-etiqueta">Vehículo</span>
        <div className="rec-dato-valor">{r.vehiculos?.patente || '-'} {r.vehiculos ? `· ${r.vehiculos.marca} ${r.vehiculos.modelo}` : ''}</div>
      </div>
      <div className="rec-dato">
        <span className="rec-etiqueta">Fecha programada</span>
        <div className="rec-dato-valor">{formatFechaHora(r.fecha_programada)}</div>
      </div>
      <div className="rec-dato ancho">
        <span className="rec-etiqueta">Conductores</span>
        <div className="rec-dato-valor">{nombresConductores(r)}</div>
      </div>
      <div className="rec-dato ancho">
        <span className="rec-etiqueta">Dónde está el vehículo</span>
        <div className="rec-dato-valor">{r.direccion || '-'}</div>
        {mapa && (
          <a className="rec-link" href={mapa} target="_blank" rel="noopener noreferrer">
            <MapPin size={12} /> Ver en el mapa
          </a>
        )}
      </div>
    </div>
  )
}

function ListaIntentos({ items }: { items: ReprogramacionRecupero[] }) {
  if (items.length === 0) return <p className="rec-ayuda">No se reprogramó.</p>
  return (
    <ul className="rec-intentos">
      {items.map(i => (
        <li key={i.id} className="rec-intento">
          <div>
            <strong>{formatFechaHora(i.fecha_anterior)}</strong> → {formatFechaHora(i.fecha_nueva)}: {i.motivo}
          </div>
          {i.direccion_nueva && <div className="rec-intento-meta">Nueva ubicación: {i.direccion_nueva}</div>}
          <div className="rec-intento-meta">
            {i.usuario_nombre || 'Sin usuario'} · {formatFechaHora(i.created_at)}
          </div>
        </li>
      ))}
    </ul>
  )
}

export function RecuperoModal({ accion, recuperoId, sedeId, onClose, onCambio }: Props) {
  const [recupero, setRecupero] = useState<Recupero | null>(null)
  const [reprogramaciones, setReprogramaciones] = useState<ReprogramacionRecupero[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelado = false
    Promise.all([cargarRecupero(recuperoId), cargarReprogramaciones(recuperoId)])
      .then(([r, reps]) => {
        if (cancelado) return
        setRecupero(r)
        setReprogramaciones(reps)
      })
      .catch(e => {
        console.error('No se pudo leer el recupero:', e)
        if (!cancelado) setError(e instanceof Error ? e.message : 'No se pudo leer el recupero')
      })
    return () => { cancelado = true }
  }, [recuperoId])

  const titulo = {
    confirmar: 'Confirmar Recupero',
    reprogramar: 'Reprogramar Recupero',
    cancelar: 'Cancelar Recupero',
    detalle: 'Detalle del Recupero',
  }[accion]

  let cuerpo: ReactNode
  if (error) {
    cuerpo = (
      <>
        <p className="rec-error">{error}</p>
        <div className="asig-modal-actions">
          <button className="btn-secondary" onClick={onClose}>Cerrar</button>
        </div>
      </>
    )
  } else if (!recupero) {
    cuerpo = <div style={{ display: 'flex', justifyContent: 'center', padding: '24px' }}><Spinner /></div>
  } else if (accion !== 'detalle' && recupero.estado !== 'pendiente') {
    cuerpo = (
      <>
        <p className="rec-error">Este recupero ya no está pendiente ({ETIQUETA_ESTADO[recupero.estado]}). Recargá la lista.</p>
        <div className="asig-modal-actions">
          <button className="btn-secondary" onClick={() => { onCambio(); onClose() }}>Cerrar</button>
        </div>
      </>
    )
  } else if (accion === 'confirmar') {
    cuerpo = <Confirmar r={recupero} reprogramaciones={reprogramaciones} sedeId={sedeId} onClose={onClose} onCambio={onCambio} />
  } else if (accion === 'reprogramar') {
    cuerpo = <Reprogramar r={recupero} onClose={onClose} onCambio={onCambio} />
  } else if (accion === 'cancelar') {
    cuerpo = <Cancelar r={recupero} onClose={onClose} onCambio={onCambio} />
  } else {
    cuerpo = <Detalle r={recupero} reprogramaciones={reprogramaciones} onClose={onClose} />
  }

  return (
    <div className="asig-modal-overlay">
      <div className="asig-modal-content wide">
        <h2 className="asig-modal-title">{titulo}</h2>
        {recupero && (
          <p className="rec-subtitulo">
            <span className={`rec-estado ${recupero.estado}`}>{ETIQUETA_ESTADO[recupero.estado]}</span>
          </p>
        )}
        {recupero && <Resumen r={recupero} />}
        {cuerpo}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────
// Confirmar
// ─────────────────────────────────────────────────────
function Confirmar({ r, reprogramaciones, sedeId, onClose, onCambio }: {
  r: Recupero
  reprogramaciones: ReprogramacionRecupero[]
  sedeId: string | null
  onClose: () => void
  onCambio: () => void
}) {
  const { user } = useAuth()
  const [responsables, setResponsables] = useState<ResponsableRecupero[]>([])
  const [estados, setEstados] = useState<EstadoVehiculoOpcion[]>([])
  const [isCargando, setIsCargando] = useState(true)
  const [isGuardando, setIsGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const conductoresConId = useMemo(() => r.conductores.filter(c => !!c.id), [r.conductores])
  const [fecha, setFecha] = useState(() => aInputART(new Date().toISOString()))
  const [responsableId, setResponsableId] = useState('')
  const [estadoCodigo, setEstadoCodigo] = useState(ESTADO_VEHICULO_RECUPERADO)
  const [obsVehiculo, setObsVehiculo] = useState('')
  const [elegidos, setElegidos] = useState<string[]>(() => conductoresConId.map(c => c.id as string))
  // Una observación por conductor. Arranca con los intentos que no salieron: quien
  // confirma decide qué le queda a cada uno.
  const [notas, setNotas] = useState<Record<string, string>>(() => {
    const intentos = textoIntentos(reprogramaciones, formatFechaHora)
    const inicial = intentos ? `${intentos}\n` : ''
    return Object.fromEntries(conductoresConId.map(c => [c.id as string, inicial]))
  })
  // Dónde se encontró el auto: arranca en la dirección programada
  const [ubicacion, setUbicacion] = useState({ direccion: r.direccion || '', lat: r.lat, lng: r.lng })

  useEffect(() => {
    let cancelado = false
    Promise.all([cargarResponsables(), cargarEstadosVehiculo()])
      .then(([resp, est]) => {
        if (cancelado) return
        setResponsables(resp)
        setEstados(est)
        // Por defecto, quien confirma (si es uno de los responsables)
        if (user?.id && resp.some(x => x.user_id === user.id)) setResponsableId(user.id)
      })
      .catch(e => {
        console.error('No se pudieron cargar los datos para confirmar el recupero:', e)
        if (!cancelado) setError(e instanceof Error ? e.message : 'No se pudieron cargar los datos')
      })
      .finally(() => { if (!cancelado) setIsCargando(false) })
    return () => { cancelado = true }
  }, [user?.id])

  const obsVehiculoObligatoria = estadoCodigo !== ESTADO_VEHICULO_RECUPERADO
  const hayConductores = conductoresConId.length > 0

  const faltante = (() => {
    if (!fecha) return 'Falta la fecha y hora del recupero'
    if (new Date(desdeInputART(fecha)).getTime() > Date.now() + 5 * 60 * 1000) return 'La fecha del recupero no puede ser futura'
    if (!responsableId) return 'Elegí quién fue el responsable'
    if (!estadoCodigo) return 'Elegí el estado del vehículo'
    if (obsVehiculoObligatoria && !obsVehiculo.trim()) return 'Contá en la observación del vehículo por qué no queda en PKG ON'
    if (hayConductores && elegidos.length === 0) return 'Elegí al menos un conductor para dejarle la observación'
    const sinNota = conductoresConId.find(c => elegidos.includes(c.id as string) && !(notas[c.id as string] || '').trim())
    if (sinNota) return `Falta la observación de ${sinNota.nombre}`
    if (!ubicacion.direccion.trim()) return 'Falta dónde se encontró el vehículo'
    return null
  })()

  const toggleConductor = (id: string) => {
    setElegidos(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]))
  }

  const handleConfirmar = async () => {
    if (faltante || isGuardando) return
    setIsGuardando(true)
    setError(null)
    try {
      const resultado = await confirmarRecupero({
        recuperoId: r.id,
        responsableId,
        estadoCodigo,
        obsVehiculo: obsVehiculo.trim(),
        notas: hayConductores
          ? elegidos.map(id => ({ conductorId: id, nota: (notas[id] || '').trim() }))
          : [],
        fecha: desdeInputART(fecha),
        ubicacion: ubicacion.direccion.trim() !== (r.direccion || '').trim()
          ? { direccion: ubicacion.direccion.trim(), lat: ubicacion.lat, lng: ubicacion.lng }
          : null,
      })

      // Historial (no frena: el recupero ya quedó confirmado)
      registrarHistorialVehiculo({
        vehiculoId: r.vehiculo_id,
        tipoEvento: 'recupero',
        estadoNuevo: estadoCodigo,
        detalles: { patente: resultado.patente, asignaciones: resultado.cerradas, responsable: responsables.find(x => x.user_id === responsableId)?.nombre },
        modulo: 'asignaciones',
        sedeId,
      })
      for (const conductorId of resultado.conductoresCerrados) {
        registrarHistorialConductor({
          conductorId,
          tipoEvento: 'recupero',
          detalles: { patente: resultado.patente },
          modulo: 'asignaciones',
          sedeId,
        })
      }

      onCambio()
      onClose()
      const estadoTexto = estados.find(e => e.codigo === estadoCodigo)?.descripcion || estadoCodigo
      if (resultado.programadas.length > 0) {
        await avisar(
          'Recupero confirmado, con avisos',
          `${resultado.patente || 'El vehículo'} quedó en ${estadoTexto}. Tiene asignaciones programadas que no se tocaron: ${resultado.programadas.join(', ')}. Revisá si siguen en pie.`,
          'warning',
        )
      } else {
        showSuccess('Recupero confirmado', `${resultado.patente || 'El vehículo'} quedó en ${estadoTexto}`)
      }
    } catch (e) {
      console.error('No se pudo confirmar el recupero:', e)
      setError(e instanceof Error ? e.message : 'No se pudo confirmar el recupero')
    } finally {
      setIsGuardando(false)
    }
  }

  if (isCargando) return <div style={{ display: 'flex', justifyContent: 'center', padding: '24px' }}><Spinner /></div>

  return (
    <>
      {error && <p className="rec-error">{error}</p>}

      <div className="rec-fila">
        <div className="rec-campo">
          <label>Fecha y hora del recupero <span className="rec-obligatorio">*</span></label>
          <input type="datetime-local" value={fecha} onChange={e => setFecha(e.target.value)} />
        </div>
        <div className="rec-campo">
          <label>Responsable <span className="rec-obligatorio">*</span></label>
          <select value={responsableId} onChange={e => setResponsableId(e.target.value)}>
            <option value="">Seleccionar...</option>
            {responsables.map(x => <option key={x.user_id} value={x.user_id}>{x.nombre}</option>)}
          </select>
          {responsables.length === 0 && (
            <p className="rec-ayuda">No hay responsables cargados (tabla recuperos_responsables).</p>
          )}
        </div>
      </div>

      <div className="rec-campo">
        <label>Estado en que queda el vehículo <span className="rec-obligatorio">*</span></label>
        <select value={estadoCodigo} onChange={e => setEstadoCodigo(e.target.value)}>
          {estados.map(e => <option key={e.codigo} value={e.codigo}>{e.descripcion}</option>)}
        </select>
        <p className="rec-ayuda">Se cierra la asignación activa del vehículo. Los conductores quedan activos y sin asignación.</p>
      </div>

      <div className="rec-campo">
        <label>
          Observación del vehículo (bitácora del vehículo)
          {obsVehiculoObligatoria && <span className="rec-obligatorio"> *</span>}
        </label>
        <textarea
          className="asig-modal-textarea"
          rows={3}
          value={obsVehiculo}
          onChange={e => setObsVehiculo(e.target.value)}
          placeholder={obsVehiculoObligatoria ? 'Por qué no queda en PKG ON: choque, faltantes, etc.' : 'Opcional: cómo volvió el auto'}
        />
      </div>

      <div className="rec-campo">
        <label>Dónde se encontró el vehículo <span className="rec-obligatorio">*</span></label>
        <AddressAutocomplete
          value={ubicacion.direccion}
          lat={ubicacion.lat}
          lng={ubicacion.lng}
          onChange={(direccion, lat, lng) => setUbicacion({ direccion, lat: lat ?? null, lng: lng ?? null })}
          placeholder="Buscar dirección o marcar en el mapa..."
        />
        <p className="rec-ayuda">Viene la dirección programada. Cambiala si el auto estaba en otro lado.</p>
      </div>

      {hayConductores ? (
        <div className="rec-campo">
          <span className="rec-etiqueta">
            Observación para cada conductor (bitácora de seguimiento) <span className="rec-obligatorio">*</span>
          </span>
          <p className="rec-ayuda">Destildá a quien no le tenga que quedar la nota.</p>
          {conductoresConId.map(c => {
            const id = c.id as string
            const isElegido = elegidos.includes(id)
            return (
              <div key={id} className={`rec-conductor-bloque ${isElegido ? '' : 'apagado'}`}>
                <label className="rec-conductor">
                  <input type="checkbox" checked={isElegido} onChange={() => toggleConductor(id)} />
                  <span>{c.nombre} <span className="rec-conductor-turno">· {ETIQUETA_TURNO_RECUPERO[c.turno] || c.turno}</span></span>
                </label>
                {isElegido && (
                  <textarea
                    className="asig-modal-textarea"
                    rows={3}
                    value={notas[id] || ''}
                    onChange={e => setNotas(prev => ({ ...prev, [id]: e.target.value }))}
                    placeholder={`Cómo fue el recupero con ${c.nombre}`}
                  />
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <p className="rec-ayuda" style={{ marginBottom: '14px' }}>El recupero no tiene conductores: no se deja nota de seguimiento.</p>
      )}

      {faltante && <p className="rec-ayuda" style={{ textAlign: 'right' }}>{faltante}</p>}
      <div className="asig-modal-actions">
        <button className="btn-secondary" onClick={onClose} disabled={isGuardando}>Volver</button>
        <button className="btn-primary" onClick={handleConfirmar} disabled={!!faltante || isGuardando}>
          {isGuardando ? 'Confirmando...' : 'Confirmar Recupero'}
        </button>
      </div>
    </>
  )
}

// ─────────────────────────────────────────────────────
// Reprogramar
// ─────────────────────────────────────────────────────
function Reprogramar({ r, onClose, onCambio }: { r: Recupero; onClose: () => void; onCambio: () => void }) {
  const [fecha, setFecha] = useState(() => aInputART(r.fecha_programada))
  const [motivo, setMotivo] = useState('')
  const [isCambiaUbicacion, setIsCambiaUbicacion] = useState(false)
  const [ubicacion, setUbicacion] = useState({ direccion: r.direccion || '', lat: r.lat, lng: r.lng })
  const [isGuardando, setIsGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fechaNueva = fecha ? desdeInputART(fecha) : ''
  const faltante = (() => {
    if (!fecha) return 'Falta la nueva fecha'
    if (new Date(fechaNueva).getTime() === new Date(r.fecha_programada).getTime() && !isCambiaUbicacion) {
      return 'Elegí una fecha distinta'
    }
    if (!motivo.trim()) return 'Contá por qué no se pudo'
    if (isCambiaUbicacion && !ubicacion.direccion.trim()) return 'Falta la nueva ubicación'
    return null
  })()

  const handleGuardar = async () => {
    if (faltante || isGuardando) return
    setIsGuardando(true)
    setError(null)
    try {
      await reprogramarRecupero({
        recuperoId: r.id,
        fechaNueva,
        motivo: motivo.trim(),
        ...(isCambiaUbicacion ? { direccion: ubicacion.direccion.trim(), lat: ubicacion.lat, lng: ubicacion.lng } : {}),
      })
      showSuccess('Recupero reprogramado', `Nueva fecha: ${formatFechaHora(fechaNueva)}`)
      onCambio()
      onClose()
    } catch (e) {
      console.error('No se pudo reprogramar el recupero:', e)
      setError(e instanceof Error ? e.message : 'No se pudo reprogramar el recupero')
    } finally {
      setIsGuardando(false)
    }
  }

  return (
    <>
      {error && <p className="rec-error">{error}</p>}
      <p className="rec-ayuda" style={{ marginBottom: '12px' }}>
        Sigue siendo el mismo recupero: queda registrado el cambio de fecha con el motivo. No se escribe nada en los conductores y el vehículo sigue En uso.
      </p>
      <div className="rec-campo">
        <label>Nueva fecha y hora <span className="rec-obligatorio">*</span></label>
        <input type="datetime-local" value={fecha} onChange={e => setFecha(e.target.value)} />
      </div>
      <div className="rec-campo">
        <label>Por qué no se pudo <span className="rec-obligatorio">*</span></label>
        <textarea
          className="asig-modal-textarea"
          rows={3}
          value={motivo}
          onChange={e => setMotivo(e.target.value)}
          placeholder="Ej: no estaba en el domicilio, no abrió, el auto no estaba..."
        />
      </div>
      <label className="rec-conductor" style={{ marginBottom: '10px' }}>
        <input type="checkbox" checked={isCambiaUbicacion} onChange={e => setIsCambiaUbicacion(e.target.checked)} />
        <span>Cambió dónde está el vehículo</span>
      </label>
      {isCambiaUbicacion && (
        <div className="rec-campo">
          <AddressAutocomplete
            value={ubicacion.direccion}
            lat={ubicacion.lat}
            lng={ubicacion.lng}
            onChange={(direccion, lat, lng) => setUbicacion({ direccion, lat: lat ?? null, lng: lng ?? null })}
            placeholder="Buscar dirección o marcar en el mapa..."
          />
        </div>
      )}
      {faltante && <p className="rec-ayuda" style={{ textAlign: 'right' }}>{faltante}</p>}
      <div className="asig-modal-actions">
        <button className="btn-secondary" onClick={onClose} disabled={isGuardando}>Volver</button>
        <button className="btn-primary" onClick={handleGuardar} disabled={!!faltante || isGuardando}>
          {isGuardando ? 'Guardando...' : 'Reprogramar'}
        </button>
      </div>
    </>
  )
}

// ─────────────────────────────────────────────────────
// Cancelar
// ─────────────────────────────────────────────────────
function Cancelar({ r, onClose, onCambio }: { r: Recupero; onClose: () => void; onCambio: () => void }) {
  const [motivo, setMotivo] = useState('')
  const [isGuardando, setIsGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleCancelar = async () => {
    if (!motivo.trim() || isGuardando) return
    setIsGuardando(true)
    setError(null)
    try {
      await cancelarRecupero(r.id, motivo.trim())
      showSuccess('Recupero cancelado', r.vehiculos?.patente || '')
      onCambio()
      onClose()
    } catch (e) {
      console.error('No se pudo cancelar el recupero:', e)
      setError(e instanceof Error ? e.message : 'No se pudo cancelar el recupero')
    } finally {
      setIsGuardando(false)
    }
  }

  return (
    <>
      {error && <p className="rec-error">{error}</p>}
      <p className="rec-ayuda" style={{ marginBottom: '12px' }}>
        No cambia nada: el vehículo sigue En uso y no se escribe nada en los conductores. Si el conductor devolvió el auto, programá después una Devolución.
      </p>
      <div className="rec-campo">
        <label style={{ color: '#ff0033' }}>Motivo de la cancelación <span className="rec-obligatorio">*</span></label>
        <textarea
          className="asig-modal-textarea cancel"
          rows={4}
          value={motivo}
          onChange={e => setMotivo(e.target.value)}
          placeholder="Ej: fue un error, el conductor devolvió el auto..."
        />
      </div>
      <div className="asig-modal-actions">
        <button className="btn-secondary" onClick={onClose} disabled={isGuardando}>Volver</button>
        <button
          className="btn-primary"
          onClick={handleCancelar}
          disabled={!motivo.trim() || isGuardando}
          style={{ background: motivo.trim() && !isGuardando ? '#ff0033' : '#D1D5DB' }}
        >
          {isGuardando ? 'Cancelando...' : 'Cancelar Recupero'}
        </button>
      </div>
    </>
  )
}

// ─────────────────────────────────────────────────────
// Detalle (y cambio de responsable)
// ─────────────────────────────────────────────────────
function Detalle({ r, reprogramaciones, onClose }: {
  r: Recupero
  reprogramaciones: ReprogramacionRecupero[]
  onClose: () => void
}) {
  const conNota = new Set(r.conductores_con_nota)
  const [estadoTexto, setEstadoTexto] = useState(r.estado_vehiculo_codigo || '-')
  useEffect(() => {
    if (!r.estado_vehiculo_codigo) return
    cargarEstadosVehiculo()
      .then(estados => {
        const e = estados.find(x => x.codigo === r.estado_vehiculo_codigo)
        if (e) setEstadoTexto(e.descripcion)
      })
      .catch(err => console.error('No se pudo leer el nombre del estado:', err))
  }, [r.estado_vehiculo_codigo])

  return (
    <>
      <div className="rec-resumen">
        <div className="rec-dato">
          <span className="rec-etiqueta">Programado por</span>
          <div className="rec-dato-valor">{r.programado_por || r.created_by_name || '-'} · {formatFechaHora(r.created_at)}</div>
        </div>
        <div className="rec-dato">
          <span className="rec-etiqueta">Primera fecha programada</span>
          <div className="rec-dato-valor">{formatFechaHora(r.fecha_programada_original)}</div>
        </div>
        {r.observaciones && (
          <div className="rec-dato ancho">
            <span className="rec-etiqueta">Observaciones de la programación</span>
            <div className="rec-dato-valor">{r.observaciones}</div>
          </div>
        )}
      </div>

      <h3 className="rec-seccion-titulo">Reprogramaciones ({reprogramaciones.length})</h3>
      <ListaIntentos items={reprogramaciones} />

      {r.estado === 'completado' && (
        <>
          <h3 className="rec-seccion-titulo">Recupero</h3>
          <div className="rec-resumen">
            <div className="rec-dato">
              <span className="rec-etiqueta">Recuperado el</span>
              <div className="rec-dato-valor">{r.fecha_recupero ? formatFechaHora(r.fecha_recupero) : '-'}</div>
            </div>
            <div className="rec-dato">
              <span className="rec-etiqueta">Estado en que quedó el vehículo</span>
              <div className="rec-dato-valor">{estadoTexto}</div>
            </div>
            <div className="rec-dato ancho">
              <span className="rec-etiqueta">Responsable</span>
              <div className="rec-dato-valor">{r.responsable_nombre || '-'}</div>
            </div>
            <div className="rec-dato ancho">
              <span className="rec-etiqueta">Observación del vehículo</span>
              <div className="rec-dato-valor">{r.obs_vehiculo || 'Sin observaciones'}</div>
            </div>
            {r.direccion_recupero && r.direccion_recupero !== r.direccion && (
              <div className="rec-dato ancho">
                <span className="rec-etiqueta">Dónde se encontró</span>
                <div className="rec-dato-valor">{r.direccion_recupero}</div>
              </div>
            )}
            <div className="rec-dato ancho">
              <span className="rec-etiqueta">Observación de los conductores</span>
              {r.obs_por_conductor.length > 0 ? (
                r.obs_por_conductor.map(n => (
                  <div key={n.id} className="rec-dato-valor"><strong>{n.nombre || 'Conductor'}:</strong> {n.nota}</div>
                ))
              ) : (
                <>
                  <div className="rec-dato-valor">{r.obs_conductores || '-'}</div>
                  <div className="rec-intento-meta">
                    Quedó en: {r.conductores.filter(c => c.id && conNota.has(c.id)).map(c => c.nombre).join(', ') || 'nadie'}
                  </div>
                </>
              )}
            </div>
            <div className="rec-dato ancho">
              <span className="rec-etiqueta">Confirmado por</span>
              <div className="rec-dato-valor">
                {r.confirmado_por_nombre || '-'}{r.confirmado_at ? ` · ${formatFechaHora(r.confirmado_at)}` : ''}
                {r.asignaciones_cerradas.length > 0 ? ` · Asignación cerrada: ${r.asignaciones_cerradas.join(', ')}` : ''}
              </div>
            </div>
          </div>
        </>
      )}

      {r.estado === 'cancelado' && (
        <>
          <h3 className="rec-seccion-titulo">Cancelación</h3>
          <div className="rec-resumen">
            <div className="rec-dato ancho">
              <span className="rec-etiqueta">Motivo</span>
              <div className="rec-dato-valor">{r.motivo_cancelacion || '-'}</div>
            </div>
            <div className="rec-dato ancho">
              <span className="rec-etiqueta">Cancelado por</span>
              <div className="rec-dato-valor">
                {r.cancelado_por_nombre || '-'}{r.cancelado_at ? ` · ${formatFechaHora(r.cancelado_at)}` : ''}
              </div>
            </div>
          </div>
        </>
      )}

      <div className="asig-modal-actions">
        <button className="btn-secondary" onClick={onClose}>Cerrar</button>
      </div>
    </>
  )
}
