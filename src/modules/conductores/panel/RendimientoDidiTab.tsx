// Pestaña "Rendimiento DiDi" del modal de detalle de conductor (2026-12-03).
// Misma visualización que "Rendimiento Cabify": semana a semana (lunes a domingo),
// con la semana EN CURSO marcada como parcial y el detalle por día desplegable.
//
// Los datos los carga el modal (cargarRendimientoDidiConductor, de didi_historico)
// y llegan por props. DiDi no da km totales ni km sin viaje: solo los km de los
// viajes finalizados; el KM Geo (GPS) es el mismo de la pestaña "Km recorridos".

import { useMemo, useState, Fragment, type CSSProperties } from 'react'
import { ChevronDown } from 'lucide-react'
import { formatPlata, formatNumero, formatFecha } from '../../../utils/format'
import type { DidiSemanaRend } from './conductorDetalleService'
import type { KmSemanaConductor } from '../../portal/kmRecorridos'
import { Spinner } from '../../../components/ui/LoadingOverlay'

interface Props {
  data: DidiSemanaRend[]
  loading: boolean
  kmSemanas: KmSemanaConductor[]
}

// 'yyyy-MM-dd' -> 'dd/MM/yyyy' sin pasar por new Date (que lo leería como UTC)
function fmtDia(s: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(s || '') ? formatFecha(s) : '—'
}

function nombreDia(s: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '')
  if (!m) return '—'
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  const txt = d.toLocaleDateString('es-AR', { weekday: 'long' })
  return txt.charAt(0).toUpperCase() + txt.slice(1)
}

function fmtKm(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—'
  return `${v.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`
}

// Suma que conserva el null: si ninguna fila tiene dato, el total queda en null.
function totalKm<T>(filas: T[], pick: (f: T) => number | null | undefined): number | null {
  let acc: number | null = null
  for (const f of filas) {
    const v = pick(f)
    if (v !== null && v !== undefined) acc = (acc ?? 0) + v
  }
  return acc
}

// Saldo negativo en rojo: queda debiendo a DiDi y se descuenta la semana siguiente
const colorSaldo = (v: number): CSSProperties | undefined => (v < 0 ? { color: '#dc2626' } : undefined)

const LBL_MINI: CSSProperties = {
  fontSize: '10px', textTransform: 'uppercase', fontWeight: 600,
  letterSpacing: '0.3px', color: 'var(--text-secondary, #6b7280)',
}
const VAL_MINI: CSSProperties = {
  fontSize: '15px', fontWeight: 700, fontFamily: 'var(--font-mono)',
  color: 'var(--text-primary, #111827)', marginTop: '2px',
}

const TITULO_SALDO = 'Tarjeta + recompensas − comisión de los viajes en efectivo: lo que queda en la billetera de DiDi (lo máximo que manda el lunes, hasta la renta). Negativo = queda debiendo'
const TITULO_APP = 'Ganancias de los viajes pagados con tarjeta'
const TITULO_KM = 'Km de los viajes finalizados (distancia del pedido, origen → destino; no es GPS). DiDi no informa km totales ni km sin viaje'

export function RendimientoDidiTab({ data, loading, kmSemanas }: Props) {
  const [abiertas, setAbiertas] = useState<Set<string>>(new Set())

  const kmGeoPorSemana = useMemo(() => {
    const m = new Map<string, number>()
    for (const s of kmSemanas) m.set(s.fecha_inicio, s.km)
    return m
  }, [kmSemanas])
  const kmGeoPorDia = useMemo(() => {
    const m = new Map<string, number>()
    for (const s of kmSemanas) for (const d of s.dias) m.set(d.fecha, d.km)
    return m
  }, [kmSemanas])

  // El promedio y la mejor semana excluyen la semana en curso (acumulado parcial)
  const resumen = useMemo(() => {
    const cerradas = data.filter(s => !s.enCurso)
    const total = data.reduce((a, s) => a + s.gananciaTotal, 0)
    const totalCerradas = cerradas.reduce((a, s) => a + s.gananciaTotal, 0)
    const mejor = cerradas.reduce<DidiSemanaRend | null>(
      (best, s) => (!best || s.gananciaTotal > best.gananciaTotal ? s : best), null,
    )
    return {
      total,
      promedio: cerradas.length ? totalCerradas / cerradas.length : 0,
      mejor,
      semanas: data.length,
      enCurso: data.find(s => s.enCurso) || null,
    }
  }, [data])

  if (loading) return <Spinner size="sm" message="Cargando…" />
  if (data.length === 0) {
    return (
      <div className="cdet-empty">
        Sin datos de DiDi para este conductor.
        <div style={{ fontSize: 12, marginTop: 6, color: 'var(--text-tertiary, #9ca3af)' }}>
          O no operó en DiDi, o su nombre de DiDi todavía no está vinculado (Integraciones › DiDi › Sin vincular).
        </div>
      </div>
    )
  }

  const toggle = (key: string) => setAbiertas(prev => {
    const next = new Set(prev)
    if (next.has(key)) next.delete(key); else next.add(key)
    return next
  })

  const suma = (pick: (s: DidiSemanaRend) => number) => data.reduce((a, s) => a + pick(s), 0)
  const saldoTotal = suma(s => s.saldo)

  return (
    <div>
      {/* Resumen */}
      <div style={{
        display: 'flex', gap: '16px', marginBottom: '12px', padding: '10px 14px',
        background: 'var(--bg-secondary, #f9fafb)', borderRadius: 'var(--radius-sm)',
        border: '1px solid var(--border-primary, #e5e7eb)', alignItems: 'center', flexWrap: 'wrap',
      }}>
        <div style={{ flex: 1, minWidth: '130px' }}>
          <div style={LBL_MINI}>Total acumulado</div>
          <div style={VAL_MINI}>{formatPlata(resumen.total)}</div>
        </div>
        <div style={{ flex: 1, minWidth: '130px' }}>
          <div style={LBL_MINI}>Promedio semanal</div>
          <div style={VAL_MINI} title="Promedio de las semanas cerradas; no incluye la semana en curso">
            {formatPlata(resumen.promedio)}
          </div>
        </div>
        <div style={{ flex: 1, minWidth: '130px' }}>
          <div style={LBL_MINI}>Mejor semana</div>
          <div style={{ ...VAL_MINI, color: '#16a34a' }}>
            {resumen.mejor ? formatPlata(resumen.mejor.gananciaTotal) : '—'}
          </div>
          {resumen.mejor && (
            <div style={{ fontSize: '10px', color: 'var(--text-tertiary, #9ca3af)', marginTop: '1px' }}>
              S{resumen.mejor.semana}/{resumen.mejor.anio}
            </div>
          )}
        </div>
        <div style={{ flex: 1, minWidth: '110px' }}>
          <div style={LBL_MINI}>Semanas con datos</div>
          <div style={VAL_MINI}>{resumen.semanas}</div>
        </div>
        <div style={{ flex: 1, minWidth: '130px' }}>
          <div style={LBL_MINI}>Semana en curso</div>
          <div style={{ ...VAL_MINI, color: resumen.enCurso ? '#b45309' : undefined }}>
            {resumen.enCurso ? formatPlata(resumen.enCurso.gananciaTotal) : '—'}
          </div>
          {resumen.enCurso && (
            <div style={{ fontSize: '10px', color: 'var(--text-tertiary, #9ca3af)', marginTop: '1px' }}>
              parcial · hasta hoy · saldo <span style={colorSaldo(resumen.enCurso.saldo)}>{formatPlata(resumen.enCurso.saldo)}</span>
            </div>
          )}
        </div>
      </div>

      <table className="cdet-table">
        <thead><tr>
          <th>Semana</th><th>Período</th>
          <th className="r">Total</th><th className="r">Viajes</th><th className="r">Efectivo</th>
          <th className="r" title={TITULO_APP}>App</th>
          <th className="r">Peajes</th><th className="r">Recompensas</th>
          <th className="r" title={TITULO_SALDO}>Saldo DiDi</th>
          <th className="r" title={TITULO_KM}>KM-viaje</th>
          <th className="r">KM Geo</th>
          <th className="c">Días</th>
        </tr></thead>
        <tbody>
          {data.map(s => {
            const abierta = abiertas.has(s.key)
            return (
              <Fragment key={s.key}>
                <tr className={abierta ? 'cdet-km-open' : ''}>
                  <td>
                    S{s.semana}/{s.anio}
                    {s.enCurso && <> <span className="cdet-tag pend" title="Acumulado parcial: la semana todavía está en curso">En curso</span></>}
                  </td>
                  <td>{fmtDia(s.inicio)} al {fmtDia(s.fin)}</td>
                  <td className="r"><b>{formatPlata(s.gananciaTotal)}</b></td>
                  <td className="r">{s.viajes}</td>
                  <td className="r">{formatPlata(s.cobroEfectivo)}</td>
                  <td className="r">{formatPlata(s.cobroApp)}</td>
                  <td className="r">{formatPlata(s.peajes)}</td>
                  <td className="r">{formatPlata(s.recompensas)}</td>
                  <td className="r" style={colorSaldo(s.saldo)}>{formatPlata(s.saldo)}</td>
                  <td className="r">{fmtKm(s.kmViaje)}</td>
                  <td className="r">{fmtKm(kmGeoPorSemana.get(s.inicio))}</td>
                  <td className="c">
                    <button
                      className={`cdet-km-toggle ${abierta ? 'open' : ''}`}
                      onClick={() => toggle(s.key)}
                      disabled={s.dias.length === 0}
                      title={s.dias.length === 0 ? 'Sin detalle diario' : (abierta ? 'Ocultar el detalle por día' : 'Ver el detalle por día')}
                      aria-expanded={abierta}
                    >
                      <ChevronDown size={14} />
                    </button>
                  </td>
                </tr>
                {abierta && (
                  <tr className="cdet-km-dias-row">
                    <td colSpan={12}>
                      <div className="cdet-km-dias">
                        <div className="cdet-km-dias-head">
                          Ingresos por día · {fmtDia(s.inicio)} al {fmtDia(s.fin)}
                          {s.dias.length < 7 && <> · {s.dias.length} {s.dias.length === 1 ? 'día' : 'días'} con registro</>}
                        </div>
                        <table className="cdet-km-dias-tabla">
                          <thead><tr>
                            <th>Día</th><th>Fecha</th>
                            <th className="r">Total</th><th className="r">Viajes</th><th className="r">Efectivo</th>
                            <th className="r">App</th><th className="r">Peajes</th><th className="r">Recompensas</th>
                            <th className="r">Saldo DiDi</th>
                            <th className="r">KM-viaje</th><th className="r">KM Geo</th>
                            <th className="r">% semana</th>
                          </tr></thead>
                          <tbody>
                            {s.dias.map(d => {
                              const pct = s.gananciaTotal > 0 ? (d.gananciaTotal / s.gananciaTotal) * 100 : 0
                              return (
                                <tr key={d.fecha} className={d.gananciaTotal === 0 ? 'vacio' : ''}>
                                  <td>{nombreDia(d.fecha)}</td>
                                  <td>{fmtDia(d.fecha)}</td>
                                  <td className="r"><b>{formatPlata(d.gananciaTotal)}</b></td>
                                  <td className="r">{d.viajes}</td>
                                  <td className="r">{formatPlata(d.cobroEfectivo)}</td>
                                  <td className="r">{formatPlata(d.cobroApp)}</td>
                                  <td className="r">{formatPlata(d.peajes)}</td>
                                  <td className="r">{formatPlata(d.recompensas)}</td>
                                  <td className="r" style={colorSaldo(d.saldo)}>{formatPlata(d.saldo)}</td>
                                  <td className="r">{fmtKm(d.kmViaje)}</td>
                                  <td className="r">{fmtKm(kmGeoPorDia.get(d.fecha))}</td>
                                  <td className="r">{d.gananciaTotal > 0 ? `${formatNumero(pct, 1)}%` : '—'}</td>
                                </tr>
                              )
                            })}
                          </tbody>
                          <tfoot><tr>
                            <td colSpan={2}>Total semana</td>
                            <td className="r"><b>{formatPlata(s.gananciaTotal)}</b></td>
                            <td className="r">{s.viajes}</td>
                            <td className="r">{formatPlata(s.cobroEfectivo)}</td>
                            <td className="r">{formatPlata(s.cobroApp)}</td>
                            <td className="r">{formatPlata(s.peajes)}</td>
                            <td className="r">{formatPlata(s.recompensas)}</td>
                            <td className="r" style={colorSaldo(s.saldo)}>{formatPlata(s.saldo)}</td>
                            <td className="r">{fmtKm(s.kmViaje)}</td>
                            <td className="r">{fmtKm(kmGeoPorSemana.get(s.inicio))}</td>
                            <td className="r">100%</td>
                          </tr></tfoot>
                        </table>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
        <tfoot><tr>
          <td colSpan={2}>Total {data.length} {data.length === 1 ? 'semana' : 'semanas'}</td>
          <td className="r"><b>{formatPlata(resumen.total)}</b></td>
          <td className="r">{suma(s => s.viajes)}</td>
          <td className="r">{formatPlata(suma(s => s.cobroEfectivo))}</td>
          <td className="r">{formatPlata(suma(s => s.cobroApp))}</td>
          <td className="r">{formatPlata(suma(s => s.peajes))}</td>
          <td className="r">{formatPlata(suma(s => s.recompensas))}</td>
          <td className="r" style={colorSaldo(saldoTotal)}>{formatPlata(saldoTotal)}</td>
          <td className="r">{fmtKm(totalKm(data, s => s.kmViaje))}</td>
          <td className="r">{fmtKm(totalKm(data, s => kmGeoPorSemana.get(s.inicio) ?? null))}</td>
          <td />
        </tr></tfoot>
      </table>
    </div>
  )
}
