import { AnimatePresence } from 'motion/react';
import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { Shell } from './components/Shell';
import { Splash } from './components/Splash';
import { AuthProvider, useAuth } from './lib/auth';
import { LoginPage } from './pages/Login';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Workflows = lazy(() => import('./pages/Workflows'));
const Editor = lazy(() => import('./editor/EditorPage'));
const Runs = lazy(() => import('./pages/Runs'));
const RunDetail = lazy(() => import('./pages/RunDetail'));
const DeadLetters = lazy(() => import('./pages/DeadLetters'));
const Schedules = lazy(() => import('./pages/Schedules'));
const Connections = lazy(() => import('./pages/Connections'));
const Templates = lazy(() => import('./pages/Templates'));
const Outbox = lazy(() => import('./pages/Outbox'));
const Workers = lazy(() => import('./pages/Workers'));
const Settings = lazy(() => import('./pages/Settings'));

function Guarded() {
  const { me, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Splash />;
  if (!me) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return (
    <Shell>
      <Suspense fallback={<Splash inline />}>
        <AnimatePresence mode="wait">
          <Routes location={loc} key={loc.pathname.split('/').slice(0, 2).join('/')}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/workflows" element={<Workflows />} />
            <Route path="/workflows/:id" element={<Editor />} />
            <Route path="/runs" element={<Runs />} />
            <Route path="/runs/:id" element={<RunDetail />} />
            <Route path="/dead-letters" element={<DeadLetters />} />
            <Route path="/schedules" element={<Schedules />} />
            <Route path="/connections" element={<Connections />} />
            <Route path="/templates" element={<Templates />} />
            <Route path="/outbox" element={<Outbox />} />
            <Route path="/workers" element={<Workers />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AnimatePresence>
      </Suspense>
    </Shell>
  );
}

export function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/*" element={<Guarded />} />
      </Routes>
    </AuthProvider>
  );
}
