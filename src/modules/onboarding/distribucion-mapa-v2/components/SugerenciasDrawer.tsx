// src/modules/onboarding/distribucion-mapa-v2/components/SugerenciasDrawer.tsx
//
// Panel derecho de la propuesta B: los pares candidatos ordenados por score y
// tiempo de viaje, con el umbral regulable y las señales de decisión visibles
// en cada tarjeta.
//
// El panel NO escribe nada: propone, permite ver el par en el mapa, copiar sus
// datos y saltar a Programación. Cualquier alta sigue haciéndose en el wizard
// de programación, que es donde vive esa lógica.

import { AlertTriangle, Loader2, Sparkles, Waypoints, X } from 'lucide-react'
import { Badge, BotonPrimario, BotonSecundario, Hint } from './ui'
import { TurnoBadge } from '../../../../components/ui/TurnoBadge'
import { IconoEntidad } from './iconos'
import { colorEntidad } from './colores'
import type { EntidadMapa, ParSugerido } from '../types'
import { clavePersona, formatKm, formatTiempoPar, LABEL_TURNO, turnoDeEntidad } from '../utils'
import { UMBRAL_MINUTOS_MAX, UMBRAL_MINUTOS_MIN } from '../emparejamientoService'
import { formatFecha } from '../../../../utils/format'

interface Props {
  base: EntidadMapa | null
  pares: ParSugerido[]
  /** Modo lead↔lead: leads que no consiguieron pareja dentro del umbral. */
  sinPareja: EntidadMapa[]
  /** true cuando la corrida fue entre leads (asignación única), no desde una base. */
  modoLeads: boolean
  cargando: boolean
  aviso: string | null
  umbral: number
  onUmbralChange: (v: number) => void
  parSeleccionado: ParSugerido | null
  onSeleccionarPar: (p: ParSugerido) => void
  /** true si están dibujadas TODAS las sugerencias sobre el mapa. */
  mostrarTodos: boolean
  onToggleMostrarTodos: () => void
  /** true si cambiaron los filtros y los pares en pantalla quedaron viejos. */
  desactualizado: boolean
  maxLineasMapa: number
  onCopiarPar: (p: ParSugerido) => void
  onProgramar: (p: ParSugerido) => void
  onCerrar: () => void
  onRecalcular: () => void
  /**
   * Persona seleccionada ↔ su compañero actual. Se muestra como primera tarjeta
   * cuando involucra a la base, para comparar las sugerencias contra lo que hay.
   */
  parActual?: ParSugerido | null
  /**
   * Con una persona seleccionada: 'hay' si quedan candidatos sin medir dentro
   * del radio (muestra "Ver más compañeros"), 'agotado' si ya se midieron todos.
   */
  masCandidatos?: 'hay' | 'agotado' | null
  /** Candidatos dentro del radio que todavía no se midieron (con masCandidatos 'hay'). */
  candidatosPorMedir?: number
  cargandoMas?: boolean
  onVerMas?: () => void
}

export function SugerenciasDrawer({
  base,
  pares,
  sinPareja,
  modoLeads,
  cargando,
  aviso,
  umbral,
  onUmbralChange,
  parSeleccionado,
  onSeleccionarPar,
  mostrarTodos,
  onToggleMostrarTodos,
  desactualizado,
  maxLineasMapa,
  onCopiarPar,
  onProgramar,
  onCerrar,
  onRecalcular,
  parActual = null,
  masCandidatos = null,
  cargandoMas = false,
  candidatosPorMedir = 0,
  onVerMas,
}: Props) {
  // Sólo tiene sentido con una base concreta y si el par es de esa base.
  const actualDeLaBase =
    parActual &&
    base &&
    (clavePersona(parActual.a) === clavePersona(base) ||
      clavePersona(parActual.b) === clavePersona(base))
      ? parActual
      : null
  // Si el compañero actual también salió como sugerencia, no se repite.
  const paresVisibles = actualDeLaBase ? pares.filter((p) => p.id !== actualDeLaBase.id) : pares

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        boxSizing: 'border-box',
        flexShrink: 0,
        borderLeft: '1px solid var(--border-primary)',
        background: 'var(--bg-secondary)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Cabecera */}
      <div
        style={{
          padding: '12px 14px 11px',
          background: 'var(--bg-primary)',
          borderBottom: '1px solid var(--border-primary)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              fontWeight: 750,
              color: 'var(--text-primary)',
            }}
          >
            <Sparkles size={15} style={{ color: 'var(--color-primary, #ff0033)' }} />
            Compañeros sugeridos
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {/* Mientras queden candidatos sin medir, el número es parcial: "8+" */}
            <span
              title={masCandidatos === 'hay'
                ? `${paresVisibles.length} pares medidos hasta ahora. Quedan ${candidatosPorMedir} candidatos cerca por revisar con "Ver más compañeros".`
                : undefined}
            >
              <Badge tono="neutro">
                {paresVisibles.length}{masCandidatos === 'hay' ? '+' : ''} pares
              </Badge>
            </span>
            <button
              type="button"
              onClick={onCerrar}
              aria-label="Cerrar sugerencias"
              style={{
                border: '1px solid var(--border-primary)',
                background: 'var(--bg-secondary)',
                borderRadius: 'var(--radius-md)',
                cursor: 'pointer',
                padding: '3px 6px',
                display: 'flex',
                color: 'var(--text-secondary)',
              }}
            >
              <X size={13} />
            </button>
          </div>
        </div>

        {/* Sólo con una base concreta: las tarjetas muestran nada más al
            candidato, así que hace falta saber contra quién se midió. */}
        {base && <Hint>{`Base: ${base.nombre}${base.zona ? ` · ${base.zona}` : ''}`}</Hint>}

        {/* Umbral de tiempo */}
        <div
          style={{
            background: 'var(--bg-primary)',
            border: '1px solid var(--border-primary)',
            borderRadius: 'var(--radius-md)',
            padding: '9px 11px',
            marginTop: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-primary)' }}>
              Tiempo máximo de viaje
            </span>
            <Badge tono="bad">{umbral} min</Badge>
          </div>
          <input
            type="range"
            min={UMBRAL_MINUTOS_MIN}
            max={UMBRAL_MINUTOS_MAX}
            step={1}
            value={umbral}
            onChange={(e) => onUmbralChange(Number(e.target.value))}
            style={{ width: '100%', marginTop: 8, accentColor: 'var(--color-primary, #ff0033)' }}
          />
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <Hint>{UMBRAL_MINUTOS_MIN} min</Hint>
            <Hint>{UMBRAL_MINUTOS_MAX} min</Hint>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
          <BotonPrimario onClick={onRecalcular} disabled={cargando} full>
            {cargando ? (
              <>
                <Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> Calculando...
              </>
            ) : (
              <>Recalcular</>
            )}
          </BotonPrimario>
          <button
            type="button"
            onClick={onToggleMostrarTodos}
            disabled={pares.length === 0}
            title="Dibuja sobre el mapa las líneas de todas las sugerencias de esta lista"
            style={{
              flex: 1,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              padding: '5px 12px',
              borderRadius: 'var(--radius-md)',
              border: `1px solid ${mostrarTodos ? 'var(--color-primary, #ff0033)' : 'var(--border-primary)'}`,
              background: mostrarTodos ? '#fff1f3' : 'var(--bg-primary)',
              color:
                pares.length === 0
                  ? 'var(--text-tertiary)'
                  : mostrarTodos
                    ? 'var(--color-primary, #ff0033)'
                    : 'var(--text-secondary)',
              fontSize: 11,
              fontWeight: 650,
              cursor: pares.length === 0 ? 'not-allowed' : 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <Waypoints size={13} />
            {mostrarTodos ? 'Ocultar líneas' : 'Dibujar todos los pares'}
          </button>
        </div>

        {mostrarTodos && pares.length > maxLineasMapa && (
          <Hint>
            Se dibujan las primeras {maxLineasMapa} de {pares.length} sugerencias para que el mapa
            siga siendo legible.
          </Hint>
        )}

        {desactualizado && (
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 6,
              marginTop: 9,
              background: '#fef3e2',
              color: '#b45309',
              borderRadius: 'var(--radius-md)',
              padding: '7px 9px',
              fontSize: 10.5,
              lineHeight: 1.4,
            }}
          >
            <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              Cambiaron los filtros o el tiempo máximo: estos pares son de la vista anterior. Tocá
              <b> Recalcular</b> para ajustarlos a lo que estás viendo ahora.
            </span>
          </div>
        )}

        {aviso && (
          <div
            style={{
              marginTop: 9,
              background: '#fef3e2',
              color: '#b45309',
              borderRadius: 'var(--radius-md)',
              padding: '7px 9px',
              fontSize: 10.5,
              lineHeight: 1.4,
            }}
          >
            {aviso}
          </div>
        )}
      </div>

      {/* Lista de pares */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 13px' }}>
        {cargando && pares.length === 0 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              padding: 24,
              color: 'var(--text-tertiary)',
              fontSize: 11.5,
            }}
          >
            <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} />
            Midiendo distancias reales...
          </div>
        )}

        {actualDeLaBase && (
          <TarjetaPar
            key={`actual-${actualDeLaBase.id}`}
            par={actualDeLaBase}
            base={base}
            seleccionado={false}
            esActual
            onSeleccionar={() => undefined}
            onCopiar={() => onCopiarPar(actualDeLaBase)}
            onProgramar={() => undefined}
          />
        )}

        {!cargando && paresVisibles.length === 0 && (
          <div
            style={{
              padding: 22,
              textAlign: 'center',
              color: 'var(--text-tertiary)',
              fontSize: 11.5,
              lineHeight: 1.5,
            }}
          >
            No hay pares dentro de {umbral} minutos con los filtros actuales.
            <br />
            Probá subir el umbral, ampliar los filtros o cambiar el segmento.
          </div>
        )}

        {paresVisibles.map((par) => {
          // Elegir un par no bloquea a los demás: "Ver en mapa" en otra tarjeta
          // reemplaza la línea dibujada. El operador compara alternativas antes
          // de decidir; la exclusividad real se resuelve al programar la entrega.
          const seleccionado = parSeleccionado?.id === par.id

          return (
            <TarjetaPar
              key={par.id}
              par={par}
              base={base}
              seleccionado={seleccionado}
              onSeleccionar={() => onSeleccionarPar(par)}
              onCopiar={() => onCopiarPar(par)}
              onProgramar={() => onProgramar(par)}
            />
          )
        })}

        {/* Más candidatos, de a tandas: sólo se mide cuando se pide. */}
        {!cargando && masCandidatos === 'hay' && (
          <div style={{ marginTop: 4 }}>
            <BotonSecundario onClick={cargandoMas ? undefined : onVerMas} full>
              {cargandoMas ? (
                <>
                  <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} />
                  Buscando...
                </>
              ) : (
                candidatosPorMedir > 0
                  ? `Ver más compañeros (${candidatosPorMedir} por revisar)`
                  : 'Ver más compañeros'
              )}
            </BotonSecundario>
          </div>
        )}
        {!cargando && masCandidatos === 'agotado' && paresVisibles.length > 0 && (
          <div style={{ padding: '6px 4px', textAlign: 'center' }}>
            <Hint>No hay más candidatos dentro de {umbral} min.</Hint>
          </div>
        )}

        {/* Modo lead↔lead: quiénes quedaron afuera, para que se vea y se decida. */}
        {modoLeads && !cargando && sinPareja.length > 0 && (
          <div
            style={{
              marginTop: 12,
              padding: '10px 12px',
              border: '1px dashed var(--border-primary)',
              borderRadius: 'var(--radius-lg)',
              background: 'var(--bg-primary)',
            }}
          >
            <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '.4px', textTransform: 'uppercase', color: 'var(--text-secondary)' }}>
              Sin pareja dentro de {umbral} min ({sinPareja.length})
            </div>
            <Hint>
              No hay otro lead de su misma zona y turno compatible a menos de {umbral} min.
              Probá subir el umbral o emparejarlos a mano con “Fijar como base”.
            </Hint>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
              {sinPareja.map((e) => (
                <ExtremoTarjeta key={`sp-${e.id}`} entidad={e} />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function TarjetaPar({
  par,
  base,
  seleccionado,
  onSeleccionar,
  onCopiar,
  onProgramar,
  esActual = false,
}: {
  par: ParSugerido
  base: EntidadMapa | null
  seleccionado: boolean
  onSeleccionar: () => void
  onCopiar: () => void
  onProgramar: () => void
  /**
   * Tarjeta del compañero actual: misma lectura que una sugerencia, pero sin
   * "Programar entrega" (ya están asignados) ni "Ver en mapa" (su línea ya se
   * dibuja mientras la persona esté seleccionada).
   */
  esActual?: boolean
}) {
  // Con una base fija, su nombre ya está en la cabecera del panel: repetirlo en
  // cada tarjeta hacía parecer que la misma persona estaba duplicada. En ese
  // caso la tarjeta muestra sólo al candidato propuesto.
  const soloCandidato = base
    ? [par.a, par.b].find((e) => clavePersona(e) !== clavePersona(base)) || null
    : null

  return (
    <div
      // Tocar la tarjeta en cualquier parte dibuja el par en el mapa (lo mismo
      // que "Ver en mapa"). Los botones de acción frenan la propagación.
      onClick={esActual ? undefined : onSeleccionar}
      role={esActual ? undefined : 'button'}
      tabIndex={esActual ? undefined : 0}
      onKeyDown={(e) => {
        if (esActual) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSeleccionar()
        }
      }}
      style={{
        // Sólo la sugerencia que se ve en el mapa va en rojo; el compañero actual
        // es una referencia (fondo gris suave), así no hay dos tarjetas marcadas.
        background: esActual ? 'var(--bg-secondary)' : 'var(--bg-primary)',
        border: `1px solid ${seleccionado ? 'var(--color-primary, #ff0033)' : 'var(--border-primary)'}`,
        boxShadow: seleccionado ? '0 0 0 3px rgba(255,0,51,.10)' : undefined,
        borderRadius: 'var(--radius-lg)',
        padding: '11px 12px',
        marginBottom: 10,
        cursor: esActual ? 'default' : 'pointer',
      }}
    >
      {esActual && (
        <div
          style={{
            fontSize: 10,
            fontWeight: 800,
            letterSpacing: '.4px',
            textTransform: 'uppercase',
            color: 'var(--text-tertiary)',
            marginBottom: 6,
          }}
        >
          Compañero actual
        </div>
      )}
      {/* En "Compañero actual" el compañero del candidato es la propia base: no se repite */}
      {soloCandidato ? (
        <ExtremoTarjeta entidad={soloCandidato} mostrarCompanero={!esActual} />
      ) : (
        <ExtremoTarjeta entidad={par.a} mostrarCompanero={!esActual} />
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '6px 0 6px 22px' }}>
        <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 7 }}>
          {/* Mismo domicilio (ej. hermanos que viven juntos): en vez de "0,0 km ~0 min" */}
          {par.distanciaKm < 0.05 ? (
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>Mismo domicilio</span>
          ) : (
            <>
              <span style={{ fontSize: 13, fontWeight: 800, letterSpacing: '-.3px', color: 'var(--text-primary)' }}>
                {formatKm(par.distanciaKm)}
              </span>
              <span
                style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-secondary)' }}
                title="Tiempo habitual del recorrido en auto. Con ~ es estimado en línea recta (todavía no medido por calle)."
              >
                {formatTiempoPar(par)}
              </span>
            </>
          )}
        </span>
        <span style={{ flex: 1, borderTop: '2px dashed var(--border-primary)' }} />
        <Badge tono={par.score >= 70 ? 'ok' : par.score >= 45 ? 'warn' : 'bad'}>
          score {par.score}
        </Badge>
      </div>

      {!soloCandidato && <ExtremoTarjeta entidad={par.b} mostrarCompanero={!esActual} />}

      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 8 }}>
        {par.motivos.map((m, i) => (
          <Badge key={`${par.id}-m${i}`} tono={m.tipo === 'ok' ? 'ok' : m.tipo === 'warn' ? 'warn' : 'bad'}>
            {m.texto}
          </Badge>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 6, marginTop: 10 }} onClick={(e) => e.stopPropagation()}>
        {!esActual && <BotonSecundario onClick={onSeleccionar}>Ver en mapa</BotonSecundario>}
        <BotonSecundario onClick={onCopiar}>Copiar</BotonSecundario>
        {!esActual && <BotonPrimario onClick={onProgramar}>Programar entrega</BotonPrimario>}
      </div>
    </div>
  )
}

function ExtremoTarjeta({
  entidad,
  mostrarCompanero = true,
}: {
  entidad: EntidadMapa
  /** Conductor con el auto completo: muestra con quién lo comparte. */
  mostrarCompanero?: boolean
}) {
  const meta = [
    entidad.tipo === 'lead' ? `Lead · ${entidad.estadoLead || 'sin estado'}` : 'Conductor',
    entidad.documento ? `DNI ${entidad.documento}` : null,
    entidad.zona,
    entidad.patenteAsignacion,
  ]
    .filter(Boolean)
    .join(' · ')

  // Turno: para el lead es la preferencia declarada (tal cual la cargó); para
  // el conductor, el turno efectivo (asignación o preferencia).
  const turno = turnoDeEntidad(entidad)
  const turnoLabel =
    entidad.tipo === 'lead'
      ? entidad.turnoLead || (turno ? LABEL_TURNO[turno] : null)
      : turno
        ? LABEL_TURNO[turno]
        : null

  // Valor para el TurnoBadge sobrio; el lead "A Cargo" se muestra tal cual (no como Sin pref.)
  const turnoBadge = entidad.tipo === 'lead' && /cargo/i.test(entidad.turnoLead || '') ? 'a_cargo' : turno

  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 7 }}>
      <span style={{ marginTop: 2 }}>
        <IconoEntidad tipo={entidad.tipo} color={colorEntidad(entidad)} size={15} />
      </span>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 11, fontWeight: 750, letterSpacing: '-.1px', color: 'var(--text-primary)' }}>
            {entidad.nombre}
          </span>
          {turnoLabel && (
            <span style={{ marginLeft: 'auto', flexShrink: 0 }}>
              {turnoBadge ? <TurnoBadge turno={turnoBadge} /> : <Badge tono="info">{turnoLabel}</Badge>}
            </span>
          )}
        </div>
        <div style={{ fontSize: 10, color: 'var(--text-tertiary)', marginTop: 1 }}>{meta}</div>
        {/* Lead: cuándo se creó y su capitán (si tiene) */}
        {entidad.tipo === 'lead' && (entidad.creadoEn || entidad.guia) && (
          <div style={{ fontSize: 10, color: 'var(--text-tertiary)', marginTop: 2 }}>
            {entidad.creadoEn && <>Creado: <b style={{ color: 'var(--text-secondary)' }}>{formatFecha(entidad.creadoEn)}</b></>}
            {entidad.creadoEn && entidad.guia && ' · '}
            {entidad.guia && <>Capitán: <b style={{ color: 'var(--text-secondary)' }}>{entidad.guia}</b></>}
          </div>
        )}
        {mostrarCompanero && entidad.tipo === 'conductor' && entidad.estadoCompanero === 'con_companero' && (
          <div style={{ fontSize: 10, color: 'var(--text-tertiary)', marginTop: 2 }}>
            {/* Sin nombre si el compañero no está entre los cargados (p. ej. otra sede) */}
            {entidad.companeroNombre ? (
              <>
                Compañero: <b style={{ color: 'var(--text-secondary)' }}>{entidad.companeroNombre}</b>
              </>
            ) : (
              <b style={{ color: 'var(--text-secondary)' }}>Con compañero</b>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
