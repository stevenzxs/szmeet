import React, { Suspense, lazy, useEffect, useState } from 'react';
import { TooltipProvider } from '../components/ui/tooltip';
import { apiRequest, clearSessionToken, getSessionToken } from './api';
import { applyPortalTheme, getPortalTheme } from './theme';
import { buildLoginHash, getManagerSection, getPortalRoute, getPostLoginHash } from './route';
import { getProtectedRouteView } from './protectedRoute';
import ToastViewport from './toast';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';

const HomePage = lazy(() => import('./pages/HomePage'));
const AdminManagerPage = lazy(() => import('./pages/AdminManagerPage'));

const PortalApp: React.FC = () => {
  const [location, setLocation] = useState(() => getPortalRoute(window.location.hash));
  const [rootSession, setRootSession] = useState<'checking' | 'valid' | 'invalid'>(
    location.isRoot ? 'checking' : 'invalid',
  );

  useEffect(() => {
    applyPortalTheme(getPortalTheme());
    const onHash = () => {
      const nextLocation = getPortalRoute(window.location.hash);
      setLocation(nextLocation);
      if (!nextLocation.isRoot) setRootSession('invalid');
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (location.isRoot) {
      if (!getSessionToken()) {
        setRootSession('invalid');
        window.location.hash = '#/login';
        return;
      }
      setRootSession('checking');
      void apiRequest<{ user: unknown }>('/api/v1/auth/me', { auth: true })
        .then(() => setRootSession('valid'))
        .catch(() => {
          setRootSession('invalid');
          if (!window.location.hash.startsWith('#/login')) window.location.hash = '#/login';
        });
      return;
    }

    const { route } = location;
    const authed = Boolean(getSessionToken());
    if (!authed && route !== '/login' && route !== '/register') {
      window.location.hash = buildLoginHash(window.location.hash);
    } else if (authed && (route === '/login' || route === '/register')) {
      window.location.hash = getPostLoginHash(window.location.hash);
    }
  }, [location]);

  const route = location.route;
  if (location.isRoot && rootSession !== 'valid') {
    if (rootSession === 'invalid' && !getSessionToken()) return <LoginPage />;
    return <div className="p-10 text-center text-sm text-slate-500">加载中…</div>;
  }
  if (route === '/register') return <RegisterPage />;
  if (route === '/login') return <LoginPage />;
  if (getProtectedRouteView(location.isRoot, Boolean(getSessionToken())) === 'checking') {
    return (
      <div className="p-10 text-center text-sm text-slate-500" role="status">
        正在验证登录状态…
      </div>
    );
  }

  const renderPage = () => {
    if (route === '/manager') {
      return <AdminManagerPage initialSection={getManagerSection(window.location.hash)} />;
    }
    return <HomePage />;
  };

  return (
    <TooltipProvider delayDuration={120}>
      <Suspense fallback={<div className="p-10 text-center text-sm text-slate-500">加载中…</div>}>
        {renderPage()}
      </Suspense>
      <ToastViewport />
    </TooltipProvider>
  );
};

export function logoutToLogin(confirm = true): void {
  if (confirm && !window.confirm('确定要退出当前账户吗？')) return;
  clearSessionToken();
  window.location.hash = '#/login';
}

export default PortalApp;
