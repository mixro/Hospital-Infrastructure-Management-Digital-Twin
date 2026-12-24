import { Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import AlarmsPage from '@/features/alarms/AlarmsPage';
import BedsPage from '@/features/beds/BedsPage';
import ElectricalPage from '@/features/electrical/ElectricalPage';
import OverviewPage from '@/features/overview/OverviewPage';
import PlannedPage from '@/features/placeholder/PlannedPage';
import TrendsPage from '@/features/trends/TrendsPage';
import SimulationPage from '@/features/simulation/SimulationPage';
import { ErrorBoundary, PageHeader } from '@/ui';
import { modulePages } from './modules';
import Layout from './Layout';

const Loading = () => <p className="p-4 text-mute">Loading…</p>;

function NotFound() {
  return <PageHeader title="Page not found" sub="Use the navigation to pick a module." />;
}

export default function App() {
  return (
    <Layout>
      <ErrorBoundary>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<OverviewPage />} />
            <Route path="/beds" element={<BedsPage />} />
            <Route path="/electrical" element={<ElectricalPage />} />
            <Route path="/simulation" element={<SimulationPage />} />
            <Route path="/trends" element={<TrendsPage />} />
            <Route path="/alarms" element={<AlarmsPage />} />
            {modulePages.map((m) => (
              <Route key={m.path} path={m.path} element={m.element ?? <PlannedPage title={m.title} phase={m.phase} items={m.items} />} />
            ))}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </Layout>
  );
}

