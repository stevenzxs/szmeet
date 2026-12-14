import React, { Suspense, lazy, useEffect, useState } from 'react';
import { clearSessionToken, getSessionToken } from './api';
import { applyPortalTheme, getPortalTheme } from './theme';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';

const HomePage = lazy(() => import('./pages/HomePage'));
const AdminUsersPage = lazy(() => import('./pages/AdminUsersPage'));

function currentRoute(): string {
  return window.location.hash.replace(/^#/, '') || '/login';
}

const PortalApp: React.FC = () => {
  const [route, setRoute] = useState(currentRoute);

  useEffect(() => {
    applyPortalTheme(getPortalTheme());
    const onHash = () => setRoute(currentRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const authed = Boolean(getSessionToken());
    if (!authed && route !== '/login' && route !== '/register') {
      window.location.hash = '#/login';
    } else if (authed && (route === '/login' || route === '/register')) {
      window.location.hash = '#/home';
    }
  }, [route]);

  if (route === '/register') return <RegisterPage />;
  if (route === '/login' || !getSessionToken()) return <LoginPage />;

  if (route.startsWith('/join/')) {
    return <HomePage />;
  }

  return (
    <Suspense fallback={<div className="p-10 text-center text-sm text-slate-500">加载中…</div>}>
      {route.startsWith('/admin/users') ? <AdminUsersPage /> : <HomePage />}
    </Suspense>
  );
};

export function logoutToLogin(): void {
  clearSessionToken();
  window.location.hash = '#/login';
}

export default PortalApp;
