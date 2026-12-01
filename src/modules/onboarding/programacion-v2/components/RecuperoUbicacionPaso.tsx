// src/modules/onboarding/programacion-v2/components/RecuperoUbicacionPaso.tsx
// Paso "Detalles" del wizard cuando la programación es un Recupero de vehículo:
// quiénes tienen el auto y dónde está. La ubicación arranca en el domicilio de uno de
// los conductores y se puede cambiar por otro domicilio o buscar en el mapa.
import { useEffect, useRef, useState } from 'react'
import { MapPin, User } from 'lucide-react'
import { supabase } from '../../../../lib/supabase'
import { AddressAutocomplete } from '../../../../components/ui/AddressAutocomplete'

export interface PersonaRecupero {
  id: string
  nombre: string
  turno: 'Diurno' | 'Nocturno' | 'A cargo'
}

export interface UbicacionRecupero {
  direccion: string
  lat: number | null
  lng: number | null
}

interface Domicilio {
  direccion: string
  lat: number | null
  lng: number | null
}

interface Props {
  personas: PersonaRecupero[]
  ubicacion: UbicacionRecupero
  onChange: (ubicacion: UbicacionRecupero) => void
}

export function RecuperoUbicacionPaso({ personas, ubicacion, onChange }: Props) {
  const [domicilios, setDomicilios] = useState<Record<string, Domicilio>>({})
  const [isCargando, setIsCargando] = useState(true)
  // El domicilio por defecto se pone una sola vez: después manda lo que elija el usuario
  const precargadoRef = useRef(!!ubicacion.direccion)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const ids = personas.map(p => p.id).filter(Boolean)
  const clave = ids.join(',')

  useEffect(() => {
    let cancelado = false
    const cargar = async () => {
      if (ids.length === 0) {
        setIsCargando(false)
        return
      }
      setIsCargando(true)
      try {
        const { data, error } = await supabase
          .from('conductores')
          .select('id, direccion, direccion_lat, direccion_lng')
          .in('id', ids)
        if (error) throw error
        if (cancelado) return
        const mapa: Record<string, Domicilio> = {}
        for (const c of (data || []) as Array<{ id: string; direccion: string | null; direccion_lat: number | null; direccion_lng: number | null }>) {
          if (c.direccion?.trim()) {
            mapa[c.id] = { direccion: c.direccion.trim(), lat: c.direccion_lat, lng: c.direccion_lng }
          }
        }
        setDomicilios(mapa)
        if (!precargadoRef.current) {
          const primero = ids.map(id => mapa[id]).find(Boolean)
          if (primero) {
            precargadoRef.current = true
            onChangeRef.current({ ...primero })
          }
        }
      } catch (error) {
        console.error('No se pudieron leer los domicilios de los conductores:', error)
      } finally {
        if (!cancelado) setIsCargando(false)
      }
    }
    cargar()
    return () => { cancelado = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave])

  const usarDomicilio = (d: Domicilio) => {
    precargadoRef.current = true
    onChange({ ...d })
  }

  return (
    <div className="conductor-form-card cargo" style={{ marginBottom: '16px' }}>
      <h4 style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <User size={16} /> Conductores del vehículo
      </h4>
      {personas.length === 0 ? (
        <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0 0 12px' }}>
          El vehículo no tiene conductores en su asignación activa.
        </p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 16px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {personas.map(p => {
            const domicilio = domicilios[p.id]
            const esElegido = !!domicilio && domicilio.direccion === ubicacion.direccion
            return (
              <li
                key={p.id}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px',
                  padding: '8px 10px', border: '1px solid var(--border-primary)', borderRadius: 'var(--radius-sm)',
                  background: esElegido ? 'var(--bg-secondary)' : 'transparent',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {p.nombre} <span style={{ fontWeight: 400, color: 'var(--text-secondary)' }}>· {p.turno}</span>
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                    {isCargando ? 'Buscando domicilio...' : domicilio?.direccion || 'Sin domicilio cargado'}
                  </div>
                </div>
                {domicilio && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ padding: '4px 10px', fontSize: '12px', whiteSpace: 'nowrap' }}
                    onClick={() => usarDomicilio(domicilio)}
                    disabled={esElegido}
                  >
                    {esElegido ? 'Domicilio seleccionado' : 'Usar este domicilio'}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}

      <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <MapPin size={14} /> Dónde está el vehículo *
      </label>
      <AddressAutocomplete
        value={ubicacion.direccion}
        lat={ubicacion.lat}
        lng={ubicacion.lng}
        onChange={(direccion, lat, lng) => {
          precargadoRef.current = true
          onChange({ direccion, lat: lat ?? null, lng: lng ?? null })
        }}
        placeholder="Buscar dirección o marcar en el mapa..."
      />
      <p style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: '6px 0 0' }}>
        Hasta que se confirme el recupero en Asignaciones, el vehículo sigue En uso y no cambia nada.
      </p>
    </div>
  )
}
