// src/modules/conductores/ConductoresModule.tsx
 
import { GUIAS_ACTIVOS } from '../leads/guias'
import { useState, useEffect, useMemo, useRef } from "react";
import { Eye, Edit2, Trash2, AlertTriangle, Users, UserCheck, UserX, Clock, FolderOpen, FolderPlus, Loader2, History, RefreshCw, ShieldX, MessageSquare, FileText, ChevronDown, Download, MapPin, Check, X, User, IdCard, Phone, Briefcase } from "lucide-react";
import * as XLSX from "xlsx";
import { ActionsMenu } from "../../components/ui/ActionsMenu";

import { HistorialModal } from "../../components/ui/HistorialModal";
import { supabase } from "../../lib/supabase";
import { actualizarEstadoVehiculo } from "../../services/vehiculoEstadoService";
import { usePermissions } from "../../contexts/PermissionsContext";
import { useAuth } from "../../contexts/AuthContext";
import { useSede } from "../../contexts/SedeContext";
import { Alerta } from '../../components/ui/alertas'
import { showError, showSuccess } from '../../utils/toast';
import { createIntercomContact } from "../../services/intercomService";

import type {
  ConductorWithRelations,
  EstadoCivil,
  Nacionalidad,
  LicenciaCategoria,
  ConductorEstado,
  LicenciaEstado,
  LicenciaTipo,
} from "../../types/database.types";
import { type ColumnDef } from "@tanstack/react-table";
import { DataTable } from "../../components/ui/DataTable";
import { LoadingOverlay, Spinner } from '../../components/ui/LoadingOverlay';
import { ComparacionSemana, fechaHaceDias, useFotoSemanaAnterior } from "../../components/ui/ComparacionSemana";
import { ExcelColumnFilter } from "../../components/ui/DataTable/ExcelColumnFilter";
import "./ConductoresModule.css";
import { ConductorWizard } from "./components/ConductorWizard";
import { ReferidoEmbajadorFields } from "./components/ReferidoEmbajadorFields";
import { useConductoresEmbajador } from "../../hooks/useConductoresEmbajador";

import { createConductorDriveFolder } from "../../services/driveService";
import { AddressAutocomplete } from "../../components/ui/AddressAutocomplete";
import { cargarGoogleMaps, ubicacionDesdeCoordenadas } from "../../utils/ubicacionGoogle";
import { registrarHistorialConductor, registrarHistorialVehiculo, registrarHistorialBaja } from "../../services/historialService";
import { insertControlSaldo } from "../../services/controlSaldosService";
import { getEstadoConductorDisplay, getEstadoConductorBadgeStyle, FILTRO_SIN_INTERNOS } from "../../utils/conductorUtils";
import { normalizeDni } from "../../utils/normalizeDocuments";
import { StatsGrid } from '../../components/ui/StatsGrid'
import { EmptyState } from '../../components/ui/EstadosVista'

import { hoyART, sumarDiasISO } from '../../utils/fechaArgentina'
import { formatPlata } from '../../utils/format'
import { PatenteBadge } from '../../components/ui/PatenteBadge'
import { AppBadges } from '../../components/ui/AppBadges'
import { TurnoBadge } from '../../components/ui/TurnoBadge'
import { LicenciaBadge } from '../../components/ui/LicenciaBadge'
import { cargarAppsPagoSemana, etiquetasApps, type AppsPago } from '../../services/appsPagoService'
import { TabsBar, type TabsBarItem } from "../../components/ui/TabsBar";
import { formatFecha } from '../../utils/format'
import { alertasLicencia, CATEGORIAS_LICENCIA_LEAD, clasesDeLicencia, licenciaSiNo } from '../leads/licenciaLead'
import { AlertasLicencia } from '../leads/components/AlertasLicencia'
import { agregarCategoriaAlHistorico, columnasLicenciaConductor, erroresLicenciaConductor } from './licenciaConductor'
import { PARENTESCOS_EMERGENCIA, erroresEmergenciaConductor } from '../leads/contactoEmergencia'
// Umbral configurable: días para considerar una licencia "por vencer"
const DIAS_LICENCIA_POR_VENCER = 10;

// ─── Exportación a Excel ──────────────────────────────────────────────────────
// La grilla mantiene en memoria solo un subconjunto de columnas (ver loadAllData),
// así que los campos del modal de detalle se traen al exportar con una consulta
// por IDs (`?id=in.(...)`, que viaja en la URL con ~37 chars por UUID).
//
// El proxy delante de Supabase corta la request cuando la URL supera ~8 KB, y lo
// hace sin cabeceras CORS, por lo que el navegador solo reporta un opaco
// "TypeError: Failed to fetch". Medido contra el entorno real: 200 IDs (7.833
// chars) responde 200 OK y 250 IDs (9.683 chars) ya falla. Se usa 100 (~4.1 KB)
// para quedar con margen ante cambios en el select o en la config del proxy.
const EXPORT_CHUNK_IDS = 100;

// Fecha 'YYYY-MM-DD' (o timestamp) de la DB al formato que muestra la UI.
// El mediodía evita el corrimiento de un día por zona horaria.
function formatFechaExport(valor?: string | null): string {
  if (!valor) return "";
  const txt = formatFecha(String(valor).substring(0, 10));
  return txt === "-" ? "" : txt;
}

// Mismas etiquetas que muestra el badge de la columna Turno: si hay asignación
// activa manda el turno de la asignación; si no, la preferencia del conductor.
/** Grupo de la categoría de licencia para filtrar y ordenar la columna Licencia. */
function grupoLicencia(categoria?: string | null): string {
  return categoria === 'B1' || categoria === 'D1' || categoria === 'Otros' ? categoria : 'Sin dato';
}

function formatTurnoExport(preferencia?: string | null, turnoAsignacion?: string | null): string {
  if (turnoAsignacion) {
    const t = turnoAsignacion.toLowerCase();
    if (t === "diurno") return "Diurno";
    if (t === "nocturno") return "Nocturno";
    if (t === "todo_dia") return "A Cargo";
    return turnoAsignacion;
  }
  if (!preferencia || preferencia === "SIN_PREFERENCIA") return "Sin Pref.";
  if (preferencia === "DIURNO") return "Diurno";
  if (preferencia === "NOCTURNO") return "Nocturno";
  if (preferencia === "A_CARGO") return "A Cargo";
  return preferencia;
}

// ===== Compañero de turno =====
// Un vehículo POR TURNO lo comparten dos conductores (diurno + nocturno): el
// compañero es el que cubre el turno complementario de la MISMA asignación.
// Un vehículo A CARGO (horario 'todo_dia') lo cubre un solo conductor por
// diseño, así que ahí la pregunta no aplica.
//
// Misma regla que derivarCompanero() en distribucionMapaV2Service.ts, que
// alimenta el filtro "Sin compañero" del mapa v2. Si cambia una, cambia la otra.
type EstadoCompanero = 'si' | 'no' | 'na';

const AC_ESTADOS_ACTIVOS = ['asignado', 'activo'];
const ASIG_ESTADOS_ACTIVOS = ['activo', 'activa'];

/**
 * Mapa conductor_id -> estado de compañero, a partir de las filas de
 * asignaciones_conductores ya traídas para la grilla.
 *
 * Requiere que la query incluya `asignacion_id`: la ocupación del turno
 * complementario se resuelve agrupando por asignación, no por conductor.
 */
function construirMapaCompanero(
  filas: any[] | null | undefined,
  sedeActualId?: string | null,
): Map<string, EstadoCompanero> {
  const resultado = new Map<string, EstadoCompanero>();
  if (!filas || filas.length === 0) return resultado;

  // asignacion_id -> qué turnos están cubiertos por un conductor activo
  const ocupacion = new Map<string, { diurno: boolean; nocturno: boolean }>();
  const validas: Array<{
    conductorId: string;
    asignacionId: string;
    horarioAsignacion: string | null;
    horarioConductor: string | null;
  }> = [];

  for (const fila of filas) {
    const a = fila?.asignaciones;
    if (!a || !ASIG_ESTADOS_ACTIVOS.includes(a.estado)) continue;
    if (!AC_ESTADOS_ACTIVOS.includes(fila.estado)) continue;
    if (sedeActualId && a.sede_id !== sedeActualId) continue;
    if (!a.vehiculos) continue; // sin vehículo no hay turno que compartir

    const asignacionId = (a.id || fila.asignacion_id) as string | undefined;
    if (!asignacionId) continue;

    const horarioConductor = (fila.horario || '').toLowerCase() || null;

    const slot = ocupacion.get(asignacionId) || { diurno: false, nocturno: false };
    if (horarioConductor === 'diurno') slot.diurno = true;
    if (horarioConductor === 'nocturno') slot.nocturno = true;
    ocupacion.set(asignacionId, slot);

    validas.push({
      conductorId: fila.conductor_id,
      asignacionId,
      horarioAsignacion: (a.horario_asignacion || '').toLowerCase() || null,
      horarioConductor,
    });
  }

  for (const v of validas) {
    // A cargo: un solo conductor cubre el vehículo entero.
    if (v.horarioAsignacion === 'todo_dia') {
      resultado.set(v.conductorId, 'na');
      continue;
    }
    // Turno indefinido: no se puede saber cuál es el complementario.
    if (v.horarioConductor !== 'diurno' && v.horarioConductor !== 'nocturno') {
      resultado.set(v.conductorId, 'na');
      continue;
    }
    const slot = ocupacion.get(v.asignacionId);
    const complementarioOcupado =
      v.horarioConductor === 'diurno' ? !!slot?.nocturno : !!slot?.diurno;
    resultado.set(v.conductorId, complementarioOcupado ? 'si' : 'no');
  }

  return resultado;
}

// Calcula semana ISO 8601 a partir de un Date.
function getISOWeekParts(date: Date): { semana: number; anio: number } {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNumber = Math.ceil(((+d - +yearStart) / 86400000 + 1) / 7);
  return { semana: weekNumber, anio: d.getUTCFullYear() };
}

/**
 * Cuenta cuotas fraccionadas pendientes para mostrar impacto antes de la baja.
 */
async function previewImpactoBaja(conductorId: string): Promise<{
  cobrosCount: number;
  cobrosMonto: number;
  penalidadesCount: number;
  penalidadesMonto: number;
}> {
  const { data: cobros } = await (supabase.from('cobros_fraccionados') as any)
    .select('monto_cuota')
    .eq('conductor_id', conductorId)
    .eq('estado', 'pendiente');

  const cobrosArr = (cobros || []) as Array<{ monto_cuota: number }>;
  const cobrosCount = cobrosArr.length;
  const cobrosMonto = cobrosArr.reduce((s, c) => s + (Number(c.monto_cuota) || 0), 0);

  // penalidades_cuotas via JOIN: necesitamos primero los penalidad_id del conductor
  const { data: penalidades } = await (supabase.from('penalidades') as any)
    .select('id')
    .eq('conductor_id', conductorId);
  const penIds = ((penalidades || []) as Array<{ id: string }>).map((p) => p.id);

  let penalidadesCount = 0;
  let penalidadesMonto = 0;
  if (penIds.length > 0) {
    const { data: cuotas } = await (supabase.from('penalidades_cuotas') as any)
      .select('monto_cuota')
      .eq('estado', 'pendiente')
      .in('penalidad_id', penIds);
    const cuotasArr = (cuotas || []) as Array<{ monto_cuota: number }>;
    penalidadesCount = cuotasArr.length;
    penalidadesMonto = cuotasArr.reduce((s, c) => s + (Number(c.monto_cuota) || 0), 0);
  }

  return { cobrosCount, cobrosMonto, penalidadesCount, penalidadesMonto };
}

/**
 * Cancela cuotas fraccionadas pendientes al dar de baja al conductor.
 *
 * Marca cuotas pendientes (cobros_fraccionados + penalidades_cuotas) como
 * estado='cancelada_por_baja' y reingresa la suma TOTAL al saldo del conductor:
 * sin distinción de tipo, todo lo pendiente queda como deuda en el saldo
 * porque al darse de baja ya no habrá más facturación que las descuente.
 */
async function cancelarFraccionamientosPorBaja(
  conductorId: string,
  userName: string
): Promise<void> {
  const ahora = new Date();
  const { semana, anio } = getISOWeekParts(ahora);

  // 1) Cobros fraccionados pendientes (saldos)
  const { data: cobrosPendientes } = await (supabase.from('cobros_fraccionados') as any)
    .select('id, monto_cuota')
    .eq('conductor_id', conductorId)
    .eq('estado', 'pendiente');
  const cobros = (cobrosPendientes || []) as Array<{ id: string; monto_cuota: number }>;
  const cobrosTotal = cobros.reduce((s, c) => s + (Number(c.monto_cuota) || 0), 0);

  if (cobros.length > 0) {
    const { error: errCobros } = await (supabase.from('cobros_fraccionados') as any)
      .update({ estado: 'cancelada_por_baja', updated_at: ahora.toISOString() })
      .in('id', cobros.map((c) => c.id));
    if (errCobros) throw errCobros;
  }

  // 2) Penalidades_cuotas pendientes (multas)
  const { data: penalidades } = await (supabase.from('penalidades') as any)
    .select('id')
    .eq('conductor_id', conductorId);
  const penIds = ((penalidades || []) as Array<{ id: string }>).map((p) => p.id);

  let penTotal = 0;
  let penCount = 0;
  if (penIds.length > 0) {
    const { data: cuotasPen } = await (supabase.from('penalidades_cuotas') as any)
      .select('id, monto_cuota')
      .eq('estado', 'pendiente')
      .in('penalidad_id', penIds);
    const cuotasArr = (cuotasPen || []) as Array<{ id: string; monto_cuota: number }>;
    penCount = cuotasArr.length;
    penTotal = cuotasArr.reduce((s, c) => s + (Number(c.monto_cuota) || 0), 0);

    if (cuotasArr.length > 0) {
      const { error: errPen } = await (supabase.from('penalidades_cuotas') as any)
        .update({ estado: 'cancelada_por_baja' })
        .in('id', cuotasArr.map((c) => c.id));
      if (errPen) throw errPen;
    }
  }

  // 3) Reingresar TODO al saldo del conductor (cobros + penalidades)
  const totalAReingresar = cobrosTotal + penTotal;
  const totalCount = cobros.length + penCount;

  if (totalAReingresar > 0) {
    const { data: saldoExistente } = await (supabase.from('saldos_conductores') as any)
      .select('id, saldo_actual')
      .eq('conductor_id', conductorId)
      .maybeSingle();

    if (saldoExistente) {
      const nuevoSaldo = (Number(saldoExistente.saldo_actual) || 0) - totalAReingresar;
      const { error: errSaldo } = await (supabase.from('saldos_conductores') as any)
        .update({
          saldo_actual: nuevoSaldo,
          ultima_actualizacion: ahora.toISOString(),
        })
        .eq('id', saldoExistente.id);
      if (errSaldo) throw errSaldo;

      await insertControlSaldo({
        conductorId,
        semana,
        anio,
        tipoMovimiento: 'cancelacion_fraccionado_baja',
        montoMovimiento: totalAReingresar,
        saldoPendiente: nuevoSaldo,
        referencia: `Cancelación por baja: ${totalCount} cuota(s) fraccionada(s) (saldos + multas) reingresadas al saldo`,
        userName,
      });
    }
  }
}





/** Guías que se ofrecen al editar: los activos (Manuel y Marina ya no están). */
const GUIAS_CONDUCTOR: readonly string[] = GUIAS_ACTIVOS

/**
 * Guía de cada conductor (conductores.guia, sql/conductores_guia.sql). Consulta aparte y
 * tolerante: si la columna todavía no existe, el listado carga igual (sin guía).
 */
async function cargarGuiasConductores(): Promise<Map<string, string>> {
  const mapa = new Map<string, string>()
  try {
    for (let desde = 0; desde < 50000; desde += 1000) {
      const { data, error } = await (supabase.from('conductores') as any)
        .select('id, guia')
        .not('guia', 'is', null)
        .range(desde, desde + 999)
      if (error) break
      for (const f of (data || []) as { id: string; guia: string | null }[]) if (f.guia) mapa.set(f.id, f.guia)
      if (!data || data.length < 1000) break
    }
  } catch {
    // sin columna guia: se sigue sin el dato
  }
  return mapa
}

export function ConductoresModule() {
  const { sedeActualId, aplicarFiltroSede, sedeUsuario } = useSede()
  const [conductores, setConductores] = useState<ConductorWithRelations[]>([]);
  const [loading, setLoading] = useState(true);
  // App con la que trabaja cada conductor (Cabify / DiDi) en la semana actual. Misma regla
  // que Facturación y el Panel (appsPagoService). Solo visual: si falla, queda vacío.
  const [appsPorConductor, setAppsPorConductor] = useState<Map<string, AppsPago>>(new Map());
  useEffect(() => {
    let activo = true;
    const hoy = hoyART();
    const dia = new Date(`${hoy}T12:00:00Z`).getUTCDay();
    const lunes = sumarDiasISO(hoy, -((dia + 6) % 7));
    // Si la semana pasada no pagó por ninguna app, la última conocida (en gris)
    cargarAppsPagoSemana(lunes, undefined, { ultimaConocida: true })
      .then(r => { if (activo) setAppsPorConductor(r); })
      .catch(err => console.error('Error cargando app de los conductores:', err));
    return () => { activo = false; };
  }, []);
  const [error, setError] = useState("");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [syncMenuOpen, setSyncMenuOpen] = useState(false);
  const syncMenuRef = useRef<HTMLDivElement>(null);

  // Cerrar el dropdown de Sincronizar al hacer click afuera
  useEffect(() => {
    if (!syncMenuOpen) return;
    const handler = (e: MouseEvent) => {
      if (syncMenuRef.current && !syncMenuRef.current.contains(e.target as Node)) {
        setSyncMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [syncMenuOpen]);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [selectedConductor, setSelectedConductor] =
    useState<ConductorWithRelations | null>(null);
  const [sedes, setSedes] = useState<{id: string; nombre: string}[]>([]);

  // Stats ahora se calculan con useMemo desde los datos cargados (calculatedStats)

  // Removed TanStack Table states - now handled by DataTable component

  // Catalog states
  const [estadosCiviles, setEstadosCiviles] = useState<EstadoCivil[]>([]);
  const [nacionalidades, setNacionalidades] = useState<Nacionalidad[]>([]);
  const [categoriasLicencia, setCategoriasLicencia] = useState<
    LicenciaCategoria[]
  >([]);
  const [estadosConductor, setEstadosConductor] = useState<ConductorEstado[]>(
    [],
  );
  const [estadosLicencia, setEstadosLicencia] = useState<LicenciaEstado[]>([]);
  const [tiposLicencia, setTiposLicencia] = useState<LicenciaTipo[]>([]);

  // Column filter states - Multiselect tipo Excel
  const [nombreFilter, setNombreFilter] = useState<string[]>([]);
  const [dniFilter, setDniFilter] = useState<string[]>([]);
  const [cbuFilter, setCbuFilter] = useState<string[]>([]);
  const [estadoFilter, setEstadoFilter] = useState<string[]>([]);

  // Impacto al dar de baja: cuotas pendientes que se cancelan + sus detalles
  type DetalleCuotaImpacto = {
    tipo: 'cobro' | 'penalidad';
    numero_cuota: number;
    monto_cuota: number;
    semana: number;
    anio: number;
    descripcion?: string | null;
  };
  type ImpactoBajaUI = {
    cobrosCount: number;
    cobrosMonto: number;
    penalidadesCount: number;
    penalidadesMonto: number;
    detalles: DetalleCuotaImpacto[];
  };
  const [impactoBajaUI, setImpactoBajaUI] = useState<ImpactoBajaUI | null>(null);
  const [loadingImpacto, setLoadingImpacto] = useState(false);
  const [showImpactoModal, setShowImpactoModal] = useState(false);
  const [turnoFilter, setTurnoFilter] = useState<string[]>([]);
  const [categoriaFilter, setCategoriaFilter] = useState<string[]>([]);
  /** Filtro de la columna Licencia: categoría actual B1 / D1 / Otros / Sin dato. */
  const [licenciaCatFilter, setLicenciaCatFilter] = useState<string[]>([]);
  const [asignacionFilter, setAsignacionFilter] = useState<string[]>([]);
  const [companeroFilter, setCompaneroFilter] = useState<string[]>([]);
  const [vencimientoFilter, setVencimientoFilter] = useState<string[]>([]);
  const [telefonoFilter, setTelefonoFilter] = useState<string[]>([]);
  const [guiaFilter, setGuiaFilter] = useState<string[]>([]);
  const [licenciaVencerFilter] = useState(false);
  const [openColumnFilter, setOpenColumnFilter] = useState<string | null>(null);
  const [activeStatCard, setActiveStatCard] = useState<string | null>(null);

  // Filtros separados para stat cards (no interfieren con filtros de columna)
  const [statCardEstadoFilter, setStatCardEstadoFilter] = useState<string[]>([]);
  const [statCardAsignacionFilter, setStatCardAsignacionFilter] = useState<string[]>([]);
  const [statCardLicenciaFilter, setStatCardLicenciaFilter] = useState(false);
  const [statCardLicenciaVencidaFilter, setStatCardLicenciaVencidaFilter] = useState(false);

  // Filas que el DataTable reporta después de aplicar SUS filtros internos
  // (buscador global). Es null hasta el primer aviso; ahí el export cae a
  // filteredConductores, que ya tiene los filtros de columna y de stat card.
  const [conductoresVisibles, setConductoresVisibles] = useState<ConductorWithRelations[] | null>(null);
  const [exportando, setExportando] = useState(false);

  // Estados para modal de confirmación de baja
  const [showBajaConfirmModal, setShowBajaConfirmModal] = useState(false);
  const [affectedAssignments, setAffectedAssignments] = useState<any[]>([]);
  const [pendingBajaUpdate, setPendingBajaUpdate] = useState(false);
  const [asignacionesFinalizadas, setAsignacionesFinalizadas] = useState(false);

  const [historialConductor, setHistorialConductor] = useState<{ id: string; nombre: string } | null>(null);

  const { canCreateInMenu, canEditInMenu, canDeleteInMenu, isAdmin, getRoleName } = usePermissions();
  const { profile } = useAuth();
  const editaCapitan = puedeEditarCapitan(getRoleName());

  // Permisos específicos para el menú de conductores
  const canCreate = canCreateInMenu("conductores");
  const canUpdate = canEditInMenu("conductores");
  const canDelete = canDeleteInMenu("conductores");

  const [formData, setFormData] = useState({
    nombres: "",
    apellidos: "",
    numero_dni: "",
    numero_cuit: "",
    cbu: "",
    monotributo: false,
    motivo_sin_monotributo: "",
    numero_licencia: "",
    licencia_categorias_ids: [] as string[], // HISTÓRICO (conductores_licencias_categorias): ya no se edita
    licencia_vencimiento: "",
    licencia_estado_id: "",
    licencia_tipo_id: "",
    tiene_licencia: "",
    categoria_licencia: "",
    categoria_licencia_otra: "",
    fecha_categoria_licencia: "",
    fecha_licencia_b1: "",
    fecha_licencia_d1: "",
    telefono_contacto: "",
    telefono_secundario: undefined as string | undefined,
    correo_personal: undefined as string | undefined,
    guia: undefined as string | undefined,
    email: "",
    direccion: "",
    direccion_lat: null as number | null,
    direccion_lng: null as number | null,
    direccion_pais: null as string | null,
    direccion_ciudad: null as string | null,
    zona: "",
    fecha_nacimiento: "",
    estado_civil_id: "",
    nacionalidad_id: "",
    contacto_emergencia: "",
    telefono_emergencia: "",
    parentesco_emergencia: "",
    direccion_emergencia: "",
    experiencia_previa: "",
    antecedentes_penales: false,
    cochera_propia: false,
    referido: null as boolean | null,
    embajador_id: "",
    fecha_contratacion: "",
    fecha_reincorpoaracion: "",
    fecha_terminacion: "",
    motivo_baja: "",
    estado_id: "",
    preferencia_turno: "SIN_PREFERENCIA",
    url_documentacion: "",
    numero_ibutton: "",
    id_conversation: "",
    intercom_id: "",
    sede_id: "",
  });

  // ✅ OPTIMIZADO: Carga inicial unificada en paralelo (recarga al cambiar sede)
  useEffect(() => {
    loadAllData();
  }, [sedeActualId]);

  // Abrir detalle si viene ?id=xxx en la URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const idParam = params.get('id');
    if (idParam && !loading) {
      loadConductorDetails(idParam).then((fullDetails) => {
        if (fullDetails) {
          setSelectedConductor(fullDetails as any);
          setShowDetailsModal(true);
          // Limpiar el param de la URL sin recargar
          window.history.replaceState({}, '', window.location.pathname);
        }
      });
    }
  }, [loading]);

  // Cargar sedes para selector en wizard
  useEffect(() => {
    supabase.from('sedes').select('id, nombre').order('nombre')
      .then(({ data }) => {
        if (data) setSedes(data);
      });
  }, []);

  // Cerrar dropdown de filtro al hacer click fuera
  useEffect(() => {
    const handleClickOutside = () => {
      if (openColumnFilter) {
        setOpenColumnFilter(null);
      }
    };
    document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, [openColumnFilter]);

  // Calcular impacto al elegir Baja: cuántas cuotas se cancelarán y sus montos.
  // Solo corre cuando estamos editando un conductor existente que pasa de !BAJA a BAJA.
  useEffect(() => {
    let cancelado = false;

    async function calcular() {
      if (!showEditModal || !selectedConductor) {
        setImpactoBajaUI(null);
        return;
      }
      const estadoSeleccionado = estadosConductor.find((e: any) => e.id === formData.estado_id);
      const esBajaSeleccionada = estadoSeleccionado?.codigo?.toUpperCase() === 'BAJA';
      const yaEraBaja = (estadosConductor.find((e: any) => e.id === selectedConductor.estado_id)?.codigo?.toUpperCase() === 'BAJA');
      if (!esBajaSeleccionada || yaEraBaja) {
        setImpactoBajaUI(null);
        return;
      }
      setLoadingImpacto(true);
      try {
        const detalles: DetalleCuotaImpacto[] = [];

        const { data: cobros } = await (supabase.from('cobros_fraccionados') as any)
          .select('numero_cuota, monto_cuota, semana, anio, descripcion')
          .eq('conductor_id', selectedConductor.id)
          .eq('estado', 'pendiente')
          .order('numero_cuota', { ascending: true });
        const cobrosArr = (cobros || []) as Array<{ numero_cuota: number; monto_cuota: number; semana: number; anio: number; descripcion: string | null }>;
        for (const c of cobrosArr) {
          detalles.push({
            tipo: 'cobro',
            numero_cuota: c.numero_cuota,
            monto_cuota: Number(c.monto_cuota) || 0,
            semana: c.semana,
            anio: c.anio,
            descripcion: c.descripcion,
          });
        }
        const cobrosCount = cobrosArr.length;
        const cobrosMonto = cobrosArr.reduce((s, c) => s + (Number(c.monto_cuota) || 0), 0);

        const { data: penalidades } = await (supabase.from('penalidades') as any)
          .select('id, detalle, observaciones')
          .eq('conductor_id', selectedConductor.id);
        const penArr = (penalidades || []) as Array<{ id: string; detalle: string | null; observaciones: string | null }>;
        const penIds = penArr.map((p) => p.id);
        const penInfoMap = new Map(penArr.map((p) => [p.id, p.detalle || p.observaciones || null] as const));

        let penalidadesCount = 0;
        let penalidadesMonto = 0;
        if (penIds.length > 0) {
          const { data: cuotasPen } = await (supabase.from('penalidades_cuotas') as any)
            .select('penalidad_id, numero_cuota, monto_cuota, semana, anio')
            .eq('estado', 'pendiente')
            .in('penalidad_id', penIds);
          const cuotasArr = (cuotasPen || []) as Array<{ penalidad_id: string; numero_cuota: number; monto_cuota: number; semana: number; anio: number }>;
          penalidadesCount = cuotasArr.length;
          penalidadesMonto = cuotasArr.reduce((s, c) => s + (Number(c.monto_cuota) || 0), 0);
          for (const c of cuotasArr) {
            detalles.push({
              tipo: 'penalidad',
              numero_cuota: c.numero_cuota,
              monto_cuota: Number(c.monto_cuota) || 0,
              semana: c.semana,
              anio: c.anio,
              descripcion: penInfoMap.get(c.penalidad_id) || null,
            });
          }
        }

        if (!cancelado) {
          setImpactoBajaUI({
            cobrosCount,
            cobrosMonto,
            penalidadesCount,
            penalidadesMonto,
            detalles,
          });
        }
      } catch {
        if (!cancelado) setImpactoBajaUI(null);
      } finally {
        if (!cancelado) setLoadingImpacto(false);
      }
    }

    calcular();
    return () => { cancelado = true; };
  }, [formData.estado_id, showEditModal, selectedConductor, estadosConductor]);

  // Helper para obtener inicio y fin de la semana actual + semana anterior (para bajas)
  const getWeekRange = (includeLastWeek = false) => {
    const now = new Date();
    const dayOfWeek = now.getDay(); // 0=domingo, 1=lunes...
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    
    const monday = new Date(now);
    monday.setDate(now.getDate() + diffToMonday);
    monday.setHours(0, 0, 0, 0);
    
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    sunday.setHours(23, 59, 59, 999);
    
    // Si incluye semana anterior, retroceder 7 días el inicio
    const inicio = includeLastWeek ? new Date(monday.getTime() - 7 * 24 * 60 * 60 * 1000) : monday;
    
    return { inicio, fin: sunday };
  };

  // Conductores manejando hace 7 días (foto diaria del Dashboard KPI's), para la
  // flecha de "Activos con Auto". Sin dato, la tarjeta se muestra sin flecha.
  const [activosConAutoAnterior, setActivosConAutoAnterior] = useState<number | null>(null);
  useEffect(() => {
    let activo = true;
    (async () => {
      try {
        const { data, error } = await aplicarFiltroSede((supabase.from('kpi_diario' as any) as any)
          .select('cd')
          .eq('fecha', fechaHaceDias(7)));
        if (error) throw error;
        const filas = ((data || []) as { cd: number | null }[]).filter(f => f.cd !== null);
        if (activo) setActivosConAutoAnterior(filas.length ? filas.reduce((t, f) => t + (Number(f.cd) || 0), 0) : null);
      } catch {
        if (activo) setActivosConAutoAnterior(null);
      }
    })();
    return () => { activo = false; };
  }, [sedeActualId, aplicarFiltroSede]);

  // ✅ OPTIMIZADO: Calcular stats desde datos ya cargados (evita queries extra)
  const calculatedStats = useMemo(() => {
    const hoyStr = hoyART();
    const enXDiasStr = sumarDiasISO(hoyStr, DIAS_LICENCIA_POR_VENCER);
    
    // Rango de la semana actual + semana anterior (para bajas)
    const { inicio: inicioSemana, fin: finSemana } = getWeekRange(true);

    // Calcular todo en UNA SOLA PASADA
    let totalConductores = 0;
    let conductoresActivos = 0;
    let conductoresBajaSemana = 0; // Bajas de la semana actual
    let conductoresBajaAnterior = 0; // Mismo tramo, una semana antes (para la flecha)
    const inicioAnterior = new Date(inicioSemana.getTime() - 7 * 24 * 60 * 60 * 1000);
    const finAnterior = new Date(Math.min(finSemana.getTime(), Date.now()) - 7 * 24 * 60 * 60 * 1000);
    let conductoresAsignados = 0;
    let licenciasPorVencer = 0;
    let licenciasVencidas = 0;

    for (const c of conductores) {
      totalConductores++;

      const estadoCodigo = (c as any).conductores_estados?.codigo?.toLowerCase();

      if (estadoCodigo === 'activo') {
        conductoresActivos++;
      } else if (estadoCodigo === 'baja') {
        // Contar solo si tiene fecha_terminacion en la semana actual
        if (c.fecha_terminacion) {
          const fechaBaja = new Date(c.fecha_terminacion + 'T12:00:00');
          if (fechaBaja >= inicioSemana && fechaBaja <= finSemana) {
            conductoresBajaSemana++;
          }
          if (fechaBaja >= inicioAnterior && fechaBaja <= finAnterior) {
            conductoresBajaAnterior++;
          }
        }
      }

      // Verificar si tiene vehículo asignado
      if ((c as any).vehiculo_asignado) {
        conductoresAsignados++;
      }

      // Licencias: solo conductores ACTIVOS CON VEHÍCULO ASIGNADO. A los activos en
      // espera (sin auto) no se les pide renovar documentos porque no están manejando.
      const vencimiento = c.licencia_vencimiento;
      const tieneAsignacion = !!(c as any).vehiculo_asignado;
      if (estadoCodigo === 'activo' && tieneAsignacion && vencimiento) {
        // Vencidas: fecha < hoy
        if (vencimiento < hoyStr) {
          licenciasVencidas++;
        }
        // Por vencer: entre hoy y N días
        if (vencimiento >= hoyStr && vencimiento <= enXDiasStr) {
          licenciasPorVencer++;
        }
      }
    }

    const conductoresDisponibles = Math.max(0, conductoresActivos - conductoresAsignados);

    return {
      totalConductores,
      conductoresActivos,
      conductoresDisponibles,
      conductoresAsignados,
      conductoresBaja: conductoresBajaSemana,
      conductoresBajaAnterior,
      licenciasPorVencer,
      licenciasVencidas,
    };
  }, [conductores]);

  // Foto diaria de las tarjetas (traza) y la de hace 7 días para las flechas
  const fotoAnterior = useFotoSemanaAnterior('conductores', {
    activos_con_auto: calculatedStats.conductoresAsignados,
    en_espera: calculatedStats.conductoresDisponibles,
    bajas: calculatedStats.conductoresBaja,
    lic_por_vencer: calculatedStats.licenciasPorVencer,
    lic_vencidas: calculatedStats.licenciasVencidas,
  }, !loading && conductores.length > 0);

  // Helper para manejar clicks en stat cards
  // IMPORTANTE: Usar filtros separados para stat cards, NO los mismos que los filtros de columna
  const handleStatCardClick = (cardType: string) => {
    // Si se hace click en la misma card activa, solo desactivar el filtro de stat card
    if (activeStatCard === cardType) {
      setActiveStatCard(null);
      // Solo limpiar los filtros de stat card, NO los filtros de columna
      setStatCardEstadoFilter([]);
      setStatCardAsignacionFilter([]);
      setStatCardLicenciaFilter(false);
      return;
    }

    // Limpiar los filtros de stat card anteriores antes de aplicar el nuevo
    setStatCardEstadoFilter([]);
    setStatCardAsignacionFilter([]);
    setStatCardLicenciaFilter(false);
    setStatCardLicenciaVencidaFilter(false);

    // Aplicar filtro según el tipo de card (usando filtros de stat card)
    setActiveStatCard(cardType);
    switch (cardType) {
      case 'total':
        // No aplicar filtro, mostrar todos
        setActiveStatCard(null);
        break;
      case 'activos':
        setStatCardEstadoFilter(['ACTIVO']);
        break;
      case 'disponibles':
        setStatCardAsignacionFilter(['disponible']);
        break;
      case 'asignados':
        setStatCardAsignacionFilter(['asignado']);
        break;
      case 'baja':
        setStatCardEstadoFilter(['BAJA']);
        // NO filtrar por semana automáticamente, mostrar todas las bajas
        break;
      case 'licencias':
        setStatCardLicenciaFilter(true);
        break;
      case 'licenciasVencidas':
        setStatCardLicenciaVencidaFilter(true);
        break;
    }
  };

  // Generar filtros externos para mostrar en la barra de filtros del DataTable
  const externalFilters = useMemo(() => {
    const filters: Array<{ id: string; label: string; onClear: () => void }> = [];

    // Stat card filter
    if (activeStatCard) {
      const labels: Record<string, string> = {
        total: 'Total',
        activos: 'Activos',
        disponibles: 'Disponibles',
        asignados: 'Asignados',
        baja: 'De Baja',
        licencias: 'Licencias por Vencer',
        licenciasVencidas: 'Licencias Vencidas'
      };
      filters.push({
        id: activeStatCard,
        label: labels[activeStatCard] || activeStatCard,
        onClear: () => {
          setActiveStatCard(null);
          setStatCardEstadoFilter([]);
          setStatCardAsignacionFilter([]);
          setStatCardLicenciaFilter(false);
          setStatCardLicenciaVencidaFilter(false);
        }
      });
    }

    // Column filters
    if (nombreFilter.length > 0) {
      filters.push({
        id: 'nombre',
        label: `Nombre: ${nombreFilter.length === 1 ? nombreFilter[0] : `${nombreFilter.length} seleccionados`}`,
        onClear: () => setNombreFilter([])
      });
    }
    if (dniFilter.length > 0) {
      filters.push({
        id: 'dni',
        label: `DNI: ${dniFilter.length === 1 ? dniFilter[0] : `${dniFilter.length} seleccionados`}`,
        onClear: () => setDniFilter([])
      });
    }
    if (cbuFilter.length > 0) {
      filters.push({
        id: 'cuil',
        label: `CUIT: ${cbuFilter.length === 1 ? cbuFilter[0] : `${cbuFilter.length} seleccionados`}`,
        onClear: () => setCbuFilter([])
      });
    }
    if (turnoFilter.length > 0) {
      filters.push({
        id: 'turno',
        label: `Turno: ${turnoFilter.join(', ')}`,
        onClear: () => setTurnoFilter([])
      });
    }
    if (estadoFilter.length > 0) {
      filters.push({
        id: 'estado',
        label: `Estado: ${estadoFilter.length === 1 ? estadoFilter[0] : `${estadoFilter.length} seleccionados`}`,
        onClear: () => setEstadoFilter([])
      });
    }
    if (categoriaFilter.length > 0) {
      filters.push({
        id: 'categoria',
        label: `Categoría: ${categoriaFilter.length === 1 ? categoriaFilter[0] : `${categoriaFilter.length} seleccionados`}`,
        onClear: () => setCategoriaFilter([])
      });
    }
    if (licenciaCatFilter.length > 0) {
      filters.push({
        id: 'licencia_categoria',
        label: `Licencia: ${licenciaCatFilter.join(', ')}`,
        onClear: () => setLicenciaCatFilter([])
      });
    }
    if (asignacionFilter.length > 0) {
      filters.push({
        id: 'asignacion',
        label: `Asignación: ${asignacionFilter.length === 1 ? asignacionFilter[0] : `${asignacionFilter.length} seleccionados`}`,
        onClear: () => setAsignacionFilter([])
      });
    }
    if (companeroFilter.length > 0) {
      const etiquetas: Record<string, string> = { si: 'Sí', no: 'No', na: 'N/A' };
      filters.push({
        id: 'companero',
        label: `Compañero: ${companeroFilter.map(v => etiquetas[v] || v).join(', ')}`,
        onClear: () => setCompaneroFilter([])
      });
    }
    if (vencimientoFilter.length > 0) {
      filters.push({
        id: 'vencimiento',
        label: `Vencimiento: ${vencimientoFilter.length === 1 ? vencimientoFilter[0] : `${vencimientoFilter.length} seleccionados`}`,
        onClear: () => setVencimientoFilter([])
      });
    }
    if (telefonoFilter.length > 0) {
      filters.push({
        id: 'telefono',
        label: `Teléfono: ${telefonoFilter.length === 1 ? telefonoFilter[0] : `${telefonoFilter.length} seleccionados`}`,
        onClear: () => setTelefonoFilter([])
      });
    }
    if (guiaFilter.length > 0) {
      filters.push({
        id: 'guia',
        label: `Capitán: ${guiaFilter.length === 1 ? guiaFilter[0] : `${guiaFilter.length} seleccionados`}`,
        onClear: () => setGuiaFilter([])
      });
    }

    return filters;
  }, [activeStatCard, nombreFilter, dniFilter, cbuFilter, turnoFilter, estadoFilter, categoriaFilter, licenciaCatFilter, asignacionFilter, companeroFilter, vencimientoFilter, telefonoFilter, guiaFilter]);

  const handleClearAllFilters = () => {
    setActiveStatCard(null);
    setStatCardEstadoFilter([]);
    setStatCardAsignacionFilter([]);
    setStatCardLicenciaFilter(false);
    setNombreFilter([]);
    setDniFilter([]);
    setCbuFilter([]);
    setEstadoFilter([]);
    setTurnoFilter([]);
    setCategoriaFilter([]);
    setLicenciaCatFilter([]);
    setAsignacionFilter([]);
    setCompaneroFilter([]);
    setVencimientoFilter([]);
    setTelefonoFilter([]);
    setGuiaFilter([]);
  };

  // ✅ OPTIMIZADO: Carga TODO en paralelo (conductores + catálogos)
  const loadAllData = async () => {
    setLoading(true);
    setError("");

    try {
      // Ejecutar TODAS las queries en paralelo
      const [
        // Query principal de conductores - SOLO campos necesarios para la tabla
        conductoresRes,
        // Query de asignaciones activas
        asignacionesRes,
        // Catálogos
        estadosCivilesRes,
        nacionalidadesRes,
        categoriasRes,
        estadosConductorRes,
        estadosLicenciaRes,
        tiposLicenciaRes,
      ] = await Promise.all([
        aplicarFiltroSede(supabase
          .from("conductores")
          .select(`
            id,
            nombres,
            apellidos,
            numero_dni,
            numero_cuit,
            preferencia_turno,
            zona,
            licencia_vencimiento,
            telefono_contacto,
            fecha_contratacion,
            fecha_terminacion,
            motivo_baja,
            estado_id,
            created_at,
            updated_at,
            url_documentacion,
            categoria_licencia,
            categoria_licencia_otra,
            conductores_estados (id, codigo, descripcion),
            conductores_licencias_categorias (
              licencias_categorias (id, codigo, descripcion)
            )
          `).not(...FILTRO_SIN_INTERNOS))
          .order("created_at", { ascending: false }),
        (() => {
          const q = supabase
            .from("asignaciones_conductores")
            .select(`
              conductor_id,
              horario,
              estado,
              asignacion_id,
              asignaciones (
                id,
                estado,
                sede_id,
                horario_asignacion:horario,
                zona,
                vehiculos (id, patente, marca, modelo)
              )
            `)
          return q
        })(),
        supabase.from("estados_civiles").select("id, codigo, descripcion").order("descripcion"),
        supabase.from("nacionalidades").select("id, codigo, descripcion").order("descripcion"),
        supabase.from("licencias_categorias").select("id, codigo, descripcion").order("descripcion"),
        supabase.from("conductores_estados").select("id, codigo, descripcion").order("descripcion"),
        supabase.from("licencias_estados").select("id, codigo, descripcion").order("descripcion"),
        supabase.from("licencias_tipos").select("id, codigo, descripcion").order("descripcion"),
      ]);

      // Procesar catálogos
      if (estadosCivilesRes.data) setEstadosCiviles(estadosCivilesRes.data);
      if (nacionalidadesRes.data) setNacionalidades(nacionalidadesRes.data);
      if (categoriasRes.data) setCategoriasLicencia(categoriasRes.data);
      if (estadosConductorRes.data) setEstadosConductor(estadosConductorRes.data);
      if (estadosLicenciaRes.data) setEstadosLicencia(estadosLicenciaRes.data);
      if (tiposLicenciaRes.data) setTiposLicencia(tiposLicenciaRes.data);

      // Procesar conductores
      if (conductoresRes.error) throw conductoresRes.error;

      // Crear mapa de asignaciones (filtrado en JS)
      const asignacionesMap = new Map();
      // Estado de compañero por conductor (turno complementario de la asignación)
      const companeroMap = construirMapaCompanero(asignacionesRes.data as any[], sedeActualId);
      if (asignacionesRes.data) {
        for (const asig of asignacionesRes.data as any[]) {
          const a = asig?.asignaciones
          if (!a || !['activo', 'activa'].includes(a.estado)) continue
          // El row del conductor también tiene que estar activo. Si está `completado` o
          // `cancelado` (caso: baja con compañero, reactivación posterior), no se muestra.
          if (!['asignado', 'activo'].includes(asig.estado)) continue
          if (sedeActualId && a.sede_id !== sedeActualId) continue
          if (a.vehiculos) {
            asignacionesMap.set(asig.conductor_id, {
              ...a.vehiculos,
              turno_asignacion: asig.horario || a.horario_asignacion,
              zona_asignacion: a.zona
            });
          }
        }
      }

      // Procesar conductores con sus relaciones
      if (!conductoresRes.data || conductoresRes.data.length === 0) {
        setConductores([]);
      } else {
        const guiasMap = await cargarGuiasConductores();
        const conductoresConRelaciones = conductoresRes.data.map((conductor: any) => {
          const relaciones: any = { ...conductor };

          // Procesar categorías de licencia
          if (conductor.conductores_licencias_categorias?.length > 0) {
            relaciones.licencias_categorias = conductor.conductores_licencias_categorias
              .map((c: any) => c.licencias_categorias)
              .filter((c: any) => c !== null);
          }

          // Agregar vehículo asignado si existe
          if (asignacionesMap.has(conductor.id)) {
            relaciones.vehiculo_asignado = asignacionesMap.get(conductor.id);
          }

          // Sin asignación activa no hay turno que compartir: 'na'.
          relaciones.companero_estado = companeroMap.get(conductor.id) || 'na';

          relaciones.guia = guiasMap.get(conductor.id) || null;

          // Agregar metadatos para búsqueda global
          const estadoCodigo = relaciones.conductores_estados?.codigo?.toLowerCase();
          const tieneAsignacion = !!relaciones.vehiculo_asignado;
          let searchMetadata = "";
          
          if (estadoCodigo === 'activo' && !tieneAsignacion) {
            searchMetadata += "Disponible ";
          }
          if (tieneAsignacion) {
            searchMetadata += "Asignado ";
          }
          
          relaciones.search_metadata = searchMetadata;

          return relaciones;
        });

        setConductores(conductoresConRelaciones);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };



  // Cargar detalles completos de un conductor (para modal de detalles/edición)
  const loadConductorDetails = async (conductorId: string) => {
    try {
      const { data, error } = await supabase
        .from("conductores")
        .select(`
          *,
          estados_civiles (id, codigo, descripcion),
          nacionalidades (id, codigo, descripcion),
          conductores_estados (id, codigo, descripcion),
          licencias_estados (id, codigo, descripcion),
          licencias_tipos (id, codigo, descripcion),
          sedes (id, nombre),
          conductores_licencias_categorias (
            licencias_categorias (id, codigo, descripcion)
          )
        `)
        .eq("id", conductorId)
        .single();

      if (error) throw error;

      // Procesar categorías
      if ((data as any)?.conductores_licencias_categorias?.length > 0) {
        (data as any).licencias_categorias = (data as any).conductores_licencias_categorias
          .map((c: any) => c.licencias_categorias)
          .filter((c: any) => c !== null);
      }

      return data;
    } catch {
      return null;
    }
  };

  const loadConductores = async (silent = false) => {
    if (!silent) setLoading(true);
    setError("");

    try {
      // ✅ OPTIMIZADO: Query paralela con campos mínimos
      const [conductoresRes, asignacionesRes] = await Promise.all([
        aplicarFiltroSede(supabase
          .from("conductores")
          .select(`
            id,
            nombres,
            apellidos,
            numero_dni,
            numero_cuit,
            preferencia_turno,
            zona,
            licencia_vencimiento,
            telefono_contacto,
            fecha_contratacion,
            fecha_terminacion,
            motivo_baja,
            estado_id,
            created_at,
            url_documentacion,
            intercom_id,
            id_conversation,
            conductores_estados (id, codigo, descripcion),
            conductores_licencias_categorias (
              licencias_categorias (id, codigo, descripcion)
            )
          `).not(...FILTRO_SIN_INTERNOS))
          .order("created_at", { ascending: false }),
        (() => {
          const q = supabase
            .from("asignaciones_conductores")
            .select(`
              conductor_id,
              horario,
              estado,
              asignacion_id,
              asignaciones (
                id,
                estado,
                sede_id,
                horario_asignacion:horario,
                zona,
                vehiculos (id, patente, marca, modelo)
              )
            `)
          return q
        })()
      ]);

      if (conductoresRes.error) throw conductoresRes.error;

      // Crear mapa de asignaciones (filtrado en JS)
      const asignacionesMap = new Map();
      // Estado de compañero por conductor (turno complementario de la asignación)
      const companeroMap = construirMapaCompanero(asignacionesRes.data as any[], sedeActualId);
      if (asignacionesRes.data) {
        for (const asig of asignacionesRes.data as any[]) {
          const a = asig?.asignaciones
          if (!a || !['activo', 'activa'].includes(a.estado)) continue
          // El row del conductor también tiene que estar activo. Si está `completado` o
          // `cancelado` (caso: baja con compañero, reactivación posterior), no se muestra.
          if (!['asignado', 'activo'].includes(asig.estado)) continue
          if (sedeActualId && a.sede_id !== sedeActualId) continue
          if (a.vehiculos) {
            asignacionesMap.set(asig.conductor_id, {
              ...a.vehiculos,
              turno_asignacion: asig.horario || a.horario_asignacion,
              zona_asignacion: a.zona
            });
          }
        }
      }

      // Procesar conductores
      if (!conductoresRes.data || conductoresRes.data.length === 0) {
        setConductores([]);
      } else {
        const guiasMap = await cargarGuiasConductores();
        const conductoresConRelaciones = conductoresRes.data.map((conductor: any) => {
          const relaciones: any = { ...conductor };

          if (conductor.conductores_licencias_categorias?.length > 0) {
            relaciones.licencias_categorias = conductor.conductores_licencias_categorias
              .map((c: any) => c.licencias_categorias)
              .filter((c: any) => c !== null);
          }

          if (asignacionesMap.has(conductor.id)) {
            relaciones.vehiculo_asignado = asignacionesMap.get(conductor.id);
          }

          // Sin asignación activa no hay turno que compartir: 'na'.
          relaciones.companero_estado = companeroMap.get(conductor.id) || 'na';

          relaciones.guia = guiasMap.get(conductor.id) || null;

          return relaciones;
        });

        setConductores(conductoresConRelaciones);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCreate = async () => {
    if (!canCreate) {
      Alerta.fire({
        icon: "error",
        title: "Sin permisos",
        text: "No tienes permisos para crear conductores",
        confirmButtonColor: "#ff0033",
      });
      return;
    }

    if (
      !formData.nombres ||
      !formData.apellidos ||
      Object.keys(erroresLicenciaConductor(formData)).length > 0 ||
      Object.keys(erroresEmergenciaConductor(formData)).length > 0 ||
      !formData.sede_id
    ) {
      Alerta.fire({
        icon: "warning",
        title: "Campos requeridos",
        text: "Complete todos los campos requeridos",
        confirmButtonColor: "#ff0033",
      });
      return;
    }

    if (formData.referido === true && !formData.embajador_id) {
      Alerta.fire({
        icon: "warning",
        title: "Falta el embajador",
        text: "El conductor es referido: seleccione el conductor embajador (paso Seguridad).",
        confirmButtonColor: "#ff0033",
      });
      return;
    }

    setSaving(true);
    try {
      // Validar DNI duplicado antes de crear
      if (formData.numero_dni) {
        const { data: existente } = await supabase
          .from('conductores')
          .select('id, nombres, apellidos')
          .eq('numero_dni', formData.numero_dni)
          .maybeSingle();
        if (existente) {
          setSaving(false);
          Alerta.fire({
            icon: 'warning',
            title: 'DNI duplicado',
            html: `Ya existe un conductor con DNI <strong>${formData.numero_dni}</strong>:<br/><strong>${existente.apellidos}, ${existente.nombres}</strong>`,
            confirmButtonColor: '#ff0033',
          });
          return;
        }
      }

      const {
        data: { user },
      } = await supabase.auth.getUser();

      const { data: newConductor, error: insertError } = await (supabase as any)
        .from("conductores")
        .insert([
          {
            // Guía obligatorio (se valida en el paso 1 del wizard)
            guia: formData.guia?.replace(/\s+/g, ' ').trim() || null,
            nombres: formData.nombres?.toUpperCase(),
            apellidos: formData.apellidos?.toUpperCase(),
            numero_dni: formData.numero_dni || null,
            numero_cuit: formData.numero_cuit || null,
            cbu: formData.cbu || null,
            monotributo: formData.monotributo,
            // Licencia: ¿tiene?, nro, vencimiento, categoría y fecha (ver licenciaConductor.ts)
            ...columnasLicenciaConductor(formData),
            licencia_estado_id: formData.licencia_estado_id || null,
            licencia_tipo_id: formData.licencia_tipo_id || null,
            telefono_contacto: formData.telefono_contacto || null,
            // Opcional (sql/telefono_secundario.sql): solo se manda si se cargó
            ...(formData.telefono_secundario?.trim() ? { telefono_secundario: formData.telefono_secundario.trim() } : {}),
            ...(formData.correo_personal?.trim() ? { correo_personal: formData.correo_personal.trim() } : {}),
            email: formData.email || null,
            direccion: formData.direccion || null,
            direccion_lat: formData.direccion_lat,
            direccion_lng: formData.direccion_lng,
            direccion_pais: formData.direccion_pais || null,
            direccion_ciudad: formData.direccion_ciudad || null,
            zona: formData.zona || null,
            fecha_nacimiento: formData.fecha_nacimiento || null,
            estado_civil_id: formData.estado_civil_id || null,
            nacionalidad_id: formData.nacionalidad_id || null,
            contacto_emergencia: formData.contacto_emergencia || null,
            telefono_emergencia: formData.telefono_emergencia || null,
            parentesco_emergencia: formData.parentesco_emergencia || null,
            direccion_emergencia: formData.direccion_emergencia || null,
            experiencia_previa: formData.experiencia_previa || null,
            antecedentes_penales: formData.antecedentes_penales,
            cochera_propia: formData.cochera_propia,
            referido: formData.referido,
            embajador_id: formData.referido === true ? formData.embajador_id || null : null,
            fecha_contratacion: formData.fecha_contratacion || null,
            fecha_reincorpoaracion: formData.fecha_reincorpoaracion || null,
            fecha_terminacion: formData.fecha_terminacion || null,
            motivo_baja: formData.motivo_baja || null,
            estado_id: formData.estado_id || null,
            preferencia_turno: formData.preferencia_turno || "SIN_PREFERENCIA",
            url_documentacion: formData.url_documentacion || null,
            numero_ibutton: formData.numero_ibutton || null,
            id_conversation: formData.id_conversation || null,
            intercom_id: formData.intercom_id || null,
            created_by: user?.id,
            created_by_name: profile?.full_name || "Sistema",
            sede_id: formData.sede_id || sedeActualId || sedeUsuario?.id,
          },
        ])
        .select();

      // La base rechaza un DNI repetido (sql/conductores_dni_unico.sql), aunque venga
      // con otro formato (puntos, espacios) que la validación de arriba no detecta.
      if (insertError?.code === '23505' && String(insertError.message).includes('conductores_dni_unico')) {
        throw new Error(`Ya existe un conductor con DNI ${formData.numero_dni}. Buscalo en el listado en vez de crear otro.`);
      }
      if (insertError) throw insertError;

      const createdConductor = newConductor?.[0];

      // Categoría actual también en conductores_licencias_categorias (la leen Guías, Asignaciones, filtros)
      if (createdConductor) {
        await agregarCategoriaAlHistorico(createdConductor.id, formData.categoria_licencia, formData.categoria_licencia_otra, categoriasLicencia);
      }

      // Crear carpeta en Google Drive para el conductor y guardar URL
      if (createdConductor) {
        const nombreCompleto = `${formData.nombres} ${formData.apellidos}`;

        createConductorDriveFolder(
          createdConductor.id,
          nombreCompleto,
          formData.numero_dni
        ).then(async (result) => {
          if (result.success && result.folderUrl) {
            await (supabase as any)
              .from('conductores')
              .update({ url_documentacion: result.folderUrl })
              .eq('id', createdConductor.id);
          }
        }).catch(() => { /* silencioso */ });
      }

      showSuccess("Conductor creado");

      // Registrar historial de creación del conductor
      if (createdConductor) {
        const estadoInicial = estadosConductor.find((e: any) => e.id === formData.estado_id);
        registrarHistorialConductor({
          conductorId: createdConductor.id,
          tipoEvento: 'cambio_estado',
          estadoNuevo: estadoInicial?.codigo || 'ACTIVO',
          detalles: { nombre: `${formData.nombres} ${formData.apellidos}`, accion: 'conductor_creado' },
          modulo: 'conductores',
          sedeId: formData.sede_id || sedeActualId || sedeUsuario?.id,
        });
      }

      setShowCreateModal(false);
      resetForm();
      await loadConductores(true);
    } catch (err: any) {
      Alerta.fire({
        icon: "error",
        title: "Error",
        text: err.message,
        confirmButtonColor: "#ff0033",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleUpdate = async () => {
    if (!canUpdate) {
      Alerta.fire({
        icon: "error",
        title: "Sin permisos",
        text: "No tienes permisos para editar conductores",
        confirmButtonColor: "#ff0033",
      });
      return;
    }

    if (!selectedConductor) return;

    // Validar campos obligatorios — paridad con creación + campos usados en contratos
    // Campos usados en contratos: nombres, apellidos, numero_dni, fecha_nacimiento,
    // nacionalidad_id, estado_civil_id, telefono_contacto, email, direccion
    const newErrors: Record<string, string> = {};

    if (!formData.nombres?.trim()) newErrors.nombres = 'Requerido';
    if (!formData.apellidos?.trim()) newErrors.apellidos = 'Requerido';
    if (!formData.numero_dni?.trim()) newErrors.numero_dni = 'Requerido (usado en contratos)';
    // CUIT obligatorio solo con monotributo: sin monotributo puede ingresar solo con DNI
    if (formData.monotributo && !formData.numero_cuit?.trim()) newErrors.numero_cuit = 'Requerido con monotributo';
    if (!formData.fecha_nacimiento) newErrors.fecha_nacimiento = 'Requerido (usado en contratos)';
    if (!formData.nacionalidad_id) newErrors.nacionalidad_id = 'Requerido (usado en contratos)';
    if (!formData.estado_civil_id) newErrors.estado_civil_id = 'Requerido (usado en contratos)';
    if (!formData.sede_id) newErrors.sede_id = 'Requerido';
    Object.assign(newErrors, erroresLicenciaConductor(formData));
    if (!formData.telefono_contacto?.trim()) newErrors.telefono_contacto = 'Requerido';
    if (!formData.email?.trim()) newErrors.email = 'Requerido (el de la app de Cabify; usado en contratos)';
    if (!formData.direccion?.trim()) newErrors.direccion = 'Requerido (usado en contratos)';
    Object.assign(newErrors, erroresEmergenciaConductor(formData));
    if (!formData.estado_id) newErrors.estado_id = 'Debe seleccionar un estado';
    // Guía obligatorio (solo si la columna existe, ver sql/conductores_guia.sql)
    // Solo se exige a quien puede cambiarlo; los demás guardan sin tocar el capitán.
    if (editaCapitan && formData.guia !== undefined && !formData.guia.trim()) newErrors.guia = 'Requerido';
    if (formData.referido === true && !formData.embajador_id) {
      newErrors.embajador_id = 'Seleccione el conductor embajador';
    }

    if (Object.keys(newErrors).length > 0) {
      setEditErrors(newErrors);
      const labels: Record<string, string> = {
        nombres: 'Nombres',
        apellidos: 'Apellidos',
        numero_dni: 'DNI',
        numero_cuit: 'CUIT',
        fecha_nacimiento: 'Fecha de nacimiento',
        nacionalidad_id: 'Nacionalidad',
        estado_civil_id: 'Estado civil',
        sede_id: 'Sede',
        tiene_licencia: '¿Tiene licencia?',
        numero_licencia: 'Número de licencia',
        licencia_vencimiento: 'Vencimiento de licencia',
        categoria_licencia: 'Categoría de licencia',
        categoria_licencia_otra: 'Detalle de la licencia (Otros)',
        fecha_categoria_licencia: 'Fecha de obtención de la categoría',
        fecha_licencia_b1: 'Fecha de obtención B1',
        fecha_licencia_d1: 'Fecha de obtención D1',
        telefono_contacto: 'Teléfono',
        email: 'Email',
        direccion: 'Dirección',
        estado_id: 'Estado',
        guia: 'Capitán',
        embajador_id: 'Embajador (es referido)',
        contacto_emergencia: 'Nombre contacto emergencia',
        telefono_emergencia: 'Teléfono emergencia',
        parentesco_emergencia: 'Parentesco emergencia',
        direccion_emergencia: 'Dirección emergencia',
      };
      const faltantes = Object.keys(newErrors).map(k => labels[k] || k);
      Alerta.fire({
        icon: "warning",
        title: "Campos obligatorios incompletos",
        html: `<div style="text-align:left">Los siguientes campos son obligatorios:<br/><ul style="margin-top:8px">${faltantes.map(f => `<li>${f}</li>`).join('')}</ul></div>`,
        confirmButtonColor: "#ff0033",
      });
      return;
    }
    setEditErrors({});

    // Detectar si está cambiando a estado "Baja"
    const bajaEstadoId = estadosConductor.find(e => e.codigo?.toLowerCase() === 'baja')?.id;
    const isChangingToBaja = bajaEstadoId &&
      formData.estado_id === bajaEstadoId &&
      selectedConductor.estado_id !== bajaEstadoId;

    if (isChangingToBaja) {
      // Validar campos obligatorios para baja
      if (!formData.fecha_terminacion) {
        Alerta.fire({
          icon: "warning",
          title: "Fecha de terminación requerida",
          text: "Debes ingresar la fecha de terminación para dar de baja al conductor",
          confirmButtonColor: "#ff0033",
        });
        return;
      }
      if (!formData.motivo_baja?.trim()) {
        Alerta.fire({
          icon: "warning",
          title: "Motivo de baja requerido",
          text: "Debes ingresar el motivo de baja para dar de baja al conductor",
          confirmButtonColor: "#ff0033",
        });
        return;
      }

      // Mostrar impacto si tiene fraccionamientos pendientes
      const impacto = await previewImpactoBaja(selectedConductor.id);
      if (impacto.cobrosCount > 0 || impacto.penalidadesCount > 0) {
        const fmt = (n: number) =>
          formatPlata(n);
        const filas: string[] = [];
        if (impacto.cobrosCount > 0) {
          filas.push(`<li><strong>${impacto.cobrosCount}</strong> cuota(s) de saldo fraccionado por <strong>${fmt(impacto.cobrosMonto)}</strong> — se reingresarán al saldo pendiente del conductor.</li>`);
        }
        if (impacto.penalidadesCount > 0) {
          filas.push(`<li><strong>${impacto.penalidadesCount}</strong> cuota(s) de multa/penalidad fraccionada por <strong>${fmt(impacto.penalidadesMonto)}</strong> — se cancelan (no afectan el saldo, ya se descontaban en cada facturación).</li>`);
        }
        const confirma = await Alerta.fire({
          icon: 'info',
          title: 'Fraccionamientos pendientes',
          html: `
            <div style="text-align:left; font-size: 13px;">
              <p style="margin-bottom:8px;">Al dar de baja al conductor:</p>
              <ul style="padding-left:18px; margin:0;">${filas.join('')}</ul>
              <p style="margin-top:10px;">Las cuotas quedarán marcadas como <strong>"Cancelado por baja"</strong> en el histórico.</p>
            </div>
          `,
          showCancelButton: true,
          confirmButtonText: 'Continuar con la baja',
          cancelButtonText: 'Cancelar',
          confirmButtonColor: '#ff0033',
          cancelButtonColor: '#6B7280',
          width: 540,
        });
        if (!confirma.isConfirmed) return;
      }

      // Buscar asignaciones afectadas
      setSaving(true);
      const affected = await fetchAffectedAssignments(selectedConductor.id);
      setSaving(false);

      if (affected && affected.length > 0) {
        // Mostrar modal de confirmación
        setAffectedAssignments(affected);
        setShowBajaConfirmModal(true);
        return; // Detener aquí, continuar después de confirmar
      }
    }

    // No hay asignaciones afectadas o no está cambiando a Baja - proceder normalmente
    setSaving(true);
    try {
      await performConductorUpdate();

      showSuccess("Conductor actualizado");
      setShowEditModal(false);
      setSelectedConductor(null);
      resetForm();
      await loadConductores(true);
    } catch (err: any) {
      Alerta.fire({
        icon: "error",
        title: "Error",
        text: err.message,
        confirmButtonColor: "#ff0033",
      });
    } finally {
      setSaving(false);
    }
  };

  // Función para buscar asignaciones afectadas por la baja del conductor
  const fetchAffectedAssignments = async (conductorId: string) => {
    const { data, error } = await (supabase as any)
      .from('asignaciones_conductores')
      .select(`
        id,
        asignacion_id,
        conductor_id,
        horario,
        estado,
        asignaciones!inner (
          id,
          codigo,
          horario,
          estado,
          vehiculo_id,
          notas,
          vehiculos (
            id,
            patente,
            marca,
            modelo
          )
        )
      `)
      .eq('conductor_id', conductorId)
      .in('estado', ['asignado', 'activo'])
      .in('asignaciones.estado', ['activa', 'programado']);

    if (error) {
      return [];
    }

    const rows = data || [];
    if (rows.length === 0) return [];

    // Una sola query para todos los otros conductores (evita N+1)
    const asignacionIds = rows.map((ac: any) => ac.asignacion_id);
    const { data: othersData } = await (supabase as any)
      .from('asignaciones_conductores')
      .select('id, conductor_id, horario, estado, asignacion_id')
      .in('asignacion_id', asignacionIds)
      .neq('conductor_id', conductorId)
      .in('estado', ['asignado', 'activo']);

    // Agrupar en memoria por asignacion_id
    const othersByAsignacion = new Map<string, any[]>();
    for (const oc of (othersData || [])) {
      const arr = othersByAsignacion.get(oc.asignacion_id) || [];
      arr.push(oc);
      othersByAsignacion.set(oc.asignacion_id, arr);
    }

    // Verificar si los vehiculos tienen devoluciones pendientes
    const vehiculoIds = [...new Set(rows.map((ac: any) => ac.asignaciones?.vehiculo_id).filter(Boolean))];
    const devolucionesPendientesSet = new Set<string>();
    if (vehiculoIds.length > 0) {
      const { data: devData } = await (supabase as any)
        .from('devoluciones')
        .select('vehiculo_id')
        .in('vehiculo_id', vehiculoIds)
        .eq('estado', 'pendiente');
      for (const d of (devData || [])) {
        devolucionesPendientesSet.add(d.vehiculo_id);
      }
    }

    return rows.map((ac: any) => ({
      ...ac,
      otherConductors: othersByAsignacion.get(ac.asignacion_id) || [],
      tieneDevolucionPendiente: devolucionesPendientesSet.has(ac.asignaciones?.vehiculo_id),
    }));
  };

  // Helper para concatenar notas de asignación
  const appendNota = (notasExistentes: string | null, nuevaNota: string) =>
    notasExistentes ? `${notasExistentes}\n\n${nuevaNota}` : nuevaNota;

  // Función para procesar la finalización de asignaciones por baja
  const processConductorBaja = async (_conductorId: string, conductorNombre: string, motivoUsuario: string) => {
    const ahora = new Date().toISOString();
    const motivoBaja = `[BAJA CONDUCTOR] ${conductorNombre}: ${motivoUsuario}`;

    for (const asignacionConductor of affectedAssignments) {
      const asignacion = asignacionConductor.asignaciones;
      const horarioAsignacion = asignacion.horario; // turno or todo_dia

      if (horarioAsignacion === 'todo_dia') {
        // CARGO MODE: Cancelar asignación completa
        await handleCargoCancellation(asignacion, asignacionConductor, motivoBaja, ahora);
      } else {
        // TURNO MODE: Remover conductor del turno
        await handleTurnoCancellation(asignacionConductor, asignacion, motivoBaja, ahora);
      }
    }
  };

  // Finalización para modo CARGO
  const handleCargoCancellation = async (
    asignacion: any,
    asignacionConductor: any,
    motivoBaja: string,
    ahora: string
  ) => {
    // 1. Finalizar la asignación
    await (supabase as any)
      .from('asignaciones')
      .update({
        estado: 'finalizada',
        fecha_fin: ahora,
        notas: appendNota(asignacion.notas, motivoBaja),
        updated_at: ahora
      })
      .eq('id', asignacion.id);

    // 2. Finalizar TODOS los registros de conductores en esta asignación (no solo el dado de baja)
    await (supabase as any)
      .from('asignaciones_conductores')
      .update({
        estado: 'completado',
        fecha_fin: ahora
      })
      .eq('asignacion_id', asignacion.id)
      .in('estado', ['asignado', 'activo']);

    // 3. Devolver vehículo a PKG_ON_BASE
    const { data: estadoPkgOn } = await (supabase as any)
      .from('vehiculos_estados')
      .select('id')
      .eq('codigo', 'PKG_ON_BASE')
      .single();

    if (estadoPkgOn && asignacion.vehiculo_id) {
      await actualizarEstadoVehiculo(asignacion.vehiculo_id, estadoPkgOn.id, 'Cancelación de asignación a cargo del conductor');
    }

    // 4. Limpiar turnos ocupados
    await (supabase as any)
      .from('vehiculos_turnos_ocupados')
      .delete()
      .eq('asignacion_conductor_id', asignacionConductor.id);

    // Registrar historial para vehículo (vuelve a PKG_ON_BASE)
    if (asignacion.vehiculo_id) {
      registrarHistorialVehiculo({
        vehiculoId: asignacion.vehiculo_id,
        tipoEvento: 'asignacion_finalizada',
        estadoNuevo: 'PKG_ON_BASE',
        detalles: {
          asignacion_id: asignacion.id,
          asignacion_codigo: asignacion.codigo,
          patente: asignacion.vehiculos?.patente,
          motivo: motivoBaja,
          modo: 'CARGO',
        },
        modulo: 'conductores',
      });
    }

    // Registrar historial para conductor (asignación finalizada por baja)
    registrarHistorialConductor({
      conductorId: asignacionConductor.conductor_id,
      tipoEvento: 'asignacion_completada',
      detalles: {
        asignacion_id: asignacion.id,
        asignacion_codigo: asignacion.codigo,
        patente: asignacion.vehiculos?.patente,
        motivo: motivoBaja,
        modo: 'CARGO',
      },
      modulo: 'conductores',
    });
  };

  // Finalización para modo TURNO
  const handleTurnoCancellation = async (
    asignacionConductor: any,
    asignacion: any,
    motivoBaja: string,
    ahora: string
  ) => {
    // 1. Finalizar registro específico del conductor
    await (supabase as any)
      .from('asignaciones_conductores')
      .update({
        estado: 'completado',
        fecha_fin: ahora
      })
      .eq('id', asignacionConductor.id);

    // 2. Limpiar turnos ocupados de este conductor
    await (supabase as any)
      .from('vehiculos_turnos_ocupados')
      .delete()
      .eq('asignacion_conductor_id', asignacionConductor.id);

    // 3. Verificar si hay otro conductor activo
    // Re-consultar en tiempo real para evitar datos obsoletos del estado previo
    let otherConductors = asignacionConductor.otherConductors || [];
    if (otherConductors.length === 0) {
      // Fallback: consultar directamente la DB por si los datos precargados están desactualizados
      const { data: freshOthers } = await (supabase as any)
        .from('asignaciones_conductores')
        .select('id, conductor_id, horario, estado')
        .eq('asignacion_id', asignacion.id)
        .neq('conductor_id', asignacionConductor.conductor_id)
        .in('estado', ['asignado', 'activo']);
      otherConductors = freshOthers || [];
    }

    if (otherConductors.length > 0) {
      // Hay otro conductor - solo agregar nota de vacante
      const turnoVacante = asignacionConductor.horario === 'diurno' ? 'Turno Diurno' : 'Turno Nocturno';
      const notaVacante = `[VACANTE] ${turnoVacante} - ${motivoBaja}`;

      await (supabase as any)
        .from('asignaciones')
        .update({
          notas: appendNota(asignacion.notas, notaVacante),
          updated_at: ahora
        })
        .eq('id', asignacion.id);

      // Registrar historial para conductor (removido del turno, asignación continúa)
      registrarHistorialConductor({
        conductorId: asignacionConductor.conductor_id,
        tipoEvento: 'asignacion_completada',
        detalles: {
          asignacion_id: asignacion.id,
          asignacion_codigo: asignacion.codigo,
          patente: asignacion.vehiculos?.patente,
          motivo: motivoBaja,
          modo: 'TURNO',
          horario: asignacionConductor.horario,
          turno_vacante: turnoVacante,
          asignacion_continua: true,
        },
        modulo: 'conductores',
      });
      return;
    }

    // No hay otros conductores - finalizar asignación completa
    await (supabase as any)
      .from('asignaciones')
      .update({
        estado: 'finalizada',
        fecha_fin: ahora,
        notas: appendNota(asignacion.notas, motivoBaja),
        updated_at: ahora
      })
      .eq('id', asignacion.id);

    // Finalizar todos los registros de asignaciones_conductores de esta asignación
    // (por si hay registros residuales con otros estados)
    await (supabase as any)
      .from('asignaciones_conductores')
      .update({ estado: 'completado', fecha_fin: ahora })
      .eq('asignacion_id', asignacion.id)
      .neq('id', asignacionConductor.id)
      .in('estado', ['asignado', 'activo']);

    // Devolver vehículo a PKG_ON_BASE
    const { data: estadoPkgOn } = await (supabase as any)
      .from('vehiculos_estados')
      .select('id')
      .eq('codigo', 'PKG_ON_BASE')
      .single();

    if (estadoPkgOn && asignacion.vehiculo_id) {
      await actualizarEstadoVehiculo(asignacion.vehiculo_id, estadoPkgOn.id, 'Cancelación del turno del conductor');
    }

    // Registrar historial para vehículo (vuelve a PKG_ON_BASE)
    if (asignacion.vehiculo_id) {
      registrarHistorialVehiculo({
        vehiculoId: asignacion.vehiculo_id,
        tipoEvento: 'asignacion_finalizada',
        estadoNuevo: 'PKG_ON_BASE',
        detalles: {
          asignacion_id: asignacion.id,
          asignacion_codigo: asignacion.codigo,
          patente: asignacion.vehiculos?.patente,
          motivo: motivoBaja,
          modo: 'TURNO',
          sin_otros_conductores: true,
        },
        modulo: 'conductores',
      });
    }

    // Registrar historial para conductor (asignación finalizada por baja)
    registrarHistorialConductor({
      conductorId: asignacionConductor.conductor_id,
      tipoEvento: 'asignacion_completada',
      detalles: {
        asignacion_id: asignacion.id,
        asignacion_codigo: asignacion.codigo,
        patente: asignacion.vehiculos?.patente,
        motivo: motivoBaja,
        modo: 'TURNO',
        horario: asignacionConductor.horario,
      },
      modulo: 'conductores',
    });
  };

  // Función que ejecuta la actualización del conductor
  const performConductorUpdate = async (motivoBajaOverride?: string) => {
    const { error: updateError } = await (supabase as any)
      .from("conductores")
      .update({
        nombres: formData.nombres?.toUpperCase(),
        apellidos: formData.apellidos?.toUpperCase(),
        numero_dni: formData.numero_dni || null,
        numero_cuit: formData.numero_cuit || null,
        cbu: formData.cbu || null,
        monotributo: formData.monotributo,
        // Con monotributo el motivo no aplica (ver leads/monotributo.ts)
        motivo_sin_monotributo: formData.monotributo ? null : formData.motivo_sin_monotributo?.trim() || null,
        // Licencia: ¿tiene?, nro, vencimiento, categoría y fecha (ver licenciaConductor.ts)
        ...columnasLicenciaConductor(formData),
        licencia_estado_id: formData.licencia_estado_id || null,
        licencia_tipo_id: formData.licencia_tipo_id || null,
        telefono_contacto: formData.telefono_contacto || null,
        // Solo si la columna existe (se cargó al abrir la edición): vacío = se borra
        ...(formData.telefono_secundario !== undefined ? { telefono_secundario: formData.telefono_secundario.trim() || null } : {}),
        // Mail personal / respaldo (sql/conductores_correo_personal.sql): solo si la columna existe
        ...(formData.correo_personal !== undefined ? { correo_personal: formData.correo_personal.trim() || null } : {}),
        // Guía (sql/conductores_guia.sql): solo si la columna existe y el rol puede cambiarlo; vacío = se borra
        ...(editaCapitan && formData.guia !== undefined ? { guia: formData.guia.replace(/\s+/g, ' ').trim() || null } : {}),
        email: formData.email || null,
        direccion: formData.direccion || null,
        direccion_lat: formData.direccion_lat,
        direccion_lng: formData.direccion_lng,
        direccion_pais: formData.direccion_pais || null,
        direccion_ciudad: formData.direccion_ciudad || null,
        zona: formData.zona || null,
        fecha_nacimiento: formData.fecha_nacimiento || null,
        estado_civil_id: formData.estado_civil_id || null,
        nacionalidad_id: formData.nacionalidad_id || null,
        contacto_emergencia: formData.contacto_emergencia || null,
        telefono_emergencia: formData.telefono_emergencia || null,
        parentesco_emergencia: formData.parentesco_emergencia || null,
        direccion_emergencia: formData.direccion_emergencia || null,
        experiencia_previa: formData.experiencia_previa || null,
        antecedentes_penales: formData.antecedentes_penales,
        cochera_propia: formData.cochera_propia,
        referido: formData.referido,
        embajador_id: formData.referido === true ? formData.embajador_id || null : null,
        fecha_contratacion: formData.fecha_contratacion || null,
        fecha_reincorpoaracion: formData.fecha_reincorpoaracion || null,
        fecha_terminacion: formData.fecha_terminacion || null,
        motivo_baja: motivoBajaOverride || formData.motivo_baja || null,
        estado_id: formData.estado_id || null,
        preferencia_turno: formData.preferencia_turno || "SIN_PREFERENCIA",
        url_documentacion: formData.url_documentacion || null,
        numero_ibutton: formData.numero_ibutton || null,
        id_conversation: formData.id_conversation || null,
        intercom_id: formData.intercom_id || null,
        sede_id: formData.sede_id || null,
        updated_at: new Date().toISOString(),
        updated_by: profile?.full_name || "Sistema",
      })
      .eq("id", selectedConductor!.id);

    if (updateError) throw updateError;

    // Registrar historial si cambió el estado
    if (selectedConductor!.estado_id !== formData.estado_id) {
      const estadoAnterior = estadosConductor.find((e: any) => e.id === selectedConductor!.estado_id);
      const estadoNuevo = estadosConductor.find((e: any) => e.id === formData.estado_id);
      registrarHistorialConductor({
        conductorId: selectedConductor!.id,
        tipoEvento: 'cambio_estado',
        estadoAnterior: estadoAnterior?.codigo || null,
        estadoNuevo: estadoNuevo?.codigo || null,
        detalles: {
          nombre: `${formData.nombres} ${formData.apellidos}`,
          accion: 'actualizacion_conductor',
        },
        modulo: 'conductores',
        sedeId: formData.sede_id || null,
      });

      // Registrar en conductores_historial_bajas si el cambio involucra el estado BAJA
      const codigoBaja = 'BAJA';
      const esReactivacion = estadoAnterior?.codigo?.toUpperCase() === codigoBaja && estadoNuevo?.codigo?.toUpperCase() !== codigoBaja;
      const esBaja = estadoNuevo?.codigo?.toUpperCase() === codigoBaja && estadoAnterior?.codigo?.toUpperCase() !== codigoBaja;

      if (esReactivacion || esBaja) {
        registrarHistorialBaja({
          conductorId: selectedConductor!.id,
          conductorNombre: `${formData.nombres} ${formData.apellidos}`,
          conductorDni: formData.numero_dni || '',
          tipoEvento: esReactivacion ? 'reactivacion' : 'baja',
          estadoAnterior: estadoAnterior?.codigo || null,
          estadoNuevo: estadoNuevo?.codigo || null,
          fechaTerminacionAnterior: selectedConductor!.fecha_terminacion || null,
          fechaTerminacionNueva: formData.fecha_terminacion || null,
          motivoBaja: esBaja ? (formData.motivo_baja || null) : null,
          sedeId: formData.sede_id || null,
        });
      }

      // Cancelar fraccionamientos pendientes y reingresar saldo si el conductor pasa a BAJA
      if (esBaja) {
        await cancelarFraccionamientosPorBaja(
          selectedConductor!.id,
          profile?.full_name || 'Sistema'
        );
      }

      // Al REACTIVAR (BAJA → ACTIVO): cerrar cualquier row que hubiera quedado vivo.
      // El conductor debe volver SIN asignación; si tenía rows en `asignado/activo`
      // (por bugs pasados o intervención manual), los pasamos a `cancelado` con fecha
      // de cierre = ahora. Esto garantiza que la tabla del módulo no muestre asignación
      // residual al reactivarlo.
      if (esReactivacion) {
        await (supabase as any)
          .from('asignaciones_conductores')
          .update({
            estado: 'cancelado',
            fecha_fin: new Date().toISOString()
          })
          .eq('conductor_id', selectedConductor!.id)
          .in('estado', ['asignado', 'activo']);
      }
    }

    // Categoría actual también en conductores_licencias_categorias. No se borra lo que
    // había: queda como histórico (ver licenciaConductor.ts)
    await agregarCategoriaAlHistorico(selectedConductor!.id, formData.categoria_licencia, formData.categoria_licencia_otra, categoriasLicencia);
  };

  // Handler para el botón "Sí" (finalizar asignaciones) y "Dar de Baja" (solo TURNO con compañero)
  // Procesa TODAS las asignaciones afectadas según su tipo:
  //   - TURNO con compañero: asignación continúa, conductor removido, turno vacante
  //   - TURNO solo / CARGO: asignación finalizada (completada), vehículo disponible
  const handleFinalizarAsignacionSi = async () => {
    if (!selectedConductor) return;

    setPendingBajaUpdate(true);
    try {
      const ahora = new Date().toISOString();
      const conductorNombre = `${selectedConductor.nombres} ${selectedConductor.apellidos}`;
      const fechaBaja = formData.fecha_terminacion || ahora.split('T')[0];
      const motivoBaja = `[BAJA CONDUCTOR] ${conductorNombre} (${fechaBaja}). Último día de facturación: ${fechaBaja}`;

      // Obtener estado PKG_ON_BASE una sola vez para todos los vehículos
      const { data: estadoPkgOn } = await (supabase as any)
        .from('vehiculos_estados')
        .select('id')
        .eq('codigo', 'PKG_ON_BASE')
        .single();

      for (const asignacionConductor of affectedAssignments) {
        const asignacion = asignacionConductor.asignaciones;
        const horarioAsignacion = asignacion.horario; // turno o todo_dia
        const tieneCompanero = asignacionConductor.otherConductors?.length > 0;

        // --- Paso común: finalizar registro del conductor dado de baja ---
        const { error: errCompletarConductor } = await (supabase as any)
          .from('asignaciones_conductores')
          .update({ estado: 'completado', fecha_fin: new Date(fechaBaja + 'T23:59:59-03:00').toISOString() })
          .eq('id', asignacionConductor.id);
        if (errCompletarConductor) throw new Error(`Error al completar conductor: ${errCompletarConductor.message}`);

        // --- Paso común: limpiar turnos ocupados del conductor dado de baja ---
        const { error: errLimpiarTurnos } = await (supabase as any)
          .from('vehiculos_turnos_ocupados')
          .delete()
          .eq('asignacion_conductor_id', asignacionConductor.id);
        if (errLimpiarTurnos) throw new Error(`Error al limpiar turnos: ${errLimpiarTurnos.message}`);

        if (horarioAsignacion === 'turno' && tieneCompanero) {
          // ─── TURNO CON COMPAÑERO: asignación continúa, turno queda vacante ───
          const turnoVacante = asignacionConductor.horario === 'diurno' ? 'Turno Diurno' : 'Turno Nocturno';
          const notaVacante = `[VACANTE] ${turnoVacante} - Baja de ${conductorNombre} (${fechaBaja}). Último día de facturación: ${fechaBaja}`;

          const { error: errNota } = await (supabase as any)
            .from('asignaciones')
            .update({
              notas: appendNota(asignacion.notas, notaVacante),
              updated_at: ahora
            })
            .eq('id', asignacion.id);
          if (errNota) throw new Error(`Error al agregar nota vacante: ${errNota.message}`);

          // Vehículo mantiene su estado (EN_USO) porque la asignación sigue activa

          // Historial conductor
          registrarHistorialConductor({
            conductorId: asignacionConductor.conductor_id,
            tipoEvento: 'asignacion_completada',
            detalles: {
              asignacion_id: asignacion.id,
              asignacion_codigo: asignacion.codigo,
              patente: asignacion.vehiculos?.patente,
              modo: 'TURNO',
              horario: asignacionConductor.horario,
              turno_vacante: turnoVacante,
              fecha_baja: fechaBaja,
              ultimo_dia_facturacion: fechaBaja,
              asignacion_continua: true,
              companero_no_afectado: true,
            },
            modulo: 'conductores',
          });

        } else {
          // ─── CARGO o TURNO SOLO: finalizar asignación completa ───
          const modo = horarioAsignacion === 'todo_dia' ? 'CARGO' : 'TURNO';

          // Finalizar la asignación
          const { error: errFinalizar } = await (supabase as any)
            .from('asignaciones')
            .update({
              estado: 'finalizada',
              fecha_fin: ahora,
              notas: appendNota(asignacion.notas, motivoBaja),
              updated_at: ahora
            })
            .eq('id', asignacion.id);
          if (errFinalizar) throw new Error(`Error al finalizar asignación: ${errFinalizar.message}`);

          // Finalizar cualquier otro registro de conductor en esta asignación (residuales)
          await (supabase as any)
            .from('asignaciones_conductores')
            .update({ estado: 'completado', fecha_fin: new Date(fechaBaja + 'T23:59:59-03:00').toISOString() })
            .eq('asignacion_id', asignacion.id)
            .neq('id', asignacionConductor.id)
            .in('estado', ['asignado', 'activo']);

          // Vehículo a PKG_ON_BASE
          if (estadoPkgOn && asignacion.vehiculo_id) {
            await actualizarEstadoVehiculo(asignacion.vehiculo_id, estadoPkgOn.id, 'Baja del conductor: asignación finalizada');
          }

          // Historial vehículo
          if (asignacion.vehiculo_id) {
            registrarHistorialVehiculo({
              vehiculoId: asignacion.vehiculo_id,
              tipoEvento: 'asignacion_finalizada',
              estadoNuevo: 'PKG_ON_BASE',
              detalles: {
                asignacion_id: asignacion.id,
                asignacion_codigo: asignacion.codigo,
                patente: asignacion.vehiculos?.patente,
                conductor_baja: conductorNombre,
                modo,
                fecha_baja: fechaBaja,
                ultimo_dia_facturacion: fechaBaja,
              },
              modulo: 'conductores',
            });
          }

          // Historial conductor
          registrarHistorialConductor({
            conductorId: asignacionConductor.conductor_id,
            tipoEvento: 'asignacion_completada',
            detalles: {
              asignacion_id: asignacion.id,
              asignacion_codigo: asignacion.codigo,
              patente: asignacion.vehiculos?.patente,
              modo,
              horario: asignacionConductor.horario,
              fecha_baja: fechaBaja,
              ultimo_dia_facturacion: fechaBaja,
            },
            modulo: 'conductores',
          });
        }
      }

      // Asignaciones procesadas — ahora ejecutar la baja del conductor
      await performConductorUpdate(formData.motivo_baja || 'Baja con finalización de asignaciones');

      // Registrar historial de baja
      registrarHistorialConductor({
        conductorId: selectedConductor.id,
        tipoEvento: 'baja',
        estadoAnterior: 'ACTIVO',
        estadoNuevo: 'BAJA',
        detalles: {
          nombre: `${selectedConductor.nombres} ${selectedConductor.apellidos}`,
          motivo_baja: formData.motivo_baja,
          fecha_terminacion: formData.fecha_terminacion,
          asignaciones_finalizadas: affectedAssignments?.length || 0,
        },
        modulo: 'conductores',
        sedeId: selectedConductor.sede_id,
      });

      // Cerrar modales y refrescar
      setAffectedAssignments([]);
      setAsignacionesFinalizadas(false);
      setShowBajaConfirmModal(false);
      setShowEditModal(false);
      setSelectedConductor(null);
      resetForm();
      await loadConductores(true);

      showSuccess("Baja procesada", "El conductor fue dado de baja y sus asignaciones fueron actualizadas.");
    } catch (err: any) {
      Alerta.fire({
        icon: "error",
        title: "Error",
        text: err.message,
        confirmButtonColor: "#ff0033",
      });
    } finally {
      setPendingBajaUpdate(false);
    }
  };

  // Handler para botón "No": solo registra la baja del conductor, NO toca las asignaciones.
  // Las asignaciones quedan activas para que Onboarding/Logística las gestione después.
  const handleBajaSinFinalizar = async () => {
    if (!selectedConductor) return;

    setPendingBajaUpdate(true);
    try {
      // Solo actualizar el conductor a estado Baja
      await performConductorUpdate(formData.motivo_baja || 'Baja sin finalización de asignaciones');

      // Cerrar modales y refrescar
      setShowBajaConfirmModal(false);
      setAffectedAssignments([]);
      setShowEditModal(false);
      setSelectedConductor(null);
      resetForm();
      await loadConductores(true);

      // Registrar historial de baja
      registrarHistorialConductor({
        conductorId: selectedConductor.id,
        tipoEvento: 'baja',
        estadoAnterior: 'ACTIVO',
        estadoNuevo: 'BAJA',
        detalles: {
          nombre: `${selectedConductor.nombres} ${selectedConductor.apellidos}`,
          motivo_baja: formData.motivo_baja,
          fecha_terminacion: formData.fecha_terminacion,
          asignaciones_sin_finalizar: affectedAssignments?.length || 0,
          nota: 'Asignaciones no finalizadas - pendiente gestión por Onboarding/Logística',
        },
        modulo: 'conductores',
        sedeId: selectedConductor.sede_id,
      });

      // Nota: el registro en conductores_historial_bajas se hace dentro de performConductorUpdate()

      showSuccess("Baja registrada", "El conductor fue dado de baja. Las asignaciones quedan activas para gestión de Onboarding/Logística.");
    } catch (err: any) {
      Alerta.fire({
        icon: "error",
        title: "Error",
        text: err.message,
        confirmButtonColor: "#ff0033",
      });
    } finally {
      setPendingBajaUpdate(false);
    }
  };

  // Handler para confirmar baja con asignaciones
  const handleConfirmBaja = async (motivoBaja: string) => {
    if (!selectedConductor) return;

    setPendingBajaUpdate(true);
    try {
      // 1. Procesar cancelaciones de asignaciones
      await processConductorBaja(
        selectedConductor.id,
        `${selectedConductor.nombres} ${selectedConductor.apellidos}`,
        motivoBaja
      );

      // 2. Ejecutar actualización del conductor (incluyendo motivo)
      await performConductorUpdate(motivoBaja);

      // Cerrar modales y refrescar
      setShowBajaConfirmModal(false);
      setAffectedAssignments([]);
      setShowEditModal(false);
      setSelectedConductor(null);
      resetForm();
      await loadConductores(true);

      // Registrar historial de baja del conductor
      registrarHistorialConductor({
        conductorId: selectedConductor.id,
        tipoEvento: 'baja',
        estadoAnterior: 'ACTIVO',
        estadoNuevo: 'BAJA',
        detalles: {
          nombre: `${selectedConductor.nombres} ${selectedConductor.apellidos}`,
          motivo_baja: motivoBaja,
          fecha_terminacion: formData.fecha_terminacion,
          asignaciones_afectadas: affectedAssignments?.length || 0,
        },
        modulo: 'conductores',
        sedeId: selectedConductor.sede_id,
      });

      // Nota: el registro en conductores_historial_bajas se hace dentro de performConductorUpdate()

      showSuccess("Baja procesada", "El conductor y sus asignaciones fueron actualizados");
    } catch (err: any) {
      Alerta.fire({
        icon: "error",
        title: "Error",
        text: err.message,
        confirmButtonColor: "#ff0033",
      });
    } finally {
      setPendingBajaUpdate(false);
    }
  };

  const handleDelete = async () => {
    if (!canDelete) {
      Alerta.fire({
        icon: "error",
        title: "Sin permisos",
        text: "No tienes permisos para eliminar conductores",
        confirmButtonColor: "#ff0033",
      });
      return;
    }

    if (!selectedConductor) return;

    setSaving(true);
    try {
      // Verificar bloqueos antes de eliminar
      const bloqueos: string[] = [];

      // 1. Asignaciones activas o programadas
      const { data: asigActivas } = await (supabase as any)
        .from('asignaciones_conductores')
        .select('id, asignaciones(codigo, estado)')
        .eq('conductor_id', selectedConductor.id)
        .in('estado', ['asignado', 'activo']);
      const asigBloqueantes = (asigActivas || []).filter(
        (ac: any) => ac.asignaciones?.estado === 'activa' || ac.asignaciones?.estado === 'programado'
      );
      if (asigBloqueantes.length > 0) {
        const codigos = asigBloqueantes.map((a: any) => a.asignaciones?.codigo).filter(Boolean).join(', ');
        bloqueos.push(`Asignaciones activas/programadas: ${codigos}`);
      }

      // 2. Cobros fraccionados pendientes
      const { data: cobrosPend } = await (supabase as any)
        .from('cobros_fraccionados')
        .select('id')
        .eq('conductor_id', selectedConductor.id)
        .eq('aplicado', false)
        .limit(1);
      if (cobrosPend && cobrosPend.length > 0) {
        bloqueos.push('Cobros fraccionados pendientes de pago');
      }

      // 3. Garantia en curso
      const { data: garantiasAct } = await (supabase as any)
        .from('garantias_conductores')
        .select('id, estado')
        .eq('conductor_id', selectedConductor.id)
        .in('estado', ['en_curso', 'pendiente']);
      if (garantiasAct && garantiasAct.length > 0) {
        bloqueos.push('Garantia en curso o pendiente');
      }

      if (bloqueos.length > 0) {
        Alerta.fire({
          icon: 'warning',
          title: 'No se puede eliminar',
          html: `<div style="text-align:left;font-size:13px;">
            <p>Este conductor tiene referencias activas que deben resolverse primero:</p>
            <ul style="margin-top:8px;">${bloqueos.map(b => `<li style="margin-bottom:4px;">${b}</li>`).join('')}</ul>
          </div>`,
          confirmButtonColor: '#ff0033',
        });
        setSaving(false);
        return;
      }

      // Limpiar referencias en tablas hijas antes de eliminar
      await (supabase as any)
        .from('devoluciones')
        .update({ conductor_id: null, conductor_nombre: null })
        .eq('conductor_id', selectedConductor.id);

      await (supabase as any)
        .from('conductores_historial_bajas')
        .delete()
        .eq('conductor_id', selectedConductor.id);

      const { error: deleteError } = await supabase
        .from("conductores")
        .delete()
        .eq("id", selectedConductor.id);

      if (deleteError) throw deleteError;

      showSuccess("Conductor eliminado");
      setShowDeleteModal(false);
      setSelectedConductor(null);
      await loadConductores(true);
    } catch (err: any) {
      Alerta.fire({
        icon: "error",
        title: "Error",
        text: err.message,
        confirmButtonColor: "#ff0033",
      });
    } finally {
      setSaving(false);
    }
  };

  /**
   * Completa país y ciudad de los conductores que tienen coordenadas pero no
   * ciudad guardada (los cargados antes de sql/conductores_pais_ciudad.sql).
   * Usa las COORDENADAS y no el texto de la dirección: el texto suele estar
   * escrito a mano y el punto es confiable. UNA llamada a Google por conductor;
   * cada intento se marca en direccion_geocode_fecha para no repetirlo.
   * Respeta la sede seleccionada.
   */
  const completarPaisCiudadConductores = async () => {
    const pendientes: Array<{ id: string; direccion_lat: number; direccion_lng: number }> = [];
    const TAM_PAGINA = 1000;
    for (let desde = 0; ; desde += TAM_PAGINA) {
      const { data, error } = await aplicarFiltroSede(
        (supabase.from("conductores") as any)
          .select("id, direccion_lat, direccion_lng")
          .not("direccion_lat", "is", null)
          .not("direccion_lng", "is", null)
          .is("direccion_ciudad", null)
          .is("direccion_geocode_fecha", null)
          .order("id")
          .range(desde, desde + TAM_PAGINA - 1),
        "sede_id"
      );
      if (error) {
        showError("Error", `No se pudieron leer los conductores pendientes. ¿Se corrió sql/conductores_pais_ciudad.sql? (${error.message})`);
        return;
      }
      pendientes.push(...((data || []) as any[]));
      if (!data || data.length < TAM_PAGINA) break;
    }

    if (pendientes.length === 0) {
      Alerta.fire("Nada que completar", "Todos los conductores con ubicación de esta sede ya tienen país y ciudad.", "info");
      return;
    }

    const confirmacion = await Alerta.fire({
      icon: "warning",
      title: "Completar país y ciudad",
      html:
        `Se van a consultar <b>${pendientes.length}</b> conductores contra Google, a partir de sus coordenadas.<br><br>` +
        "Es <b>una llamada a Google por conductor</b>, una sola vez. Se puede detener en cualquier momento y lo ya procesado queda guardado.",
      showCancelButton: true,
      confirmButtonText: `Procesar ${pendientes.length}`,
      cancelButtonText: "Cancelar",
      confirmButtonColor: "#ff0033",
    });
    if (!confirmacion.isConfirmed) return;

    try {
      await cargarGoogleMaps();
    } catch {
      showError("Error", "No se pudo cargar Google Maps. Reintentá en un momento.");
      return;
    }

    let detenido = false;
    let terminado = false;
    Alerta.fire({
      title: "Completando país y ciudad",
      html: `<span id="pc-progreso">0 de ${pendientes.length}</span>`,
      confirmButtonText: "Detener",
      allowOutsideClick: false,
      allowEscapeKey: false,
    }).then(() => {
      if (!terminado) detenido = true;
    });

    let completados = 0;
    let sinCiudad = 0;
    let fallidos = 0;
    let errorGuardado: string | null = null;
    for (let i = 0; i < pendientes.length; i++) {
      if (detenido) break;
      const c = pendientes[i];
      let resultado = await ubicacionDesdeCoordenadas(c.direccion_lat, c.direccion_lng);
      // Rate limit de Google: hasta 3 reintentos con espera creciente.
      for (let intento = 0, espera = 500; !resultado.ok && resultado.reintentar && intento < 3; intento++, espera *= 2) {
        await new Promise((r) => setTimeout(r, espera));
        resultado = await ubicacionDesdeCoordenadas(c.direccion_lat, c.direccion_lng);
      }

      if (resultado.ok || !resultado.reintentar) {
        // Resultado definitivo (con o sin ciudad): se guarda y se marca el intento.
        const ubicacion = resultado.ok ? resultado.ubicacion : { pais: null, ciudad: null };
        const { error } = await (supabase.from("conductores") as any)
          .update({
            direccion_pais: ubicacion.pais,
            direccion_ciudad: ubicacion.ciudad,
            direccion_geocode_fecha: new Date().toISOString(),
          })
          .eq("id", c.id);
        if (error) {
          errorGuardado = error.message;
          break;
        }
        if (ubicacion.ciudad) completados++;
        else sinCiudad++;
      } else {
        // Transitorio que no se resolvió: NO se marca, queda para la próxima pasada.
        fallidos++;
      }

      const progreso = document.getElementById("pc-progreso");
      if (progreso) progreso.textContent = `${i + 1} de ${pendientes.length}`;
      await new Promise((r) => setTimeout(r, 60));
    }

    terminado = true;
    loadConductores(true);
    if (errorGuardado) {
      showError("Error", `Se detuvo el proceso al guardar: ${errorGuardado}`);
      return;
    }
    Alerta.fire({
      icon: detenido ? "info" : "success",
      title: detenido ? "Proceso detenido" : "Listo",
      html:
        `<b>${completados}</b> con país y ciudad<br>` +
        `<b>${sinCiudad}</b> donde Google no devolvió ciudad (no se reintentan)<br>` +
        `<b>${fallidos}</b> con error temporal (quedan pendientes para otra pasada)`,
    });
  };

  const openEditModal = async (conductor: ConductorWithRelations) => {
    // Cargar detalles completos para edición
    const fullConductor = await loadConductorDetails(conductor.id);
    if (!fullConductor) return;

    setSelectedConductor(fullConductor as any);

    // Extraer IDs de categorías de licencia si existen
    const categoriasIds = Array.isArray((fullConductor as any).licencias_categorias)
      ? (fullConductor as any).licencias_categorias.map((c: any) => c.id)
      : [];

    const fc = fullConductor as any;
    setFormData({
      nombres: fc.nombres,
      apellidos: fc.apellidos,
      numero_dni: fc.numero_dni || "",
      numero_cuit: fc.numero_cuit || "",
      cbu: fc.cbu || "",
      monotributo: fc.monotributo || false,
      motivo_sin_monotributo: fc.motivo_sin_monotributo || "",
      numero_licencia: fc.numero_licencia || "",
      licencia_categorias_ids: categoriasIds,
      licencia_vencimiento: fc.licencia_vencimiento || "",
      licencia_estado_id: fc.licencia_estado_id || "",
      licencia_tipo_id: fc.licencia_tipo_id || "",
      // Sin dato cargado: si tiene número de licencia, tiene licencia
      tiene_licencia: licenciaSiNo(fc.tiene_licencia) || (fc.numero_licencia ? "Si" : ""),
      categoria_licencia: fc.categoria_licencia || "",
      categoria_licencia_otra: fc.categoria_licencia_otra || "",
      fecha_categoria_licencia: fc.fecha_categoria_licencia || "",
      fecha_licencia_b1: fc.fecha_licencia_b1 || "",
      fecha_licencia_d1: fc.fecha_licencia_d1 || "",
      telefono_contacto: fc.telefono_contacto || "",
      telefono_secundario: "telefono_secundario" in fc ? ((fc as any).telefono_secundario || "") : undefined,
      correo_personal: "correo_personal" in fc ? ((fc as any).correo_personal || "") : undefined,
      guia: "guia" in fc ? ((fc as any).guia || "") : undefined,
      email: fc.email || "",
      direccion: fc.direccion || "",
      direccion_lat: fc.direccion_lat || null,
      direccion_lng: fc.direccion_lng || null,
      direccion_pais: fc.direccion_pais || null,
      direccion_ciudad: fc.direccion_ciudad || null,
      zona: fc.zona || "",
      fecha_nacimiento: fc.fecha_nacimiento || "",
      estado_civil_id: fc.estado_civil_id || "",
      nacionalidad_id: fc.nacionalidad_id || "",
      contacto_emergencia: fc.contacto_emergencia || "",
      telefono_emergencia: fc.telefono_emergencia || "",
      parentesco_emergencia: (fc as any).parentesco_emergencia || "",
      direccion_emergencia: (fc as any).direccion_emergencia || "",
      experiencia_previa: (fc as any).experiencia_previa || "",
      antecedentes_penales: fc.antecedentes_penales,
      cochera_propia: fc.cochera_propia,
      referido: fc.referido ?? null,
      embajador_id: fc.embajador_id || "",
      fecha_contratacion: fc.fecha_contratacion || "",
      fecha_reincorpoaracion: fc.fecha_reincorpoaracion || "",
      fecha_terminacion: fc.fecha_terminacion || "",
      motivo_baja: fc.motivo_baja || "",
      estado_id: fc.estado_id || "",
      preferencia_turno: fc.preferencia_turno || "SIN_PREFERENCIA",
      url_documentacion: fc.url_documentacion || "",
      numero_ibutton: fc.numero_ibutton || "",
      id_conversation: fc.id_conversation || "",
      intercom_id: fc.intercom_id || "",
      sede_id: fc.sede_id || "",
    });
    setShowEditModal(true);
  };

  const openDeleteModal = (conductor: ConductorWithRelations) => {
    setSelectedConductor(conductor);
    setShowDeleteModal(true);
  };

  const handleCrearIntercom = async (conductor: ConductorWithRelations) => {
    // 1. Obtener datos completos del conductor
    let condFull: any = null
    try {
      const { data, error: condErr } = await supabase
        .from('conductores')
        .select('*')
        .eq('id', conductor.id)
        .single()
      if (condErr) {
        showError('Error BD', `Error al consultar conductor: ${condErr.message}`)
        return
      }
      condFull = data
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      showError('Error', `Excepción al consultar conductor: ${msg}`)
      return
    }
    if (!condFull) {
      showError('Error', 'No se encontró el conductor en la base de datos')
      return
    }

    // 2. Verificar si ya tiene intercom_id (columna puede no existir en cache PostgREST)
    let intercomIdExistente: string | null = null
    try {
      const { data: icData } = await supabase.from('conductores').select('intercom_id').eq('id', conductor.id).single()
      intercomIdExistente = icData?.intercom_id || null
    } catch {
      // PostgREST aún no reconoce la columna, ignorar
    }

    // Si ya tiene intercom_id, el botón ya dice "Actualizar", no hace falta popup extra

    // 3. Validar campos mínimos
    const dniLimpio = String(condFull.numero_dni || '').replace(/[^0-9]/g, '')
    if (!dniLimpio) {
      showError('Error', 'El conductor no tiene DNI registrado')
      return
    }
    if (!condFull.telefono_contacto) {
      showError('Error', 'El conductor no tiene teléfono registrado')
      return
    }

    // 4. Obtener patente y compañero desde asignación activa
    let patente = 'N/A'
    let companero = 'N/A'
    try {
      const { data: asigData } = await supabase
        .from('asignaciones_conductores')
        .select(`conductor_id, horario, asignacion_id, asignaciones!inner (id, estado, vehiculos (patente))`)
        .eq('conductor_id', conductor.id)
        .in('asignaciones.estado', ['activo', 'activa'])
        .limit(1)
      if (asigData && asigData.length > 0) {
        const asig = asigData[0] as any
        patente = asig.asignaciones?.vehiculos?.patente || 'N/A'
        if (asig.asignacion_id) {
          const { data: companeros } = await supabase
            .from('asignaciones_conductores')
            .select('conductores (nombres, apellidos)')
            .eq('asignacion_id', asig.asignacion_id)
            .neq('conductor_id', conductor.id)
          if (companeros && companeros.length > 0) {
            const comp = (companeros[0] as any).conductores
            companero = comp ? `${comp.nombres} ${comp.apellidos}`.trim() : 'N/A'
          }
        }
      }
    } catch { /* sin asignación activa */ }

    // 5. Construir payload
    const nombreCompleto = `${condFull.nombres} ${condFull.apellidos}`.trim()
    const primerNombre = condFull.nombres
      ? condFull.nombres.split(/\s+/)[0].charAt(0).toUpperCase() + condFull.nombres.split(/\s+/)[0].slice(1).toLowerCase()
      : ''

    let turnoLabel = 'N/A'
    const turno = condFull.preferencia_turno || conductor.preferencia_turno
    if (turno === 'DIURNO' || turno === 'diurno') turnoLabel = 'Diurno'
    else if (turno === 'NOCTURNO' || turno === 'nocturno') turnoLabel = 'Nocturno'
    else if (turno === 'todo_dia' || turno === 'A_CARGO') turnoLabel = 'A Cargo'
    else if (turno === 'SIN_PREFERENCIA') turnoLabel = 'Sin Pref.'

    // Normalizar teléfono a formato E.164 para Intercom (+549XXXXXXXXXX)
    let telefonoNorm = String(condFull.telefono_contacto || '').replace(/[^0-9+]/g, '')
    // Si ya viene con + y tiene al menos 12 dígitos, dejarlo
    if (telefonoNorm.startsWith('+') && telefonoNorm.length >= 13) {
      // ya está en formato internacional, ok
    } else {
      // Quitar el + si quedó
      telefonoNorm = telefonoNorm.replace(/\+/g, '')
      // Si empieza con 549 y tiene 13 dígitos, ya es correcto
      if (telefonoNorm.startsWith('549') && telefonoNorm.length === 13) {
        telefonoNorm = '+' + telefonoNorm
      }
      // Si empieza con 54 (sin el 9), agregar 9 para celular
      else if (telefonoNorm.startsWith('54') && telefonoNorm.length >= 12) {
        telefonoNorm = '+' + telefonoNorm
      }
      // Si empieza con 0 (prefijo local), quitar 0 y agregar +54
      else if (telefonoNorm.startsWith('0')) {
        telefonoNorm = '+54' + telefonoNorm.substring(1)
      }
      // Si empieza con 15 (celular viejo), quitar 15 y agregar +5411
      else if (telefonoNorm.startsWith('15') && telefonoNorm.length <= 10) {
        telefonoNorm = '+5411' + telefonoNorm.substring(2)
      }
      // Si tiene 10 dígitos (ej: 1136679706), agregar +54
      else if (telefonoNorm.length === 10) {
        telefonoNorm = '+54' + telefonoNorm
      }
      // Si tiene 8-9 dígitos (ej: 36679706), asumir Buenos Aires, agregar +5411
      else if (telefonoNorm.length >= 8 && telefonoNorm.length <= 9) {
        telefonoNorm = '+5411' + telefonoNorm
      }
      // Cualquier otro caso, agregar +54 y esperar lo mejor
      else {
        telefonoNorm = '+54' + telefonoNorm
      }
    }

    const payload = {
      conductor_id: conductor.id,
      email: `dni_${dniLimpio}@toshify.com`,
      name: nombreCompleto,
      user_id: dniLimpio,
      phone: telefonoNorm,
      patente,
      turno: turnoLabel,
      companero,
      direccion: condFull.direccion || 'N/A',
      tiempo_de_antiguedad: condFull.fecha_contratacion || 'N/A',
      dni: dniLimpio,
      primer_nombre: primerNombre,
    }

    // 6. Mostrar preview en tabla
    const filas = [
      ['Email', payload.email],
      ['Nombre', payload.name],
      ['User ID (DNI)', payload.user_id],
      ['Teléfono', payload.phone],
      ['Patente', payload.patente || 'N/A'],
      ['Turno', payload.turno],
      ['Compañero', payload.companero],
      ['Dirección', payload.direccion],
      ['Antigüedad', payload.tiempo_de_antiguedad],
      ['DNI', payload.dni],
      ['Primer Nombre', payload.primer_nombre],
    ]

    const tablaHtml = `<table style="width:100%;border-collapse:collapse;font-size:13px;text-align:left"><thead><tr style="background:#f1f5f9"><th style="padding:8px 10px;border-bottom:2px solid #e2e8f0;font-weight:600;color:#475569">Campo</th><th style="padding:8px 10px;border-bottom:2px solid #e2e8f0;font-weight:600;color:#475569">Valor</th></tr></thead><tbody>${filas.map(([campo, valor], idx) => `<tr style="background:${idx % 2 === 0 ? '#fff' : '#f8fafc'}"><td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;color:#64748b;white-space:nowrap">${campo}</td><td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;color:#1e293b;word-break:break-all">${valor || '<span style="color:#94a3b8">-</span>'}</td></tr>`).join('')}</tbody></table>`

    const confirm = await Alerta.fire({
      icon: 'info',
      title: intercomIdExistente ? 'Actualizar contacto en Intercom' : 'Crear contacto en Intercom',
      html: tablaHtml,
      width: 520,
      showCancelButton: true,
      confirmButtonText: intercomIdExistente ? 'Actualizar' : 'Crear en Intercom',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#2563eb',
    })
    if (!confirm.isConfirmed) return

    // 7. Enviar a la API
    Alerta.fire({ title: intercomIdExistente ? 'Actualizando contacto...' : 'Creando contacto...', allowOutsideClick: false, didOpen: () => Alerta.showLoading() })

    const result = await createIntercomContact(payload)

    Alerta.close()

    if (!result.success) {
      showError('Error', result.error || 'Error desconocido')
      return
    }

    // 8. Guardar intercom_id en la BD
    if (result.intercom_id) {
      await supabase
        .from('conductores')
        .update({ intercom_id: result.intercom_id, intercom_status: result.status || 'Creado' })
        .eq('id', conductor.id)
    }

    const label = result.status === 'Actualizado' ? 'Contacto actualizado' : 'Contacto creado'
    showSuccess(`${label} en Intercom`)

    await loadConductores(true)
  }

  const resetForm = () => {
    setFormData({
      nombres: "",
      apellidos: "",
      numero_dni: "",
      numero_cuit: "",
      cbu: "",
      monotributo: false,
      motivo_sin_monotributo: "",
      numero_licencia: "",
      licencia_categorias_ids: [],
      licencia_vencimiento: "",
      licencia_estado_id: "",
      licencia_tipo_id: "",
      tiene_licencia: "",
      categoria_licencia: "",
      categoria_licencia_otra: "",
      fecha_categoria_licencia: "",
      fecha_licencia_b1: "",
      fecha_licencia_d1: "",
      telefono_contacto: "",
      telefono_secundario: undefined,
      correo_personal: undefined,
      guia: undefined,
      email: "",
      direccion: "",
      direccion_lat: null,
      direccion_lng: null,
      direccion_pais: null,
      direccion_ciudad: null,
      zona: "",
      fecha_nacimiento: "",
      estado_civil_id: "",
      nacionalidad_id: "",
      contacto_emergencia: "",
      telefono_emergencia: "",
      parentesco_emergencia: "",
      direccion_emergencia: "",
      experiencia_previa: "",
      antecedentes_penales: false,
      cochera_propia: false,
      referido: null,
      embajador_id: "",
      fecha_contratacion: "",
      fecha_reincorpoaracion: "",
      fecha_terminacion: "",
      motivo_baja: "",
      estado_id: estadosConductor.find(e => e.codigo?.toLowerCase() === 'activo')?.id || "",
      preferencia_turno: "SIN_PREFERENCIA",
      url_documentacion: "",
      numero_ibutton: "",
      id_conversation: "",
      intercom_id: "",
      sede_id: "",
    });
  };

  const getEstadoBadgeClass = (estado: string) => {
    switch (estado) {
      case "activo":
        return "badge-available";
      case "inactivo":
        return "badge-inactive";
      case "suspendido":
        return "badge-maintenance";
      default:
        return "badge-inactive";
    }
  };

  const getEstadoLabel = (estado: string) => {
    switch (estado) {
      case "activo":
        return "Activo";
      case "inactivo":
        return "Inactivo";
      case "suspendido":
        return "Suspendido";
      default:
        return estado;
    }
  };

  // Valores únicos para filtros tipo Excel
  const nombresUnicos = useMemo(() => {
    const nombres = conductores.map(c => `${c.nombres} ${c.apellidos}`).filter(Boolean);
    return [...new Set(nombres)].sort();
  }, [conductores]);



  const turnosUnicos = ['DIURNO', 'NOCTURNO', 'SIN_PREFERENCIA', 'A_CARGO'];
  const turnoLabels: Record<string, string> = {
    'DIURNO': 'Diurno',
    'NOCTURNO': 'Nocturno',
    'SIN_PREFERENCIA': 'Sin Preferencia',
    'A_CARGO': 'A Cargo'
  };

  // Filtrar conductores según filtros de columna Y stat cards (ambos se aplican)
  const filteredConductores = useMemo(() => {
    // ─── Sets para O(1) lookup — antes: .includes() O(k) por cada conductor ────
    const nombreSet = new Set(nombreFilter)
    const dniSet = new Set(dniFilter)
    const cbuSet = new Set(cbuFilter)
    const estadoSet = new Set(estadoFilter)
    const turnoSet = new Set(turnoFilter)
    const categoriaSet = new Set(categoriaFilter)
    const asignacionSet = new Set(asignacionFilter)
    const companeroSet = new Set(companeroFilter)
    const statCardEstadoSet = new Set(statCardEstadoFilter)
    const statCardAsigSet = new Set(statCardAsignacionFilter)

    // Calcular fechas de licencia UNA sola vez (no por conductor)
    const hoyStr = hoyART()
    const enXDiasStr = sumarDiasISO(hoyStr, DIAS_LICENCIA_POR_VENCER)
    const { inicio: inicioSemana, fin: finSemana } = (statCardEstadoSet.has('BAJA') || statCardEstadoFilter.length > 0)
      ? getWeekRange(true)
      : { inicio: new Date(0), fin: new Date(0) }

    // ─── Una sola pasada O(n) con early-return — antes: 8+ pasadas O(n) cada una ─
    const result = conductores.filter(c => {
      const estadoCodigo = c.conductores_estados?.codigo || ''
      const estadoCodigoLower = estadoCodigo.toLowerCase()
      const tieneAsignacion = !!(c as any).vehiculo_asignado
      const esActivo = estadoCodigoLower === 'activo'

      // Filtros de columna
      if (nombreSet.size > 0 && !nombreSet.has(`${c.nombres} ${c.apellidos}`)) return false
      if (dniSet.size > 0 && !dniSet.has(c.numero_dni || '')) return false
      if (cbuSet.size > 0 && !cbuSet.has(c.numero_cuit || '')) return false
      if (estadoSet.size > 0 && !estadoSet.has(estadoCodigo)) return false
      if (turnoSet.size > 0 && !turnoSet.has((c as any).preferencia_turno || 'SIN_PREFERENCIA')) return false
      if (licenciaCatFilter.length > 0 && !licenciaCatFilter.includes(grupoLicencia((c as any).categoria_licencia))) return false
      if (categoriaSet.size > 0) {
        const cats = c.licencias_categorias
        if (!Array.isArray(cats) || cats.length === 0) return false
        if (!cats.some((cat: any) => categoriaSet.has(cat.codigo))) return false
      }
      if (asignacionSet.size > 0) {
        const okAsignado = asignacionSet.has('asignado') && tieneAsignacion && esActivo
        const okDisponible = asignacionSet.has('disponible') && !tieneAsignacion && esActivo
        if (!okAsignado && !okDisponible) return false
      }
      if (companeroSet.size > 0) {
        // 'na' cubre tanto vehículo a cargo como conductor sin asignación activa.
        if (!companeroSet.has((c as any).companero_estado || 'na')) return false
      }
      if (guiaFilter.length > 0) {
        if (!guiaFilter.includes((c as any).guia || 'Sin capitán')) return false
      }
      if (telefonoFilter.length > 0) {
        if (!telefonoFilter.includes((c as any).telefono_contacto || '')) return false
      }
      if (vencimientoFilter.length > 0) {
        // Vencimientos: solo activos con vehículo asignado (mismo criterio que las cards)
        if (!esActivo || !tieneAsignacion) return false
        const venc = c.licencia_vencimiento
        let categoria = 'sin_fecha'
        if (venc) {
          const fechaVenc = String(venc).slice(0, 10)
          if (fechaVenc < hoyStr) categoria = 'vencido'
          else if (fechaVenc <= enXDiasStr) categoria = 'por_vencer'
          else categoria = 'vigente'
        }
        if (!vencimientoFilter.includes(categoria)) return false
      }
      if (licenciaVencerFilter || statCardLicenciaFilter) {
        // Activos con vehículo asignado; fechas comparadas igual que el conteo de la card
        if (!esActivo || !tieneAsignacion || !c.licencia_vencimiento) return false
        if (!(c.licencia_vencimiento >= hoyStr && c.licencia_vencimiento <= enXDiasStr)) return false
      }

      // Filtros de stat cards
      if (statCardEstadoSet.size > 0) {
        if (statCardEstadoSet.has('BAJA')) {
          if (estadoCodigo.toUpperCase() !== 'BAJA' || !c.fecha_terminacion) return false
          const fechaBaja = new Date(c.fecha_terminacion + 'T12:00:00')
          if (!(fechaBaja >= inicioSemana && fechaBaja <= finSemana)) return false
        } else {
          if (!statCardEstadoSet.has(estadoCodigo)) return false
        }
      }
      if (statCardAsigSet.size > 0) {
        const okAsignado = statCardAsigSet.has('asignado') && tieneAsignacion && esActivo
        const okDisponible = statCardAsigSet.has('disponible') && !tieneAsignacion && esActivo
        if (!okAsignado && !okDisponible) return false
      }
      if (statCardLicenciaVencidaFilter) {
        // Activos con vehículo asignado (mismo criterio que el conteo de la card)
        if (!esActivo || !tieneAsignacion) return false
        if (!c.licencia_vencimiento || c.licencia_vencimiento >= hoyStr) return false
      }

      return true
    })

    // Ordenar: primero activos, luego baja
    return result.sort((a, b) => {
      const estadoA = a.conductores_estados?.codigo?.toLowerCase();
      const estadoB = b.conductores_estados?.codigo?.toLowerCase();
      const prioridadA = estadoA === 'activo' ? 0 : estadoA === 'baja' ? 1 : 2;
      const prioridadB = estadoB === 'activo' ? 0 : estadoB === 'baja' ? 1 : 2;
      return prioridadA - prioridadB;
    });
  }, [conductores, nombreFilter, dniFilter, cbuFilter, estadoFilter, turnoFilter, categoriaFilter, licenciaCatFilter, asignacionFilter, companeroFilter, telefonoFilter, guiaFilter, vencimientoFilter, licenciaVencerFilter, statCardEstadoFilter, statCardAsignacionFilter, statCardLicenciaFilter, statCardLicenciaVencidaFilter]);

  // Obtener lista única de estados para el filtro
  const uniqueEstados = useMemo(() => {
    const estados = new Map<string, string>();

    conductores.forEach(c => {
      if (c.conductores_estados?.codigo) {
        // Usar el helper para display consistente en el filtro
        estados.set(c.conductores_estados.codigo, getEstadoConductorDisplay(c.conductores_estados));
      }
    });

    return Array.from(estados.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [conductores]);

  const uniqueGuias = useMemo(() => {
    const guias = new Set<string>()
    conductores.forEach(c => guias.add((c as any).guia || 'Sin capitán'))
    return Array.from(guias).sort((a, b) => (a === 'Sin capitán' ? 1 : b === 'Sin capitán' ? -1 : a.localeCompare(b, 'es')))
  }, [conductores])

  const uniqueTelefonos = useMemo(() => {
    const tels = new Set<string>()
    conductores.forEach(c => {
      if ((c as any).telefono_contacto) tels.add((c as any).telefono_contacto)
    })
    return Array.from(tels).sort()
  }, [conductores])

  // ─── Descargar Excel ───────────────────────────────────────────────────────
  // Se exporta TODO lo que pasa los filtros activos, no la página visible:
  //   - filtros de columna + stat cards  →  filteredConductores
  //   - buscador global del DataTable    →  conductoresVisibles (onFilteredDataChange)
  // conductoresVisibles ya es un subconjunto de filteredConductores, por eso
  // manda cuando existe.
  const filasAExportar = conductoresVisibles ?? filteredConductores;

  const handleDescargarExcel = async () => {
    if (exportando) return;
    if (filasAExportar.length === 0) {
      Alerta.fire("Sin datos", "No hay conductores para exportar con los filtros actuales", "info");
      return;
    }

    setExportando(true);
    try {
      // Los campos del modal de detalle no están en la grilla: se traen acá por
      // IDs, en lotes, solo para las filas que se van a exportar.
      const ids = filasAExportar.map((c) => c.id);
      const detallesMap = new Map<string, any>();

      for (let i = 0; i < ids.length; i += EXPORT_CHUNK_IDS) {
        const lote = ids.slice(i, i + EXPORT_CHUNK_IDS);
        const { data, error: detalleError } = await supabase
          .from("conductores")
          .select(`
            id,
            numero_ibutton,
            monotributo,
            fecha_nacimiento,
            cbu,
            numero_licencia,
            tiene_licencia,
            categoria_licencia,
            categoria_licencia_otra,
            fecha_categoria_licencia,
            fecha_licencia_b1,
            fecha_licencia_d1,
            email,
            direccion,
            contacto_emergencia,
            telefono_emergencia,
            antecedentes_penales,
            cochera_propia,
            fecha_reincorpoaracion,
            url_documentacion,
            estados_civiles (descripcion),
            nacionalidades (descripcion),
            licencias_estados (descripcion),
            licencias_tipos (descripcion),
            sedes (nombre)
          `)
          .in("id", lote);

        if (detalleError) throw detalleError;
        for (const row of (data || []) as any[]) detallesMap.set(row.id, row);
      }

      const dataExport = filasAExportar.map((c: any) => {
        const d = detallesMap.get(c.id) || {};
        const estadoCodigo = (c.conductores_estados?.codigo || "").toLowerCase();
        const esBaja = estadoCodigo === "baja" || estadoCodigo.includes("baja");
        // Un conductor de baja no muestra asignación en la grilla aunque queden
        // datos viejos: el export replica ese criterio.
        const vehiculo = esBaja ? null : c.vehiculo_asignado;

        let asignacion = "-";
        if (vehiculo) asignacion = "Asignado";
        else if (estadoCodigo === "activo") asignacion = "Disponible";

        const categorias = Array.isArray(c.licencias_categorias)
          ? c.licencias_categorias.map((cat: any) => cat?.codigo).filter(Boolean).join(", ")
          : "";

        return {
          "Nombres": c.nombres || "",
          "Apellidos": c.apellidos || "",
          "DNI": c.numero_dni || "",
          "CUIT": c.numero_cuit || "",
          "Nro. iButton": d.numero_ibutton || "",
          "Monotributo": d.monotributo ? "Sí" : "No",
          "Fecha Nacimiento": formatFechaExport(d.fecha_nacimiento),
          "Nacionalidad": d.nacionalidades?.descripcion || "",
          "Estado Civil": d.estados_civiles?.descripcion || "",
          "Zona": vehiculo?.zona_asignacion || c.zona || "",
          "Sede": d.sedes?.nombre || "",
          "CBU": d.cbu || "",
          "¿Tiene Licencia?": d.tiene_licencia || "",
          "Nro. Licencia": d.numero_licencia || "",
          "Categoría": d.categoria_licencia === "Otros" ? `Otros: ${d.categoria_licencia_otra || ""}` : d.categoria_licencia || "",
          "Obtención Categoría": formatFechaExport(d.fecha_categoria_licencia),
          "Obtención B1": formatFechaExport(d.fecha_licencia_b1),
          "Obtención D1": formatFechaExport(d.fecha_licencia_d1),
          "Categorías (histórico)": categorias,
          "Vencimiento Licencia": formatFechaExport(c.licencia_vencimiento),
          "Estado Licencia": d.licencias_estados?.descripcion || "",
          "Tipo Licencia": d.licencias_tipos?.descripcion || "",
          "Teléfono": c.telefono_contacto || "",
          "Capitán": (c as any).guia || "",
          "Email": d.email || "",
          "Dirección": d.direccion || "",
          "Contacto Emergencia": d.contacto_emergencia || "",
          "Teléfono Emergencia": d.telefono_emergencia || "",
          "Estado": getEstadoConductorDisplay(c.conductores_estados),
          "Turno": formatTurnoExport(c.preferencia_turno, vehiculo?.turno_asignacion),
          "Asignación": asignacion,
          "Patente": vehiculo?.patente || "",
          "Vehículo": vehiculo ? `${vehiculo.marca || ""} ${vehiculo.modelo || ""}`.trim() : "",
          "Fecha Incorporación": formatFechaExport(c.fecha_contratacion),
          "Fecha Reincorporación": formatFechaExport(d.fecha_reincorpoaracion),
          "Fecha Terminación": formatFechaExport(c.fecha_terminacion),
          "Motivo Baja": c.motivo_baja || "",
          "Antecedentes Penales": d.antecedentes_penales ? "Sí" : "No",
          "Cochera Propia": d.cochera_propia ? "Sí" : "No",
          "Fecha Creación": formatFechaExport(c.created_at),
          "Link Documentación": d.url_documentacion || "",
        };
      });

      const ws = XLSX.utils.json_to_sheet(dataExport);
      ws["!cols"] = [
        { wch: 20 }, // Nombres
        { wch: 20 }, // Apellidos
        { wch: 12 }, // DNI
        { wch: 14 }, // CUIT
        { wch: 14 }, // Nro. iButton
        { wch: 12 }, // Monotributo
        { wch: 16 }, // Fecha Nacimiento
        { wch: 14 }, // Nacionalidad
        { wch: 14 }, // Estado Civil
        { wch: 12 }, // Zona
        { wch: 16 }, // Sede
        { wch: 24 }, // CBU
        { wch: 14 }, // Nro. Licencia
        { wch: 18 }, // Categorías
        { wch: 20 }, // Vencimiento Licencia
        { wch: 16 }, // Estado Licencia
        { wch: 16 }, // Tipo Licencia
        { wch: 16 }, // Teléfono
        { wch: 28 }, // Email
        { wch: 34 }, // Dirección
        { wch: 22 }, // Contacto Emergencia
        { wch: 18 }, // Teléfono Emergencia
        { wch: 14 }, // Estado
        { wch: 12 }, // Turno
        { wch: 12 }, // Asignación
        { wch: 10 }, // Patente
        { wch: 22 }, // Vehículo
        { wch: 18 }, // Fecha Incorporación
        { wch: 20 }, // Fecha Reincorporación
        { wch: 18 }, // Fecha Terminación
        { wch: 28 }, // Motivo Baja
        { wch: 18 }, // Antecedentes Penales
        { wch: 14 }, // Cochera Propia
        { wch: 14 }, // Fecha Creación
        { wch: 40 }, // Link Documentación
      ];

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Conductores");

      const fecha = hoyART();
      XLSX.writeFile(wb, `Conductores_${fecha}.xlsx`);

      showSuccess(`${dataExport.length} conductores exportados`);
    } catch (err: any) {
      showError("Error", err?.message || "No se pudo generar el archivo");
    } finally {
      setExportando(false);
    }
  };

  // Handler para abrir detalles de un conductor (usado en tabla y acciones)
  const handleOpenDetails = async (conductorId: string) => {
    const fullDetails = await loadConductorDetails(conductorId);
    if (fullDetails) {
      setSelectedConductor(fullDetails as any);
      setShowDetailsModal(true);
    }
  };

  // Definir columnas para TanStack Table
  const columns = useMemo<ColumnDef<ConductorWithRelations>[]>(
    () => [
      {
        // Primera columna y angosta (pedido 2026-10-28): dd/mm/aa
        accessorKey: "created_at",
        header: "Creación",
        size: 84,
        maxSize: 90,
        cell: ({ getValue }) => {
          const val = getValue() as string;
          if (!val) return "-";
          return (
            <span style={{ fontSize: '12px', whiteSpace: 'nowrap' }}>
              {formatFecha(val)}
            </span>
          );
        },
        enableSorting: true,
      },
      {
        accessorKey: "nombres",
        header: () => (
          <ExcelColumnFilter
            label="Conductor"
            options={nombresUnicos}
            selectedValues={nombreFilter}
            onSelectionChange={setNombreFilter}
            filterId="nombre"
            openFilterId={openColumnFilter}
            onOpenChange={setOpenColumnFilter}
          />
        ),
        cell: ({ row }) => (
          <div style={{ textAlign: 'left' }}>
            <a
              href={`/conductores?id=${row.original.id}`}
              onClick={(e) => {
                if (!e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) {
                  e.preventDefault();
                  handleOpenDetails(row.original.id);
                }
              }}
              style={{ textTransform: 'uppercase', fontWeight: 700, color: 'inherit', textDecoration: 'none', display: 'block' }}
            >
              {`${row.original.nombres} ${row.original.apellidos}`}
            </a>
            <span style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>
              {row.original.numero_dni || '-'} · {row.original.numero_cuit || '-'}
            </span>
          </div>
        ),
        enableSorting: true,
      },
      {
        accessorKey: "preferencia_turno",
        header: () => (
          <ExcelColumnFilter
            label="Turno"
            options={turnosUnicos.map(turno => ({ value: turno, label: turnoLabels[turno] || turno }))}
            selectedValues={turnoFilter}
            onSelectionChange={setTurnoFilter}
            filterId="turno"
            openFilterId={openColumnFilter}
            onOpenChange={setOpenColumnFilter}
          />
        ),
        cell: ({ row, getValue }) => {
          // Turno real de la asignación activa; si no tiene, su preferencia
          const turnoAsignacion = (row.original as any).vehiculo_asignado?.turno_asignacion;
          return <TurnoBadge turno={turnoAsignacion || (getValue() as string)} />;
        },
        enableSorting: true,
      },
      {
        id: "app",
        header: "App",
        // Cabify / DiDi / ambos (semana actual, ver appsPagoService)
        accessorFn: (row) => etiquetasApps(appsPorConductor.get(row.id)).join(' y ') || '',
        cell: ({ row }) => <AppBadges apps={appsPorConductor.get(row.original.id)} size="xs" sinDato="-" />,
        enableSorting: true,
      },
      {
        // Categoría de licencia actual (B1 / D1 / Otros con su detalle)
        id: "licencia_categoria",
        accessorFn: (row) => grupoLicencia((row as any).categoria_licencia),
        header: () => (
          <ExcelColumnFilter
            label="Licencia"
            options={['B1', 'D1', 'Otros', 'Sin dato']}
            selectedValues={licenciaCatFilter}
            onSelectionChange={setLicenciaCatFilter}
            filterId="licencia_categoria"
            openFilterId={openColumnFilter}
            onOpenChange={setOpenColumnFilter}
          />
        ),
        cell: ({ row }) => (
          <LicenciaBadge
            categoria={(row.original as any).categoria_licencia}
            otra={(row.original as any).categoria_licencia_otra}
            sinDato="-"
          />
        ),
        enableSorting: true,
      },
      {
        accessorKey: "licencia_vencimiento",
        header: () => (
          <ExcelColumnFilter
            label="F. Venc. Licencia"
            options={['Vencido', 'Por vencer', 'Vigente', 'Sin fecha']}
            selectedValues={vencimientoFilter.map(v => v === 'vencido' ? 'Vencido' : v === 'por_vencer' ? 'Por vencer' : v === 'vigente' ? 'Vigente' : 'Sin fecha')}
            onSelectionChange={(vals) => setVencimientoFilter(vals.map(v => v === 'Vencido' ? 'vencido' : v === 'Por vencer' ? 'por_vencer' : v === 'Vigente' ? 'vigente' : 'sin_fecha'))}
            filterId="vencimiento"
            openFilterId={openColumnFilter}
            onOpenChange={setOpenColumnFilter}
          />
        ),
        cell: ({ row, getValue }) => {
          // No mostrar vencimiento para conductores de baja
          const estadoCodigo = row.original.conductores_estados?.codigo?.toLowerCase();
          if (estadoCodigo === 'baja') return '-';
          const fecha = getValue() as string;
          if (!fecha) return '-';
          return formatFecha(fecha);
        },
        enableSorting: true,
      },
      {
        accessorKey: "telefono_contacto",
        header: () => (
          <ExcelColumnFilter
            label="Teléfono"
            options={uniqueTelefonos}
            selectedValues={telefonoFilter}
            onSelectionChange={setTelefonoFilter}
            filterId="telefono"
            openFilterId={openColumnFilter}
            onOpenChange={setOpenColumnFilter}
          />
        ),
        cell: ({ getValue }) => (getValue() as string) || "-",
        enableSorting: true,
      },
      {
        id: "guia",
        accessorFn: (row) => (row as any).guia || "",
        header: () => (
          <ExcelColumnFilter
            label="Capitán"
            options={uniqueGuias}
            selectedValues={guiaFilter}
            onSelectionChange={setGuiaFilter}
            filterId="guia"
            openFilterId={openColumnFilter}
            onOpenChange={setOpenColumnFilter}
          />
        ),
        cell: ({ getValue }) => (getValue() as string) || "-",
        enableSorting: true,
      },
      {
        accessorKey: "zona",
        header: "Zona",
        cell: ({ row, getValue }) => {
          const vehiculoAsignado = (row.original as any).vehiculo_asignado;
          const zonaAsignacion = vehiculoAsignado?.zona_asignacion;
          if (zonaAsignacion) return zonaAsignacion;
          return (getValue() as string) || "-";
        },
        enableSorting: true,
      },
      {
        accessorKey: "conductores_estados.codigo",
        header: () => (
          <ExcelColumnFilter
            label="Estado"
            options={uniqueEstados.map(([codigo, descripcion]) => ({ value: codigo, label: descripcion }))}
            selectedValues={estadoFilter}
            onSelectionChange={setEstadoFilter}
            filterId="estado"
            openFilterId={openColumnFilter}
            onOpenChange={setOpenColumnFilter}
          />
        ),
        cell: ({ row }) => {
          const estado = row.original.conductores_estados;
          if (!estado?.codigo) return "-";
          const codigoLower = estado.codigo.toLowerCase();

          let badgeClass = "dt-badge dt-badge-solid-blue";
          if (codigoLower === "baja") {
            badgeClass = "dt-badge dt-badge-solid-gray";
          } else if (codigoLower === "activo") {
            badgeClass = "dt-badge dt-badge-solid-green";
          }

          const fechaTerminacion = (row.original as any).fecha_terminacion;
          const esBaja = codigoLower === "baja";

          return (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '2px' }}>
              <span className={badgeClass}>{getEstadoConductorDisplay(estado)}</span>
              {esBaja && fechaTerminacion && (
                <span style={{ fontSize: '10px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                  {formatFecha(String(fechaTerminacion).substring(0, 10))}
                </span>
              )}
            </div>
          );
        },
        enableSorting: true,
        // Ordena por fecha de baja (pedido 2026-10-28): las bajas por su fecha y,
        // a igual fecha o sin baja, por estado.
        sortingFn: (a, b) => {
          const fechaBaja = (r: typeof a) => {
            const codigo = (r.original.conductores_estados?.codigo || '').toLowerCase();
            return codigo === 'baja' ? String((r.original as any).fecha_terminacion || '') : '';
          };
          const fa = fechaBaja(a);
          const fb = fechaBaja(b);
          if (fa !== fb) return fa < fb ? -1 : 1;
          return String(a.original.conductores_estados?.codigo || '').localeCompare(String(b.original.conductores_estados?.codigo || ''));
        },
      },

      // Motivo de baja: solo cuando el filtro de Estado muestra únicamente bajas
      ...(estadoFilter.length > 0 && estadoFilter.every(e => e.toLowerCase() === 'baja')
        ? [{
            id: 'motivo_baja',
            accessorFn: (row: ConductorWithRelations) => ((row as any).motivo_baja as string | null) || '',
            header: 'Motivo de baja',
            size: 220,
            cell: ({ getValue }: { getValue: () => unknown }) => {
              const motivo = String(getValue() || '').trim();
              if (!motivo) return <span style={{ color: 'var(--text-tertiary)' }}>-</span>;
              return (
                <span
                  title={motivo}
                  style={{
                    fontSize: '12px',
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                    maxWidth: '240px',
                    whiteSpace: 'normal',
                  }}
                >
                  {motivo}
                </span>
              );
            },
            enableSorting: true,
          } as ColumnDef<ConductorWithRelations>]
        : []),

      {
        id: "vehiculo_asignado",
        header: () => (
          <ExcelColumnFilter
            label="Asignación"
            options={[{ value: 'asignado', label: 'Asignados' }, { value: 'disponible', label: 'Disponibles' }]}
            selectedValues={asignacionFilter}
            onSelectionChange={setAsignacionFilter}
            filterId="asignacion"
            openFilterId={openColumnFilter}
            onOpenChange={setOpenColumnFilter}
          />
        ),
        cell: ({ row }) => {
          const estadoCodigo = (row.original as any).conductores_estados?.codigo?.toLowerCase() || '';
          const isBaja = estadoCodigo === 'baja' || estadoCodigo.includes('baja');
          
          // Si está de baja, no mostrar asignación (aunque tenga datos viejos)
          if (isBaja) {
            return <span className="vehiculo-cell-na">-</span>;
          }
          
          const vehiculo = (row.original as any).vehiculo_asignado;
          if (vehiculo) {
            return (
              <div className="vehiculo-cell">
                <div><PatenteBadge patente={vehiculo.patente} size="sm" /></div>
                <div className="vehiculo-cell-info">
                  {vehiculo.marca} {vehiculo.modelo}
                </div>
              </div>
            );
          }
          // Mostrar "Disponible" si está activo y no tiene asignación
          const isActivo = estadoCodigo === 'activo';
          if (isActivo) {
            return <span className="dt-badge dt-badge-green">Disponible</span>;
          }
          return <span className="vehiculo-cell-na">-</span>;
        },
        enableSorting: false,
      },

      {
        id: "companero",
        header: () => (
          <ExcelColumnFilter
            label="Compañero"
            options={[{ value: 'si', label: 'Con compañero' }, { value: 'no', label: 'Sin compañero' }, { value: 'na', label: 'No aplica' }]}
            selectedValues={companeroFilter}
            onSelectionChange={setCompaneroFilter}
            filterId="companero"
            openFilterId={openColumnFilter}
            onOpenChange={setOpenColumnFilter}
          />
        ),
        // "Sí" / "No" sólo tiene sentido en un vehículo POR TURNO, donde el
        // compañero es quien cubre el turno complementario. En A Cargo lo maneja
        // un solo conductor, y sin asignación activa no hay nada que compartir:
        // ambos casos son "N/A".
        cell: ({ row }) => {
          const estado = (row.original as any).companero_estado as EstadoCompanero | undefined;
          if (estado === 'si') {
            return <span className="dt-badge dt-badge-green" title="El turno complementario está cubierto">Sí</span>;
          }
          if (estado === 'no') {
            return <span className="dt-badge dt-badge-red" title="Vehículo por turno con el turno complementario vacío">No</span>;
          }
          return <span className="dt-badge dt-badge-gray" title="Vehículo a cargo o sin asignación activa: no aplica">N/A</span>;
        },
        enableSorting: false,
      },
      {
        id: "acciones",
        header: 'Acciones',
        cell: ({ row }) => {
          // Usar `url_documentacion` (campo canónico) en lugar de `drive_folder_url` (legacy),
          // para que coincida con el botón "Ver documentos" del modal de detalle.
          const driveUrl = (row.original as any).url_documentacion;
          
          return (
            <ActionsMenu
              actions={[
                {
                  icon: <Eye size={15} />,
                  label: 'Ver detalles',
                  onClick: () => handleOpenDetails(row.original.id)
                },
                {
                  icon: <Edit2 size={15} />,
                  label: 'Editar',
                  onClick: () => openEditModal(row.original),
                  disabled: !canUpdate,
                  variant: 'info'
                },
                {
                  icon: driveUrl ? <FolderOpen size={15} /> : <FolderPlus size={15} />,
                  label: driveUrl ? 'Ver documentos' : 'Sin carpeta',
                  onClick: () => {
                    if (driveUrl) window.open(driveUrl, '_blank')
                    else Alerta.fire('Sin URL', 'Este conductor no tiene una URL de documentación configurada', 'info')
                  },
                  variant: driveUrl ? 'success' : 'default'
                },
                {
                  icon: <History size={15} />,
                  label: 'Historial',
                  onClick: () => setHistorialConductor({ id: row.original.id, nombre: `${row.original.apellidos}, ${row.original.nombres}` }),
                  hidden: !isAdmin(),
                  variant: 'info'
                },
                {
                  icon: (row.original as any).intercom_id
                    ? <RefreshCw size={15} />
                    : <MessageSquare size={15} />,
                  label: (row.original as any).intercom_id
                    ? 'Actualizar usuario Intercom'
                    : 'Crear usuario Intercom',
                  onClick: () => handleCrearIntercom(row.original),
                  variant: 'info'
                },
                {
                  icon: <Trash2 size={15} />,
                  label: 'Eliminar',
                  onClick: () => openDeleteModal(row.original),
                  disabled: !canDelete,
                  variant: 'danger'
                }
              ]}
            />
          );
        },
        enableSorting: false,
      },
    ],
    [canUpdate, canDelete, nombreFilter, nombresUnicos, dniFilter, cbuFilter, estadoFilter, turnoFilter, categoriaFilter, asignacionFilter, companeroFilter, telefonoFilter, uniqueTelefonos, guiaFilter, uniqueGuias, vencimientoFilter, openColumnFilter, uniqueEstados, activeStatCard, appsPorConductor, licenciaCatFilter],
  );

  return (
    <div className="cond-module">
      {/* Loading Overlay - bloquea toda la pantalla */}
      <LoadingOverlay show={loading} message="Cargando conductores..." size="lg" />

      {/* Stats Cards */}
      <div className="cond-stats">
        <StatsGrid className="cond-stats-grid" storageKey="ConductoresModule">
          <div
            className={`stat-card stat-card-clickable ${activeStatCard === 'asignados' ? 'stat-card-active' : ''}`}
            onClick={() => handleStatCardClick('asignados')}
            title="Conductores activos con vehículo asignado"
          >
            <UserCheck size={18} className="stat-icon" />
            <div className="stat-content">
              <span className="stat-value">{calculatedStats.conductoresAsignados}</span>
              <span className="stat-label">Activos con Auto</span>
            </div>
            <ComparacionSemana actual={calculatedStats.conductoresAsignados} anterior={activosConAutoAnterior ?? fotoAnterior?.activos_con_auto} />
          </div>
          <div
            className={`stat-card stat-card-clickable ${activeStatCard === 'disponibles' ? 'stat-card-active' : ''}`}
            onClick={() => handleStatCardClick('disponibles')}
            title="Conductores activos esperando vehículo"
          >
            <Clock size={18} className="stat-icon" />
            <div className="stat-content">
              <span className="stat-value">{calculatedStats.conductoresDisponibles}</span>
              <span className="stat-label">En Espera</span>
            </div>
            <ComparacionSemana actual={calculatedStats.conductoresDisponibles} anterior={fotoAnterior?.en_espera} invertido />
          </div>
          <div
            className={`stat-card stat-card-clickable ${activeStatCard === 'baja' ? 'stat-card-active' : ''}`}
            onClick={() => handleStatCardClick('baja')}
            title="Conductores de baja"
          >
            <UserX size={18} className="stat-icon" />
            <div className="stat-content">
              <span className="stat-value">{calculatedStats.conductoresBaja}</span>
              <span className="stat-label">Bajas</span>
            </div>
            <ComparacionSemana actual={calculatedStats.conductoresBaja} anterior={calculatedStats.conductoresBajaAnterior} invertido />
          </div>
          <div
            className={`stat-card stat-card-clickable ${activeStatCard === 'licencias' ? 'stat-card-active' : ''}`}
            onClick={() => handleStatCardClick('licencias')}
            title={`Licencias por vencer en los próximos ${DIAS_LICENCIA_POR_VENCER} días (solo conductores activos)`}
          >
            <AlertTriangle size={18} className="stat-icon" />
            <div className="stat-content">
              <span className="stat-value">{calculatedStats.licenciasPorVencer}</span>
              <span className="stat-label">Lic. por Vencer</span>
            </div>
            <ComparacionSemana actual={calculatedStats.licenciasPorVencer} anterior={fotoAnterior?.lic_por_vencer} invertido />
          </div>
          <div
            className={`stat-card stat-card-clickable ${activeStatCard === 'licenciasVencidas' ? 'stat-card-active' : ''}`}
            onClick={() => handleStatCardClick('licenciasVencidas')}
            title="Conductores con licencia vencida (todos excepto baja)"
          >
            <ShieldX size={18} className="stat-icon" />
            <div className="stat-content">
              <span className="stat-value">{calculatedStats.licenciasVencidas}</span>
              <span className="stat-label">Lic. Vencidas</span>
            </div>
            <ComparacionSemana actual={calculatedStats.licenciasVencidas} anterior={fotoAnterior?.lic_vencidas} invertido />
          </div>
        </StatsGrid>
      </div>

      {/* DataTable with integrated action button */}
      <DataTable
        data={filteredConductores}
        columns={columns}
        loading={loading}
        error={error}
        searchPlaceholder="Buscar por nombre, DNI, licencia..."
        emptyIcon={<Users size={64}
      />}
        emptyTitle="No hay conductores registrados"
        emptyDescription={
          canCreate
            ? 'Crea el primero usando el boton "+ Crear Conductor".'
            : ""
        }
        onFilteredDataChange={setConductoresVisibles}
        headerAction={
          <>
            {/* inline-flex (no flex): en nivel bloque el botón ocuparía toda la
                línea y empujaría al resto de las acciones a una fila aparte. */}
            <button
              className="btn-secondary"
              onClick={handleDescargarExcel}
              disabled={loading || exportando || filasAExportar.length === 0}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', verticalAlign: 'middle' }}
              title={
                filasAExportar.length === 0
                  ? 'No hay conductores para exportar'
                  : `Descarga en Excel los ${filasAExportar.length} conductores que pasan los filtros actuales (no solo la página visible)`
              }
            >
              {exportando ? <Loader2 size={15} className="spin-animation" /> : <Download size={15} />}
              {exportando ? 'Generando...' : 'Exportar'}
            </button>
            {/* "Sincronizar" solo visible para admin */}
            {isAdmin() && (
            <div ref={syncMenuRef} style={{ position: 'relative', display: 'inline-block' }}>
              <button
                className="btn-secondary"
                onClick={() => setSyncMenuOpen((v) => !v)}
                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                title="Acciones de sincronización"
              >
                <RefreshCw size={15} />
                Sincronizar
                <ChevronDown size={14} style={{ transform: syncMenuOpen ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.15s' }} />
              </button>
              {syncMenuOpen && (
                <div
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 4px)',
                    right: 0,
                    background: 'var(--card-bg, #fff)',
                    border: '1px solid var(--border-primary, #e5e7eb)',
                    borderRadius: 'var(--radius-md)',
                    boxShadow: '0 6px 24px rgba(0,0,0,0.12)',
                    minWidth: '220px',
                    zIndex: 'var(--z-dropdown)',
                    overflow: 'hidden',
                  }}
                >
                  <button
                    onClick={async () => {
                      setSyncMenuOpen(false)
                      const confirm = await Alerta.fire({
                        title: 'Sincronizar contratos',
                        text: 'Se buscarán las carpetas de contratos en Drive para los conductores activos con asignación y se actualizará el campo correspondiente.',
                        icon: 'question',
                        showCancelButton: true,
                        confirmButtonText: 'Sincronizar',
                        cancelButtonText: 'Cancelar',
                        confirmButtonColor: 'var(--color-primary)',
                      })
                      if (!confirm.isConfirmed) return
                      Alerta.fire({ title: 'Sincronizando...', text: 'Buscando carpetas en Drive...', allowOutsideClick: false, didOpen: () => Alerta.showLoading() })
                      try {
                        const res = await fetch('/api/backfill-contract-folders', { method: 'POST' })
                        const data = await res.json()
                        if (!res.ok) throw new Error(data.error || 'Error del servidor')
                        const notFoundList = data.details?.notFound?.length > 0
                          ? '\n\nSin carpeta:\n' + data.details.notFound.map((c: any) => `- ${c.nombre}`).join('\n')
                          : ''
                        Alerta.fire({
                          icon: 'success',
                          title: 'Sincronización completada',
                          html: `<b>${data.updated}</b> actualizados<br><b>${data.notFound}</b> sin carpeta<br><b>${data.errors || 0}</b> errores${notFoundList ? '<br><br><details><summary>Ver sin carpeta</summary><pre style="text-align:left;font-size:12px;max-height:200px;overflow:auto">' + data.details.notFound.map((c: any) => c.nombre).join('\n') + '</pre></details>' : ''}`,
                        })
                        loadConductores(true)
                      } catch (err: any) {
                        showError('Error', err.message || 'No se pudo sincronizar')
                      }
                    }}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '10px 14px',
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--text-primary)',
                      cursor: 'pointer',
                      fontSize: '13px',
                      textAlign: 'left',
                    }}
                    onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.background = 'var(--bg-tertiary, #f3f4f6)' }}
                    onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.background = 'transparent' }}
                    title="Sincronizar carpetas de contratos desde Drive"
                  >
                    <RefreshCw size={14} />
                    Sync Contratos
                  </button>
                  <button
                    onClick={async () => {
                      setSyncMenuOpen(false)
                      if (!sedeActualId) {
                        Alerta.fire('Sede no seleccionada', 'Seleccioná una sede antes de sincronizar.', 'info')
                        return
                      }
                      const confirm = await Alerta.fire({
                        title: 'Sincronizar documentación',
                        text: 'Se buscarán carpetas de conductores en Drive y se vincularán al campo url_documentacion (sobreescribe valores existentes). V4-owners (diagnóstico)',
                        icon: 'question',
                        showCancelButton: true,
                        confirmButtonText: 'Sincronizar',
                        cancelButtonText: 'Cancelar',
                        confirmButtonColor: 'var(--color-primary)',
                      })
                      if (!confirm.isConfirmed) return
                      Alerta.fire({ title: 'Sincronizando...', text: 'Buscando carpetas en Drive...', allowOutsideClick: false, didOpen: () => Alerta.showLoading() })
                      try {
                        const res = await fetch('/api/sync-conductores-documentacion', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ sedeId: sedeActualId }),
                        })
                        const data = await res.json()
                        if (!res.ok) throw new Error(data.error || 'Error del servidor')

                        const verResumen = async () => {
                          const fmtMs = (ms: number) => ms < 1000 ? `${ms}ms` : `${(ms/1000).toFixed(2)}s`
                          const fases = data.fases_ms || {}
                          const dbg = data.debug || {}
                          const det = data.details || {}
                          type FmtItem = string | { nombre?: string }
                          const fmtList = (arr: FmtItem[] | undefined, max = 50): string => {
                            if (!arr || arr.length === 0) return '<em style="color:#9ca3af">(vacío)</em>'
                            const items = arr.slice(0, max)
                            return items.map((x) => typeof x === 'string' ? x : (x?.nombre || JSON.stringify(x))).join('\n')
                              + (arr.length > max ? `\n... (${arr.length - max} más)` : '')
                          }
                          const html = `
<div style="text-align:left;font-size:13px">
  <h3 style="margin:0 0 8px 0;font-size:15px;font-weight:700">Resumen de la sincronización</h3>

  <table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:14px">
    <tr><td style="padding:4px 8px;font-weight:600">Versión</td><td>${data.version || '(sin version)'}</td></tr>
    <tr><td style="padding:4px 8px;font-weight:600">Duración total</td><td>${fmtMs(data.duracion_ms || 0)}</td></tr>
    <tr><td style="padding:4px 8px;font-weight:600">Folder consultado</td><td style="font-family:monospace;font-size:11px">${dbg.parentFolderId || '?'}</td></tr>
    <tr><td style="padding:4px 8px;font-weight:600">Carpetas en Drive</td><td>${dbg.totalFoldersDriveRaw || 0} <span style="color:#6b7280">(${dbg.totalFoldersUnique || 0} únicas, ${dbg.pageCount || 0} págs)</span></td></tr>
    <tr><td style="padding:4px 8px;font-weight:600">Conductores BD</td><td>${data.total || 0}</td></tr>
    <tr><td style="padding:4px 8px;font-weight:600;color:#16a34a">Actualizados</td><td style="color:#16a34a;font-weight:700">${data.actualizados || 0}</td></tr>
    <tr><td style="padding:4px 8px;font-weight:600;color:#f59e0b">Sin coincidencia</td><td style="color:#f59e0b;font-weight:700">${data.sin_coincidencia || 0}</td></tr>
    <tr><td style="padding:4px 8px;font-weight:600;color:#dc2626">Errores</td><td style="color:#dc2626;font-weight:700">${data.errores || 0}</td></tr>
  </table>

  <h4 style="margin:12px 0 4px 0;font-size:13px;font-weight:700">Tiempos por fase</h4>
  <ul style="margin:0 0 12px 18px;font-size:12px">
    <li>Listar Drive: <b>${fmtMs(fases.drive_list || 0)}</b></li>
    <li>Query conductores: <b>${fmtMs(fases.conductores_query || 0)}</b></li>
    <li>Matching: <b>${fmtMs(fases.matching || 0)}</b></li>
    <li>Updates BD: <b>${fmtMs(fases.updates || 0)}</b></li>
  </ul>

  ${dbg.ownersStats ? `
  <h4 style="margin:12px 0 4px 0;font-size:13px;font-weight:700">Carpetas por propietario (diagnóstico Drive API)</h4>
  <pre style="font-size:11px;background:#eff6ff;padding:8px;border-radius:4px;max-height:160px;overflow:auto;margin:0 0 12px 0">${Object.entries(dbg.ownersStats as Record<string, number>).sort((a,b) => b[1] - a[1]).map(([email, count]) => `${count.toString().padStart(4)} carpetas — ${email}`).join('\n')}</pre>
  <p style="font-size:11px;color:#6b7280;margin:0 0 12px 0">Si solo aparece el service account, significa que sólo ve las carpetas que él mismo creó. Las creadas por humanos no son visibles para el SA aunque estén en el mismo folder padre.</p>
  ` : ''}

  <details style="margin-bottom:8px">
    <summary style="cursor:pointer;font-weight:600;color:#16a34a">Carpetas encontradas en Drive (${det.foldersInDrive?.length || 0})</summary>
    <pre style="font-size:11px;background:#f0fdf4;padding:8px;border-radius:4px;max-height:200px;overflow:auto;margin-top:4px">${fmtList(det.foldersInDrive, 200)}</pre>
  </details>

  <details style="margin-bottom:8px">
    <summary style="cursor:pointer;font-weight:600;color:#16a34a">Conductores actualizados (${det.actualizadosLista?.length || 0})</summary>
    <pre style="font-size:11px;background:#f0fdf4;padding:8px;border-radius:4px;max-height:200px;overflow:auto;margin-top:4px">${fmtList(det.actualizadosLista, 200)}</pre>
  </details>

  <details style="margin-bottom:8px">
    <summary style="cursor:pointer;font-weight:600;color:#f59e0b">Sin coincidencia (${det.sinCoincidencia?.length || 0})</summary>
    <pre style="font-size:11px;background:#fffbeb;padding:8px;border-radius:4px;max-height:200px;overflow:auto;margin-top:4px">${fmtList(det.sinCoincidencia, 200)}</pre>
  </details>

  ${(det.erroresDetalle?.length || 0) > 0 ? `
  <details style="margin-bottom:8px">
    <summary style="cursor:pointer;font-weight:600;color:#dc2626">Errores (${det.erroresDetalle.length})</summary>
    <pre style="font-size:11px;background:#fef2f2;padding:8px;border-radius:4px;max-height:200px;overflow:auto;margin-top:4px">${det.erroresDetalle.map((e: { nombre: string; status?: number; error?: string }) => `${e.nombre} - ${e.status || e.error || 'unknown'}`).join('\n')}</pre>
  </details>` : ''}
</div>
                          `
                          await Alerta.fire({
                            title: '',
                            html,
                            width: 720,
                            confirmButtonText: 'Cerrar',
                            confirmButtonColor: 'var(--color-primary)',
                          })
                        }

                        const result = await Alerta.fire({
                          icon: 'success',
                          title: 'Sincronización completada',
                          html: `<b>${data.actualizados}</b> actualizados<br><b>${data.sin_coincidencia}</b> sin coincidencia<br><b>${data.errores || 0}</b> errores<br><br><span style="font-size:11px;color:#6b7280">Duración: ${data.duracion_ms ? (data.duracion_ms < 1000 ? data.duracion_ms + 'ms' : (data.duracion_ms/1000).toFixed(2) + 's') : '?'}</span>`,
                          showCancelButton: true,
                          confirmButtonText: 'Ver resumen',
                          cancelButtonText: 'Cerrar',
                          confirmButtonColor: 'var(--color-primary)',
                          cancelButtonColor: '#6b7280',
                          reverseButtons: true,
                        })
                        if (result.isConfirmed) await verResumen()
                        loadConductores(true)
                      } catch (err: any) {
                        showError('Error', err.message || 'No se pudo sincronizar')
                      }
                    }}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '10px 14px',
                      border: 'none',
                      borderTop: '1px solid var(--border-primary, #e5e7eb)',
                      background: 'transparent',
                      color: 'var(--text-primary)',
                      cursor: 'pointer',
                      fontSize: '13px',
                      textAlign: 'left',
                    }}
                    onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.background = 'var(--bg-tertiary, #f3f4f6)' }}
                    onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.background = 'transparent' }}
                    title="Buscar carpetas en Drive y vincularlas a conductores (sobreescribe)"
                  >
                    <RefreshCw size={14} />
                    Sinc Documentación
                  </button>
                  <button
                    onClick={() => {
                      setSyncMenuOpen(false)
                      void completarPaisCiudadConductores()
                    }}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '10px 14px',
                      border: 'none',
                      borderTop: '1px solid var(--border-primary, #e5e7eb)',
                      background: 'transparent',
                      color: 'var(--text-primary)',
                      cursor: 'pointer',
                      fontSize: '13px',
                      textAlign: 'left',
                    }}
                    onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.background = 'var(--bg-tertiary, #f3f4f6)' }}
                    onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.background = 'transparent' }}
                    title="Completar país y ciudad desde las coordenadas (una llamada a Google por conductor, una sola vez)"
                  >
                    <MapPin size={14} />
                    Completar país y ciudad
                  </button>
                </div>
              )}
            </div>
            )}
            <button
              className="btn-primary"
              onClick={() => {
                resetForm();
                setShowCreateModal(true);
              }}
              disabled={!canCreate}
              title={!canCreate ? "No tienes permisos para crear conductores" : ""}
            >
              + Crear Conductor
            </button>
          </>
        }
        externalFilters={externalFilters}
        onClearAllFilters={handleClearAllFilters}
        stickyLeftColumns={3}
      />

      {/* Modales definidos en componente separado para reducir tamaño del archivo */}
      {showCreateModal && (
        <ModalCrear
          formData={formData}
          setFormData={setFormData}
          saving={saving}
          handleCreate={handleCreate}
          setShowCreateModal={setShowCreateModal}
          resetForm={resetForm}
          estadosCiviles={estadosCiviles}
          nacionalidades={nacionalidades}
          categoriasLicencia={categoriasLicencia}
          estadosConductor={estadosConductor}
          estadosLicencia={estadosLicencia}
          tiposLicencia={tiposLicencia}
          sedes={sedes}
        />
      )}
      {showEditModal && selectedConductor && (
        <ModalEditar
          formData={formData}
          setFormData={setFormData}
          saving={saving}
          handleUpdate={handleUpdate}
          setShowEditModal={setShowEditModal}
          conductorId={selectedConductor.id}
          setSelectedConductor={setSelectedConductor}
          resetForm={resetForm}
          estadosCiviles={estadosCiviles}
          nacionalidades={nacionalidades}
          categoriasLicencia={categoriasLicencia}
          estadosConductor={estadosConductor}
          estadosLicencia={estadosLicencia}
          tiposLicencia={tiposLicencia}
          sedes={sedes}
          editErrors={editErrors}
          setEditErrors={setEditErrors}
          impactoBajaUI={impactoBajaUI}
          loadingImpacto={loadingImpacto}
          onVerImpactoDetalle={() => setShowImpactoModal(true)}
        />
      )}
      {showDeleteModal && selectedConductor && (
        <ModalEliminar
          selectedConductor={selectedConductor}
          saving={saving}
          handleDelete={handleDelete}
          setShowDeleteModal={setShowDeleteModal}
          setSelectedConductor={setSelectedConductor}
        />
      )}
      {showDetailsModal && selectedConductor && (
        <ModalDetalles
          selectedConductor={selectedConductor}
          setShowDetailsModal={setShowDetailsModal}
          getEstadoBadgeClass={getEstadoBadgeClass}
          getEstadoLabel={getEstadoLabel}
          onConductorUpdated={() => loadConductores(true)}
          apps={appsPorConductor.get(selectedConductor.id)}
        />
      )}
      {showBajaConfirmModal && selectedConductor && (
        <ModalConfirmBaja
          conductor={selectedConductor}
          affectedAssignments={affectedAssignments}
          onConfirm={handleConfirmBaja}
          onCancel={() => {
            setShowBajaConfirmModal(false);
            setAffectedAssignments([]);
            setAsignacionesFinalizadas(false);
          }}
          onFinalizarSi={handleFinalizarAsignacionSi}
          onBajaSinFinalizar={handleBajaSinFinalizar}
          asignacionesFinalizadas={asignacionesFinalizadas}
          processing={pendingBajaUpdate}
        />
      )}



      {/* Modal Historial */}
      {historialConductor && (
        <HistorialModal
          tipo="conductor"
          entityId={historialConductor.id}
          entityLabel={historialConductor.nombre}
          onClose={() => setHistorialConductor(null)}
        />
      )}

      {/* Modal Detalle de Impacto al dar de baja */}
      {showImpactoModal && impactoBajaUI && (
        <div
          className="modal-overlay"
          onClick={() => setShowImpactoModal(false)}
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.5)', zIndex: 'var(--z-modal-nested)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '20px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: 'white',
              borderRadius: 'var(--radius-md)',
              maxWidth: '640px',
              width: '100%',
              maxHeight: '85vh',
              overflowY: 'auto',
              padding: '20px',
              boxShadow: '0 10px 25px rgba(0,0,0,0.2)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#111827' }}>
                Fraccionamientos pendientes que se cancelarán
              </h3>
              <button
                onClick={() => setShowImpactoModal(false)}
                style={{ border: 'none', background: 'transparent', fontSize: '20px', cursor: 'pointer', color: '#6B7280' }}
                type="button"
              >
                ×
              </button>
            </div>

            <div style={{ fontSize: '13px', color: '#4B5563', marginBottom: '12px' }}>
              Al confirmar la baja, las siguientes cuotas pendientes se marcarán como
              <strong> "Cancelado por baja" </strong>
              y quedarán en el histórico:
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px', marginBottom: '14px' }}>
              <div style={{ padding: '10px', background: '#FEF3C7', border: '1px solid #F59E0B', borderRadius: 'var(--radius-sm)' }}>
                <div style={{ fontSize: '11px', color: '#92400E', fontWeight: 600 }}>Saldos fraccionados</div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#78350F', marginTop: '2px' }}>
                  {impactoBajaUI.cobrosCount} cuota(s)
                </div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#78350F' }}>
                  {formatPlata(impactoBajaUI.cobrosMonto)}
                </div>
              </div>
              <div style={{ padding: '10px', background: '#E0E7FF', border: '1px solid #6366F1', borderRadius: 'var(--radius-sm)' }}>
                <div style={{ fontSize: '11px', color: '#3730A3', fontWeight: 600 }}>Multas/Penalidades</div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#312E81', marginTop: '2px' }}>
                  {impactoBajaUI.penalidadesCount} cuota(s)
                </div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#312E81' }}>
                  {formatPlata(impactoBajaUI.penalidadesMonto)}
                </div>
              </div>
              <div style={{ padding: '10px', background: '#FEE2E2', border: '1px solid #DC2626', borderRadius: 'var(--radius-sm)' }}>
                <div style={{ fontSize: '11px', color: '#7F1D1D', fontWeight: 600 }}>Total al saldo</div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#7F1D1D', marginTop: '2px' }}>
                  {impactoBajaUI.cobrosCount + impactoBajaUI.penalidadesCount} cuota(s)
                </div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#7F1D1D' }}>
                  {formatPlata(impactoBajaUI.cobrosMonto + impactoBajaUI.penalidadesMonto)}
                </div>
                <div style={{ fontSize: '11px', color: '#7F1D1D', marginTop: '4px' }}>
                  Suma a la deuda pendiente.
                </div>
              </div>
            </div>

            {impactoBajaUI.detalles.length > 0 ? (
              <div style={{ border: '1px solid #E5E7EB', borderRadius: 'var(--radius-sm)', overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                  <thead>
                    <tr style={{ background: '#F9FAFB' }}>
                      <th style={{ padding: '6px 8px', textAlign: 'left', fontWeight: 600 }}>Tipo</th>
                      <th style={{ padding: '6px 8px', textAlign: 'left', fontWeight: 600 }}>Cuota</th>
                      <th style={{ padding: '6px 8px', textAlign: 'left', fontWeight: 600 }}>Semana</th>
                      <th style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 600 }}>Monto</th>
                      <th style={{ padding: '6px 8px', textAlign: 'left', fontWeight: 600 }}>Concepto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {impactoBajaUI.detalles.map((d, idx) => (
                      <tr key={idx} style={{ borderTop: '1px solid #E5E7EB' }}>
                        <td style={{ padding: '6px 8px' }}>
                          <span style={{
                            fontSize: '10px', fontWeight: 600, padding: '2px 6px', borderRadius: 'var(--radius-xs)',
                            background: d.tipo === 'cobro' ? '#FEF3C7' : '#E0E7FF',
                            color: d.tipo === 'cobro' ? '#92400E' : '#3730A3',
                          }}>
                            {d.tipo === 'cobro' ? 'SALDO' : 'MULTA'}
                          </span>
                        </td>
                        <td style={{ padding: '6px 8px' }}>#{d.numero_cuota}</td>
                        <td style={{ padding: '6px 8px' }}>S{d.semana}/{d.anio}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 600 }}>
                          {formatPlata(d.monto_cuota)}
                        </td>
                        <td style={{ padding: '6px 8px', color: '#6B7280' }}>{d.descripcion || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState size="sm" title="Sin cuotas pendientes." />
            )}

            <div style={{ marginTop: '14px', display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => setShowImpactoModal(false)}
                style={{
                  padding: '8px 16px', border: '1px solid #D1D5DB', borderRadius: 'var(--radius-sm)',
                  background: 'white', cursor: 'pointer', fontSize: '13px', fontWeight: 600,
                }}
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Componentes de modales separados para mejor organización
function ModalCrear({
  formData,
  setFormData,
  saving,
  handleCreate,
  setShowCreateModal,
  resetForm,
  estadosCiviles,
  nacionalidades,
  categoriasLicencia,
  estadosConductor,
  estadosLicencia,
  tiposLicencia,
  sedes,
}: any) {
  return (
    <div
      className="modal-overlay"
      onClick={() => !saving && setShowCreateModal(false)}
    >
      <div className="modal-content modal-wizard" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Crear Nuevo Conductor</h2>
          <button
            className="modal-close"
            onClick={() => !saving && setShowCreateModal(false)}
            type="button"
          >
            ×
          </button>
        </div>
        <div className="modal-body" style={{ padding: 0 }}>
        <ConductorWizard
          formData={formData}
          setFormData={setFormData}
          estadosCiviles={estadosCiviles}
          nacionalidades={nacionalidades}
          categoriasLicencia={categoriasLicencia}
          estadosConductor={estadosConductor}
          estadosLicencia={estadosLicencia}
          tiposLicencia={tiposLicencia}
          sedes={sedes}
          onCancel={() => {
            setShowCreateModal(false);
            resetForm();
          }}
          onSubmit={handleCreate}
          saving={saving}
        />
        </div>
      </div>
    </div>
  );
}


type PestanaEdicion = 'personal' | 'licencia' | 'contacto' | 'operativo' | 'documentacion'

const PESTANAS_EDICION: TabsBarItem<PestanaEdicion>[] = [
  { id: 'personal', label: 'Personal', icon: User },
  { id: 'licencia', label: 'Licencia', icon: IdCard },
  { id: 'contacto', label: 'Contacto', icon: Phone },
  { id: 'operativo', label: 'Operativo', icon: Briefcase },
  { id: 'documentacion', label: 'Documentación', icon: FileText },
]

/** En qué pestaña está cada campo validado (los demás caen en Personal). */
const PESTANA_DE_CAMPO: Record<string, PestanaEdicion> = {
  numero_licencia: 'licencia', licencia_categorias_ids: 'licencia', licencia_vencimiento: 'licencia',
  licencia_estado_id: 'licencia', licencia_tipo_id: 'licencia', tiene_licencia: 'licencia',
  categoria_licencia: 'licencia', categoria_licencia_otra: 'licencia', fecha_categoria_licencia: 'licencia',
  fecha_licencia_b1: 'licencia', fecha_licencia_d1: 'licencia',
  telefono_contacto: 'contacto', telefono_secundario: 'contacto', email: 'contacto', correo_personal: 'contacto',
  direccion: 'contacto', zona: 'contacto', guia: 'contacto', contacto_emergencia: 'contacto', telefono_emergencia: 'contacto',
  parentesco_emergencia: 'contacto', direccion_emergencia: 'contacto',
  experiencia_previa: 'operativo', estado_id: 'operativo', fecha_terminacion: 'operativo', motivo_baja: 'operativo',
  preferencia_turno: 'operativo', fecha_contratacion: 'operativo',
  url_documentacion: 'documentacion', ibutton: 'documentacion',
}

/**
 * Quién puede cambiar el capitán de un conductor: admin, admin logístico (adm_logistico) y coordinadores.
 * El rol se compara sin mayúsculas, tildes ni espacios ("Admin Logístico" = "adm_logistico").
 */
const ROLES_EDITAN_CAPITAN = ['admin', 'adm_logistico', 'admin_logistico']
function puedeEditarCapitan(rol: string): boolean {
  const r = (rol || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, '_')
  return ROLES_EDITAN_CAPITAN.includes(r) || r.startsWith('coordinador')
}

function ModalEditar({
  formData,
  setFormData,
  saving,
  handleUpdate,
  setShowEditModal,
  conductorId,
  setSelectedConductor,
  resetForm,
  estadosCiviles,
  nacionalidades,
  categoriasLicencia,
  estadosConductor,
  estadosLicencia,
  tiposLicencia,
  sedes,
  editErrors,
  setEditErrors,
  impactoBajaUI,
  loadingImpacto,
  onVerImpactoDetalle,
}: any) {
  const editaCapitan = puedeEditarCapitan(usePermissions().getRoleName());
  const [pestana, setPestana] = useState<PestanaEdicion>('personal')

  // Fechas de obtención de la licencia (ver licenciaConductor.ts): B1, D1 o la general de Otros
  const campoFechaLicencia = (campo: "fecha_licencia_b1" | "fecha_licencia_d1" | "fecha_categoria_licencia", label: string) => (
    <div className="form-group">
      <label className="form-label">{label}</label>
      <input
        type="date"
        className={`form-input ${editErrors[campo] ? 'input-error' : ''}`}
        value={formData[campo] || ""}
        onChange={(e) => {
          setFormData({ ...formData, [campo]: e.target.value });
          if (editErrors[campo]) setEditErrors((prev: Record<string, string>) => { const { [campo]: _r, ...rest } = prev; void _r; return rest });
        }}
        disabled={saving}
      />
      {editErrors[campo] && <span className="error-message">{editErrors[campo]}</span>}
    </div>
  );
  // Errores de validación por pestaña (para marcarlas y abrir la que tenga errores)
  const erroresPorPestana = useMemo(() => {
    const out: Partial<Record<PestanaEdicion, number>> = {}
    for (const k of Object.keys(editErrors || {})) {
      const t = PESTANA_DE_CAMPO[k] ?? 'personal'
      out[t] = (out[t] || 0) + 1
    }
    return out
  }, [editErrors])
  useEffect(() => {
    const conError = PESTANAS_EDICION.find(t => erroresPorPestana[t.id])
    if (conError && !erroresPorPestana[pestana]) setPestana(conError.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [erroresPorPestana])
  const [syncingEmail, setSyncingEmail] = useState(false);

  const syncEmailFromCabify = async () => {
    setSyncingEmail(true);
    try {
      const dni = normalizeDni(formData.numero_dni);
      const primerNombre = (formData.nombres || '').split(' ')[0];
      const primerApellido = (formData.apellidos || '').split(' ')[0];

      // Buscar email en cabify_historico (datos ya sincronizados)
      let email: string | null = null;

      if (dni) {
        const { data } = await supabase
          .from('cabify_historico')
          .select('email')
          .eq('dni', formData.numero_dni)
          .not('email', 'is', null)
          .neq('email', '')
          .limit(1)
          .single();
        email = data?.email || null;
      }

      if (!email && primerNombre && primerApellido) {
        const { data } = await supabase
          .from('cabify_historico')
          .select('email')
          .ilike('nombre', `%${primerNombre}%`)
          .ilike('apellido', `%${primerApellido}%`)
          .not('email', 'is', null)
          .neq('email', '')
          .limit(1)
          .single();
        email = data?.email || null;
      }

      if (!email) {
        Alerta.fire({
          icon: 'info',
          title: 'Sin coincidencia',
          text: `No se encontró email en datos de Cabify con DNI "${dni || 'N/A'}" ni nombre "${primerNombre} ${primerApellido}"`,
          confirmButtonColor: '#FF0033',
        });
        return;
      }

      setFormData({ ...formData, email });
      showSuccess('Email sincronizado', email);
    } catch (err: any) {
      const message = err instanceof Error ? err.message : String(err);
      showError('Error', 'Error al sincronizar email: ' + message);
    } finally {
      setSyncingEmail(false);
    }
  };

  return (
    <div
      className="modal-overlay"
      onClick={() => !saving && setShowEditModal(false)}
    >
      <div className="modal-content cond-edit-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Editar Conductor</h2>
          <button
            className="modal-close"
            onClick={() => !saving && setShowEditModal(false)}
            type="button"
          >
            ×
          </button>
        </div>
        {/* Pestañas por categoría (como el lead): se edita una parte a la vez */}
        <TabsBar
          className="tabs-bar--modal"
          ariaLabel="Datos del conductor"
          tabs={PESTANAS_EDICION.map(t => {
            const n = erroresPorPestana[t.id] || 0
            return n
              ? { ...t, count: n, countVariant: 'danger' as const, countTitle: `${n} campo(s) para revisar` }
              : t
          })}
          active={pestana}
          onChange={setPestana}
        />
        <div className="modal-body">
        {pestana === 'personal' && (<>
        <div className="section-title">Información Personal</div>

        <div className="form-row">
          <div className="form-group">
            <label className="form-label">Nombres *</label>
            <input
              type="text"
              className="form-input"
              value={formData.nombres}
              onChange={(e) =>
                setFormData({ ...formData, nombres: e.target.value })
              }
              disabled={saving}
            />
          </div>
          <div className="form-group">
            <label className="form-label">Apellidos *</label>
            <input
              type="text"
              className="form-input"
              value={formData.apellidos}
              onChange={(e) =>
                setFormData({ ...formData, apellidos: e.target.value })
              }
              disabled={saving}
            />
          </div>
        </div>

        <div className="form-row-3">
          <div className="form-group">
            <label className="form-label">DNI *</label>
            <input
              type="text"
              className={`form-input ${editErrors.numero_dni ? 'input-error' : ''}`}
              value={formData.numero_dni}
              onChange={(e) => {
                setFormData({ ...formData, numero_dni: e.target.value.replace(/\D/g, '') });
                if (editErrors.numero_dni) setEditErrors((prev: Record<string, string>) => { const { numero_dni: _r, ...rest } = prev; void _r; return rest });
              }}
              disabled={saving}
            />
            {editErrors.numero_dni && <span className="error-message">{editErrors.numero_dni}</span>}
          </div>
          <div className="form-group">
            <label className="form-label">CUIT{formData.monotributo ? ' *' : ''}</label>
            <input
              type="text"
              className={`form-input ${editErrors.numero_cuit ? 'input-error' : ''}`}
              value={formData.numero_cuit}
              onChange={(e) => {
                setFormData({ ...formData, numero_cuit: e.target.value });
                if (editErrors.numero_cuit) setEditErrors({});
              }}
              disabled={saving}
              placeholder="20-12345678-9"
            />
            {editErrors.numero_cuit && <span className="error-message">{editErrors.numero_cuit}</span>}
          </div>
          <div className="form-group">
            <label className="form-label">Fecha de Nacimiento *</label>
            <input
              type="date"
              className={`form-input ${editErrors.fecha_nacimiento ? 'input-error' : ''}`}
              value={formData.fecha_nacimiento}
              onChange={(e) => {
                setFormData({ ...formData, fecha_nacimiento: e.target.value });
                if (editErrors.fecha_nacimiento) setEditErrors((prev: Record<string, string>) => { const { fecha_nacimiento: _r, ...rest } = prev; void _r; return rest });
              }}
              disabled={saving}
            />
            {editErrors.fecha_nacimiento && <span className="error-message">{editErrors.fecha_nacimiento}</span>}
          </div>
        </div>

        <div className="form-row-3">
          <div className="form-group">
            <label className="form-label">Nacionalidad *</label>
            <select
              className={`form-input ${editErrors.nacionalidad_id ? 'input-error' : ''}`}
              value={formData.nacionalidad_id}
              onChange={(e) => {
                setFormData({ ...formData, nacionalidad_id: e.target.value });
                if (editErrors.nacionalidad_id) setEditErrors((prev: Record<string, string>) => { const { nacionalidad_id: _r, ...rest } = prev; void _r; return rest });
              }}
              disabled={saving}
            >
              <option value="">Seleccionar...</option>
              {nacionalidades.map((nacionalidad: any) => (
                <option key={nacionalidad.id} value={nacionalidad.id}>
                  {nacionalidad.descripcion}
                </option>
              ))}
            </select>
            {editErrors.nacionalidad_id && <span className="error-message">{editErrors.nacionalidad_id}</span>}
          </div>
          <div className="form-group">
            <label className="form-label">Estado Civil *</label>
            <select
              className={`form-input ${editErrors.estado_civil_id ? 'input-error' : ''}`}
              value={formData.estado_civil_id}
              onChange={(e) => {
                setFormData({ ...formData, estado_civil_id: e.target.value });
                if (editErrors.estado_civil_id) setEditErrors((prev: Record<string, string>) => { const { estado_civil_id: _r, ...rest } = prev; void _r; return rest });
              }}
              disabled={saving}
            >
              <option value="">Seleccionar...</option>
              {estadosCiviles.map((estado: any) => (
                <option key={estado.id} value={estado.id}>
                  {estado.descripcion}
                </option>
              ))}
            </select>
            {editErrors.estado_civil_id && <span className="error-message">{editErrors.estado_civil_id}</span>}
          </div>
        </div>

        <div className="form-row">
          <div className="form-group">
            <label className="form-label">Sede *</label>
            <select
              className={`form-input ${editErrors.sede_id ? 'input-error' : ''}`}
              value={formData.sede_id}
              onChange={(e) => {
                setFormData({ ...formData, sede_id: e.target.value });
                if (editErrors.sede_id) setEditErrors((prev: Record<string, string>) => { const { sede_id: _r, ...rest } = prev; void _r; return rest });
              }}
              disabled={saving}
            >
              <option value="">Seleccionar...</option>
              {(sedes || []).map((s: any) => (
                <option key={s.id} value={s.id}>{s.nombre}</option>
              ))}
            </select>
            {editErrors.sede_id && <span className="error-message">{editErrors.sede_id}</span>}
          </div>
        </div>

        <div className="section-title">Información Fiscal</div>

        <div className="form-row">
          <div className="form-group" style={{ flex: 2 }}>
            <label className="form-label">CBU</label>
            <input
              type="text"
              className="form-input"
              placeholder="0150806001000158141270"
              maxLength={22}
              value={formData.cbu}
              onChange={(e) =>
                setFormData({ ...formData, cbu: e.target.value })
              }
              disabled={saving}
            />
          </div>
          <div className="form-group" style={{ flex: 1 }}>
            <label className="form-label">Régimen</label>
            <div
              onClick={() => !saving && setFormData({ ...formData, monotributo: !formData.monotributo })}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                padding: "10px 14px",
                backgroundColor: formData.monotributo ? "rgba(16, 185, 129, 0.1)" : "var(--bg-tertiary)",
                border: formData.monotributo ? "1px solid #10B981" : "1px solid var(--border-primary)",
                borderRadius: 'var(--radius-md)',
                cursor: saving ? "not-allowed" : "pointer",
                transition: "all 0.2s ease",
                opacity: saving ? 0.6 : 1
              }}
            >
              <div
                style={{
                  width: "20px",
                  height: "20px",
                  borderRadius: 'var(--radius-xs)',
                  backgroundColor: formData.monotributo ? "#10B981" : "transparent",
                  border: formData.monotributo ? "none" : "2px solid var(--border-secondary)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  transition: "all 0.2s ease"
                }}
              >
                {formData.monotributo && (
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                    <path d="M2 6L5 9L10 3" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                )}
              </div>
              <span style={{ fontSize: "14px", fontWeight: "500", color: formData.monotributo ? "#10B981" : "var(--text-primary)" }}>
                Monotributo
              </span>
            </div>
          </div>
        </div>
        {!formData.monotributo && (
          <div className="form-row">
            <div className="form-group" style={{ flex: 1 }}>
              <label className="form-label">Motivo sin monotributo</label>
              <input
                type="text"
                className="form-input"
                placeholder="Por qué se le permite ingresar sin monotributo"
                value={formData.motivo_sin_monotributo}
                onChange={(e) => setFormData({ ...formData, motivo_sin_monotributo: e.target.value })}
                disabled={saving}
              />
            </div>
          </div>
        )}

        </>)}
        {pestana === 'licencia' && (<>
        <div className="section-title">Licencia de Conducir</div>
        <AlertasLicencia
          mensajes={alertasLicencia(clasesDeLicencia(
            (formData.licencia_categorias_ids || []).map((id: string) => categoriasLicencia.find((c: any) => c.id === id)?.codigo),
            formData.categoria_licencia,
            formData.categoria_licencia_otra,
          ))}
        />

        <div className="form-row">
          <div className="form-group">
            <label className="form-label">¿Tiene licencia? *</label>
            <select
              className={`form-input ${editErrors.tiene_licencia ? 'input-error' : ''}`}
              value={formData.tiene_licencia || ""}
              onChange={(e) => {
                setFormData({ ...formData, tiene_licencia: e.target.value });
                if (editErrors.tiene_licencia) setEditErrors((prev: Record<string, string>) => { const { tiene_licencia: _r, ...rest } = prev; void _r; return rest });
              }}
              disabled={saving}
            >
              <option value="">Seleccionar...</option>
              <option value="Si">Si</option>
              <option value="No">No</option>
            </select>
            {editErrors.tiene_licencia && <span className="error-message">{editErrors.tiene_licencia}</span>}
          </div>
          <div className="form-group" />
        </div>

        {formData.tiene_licencia === "Si" && (<>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label">Nro. Licencia *</label>
            <input
              type="text"
              className={`form-input ${editErrors.numero_licencia ? 'input-error' : ''}`}
              value={formData.numero_licencia || ""}
              onChange={(e) => {
                setFormData({ ...formData, numero_licencia: e.target.value });
                if (editErrors.numero_licencia) setEditErrors((prev: Record<string, string>) => { const { numero_licencia: _r, ...rest } = prev; void _r; return rest });
              }}
              disabled={saving}
            />
            {editErrors.numero_licencia && <span className="error-message">{editErrors.numero_licencia}</span>}
          </div>
          <div className="form-group">
            <label className="form-label">Vencimiento *</label>
            <input
              type="date"
              className={`form-input ${editErrors.licencia_vencimiento ? 'input-error' : ''}`}
              value={formData.licencia_vencimiento || ""}
              onChange={(e) => {
                setFormData({ ...formData, licencia_vencimiento: e.target.value });
                if (editErrors.licencia_vencimiento) setEditErrors((prev: Record<string, string>) => { const { licencia_vencimiento: _r, ...rest } = prev; void _r; return rest });
              }}
              disabled={saving}
            />
            {editErrors.licencia_vencimiento && <span className="error-message">{editErrors.licencia_vencimiento}</span>}
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label">Categoría *</label>
            <select
              className={`form-input ${editErrors.categoria_licencia ? 'input-error' : ''}`}
              value={formData.categoria_licencia || ""}
              onChange={(e) => {
                setFormData({ ...formData, categoria_licencia: e.target.value });
                if (editErrors.categoria_licencia) setEditErrors((prev: Record<string, string>) => { const { categoria_licencia: _r, ...rest } = prev; void _r; return rest });
              }}
              disabled={saving}
            >
              <option value="">Seleccionar...</option>
              {CATEGORIAS_LICENCIA_LEAD.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
            {editErrors.categoria_licencia && <span className="error-message">{editErrors.categoria_licencia}</span>}
          </div>
          {formData.categoria_licencia === "B1" && campoFechaLicencia("fecha_licencia_b1", "Fecha de obtención B1 *")}
          {formData.categoria_licencia === "D1" && campoFechaLicencia("fecha_licencia_d1", "Fecha de obtención D1 *")}
          {formData.categoria_licencia === "Otros" && campoFechaLicencia("fecha_categoria_licencia", "Fecha de obtención de la categoría *")}
          {!formData.categoria_licencia && <div className="form-group" />}
        </div>
        {formData.categoria_licencia === "D1" && (
          <div className="form-row">
            {campoFechaLicencia("fecha_licencia_b1", "Fecha de obtención B1 (opcional)")}
            <div className="form-group" />
          </div>
        )}
        {formData.categoria_licencia === "Otros" && (
          <div className="form-row">
          <div className="form-group">
            <label className="form-label">Detalle de la licencia *</label>
            <input
              type="text"
              className={`form-input ${editErrors.categoria_licencia_otra ? 'input-error' : ''}`}
              value={formData.categoria_licencia_otra || ""}
              onChange={(e) => {
                setFormData({ ...formData, categoria_licencia_otra: e.target.value });
                if (editErrors.categoria_licencia_otra) setEditErrors((prev: Record<string, string>) => { const { categoria_licencia_otra: _r, ...rest } = prev; void _r; return rest });
              }}
              disabled={saving}
              placeholder="Ej: D3, B2"
            />
            {editErrors.categoria_licencia_otra && <span className="error-message">{editErrors.categoria_licencia_otra}</span>}
          </div>
          </div>
        )}
        </>)}

        {formData.licencia_categorias_ids?.length > 0 && (
          <div style={{ marginBottom: "12px", padding: "6px 10px", background: "rgba(251, 191, 36, 0.1)", border: "1px solid rgba(251, 191, 36, 0.3)", borderRadius: "var(--radius-sm)", fontSize: "12px", color: "var(--text-secondary)" }}>
            Categorías cargadas antes (histórico):{" "}
            <strong style={{ color: "var(--text-primary)" }}>
              {formData.licencia_categorias_ids
                .map((id: string) => categoriasLicencia.find((c: any) => c.id === id)?.codigo || "")
                .filter(Boolean)
                .join(", ")}
            </strong>
          </div>
        )}

        <div className="form-row">
          <div className="form-group">
            <label className="form-label">Estado Licencia</label>
            <select
              className="form-input"
              value={formData.licencia_estado_id}
              onChange={(e) =>
                setFormData({ ...formData, licencia_estado_id: e.target.value })
              }
              disabled={saving}
            >
              <option value="">Seleccionar...</option>
              {estadosLicencia.map((estado: any) => (
                <option key={estado.id} value={estado.id}>
                  {estado.descripcion}
                </option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Tipo Licencia</label>
            <select
              className="form-input"
              value={formData.licencia_tipo_id}
              onChange={(e) =>
                setFormData({ ...formData, licencia_tipo_id: e.target.value })
              }
              disabled={saving}
            >
              <option value="">Seleccionar...</option>
              {tiposLicencia.map((tipo: any) => (
                <option key={tipo.id} value={tipo.id}>
                  {tipo.descripcion}
                </option>
              ))}
            </select>
          </div>
        </div>

        </>)}
        {pestana === 'contacto' && (<>
        <div className="section-title">Información de Contacto</div>

        <div className="form-row">
          <div className="form-group">
            <label className="form-label">Teléfono (WhatsApp) *</label>
            <input
              type="tel"
              className={`form-input ${editErrors.telefono_contacto ? 'input-error' : ''}`}
              value={formData.telefono_contacto}
              onChange={(e) => {
                setFormData({ ...formData, telefono_contacto: e.target.value });
                if (editErrors.telefono_contacto) setEditErrors((prev: Record<string, string>) => { const { telefono_contacto: _r, ...rest } = prev; void _r; return rest });
              }}
              disabled={saving}
            />
            {editErrors.telefono_contacto && <span className="error-message">{editErrors.telefono_contacto}</span>}
          </div>
          {formData.telefono_secundario !== undefined && (
            <div className="form-group">
              <label className="form-label">Teléfono secundario (personal / otra app) <span style={{ fontWeight: 400, color: 'var(--text-tertiary)' }}>(opcional)</span></label>
              <input
                type="tel"
                className="form-input"
                value={formData.telefono_secundario}
                onChange={(e) => setFormData({ ...formData, telefono_secundario: e.target.value })}
                placeholder="Su número personal u otro que use (ej. el de DiDi)"
                disabled={saving}
              />
            </div>
          )}
          <div className="form-group">
            <label className="form-label">Email app móvil (Cabify) *</label>
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <input
                type="email"
                className={`form-input ${editErrors.email ? 'input-error' : ''}`}
                style={{ flex: 1 }}
                value={formData.email}
                onChange={(e) => {
                  setFormData({ ...formData, email: e.target.value });
                  if (editErrors.email) setEditErrors((prev: Record<string, string>) => { const { email: _r, ...rest } = prev; void _r; return rest });
                }}
                disabled={saving}
              />
              <button
                type="button"
                className="dt-btn-action dt-btn-info"
                onClick={syncEmailFromCabify}
                disabled={syncingEmail || saving}
                title="Sincronizar email desde Cabify"
                style={{ flexShrink: 0 }}
              >
                <RefreshCw size={14} className={syncingEmail ? 'spin-animation' : ''} />
              </button>
            </div>
            {editErrors.email && <span className="error-message">{editErrors.email}</span>}
          </div>
          {/* Siempre visible. Si la columna todavía no existe en la base
              (falta sql/conductores_correo_personal.sql) queda deshabilitado y lo avisa. */}
          <div className="form-group">
            <label className="form-label">Mail personal / respaldo <span style={{ fontWeight: 400, color: 'var(--text-tertiary)' }}>(opcional)</span></label>
            <input
              type="email"
              className="form-input"
              value={formData.correo_personal ?? ''}
              onChange={(e) => setFormData({ ...formData, correo_personal: e.target.value })}
              placeholder={formData.correo_personal === undefined ? 'Se activa al correr sql/conductores_correo_personal.sql' : 'Otro correo que use'}
              disabled={saving || formData.correo_personal === undefined}
              title={formData.correo_personal === undefined ? 'Falta crear el campo en la base de datos' : undefined}
            />
          </div>
          {formData.guia !== undefined && (
            <div className="form-group">
              <label className="form-label">Capitán *</label>
              <select
                className={`form-input ${editErrors.guia ? 'input-error' : ''}`}
                value={formData.guia}
                onChange={(e) => setFormData({ ...formData, guia: e.target.value })}
                disabled={saving || !editaCapitan}
              >
                <option value="">Elegí el capitán</option>
                {GUIAS_CONDUCTOR.map(g => <option key={g} value={g}>{g}</option>)}
                {/* Si tenía otro valor (p. ej. quien convirtió el lead) se conserva como opción */}
                {formData.guia && !GUIAS_CONDUCTOR.includes(formData.guia) && <option value={formData.guia}>{formData.guia}</option>}
              </select>
            </div>
          )}
        </div>

        <div className="form-group" style={{ width: '100%' }}>
          <label className="form-label">Dirección *</label>
          <div className={editErrors.direccion ? 'input-error' : ''} style={editErrors.direccion ? { borderRadius: 'var(--radius-md)' } : undefined}>
            <AddressAutocomplete
              value={formData.direccion}
              lat={formData.direccion_lat}
              lng={formData.direccion_lng}
              onChange={(address, lat, lng, zona, ubicacion) => {
                const sinCoordenadas = lat == null || lng == null;
                setFormData((prev: any) => ({
                  ...prev,
                  direccion: address,
                  direccion_lat: lat ?? null,
                  direccion_lng: lng ?? null,
                  zona: zona || prev.zona,
                  // Sin coordenadas no hay país/ciudad confiable; sin componentes, se conserva lo que había.
                  direccion_pais: sinCoordenadas ? null : (ubicacion ? ubicacion.pais : prev.direccion_pais ?? null),
                  direccion_ciudad: sinCoordenadas ? null : (ubicacion ? ubicacion.ciudad : prev.direccion_ciudad ?? null),
                }));
                if (editErrors.direccion && address) setEditErrors((prev: Record<string, string>) => { const { direccion: _r, ...rest } = prev; void _r; return rest });
              }}
              disabled={saving}
              placeholder="Buscar dirección..."
            />
          </div>
          {editErrors.direccion && <span className="error-message">{editErrors.direccion}</span>}
        </div>
        <div className="form-group" style={{ width: '100%' }}>
          <label className="form-label">Zona</label>
          <input
            type="text"
            className="form-input"
            value={formData.zona}
            onChange={(e) => setFormData({ ...formData, zona: e.target.value })}
            disabled={saving}
            placeholder="Ej: Zona Norte, CABA"
          />
        </div>

        <div className="section-title">Contacto de Emergencia</div>

        <div className="form-row">
          <div className="form-group">
            <label className="form-label">Nombre Contacto *</label>
            <input
              type="text"
              className={`form-input ${editErrors.contacto_emergencia ? 'input-error' : ''}`}
              value={formData.contacto_emergencia}
              onChange={(e) => setFormData({ ...formData, contacto_emergencia: e.target.value })}
              disabled={saving}
            />
            {editErrors.contacto_emergencia && <span className="error-message">{editErrors.contacto_emergencia}</span>}
          </div>
          <div className="form-group">
            <label className="form-label">Teléfono Emergencia *</label>
            <input
              type="tel"
              className={`form-input ${editErrors.telefono_emergencia ? 'input-error' : ''}`}
              value={formData.telefono_emergencia}
              onChange={(e) => setFormData({ ...formData, telefono_emergencia: e.target.value })}
              disabled={saving}
            />
            {editErrors.telefono_emergencia && <span className="error-message">{editErrors.telefono_emergencia}</span>}
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label">Parentesco *</label>
            <select
              className={`form-input ${editErrors.parentesco_emergencia ? 'input-error' : ''}`}
              value={formData.parentesco_emergencia}
              onChange={(e) => setFormData({ ...formData, parentesco_emergencia: e.target.value })}
              disabled={saving}
            >
              <option value="">Seleccionar</option>
              {formData.parentesco_emergencia && !PARENTESCOS_EMERGENCIA.some(p => p.value === formData.parentesco_emergencia) && (
                <option value={formData.parentesco_emergencia}>{formData.parentesco_emergencia}</option>
              )}
              {PARENTESCOS_EMERGENCIA.map(p => (
                <option key={p.value} value={p.value}>{p.label}</option>
              ))}
            </select>
            {editErrors.parentesco_emergencia && <span className="error-message">{editErrors.parentesco_emergencia}</span>}
          </div>
          <div className="form-group">
            <label className="form-label">Dirección Emergencia *</label>
            <input
              type="text"
              className={`form-input ${editErrors.direccion_emergencia ? 'input-error' : ''}`}
              value={formData.direccion_emergencia}
              onChange={(e) => setFormData({ ...formData, direccion_emergencia: e.target.value })}
              disabled={saving}
            />
            {editErrors.direccion_emergencia && <span className="error-message">{editErrors.direccion_emergencia}</span>}
          </div>
        </div>

        </>)}
        {pestana === 'operativo' && (<>
        <div className="section-title">Experiencia</div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label">Experiencia Previa *</label>
            <input
              type="text"
              className="form-input"
              value={formData.experiencia_previa}
              onChange={(e) => setFormData({ ...formData, experiencia_previa: e.target.value })}
              disabled={saving}
              placeholder="Ej: 3 años Uber y Cabify"
            />
          </div>
        </div>

        <div className="section-title">Información Adicional</div>

        <div className="form-row-3" style={{ marginBottom: "16px", alignItems: "center" }}>
          <div>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                className="form-checkbox"
                checked={formData.antecedentes_penales}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    antecedentes_penales: e.target.checked,
                  })
                }
                disabled={saving}
              />
              <span style={{ fontSize: "14px", fontWeight: "500" }}>
                Antecedentes Penales
              </span>
            </label>
          </div>
          <div>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                className="form-checkbox"
                checked={formData.cochera_propia}
                onChange={(e) =>
                  setFormData({ ...formData, cochera_propia: e.target.checked })
                }
                disabled={saving}
              />
              <span style={{ fontSize: "14px", fontWeight: "500" }}>
                Cochera Propia
              </span>
            </label>
          </div>
          <div className="form-group" style={{ margin: 0 }}>
            <label className="form-label">Preferencia de Turno</label>
            <select
              className="form-input"
              value={formData.preferencia_turno}
              onChange={(e) =>
                setFormData({ ...formData, preferencia_turno: e.target.value })
              }
              disabled={saving}
            >
              <option value="SIN_PREFERENCIA">Ambos</option>
              <option value="DIURNO">Diurno</option>
              <option value="NOCTURNO">Nocturno</option>
              <option value="A_CARGO">A Cargo</option>
            </select>
          </div>
        </div>

        <ReferidoEmbajadorFields
          referido={formData.referido ?? null}
          embajadorId={formData.embajador_id || ""}
          onChange={(referido, embajador_id) => {
            setFormData({ ...formData, referido, embajador_id });
            if (editErrors?.embajador_id) {
              const resto = { ...editErrors };
              delete resto.embajador_id;
              setEditErrors(resto);
            }
          }}
          conductorId={conductorId}
          disabled={saving}
          error={editErrors?.embajador_id}
        />

        <div className="section-title">Información de Seguridad</div>

        <div className="form-row-3">
          <div className="form-group">
            <label className="form-label">Fecha de Incorporación</label>
            <input
              type="date"
              className="form-input"
              value={formData.fecha_contratacion}
              onChange={(e) =>
                setFormData({ ...formData, fecha_contratacion: e.target.value })
              }
              disabled={saving}
            />
          </div>
          <div className="form-group">
            <label className="form-label">Fecha Reincorporación</label>
            <input
              type="date"
              className="form-input"
              value={formData.fecha_reincorpoaracion}
              onChange={(e) =>
                setFormData({
                  ...formData,
                  fecha_reincorpoaracion: e.target.value,
                })
              }
              disabled={saving}
            />
          </div>
          <div className="form-group">
            <label className="form-label">Estado *</label>
            <select
              className="form-input"
              style={editErrors.estado_id ? { borderColor: '#ff0033' } : undefined}
              value={formData.estado_id}
              onChange={(e) => {
                setFormData({ ...formData, estado_id: e.target.value })
                if (e.target.value) setEditErrors((prev: Record<string, string>) => { const { estado_id: _removed, ...rest } = prev; void _removed; return rest })
              }}
              disabled={saving}
            >
              <option value="">Seleccionar...</option>
              {estadosConductor.map((estado: any) => (
                <option key={estado.id} value={estado.id}>
                  {estado.descripcion}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Campos adicionales si el estado es Baja */}
        {estadosConductor.find((e: any) => e.id === formData.estado_id)?.descripcion?.toLowerCase().includes('baja') && (
          <>
            <div className="form-row" style={{ marginTop: '12px' }}>
              <div className="form-group">
                <label className="form-label">Fecha de Terminación *</label>
                <input
                  type="date"
                  className="form-input"
                  value={formData.fecha_terminacion || ''}
                  onChange={(e) =>
                    setFormData({ ...formData, fecha_terminacion: e.target.value })
                  }
                  disabled={saving}
                  style={{ borderColor: '#ff0033' }}
                />
              </div>
              <div className="form-group" style={{ display: 'flex', alignItems: 'flex-end' }}>
                {loadingImpacto ? (
                  <div style={{
                    width: '100%',
                    padding: '10px 12px',
                    border: '1px dashed #d1d5db',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: '12px',
                    color: '#6b7280',
                  }}>
                    Calculando impacto...
                  </div>
                ) : impactoBajaUI && (impactoBajaUI.cobrosCount > 0 || impactoBajaUI.penalidadesCount > 0) ? (
                  <button
                    type="button"
                    onClick={onVerImpactoDetalle}
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      background: '#FEF3C7',
                      border: '1px solid #F59E0B',
                      borderRadius: 'var(--radius-sm)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                    title="Ver detalle de cuotas afectadas"
                  >
                    <AlertTriangle size={18} color="#B45309" />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: '12px', color: '#92400E' }}>
                        Fraccionamientos pendientes
                      </div>
                      <div style={{ fontSize: '11px', color: '#78350F', marginTop: '2px' }}>
                        {impactoBajaUI.cobrosCount + impactoBajaUI.penalidadesCount} cuota(s) — {formatPlata(impactoBajaUI.cobrosMonto + impactoBajaUI.penalidadesMonto)}. Click para ver detalle.
                      </div>
                    </div>
                  </button>
                ) : impactoBajaUI ? (
                  <EmptyState size="sm" title="Sin fraccionamientos pendientes." />
                ) : null}
              </div>
            </div>
            <div className="form-row">
              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Motivo de Baja *</label>
                <textarea
                  className="form-input"
                  value={formData.motivo_baja || ''}
                  onChange={(e) =>
                    setFormData({ ...formData, motivo_baja: e.target.value })
                  }
                  disabled={saving}
                  placeholder="Describa el motivo de la baja..."
                  rows={3}
                  style={{ borderColor: '#ff0033', resize: 'vertical' }}
                />
              </div>
            </div>
          </>
        )}

        </>)}
        {pestana === 'documentacion' && (<>
        <div className="section-title">Documentación e iButton</div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label">Link de Documentación (Drive)</label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                type="url"
                className="form-input"
                value={formData.url_documentacion}
                onChange={(e) =>
                  setFormData({ ...formData, url_documentacion: e.target.value })
                }
                disabled={saving}
                placeholder="https://drive.google.com/..."
                style={{ flex: 1 }}
              />
              {formData.url_documentacion && (
                <a
                  href={formData.url_documentacion}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary"
                  style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '8px 12px' }}
                >
                  Ver
                </a>
              )}
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Número de iButton</label>
            <input
              type="text"
              className="form-input"
              value={formData.numero_ibutton}
              onChange={(e) =>
                setFormData({ ...formData, numero_ibutton: e.target.value })
              }
              disabled={saving}
              placeholder="Ej: IB-001234"
            />
          </div>
        </div>

        <div className="form-row">
          <div className="form-group">
            <label className="form-label">Id Perfil Intercom</label>
            <input
              type="text"
              className="form-input"
              value={formData.intercom_id}
              onChange={(e) =>
                setFormData({ ...formData, intercom_id: e.target.value })
              }
              disabled={saving}
              placeholder="Ej: 6839e3685ecb51f48e0f6b7f"
            />
          </div>
          <div className="form-group">
            <label className="form-label">ID Conversación Intercom</label>
            <input
              type="text"
              className="form-input"
              value={formData.id_conversation}
              onChange={(e) =>
                setFormData({ ...formData, id_conversation: e.target.value })
              }
              disabled={saving}
              placeholder="Ej: 215474263498408"
            />
          </div>
        </div>
        </>)}

        </div>
        <div className="modal-footer">
          <button
            className="btn-secondary"
            onClick={() => {
              setShowEditModal(false);
              setSelectedConductor(null);
              resetForm();
            }}
            disabled={saving}
          >
            Cancelar
          </button>
          <button
            className="btn-primary"
            onClick={handleUpdate}
            disabled={saving}
          >
            {saving ? "Guardando..." : "Guardar Cambios"}
          </button>
        </div>
      </div>
    </div>
  );
}

function ModalEliminar({
  selectedConductor,
  saving,
  handleDelete,
  setShowDeleteModal,
  setSelectedConductor,
}: any) {
  return (
    <div
      className="modal-overlay"
      onClick={() => !saving && setShowDeleteModal(false)}
    >
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 style={{ color: "#ff0033" }}>Eliminar Conductor</h2>
          <button
            className="modal-close"
            onClick={() => !saving && setShowDeleteModal(false)}
            type="button"
          >
            ×
          </button>
        </div>
        <div className="modal-body">
        <div className="delete-warning">
          <div
            className="delete-warning-title"
            style={{ display: "flex", alignItems: "center", gap: "8px" }}
          >
            <AlertTriangle size={20} /> Advertencia
          </div>
          <div className="delete-warning-text">
            Estás a punto de eliminar al conductor{" "}
            <strong>{selectedConductor.nombre_completo}</strong> (DNI:{" "}
            {selectedConductor.dni}). Esta acción es{" "}
            <strong>irreversible</strong>.
          </div>
        </div>
        <p style={{ color: "#6B7280", fontSize: "14px" }}>
          ¿Estás seguro de que deseas continuar?
        </p>
        </div>
        <div className="modal-footer">
          <button
            className="btn-secondary"
            onClick={() => {
              setShowDeleteModal(false);
              setSelectedConductor(null);
            }}
            disabled={saving}
          >
            Cancelar
          </button>
          <button
            className="btn-primary"
            onClick={handleDelete}
            disabled={saving}
            style={{ background: "#ff0033" }}
          >
            {saving ? "Eliminando..." : "Sí, Eliminar"}
          </button>
        </div>
      </div>
    </div>
  );
}

type PestanaDetalle = 'personal' | 'licencia' | 'contacto' | 'estado' | 'historial'

const PESTANAS_DETALLE: TabsBarItem<PestanaDetalle>[] = [
  { id: 'personal', label: 'Personal', icon: User },
  { id: 'licencia', label: 'Licencia', icon: IdCard },
  { id: 'contacto', label: 'Contacto', icon: Phone },
  { id: 'estado', label: 'Estado', icon: Briefcase },
  { id: 'historial', label: 'Historial', icon: History },
]

function ModalDetalles({
  selectedConductor,
  setShowDetailsModal,
  onConductorUpdated,
  apps,
}: any) {
  const { nombrePorId: embajadorPorId } = useConductoresEmbajador();
  const [vehiculosAsignados, setVehiculosAsignados] = useState<any[]>([]);
  const [loadingVehiculos, setLoadingVehiculos] = useState(true);
  const [historialBajas, setHistorialBajas] = useState<any[]>([]);
  const [loadingBajas, setLoadingBajas] = useState(true);
  const [syncingEmail, setSyncingEmail] = useState(false);
  const [conductorEmail, setConductorEmail] = useState<string>(selectedConductor?.email || '');
  const [editingEmail, setEditingEmail] = useState(false);
  const [savingEmail, setSavingEmail] = useState(false);
  const [pestana, setPestana] = useState<PestanaDetalle>('personal');

  const saveEmail = async () => {
    if (!selectedConductor) return;
    setSavingEmail(true);
    try {
      const { error } = await supabase
        .from('conductores')
        .update({ email: conductorEmail || null })
        .eq('id', selectedConductor.id);
      if (error) throw error;
      selectedConductor.email = conductorEmail;
      onConductorUpdated?.();
      setEditingEmail(false);
      showSuccess('Email Actualizado', conductorEmail || 'Email eliminado');
    } catch {
      showError('Error', 'No se pudo guardar el email');
    } finally {
      setSavingEmail(false);
    }
  };

  const syncEmailFromCabify = async () => {
    if (!selectedConductor) return;

    setSyncingEmail(true);
    try {
      const dni = normalizeDni(selectedConductor.numero_dni);
      const primerNombre = (selectedConductor.nombres || '').split(' ')[0];
      const primerApellido = (selectedConductor.apellidos || '').split(' ')[0];

      // Buscar email en cabify_historico (datos ya sincronizados)
      let email: string | null = null;

      if (dni) {
        const { data } = await supabase
          .from('cabify_historico')
          .select('email')
          .eq('dni', selectedConductor.numero_dni)
          .not('email', 'is', null)
          .neq('email', '')
          .limit(1)
          .single();
        email = data?.email || null;
      }

      if (!email && primerNombre && primerApellido) {
        const { data } = await supabase
          .from('cabify_historico')
          .select('email')
          .ilike('nombre', `%${primerNombre}%`)
          .ilike('apellido', `%${primerApellido}%`)
          .not('email', 'is', null)
          .neq('email', '')
          .limit(1)
          .single();
        email = data?.email || null;
      }

      if (!email) {
        Alerta.fire({
          icon: 'info',
          title: 'Sin coincidencia',
          text: `No se encontró email en datos de Cabify con DNI "${dni || 'N/A'}" ni nombre "${primerNombre} ${primerApellido}"`,
          confirmButtonColor: '#FF0033',
        });
        return;
      }

      // Update in DB
      const { error } = await supabase
        .from('conductores')
        .update({ email })
        .eq('id', selectedConductor.id);

      if (error) throw error;

      setConductorEmail(email);
      selectedConductor.email = email;
      onConductorUpdated?.();
      showSuccess('Email Actualizado', `Email sincronizado: ${email}`);
    } catch (err: any) {
      const message = err instanceof Error ? err.message : String(err);
      showError('Error', 'Error al sincronizar email: ' + message);
    } finally {
      setSyncingEmail(false);
    }
  };

  // Cargar historial de vehículos asignados
  useEffect(() => {
    const fetchVehiculosAsignados = async () => {
      if (!selectedConductor?.id) return;

      setLoadingVehiculos(true);
      try {
        const { data, error } = await supabase
          .from('asignaciones_conductores')
          .select(`
            id,
            horario,
            estado,
            fecha_inicio,
            fecha_fin,
            created_at,
            asignaciones!inner (
              id,
              codigo,
              estado,
              modalidad,
              horario,
              fecha_inicio,
              fecha_fin,
              vehiculos (
                id,
                patente,
                marca,
                modelo,
                anio
              )
            )
          `)
          .eq('conductor_id', selectedConductor.id)
          .not('asignaciones.estado', 'eq', 'cancelada')
          .order('created_at', { ascending: false });

        if (error) throw error;
        setVehiculosAsignados(data || []);
      } catch {
        // silently ignored
      } finally {
        setLoadingVehiculos(false);
      }
    };

    fetchVehiculosAsignados();
  }, [selectedConductor?.id]);

  // Cargar historial de bajas/reactivaciones del conductor.
  useEffect(() => {
    const fetchHistorialBajas = async () => {
      if (!selectedConductor?.id) return;
      setLoadingBajas(true);
      try {
        const { data, error } = await supabase
          .from('conductores_historial_bajas')
          .select('id, tipo_evento, estado_anterior, estado_nuevo, motivo_baja, usuario_nombre, fecha_terminacion_nueva, created_at')
          .eq('conductor_id', selectedConductor.id)
          .order('created_at', { ascending: false });
        if (error) throw error;
        setHistorialBajas(data || []);
      } catch {
        setHistorialBajas([]);
      } finally {
        setLoadingBajas(false);
      }
    };
    fetchHistorialBajas();
  }, [selectedConductor?.id]);

  // Helper para obtener el estado badge del conductor en la asignación
  // Tiene en cuenta tanto el estado del conductor (asignaciones_conductores.estado)
  // como el estado de la asignación padre (asignaciones.estado)
  const getConductorAsignacionEstadoBadge = (conductorEstado: string, asignacionEstado?: string) => {
    // Si la asignación padre está programada, mostrar como "Programada" sin importar el estado del conductor
    if (asignacionEstado === 'programado') {
      return { bg: 'rgba(234, 179, 8, 0.1)', color: '#A16207', label: 'Programada' };
    }
    const estados: Record<string, { bg: string; color: string; label: string }> = {
      activo: { bg: 'rgba(34, 197, 94, 0.1)', color: '#22C55E', label: 'Activa' },
      asignado: { bg: 'rgba(59, 130, 246, 0.1)', color: '#3B82F6', label: 'Asignado' },
      cancelado: { bg: 'rgba(239, 68, 68, 0.1)', color: '#EF4444', label: 'Cancelada' },
      completado: { bg: 'rgba(107, 114, 128, 0.1)', color: '#6B7280', label: 'Finalizada' },
    };
    return estados[conductorEstado] || { bg: 'rgba(107, 114, 128, 0.1)', color: '#6B7280', label: conductorEstado };
  };

  // Helper para obtener el turno badge
  const getTurnoBadge = (turno: string) => {
    if (turno === 'diurno') {
      return { bg: 'linear-gradient(135deg, #FEF3C7 0%, #FDE68A 100%)', color: '#92400E', label: 'DIURNO' };
    }
    if (turno === 'nocturno') {
      return { bg: '#DBEAFE', color: '#1E40AF', label: 'NOCTURNO' };
    }
    return { bg: '#F3F4F6', color: '#374151', label: 'A CARGO' };
  };

  return (
    <div className="modal-overlay" onClick={() => setShowDetailsModal(false)}>
      <div className="modal-content cond-edit-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '760px' }}>
        <div className="modal-header">
          <div className="cond-detalle-header-titulo">
            <h2>Detalles del Conductor</h2>
            {/* Nombre fijo en la cabecera: sigue visible al hacer scroll en el detalle */}
            <div className="cond-detalle-header-nombre">
              {`${selectedConductor.nombres || ''} ${selectedConductor.apellidos || ''}`.trim() || 'Sin nombre'}
              {selectedConductor.numero_dni && (
                <span className="cond-detalle-header-dni">DNI {selectedConductor.numero_dni}</span>
              )}
            </div>
          </div>
          <button
            className="modal-close"
            onClick={() => setShowDetailsModal(false)}
            type="button"
          >
            ×
          </button>
        </div>
        {/* Pestañas por sección; el modal tiene alto fijo y cada pestaña se desplaza adentro */}
        <TabsBar
          className="tabs-bar--modal"
          ariaLabel="Detalle del conductor"
          tabs={PESTANAS_DETALLE.map(t => (
            t.id === 'historial' && !loadingVehiculos && !loadingBajas
              ? { ...t, count: vehiculosAsignados.length + historialBajas.length }
              : t
          ))}
          active={pestana}
          onChange={setPestana}
        />
        <div className="modal-body">
        {pestana === 'personal' && (<>
        <div className="section-title">Información Personal</div>
        <div className="details-grid">
          <div>
            <label className="detail-label">NOMBRES</label>
            <div className="detail-value">{selectedConductor.nombres}</div>
          </div>
          <div>
            <label className="detail-label">APELLIDOS</label>
            <div className="detail-value">{selectedConductor.apellidos}</div>
          </div>
          <div>
            <label className="detail-label">NÚMERO DNI</label>
            <div className="detail-value">
              {selectedConductor.numero_dni || "N/A"}
            </div>
          </div>
          <div>
            <label className="detail-label">CUIT</label>
            <div className="detail-value">
              {selectedConductor.numero_cuit || "N/A"}
            </div>
          </div>
          <div>
            <label className="detail-label">NÚMERO IBUTTON</label>
            <div className="detail-value">
              {(selectedConductor as any).numero_ibutton || "N/A"}
            </div>
          </div>
          <div>
            <label className="detail-label">MONOTRIBUTO</label>
            <div className="detail-value">
              {(selectedConductor as any).monotributo ? "Sí" : "No"}
            </div>
          </div>
          {!(selectedConductor as any).monotributo && (
            <div>
              <label className="detail-label">MOTIVO SIN MONOTRIBUTO</label>
              <div className="detail-value">
                {(selectedConductor as any).motivo_sin_monotributo || "N/A"}
              </div>
            </div>
          )}
          <div>
            <label className="detail-label">FECHA NACIMIENTO</label>
            <div className="detail-value">
              {selectedConductor.fecha_nacimiento
                ? formatFecha(selectedConductor.fecha_nacimiento)
                : "N/A"}
            </div>
          </div>
          <div>
            <label className="detail-label">NACIONALIDAD</label>
            <div className="detail-value">
              {selectedConductor.nacionalidades?.descripcion || "N/A"}
            </div>
          </div>
          <div>
            <label className="detail-label">ESTADO CIVIL</label>
            <div className="detail-value">
              {selectedConductor.estados_civiles?.descripcion || "N/A"}
            </div>
          </div>
          <div>
            <label className="detail-label">ZONA</label>
            <div className="detail-value">
              {selectedConductor.zona || "N/A"}
            </div>
          </div>
          <div>
            <label className="detail-label">SEDE</label>
            <div className="detail-value">
              {(selectedConductor as any).sedes?.nombre || "N/A"}
            </div>
          </div>
          <div>
            <label className="detail-label">CBU</label>
            <div className="detail-value">
              {(selectedConductor as any).cbu || "N/A"}
            </div>
          </div>
          <div>
            <label className="detail-label">PREFERENCIA DE TURNO</label>
            <div className="detail-value">
              {(() => {
                const t = (selectedConductor as any).preferencia_turno;
                if (t === 'DIURNO') return 'Diurno';
                if (t === 'NOCTURNO') return 'Nocturno';
                if (t === 'A_CARGO') return 'A Cargo';
                if (t === 'SIN_PREFERENCIA' || !t) return 'Ambos';
                return t;
              })()}
            </div>
          </div>
          <div>
            <label className="detail-label">APP</label>
            <div className="detail-value">
              {/* Cabify / DiDi / ambos en la semana actual (appsPagoService) */}
              <AppBadges apps={apps} sinDato="Sin app esta semana" />
            </div>
          </div>
        </div>

        </>)}

        {pestana === 'licencia' && (<>
        <div className="section-title">Licencia de Conducir</div>
        <AlertasLicencia
          mensajes={alertasLicencia(clasesDeLicencia(
            ((selectedConductor as any).licencias_categorias || []).map((c: any) => c?.codigo),
            (selectedConductor as any).categoria_licencia,
            (selectedConductor as any).categoria_licencia_otra,
          ))}
        />
        <div className="details-grid">
          <div>
            <label className="detail-label">¿TIENE LICENCIA?</label>
            <div className="detail-value">
              {licenciaSiNo((selectedConductor as any).tiene_licencia) || "N/A"}
            </div>
          </div>
          <div>
            <label className="detail-label">NRO. LICENCIA</label>
            <div className="detail-value">
              {selectedConductor.numero_licencia || "N/A"}
            </div>
          </div>
          <div>
            <label className="detail-label">CATEGORÍA</label>
            <div className="detail-value">
              {(selectedConductor as any).categoria_licencia === "Otros"
                ? `Otros: ${(selectedConductor as any).categoria_licencia_otra || "-"}`
                : (selectedConductor as any).categoria_licencia || "N/A"}
            </div>
          </div>
          <div>
            <label className="detail-label">OBTENCIÓN DE LA CATEGORÍA</label>
            <div className="detail-value">
              {(selectedConductor as any).fecha_categoria_licencia ? formatFecha((selectedConductor as any).fecha_categoria_licencia) : "N/A"}
            </div>
          </div>
          <div>
            <label className="detail-label">OBTENCIÓN B1</label>
            <div className="detail-value">
              {(selectedConductor as any).fecha_licencia_b1 ? formatFecha((selectedConductor as any).fecha_licencia_b1) : "N/A"}
            </div>
          </div>
          <div>
            <label className="detail-label">OBTENCIÓN D1</label>
            <div className="detail-value">
              {(selectedConductor as any).fecha_licencia_d1 ? formatFecha((selectedConductor as any).fecha_licencia_d1) : "N/A"}
            </div>
          </div>
          <div style={{ gridColumn: "1 / -1" }}>
            <label className="detail-label">CATEGORÍAS (HISTÓRICO)</label>
            <div className="detail-value" style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
              {Array.isArray((selectedConductor as any).licencias_categorias) &&
              (selectedConductor as any).licencias_categorias.length > 0
                ? (selectedConductor as any).licencias_categorias.map((cat: any, idx: number) => (
                    <span
                      key={idx}
                      style={{
                        background: "#DBEAFE",
                        color: "#1E40AF",
                        padding: "4px 8px",
                        borderRadius: 'var(--radius-xs)',
                        fontSize: "12px",
                        fontWeight: "600",
                      }}
                    >
                      {cat.descripcion}
                    </span>
                  ))
                : "N/A"}
            </div>
          </div>
          <div>
            <label className="detail-label">VENCIMIENTO</label>
            <div className="detail-value">
              {formatFecha(selectedConductor.licencia_vencimiento)}
            </div>
          </div>
          <div>
            <label className="detail-label">ESTADO</label>
            <div className="detail-value">
              {selectedConductor.licencias_estados?.descripcion || "N/A"}
            </div>
          </div>
          <div>
            <label className="detail-label">TIPO DE LICENCIA</label>
            <div className="detail-value">
              {selectedConductor.licencias_tipos?.descripcion || "N/A"}
            </div>
          </div>
        </div>

        </>)}

        {pestana === 'contacto' && (<>
        <div className="section-title">Contacto</div>
        <div className="details-grid">
          <div>
            <label className="detail-label">Teléfono (WhatsApp)</label>
            <div className="detail-value">
              {selectedConductor.telefono_contacto || "N/A"}
            </div>
          </div>
          {(selectedConductor as any).guia ? (
            <div>
              <label className="detail-label">Capitán</label>
              <div className="detail-value">{(selectedConductor as any).guia}</div>
            </div>
          ) : null}
          {/* Siempre visibles (N/A si están vacíos); solo se ocultan si la columna no existe */}
          {'telefono_secundario' in selectedConductor && (
            <div>
              <label className="detail-label">Teléfono secundario (personal / otra app)</label>
              <div className="detail-value">{(selectedConductor as any).telefono_secundario || 'N/A'}</div>
            </div>
          )}
          {'correo_personal' in selectedConductor && (
            <div>
              <label className="detail-label">Mail personal / respaldo</label>
              <div className="detail-value">{(selectedConductor as any).correo_personal || 'N/A'}</div>
            </div>
          )}
          <div>
            <label className="detail-label">Email app móvil (Cabify)</label>
            <div className="detail-value" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              {editingEmail ? (
                <>
                  <input
                    type="email"
                    className="form-input"
                    style={{ flex: 1, padding: '4px 8px', fontSize: '13px' }}
                    value={conductorEmail}
                    onChange={(e) => setConductorEmail(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') saveEmail(); if (e.key === 'Escape') { setConductorEmail(selectedConductor?.email || ''); setEditingEmail(false); } }}
                    autoFocus
                    disabled={savingEmail}
                  />
                  <button
                    className="dt-btn-action dt-btn-success"
                    onClick={saveEmail}
                    disabled={savingEmail}
                    title="Guardar"
                    style={{ padding: '4px', minWidth: '24px', minHeight: '24px' }}
                  >
                    {savingEmail ? <Loader2 size={13} className="spin-animation" /> : <Check size={14} />}
                  </button>
                  <button
                    className="dt-btn-action"
                    onClick={() => { setConductorEmail(selectedConductor?.email || ''); setEditingEmail(false); }}
                    title="Cancelar"
                    style={{ padding: '4px', minWidth: '24px', minHeight: '24px' }}
                  >
                    <X size={14} />
                  </button>
                </>
              ) : (
                <>
                  <span
                    style={{ cursor: 'pointer' }}
                    onClick={() => setEditingEmail(true)}
                    title="Click para editar"
                  >
                    {conductorEmail || "N/A"}
                  </span>
                  <button
                    className="dt-btn-action dt-btn-info"
                    onClick={() => setEditingEmail(true)}
                    title="Editar email"
                    style={{ padding: '4px', minWidth: '24px', minHeight: '24px' }}
                  >
                    <Edit2 size={13} />
                  </button>
                  <button
                    className="dt-btn-action dt-btn-info"
                    onClick={syncEmailFromCabify}
                    disabled={syncingEmail}
                    title="Sincronizar email desde Cabify"
                    style={{ padding: '4px', minWidth: '24px', minHeight: '24px' }}
                  >
                    <RefreshCw size={13} className={syncingEmail ? 'spin-animation' : ''} />
                  </button>
                </>
              )}
            </div>
          </div>
          <div style={{ gridColumn: "1 / -1" }}>
            <label className="detail-label">DIRECCIÓN</label>
            <div className="detail-value">
              {selectedConductor.direccion || "N/A"}
            </div>
          </div>
        </div>

        <div className="section-title">Contacto de Emergencia</div>
        <div className="details-grid">
          <div>
            <label className="detail-label">NOMBRE CONTACTO</label>
            <div className="detail-value">
              {selectedConductor.contacto_emergencia || "N/A"}
            </div>
          </div>
          <div>
            <label className="detail-label">TELÉFONO EMERGENCIA</label>
            <div className="detail-value">
              {selectedConductor.telefono_emergencia || "N/A"}
            </div>
          </div>
        </div>

        </>)}

        {pestana === 'estado' && (<>
        <div className="section-title">Estado</div>
        <div className="details-grid">
          <div>
            <label className="detail-label">ESTADO ACTUAL</label>
            <div className="detail-value">
              {(() => {
                const badgeStyle = getEstadoConductorBadgeStyle(selectedConductor.conductores_estados);
                return (
                  <span
                    className="badge"
                    style={{
                      backgroundColor: badgeStyle.bg,
                      color: badgeStyle.color,
                      padding: "4px 12px",
                      borderRadius: 'var(--radius-lg)',
                      fontSize: "12px",
                      fontWeight: "600",
                    }}
                  >
                    {getEstadoConductorDisplay(selectedConductor.conductores_estados)}
                  </span>
                );
              })()}
            </div>
          </div>
          {selectedConductor.conductores_estados?.codigo?.toLowerCase().includes('baja') && (
            <>
              <div>
                <label className="detail-label">FECHA DE TERMINACIÓN</label>
                <div className="detail-value">
                  {selectedConductor.fecha_terminacion
                    ? formatFecha(String(selectedConductor.fecha_terminacion).substring(0, 10))
                    : "N/A"}
                </div>
              </div>
              <div style={{ gridColumn: "1 / -1" }}>
                <label className="detail-label">MOTIVO DE BAJA</label>
                <div className="detail-value" style={{
                  background: '#FEF2F2',
                  padding: '8px 12px',
                  borderRadius: 'var(--radius-sm)',
                  color: '#991B1B',
                  fontSize: '13px'
                }}>
                  {selectedConductor.motivo_baja || "Sin especificar"}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="section-title">Información Adicional</div>
        <div className="details-grid">
          <div>
            <label className="detail-label">ANTECEDENTES PENALES</label>
            <div className="detail-value">
              {(selectedConductor as any).antecedentes_penales ? "Sí" : "No"}
            </div>
          </div>
          <div>
            <label className="detail-label">COCHERA PROPIA</label>
            <div className="detail-value">
              {(selectedConductor as any).cochera_propia ? "Sí" : "No"}
            </div>
          </div>
          <div>
            <label className="detail-label">REFERIDO</label>
            <div className="detail-value">
              {(selectedConductor as any).referido === true
                ? "Sí"
                : (selectedConductor as any).referido === false ? "No" : "-"}
            </div>
          </div>
          <div>
            <label className="detail-label">EMBAJADOR</label>
            <div className="detail-value">
              {(selectedConductor as any).embajador_id
                ? embajadorPorId.get((selectedConductor as any).embajador_id) || "-"
                : "-"}
            </div>
          </div>
          <div>
            <label className="detail-label">FECHA DE INCORPORACIÓN</label>
            <div className="detail-value">
              {(selectedConductor as any).fecha_contratacion
                ? formatFecha(String((selectedConductor as any).fecha_contratacion).substring(0, 10))
                : "N/A"}
            </div>
          </div>
          <div>
            <label className="detail-label">FECHA REINCORPORACIÓN</label>
            <div className="detail-value">
              {(selectedConductor as any).fecha_reincorpoaracion
                ? formatFecha(String((selectedConductor as any).fecha_reincorpoaracion).substring(0, 10))
                : "N/A"}
            </div>
          </div>
          <div style={{ gridColumn: "1 / -1" }}>
            <label className="detail-label">LINK DE DOCUMENTACIÓN</label>
            <div className="detail-value">
              {(selectedConductor as any).url_documentacion ? (
                <a
                  href={(selectedConductor as any).url_documentacion}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: '#3B82F6', textDecoration: 'underline', wordBreak: 'break-all' }}
                >
                  {(selectedConductor as any).url_documentacion}
                </a>
              ) : "N/A"}
            </div>
          </div>
        </div>

        </>)}

        {pestana === 'historial' && (<>
        {/* Historial de Vehículos Asignados */}
        <div className="section-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          Historial de Vehículos
          {!loadingVehiculos && (
            <span style={{
              fontSize: '12px',
              color: 'var(--text-tertiary)',
              fontWeight: 'normal'
            }}>
              ({vehiculosAsignados.length})
            </span>
          )}
        </div>

        <div className="vehiculos-historial-container">
          {loadingVehiculos ? (
            <Spinner size="sm" message="Cargando historial..." />
          ) : vehiculosAsignados.length === 0 ? (
            <EmptyState size="sm" title="Sin vehículos asignados" />
          ) : (
            <div className="vehiculos-historial-list">
              {vehiculosAsignados.map((item) => {
                const asig = item.asignaciones;
                const vehiculo = asig?.vehiculos;
                const estadoBadge = getConductorAsignacionEstadoBadge(item.estado, asig?.estado);
                const turnoBadge = getTurnoBadge(item.horario);
                const isActiva = asig?.estado === 'activa';
                const isProgramada = asig?.estado === 'programado';

                return (
                  <div
                    key={item.id}
                    className={`vehiculo-historial-item ${isActiva ? 'activa' : ''} ${isProgramada ? 'programada' : ''}`}
                  >
                    <div className="vehiculo-info">
                      <div className="vehiculo-codigo">
                        {vehiculo?.patente || asig?.codigo || 'N/A'}
                      </div>
                      <div className="vehiculo-detalle">
                        {vehiculo?.marca && vehiculo?.modelo && (
                          <span className="vehiculo-modelo">
                            {vehiculo.marca} {vehiculo.modelo} {vehiculo.anio ? `(${vehiculo.anio})` : ''}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="vehiculo-asignacion-info">
                      <span
                        className="turno-badge"
                        style={{ color: turnoBadge.color }}
                      >
                        {turnoBadge.label}
                      </span>
                      <span
                        className="estado-asig-badge"
                        style={{ color: estadoBadge.color }}
                      >
                        {estadoBadge.label}
                      </span>
                    </div>
                    <div className="vehiculo-fecha">
                      {(item.fecha_inicio || asig?.fecha_inicio) && (
                        <span>
                          {formatFecha(item.fecha_inicio || asig.fecha_inicio)}
                          {(item.fecha_fin || asig?.fecha_fin) && ` - ${formatFecha(item.fecha_fin || asig.fecha_fin)}`}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Historial de Bajas y Reactivaciones */}
        <div className="section-title" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '16px' }}>
          Historial de Bajas y Reactivaciones
          {!loadingBajas && (
            <span style={{ fontSize: '12px', color: 'var(--text-tertiary)', fontWeight: 'normal' }}>
              ({historialBajas.length})
            </span>
          )}
        </div>
        <div className="vehiculos-historial-container">
          {loadingBajas ? (
            <Spinner size="sm" message="Cargando historial..." />
          ) : historialBajas.length === 0 ? (
            <EmptyState size="sm" title="Sin bajas ni reactivaciones registradas" />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {historialBajas.map((b) => {
                const esBaja = b.tipo_evento === 'baja';
                const color = esBaja ? '#dc2626' : '#059669';
                const bg = esBaja ? 'rgba(220,38,38,0.06)' : 'rgba(5,150,105,0.06)';
                // Mostrar la fecha efectiva de terminación (baja). Para reactivaciones,
                // que no tienen fecha de terminación, se usa la de creación del registro.
                const fecha = b.fecha_terminacion_nueva
                  ? formatFecha(String(b.fecha_terminacion_nueva).substring(0, 10))
                  : (b.created_at
                      ? formatFecha(b.created_at)
                      : '—');
                return (
                  <div key={b.id} style={{ borderLeft: `3px solid ${color}`, background: bg, borderRadius: 'var(--radius-md)', padding: '10px 12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ background: color, color: '#fff', fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: 'var(--radius-full)' }}>
                        {esBaja ? 'Baja' : 'Reactivación'}
                      </span>
                      <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                        {(b.estado_anterior || '—')} → {(b.estado_nuevo || '—')}
                      </span>
                      <span style={{ marginLeft: 'auto', fontSize: '12px', color: 'var(--text-tertiary)' }}>{fecha}</span>
                    </div>
                    {b.motivo_baja && (
                      <div style={{ marginTop: '4px', fontSize: '13px', color: 'var(--text-primary)' }}>
                        <b>Motivo:</b> {b.motivo_baja}
                      </div>
                    )}
                    <div style={{ marginTop: '4px', fontSize: '12px', color: 'var(--text-tertiary)' }}>
                      Por {b.usuario_nombre || '—'}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        </>)}
        </div>
        {(() => {
          const folderUrl = (selectedConductor as any).url_documentacion;
          const contractUrl = (selectedConductor as any).drive_contract_folder_url;
          return (
            <div className="modal-footer cond-detail-footer">
              <button
                className={`btn-sm ${folderUrl ? 'btn-primary' : 'btn-secondary'}`}
                disabled={!folderUrl}
                onClick={() => {
                  if (folderUrl) window.open(folderUrl, '_blank');
                  else Alerta.fire('Sin URL', 'Este conductor no tiene una URL de documentación configurada', 'info');
                }}
                style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                title={folderUrl ? 'Abrir carpeta de documentos' : 'Sin carpeta configurada'}
              >
                {folderUrl ? <FolderOpen size={14} /> : <FolderPlus size={14} />}
                {folderUrl ? 'Ver documentos' : 'Sin carpeta'}
              </button>
              <button
                className={`btn-sm ${contractUrl ? 'btn-primary' : 'btn-secondary'}`}
                disabled={!contractUrl}
                onClick={() => {
                  if (contractUrl) window.open(contractUrl, '_blank');
                }}
                style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                title={contractUrl ? 'Abrir historial de contratos' : 'Sin carpeta de contratos'}
              >
                <FileText size={14} />
                Ver historial contratos
              </button>
              <button
                className="btn-secondary"
                onClick={() => setShowDetailsModal(false)}
                style={{ justifyContent: 'center', marginLeft: 'auto' }}
              >
                Cerrar
              </button>
            </div>
          );
        })()}
      </div>
    </div>
  );
}

// Modal de confirmación para baja de conductor con asignaciones
function ModalConfirmBaja({
  conductor,
  affectedAssignments,
  onConfirm: _onConfirm,
  onCancel,
  onFinalizarSi,
  onBajaSinFinalizar,
  asignacionesFinalizadas,
  processing,
}: {
  conductor: ConductorWithRelations;
  affectedAssignments: any[];
  onConfirm: (motivo: string) => void;
  onCancel: () => void;
  onFinalizarSi: () => void;
  onBajaSinFinalizar: () => void;
  asignacionesFinalizadas: boolean;
  processing: boolean;
}) {
  const [_motivoBaja, _setMotivoBaja] = useState('');
  void _motivoBaja; void _setMotivoBaja; void _onConfirm;

  // Agrupar por tipo de asignación
  const turnoAssignments = affectedAssignments.filter(
    (a) => a.asignaciones?.horario === 'turno'
  );
  const cargoAssignments = affectedAssignments.filter(
    (a) => a.asignaciones?.horario === 'todo_dia'
  );

  // TURNO con compañero: no requiere pregunta de finalización, se resuelve automáticamente
  const turnoConCompanero = turnoAssignments.filter((a) => a.otherConductors?.length > 0);
  // TURNO solo (sin compañero): requiere pregunta igual que CARGO
  const turnoSolo = turnoAssignments.filter((a) => !a.otherConductors || a.otherConductors.length === 0);

  // Solo TURNO con compañero → flujo simplificado (no se pregunta, se da de baja directo)
  const soloTurnoConCompanero = turnoConCompanero.length > 0 && cargoAssignments.length === 0 && turnoSolo.length === 0;
  // Hay asignaciones que requieren pregunta de finalización (CARGO o TURNO solo)
  const _requiereFinalizacion = cargoAssignments.length > 0 || turnoSolo.length > 0;
  void _requiereFinalizacion;

  // Si alguna asignacion tiene devolucion pendiente, no mostrar boton de finalizar
  const hayDevolucionPendiente = affectedAssignments.some((a) => a.tieneDevolucionPendiente);

  return (
    <div className="modal-overlay" onClick={() => !processing && onCancel()}>
      <div
        className="modal-content baja-confirm-modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '600px' }}
      >
        <div className="modal-header">
          <h2 style={{ color: '#ff0033' }}>Confirmar Baja de Conductor</h2>
          <button
            className="modal-close"
            onClick={() => !processing && onCancel()}
            type="button"
          >
            ×
          </button>
        </div>
        <div className="modal-body">
        <div className="delete-warning" style={{ marginBottom: '20px' }}>
          <AlertTriangle size={24} />
          <div>
            <p style={{ margin: 0, fontWeight: '600' }}>
              El conductor <strong>{conductor.nombres} {conductor.apellidos}</strong> tiene{' '}
              {affectedAssignments.length} asignación(es) activa(s) o programada(s).
            </p>
            {soloTurnoConCompanero && (
              <p style={{ margin: '8px 0 0 0', fontSize: '13px', color: '#6B7280' }}>
                El conductor será removido del turno. La asignación continuará con el compañero y el turno quedará como Vacante.
              </p>
            )}
          </div>
        </div>

        <div className="affected-assignments-list">
          {cargoAssignments.length > 0 && (
            <div className="assignment-group">
              <h4>
                <span className="assignment-group-badge cargo">A CARGO</span>
                {cargoAssignments.length} asignación(es)
              </h4>
              <p className="info-text">
                Estas asignaciones serán <strong>finalizadas</strong> y los vehículos volverán a estado PKG ON.
              </p>
              <div className="assignment-items">
                {cargoAssignments.map((a: any) => (
                  <div key={a.id} className="assignment-item">
                    <span className="assignment-item-code">{a.asignaciones?.codigo}</span>
                    <span className="assignment-item-vehicle">
                      {a.asignaciones?.vehiculos?.patente} - {a.asignaciones?.vehiculos?.marca} {a.asignaciones?.vehiculos?.modelo}
                    </span>
                    <span className={`assignment-item-estado ${a.asignaciones?.estado}`}>
                      {a.asignaciones?.estado === 'activa' ? 'Activa' : 'Programada'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {turnoAssignments.length > 0 && (
            <div className="assignment-group">
              <h4>
                <span className="assignment-group-badge turno">TURNO</span>
                {turnoAssignments.length} asignación(es)
              </h4>
              <p className="info-text">
                El conductor será removido de su turno.{' '}
                {turnoConCompanero.length > 0 && turnoSolo.length === 0
                  ? 'La asignación continuará con el compañero y el turno quedará como Vacante.'
                  : turnoConCompanero.length > 0 && turnoSolo.length > 0
                    ? 'Las asignaciones con otro conductor continuarán con el turno vacante. Las asignaciones sin compañero serán finalizadas.'
                    : 'Si no hay otro conductor, la asignación será finalizada.'}
              </p>
              <div className="assignment-items">
                {turnoAssignments.map((a: any) => (
                  <div key={a.id} className="assignment-item">
                    <span className="assignment-item-code">{a.asignaciones?.codigo}</span>
                    <span className="assignment-item-vehicle">
                      {a.asignaciones?.vehiculos?.patente} - {a.asignaciones?.vehiculos?.marca} {a.asignaciones?.vehiculos?.modelo}
                    </span>
                    <span className={`assignment-item-turno ${a.horario}`}>
                      {a.horario === 'diurno' ? 'Diurno' : 'Nocturno'}
                    </span>
                    <span className={`assignment-item-estado ${a.asignaciones?.estado}`}>
                      {a.asignaciones?.estado === 'activa' ? 'Activa' : 'Programada'}
                    </span>
                    {a.otherConductors?.length > 0 && (
                      <span className="assignment-item-info">
                        (Hay otro conductor asignado)
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Alerta de finalización */}
        {hayDevolucionPendiente ? (
          <div style={{
            marginTop: '20px',
            padding: '16px',
            background: '#EFF6FF',
            border: '1px solid #93C5FD',
            borderRadius: 'var(--radius-md)',
          }}>
            <p style={{
              margin: 0,
              fontWeight: 700,
              fontSize: '14px',
              color: '#1D4ED8',
              marginBottom: '8px',
            }}>
              Este vehículo tiene una devolución programada
            </p>
            <p style={{
              margin: 0,
              fontSize: '13px',
              color: '#1E3A5F',
              lineHeight: '1.5',
            }}>
              La asignación se mantendrá activa y será finalizada automáticamente cuando Onboarding/Logística confirme la devolución del vehículo.
            </p>
          </div>
        ) : (
          <div style={{
            marginTop: '20px',
            padding: '16px',
            background: '#FFF8E1',
            border: '1px solid #FFD54F',
            borderRadius: 'var(--radius-md)',
          }}>
            <p style={{
              margin: 0,
              fontWeight: 700,
              fontSize: '14px',
              color: '#F57F17',
              marginBottom: '8px',
            }}>
              ¿Finalizar la asignación del conductor ahora?
            </p>
            <p style={{
              margin: 0,
              fontSize: '13px',
              color: '#5D4037',
              lineHeight: '1.5',
            }}>
              Si el conductor debe devolver el vehículo y se le programará una devolución, selecciona <strong>Mantener asignación</strong>: Onboarding/Logística gestionará la finalización al crear la programación de devolución.
              <br /><br />
              Si el conductor ya entregó el vehículo, selecciona <strong>Finalizar asignación</strong>.
            </p>
          </div>
        )}
        </div>
        <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
          <button
            className="btn-secondary"
            onClick={onCancel}
            disabled={processing}
          >
            Cancelar
          </button>
          {!hayDevolucionPendiente && (
            <button
              onClick={onFinalizarSi}
              disabled={processing || asignacionesFinalizadas}
              style={{
                background: asignacionesFinalizadas ? '#86EFAC' : '#16A34A',
                color: 'white',
                border: asignacionesFinalizadas ? '2px solid #16A34A' : 'none',
                padding: '10px 20px',
                borderRadius: 'var(--radius-sm)',
                fontWeight: '600',
                cursor: (processing || asignacionesFinalizadas) ? 'not-allowed' : 'pointer',
                opacity: (processing || asignacionesFinalizadas) ? 0.8 : 1,
              }}
            >
              {asignacionesFinalizadas ? 'Baja y asignación finalizada' : 'Dar de baja y finalizar asignación'}
            </button>
          )}
          <button
            onClick={onBajaSinFinalizar}
            disabled={processing}
            style={{
              background: '#6B7280',
              color: 'white',
              border: 'none',
              padding: '10px 20px',
              borderRadius: 'var(--radius-sm)',
              fontWeight: '600',
              cursor: processing ? 'not-allowed' : 'pointer',
              opacity: processing ? 0.7 : 1,
            }}
          >
            {processing ? 'Procesando...' : 'Dar de baja y mantener asignación'}
          </button>
        </div>
      </div>
    </div>
  );
}
