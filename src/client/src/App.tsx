import React, { useEffect, useState } from 'react';
import { api } from './api';
import { Layout, type ActiveNav } from './components/Layout';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { DocumentDetailPage } from './pages/DocumentDetailPage';
import { AuditLogPage } from './pages/AuditLogPage';
import type { User } from './types';

function usePathNavigation() {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  function navigate(nextPath: string) {
    if (nextPath !== window.location.pathname) {
      window.history.pushState({}, '', nextPath);
      setPathname(nextPath);
    }
  }

  return { pathname, navigate };
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const { pathname, navigate } = usePathNavigation();

  useEffect(() => {
    api
      .me()
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setCheckingAuth(false));
  }, []);

  async function handleLogout() {
    await api.logout().catch(() => {});
    setUser(null);
    navigate('/login');
  }

  if (checkingAuth) {
    return (
      <Layout user={null} activeNav="auth" onNavigate={navigate}>
        <div className="card">
          <div className="empty-state">Verifying server session...</div>
        </div>
      </Layout>
    );
  }

  if (!user) {
    return (
      <Layout user={null} activeNav="auth" onNavigate={navigate}>
        <AuthPage
          onAuthenticated={(authedUser) => {
            setUser(authedUser);
            if (pathname === '/login' || pathname === '/register') {
              navigate('/');
            }
          }}
        />
      </Layout>
    );
  }

  let activeNav: ActiveNav = 'owned';
  let content: React.ReactNode;

  if (pathname === '/audit') {
    activeNav = 'audit';
    content = <AuditLogPage />;
  } else if (pathname.startsWith('/documents/')) {
    activeNav = 'detail';
    const docId = pathname.replace('/documents/', '').split('/')[0];
    content = <DocumentDetailPage documentId={docId} onBack={() => navigate('/')} />;
  } else if (pathname.startsWith('/shared/')) {
    activeNav = 'detail';
    const token = pathname.replace('/shared/', '').split('/')[0];
    content = <DocumentDetailPage shareToken={token} onBack={() => navigate('/shared-with-me')} />;
  } else if (pathname === '/shared-with-me') {
    activeNav = 'shared';
    content = (
      <DashboardPage
        initialTab="shared"
        onOpenDocument={(id) => navigate(`/documents/${id}`)}
        onOpenShareToken={(token) => navigate(`/shared/${token}`)}
      />
    );
  } else {
    activeNav = 'owned';
    content = (
      <DashboardPage
        initialTab="owned"
        onOpenDocument={(id) => navigate(`/documents/${id}`)}
        onOpenShareToken={(token) => navigate(`/shared/${token}`)}
      />
    );
  }

  return (
    <Layout user={user} activeNav={activeNav} onNavigate={navigate} onLogout={() => void handleLogout()}>
      {content}
    </Layout>
  );
}
export default App;
