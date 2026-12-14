import React, { useEffect, useState } from 'react';
import { apiRequest, PortalUser } from '../api';
import { logoutToLogin } from '../PortalApp';
import { Brand, ErrorBanner, PrimaryButton, SecondaryButton, TextField, ThemeToggle } from '../ui';

interface MeetingTokenResponse {
  status: boolean;
  room_id: string;
  token: string;
}

const HomePage: React.FC = () => {
  const [user, setUser] = useState<PortalUser | null>(null);
  const [roomId, setRoomId] = useState('');
  const [error, setError] = useState('');
  const [loadingQuick, setLoadingQuick] = useState(false);
  const [loadingJoin, setLoadingJoin] = useState(false);

  useEffect(() => {
    apiRequest<{ status: boolean; user: PortalUser }>('/api/v1/auth/me', { auth: true })
      .then((res) => setUser(res.user))
      .catch((err) => setError(err instanceof Error ? err.message : '加载账户信息失败'));
  }, []);

  const enterMeeting = (res: MeetingTokenResponse) => {
    window.location.href = `/?access_token=${encodeURIComponent(res.token)}`;
  };

  const startQuickMeeting = async () => {
    setError('');
    setLoadingQuick(true);
    try {
      const res = await apiRequest<MeetingTokenResponse>('/api/v1/meetings/quick', {
        method: 'POST',
        auth: true,
        body: { title: `${user?.username ?? '我'}的快速会议` },
      });
      enterMeeting(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建快速会议失败');
      setLoadingQuick(false);
    }
  };

  const joinByRoomId = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!/^\d{9}$/.test(roomId.trim())) {
      setError('请输入 9 位数字会议号');
      return;
    }
    setLoadingJoin(true);
    try {
      const res = await apiRequest<MeetingTokenResponse>('/api/v1/meetings/join', {
        method: 'POST',
        auth: true,
        body: { room_id: roomId.trim() },
      });
      enterMeeting(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加入会议失败');
      setLoadingJoin(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F7FB] dark:bg-[#171A20]">
      <header className="border-b border-slate-200/80 bg-white dark:border-slate-800 dark:bg-[#1D2129]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <div className="flex items-center gap-8">
            <Brand />
            <nav className="flex items-center gap-5 text-sm">
              <span className="font-semibold text-[#1478F0] dark:text-[#3B8DFF]">我的会议</span>
              {user?.role === 'admin' && (
                <a href="#/admin/users" className="font-medium text-slate-600 hover:text-[#1478F0] dark:text-slate-300 dark:hover:text-[#3B8DFF]">
                  管理后台
                </a>
              )}
            </nav>
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <SecondaryButton type="button" onClick={logoutToLogin}>
              退出登录
            </SecondaryButton>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-10">
        <div className="flex flex-col gap-8 lg:flex-row">
          <section className="w-full shrink-0 lg:w-[380px]">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">你好，{user?.username ?? '…'}</h1>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
              当前身份：{user?.role === 'admin' ? '管理员' : '普通用户'}
            </p>

            <div className="mt-8 grid grid-cols-2 gap-4">
              <button
                type="button"
                onClick={startQuickMeeting}
                disabled={loadingQuick}
                className="flex flex-col items-center gap-3 rounded-2xl border border-slate-100 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md disabled:opacity-60 dark:border-slate-800 dark:bg-[#22262E]"
              >
                <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#1478F0] text-3xl font-bold text-white dark:bg-[#3B8DFF]">
                  {loadingQuick ? '…' : '⚡'}
                </span>
                <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">快速会议</span>
              </button>
              <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#22262E]">
                <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#E5F0FF] text-3xl text-[#1478F0] dark:bg-[#253B56] dark:text-[#3B8DFF]">
                  📅
                </span>
                <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">预定会议</span>
                <span className="text-xs text-slate-400">即将上线</span>
              </div>
            </div>

            <form onSubmit={joinByRoomId} className="mt-6 rounded-2xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#22262E]">
              <TextField
                id="join-room-id"
                label="通过会议号加入"
                inputMode="numeric"
                maxLength={9}
                placeholder="输入 9 位会议号"
                value={roomId}
                onChange={(e) => setRoomId(e.target.value.replace(/\D/g, ''))}
              />
              <PrimaryButton type="submit" disabled={loadingJoin || roomId.length !== 9} className="mt-3 w-full">
                {loadingJoin ? '加入中…' : '加入会议'}
              </PrimaryButton>
            </form>
          </section>

          <section className="min-w-0 flex-1">
            <ErrorBanner message={error} />
            <div className="mt-4 rounded-2xl border border-slate-100 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-[#22262E]">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">即将开始</h2>
              <div className="flex flex-col items-center justify-center py-20 text-center">
                <div className="text-4xl text-slate-300 dark:text-slate-600">☕</div>
                <p className="mt-3 text-sm font-medium text-slate-600 dark:text-slate-300">暂无会议</p>
                <p className="mt-1 text-xs text-slate-400">点击左侧“快速会议”立即开始，或输入会议号加入</p>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};

export default HomePage;
