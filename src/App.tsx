import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import AppShell from '@/components/AppShell';
import AuthPage from '@/pages/AuthPage';
import DashboardPage from '@/pages/DashboardPage';
import DocumentsPage from '@/pages/DocumentsPage';
import SharedPage from '@/pages/SharedPage';
import AuditPage from '@/pages/AuditPage';
import { Spinner } from '@/components/ui';

function ProtectedApp({ children }: { children: React.ReactNode }) {
  const { session, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Spinner className="text-[var(--accent-cyan)]" />
      </div>
    );
  }
  if (!session) return <Navigate to="/auth" replace />;
  return <AppShell>{children}</AppShell>;
}

function PublicOnly({ children }: { children: React.ReactNode }) {
  const { session, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Spinner className="text-[var(--accent-cyan)]" />
      </div>
    );
  }
  if (session) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/auth" element={<PublicOnly><AuthPage /></PublicOnly>} />
      <Route path="/" element={<ProtectedApp><DashboardPage /></ProtectedApp>} />
      <Route path="/documents" element={<ProtectedApp><DocumentsPage /></ProtectedApp>} />
      <Route path="/shared" element={<ProtectedApp><SharedPage /></ProtectedApp>} />
      <Route path="/audit" element={<ProtectedApp><AuditPage /></ProtectedApp>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AuthProvider>
  );
}
