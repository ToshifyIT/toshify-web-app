// src/modules/onboarding/distribucion-mapa-v2/DistribucionMapaV2Module.tsx
//
// Submódulo "Distribución en mapa v2" — modo emparejamiento (propuesta B).
//
// Copia evolucionada del submódulo `distribucion-mapa`, que queda intacto.
// Novedades respecto del v1:
//   1. Iconografía propia por tipo de entidad (gorra de conductor / persona).
//   2. Distancia y tiempo REALES en vehículo (Distance Matrix). El tiempo es el
//      HABITUAL del recorrido, no el de un instante elegido: sin hora de salida
//      ni tráfico puntual, así el número es estable entre corridas. Se muestra
//      km y después tiempo.
//   3. Filtros segmentados: cada segmento muestra sólo sus filtros. Zona es
//      global; Turno aplica a ambos con semántica distinta.
//   4. Filtro nuevo "Conductor sin compañero".
//   5. Botón "Sugerir compañero" con panel derecho de pares (≤ 25 min por
//      defecto, regulable). Qué se cruza con qué lo decide el segmento activo:
//      Conductores cruza conductores, Leads cruza leads, Ambos cruza todo.
//   6. Búsqueda por tokens (arregla "Matias Albarado" -> "ALBARADO, MATIAS").
//   7. Los estados de lead de la tabla de Leads disponibles en filtros, con los
//      de inducción y "Listo Emparejar" preseleccionados.
//   8. Más datos de ficha: edad, licencia y vigencia, experiencia, antecedentes
//      penales y zona peligrosa.
//
// Sigue siendo de sólo lectura: propone pares, no crea ni modifica asignaciones.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useJsApiLoader } from '@react-google-maps/api'
import { Alerta } from '../../../components/ui/alertas'
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  Map as MapIcon,
  MapPin,
  ShieldAlert,
  Sparkles,
} from 'lucide-react'
import { useSede } from '../../../contexts/SedeContext'
import { supabase } from '../../../lib/supabase'
import type { Lead } from '../../../types/leads.types'
import { esGuiaActivo } from '../../leads/guias'
import { ConductorDetalleModal } from '../../conductores/panel/ConductorDetalleModal'
import {
  cargarPanelConductores,
  type ConductorPanelRow,
} from '../../conductores/panel/conductoresPanelService'
import { LeadDetalleModal } from './components/LeadDetalleModal'
import {
  GOOGLE_MAPS_API_KEY,
  GOOGLE_MAPS_LIBRARIES,
  GOOGLE_MAPS_LANGUAGE,
  GOOGLE_MAPS_REGION,
} from '../../../lib/googleMaps'
import {
  fetchConductoresMapa,
  fetchLeadsMapa,
  fetchZonasPeligrosas,
  faltanFuncionesCarga,
  geocodificarFaltantes,
  ESTADOS_LEAD_EXCLUIDOS,
  ESTADOS_LEAD_TODOS,
  SIN_ESTADO_LEAD,
  type ZonaPeligrosa,
} from './distribucionMapaV2Service'
import {
  clavePar,
  conexionesDesde,
  emparejarLeads,
  estimarPlanConductores,
  estimarPlanLeads,
  medirPar,
  sugerirMasPares,
  sugerirPares,
  UMBRAL_MINUTOS_DEFAULT,
  UMBRAL_MINUTOS_MAX,
} from './emparejamientoService'
import { coincideBusqueda, coordsValidas, mismaPersona, soloDigitos, turnoLeadATurno, turnoConductor } from './utils'
import type {
  EntidadMapa,
  ParSugerido,
  Radar,
} from './types'
import type { PersonaPrecargaPar, PrecargaParMapa } from '../../../types/programacionPrecarga.types'
import { guardarPrecargaPar } from '../../../types/programacionPrecarga.types'
import { FiltrosSidebar } from './components/FiltrosSidebar'
import { claveGuia, contarFiltrosActivos, creadoEnRango, filtrosIniciales, type FiltrosV2 } from './components/filtrosOpciones'
import { ciudadDe, SIN_UBICACION } from './ubicacion'
import { API_GEOCODING, API_MAPA } from './apisGoogle'
import {
  claveCelda,
  leerCeldas,
  resolverCeldas,
  type UbicacionCelda,
} from './celdasGeograficasService'
import { MapaCanvas } from './components/MapaCanvas'
import { colorEntidad, COLOR_TURNO_DIURNO, COLOR_TURNO_NOCTURNO, COLOR_TURNO_SINPREF, COLOR_TURNO_SIN_DATO } from './components/colores'
import { MenuFiltro } from './components/MenuFiltro'
import { SugerenciasDrawer } from './components/SugerenciasDrawer'
import { IconoEntidad } from './components/iconos'
import { Chip, InfoTip } from './components/ui'
import { procesarLeadsNuevos } from '../../leads/rutasLeadsService'
import { showWarning } from '../../../utils/toast'
import { Spinner } from '../../../components/ui/LoadingOverlay'
import { PatenteBadge } from '../../../components/ui/PatenteBadge'

// Cache perezoso del panel de conductores (consulta pesada). Se reusa para las
// fichas y se invalida al cambiar de sede. Mismo patrón que el v1.
let _panelCache: { sedeId: string | null; rows: ConductorPanelRow[] } | null = null
async function cargarPanelConductoresCache(sedeId: string | null): Promise<ConductorPanelRow[]> {
  if (_panelCache && _panelCache.sedeId === sedeId) return _panelCache.rows
  const rows = await cargarPanelConductores(sedeId)
  _panelCache = { sedeId, rows }
  return rows
}

/** Ancho del panel de filtros (el contenedor anima entre este valor y 0). */
const ANCHO_SIDEBAR = 250
/** Ancho de la lista flotante de resultados. */
const ANCHO_LISTA = 252
/** Ancho del panel de sugerencias (derecha). */
const ANCHO_DRAWER = 384
/**
 * Debajo de este ancho de ventana (tablet / celular) los paneles flotan sobre
 * el mapa en vez de empujarlo, de a uno por vez, y arrancan plegados: si no,
 * filtros + lista (500 px) taparían todo el mapa. Solo cambia la disposición.
 */
const ANCHO_PANTALLA_ANGOSTA = 900

/** Ancho actual de la ventana (se actualiza al girar o achicar la pantalla). */
function useAnchoVentana(): number {
  const [ancho, setAncho] = useState(() => (typeof window === 'undefined' ? 1440 : window.innerWidth))
  useEffect(() => {
    const alCambiar = () => setAncho(window.innerWidth)
    window.addEventListener('resize', alCambiar)
    return () => window.removeEventListener('resize', alCambiar)
  }, [])
  return ancho
}

/**
 * Alto que deja el módulo sin que la página haga scroll. El `calc(100vh - 64px)`
 * de base no conoce los paddings del layout, y si el módulo queda más alto que el
 * contenedor, al llegar al final de la lista o de los filtros la página entera
 * se desplaza y se pierde el encabezado. Se mide cuánto sobra en el contenedor
 * con scroll más cercano y se descuenta (al montar y al cambiar el tamaño).
 */
const ALTO_MINIMO = 480

function contenedorConScroll(el: HTMLElement): HTMLElement | null {
  let p = el.parentElement
  while (p) {
    const oy = getComputedStyle(p).overflowY
    if (oy === 'auto' || oy === 'scroll') return p
    p = p.parentElement
  }
  return null
}

/**
 * Quita el margen superior del contenedor con scroll del layout mientras el
 * módulo está montado (el mapa arranca pegado a la barra superior) y lo
 * restaura al salir. Va ANTES de useAltoSinScroll para que el alto se mida ya
 * sin ese margen.
 */
function useSinMargenSuperior(ref: React.RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const el = ref.current
    const sc = el ? contenedorConScroll(el) : null
    if (!sc) return
    const previo = sc.style.paddingTop
    sc.style.paddingTop = '0px'
    return () => {
      sc.style.paddingTop = previo
    }
  }, [ref])
}

function useAltoSinScroll(ref: React.RefObject<HTMLDivElement | null>): number | undefined {
  const [alto, setAlto] = useState<number | undefined>(undefined)
  useLayoutEffect(() => {
    let frame = 0
    const ajustar = () => {
      const el = ref.current
      if (!el) return
      const sc = contenedorConScroll(el)
      const exceso = sc
        ? sc.scrollHeight - sc.clientHeight
        : document.documentElement.scrollHeight - window.innerHeight
      if (exceso > 0) setAlto(Math.max(ALTO_MINIMO, el.offsetHeight - exceso))
      if (sc) sc.scrollTop = 0
      else window.scrollTo(0, 0)
    }
    const alCambiar = () => {
      // Se vuelve al alto base y se mide de nuevo en el próximo cuadro.
      setAlto(undefined)
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(ajustar)
    }
    ajustar()
    window.addEventListener('resize', alCambiar)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', alCambiar)
    }
  }, [ref])
  return alto
}

/**
 * Tope de líneas simultáneas sobre el mapa en el modo "Mostrar todos". Más que
 * esto el mapa deja de leerse y las etiquetas se pisan entre sí.
 */
const MAX_LINEAS_MAPA = 25

/**
 * Espera antes de recalcular las sugerencias al elegir otra persona con el
 * panel abierto.
 *
 * No es un antirrebote de UI: es un control de gasto. Cada recálculo mide hasta
 * 25 candidatos contra Distance Matrix, que se cobra por elemento, así que ir
 * recorriendo la lista para mirar gente no debe disparar un cálculo por cada
 * fila. Con ~1,2 s sólo calcula cuando el operador se detiene en alguien.
 */
const RETARDO_RECALCULO_MS = 1200

/**
 * A partir de cuántos tramos NUEVOS se pide confirmación antes de calcular.
 *
 * Distance Matrix se cobra por elemento, así que una corrida global puede
 * costar bastante de un solo clic. Debajo de este número el gasto es marginal
 * y preguntar sólo molestaría; por encima, el operador decide con el dato a la
 * vista. Lo ya medido antes no cuenta: sale del caché y no se paga.
 */
const TRAMOS_PARA_CONFIRMAR = 50

export function DistribucionMapaV2Module() {
  const { sedeActualId, aplicarFiltroSede, verTodas, sedes, sedeActual } = useSede()
  // El mismo filtro que aplicarFiltroSede, como lista para las funciones SQL de
  // la carga (null = sin filtro). "Todas" son las sedes reales, sin Pruebas.
  const sedesFiltro = useMemo<string[] | null>(() => {
    if (verTodas) {
      const reales = sedes.filter((s) => !s.solo_admin).map((s) => s.id)
      return reales.length > 0 ? reales : null
    }
    return sedeActual?.id ? [sedeActual.id] : null
  }, [verTodas, sedes, sedeActual])
  const navigate = useNavigate()
  // El módulo ocupa exactamente el alto disponible: el encabezado no se pierde al scrollear.
  const raizRef = useRef<HTMLDivElement | null>(null)
  useSinMargenSuperior(raizRef)
  const altoRaiz = useAltoSinScroll(raizRef)

  const { isLoaded, loadError } = useJsApiLoader({
    googleMapsApiKey: GOOGLE_MAPS_API_KEY,
    libraries: GOOGLE_MAPS_LIBRARIES,
    language: GOOGLE_MAPS_LANGUAGE,
    region: GOOGLE_MAPS_REGION,
  })
  const [mapTimeout, setMapTimeout] = useState(false)

  const [conductoresCrudos, setConductores] = useState<EntidadMapa[]>([])
  const [leadsCrudos, setLeads] = useState<EntidadMapa[]>([])

  /**
   * País / provincia / ciudad por celda de ~1,1 km, resueltas con reverse
   * geocoding y cacheadas en Supabase.
   *
   * Por qué no sale del texto de la dirección: en los leads ese campo es lo que
   * escribió la persona ("Napoles 3833 san miguel bs as"), sin estructura ni
   * ortografía confiable. Las coordenadas sí son buenas, así que el nombre se
   * deduce de ahí. El parser de texto queda sólo como respaldo.
   */
  const [ubicacionPorCelda, setUbicacionPorCelda] = useState<Map<string, UbicacionCelda>>(
    new Map()
  )
  const [resolviendoCeldas, setResolviendoCeldas] = useState<{ hechas: number; total: number } | null>(
    null
  )
  const [zonasPeligrosas, setZonasPeligrosas] = useState<ZonaPeligrosa[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [filtros, setFiltros] = useState<FiltrosV2>(filtrosIniciales)
  const aplicarPatch = useCallback((patch: Partial<FiltrosV2>) => {
    setFiltros((prev) => ({ ...prev, ...patch }))
  }, [])
  // Abierto desde Leads ("Mapa" en Parejas posibles): de los leads sólo se muestra ese.
  // Se quita con "Limpiar filtros".
  const [soloLeadId, setSoloLeadId] = useState<string | null>(null)
  const limpiarFiltros = useCallback(() => {
    setFiltros((prev) => ({ ...filtrosIniciales(), segmento: prev.segmento }))
    setSoloLeadId(null)
  }, [])
  const filtrosActivos = useMemo(
    () => contarFiltrosActivos(filtros) + (soloLeadId ? 1 : 0),
    [filtros, soloLeadId],
  )

  // Emparejamiento
  const [drawerAbierto, setDrawerAbierto] = useState(false)
  const [baseSugerencias, setBaseSugerencias] = useState<EntidadMapa | null>(null)
  const [pares, setPares] = useState<ParSugerido[]>([])
  const [avisoPares, setAvisoPares] = useState<string | null>(null)
  // Con una persona seleccionada: cuántos candidatos ya se midieron y cuántos
  // hay dentro del radio, para "Ver más compañeros".
  const [continuacion, setContinuacion] = useState<{ medidos: number; total: number } | null>(null)
  const [cargandoMas, setCargandoMas] = useState(false)
  // Sólo en modo lead↔lead: quiénes quedaron sin pareja dentro del umbral.
  const [sinPareja, setSinPareja] = useState<EntidadMapa[]>([])
  const [calculando, setCalculando] = useState(false)
  const [umbral, setUmbral] = useState(UMBRAL_MINUTOS_DEFAULT)
  const [parSeleccionado, setParSeleccionado] = useState<ParSugerido | null>(null)
  // "Mostrar todos": dibuja de una todas las sugerencias sobre el mapa.
  const [mostrarTodosPares, setMostrarTodosPares] = useState(false)
  // Los pares en pantalla dejaron de corresponder a los filtros actuales.
  const [paresDesactualizados, setParesDesactualizados] = useState(false)

  // Modo "Ver todos en mapa": líneas desde una persona a las más cercanas.
  const [radar, setRadar] = useState<Radar | null>(null)
  const [calculandoRadar, setCalculandoRadar] = useState(false)

  // Los dos paneles de la izquierda (filtros y lista) se pliegan deslizándose
  // hacia el borde, para dejarle todo el ancho al mapa cuando hace falta.
  // En pantallas angostas arrancan plegados y flotan sobre el mapa (ver ANCHO_PANTALLA_ANGOSTA).
  const anchoVentana = useAnchoVentana()
  const esAngosto = anchoVentana <= ANCHO_PANTALLA_ANGOSTA
  const [mostrarFiltros, setMostrarFiltros] = useState(() => typeof window === 'undefined' || window.innerWidth > ANCHO_PANTALLA_ANGOSTA)
  const [mostrarLista, setMostrarLista] = useState(() => typeof window === 'undefined' || window.innerWidth > ANCHO_PANTALLA_ANGOSTA)
  const anchoFiltros = mostrarFiltros ? ANCHO_SIDEBAR : 0
  const anchoLista = mostrarLista ? ANCHO_LISTA : 0
  // Angosto: los paneles se abren de a uno y las dos manijas van en el borde del abierto.
  const bordePanelAngosto = mostrarFiltros ? ANCHO_SIDEBAR : mostrarLista ? ANCHO_LISTA : 0
  const anchoDrawer = Math.min(ANCHO_DRAWER, anchoVentana)
  const alternarFiltros = () => {
    const abrir = !mostrarFiltros
    setMostrarFiltros(abrir)
    if (abrir && esAngosto) setMostrarLista(false)
  }
  const alternarLista = () => {
    const abrir = !mostrarLista
    setMostrarLista(abrir)
    if (abrir && esAngosto) setMostrarFiltros(false)
  }
  /** Angosto: el panel flota sobre el mapa (no le quita ancho). */
  const estiloPanelFlotante = (abierto: boolean): React.CSSProperties =>
    esAngosto
      ? { position: 'absolute', top: 0, bottom: 0, left: 0, zIndex: 5, boxShadow: abierto ? '4px 0 16px rgba(0,0,0,.18)' : undefined }
      : {}
  // El panel de sugerencias (derecha) también se pliega, hacia su borde.
  const [drawerPlegado, setDrawerPlegado] = useState(false)
  // Los polígonos de zonas peligrosas se dibujan sobre el mapa (toggle).
  const [mostrarZonas, setMostrarZonas] = useState(true)

  const [activo, setActivo] = useState<string | null>(null)
  // Contador de "intenciones de enfoque". Cambiar sólo `activo` no alcanza para
  // volver a centrar el mapa cuando se vuelve a elegir a la MISMA persona (el
  // estado no cambia, React no re-dispara el efecto). Cada selección explícita
  // incrementa este tick, y el mapa se centra con cada cambio del tick.
  const [enfoqueTick, setEnfoqueTick] = useState(0)

  // ---------- Emparejamiento manual (base fijada) ----------
  // Con una base fijada, cada persona que se toca se mide contra ella: la
  // línea anterior se reemplaza por la nueva. La base se suelta a mano (✕) o
  // sola si deja de estar visible.
  const [baseManual, setBaseManual] = useState<EntidadMapa | null>(null)
  const [midiendoManual, setMidiendoManual] = useState(false)
  // Caché de pares ya medidos: el tiempo es determinístico, así que volver a
  // tocar a la misma persona no vuelve a pagar Distance Matrix.
  const cacheParesRef = useRef(new Map<string, ParSugerido>())
  const geocodDoneRef = useRef(false)

  // Fichas completas
  const [fichaConductor, setFichaConductor] = useState<ConductorPanelRow | null>(null)
  const [fichaLead, setFichaLead] = useState<Lead | null>(null)
  const [fichaLoading, setFichaLoading] = useState(false)

  const [toast, setToast] = useState<string | null>(null)

  // Apertura desde Leads ("Ver en mapa" de una pareja posible):
  // /onboarding/distribucion-mapa-v2?lead=<id>&conductor=<id>
  const [searchParams, setSearchParams] = useSearchParams()
  const pedidoUrlRef = useRef<{ lead: string; conductor: string | null } | null>(
    searchParams.get('lead') ? { lead: searchParams.get('lead') as string, conductor: searchParams.get('conductor') } : null
  )
  const [enfoquePendiente, setEnfoquePendiente] = useState<{ lead: EntidadMapa; conductor: EntidadMapa | null } | null>(null)
  const [enfoqueForzado, setEnfoqueForzado] = useState<{ puntos: { lat: number; lng: number }[]; tick: number } | null>(null)
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 2600)
    return () => clearTimeout(t)
  }, [toast])

  // Leads nuevos: se les busca pareja por calle una sola vez, en segundo plano.
  // Los tramos quedan en mediciones_rutas y el mapa los usa sin volver a pagarlos.
  useEffect(() => {
    void procesarLeadsNuevos()
  }, [])

  // ---------- Carga de datos ----------

  const cargar = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      // Las zonas peligrosas se resuelven una vez por carga y se inyectan a los
      // fetch, que marcan si el domicilio de cada persona cae dentro de alguna.
      // Se piden en paralelo con conductores y leads: cada fetch las espera
      // recién para marcar los domicilios, después de traer sus datos.
      const zonasP = fetchZonasPeligrosas()
      const [zonas, cond, lds] = await Promise.all([
        zonasP,
        fetchConductoresMapa(aplicarFiltroSede, sedeActualId, zonasP, sedesFiltro),
        fetchLeadsMapa(aplicarFiltroSede, zonasP, sedesFiltro),
      ])
      setZonasPeligrosas(zonas)
      setConductores(cond)
      setLeads(lds)
      if (faltanFuncionesCarga()) {
        showWarning(
          'El mapa está cargando por el camino lento',
          'Falta instalar en la base sql/distribucion_mapa_carga.sql. Los datos son los mismos.'
        )
      }

      // Geocodificación best-effort (acotada) una vez por carga.
      if (!geocodDoneRef.current) {
        geocodDoneRef.current = true
        const faltantes = [...cond, ...lds]
          .map((e) => ({
            id: e.id,
            tipo: e.tipo,
            direccion: e.direccion,
            lat: e.lat ?? null,
            lng: e.lng ?? null,
          }))
          .filter((f) => f.direccion && (f.lat == null || f.lng == null))

        if (faltantes.length > 0) {
          const actualizado = await geocodificarFaltantes(faltantes)
          if (actualizado) {
            const [cond2, lds2] = await Promise.all([
              fetchConductoresMapa(aplicarFiltroSede, sedeActualId, zonas, sedesFiltro),
              fetchLeadsMapa(aplicarFiltroSede, zonas, sedesFiltro),
            ])
            setConductores(cond2)
            setLeads(lds2)
          }
        }
      }
    } catch (err: any) {
      console.error('[DistribucionMapaV2] Error cargando datos:', err)
      setError(err?.message || 'Error cargando datos')
    } finally {
      setLoading(false)
    }
  }, [aplicarFiltroSede, sedeActualId, sedesFiltro])

  useEffect(() => {
    geocodDoneRef.current = false
    cargar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sedeActualId])

  useEffect(() => {
    if (isLoaded) return
    const t = setTimeout(() => setMapTimeout(true), 10000)
    return () => clearTimeout(t)
  }, [isLoaded])

  // ---------- Filtrado ----------

  /**
   * Aplica la ubicación de la celda sobre cada persona. Lo que salió del texto
   * de la dirección queda de respaldo para los casos que la celda no resolvió.
   */
  const enriquecer = useCallback(
    (lista: EntidadMapa[]) => {
      if (ubicacionPorCelda.size === 0) return lista
      return lista.map((e) => {
        if (!coordsValidas(e.lat, e.lng)) return e
        const u = ubicacionPorCelda.get(claveCelda(e.lat, e.lng))
        if (!u) return e
        // Lo guardado en la fila (conductores) manda; la celda solo completa huecos.
        if (e.ubicacionGuardada) {
          return { ...e, pais: e.pais ?? u.pais, ciudad: e.ciudad ?? u.ciudad }
        }
        return { ...e, pais: u.pais ?? e.pais, ciudad: u.ciudad ?? e.ciudad }
      })
    },
    [ubicacionPorCelda]
  )

  const conductores = useMemo(
    () => enriquecer(conductoresCrudos),
    [conductoresCrudos, enriquecer]
  )
  // Una persona con registro de conductor y de lead se muestra solo como conductor: su lead
  // (mismo DNI, o en estado "Conductor" porque ya se convirtió) no entra al mapa. Así los
  // filtros de conductores (p. ej. "Sin compañero") no dejan pasar al lead en su lugar.
  const leads = useMemo(() => {
    const dnisConductor = new Set(conductoresCrudos.map((c) => soloDigitos(c.documento)).filter(Boolean))
    return enriquecer(leadsCrudos.filter((l) => {
      if ((l.estadoLead || '').trim().toLowerCase() === 'conductor') return false
      const dni = soloDigitos(l.documento)
      return !dni || !dnisConductor.has(dni)
    }))
  }, [leadsCrudos, conductoresCrudos, enriquecer])

  /** Celdas que hacen falta para la gente cargada. */
  const celdasNecesarias = useMemo(() => {
    const claves = new Set<string>()
    for (const e of [...conductoresCrudos, ...leadsCrudos]) {
      if (coordsValidas(e.lat, e.lng)) claves.add(claveCelda(e.lat, e.lng))
    }
    return [...claves]
  }, [conductoresCrudos, leadsCrudos])

  /** De ésas, las que todavía no están resueltas: lo que costaría completar. */
  const celdasPendientes = useMemo(
    () => celdasNecesarias.filter((c) => !ubicacionPorCelda.has(c)),
    [celdasNecesarias, ubicacionPorCelda]
  )

  // Lectura del caché: es sólo una consulta a Supabase, no cuesta nada y no
  // llama a Google. Por eso sí corre sola al cargar.
  useEffect(() => {
    if (celdasNecesarias.length === 0) return
    let cancelado = false
    void (async () => {
      const cacheadas = await leerCeldas(celdasNecesarias)
      if (cancelado || cacheadas.size === 0) return
      setUbicacionPorCelda((prev) => {
        const next = new Map(prev)
        for (const [k, v] of cacheadas) next.set(k, v)
        return next
      })
    })()
    return () => {
      cancelado = true
    }
    // Sólo cuando cambia el universo cargado. `ubicacionPorCelda` NO va en las
    // deps: se escribe dentro del efecto y volvería a consultar en bucle.
  }, [celdasNecesarias])

  /**
   * Completar las que faltan contra Google. Explícito, nunca automático: cada
   * celda es una llamada a Geocoding y el operador tiene que verlo venir.
   */
  const completarUbicaciones = useCallback(async () => {
    if (celdasPendientes.length === 0 || resolviendoCeldas) return
    setResolviendoCeldas({ hechas: 0, total: celdasPendientes.length })
    try {
      const nuevas = await resolverCeldas(celdasPendientes, (hechas, total) =>
        setResolviendoCeldas({ hechas, total })
      )
      setUbicacionPorCelda((prev) => {
        const next = new Map(prev)
        for (const [k, v] of nuevas) next.set(k, v)
        return next
      })
      setToast(`Ubicaciones completadas: ${nuevas.size} zonas resueltas.`)
    } catch (err) {
      console.error('[DistribucionMapaV2] Error resolviendo celdas:', err)
      setToast('No se pudieron completar las ubicaciones')
    } finally {
      setResolviendoCeldas(null)
    }
  }, [celdasPendientes, resolviendoCeldas])

  const conUbicacion = useMemo(
    () => ({
      conds: conductores.filter((c) => coordsValidas(c.lat, c.lng)),
      lds: leads.filter((l) => coordsValidas(l.lat, l.lng)),
    }),
    [conductores, leads]
  )

  const matchZona = useCallback(
    (e: EntidadMapa) => filtros.zonas.size === 0 || (e.zona ? filtros.zonas.has(e.zona) : false),
    [filtros.zonas]
  )

  /**
   * País y ciudad. Quien no tenga el dato cae en la etiqueta "Sin dato", que es
   * seleccionable: así el operador puede aislarlos y ver cuántos son, en vez de
   * que desaparezcan sin explicación.
   */
  const matchUbicacion = useCallback(
    (e: EntidadMapa) => {
      if (filtros.paises.size > 0 && !filtros.paises.has(e.pais || SIN_UBICACION)) return false
      if (filtros.regiones.size > 0 && !filtros.regiones.has(ciudadDe(e))) return false
      if (filtros.ciudades.size > 0 && !filtros.ciudades.has(e.ciudad || SIN_UBICACION)) return false
      return true
    },
    [filtros.paises, filtros.regiones, filtros.ciudades]
  )

  const matchRequisitos = useCallback((e: EntidadMapa, reqs: Set<string>) => {
    if (reqs.size === 0) return true
    if (reqs.has('licencia_vigente') && e.datos.licenciaEstado !== 'vigente') return false
    if (reqs.has('fuera_zona_peligrosa') && e.datos.zonaPeligrosa) return false
    return true
  }, [])

  /**
   * Antecedentes penales. SÓLO aplica a leads: en conductores el dato se
   * verifica antes de darlos de alta, así que filtrar por ahí no aporta nada.
   *
   * El valor es `true | false | null`, así que cada lead cae en exactamente una
   * de las tres opciones y el filtro es una pertenencia simple: sin nada
   * tildado no filtra, y lo tildado manda.
   */
  const matchAntecedentes = useCallback(
    (e: EntidadMapa) => {
      if (filtros.antecedentes.size === 0) return true
      const v = e.datos.antecedentesPenales
      const clave = v === true ? 'si' : v === false ? 'no' : 'sin_dato'
      return filtros.antecedentes.has(clave)
    },
    [filtros.antecedentes]
  )

  /**
   * "¿Tiene licencia?". SÓLO aplica a leads: es la columna `licencia`, que se
   * carga a mano durante el onboarding. En conductores el valor es null y el
   * filtro ni se ofrece.
   *
   * A diferencia de antecedentes, "sin cargar" no es una opción elegible: como
   * sólo hay dos checkboxes, tildar cualquiera de los dos deja fuera a los
   * leads sin dato, que es lo que se espera al pedir "los que tienen licencia".
   */
  const matchTieneLicencia = useCallback(
    (e: EntidadMapa) => {
      if (filtros.tieneLicencia.size === 0) return true
      const v = e.datos.tieneLicencia
      return v !== null && filtros.tieneLicencia.has(v)
    },
    [filtros.tieneLicencia]
  )

  const pasaFiltrosConductorSinUbicacion = useCallback(
    (c: EntidadMapa) => {
      if (c.esBaja && !filtros.verBaja) return false
      if (
        filtros.turnosConductor.size > 0 &&
        !filtros.turnosConductor.has(turnoConductor(c) || '')
      ) {
        return false
      }
      // Asignación: mismo criterio que el v1 (sólo conductores en estado activo).
      if (filtros.asignacion.size > 0) {
        if (c.estadoCodigo !== 'activo') return false
        const con = filtros.asignacion.has('con')
        const sin = filtros.asignacion.has('sin')
        if (!(con && sin)) {
          if (c.tieneAsignacionActiva ? !con : !sin) return false
        }
      }
      // Compañero: 'no_aplica' queda fuera cuando el filtro está activo.
      if (filtros.companero.size > 0) {
        if (c.estadoCompanero === 'no_aplica') return false
        const clave = c.estadoCompanero === 'sin_companero' ? 'sin' : 'con'
        if (!filtros.companero.has(clave)) return false
      }
      if (!matchRequisitos(c, filtros.requisitosConductor)) return false
      if (!matchZona(c)) return false
      return coincideBusqueda(c, filtros.busqueda)
    },
    [filtros, matchZona, matchRequisitos]
  )

  const pasaFiltrosLeadSinUbicacion = useCallback(
    (l: EntidadMapa) => {
      if (soloLeadId) return l.id === soloLeadId
      if (
        filtros.estadosLead.size > 0 &&
        !filtros.estadosLead.has(l.estadoLead || SIN_ESTADO_LEAD)
      ) {
        return false
      }
      if (
        filtros.turnosLead.size > 0 &&
        !filtros.turnosLead.has(turnoLeadATurno(l.turnoLead) || 'SIN_PREFERENCIA')
      ) {
        return false
      }
      if (!matchTieneLicencia(l)) return false
      if (filtros.guias.size > 0 && !(l.guia && filtros.guias.has(claveGuia(l.guia)))) return false
      if (!matchAntecedentes(l)) return false
      if (!creadoEnRango(l.creadoEn, filtros.creadoDesde, filtros.creadoHasta)) return false
      if (!matchZona(l)) return false
      return coincideBusqueda(l, filtros.busqueda)
    },
    [filtros, matchZona, matchAntecedentes, matchTieneLicencia, soloLeadId]
  )

  /**
   * Predicados completos = base + ubicación. Se separan porque los contadores
   * de País y Ciudad necesitan contar SIN aplicar el filtro de ubicación que
   * están mostrando: si no, al tildar una ciudad todas las demás quedarían
   * en cero y el desplegable dejaría de servir para comparar.
   */
  const pasaFiltrosConductor = useCallback(
    (c: EntidadMapa) => pasaFiltrosConductorSinUbicacion(c) && matchUbicacion(c),
    [pasaFiltrosConductorSinUbicacion, matchUbicacion]
  )
  const pasaFiltrosLead = useCallback(
    (l: EntidadMapa) => pasaFiltrosLeadSinUbicacion(l) && matchUbicacion(l),
    [pasaFiltrosLeadSinUbicacion, matchUbicacion]
  )

  /** Lo que se pinta en el mapa: respeta el segmento activo. */
  const visibles = useMemo(() => {
    const out: EntidadMapa[] = []
    if (filtros.segmento !== 'leads') {
      for (const c of conUbicacion.conds) if (pasaFiltrosConductor(c)) out.push(c)
    }
    if (filtros.segmento !== 'conductores') {
      for (const l of conUbicacion.lds) if (pasaFiltrosLead(l)) out.push(l)
    }
    // Siempre por fecha de creación, más recientes primero, mezclando
    // conductores y leads. Sin fecha van al final; el sort es estable, así que
    // entre ellos se conserva el orden de la consulta.
    const tiempo = (e: EntidadMapa) => (e.creadoEn ? Date.parse(e.creadoEn) || 0 : 0)
    return out.sort((a, b) => tiempo(b) - tiempo(a))
  }, [conUbicacion, filtros.segmento, pasaFiltrosConductor, pasaFiltrosLead])

  // El emparejamiento trabaja EXACTAMENTE sobre lo que se está viendo en el
  // mapa (`visibles`). Antes ignoraba el segmento activo, y eso hacía que el
  // panel propusiera leads que no estaban en pantalla: confuso e imposible de
  // verificar a ojo. Para emparejar con leads hay que mostrarlos (segmento
  // Leads o Ambos).

  const conteos = useMemo(() => {
    const c = visibles.filter((e) => e.tipo === 'conductor').length
    const l = visibles.filter((e) => e.tipo === 'lead').length
    const sinCompanero = visibles.filter(
      (x) => x.tipo === 'conductor' && x.estadoCompanero === 'sin_companero' && !x.esBaja
    ).length
    return { c, l, sinCompanero }
  }, [visibles])

  /**
   * Cantidad por capa, esté prendida o no: lo que se vería al prenderla con los
   * filtros actuales. (`conteos` cuenta sólo lo visible, y una capa apagada
   * daría siempre 0.)
   */
  const conteosCapa = useMemo(
    () => ({
      c: conUbicacion.conds.filter(pasaFiltrosConductor).length,
      l: conUbicacion.lds.filter(pasaFiltrosLead).length,
    }),
    [conUbicacion, pasaFiltrosConductor, pasaFiltrosLead]
  )

  /**
   * Guías asignados a los leads cargados, sin duplicados por mayúsculas/espacios.
   * Sin los guías inactivos: no se ofrecen en el filtro, pero el lead que tiene
   * uno lo sigue mostrando en la lista y en la ficha.
   */
  const guiasDisponibles = useMemo(() => {
    const porClave = new Map<string, string>()
    for (const l of leads) {
      if (l.guia && esGuiaActivo(l.guia) && !porClave.has(claveGuia(l.guia))) porClave.set(claveGuia(l.guia), l.guia)
    }
    return [...porClave.values()].sort((a, b) => a.localeCompare(b, 'es'))
  }, [leads])

  /**
   * Estados de lead ofrecidos en el filtro: exactamente los de la tabla de Leads
   * (ya no se suman los estados históricos que aparezcan en los datos).
   */
  const estadosLeadDisponibles = useMemo(() => {
    const vistos = new Set<string>(ESTADOS_LEAD_TODOS)
    // Los estados excluidos del mapa no se ofrecen como filtro: tildarlos no
    // mostraría nada y confundiría.
    for (const e of ESTADOS_LEAD_EXCLUIDOS) vistos.delete(e)
    return [...vistos].sort((a, b) => a.localeCompare(b))
  }, [])

  /**
   * Países y ciudades que REALMENTE aparecen entre lo que se está viendo, con
   * su cantidad. No hay catálogo fijo: si mañana entra gente de otro país, la
   * opción aparece sola y si deja de haberla, desaparece.
   */
  const ubicacionesDisponibles = useMemo(() => {
    // El universo es EXACTAMENTE el mismo que alimenta al mapa: sólo gente con
    // coordenadas, del segmento elegido (Conductores / Leads / Ambos) y que ya
    // pasó el resto de los filtros. Así el número del desplegable es una
    // previsualización fiel de lo que se va a ver al tildarlo, y no un total
    // suelto que no coincide con nada.
    const universo: EntidadMapa[] = []
    if (filtros.segmento !== 'leads') {
      for (const c of conUbicacion.conds) if (pasaFiltrosConductorSinUbicacion(c)) universo.push(c)
    }
    if (filtros.segmento !== 'conductores') {
      for (const l of conUbicacion.lds) if (pasaFiltrosLeadSinUbicacion(l)) universo.push(l)
    }

    const porPais = new Map<string, number>()
    const porRegion = new Map<string, number>()
    const porCiudad = new Map<string, number>()

    for (const e of universo) {
      const pais = e.pais || SIN_UBICACION
      porPais.set(pais, (porPais.get(pais) || 0) + 1)
      // Ciudad cuelga de País y Localidad de Ciudad: se cuentan sólo las de lo tildado.
      if (filtros.paises.size > 0 && !filtros.paises.has(pais)) continue
      const region = ciudadDe(e)
      porRegion.set(region, (porRegion.get(region) || 0) + 1)
      if (filtros.regiones.size > 0 && !filtros.regiones.has(region)) continue
      const ciudad = e.ciudad || SIN_UBICACION
      porCiudad.set(ciudad, (porCiudad.get(ciudad) || 0) + 1)
    }

    // "Sin dato" siempre al final; el resto por cantidad y después alfabético,
    // porque con decenas de ciudades lo primero que busca el operador es la
    // que más gente tiene.
    const ordenar = (m: Map<string, number>) =>
      [...m.entries()]
        .sort((a, b) => {
          if (a[0] === SIN_UBICACION) return 1
          if (b[0] === SIN_UBICACION) return -1
          return b[1] - a[1] || a[0].localeCompare(b[0])
        })
        .map(([valor, cantidad]) => ({ valor, cantidad }))

    return { paises: ordenar(porPais), regiones: ordenar(porRegion), ciudades: ordenar(porCiudad) }
  }, [
    conUbicacion,
    filtros.segmento,
    filtros.paises,
    filtros.regiones,
    pasaFiltrosConductorSinUbicacion,
    pasaFiltrosLeadSinUbicacion,
  ])

  /**
   * Lo que se dibuja en el mapa y en la lista: lo visible, más la base fijada
   * si un filtro la dejó afuera. La base es INMUNE a los filtros a propósito:
   * el flujo típico es fijar a quien querés ubicar y después cambiar los
   * filtros para ver candidatos (leads, conductores con turno vacío). Si la
   * base desapareciera con el filtro, ese flujo sería imposible.
   *
   * Los candidatos del emparejamiento siguen saliendo de `visibles`: la base
   * nunca es candidata de sí misma.
   */
  const baseFueraDelFiltro = useMemo(
    () => !!baseManual && !visibles.some((e) => e.id === baseManual.id),
    [visibles, baseManual]
  )
  const entidadesMapa = useMemo(() => {
    if (!baseManual) return visibles
    // La base va SIEMPRE primera en la lista (esté o no dentro del filtro):
    // es la referencia de todo lo que se mide y no tiene que buscarse entre
    // 200 filas. Para el mapa el orden es indistinto.
    return [baseManual, ...visibles.filter((e) => e.id !== baseManual.id)]
  }, [visibles, baseManual])

  const entidadActiva = useMemo(
    () => entidadesMapa.find((e) => e.id === activo) || null,
    [entidadesMapa, activo]
  )

  // Espejo de `visibles` para leerlo desde efectos sin agregarlo a sus
  // dependencias (ver el efecto de auto-recálculo más abajo).
  const visiblesRef = useRef(visibles)
  useEffect(() => {
    visiblesRef.current = visibles
  }, [visibles])

  // ---------- Compañero actual ----------

  /**
   * Compañero actual de la persona seleccionada: el conductor del turno
   * complementario de su asignación activa. Se busca entre TODOS los
   * conductores cargados, no sólo los visibles: un filtro (p. ej. Turno =
   * Diurno) puede ocultarlo, pero sigue siendo su compañero.
   */
  const companeroActual = useMemo(() => {
    const id = entidadActiva?.companeroId
    if (!id) return null
    const c = conductores.find((x) => x.id === id)
    return c && coordsValidas(c.lat, c.lng) ? c : null
  }, [entidadActiva, conductores])

  /**
   * Distancia y tiempo entre la persona seleccionada y su compañero actual.
   * Usa `medirPar`, el mismo camino que el emparejamiento manual: comparte el
   * caché en memoria y el persistente (`mediciones_rutas`), así que un tramo ya
   * medido no se vuelve a consultar. Con Distance Matrix apagado es una
   * estimación en línea recta y no consume API.
   */
  const [parActual, setParActual] = useState<ParSugerido | null>(null)
  useEffect(() => {
    if (!entidadActiva || !companeroActual) {
      setParActual(null)
      return
    }
    const clave = clavePar(entidadActiva, companeroActual)
    const cacheado = cacheParesRef.current.get(clave)
    if (cacheado) {
      setParActual(cacheado)
      return
    }
    let cancelado = false
    setParActual(null)
    medirPar(entidadActiva, companeroActual)
      .then((par) => {
        cacheParesRef.current.set(clave, par)
        if (!cancelado) setParActual(par)
      })
      .catch((err) => {
        console.error('[DistribucionMapaV2] Error midiendo compañero actual:', err)
      })
    return () => {
      cancelado = true
    }
  }, [entidadActiva, companeroActual])

  // ---------- Emparejamiento manual ----------

  /** Mide base ↔ b y lo deja como par dibujado. Reemplaza la línea anterior. */
  const medirManual = useCallback(
    async (base: EntidadMapa, b: EntidadMapa) => {
      if (mismaPersona(base, b)) {
        setToast('Es la misma persona que la base')
        return
      }
      const clave = clavePar(base, b)
      const cacheado = cacheParesRef.current.get(clave)
      // Toda medición manual reemplaza lo dibujado: una línea a la vez.
      setRadar(null)
      setMostrarTodosPares(false)
      if (cacheado) {
        setParSeleccionado(cacheado)
        return
      }
      setMidiendoManual(true)
      try {
        const par = await medirPar(base, b)
        cacheParesRef.current.set(clave, par)
        setParSeleccionado(par)
      } catch (err) {
        console.error('[DistribucionMapaV2] Error midiendo par manual:', err)
        setToast('No se pudo medir la distancia')
      } finally {
        setMidiendoManual(false)
      }
    },
    []
  )

  const fijarBase = useCallback((e: EntidadMapa) => {
    // Otra base: el enfoque pedido desde Leads deja de valer
    setEnfoqueForzado(null)
    setBaseManual(e)
    setParSeleccionado(null)
    setRadar(null)
    setMostrarTodosPares(false)
    setActivo(e.id)
    setEnfoqueTick((t) => t + 1)
    setToast(`Base fijada: ${e.nombre}. Cambiá filtros si hace falta: la base se mantiene.`)
  }, [])

  // Soltar la base vuelve al estado inicial: sin selección (cierra la ficha y
  // el aro), sin línea medida, sin radar ni "ver todos".
  const soltarBase = useCallback(() => {
    setEnfoqueForzado(null)
    setBaseManual(null)
    setParSeleccionado(null)
    setRadar(null)
    setMostrarTodosPares(false)
    setActivo(null)
  }, [])

  /**
   * Selección desde el mapa o la lista. Con una base fijada, tocar a otra
   * persona además la mide contra la base.
   */
  const seleccionar = useCallback(
    (id: string | null) => {
      setActivo(id)
      if (!id) return
      setEnfoqueTick((t) => t + 1)
      if (baseManual && id !== baseManual.id) {
        const b = visiblesRef.current.find((e) => e.id === id)
        if (b) void medirManual(baseManual, b)
      }
    },
    [baseManual, medirManual]
  )

  /**
   * Selección desde la LISTA: tocar la fila ya seleccionada la deselecciona
   * (deja el mapa sin persona activa, p. ej. para correr "Sugerir compañero"
   * en modo global). Desde el pin del mapa el segundo clic sigue re-centrando.
   */
  const alternarSeleccion = useCallback(
    (id: string) => {
      if (activo === id) {
        // Sin persona activa no tiene sentido conservar ni las líneas del mapa
        // ni las tarjetas de sugerencias: todo se calculó respecto a ella.
        setActivo(null)
        setParSeleccionado(null)
        setRadar(null)
        setMostrarTodosPares(false)
        setPares([])
        setSinPareja([])
        setAvisoPares(null)
        setContinuacion(null)
        setParesDesactualizados(false)
        setBaseSugerencias(null)
        setDrawerAbierto(false)
        return
      }
      seleccionar(id)
    },
    [activo, seleccionar]
  )

  // ---------- Emparejamiento ----------

  /**
   * Pide confirmación cuando la corrida implica medir muchos tramos nuevos.
   *
   * El prefiltro y el caché ya saben cuántos son ANTES de gastar un peso, así
   * que se muestra el número real. Devuelve true si hay que seguir.
   */
  const confirmarCosto = useCallback(async (tramosNuevos: number): Promise<boolean> => {
    if (tramosNuevos < TRAMOS_PARA_CONFIRMAR) return true

    const { isConfirmed } = await Alerta.fire({
      icon: 'question',
      title: 'Calcular sugerencias',
      html:
        `Hay que medir <b>${tramosNuevos} tramos nuevos</b> contra Google Maps.<br><br>` +
        'Los tramos ya medidos antes no se vuelven a consultar. ' +
        'Si acotás con los filtros (zona, estado, turno) el cálculo es más chico y más rápido.',
      showCancelButton: true,
      confirmButtonText: 'Calcular',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#ff0033',
      reverseButtons: true,
    })
    return isConfirmed
  }, [])

  const correrSugerencias = useCallback(
    async (base: EntidadMapa | null) => {
      // El mapa arranca limpio: las líneas que hubiera son del cálculo anterior
      // y no tienen por qué coincidir con los pares que vienen.
      setRadar(null)
      setParSeleccionado(null)
      setMostrarTodosPares(false)
      setCalculando(true)
      setAvisoPares(null)
      setSinPareja([])
      setContinuacion(null)
      try {
        // Segmento Leads sin nadie elegido: parejas ENTRE leads (asignación
        // única, zona dura, turnos compatibles). Los conductores no entran.
        if (!base && filtros.segmento === 'leads') {
          const leadsVisibles = visibles.filter((e) => e.tipo === 'lead')
          if (leadsVisibles.length < 2) {
            setPares([])
            setAvisoPares('Hacen falta al menos dos leads visibles para armar parejas.')
            return
          }
          const plan = await estimarPlanLeads(leadsVisibles, umbral)
          if (!(await confirmarCosto(plan.tramosNuevos))) {
            setAvisoPares('Cálculo cancelado.')
            return
          }
          const resultado = await emparejarLeads(leadsVisibles, umbral)
          setPares(resultado.pares)
          setSinPareja(resultado.sinPareja || [])
          setAvisoPares(resultado.aviso)
          setParesDesactualizados(false)
          return
        }

        const bases = base
          ? [base]
          : visibles.filter(
              (e) => e.tipo === 'conductor' && e.estadoCompanero === 'sin_companero' && !e.esBaja
            )

        if (bases.length === 0) {
          setPares([])
          setAvisoPares(
            'No hay conductores sin compañero con los filtros actuales. Seleccioná una persona en el mapa para sugerirle compañero.'
          )
          return
        }

        const plan = await estimarPlanConductores(bases, visibles, umbral)
        if (!(await confirmarCosto(plan.tramosNuevos))) {
          setAvisoPares('Cálculo cancelado.')
          return
        }

        const resultado = await sugerirPares(bases, visibles, umbral)
        setPares(resultado.pares)
        setContinuacion(base ? resultado.continuacion ?? null : null)
        setAvisoPares(resultado.aviso)
        setParesDesactualizados(false)
      } catch (err) {
        console.error('[DistribucionMapaV2] Error calculando pares:', err)
        setPares([])
        setAvisoPares('No se pudieron calcular las sugerencias.')
      } finally {
        setCalculando(false)
      }
    },
    [visibles, umbral, filtros.segmento, confirmarCosto]
  )

  /** "Ver más compañeros": mide la tanda siguiente y la suma abajo de la lista. */
  const verMasPares = useCallback(async () => {
    if (!baseSugerencias || !continuacion || cargandoMas) return
    setCargandoMas(true)
    try {
      const resultado = await sugerirMasPares(baseSugerencias, visibles, umbral, continuacion.medidos)
      setPares((previos) => {
        const ya = new Set(previos.map((p) => p.id))
        return [...previos, ...resultado.pares.filter((p) => !ya.has(p.id))]
      })
      setContinuacion({ medidos: resultado.medidos, total: resultado.total })
      if (resultado.pares.length === 0 && resultado.medidos < resultado.total) {
        setToast(`Nadie más dentro de ${umbral} min en esta tanda: podés seguir buscando.`)
      }
    } catch (err) {
      console.error('[DistribucionMapaV2] Error buscando más compañeros:', err)
      setToast('No se pudieron buscar más compañeros')
    } finally {
      setCargandoMas(false)
    }
  }, [baseSugerencias, continuacion, cargandoMas, visibles, umbral])

  const abrirSugerencias = useCallback(
    (base: EntidadMapa | null) => {
      setBaseSugerencias(base)
      setDrawerAbierto(true)
      setDrawerPlegado(false)
      // Con las sugerencias abiertas se pliegan los filtros: si no, el mapa queda
      // de ~150px y "Ver en mapa" no puede encuadrar (2026-11-17)
      setMostrarFiltros(false)
      // La base queda como persona activa (halo + fila resaltada); sin base
      // (modo global) no hay nadie seleccionado.
      setActivo(base ? base.id : null)
      setRadar(null)
      setMostrarTodosPares(false)
      correrSugerencias(base)
    },
    [correrSugerencias]
  )

  // `correrSugerencias` cambia de identidad cada vez que cambian los filtros
  // (porque depende de `visibles`). Se guarda en un ref para poder dispararla
  // desde efectos sin que esos efectos se re-ejecuten con cada tecleo del
  // buscador, que dispararía llamadas a Distance Matrix de más.
  const correrSugerenciasRef = useRef(correrSugerencias)
  useEffect(() => {
    correrSugerenciasRef.current = correrSugerencias
  }, [correrSugerencias])

  // Espejo de la base manual para leerla desde el efecto de abajo sin que un
  // "Soltar base" dispare un recálculo por sí solo.
  const baseManualRef = useRef(baseManual)
  useEffect(() => {
    baseManualRef.current = baseManual
  }, [baseManual])

  // Espejo del par elegido, por el mismo motivo: el efecto de abajo lo lee
  // sin re-ejecutarse cada vez que se elige o se quita un par.
  const parSeleccionadoRef = useRef(parSeleccionado)
  useEffect(() => {
    parSeleccionadoRef.current = parSeleccionado
  }, [parSeleccionado])

  // Con el panel abierto, elegir otra persona en el mapa o en la lista cambia
  // la base y recalcula solo.
  //
  // El retardo es deliberadamente largo (ver RETARDO_RECALCULO_MS): cada
  // recálculo cuesta llamadas a Distance Matrix, así que recorrer la lista
  // mirando gente no tiene que disparar uno por cada persona por la que se
  // pasa. Sólo calcula cuando el operador se queda en alguien, que es la señal
  // de que esa persona le interesa. El botón "Recalcular" del panel sigue
  // estando para forzarlo al instante.
  //
  // EXCEPTO con una base manual fijada: ahí el clic significa "medí a esta
  // persona contra la base", no "cambiá la base de las sugerencias". Si este
  // efecto corriera igual, pisaría la línea recién medida (setParSeleccionado
  // null) y recalcularía sugerencias desde la persona equivocada.
  //
  // Y TAMPOCO si la persona tocada es parte del par elegido: ahí el clic es
  // para ver su ficha, no para cambiar de base. Recalcular borraba el par.
  // Para sugerir desde esa persona está "Sugerir compañero" en su ficha.
  useEffect(() => {
    if (!drawerAbierto || !activo) return
    if (baseManualRef.current) return
    const par = parSeleccionadoRef.current
    if (par && (par.a.id === activo || par.b.id === activo)) return
    const base = visiblesRef.current.find((e) => e.id === activo)
    if (!base) return
    if (baseSugerencias && baseSugerencias.id === base.id) return

    const t = setTimeout(() => {
      setBaseSugerencias(base)
      setParSeleccionado(null)
      setMostrarTodosPares(false)
      correrSugerenciasRef.current(base)
    }, RETARDO_RECALCULO_MS)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activo, drawerAbierto])

  // Las líneas dibujadas sobre el mapa (par elegido y modo "Ver todos") quedan
  // obsoletas si cambian los filtros o el tiempo máximo de viaje: se limpian
  // para no mostrar distancias que ya no corresponden a lo que se está viendo.
  //
  // Los pares del panel NO se recalculan solos acá: cada recálculo cuesta
  // llamadas a Distance Matrix y el usuario puede estar tipeando o arrastrando
  // el slider. Se marcan como desactualizados y el panel ofrece recalcular.
  useEffect(() => {
    setRadar(null)
    setParSeleccionado(null)
    setMostrarTodosPares(false)
    setParesDesactualizados((prev) => prev || pares.length > 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtros, umbral])

  // Apertura desde Leads, paso 1: con los datos cargados, ajustar los filtros para
  // que el lead se vea (conductores y leads, su estado, cualquier fecha de creación).
  useEffect(() => {
    const pedido = pedidoUrlRef.current
    if (!pedido || loading) return
    pedidoUrlRef.current = null
    setSearchParams({}, { replace: true })
    const lead = leadsCrudos.find((l) => l.id === pedido.lead)
    if (!lead || !coordsValidas(lead.lat, lead.lng)) {
      setToast('Ese lead no está en el mapa (no tiene ubicación o su estado no se muestra)')
      return
    }
    const conductor = pedido.conductor
      ? conductoresCrudos.find((c) => c.id === pedido.conductor && coordsValidas(c.lat, c.lng)) ?? null
      : null
    setFiltros({
      ...filtrosIniciales(),
      segmento: 'ambos',
      // Todos los estados (como "Parejas posibles" de Leads); los descartados
      // igual no entran al mapa.
      estadosLead: new Set<string>(),
      creadoDesde: '',
      creadoHasta: '',
      // Sólo los conductores que buscan compañero (como "Parejas posibles" de Leads)
      companero: new Set<string>(['sin']),
      // Sin el filtro de país/ciudad por defecto (AMBA): si no, un lead del interior
      // o sin país detectado quedaría oculto y sin sugerencias
      paises: new Set<string>(),
      regiones: new Set<string>(),
      ciudades: new Set<string>(),
    })
    // De los leads, sólo el que se abrió
    setSoloLeadId(lead.id)
    // Mismo tope que Leads: 40 min
    setUmbral(UMBRAL_MINUTOS_MAX)
    // Más lugar para el mapa: el panel de filtros arranca plegado
    setMostrarFiltros(false)
    setEnfoquePendiente({ lead, conductor })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, leadsCrudos, conductoresCrudos])

  // Paso 2 (después de que el cambio de filtros limpió las líneas): fijar el lead como
  // base, abrir "Compañeros sugeridos" para él y medir hasta el conductor elegido.
  useEffect(() => {
    if (!enfoquePendiente) return
    const { lead, conductor } = enfoquePendiente
    setEnfoquePendiente(null)
    fijarBase(lead)
    setEnfoqueForzado({
      puntos: [lead, ...(conductor ? [conductor] : [])].map((e) => ({ lat: e.lat, lng: e.lng })),
      tick: Date.now(),
    })
    abrirSugerencias(lead)
    if (conductor) void medirManual(lead, conductor)
  }, [enfoquePendiente, fijarBase, medirManual, abrirSugerencias])

  /**
   * Pares dibujados sobre el mapa: todos cuando está activo "Mostrar todos", o
   * sólo el elegido. Se recorta para que el mapa siga siendo legible.
   */
  const paresDibujados = useMemo(() => {
    if (mostrarTodosPares) return pares.slice(0, MAX_LINEAS_MAPA)
    return parSeleccionado ? [parSeleccionado] : []
  }, [mostrarTodosPares, pares, parSeleccionado])

  /**
   * "Ver todos en mapa": mide la distancia real desde la persona elegida hacia
   * las más cercanas y las dibuja como líneas, para ver de un vistazo quién
   * tiene cerca sin tener que abrir el panel de sugerencias.
   */
  const verTodosDesde = useCallback(
    async (base: EntidadMapa) => {
      setActivo(null)
      setParSeleccionado(null)
      setCalculandoRadar(true)
      try {
        const resultado = await conexionesDesde(base, visibles, umbral)
        setRadar(resultado)
        if (resultado.conexiones.length === 0) {
          setToast('No hay otras personas cerca con los filtros actuales')
        }
      } catch (err) {
        console.error('[DistribucionMapaV2] Error calculando cercanos:', err)
        setToast('No se pudieron calcular los cercanos')
      } finally {
        setCalculandoRadar(false)
      }
    },
    [visibles, umbral]
  )

  const copiarPar = useCallback((p: ParSugerido) => {
    const texto = [
      `${p.a.nombre} (DNI ${p.a.documento || 's/d'})`,
      `${p.b.nombre} (DNI ${p.b.documento || 's/d'})`,
      `${p.distanciaKm} km · ${p.tiempoMinutos} min`,
    ].join(' | ')
    navigator.clipboard?.writeText(texto).then(
      () => setToast('Par copiado al portapapeles'),
      () => setToast('No se pudo copiar')
    )
  }, [])

  /**
   * Convierte una entidad del mapa en el minimo que necesita el wizard de
   * programaciones para llenar un slot sin volver a consultar la BD.
   */
  const aPersonaPrecarga = useCallback((e: EntidadMapa): PersonaPrecargaPar => ({
    id: e.id,
    tipo: e.tipo,
    nombre: e.nombre,
    dni: e.documento,
    zona: e.zona,
    turno: e.turnoEfectivo || 'SIN_PREFERENCIA',
    patenteAsignacion: e.patenteAsignacion,
  }), [])

  const programarPar = useCallback(
    (p: ParSugerido) => {
      // El copiado al portapapeles se mantiene: sirve para pegar el par en
      // WhatsApp o en una planilla, independientemente de la programacion.
      copiarPar(p)
      const precargaPar: PrecargaParMapa = {
        a: aPersonaPrecarga(p.a),
        b: aPersonaPrecarga(p.b),
        tiempoMinutos: Number.isFinite(p.tiempoMinutos) ? p.tiempoMinutos : null,
      }
      // Se abre en una PESTANIA NUEVA para no perder el estado del mapa
      // (filtros, sugerencias, zoom). Como `location.state` no cruza un
      // window.open, el par se deja en localStorage y viaja un id por la URL.
      const idPrecarga = guardarPrecargaPar(precargaPar)
      if (idPrecarga) {
        const url = `${window.location.origin}/onboarding/programacion-v2?precarga=${idPrecarga}`
        const pestania = window.open(url, '_blank')
        if (pestania) {
          // Same-origin: cortar el vinculo igual, no hace falta el opener.
          pestania.opener = null
          setToast('Programacion abierta en una pestania nueva')
          return
        }
      }
      // Sin pestania nueva (bloqueador de pop-ups o sin localStorage) se
      // navega en la misma, que es el comportamiento anterior.
      navigate('/onboarding/programacion-v2', { state: { abrirNueva: true, precargaPar } })
    },
    [copiarPar, navigate, aPersonaPrecarga]
  )

  // ---------- Fichas ----------

  const abrirFicha = useCallback(
    async (e: EntidadMapa) => {
      // La selección se conserva: al cerrar la ficha se vuelve a la misma persona
      setFichaLoading(true)
      try {
        if (e.tipo === 'conductor') {
          const rows = await cargarPanelConductoresCache(sedeActualId)
          const row = rows.find((r) => r.id === e.id) || null
          if (row) setFichaConductor(row)
        } else {
          const { data } = await supabase.from('leads').select('*').eq('id', e.id).single()
          if (data) setFichaLead(data as Lead)
        }
      } catch (err) {
        console.error('[DistribucionMapaV2] Error abriendo ficha:', err)
      } finally {
        setFichaLoading(false)
      }
    },
    [sedeActualId]
  )

  // ---------- Render ----------

  return (
    <div
      ref={raizRef}
      style={{ display: 'flex', flexDirection: 'column', height: altoRaiz ?? 'calc(100vh - 64px)', minHeight: ALTO_MINIMO }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 14,
          padding: '8px 16px',
          borderBottom: '1px solid var(--border-primary)',
          flexShrink: 0,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <MapIcon size={20} style={{ color: 'var(--color-primary, #ff0033)' }} />
          <div>
            {/* El nombre del módulo ya está en el menú: en su lugar va la leyenda (2026-11-23). */}
            <div style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
              Leyenda
              <InfoTip titulo="Qué significa cada ícono y color" ancho={300} tamano={15}>
                <LeyendaMapa />
              </InfoTip>
            </div>
            {/* Sólo lo accionable: los totales ya están en las tarjetas de capa.
                En rojo sólo si hay alguno; 0 es la buena noticia. */}
            {filtros.segmento !== 'leads' && (
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  color: conteos.sinCompanero > 0 ? 'var(--color-primary, #ff0033)' : 'var(--text-tertiary)',
                }}
              >
                {conteos.sinCompanero} sin compañero
              </span>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {/* Ubicación: vive en la barra y no en el sidebar porque acota TODO
              lo que se ve —conductores y leads por igual— y es lo primero que
              el operador toca al abrir el módulo. */}
          <MenuFiltro
            titulo="País"
            opciones={ubicacionesDisponibles.paises}
            seleccion={filtros.paises}
            onChange={(paises) =>
              // Las ciudades cuelgan del país: al cambiarlo se limpian, porque
              // las tildadas podrían ya no existir en la lista nueva.
              setFiltros((f) => ({ ...f, paises, regiones: new Set<string>(), ciudades: new Set<string>() }))
            }
          />
          <MenuFiltro
            titulo="Ciudad"
            opciones={ubicacionesDisponibles.regiones}
            seleccion={filtros.regiones}
            onChange={(regiones) => setFiltros((f) => ({ ...f, regiones, ciudades: new Set<string>() }))}
            anchoPanel={260}
          />
          <MenuFiltro
            titulo="Localidad"
            opciones={ubicacionesDisponibles.ciudades}
            seleccion={filtros.ciudades}
            onChange={(ciudades) => setFiltros((f) => ({ ...f, ciudades }))}
            anchoPanel={260}
          />
          {/* Sólo aparece si falta resolver alguna zona. Cada una es una
              llamada a Geocoding, así que el gasto se dispara con un clic
              consciente y con el número a la vista, nunca solo. */}
          {API_GEOCODING && (celdasPendientes.length > 0 || resolviendoCeldas) && (
            <button
              type="button"
              onClick={completarUbicaciones}
              disabled={!!resolviendoCeldas}
              title="Resuelve país y localidad de las zonas que faltan y las guarda para siempre. Se hace una sola vez por zona."
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '4px 10px',
                border: '1px dashed var(--border-primary)',
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-secondary)',
                color: 'var(--text-secondary)',
                fontSize: 10.5,
                fontWeight: 700,
                cursor: resolviendoCeldas ? 'wait' : 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {resolviendoCeldas ? (
                <>
                  <Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> Resolviendo{' '}
                  {resolviendoCeldas.hechas}/{resolviendoCeldas.total}
                </>
              ) : (
                <>
                  <MapPin size={13} /> Completar ubicaciones ({celdasPendientes.length})
                </>
              )}
            </button>
          )}
          <Chip
            activo={mostrarZonas}
            onClick={() => setMostrarZonas((v) => !v)}
            title="Dibuja sobre el mapa los polígonos de las zonas restringidas activas."
          >
            <ShieldAlert size={12} /> Zonas restringidas ({zonasPeligrosas.length})
          </Chip>
          <button
            type="button"
            // Con alguien seleccionado (o una base fijada) se sugiere PARA esa
            // persona; sin nadie, modo global (con segmento Leads: leads entre sí).
            onClick={() => abrirSugerencias(entidadActiva ?? baseManual ?? null)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '5px 12px',
              border: 'none',
              borderRadius: 'var(--radius-md)',
              background: 'var(--color-primary, #ff0033)',
              color: '#fff',
              fontSize: 11,
              fontWeight: 700,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <Sparkles size={13} /> Sugerir compañero (≤ {umbral} min)
          </button>
        </div>
      </div>

      {/* Body. Es `position: relative` porque las manijas de los paneles
          laterales viven acá, como hermanas de los paneles: si estuvieran
          adentro, el `overflow: hidden` que recorta el panel al plegarse las
          recortaría también. */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden', position: 'relative' }}>
        {/* Panel de filtros: el contenedor anima el ancho y RECORTA; el sidebar
            adentro conserva sus 250px para que el contenido no se reacomode
            mientras se desliza. */}
        <div
          style={{
            width: mostrarFiltros ? ANCHO_SIDEBAR : 0,
            flexShrink: 0,
            overflow: 'hidden',
            transition: 'width .25s ease',
            ...estiloPanelFlotante(mostrarFiltros),
          }}
        >
          <div style={{ width: ANCHO_SIDEBAR, height: '100%' }}>
            <FiltrosSidebar
              filtros={filtros}
              onChange={aplicarPatch}
              estadosLeadDisponibles={estadosLeadDisponibles}
              guiasDisponibles={guiasDisponibles}
              conteoConductores={conteosCapa.c}
              conteoLeads={conteosCapa.l}
              conteoSinCompanero={conteos.sinCompanero}
              filtrosActivos={filtrosActivos}
              onLimpiar={limpiarFiltros}
            />
          </div>
        </div>
        {/* Lista de resultados: segunda columna, misma mecánica que filtros.
            Queda montada al plegarse, así conserva scroll y selección. */}
        <div
          style={{
            width: mostrarLista ? ANCHO_LISTA : 0,
            flexShrink: 0,
            overflow: 'hidden',
            transition: 'width .25s ease',
            ...estiloPanelFlotante(mostrarLista),
          }}
        >
          <div style={{ width: ANCHO_LISTA, height: '100%' }}>
            <ListaResultados
              entidades={entidadesMapa}
              activo={activo}
              onSeleccionar={alternarSeleccion}
              baseManual={baseManual}
              baseFueraDelFiltro={baseFueraDelFiltro}
              segmentar={filtros.segmento === 'ambos'}
            />
          </div>
        </div>

        {/* Manijas de los dos paneles izquierdos. Se posicionan sobre el borde
            derecho de su panel; a distinta altura para no pisarse cuando los
            dos están plegados y comparten borde. */}
        <ManijaPanel
          abierto={mostrarFiltros}
          onClick={alternarFiltros}
          titulo={mostrarFiltros ? 'Ocultar filtros' : 'Mostrar filtros'}
          badge={!mostrarFiltros && filtrosActivos > 0 ? filtrosActivos : undefined}
          left={Math.max(0, (esAngosto ? bordePanelAngosto : anchoFiltros) - 12)}
        />
        <ManijaPanel
          abierto={mostrarLista}
          onClick={alternarLista}
          titulo={mostrarLista ? 'Ocultar lista' : `Mostrar lista (${visibles.length})`}
          top={40}
          // Casi toda sobre el mapa: centrada en el borde tapaba los contadores
          // de los grupos "Conductores / Leads" de la lista.
          left={Math.max(0, (esAngosto ? bordePanelAngosto : anchoFiltros + anchoLista) - 4)}
          badge={!mostrarLista ? visibles.length : undefined}
        />

        <div style={{ flex: 1, position: 'relative', display: 'flex' }}>
          {error ? (
            <CenterMsg>
              <span style={{ color: 'var(--text-secondary)' }}>{error}</span>
              <RetryButton onClick={cargar} label="Reintentar" />
            </CenterMsg>
          ) : loadError || (!isLoaded && mapTimeout) ? (
            <CenterMsg>
              <span style={{ color: 'var(--text-secondary)' }}>No se pudo cargar Google Maps</span>
              <RetryButton onClick={() => window.location.reload()} label="Reintentar" />
            </CenterMsg>
          ) : !isLoaded || loading ? (
            <CenterMsg>
              <Spinner size="sm" message={!isLoaded ? 'Cargando mapa...' : 'Cargando datos...'} />
            </CenterMsg>
          ) : !API_MAPA ? (
            <CenterMsg>
              <span style={{ textAlign: 'center', lineHeight: 1.5 }}>
                Mapa desactivado para no consumir la API de Google.
                <br />
                Los filtros, la lista y las fichas siguen disponibles.
              </span>
            </CenterMsg>
          ) : (
            <>
              <MapaCanvas
                entidades={entidadesMapa}
                activo={activo}
                onSeleccionar={seleccionar}
                entidadActiva={entidadActiva}
                enfoqueTick={enfoqueTick}
                enfoqueForzado={enfoqueForzado}
                paresDibujados={paresDibujados}
                parDestacado={parSeleccionado}
                onLimpiarPar={() => {
                  setParSeleccionado(null)
                  setMostrarTodosPares(false)
                }}
                onVerFicha={abrirFicha}
                onSugerirDesde={abrirSugerencias}
                onVerTodosDesde={verTodosDesde}
                zonasPeligrosas={zonasPeligrosas}
                mostrarZonas={mostrarZonas}
                radar={radar}
                onLimpiarRadar={() => setRadar(null)}
                baseManual={baseManual}
                midiendoManual={midiendoManual}
                onFijarBase={fijarBase}
                onSoltarBase={soltarBase}
                onCopiarPar={copiarPar}
                onProgramarPar={programarPar}
                parActual={parActual}
                companeroActual={companeroActual}
              />


              {calculandoRadar && (
                <div
                  style={{
                    position: 'absolute',
                    bottom: 16,
                    left: '50%',
                    transform: 'translateX(-50%)',
                    zIndex: 4,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 7,
                    background: 'var(--bg-primary)',
                    border: '1px solid var(--border-primary)',
                    borderRadius: 'var(--radius-md)',
                    padding: '7px 13px',
                    boxShadow: '0 4px 14px rgba(0,0,0,.16)',
                    fontSize: 11,
                    color: 'var(--text-secondary)',
                  }}
                >
                  <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} />
                  Midiendo distancias reales...
                </div>
              )}
            </>
          )}
        </div>

        {drawerAbierto && (
          <div
            style={{
              position: 'relative',
              width: drawerPlegado ? 0 : anchoDrawer,
              flexShrink: 0,
              overflow: 'hidden',
              transition: 'width .25s ease',
              // Angosto: flota sobre el mapa desde la derecha
              ...(esAngosto
                ? { position: 'absolute', top: 0, bottom: 0, right: 0, zIndex: 5, boxShadow: drawerPlegado ? undefined : '-4px 0 16px rgba(0,0,0,.18)' }
                : {}),
            }}
          >
            {/* Anclado al borde derecho: al achicarse el contenedor, el
                contenido queda recortado por la izquierda = se "va" a la derecha. */}
            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                right: 0,
                width: anchoDrawer,
              }}
            >
          <SugerenciasDrawer
            base={baseSugerencias}
            pares={pares}
            sinPareja={sinPareja}
            modoLeads={filtros.segmento === 'leads' && !baseSugerencias}
            cargando={calculando}
            aviso={avisoPares}
            umbral={umbral}
            onUmbralChange={setUmbral}
            parSeleccionado={parSeleccionado}
            onSeleccionarPar={(par) => {
              setMostrarTodosPares(false)
              // Copia: aunque sea el mismo par, cada clic vuelve a encuadrarlo en el mapa
              setParSeleccionado({ ...par })
            }}
            mostrarTodos={mostrarTodosPares}
            onToggleMostrarTodos={() => {
              setParSeleccionado(null)
              setMostrarTodosPares((v) => !v)
            }}
            desactualizado={paresDesactualizados}
            maxLineasMapa={MAX_LINEAS_MAPA}
            onCopiarPar={copiarPar}
            onProgramar={programarPar}
            parActual={parActual}
            onCerrar={() => {
              setDrawerAbierto(false)
              setParSeleccionado(null)
              setMostrarTodosPares(false)
            }}
            onRecalcular={() => correrSugerencias(baseSugerencias)}
            masCandidatos={
              !baseSugerencias || !continuacion || paresDesactualizados
                ? null
                : continuacion.medidos < continuacion.total
                  ? 'hay'
                  : 'agotado'
            }
            cargandoMas={cargandoMas}
            candidatosPorMedir={continuacion ? Math.max(0, continuacion.total - continuacion.medidos) : 0}
            onVerMas={verMasPares}
          />
            </div>
          </div>
        )}
        {drawerAbierto && (
          <ManijaPanel
            lado="derecha"
            abierto={!drawerPlegado}
            onClick={() => setDrawerPlegado((v) => !v)}
            titulo={drawerPlegado ? `Mostrar sugerencias (${pares.length})` : 'Ocultar sugerencias'}
            badge={drawerPlegado && pares.length > 0 ? pares.length : undefined}
            right={drawerPlegado ? 0 : anchoDrawer - 12}
          />
        )}
      </div>

      {/* Toast */}
      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: 22,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 'var(--z-toast)',
            background: 'var(--text-primary)',
            color: 'var(--bg-primary)',
            padding: '9px 16px',
            borderRadius: 'var(--radius-md)',
            fontSize: 11.5,
            fontWeight: 600,
            boxShadow: '0 8px 24px rgba(0,0,0,.25)',
          }}
        >
          {toast}
        </div>
      )}

      {/* Carga de ficha */}
      {fichaLoading && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 'var(--z-modal-nested)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(0,0,0,0.35)',
          }}
        >
          <div
            style={{
              background: 'var(--bg-primary)',
              padding: '14px 20px',
              borderRadius: 'var(--radius-lg)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              color: 'var(--text-secondary)',
              fontSize: 11,
            }}
          >
            <Spinner size="sm" message="Cargando ficha..." />
          </div>
        </div>
      )}

      {fichaConductor && (
        // Desde el mapa abre directo en "Historial de asignaciones" y sin el botón de
        // Intercom (ya no se usa; pedido 2026-10-22).
        <ConductorDetalleModal conductor={fichaConductor} onClose={() => setFichaConductor(null)} tabInicial="asignaciones" />
      )}
      {fichaLead && <LeadDetalleModal lead={fichaLead} onClose={() => setFichaLead(null)} />}
    </div>
  )
}

// =====================================================
// Subcomponentes locales
// =====================================================

/**
 * Lista de resultados: sirve para ENCONTRAR y SELECCIONAR. Las acciones sobre
 * una persona (fijar base, ver cercanos, sugerir, ficha) viven en su ficha
 * flotante, que se abre sola al seleccionar una fila; tenerlas también acá
 * era duplicar botones a 200px de distancia.
 */
function ListaResultados({
  entidades,
  activo,
  onSeleccionar,
  baseManual,
  baseFueraDelFiltro,
  segmentar,
}: {
  entidades: EntidadMapa[]
  activo: string | null
  onSeleccionar: (id: string) => void
  baseManual: EntidadMapa | null
  /** true cuando la base está en `entidades` sólo por ser base (el filtro la excluye). */
  baseFueraDelFiltro: boolean
  /**
   * Con las dos capas (Conductores y Leads) la lista se parte en dos bloques,
   * uno por tipo, cada uno con su contador y plegable. Dentro de cada bloque se
   * conserva el orden por fecha de creación.
   */
  segmentar: boolean
}) {
  // `entidades` ya trae la base aunque el filtro la excluya. Para el contador
  // se muestra aparte, así el número sigue siendo el de la búsqueda.
  const resultados = baseFueraDelFiltro ? entidades.length - 1 : entidades.length

  // La fila elegida se trae a la vista: con 180 resultados puede estar muy
  // abajo, y si se seleccionó desde el mapa el operador no sabe dónde buscarla.
  const filaActivaRef = useRef<HTMLDivElement | null>(null)

  // La base fijada va aparte (arriba, fuera del scroll).
  const filas = entidades.filter((e) => !baseManual || e.id !== baseManual.id)
  const grupos: Array<{ tipo: EntidadMapa['tipo']; titulo: string; filas: EntidadMapa[] }> = segmentar
    ? [
        { tipo: 'conductor', titulo: 'Conductores', filas: filas.filter((e) => e.tipo === 'conductor') },
        { tipo: 'lead', titulo: 'Leads', filas: filas.filter((e) => e.tipo === 'lead') },
      ]
    : []

  const [plegados, setPlegados] = useState<Set<string>>(new Set())
  const alternarGrupo = (tipo: string) =>
    setPlegados((prev) => {
      const sig = new Set(prev)
      if (sig.has(tipo)) sig.delete(tipo)
      else sig.add(tipo)
      return sig
    })

  // Si se selecciona (p. ej. desde el mapa) a alguien de un bloque plegado, el
  // bloque se despliega para poder mostrar la fila.
  const tipoActivo = activo ? filas.find((e) => e.id === activo)?.tipo : undefined
  useEffect(() => {
    if (!tipoActivo) return
    setPlegados((prev) => {
      if (!prev.has(tipoActivo)) return prev
      const sig = new Set(prev)
      sig.delete(tipoActivo)
      return sig
    })
  }, [tipoActivo])

  useEffect(() => {
    filaActivaRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [activo, plegados])

  const renderFila = (e: EntidadMapa) => {
    const esActiva = activo === e.id
    return (
      <FilaLista
        key={`li-${e.tipo}-${e.id}`}
        entidad={e}
        esActiva={esActiva}
        esBase={false}
        baseFueraDelFiltro={false}
        filaRef={esActiva ? filaActivaRef : undefined}
        onClick={() => onSeleccionar(e.id)}
      />
    )
  }

  return (
    <div
      style={{
        // Columna anclada al layout (no flota sobre el mapa): el ancho lo fija
        // el contenedor plegable del módulo, acá se llena el 100%.
        width: '100%',
        height: '100%',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--bg-primary)',
        borderRight: '1px solid var(--border-primary)',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          padding: '7px 8px 7px 12px',
          borderBottom: '1px solid var(--border-primary)',
          background: 'var(--bg-secondary)',
        }}
      >
        <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-secondary)' }}>
          {resultados} resultado{resultados === 1 ? '' : 's'}
          {baseFueraDelFiltro && (
            <span style={{ color: 'var(--text-tertiary)', fontWeight: 500 }}> · + base fijada</span>
          )}
        </span>
      </div>

      {/* La base fijada va FUERA del scroll: siempre visible arriba, aunque
          la lista tenga 200 filas y estés en la 180. */}
      {baseManual && (
        <div style={{ borderBottom: '2px solid #ff0033', flexShrink: 0 }}>
          <FilaLista
            entidad={baseManual}
            esActiva={activo === baseManual.id}
            esBase
            baseFueraDelFiltro={baseFueraDelFiltro}
            onClick={() => onSeleccionar(baseManual.id)}
          />
        </div>
      )}

      {/* flex:1 + minHeight:0: sin eso la lista no scrollea dentro de la columna */}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}>
        {segmentar
          ? grupos.map((g) => {
              const plegado = plegados.has(g.tipo)
              return (
                <section key={`grupo-${g.tipo}`}>
                  {/* Encabezado pegajoso: al scrollear dentro del bloque se sigue
                      viendo a qué grupo pertenecen las filas. */}
                  <button
                    type="button"
                    onClick={() => alternarGrupo(g.tipo)}
                    aria-expanded={!plegado}
                    style={{
                      position: 'sticky',
                      top: 0,
                      zIndex: 1,
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '6px 10px',
                      border: 'none',
                      borderBottom: '1px solid var(--border-primary)',
                      borderTop: g.tipo === 'lead' ? '1px solid var(--border-primary)' : 'none',
                      background: 'var(--bg-secondary)',
                      color: 'var(--text-secondary)',
                      fontSize: 10,
                      fontWeight: 700,
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <ChevronRight
                      size={13}
                      style={{ transform: plegado ? 'none' : 'rotate(90deg)', transition: 'transform .15s ease' }}
                    />
                    <span style={{ flex: 1 }}>{g.titulo}</span>
                    <span style={{ fontWeight: 600, color: 'var(--text-tertiary)' }}>{g.filas.length}</span>
                  </button>
                  {!plegado && g.filas.map(renderFila)}
                  {!plegado && g.filas.length === 0 && (
                    <div style={{ padding: '10px 12px', color: 'var(--text-tertiary)', fontSize: 10 }}>
                      Sin {g.titulo.toLowerCase()} con estos filtros
                    </div>
                  )}
                </section>
              )
            })
          : filas.map(renderFila)}
        {!segmentar && entidades.length === 0 && (
          <div style={{ padding: 16, textAlign: 'center', color: 'var(--text-tertiary)', fontSize: 11 }}>
            Sin resultados
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * Manija vertical pegada al borde derecho de un panel lateral. Queda mitad
 * sobre el panel y mitad sobre el mapa, así sigue visible (y clickeable) con
 * el panel cerrado. `badge` muestra un número cuando hay algo que recordar
 * (p. ej. filtros activos con el panel oculto).
 */
function ManijaPanel({
  abierto,
  onClick,
  titulo,
  badge,
  lado = 'izquierda',
  top = '50%',
  left,
  right,
}: {
  abierto: boolean
  onClick: () => void
  titulo: string
  badge?: number
  /** De qué lado de la pantalla vive el panel: define hacia dónde apunta el chevron. */
  lado?: 'izquierda' | 'derecha'
  /** Posición vertical (default: centrada). */
  top?: number | string
  /** Posición horizontal, relativa al contenedor `position: relative` más cercano. */
  left?: number | string
  right?: number | string
}) {
  // Panel izquierdo: abierto → chevron a la izquierda (se va hacia allá).
  // Panel derecho: abierto → chevron a la derecha.
  const apuntaIzquierda = lado === 'izquierda' ? abierto : !abierto
  return (
    <button
      type="button"
      onClick={onClick}
      title={titulo}
      aria-label={titulo}
      style={{
        position: 'absolute',
        top,
        left,
        right,
        transform: top === '50%' ? 'translateY(-50%)' : undefined,
        transition: 'left .25s ease, right .25s ease',
        // Gris y más chica (2026-11-23): en rojo competía con la acción
        // principal y parecía una alerta.
        width: 22,
        height: 48,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        border: '1px solid var(--border-primary)',
        borderRadius: 'var(--radius-md)',
        background: 'var(--bg-primary)',
        color: 'var(--text-secondary)',
        boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
        cursor: 'pointer',
        zIndex: 6,
        padding: 0,
      }}
    >
      {apuntaIzquierda ? <ChevronLeft size={16} strokeWidth={2.2} /> : <ChevronRight size={16} strokeWidth={2.2} />}
      {badge !== undefined && (
        <span
          style={{
            position: 'absolute',
            top: -7,
            right: -7,
            minWidth: 16,
            height: 16,
            padding: '0 4px',
            borderRadius: 'var(--radius-full)',
            background: 'var(--text-primary)',
            color: 'var(--bg-primary)',
            fontSize: 9.5,
            fontWeight: 800,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {badge}
        </span>
      )}
    </button>
  )
}

/** Una fila de la lista de resultados. La misma pieza para la base fijada y para el resto. */
function FilaLista({
  entidad: e,
  esActiva,
  esBase,
  baseFueraDelFiltro,
  filaRef,
  onClick,
}: {
  entidad: EntidadMapa
  esActiva: boolean
  esBase: boolean
  baseFueraDelFiltro: boolean
  filaRef?: React.Ref<HTMLDivElement>
  onClick: () => void
}) {
  return (
    <div
      ref={filaRef}
      onClick={onClick}
      style={{
        padding: '7px 12px 7px 9px',
        cursor: 'pointer',
        borderBottom: '1px solid var(--border-primary)',
        // La fila activa se marca igual que la persona en el mapa: barra y
        // fondo rojos. Con sólo un gris de fondo no se distinguía.
        borderLeft: esActiva ? '4px solid #ff0033' : '4px solid transparent',
        background: esActiva ? 'rgba(255, 0, 51, 0.09)' : esBase ? 'rgba(255, 0, 51, 0.04)' : 'transparent',
        opacity: e.tipo === 'conductor' && e.esBaja ? 0.55 : 1,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <IconoEntidad tipo={e.tipo} color={colorEntidad(e)} size={15} />
        <span
          style={{
            fontSize: 11,
            fontWeight: esActiva ? 800 : 600,
            color: esActiva ? '#ff0033' : 'var(--text-primary)',
            lineHeight: 1.2,
          }}
        >
          {e.nombre}
        </span>
        {(esActiva || esBase) && (
          <span
            style={{
              marginLeft: 'auto',
              fontSize: 9.5,
              fontWeight: 800,
              letterSpacing: '.4px',
              textTransform: 'uppercase',
              color: esBase ? '#ff0033' : '#fff',
              background: esBase ? 'rgba(255,0,51,.12)' : '#ff0033',
              border: esBase ? '1px solid #ff0033' : 'none',
              borderRadius: 'var(--radius-full)',
              padding: '2px 7px',
              flexShrink: 0,
            }}
          >
            {esBase ? (baseFueraDelFiltro ? 'Base · fuera del filtro' : 'Base') : 'Seleccionado'}
          </span>
        )}
      </div>
      <div style={{ display: 'flex', gap: 6, marginTop: 2, marginLeft: 21, flexWrap: 'wrap' }}>
        {/* El tipo (conductor / lead) ya lo dice el ícono: no se repite en texto. */}
        {e.tipo === 'conductor' && e.tieneAsignacionActiva && e.patenteAsignacion && (
          <PatenteBadge patente={e.patenteAsignacion} size="sm" title="Vehículo asignado" />
        )}
        {e.tipo === 'conductor' && e.tieneAsignacionActiva && e.tarifaAsignacion && (
          <span title="Tarifa de la asignación activa" style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-secondary)' }}>
            Tarifa {e.tarifaAsignacion}
          </span>
        )}
        {e.tipo === 'conductor' && e.esBaja && (
          <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-tertiary)' }}>Baja</span>
        )}
        {e.documento && (
          <span style={{ fontSize: 10, color: 'var(--text-tertiary)' }}>DNI {e.documento}</span>
        )}
        {e.zona && <span style={{ fontSize: 10, color: 'var(--text-tertiary)' }}>{e.zona}</span>}
        {e.estadoCompanero === 'sin_companero' && (
          <span style={{ fontSize: 10, fontWeight: 700, color: '#b91c1c' }}>Sin compañero</span>
        )}
        {e.tipo === 'conductor' && !e.tieneAsignacionActiva && !e.esBaja && (
          // Gris (mismo tono que DNI y zona): es un dato, no una alerta como "Sin compañero".
          <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-tertiary)' }}>
            Sin asignación
          </span>
        )}
      </div>
      {e.tipo === 'lead' && e.guia && (
        <div style={{ fontSize: 10, color: 'var(--text-tertiary)', marginTop: 2, marginLeft: 21 }}>
          Capitán: <b style={{ color: 'var(--text-secondary)' }}>{e.guia}</b>
        </div>
      )}
      {e.companeroNombre && (
        <div style={{ fontSize: 10, color: 'var(--text-tertiary)', marginTop: 2, marginLeft: 21 }}>
          Compañero: <b style={{ color: 'var(--text-secondary)' }}>{e.companeroNombre}</b>
        </div>
      )}
    </div>
  )
}

/** Fila de la leyenda: ícono a la izquierda y explicación. */
function FilaLeyenda({ icono, children }: { icono: React.ReactNode; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '3px 0' }}>
      <span style={{ width: 18, display: 'inline-flex', justifyContent: 'center', flexShrink: 0 }}>{icono}</span>
      <span>{children}</span>
    </div>
  )
}

/**
 * Leyenda del mapa (2026-11-23): qué es cada pin, cada color y cada marca.
 * Los colores salen de components/colores.ts, así no se desfasan del mapa.
 */
function LeyendaMapa() {
  const titulo = (t: string) => (
    <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: 0.4, textTransform: 'uppercase', color: 'var(--text-tertiary)', margin: '8px 0 2px' }}>
      {t}
    </div>
  )
  return (
    <div>
      <div style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: 12 }}>Cómo leer el mapa</div>
      {titulo('Íconos')}
      <FilaLeyenda icono={<IconoEntidad tipo="conductor" color={COLOR_TURNO_SIN_DATO} size={16} />}>
        Auto: conductor
      </FilaLeyenda>
      <FilaLeyenda icono={<IconoEntidad tipo="lead" color={COLOR_TURNO_SIN_DATO} size={16} />}>
        Persona: lead (candidato)
      </FilaLeyenda>
      {titulo('Color del conductor')}
      <FilaLeyenda icono={<IconoEntidad tipo="conductor" color={COLOR_TURNO_DIURNO} size={16} />}>
        <b style={{ color: COLOR_TURNO_DIURNO }}>Diurno</b> en su asignación activa
      </FilaLeyenda>
      <FilaLeyenda icono={<IconoEntidad tipo="conductor" color={COLOR_TURNO_NOCTURNO} size={16} />}>
        <b style={{ color: COLOR_TURNO_NOCTURNO }}>Nocturno</b> en su asignación activa
      </FilaLeyenda>
      <FilaLeyenda icono={<IconoEntidad tipo="conductor" color={COLOR_TURNO_SINPREF} size={16} />}>
        <b style={{ color: COLOR_TURNO_SINPREF }}>A cargo</b> (todo el día)
      </FilaLeyenda>
      <FilaLeyenda icono={<IconoEntidad tipo="conductor" color={COLOR_TURNO_SIN_DATO} size={16} />}>
        <b style={{ color: COLOR_TURNO_SIN_DATO }}>Sin asignación</b> activa
      </FilaLeyenda>
      <FilaLeyenda icono={<span style={{ opacity: 0.5 }}><IconoEntidad tipo="conductor" color={COLOR_TURNO_SIN_DATO} size={16} /></span>}>
        Más claro: conductor de baja
      </FilaLeyenda>
      {titulo('Color del lead')}
      <div style={{ padding: '2px 0' }}>El color es el de su estado, el mismo que en Leads.</div>
      {titulo('Marcas en el mapa')}
      <FilaLeyenda icono={<span style={{ width: 14, height: 14, borderRadius: '50%', border: '2px solid #ff0033', display: 'inline-block' }} />}>
        Aro rojo: la persona seleccionada
      </FilaLeyenda>
      <FilaLeyenda icono={<span style={{ width: 16, height: 0, borderTop: '2px solid #ff0033', display: 'inline-block' }} />}>
        Línea roja con minutos: par sugerido elegido y tiempo de viaje entre los dos
      </FilaLeyenda>
      <FilaLeyenda icono={<span style={{ width: 16, height: 0, borderTop: '2px solid #059669', display: 'inline-block' }} />}>
        Línea verde: está a menos del tiempo máximo (en &quot;ver todos&quot;)
      </FilaLeyenda>
      <FilaLeyenda icono={<span style={{ width: 16, height: 0, borderTop: '2px solid #9CA3AF', display: 'inline-block' }} />}>
        Línea gris: está más lejos que el tiempo máximo
      </FilaLeyenda>
      <FilaLeyenda icono={<span style={{ width: 14, height: 10, background: 'rgba(220,38,38,0.25)', border: '1px solid #DC2626', display: 'inline-block' }} />}>
        Zona roja: zona restringida (se ve con el botón Zonas restringidas)
      </FilaLeyenda>
      {titulo('En la lista')}
      <div style={{ padding: '2px 0' }}>
        <b style={{ color: '#b91c1c' }}>Sin compañero</b>: trabaja por turno y el otro turno de su auto está vacío.
      </div>
    </div>
  )
}

function CenterMsg({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        display: 'flex',
        flex: 1,
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100%',
        gap: 12,
      }}
    >
      {children}
    </div>
  )
}

function RetryButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: '8px 20px',
        background: 'var(--color-primary, #ff0033)',
        color: '#fff',
        border: 'none',
        borderRadius: 'var(--radius-md)',
        cursor: 'pointer',
        fontSize: 11,
        fontWeight: 600,
      }}
    >
      {label}
    </button>
  )
}

export default DistribucionMapaV2Module
