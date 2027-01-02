import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest, AuthMeResponse, PortalUser } from '../api';
import { checkAdminAccess } from '../adminAccess';
import { clearLegacyMenus, refreshAdminMenus } from '../adminMenus';
import { AdminSessionProvider, createAdminSessionValue } from '../adminSession';
import AdminLayout from '../components/AdminLayout';
import { ErrorBanner, SecondaryButton } from '../ui';
import AdminUsersPage from './AdminUsersPage';
import AdminScheduledPage from './AdminScheduledPage';
import AdminPermissionsPage from './AdminPermissionsPage';
import AdminMenusPage from './AdminMenusPage';
import AdminHistoryPage from './AdminHistoryPage';
import AdminSystemSettingsPage from './AdminSystemSettingsPage';
import { deriveNavMenus, type AdminNavItem } from '../adminMenus';
import { getAuthorizedMenus, resolveManagerSection, type ManagerSection } from '../route';

const sectionContent: Record<ManagerSection, { title: string; subtitle: string }> = {
  users: { title: '用户管理', subtitle: '管理系统账户、角色状态与登录密码' },
  scheduled: { title: '会议预定', subtitle: '查看和管理已预定的会议，支持进入会议或取消预定' },
  permissions: {
    title: '权限管理',
    subtitle: '管理后台角色、菜单权限与操作权限；内置角色可编辑授权、不可删除',
  },
  menus: { title: '菜单管理', subtitle: '维护后台目录、菜单路由、排序与启用状态' },
  history: {
    title: '会议历史',
    subtitle: '查看系统内已结束会议；仅开启并完成录制的会议支持下载录制文件',
  },
  settings: { title: '系统设置', subtitle: '管理外观、邮箱 SMTP 与会议纪要服务' },
};

function replaceManagerHash(section: ManagerSection | null): void {
  if (typeof window === 'undefined') return;
  const target = section ? `#/manager?section=${section}` : '#/manager';
  if (window.location.hash === target) return;
  try {
    window.history.replaceState(null, '', target);
  } catch {
    window.location.hash = target;
  }
}

const AdminManagerPage: React.FC<{ initialSection: ManagerSection | null }> = ({
  initialSection,
}) => {
  const [section, setSection] = useState<ManagerSection | null>(initialSection);
  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);
  const [accessState, setAccessState] = useState<'checking' | 'authorized' | 'forbidden' | 'error'>(
    'checking',
  );
  const [error, setError] = useState('');
  const [adminUser, setAdminUser] = useState<PortalUser | null>(null);
  const [menus, setMenus] = useState<AuthMeResponse['menus']>([]);
  const [permissions, setPermissions] = useState<string[]>([]);

  const verifyAdmin = useCallback(async () => {
    setAccessState('checking');
    setError('');
    let menusFromSession: AuthMeResponse['menus'] = [];
    let permissionsFromSession: string[] = [];
    const result = await checkAdminAccess(async () => {
      const response = await apiRequest<AuthMeResponse>('/api/v1/auth/me', { auth: true });
      menusFromSession = Array.isArray(response.menus) ? response.menus : [];
      permissionsFromSession = Array.isArray(response.permissions) ? response.permissions : [];
      return response.user;
    });
    if (result.state === 'unauthorized') {
      setAccessState('forbidden');
      window.location.hash = '#/login';
      return;
    }
    if (result.state === 'forbidden') {
      setAccessState('forbidden');
      window.location.hash = '#/home';
      return;
    }
    if (result.state === 'error') {
      setError(result.message || '管理员身份验证失败，请重试。');
      setAccessState('error');
      return;
    }
    setAdminUser(result.user);
    setMenus(menusFromSession);
    setPermissions(permissionsFromSession);
    setAccessState('authorized');
    // 菜单数据源为后端（UI-20261224-05）：授权后清理历史 localStorage 缓存。
    clearLegacyMenus(typeof window === 'undefined' ? undefined : window.localStorage);
    const sessionValue = createAdminSessionValue({
      user: result.user,
      menus: menusFromSession || [],
      permissions: permissionsFromSession,
    });
    // 左侧导航使用 /auth/me 的已授权菜单；菜单管理页共享 store 需要显式拉取。
    if (sessionValue.hasMenu('menus') || sessionValue.can('menus:read')) {
      void refreshAdminMenus().catch(() => {
        // 错误在菜单管理页呈现。
      });
    }
  }, []);

  useEffect(() => {
    void verifyAdmin();
  }, [verifyAdmin]);

  const sessionValue = useMemo(
    () =>
      adminUser
        ? createAdminSessionValue({
            user: adminUser,
            menus: menus || [],
            permissions,
          })
        : null,
    [adminUser, menus, permissions],
  );

  const authorizedMenus = useMemo(() => getAuthorizedMenus(menus || []), [menus]);
  const navItems: AdminNavItem[] = useMemo(() => (menus ? deriveNavMenus(menus) : []), [menus]);
  const resolvedSection = useMemo(
    () => resolveManagerSection(section, authorizedMenus),
    [section, authorizedMenus],
  );

  // 默认落地页解析：无 section / 未知 / 无权限时选已授权菜单中 sort 最小项并替换地址。
  useEffect(() => {
    if (accessState !== 'authorized') return;
    if (resolvedSection) {
      if (resolvedSection !== section) setSection(resolvedSection);
      const target = `#/manager?section=${resolvedSection}`;
      if (window.location.hash !== target) replaceManagerHash(resolvedSection);
    } else if (window.location.hash !== '#/manager') {
      replaceManagerHash(null);
    }
  }, [accessState, resolvedSection, section]);

  const handleSectionChange = useCallback((next: ManagerSection) => {
    setSection(next);
    replaceManagerHash(next);
  }, []);

  const content = resolvedSection ? sectionContent[resolvedSection] : null;

  return (
    <div className="min-h-screen bg-suite-bg text-center text-xs text-suite-muted dark:bg-suite-bg-dark dark:text-suite-muted-dark">
      {accessState === 'checking' && (
        <p role="status" className="p-10">
          正在验证管理员身份…
        </p>
      )}
      {accessState === 'error' && (
        <div className="mx-auto max-w-lg space-y-4 p-10" role="alert">
          <ErrorBanner message={`无法验证管理员身份：${error}`} />
          <SecondaryButton type="button" onClick={() => void verifyAdmin()}>
            重试
          </SecondaryButton>
        </div>
      )}
      {accessState === 'forbidden' && (
        <p role="status" className="p-10">
          正在返回会议首页…
        </p>
      )}
      {accessState === 'authorized' && adminUser && sessionValue && (
        <AdminSessionProvider value={sessionValue}>
          <AdminLayout
            active={resolvedSection}
            navItems={navItems}
            onSectionChange={handleSectionChange}
            title={content?.title ?? '管理后台'}
            subtitle={content?.subtitle ?? '管理后台'}
          >
            {resolvedSection === 'users' && <AdminUsersPage adminUser={adminUser} />}
            {resolvedSection === 'scheduled' && <AdminScheduledPage adminUser={adminUser} />}
            {resolvedSection === 'permissions' && <AdminPermissionsPage />}
            {resolvedSection === 'menus' && <AdminMenusPage />}
            {resolvedSection === 'history' && <AdminHistoryPage />}
            {resolvedSection === 'settings' && <AdminSystemSettingsPage />}
          </AdminLayout>
        </AdminSessionProvider>
      )}
    </div>
  );
};

export default AdminManagerPage;
