import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest, PortalUser } from '../api';
import { checkAdminAccess } from '../adminAccess';
import AdminLayout from '../components/AdminLayout';
import { ErrorBanner, SecondaryButton } from '../ui';
import AdminUsersPage from './AdminUsersPage';
import AdminScheduledPage from './AdminScheduledPage';
import AdminHistoryPage from './AdminHistoryPage';
import type { ManagerSection } from '../route';

const sectionContent: Record<ManagerSection, { title: string; subtitle: string }> = {
  users: { title: '用户管理', subtitle: '管理系统账户、角色状态与登录密码' },
  scheduled: { title: '会议预定', subtitle: '查看和管理已预定的会议，支持进入会议或取消预定' },
  history: {
    title: '会议历史',
    subtitle: '查看系统内已结束会议；仅开启并完成录制的会议支持下载录制文件',
  },
};

const AdminManagerPage: React.FC<{ initialSection: ManagerSection }> = ({ initialSection }) => {
  const [section, setSection] = useState(initialSection);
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
  }, []);

  useEffect(() => {
    void verifyAdmin();
  }, [verifyAdmin]);

  return (
    <div className="min-h-screen bg-[#F4F7FB] text-center text-sm text-slate-500 dark:bg-[#171A20] dark:text-slate-400">
      {accessState === 'checking' && <p role="status">正在验证管理员身份…</p>}
      {accessState === 'error' && (
        <div className="mx-auto max-w-lg space-y-4" role="alert">
          <ErrorBanner message={`无法验证管理员身份：${error}`} />
          <SecondaryButton type="button" onClick={() => void verifyAdmin()}>
            重试
          </SecondaryButton>
        </div>
      )}
      {accessState === 'forbidden' && <p role="status">正在返回会议首页…</p>}
      {accessState === 'authorized' && (
        <AdminLayout
          active={section}
          onSectionChange={setSection}
          title={title}
          subtitle={subtitle}
        >
          {section === 'users' && <AdminUsersPage adminUser={adminUser!} />}
          {section === 'scheduled' && <AdminScheduledPage adminUser={adminUser!} />}
          {section === 'history' && <AdminHistoryPage />}
        </AdminLayout>
      )}
    </div>
  );
};

export default AdminManagerPage;
