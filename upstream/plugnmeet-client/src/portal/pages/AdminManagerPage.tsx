import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest, PortalUser } from '../api';
import { checkAdminAccess } from '../adminAccess';
import { clearLegacyMenus, refreshAdminMenus } from '../adminMenus';
import AdminLayout from '../components/AdminLayout';
import { ErrorBanner, SecondaryButton } from '../ui';
import AdminUsersPage from './AdminUsersPage';
import AdminScheduledPage from './AdminScheduledPage';
import AdminPermissionsPage from './AdminPermissionsPage';
import AdminMenusPage from './AdminMenusPage';
import AdminHistoryPage from './AdminHistoryPage';
import AdminSystemSettingsPage from './AdminSystemSettingsPage';
import type { ManagerSection } from '../route';

const sectionContent: Record<ManagerSection, { title: string; subtitle: string }> = {
  users: { title: '用户管理', subtitle: '管理系统账户、角色状态与登录密码' },
  scheduled: { title: '会议预定', subtitle: '查看和管理已预定的会议，支持进入会议或取消预定' },
  permissions: { title: '权限管理', subtitle: '维护菜单权限、按钮权限与操作权限及其关联角色' },
  menus: { title: '菜单管理', subtitle: '维护后台目录、菜单路由、排序与启用状态' },
  history: {
    title: '会议历史',
    subtitle: '查看系统内已结束会议；仅开启并完成录制的会议支持下载录制文件',
  },
  settings: { title: '系统设置', subtitle: '管理外观、邮箱 SMTP 与会议纪要服务' },
};

const AdminManagerPage: React.FC<{ initialSection: ManagerSection }> = ({ initialSection }) => {
  const [section, setSection] = useState(initialSection);
  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);
  const [accessState, setAccessState] = useState<'checking' | 'authorized' | 'forbidden' | 'error'>(
    'checking',
  );
  const [error, setError] = useState('');
  const [adminUser, setAdminUser] = useState<PortalUser | null>(null);
  const { title, subtitle } = sectionContent[section];

  const verifyAdmin = useCallback(async () => {
    setAccessState('checking');
    setError('');
    const result = await checkAdminAccess(async () => {
      const response = await apiRequest<{ user: PortalUser }>('/api/v1/auth/me', { auth: true });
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
    setAccessState('authorized');
    // 菜单数据源为后端（UI-20261224-05）：授权后拉取首屏菜单并清理历史 localStorage 缓存。
    clearLegacyMenus(typeof window === 'undefined' ? undefined : window.localStorage);
    void refreshAdminMenus().catch(() => {
      // 列表加载失败时由左侧导航的内置回退保证可用，错误在菜单管理页呈现。
    });
  }, []);

  useEffect(() => {
    void verifyAdmin();
  }, [verifyAdmin]);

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
      {accessState === 'authorized' && (
        <AdminLayout
          active={section}
          onSectionChange={setSection}
          title={title}
          subtitle={subtitle}
        >
          {section === 'users' && <AdminUsersPage adminUser={adminUser!} />}
          {section === 'scheduled' && <AdminScheduledPage adminUser={adminUser!} />}
          {section === 'permissions' && <AdminPermissionsPage />}
          {section === 'menus' && <AdminMenusPage />}
          {section === 'history' && <AdminHistoryPage />}
          {section === 'settings' && <AdminSystemSettingsPage />}
        </AdminLayout>
      )}
    </div>
  );
};

export default AdminManagerPage;
