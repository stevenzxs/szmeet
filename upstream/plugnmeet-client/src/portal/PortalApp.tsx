import React, { useEffect, useState } from 'react';
import { clearSessionToken, getSessionToken } from './api';
import { applyPortalTheme, getPortalTheme } from './theme';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';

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

  return (
    <div className="p-10 text-center text-sm text-slate-500">
      已登录
      <button type="button" onClick={logoutToLogin} className="ml-4 text-[#1478F0]">
        退出登录
      </button>
    </div>
  );
};

export function logoutToLogin(): void {
  clearSessionToken();
  window.location.hash = '#/login';
}

export default PortalApp;
