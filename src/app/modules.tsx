import { lazy, type ReactNode } from 'react';
import ColdPage from '@/features/cold/ColdPage';
import EnergyPage from '@/features/energy/EnergyPage';
import FirePage from '@/features/fire/FirePage';
import GasPage from '@/features/gas/GasPage';
import HvacPage from '@/features/hvac/HvacPage';
import LearnPage from '@/features/learn/LearnPage';
import LiftsPage from '@/features/lifts/LiftsPage';
import LightingPage from '@/features/lighting/LightingPage';
import SecurityPage from '@/features/security/SecurityPage';
import WaterPage from '@/features/water/WaterPage';
import AdminPage from '@/features/admin/AdminPage';
import AssetsPage from '@/features/assets/AssetsPage';
import ReportsPage from '@/features/reports/ReportsPage';

// three.js is large, so the 3D page loads on demand.
const Model3DPage = lazy(() => import('@/features/model3d/Model3DPage'));

/** Modules not yet built show their planned scope; later phases plug real pages in here. */
export const modulePages: { path: string; title: string; phase: number; items: string[]; element?: ReactNode }[] = [
  { path: '/3d', title: '3D hospital model', phase: 3, items: ['Schematic multi-floor building with exploded floors', 'Floor visibility toggles and department highlighting', 'Clickable departments and assets with status overlays', 'Orbit, pan, zoom and reset controls'], element: <Model3DPage /> },
  { path: '/hvac', title: 'HVAC management', phase: 2, items: ['Chillers, pumps, AHUs, fans and filters', 'Zones linked to departments with illustrative limits', 'Supply/return/room temperature, humidity and pressure differential'], element: <HvacPage /> },
  { path: '/medical-gas', title: 'Medical gas management', phase: 2, items: ['Oxygen, medical air and vacuum sources', 'Pipeline zone pressures and bank changeover', 'Monitoring only, no valve actuation'], element: <GasPage /> },
  { path: '/water', title: 'Water management', phase: 2, items: ['Mains connection, tanks and pumps', 'Levels, flows, pressure and consumption', 'Leak and abnormal-flow alerts'], element: <WaterPage /> },
  { path: '/lifts', title: 'Lift management', phase: 2, items: ['Lift position, direction, door and run state', 'Maintenance history and alarms', 'No remote control'], element: <LiftsPage /> },
  { path: '/fire', title: 'Fire & safety', phase: 2, items: ['Fire panel, zones and devices', 'Faults and isolations', 'Distinct simulation treatment'], element: <FirePage /> },
  { path: '/security', title: 'Security & nurse call', phase: 4, items: ['Controlled doors', 'Cameras', 'Nurse call by ward'], element: <SecurityPage /> },
  { path: '/cold', title: 'Cold storage & IT room', phase: 4, items: ['Medical fridges and freezers', 'Server room cooling'], element: <ColdPage /> },
  { path: '/lighting', title: 'Lighting', phase: 4, items: ['Lighting zones', 'Emergency lighting'], element: <LightingPage /> },
  { path: '/energy', title: 'Energy', phase: 4, items: ['Meters by use', 'Comparison with a usual day'], element: <EnergyPage /> },
  { path: '/learn', title: 'Learning center', phase: 6, items: ['Lessons', 'Fault finding', 'Quizzes', 'Results file', 'Instructor view'], element: <LearnPage /> },
  { path: '/assets', title: 'Assets & maintenance', phase: 4, items: ['Asset register', 'Preventive schedules and work orders', 'Overdue, upcoming and downtime'], element: <AssetsPage /> },
  { path: '/reports', title: 'Reports & analytics', phase: 4, items: ['Date-range reports with CSV export', 'Printable summaries', 'Simulation outcome reports'], element: <ReportsPage /> },
  { path: '/admin', title: 'System administration', phase: 4, items: ['Hospital structure and topology configuration', 'Users and demo roles', 'Audit log and system health'], element: <AdminPage /> },
];
