// src/types/leads.types.ts
// Interface alineada con el esquema real de la tabla `leads` en Supabase
// (todas las columnas en snake_case tras la normalización).

/** Categoría de licencia del lead (selección única desde 2026-11). */
export type CategoriaLicenciaLead = 'B1' | 'D1' | 'Otros'

export interface Lead {
  id: string

  // Identificación / datos personales
  nombre_completo?: string | null
  nombre_completo_2?: string | null
  primer_nombre?: string | null
  apellido?: string | null
  dni?: string | null
  cuit?: string | null
  edad?: number | null
  fecha_de_nacimiento?: string | null
  estado_civil?: string | null
  nacionalidad?: string | null

  // Contacto
  email?: string | null
  phone?: string | null
  whatsapp_number?: string | null
  telefono_secundario?: string | null   // otro número que usa (ej. DiDi). Opcional
  contacto_de_emergencia?: string | null
  datos_de_emergencia?: string | null
  telefono_emergencia?: string | null
  parentesco_emergencia?: string | null
  direccion_emergencia?: string | null
  verificacion_emergencia?: boolean | null

  // Dirección / geolocalización
  direccion?: string | null
  direccion_complementaria?: string | null
  zona?: string | null
  sede?: string | null
  sede_id?: string | null
  sede_vehiculo?: string | null
  /**
   * Ubicacion OFICIAL del lead (regla 2026-10-05). Todo lo que ubica al lead
   * escribe y lee de aca: mapa del modulo Leads, zona restringida,
   * Distribucion Mapa, Programacion, dashboards.
   * Origen del punto en `direccion_geocode_estado`: 'manual' (pin del
   * formulario), 'ok' | 'aproximado' (calculado desde la direccion),
   * 'sin_resultado' (Google no la ubico), null (externo, p. ej. Excel).
   */
  latitud?: number | null
  longitud?: number | null
  /**
   * @deprecated Desde 2026-10-05 no se escriben ni se leen en el modulo Leads;
   * se conservan como respaldo. Programacion y dashboards SQL solo las usan
   * como fallback cuando latitud/longitud estan vacias.
   */
  direccion_latitud?: number | null
  direccion_longitud?: number | null
  direccion_geocode_estado?: string | null
  direccion_geocode_fecha?: string | null
  /**
   * Pais y ciudad del `address_components` de Google, guardados al
   * geocodificar la direccion. El mapa los prefiere sobre el parseo del texto
   * de `direccion`, que falla en la mayoria de los leads (ver
   * sql/leads_pais_ciudad_columns.sql).
   */
  direccion_pais?: string | null
  direccion_ciudad?: string | null
  estado_direccion?: string | null
  clasificacion_domicilio?: string | null
  country?: string | null
  region?: string | null
  city?: string | null
  timezone?: string | null

  // Documentación
  licencia?: string | null
  vencimiento_licencia?: string | null
  rnr?: string | null
  fecha_rnr?: string | null
  dni_archivo?: string | null
  d1?: string | null
  certificado_direccion?: string | null

  // Datos operativos
  turno?: string | null
  /** Estado de la cuenta Cabify: 'Crear cuenta' | 'Pendiente' | 'Confirmada' (ver cuentasApps.ts). */
  cuenta_cabify?: string | null
  /** Estado de la cuenta DiDi, independiente de Cabify. Mismos valores. */
  cuenta_didi?: string | null
  cochera?: string | null
  rueda?: string | null
  monotributo?: string | null
  /** Por qué se permite ingresar sin monotributo (obligatorio si monotributo = No). */
  motivo_sin_monotributo?: string | null
  bcra?: string | null
  /** Consulta automática al BCRA (server-bcra.js, sql/leads_bcra_consulta.sql). */
  bcra_consultado_at?: string | null
  /** Peor situación actual: 0 sin deudas, 1 normal ... 6. */
  bcra_situacion?: number | null
  /** Deuda actual total en pesos. */
  bcra_deuda_total?: number | null
  bcra_cheques?: number | null
  /** Nombre que figura en el BCRA para el CUIT (para cotejar con el lead). */
  bcra_nombre?: string | null
  bcra_resumen?: string | null
  bcra_detalle?: {
    periodo: string | null
    entidades: {
      entidad: string
      situacion: number
      monto: number
      dias_atraso: number | null
      proceso_judicial: boolean
      en_revision: boolean
    }[]
  } | null
  bcra_error?: string | null
  /** CUIT/CUIL con el que se consultó y de dónde salió ('cuit' cargado o 'dni' armado). */
  bcra_cuil?: string | null
  bcra_cuil_origen?: 'cuit' | 'dni' | null
  /** Nivel de alerta según Parámetros > Riesgo BCRA (sql/bcra_umbrales.sql). */
  bcra_nivel?: 'verde' | 'amarillo' | 'rojo' | null
  bcra_nivel_motivo?: string | null
  experiencia_previa?: string | null
  experiencia_manejo?: string | null
  antecedentes_penales?: boolean | null
  disponibilidad?: string | null

  // Datos bancarios / laborales
  cbu?: string | null
  fecha_de_inicio?: string | null
  mail_de_respaldo?: string | null

  // Vehículo
  patente?: string | null
  anio_de_auto?: string | null
  km_de_auto?: string | null
  marca_y_modelo_de_vehiculo?: string | null

  // Proceso / evaluación
  proceso?: string | null
  entrevista_ia?: string | null
  induccion?: string | null
  estado_de_lead?: string | null
  // Marca el momento en que el operador cambió manualmente el estado.
  // Si está seteado, el auto-cálculo de estado en loadLeads NO sobrescribe el valor.
  estado_manual_at?: string | null
  /** Pantalla desde donde se convirtió a conductor ('leads' | 'programacion'). Desde 2026-11-30; antes queda null. */
  convertido_desde?: 'leads' | 'programacion' | null
  fase_de_preguntas?: string | null
  causal_de_cierre?: string | null
  // Categoría al descartar (lista fija en modules/leads/motivoDescarte.ts)
  motivo_descarte?: string | null
  motivo_desinteres?: string | null

  // Asignaciones
  agente_asignado?: string | null
  entrevistador_asignado?: string | null
  especialista_onboarding?: string | null
  administrativo_asignado?: string | null
  dataentry_asignado?: string | null
  agente_logistico_asignado?: string | null
  guia_asignado?: string | null
  asistente_virtual?: string | null
  companero?: string | null

  // Observaciones y documentos
  observaciones?: string | null
  documentos_pendientes?: string | null
  link_facturacion?: string | null
  codigo_referido?: string | null
  /** Llegó referido por un conductor (null = sin dato). */
  referido?: boolean | null
  /** Conductor que lo refirió (obligatorio si referido). */
  embajador_id?: string | null
  ayuda_entrevista?: string | null
  url_folder?: string | null

  // UTM / fuente
  utm_campaign?: string | null
  utm_content?: string | null
  utm_medium?: string | null
  utm_source?: string | null
  utm_term?: string | null
  fuente_de_lead?: string | null
  fuente_pauta?: string | null   // canal de la pauta: Facebook | Instagram | TikTok | Estado — carga Sellium
  id_fuente?: string | null      // link del anuncio (pauta) — carga Sellium

  // Flags
  acepta_oferta?: boolean | null
  cerrado_timeout_wpp?: boolean | null

  // Actividad
  fecha_creacion?: string | null
  fecha_carga?: string | null
  last_seen?: string | null
  last_contacted?: string | null
  last_heard_from?: string | null
  ultima_actividad?: string | null
  user_id?: string | null
  id_lead?: string | null
  tipo?: string | null
  tiempo_de_antiguedad?: string | null

  // Intercom
  id_conversation?: string | null

  // Licencia detallada
  numero_licencia?: string | null
  /** HISTÓRICO: selección múltiple anterior a 2026-11. La actual es categoria_licencia. */
  categorias_licencia?: string[] | null
  categoria_licencia?: CategoriaLicenciaLead | null
  categoria_licencia_otra?: string | null
  fecha_categoria_licencia?: string | null
  fecha_licencia_b1?: string | null
  fecha_licencia_d1?: string | null
  estado_licencia?: string | null
  tipo_licencia?: string | null

  // Hireflix
  resultado_hireflix?: string | null
  resumen_hireflix?: string | null
  id_hireflix?: string | null

  // Verificación de documentos (la escribe el bot de documentos del servidor)
  verificacion_documentos?: VerificacionDocumentos | null

  // Sistema
  created_at: string
  updated_at?: string | null
}

/** Un documento revisado en la carpeta de Drive del lead. */
export interface DocumentoVerificado {
  encontrado: boolean
  /** Hay archivos de este documento que el bot todavía no pudo leer (espera a Gemini o falló) */
  pendiente?: boolean
  observaciones: string[]
}

/**
 * leads.verificacion_documentos: resultado del bot de documentos (scripts/leads-documentos),
 * que lee la carpeta de Sellium Docs del lead. La reemplaza en cada revisión con novedades.
 */
export interface VerificacionDocumentos {
  actualizado: string
  carpeta?: string | null
  documentos: {
    dni: DocumentoVerificado
    licencia: DocumentoVerificado
    antecedentes: DocumentoVerificado
    certificado: DocumentoVerificado
  }
  /** Lo que no es de un documento en particular (archivos que no son ninguno de los 4, etc.) */
  generales?: string[]
  /** Último cambio de estado que hizo el bot (no lo hace si el estado se cambió a mano). */
  estado_auto?: { de: string | null; a: string; fecha: string } | null
}

// Formulario (mismas keys que Lead para evitar mapeos, salvo nombre_completo requerido)
export interface LeadFormData {
  nombre_completo: string
  primer_nombre?: string
  apellido?: string
  email?: string
  phone?: string
  whatsapp_number?: string
  telefono_secundario?: string
  dni?: string
  cuit?: string
  edad?: number
  fecha_de_nacimiento?: string
  estado_civil?: string
  nacionalidad?: string
  proceso?: string
  entrevista_ia?: string
  induccion?: string
  disponibilidad?: string
  estado_de_lead?: string
  motivo_descarte?: string
  direccion?: string
  direccion_complementaria?: string
  zona?: string
  sede?: string
  sede_id?: string
  latitud?: number
  longitud?: number
  estado_direccion?: string
  clasificacion_domicilio?: string
  licencia?: string
  vencimiento_licencia?: string
  numero_licencia?: string
  categorias_licencia?: string[]
  categoria_licencia?: CategoriaLicenciaLead | ''
  categoria_licencia_otra?: string
  fecha_categoria_licencia?: string
  fecha_licencia_b1?: string
  fecha_licencia_d1?: string
  estado_licencia?: string
  tipo_licencia?: string
  rnr?: string
  fecha_rnr?: string
  dni_archivo?: string
  d1?: string
  certificado_direccion?: string
  turno?: string
  cuenta_cabify?: string
  cuenta_didi?: string
  cochera?: string
  rueda?: string
  monotributo?: string
  motivo_sin_monotributo?: string
  bcra?: string
  experiencia_previa?: string
  cbu?: string
  fecha_de_inicio?: string
  mail_de_respaldo?: string
  agente_asignado?: string
  entrevistador_asignado?: string
  datos_de_emergencia?: string
  telefono_emergencia?: string
  parentesco_emergencia?: string
  direccion_emergencia?: string
  verificacion_emergencia?: boolean
  observaciones?: string
  fuente_de_lead?: string
  codigo_referido?: string
  referido?: boolean | null
  embajador_id?: string
  url_folder?: string
}

export interface LeadStats {
  total: number
  aptos: number
  enProceso: number
  descartados: number
  disponibilidadInmediata: number
  exConductores: number
  sinEntrevistar: number
}
