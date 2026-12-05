// src/modules/facturacion/utils/correoDidi.ts
// Trae el Excel de retenciones que DiDi manda por correo cada semana (server-didi-correo.js).
// El servidor busca el último correo "Retenciones Didi" que llegó la semana siguiente a la
// facturada y devuelve el adjunto; la app lo procesa igual que si lo hubieran subido.
import { supabase } from '../../../lib/supabase'

export interface CorreoDidi {
  fecha: string
  asunto: string
  remitente: string
  adjunto: string
}

export type ResultadoCorreoDidi =
  | { ok: true; correo: CorreoDidi; otrosCorreos: number; archivo: ArrayBuffer }
  | { ok: false; motivo: string; sinCorreo?: boolean }

function base64ABuffer(base64: string): ArrayBuffer {
  const binario = atob(base64)
  const bytes = new Uint8Array(binario.length)
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i)
  return bytes.buffer
}

export async function leerCorreoDidi(semana: number, anio: number): Promise<ResultadoCorreoDidi> {
  try {
    const { data: { session } } = await supabase.auth.getSession()
    const token = session?.access_token
    if (!token) return { ok: false, motivo: 'Tu sesión venció. Volvé a iniciar sesión.' }
    const params = new URLSearchParams({ semana: String(semana), anio: String(anio) })
    const res = await fetch(`/api/didi-correo/pagos?${params}`, { headers: { Authorization: `Bearer ${token}` } })
    const cuerpo = await res.json().catch(() => ({ ok: false })) as {
      ok?: boolean
      motivo?: string
      error?: string
      sinCorreo?: boolean
      correo?: CorreoDidi
      otrosCorreos?: number
      archivo?: string
    }
    if (!cuerpo.ok || !cuerpo.correo || !cuerpo.archivo) {
      return {
        ok: false,
        motivo: cuerpo.motivo || cuerpo.error || `El servidor respondió ${res.status}.`,
        sinCorreo: cuerpo.sinCorreo,
      }
    }
    return {
      ok: true,
      correo: cuerpo.correo,
      otrosCorreos: cuerpo.otrosCorreos || 0,
      archivo: base64ABuffer(cuerpo.archivo),
    }
  } catch {
    return { ok: false, motivo: 'No hubo conexión con el servidor.' }
  }
}
