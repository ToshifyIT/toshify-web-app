// src/modules/leads/ingresoBcra.ts
//
// BCRA al pasar un lead a conductor (sql/conductores_ingreso_bcra.sql).
//
// - pedirExcepcionBcra: si el lead está en rojo (Parámetros > Riesgo BCRA), antes de
//   convertir pide aprobar una excepción con el motivo. La llaman las pantallas que
//   convierten (Leads y Programación), porque el diálogo es de la pantalla.
// - registrarIngresoBcra: deja la foto del BCRA con la que entró el conductor y, si hubo,
//   la excepción. La llama convertirLeadAConductor al terminar.

import { supabase } from '../../lib/supabase'
import { Alerta } from '../../components/ui/alertas'
import { formatPlata } from '../../utils/format'
import { showWarning } from '../../utils/toast'
import { situacionBcra } from './bcraSituaciones'

/** Excepción aprobada al convertir un lead en rojo. Quién y cuándo los completa la base. */
export interface ExcepcionBcra {
  motivo: string
}

/** Resultado del pedido: si se sigue con la conversión y, si hizo falta, la excepción. */
export interface ResultadoExcepcionBcra {
  seguir: boolean
  excepcion: ExcepcionBcra | null
}

const COLUMNAS_BCRA =
  'bcra_consultado_at,bcra_situacion,bcra_nivel,bcra_nivel_motivo,bcra_deuda_total,' +
  'bcra_cheques,bcra_cuil,bcra_detalle,bcra_error'

interface BcraLead {
  bcra_consultado_at: string | null
  bcra_situacion: number | null
  bcra_nivel: 'verde' | 'amarillo' | 'rojo' | null
  bcra_nivel_motivo: string | null
  bcra_deuda_total: number | null
  bcra_cheques: number | null
  bcra_cuil: string | null
  bcra_detalle: unknown
  bcra_error: string | null
}

const MOTIVO_MINIMO = 10

/** Lo que dice hoy la base del lead (la lista puede tener un BCRA viejo). */
async function leerBcraLead(leadId: string): Promise<BcraLead | null> {
  const { data, error } = await supabase.from('leads').select(COLUMNAS_BCRA).eq('id', leadId).maybeSingle()
  if (error) {
    console.error('No se pudo leer el BCRA del lead:', error)
    return null
  }
  return (data as BcraLead | null) ?? null
}

function esRojo(b: BcraLead | null): boolean {
  return !!b && !!b.bcra_consultado_at && !b.bcra_error && b.bcra_nivel === 'rojo'
}

function escapar(t: unknown): string {
  return String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * Si es un ingreso (alta, o conductor que no está ACTIVO y se reactiva) y el lead está
 * en rojo, pide la excepción con el motivo. Si no hace falta, sigue sin preguntar.
 * Un conductor que ya estaba activo no es un ingreso: no se pregunta.
 */
export async function pedirExcepcionBcra(
  leadId: string,
  conductorExistente: Record<string, unknown> | null,
): Promise<ResultadoExcepcionBcra> {
  if (conductorExistente && (await estaActivo(conductorExistente))) {
    return { seguir: true, excepcion: null }
  }
  const bcra = await leerBcraLead(leadId)
  if (!esRojo(bcra) || !bcra) return { seguir: true, excepcion: null }

  const sit = bcra.bcra_situacion != null ? situacionBcra(bcra.bcra_situacion) : undefined
  const situacion = bcra.bcra_situacion != null
    ? `${bcra.bcra_situacion}${sit ? ` (${sit.nombre})` : ''}`
    : '-'
  const deuda = bcra.bcra_deuda_total != null ? formatPlata(bcra.bcra_deuda_total) : '-'

  const r = await Alerta.fire({
    icon: 'warning',
    title: 'BCRA en rojo',
    html: `
      <p>Este lead está en rojo en la Central de Deudores del BCRA. Para convertirlo hay que aprobar una excepción.</p>
      <div style="text-align:left; margin-top:12px; font-size:13px;">
        <p style="margin:4px 0;"><strong>Situación:</strong> ${escapar(situacion)}</p>
        <p style="margin:4px 0;"><strong>Deuda informada:</strong> ${escapar(deuda)}</p>
        ${bcra.bcra_nivel_motivo ? `<p style="margin:4px 0;"><strong>Motivo de la alerta:</strong> ${escapar(bcra.bcra_nivel_motivo)}</p>` : ''}
      </div>
      <p style="margin-top:12px; font-size:13px; color:var(--text-secondary);">La aprobación queda registrada a tu nombre, con fecha y hora.</p>
    `,
    input: 'textarea',
    inputLabel: '¿Por qué se aprueba la excepción?',
    inputPlaceholder: 'Ej.: deuda de una tarjeta ya refinanciada, deja depósito de garantía y alquiler adelantado',
    inputValidator: (valor: string) =>
      (valor || '').trim().length < MOTIVO_MINIMO
        ? `Escribí el motivo (al menos ${MOTIVO_MINIMO} caracteres)`
        : null,
    showCancelButton: true,
    confirmButtonText: 'Aprobar excepción',
    cancelButtonText: 'Cancelar',
    confirmButtonColor: '#dc2626',
  })
  if (!r.isConfirmed) return { seguir: false, excepcion: null }
  return { seguir: true, excepcion: { motivo: String(r.value ?? '').trim() } }
}

async function estaActivo(conductor: Record<string, unknown>): Promise<boolean> {
  const { data } = await supabase.from('conductores_estados').select('id').eq('codigo', 'ACTIVO').limit(1)
  const activoId = data?.[0]?.id
  return !!activoId && conductor.estado_id === activoId
}

/**
 * Guarda la foto del BCRA con la que entró el conductor. Devuelve false si no se pudo
 * guardar (el conductor ya quedó creado: quien llama solo avisa).
 */
export async function registrarIngresoBcra(params: {
  conductorId: string
  leadId: string
  sedeId: string | null
  tipo: 'alta' | 'reingreso'
  excepcion: ExcepcionBcra | null
}): Promise<boolean> {
  try {
    const { data: { user } } = await supabase.auth.getUser()
    const bcra = await leerBcraLead(params.leadId)
    const { error } = await supabase.from('conductores_ingreso_bcra').insert({
      conductor_id: params.conductorId,
      lead_id: params.leadId,
      sede_id: params.sedeId,
      tipo: params.tipo,
      bcra_consultado_at: bcra?.bcra_consultado_at ?? null,
      bcra_situacion: bcra?.bcra_situacion ?? null,
      bcra_nivel: bcra?.bcra_nivel ?? null,
      bcra_nivel_motivo: bcra?.bcra_nivel_motivo ?? null,
      bcra_deuda_total: bcra?.bcra_deuda_total ?? null,
      bcra_cheques: bcra?.bcra_cheques ?? null,
      bcra_cuil: bcra?.bcra_cuil ?? null,
      bcra_detalle: bcra?.bcra_detalle ?? null,
      bcra_error: bcra?.bcra_error ?? null,
      excepcion: !!params.excepcion,
      excepcion_motivo: params.excepcion?.motivo ?? null,
      registrado_por: user?.id ?? null,
    })
    if (error) throw error
    return true
  } catch (error) {
    console.error('No se pudo guardar la traza BCRA del ingreso:', error)
    return false
  }
}

/** Aviso cuando el conductor quedó creado pero la traza no se guardó. */
export function avisarTrazaBcra(): void {
  showWarning(
    'Traza BCRA sin guardar',
    'El conductor quedó creado, pero no se guardó la situación BCRA con la que entró. Avisá a sistemas.',
  )
}
