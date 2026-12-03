import { lazy, Suspense, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  FileText,
  // Calendar, // Oculto - Períodos movido al tab Reporte
  Shield,
  DollarSign,
  // Settings, // Movido a menú Parámetros
  // Ticket, // Oculto - se maneja desde Incidencias
  // Gauge, // Oculto temporalmente
  // Ban, // Oculto temporalmente
  // UserMinus, // Liquidacion - sin tabla en BD
  // AlertTriangle, // Multas movido a modulo Multas/Telepase
  CreditCard,
  Ticket,
  IdCard
} from 'lucide-react'
import { usePermissions } from '../../contexts/PermissionsContext'
import { Spinner } from '../../components/ui/LoadingOverlay'
import { TabsBar } from '../../components/ui/TabsBar'
import { AyudaLicenciaB1 } from './components/AyudaLicenciaB1'

// Lazy-load tabs — solo se carga el JS del tab activo
const ReporteFacturacionTab = lazy(() => import('./tabs/ReporteFacturacionTab').then(m => ({ default: m.ReporteFacturacionTab })))
// const PeriodosTab = lazy(() => import('./tabs/PeriodosTab').then(m => ({ default: m.PeriodosTab }))) // Funcionalidad movida al tab Reporte
const GarantiasTab = lazy(() => import('./tabs/GarantiasTab').then(m => ({ default: m.GarantiasTab })))
const ToshipassTab = lazy(() => import('./tabs/ToshipassTab').then(m => ({ default: m.ToshipassTab })))
const SaldosAbonosTab = lazy(() => import('./tabs/SaldosAbonosTab').then(m => ({ default: m.SaldosAbonosTab })))
const TicketsFavorTab = lazy(() => import('./tabs/TicketsFavorTab').then(m => ({ default: m.TicketsFavorTab })))
// const ConceptosFacturacionTab = lazy(() => import('./tabs/ConceptosFacturacionTab').then(m => ({ default: m.ConceptosFacturacionTab }))) // Movido a menú Parámetros
const ExcesosKmTab = lazy(() => import('./tabs/ExcesosKmTab').then(m => ({ default: m.ExcesosKmTab })))
const BloqueosConductoresTab = lazy(() => import('./tabs/BloqueosConductoresTab').then(m => ({ default: m.BloqueosConductoresTab })))
// const LiquidacionConductoresTab = lazy(() => import('./tabs/LiquidacionConductoresTab').then(m => ({ default: m.LiquidacionConductoresTab }))) // Sin tabla en BD
// const MultasTab = lazy(() => import('./tabs/MultasTab').then(m => ({ default: m.MultasTab }))) // Movido a modulo Multas/Telepase
const CobrosFraccionadosTab = lazy(() => import('./tabs/CobrosFraccionadosTab').then(m => ({ default: m.CobrosFraccionadosTab })))
const LicenciaB1Tab = lazy(() => import('./tabs/LicenciaB1Tab').then(m => ({ default: m.LicenciaB1Tab })))

import './FacturacionModule.css'

type TabType = 'reporte' | 'periodos' | 'garantias' | 'toshipass' | 'saldos' | 'tickets' | 'excesos' | 'bloqueos' | 'conceptos' | 'cobros_fraccionados' | 'licencia_b1'

const TABS = [
  { id: 'reporte' as TabType, label: 'Reporte', icon: FileText },
  // { id: 'periodos' as TabType, label: 'Períodos', icon: Calendar }, // Funcionalidad movida al tab Reporte
  { id: 'garantias' as TabType, label: 'Garantías', icon: Shield },
  { id: 'toshipass' as TabType, label: 'Toshipass', icon: Ticket },
  { id: 'saldos' as TabType, label: 'Saldos', icon: DollarSign },
  // { id: 'tickets' as TabType, label: 'Tickets', icon: Ticket }, // Oculto - se maneja desde Incidencias
  // { id: 'excesos' as TabType, label: 'Excesos KM', icon: Gauge }, // Oculto temporalmente
  // { id: 'multas' as TabType, label: 'Multas', icon: AlertTriangle }, // Movido a modulo Multas/Telepase
  // { id: 'bloqueos' as TabType, label: 'Bloqueos', icon: Ban }, // Oculto temporalmente
  // { id: 'liquidacion' as TabType, label: 'Liquidacion', icon: UserMinus }, // Sin tabla en BD
  { id: 'cobros_fraccionados' as TabType, label: 'Cobros Fraccionados', icon: CreditCard },
  // Pagos diarios de la promoción PRM02; la "i" explica cómo funciona
  { id: 'licencia_b1' as TabType, label: <>Licencia B1<AyudaLicenciaB1 /></>, icon: IdCard },
  // { id: 'conceptos' as TabType, label: 'Conceptos', icon: Settings } // Movido a menú Parámetros
]

const VALID_TABS: TabType[] = ['reporte', 'periodos', 'garantias', 'toshipass', 'saldos', 'tickets', 'excesos', 'bloqueos', 'conceptos', 'cobros_fraccionados', 'licencia_b1']

export function FacturacionModule() {
  // Tab activo sincronizado con la URL (?tab=garantias) — sobrevive al F5.
  const [searchParams, setSearchParams] = useSearchParams()
  const tabFromUrl = searchParams.get('tab') as TabType | null
  const activeTab: TabType = tabFromUrl && VALID_TABS.includes(tabFromUrl) ? tabFromUrl : 'reporte'

  // La semana (?semana=&anio=) es solo del Reporte: al ir a otra pestaña sale de la URL y
  // se guarda acá, y al volver al Reporte se repone para seguir en la misma semana.
  const semanaReporteRef = useRef<{ semana: string; anio: string } | null>(null)

  const setActiveTab = (tab: TabType) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      if (tab === 'reporte') {
        next.delete('tab')  // tab por defecto = sin query param
        const guardada = semanaReporteRef.current
        if (guardada && !next.get('semana')) {
          next.set('semana', guardada.semana)
          next.set('anio', guardada.anio)
        }
      } else {
        next.set('tab', tab)
        const semana = next.get('semana')
        const anio = next.get('anio')
        if (semana && anio) semanaReporteRef.current = { semana, anio }
        next.delete('semana')
        next.delete('anio')
      }
      return next
    }, { replace: true })
  }

  const { canViewTab } = usePermissions()

  // Filtrar tabs según permisos
  const visibleTabs = TABS.filter(tab => canViewTab(`facturacion:${tab.id}`))

  return (
    <div className="fact-module">
      {/* Tabs */}
      <TabsBar tabs={visibleTabs} active={activeTab} onChange={setActiveTab} />

       {/* Contenido */}
       <div className="fact-tab-content">
         <Suspense fallback={<Spinner size="lg" />}>
           {activeTab === 'reporte' && <ReporteFacturacionTab />}
           {/* {activeTab === 'periodos' && <PeriodosTab />} */}{/* Funcionalidad movida al tab Reporte */}
           {activeTab === 'garantias' && <GarantiasTab />}
           {activeTab === 'toshipass' && <ToshipassTab />}
           {activeTab === 'saldos' && <SaldosAbonosTab />}
           {activeTab === 'tickets' && <TicketsFavorTab />}
           {activeTab === 'excesos' && <ExcesosKmTab />}
           {/* Multas movido a modulo Multas/Telepase */}
           {activeTab === 'bloqueos' && <BloqueosConductoresTab />}
           {/* Liquidacion - sin tabla en BD */}
           {activeTab === 'cobros_fraccionados' && <CobrosFraccionadosTab />}
           {activeTab === 'licencia_b1' && <LicenciaB1Tab />}
           {/* {activeTab === 'conceptos' && <ConceptosFacturacionTab />} */}{/* Movido a menú Parámetros */}
         </Suspense>
       </div>
    </div>
  )
}
