import React, { useState } from 'react';
import { apiRequest } from '../api';
import { ErrorBanner, PrimaryButton, SecondaryButton, TextField } from '../ui';

interface JoinMeetingDialogProps {
  initialRoomId?: string;
  onClose: () => void;
}

const JoinMeetingDialog: React.FC<JoinMeetingDialogProps> = ({ initialRoomId = '', onClose }) => {
  const [roomId, setRoomId] = useState(initialRoomId);
  const [password, setPassword] = useState('');
  const [hostKey, setHostKey] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!/^\d{9}$/.test(roomId.trim())) {
      setError('请输入 9 位数字会议号');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ status: boolean; token: string }>('/api/v1/meetings/join', {
        method: 'POST',
        auth: true,
        body: {
          room_id: roomId.trim(),
          ...(password.trim() ? { password: password.trim() } : {}),
          ...(hostKey.trim() ? { host_key: hostKey.trim() } : {}),
        },
      });
      window.location.href = `/?access_token=${encodeURIComponent(res.token)}`;
    } catch (err) {
      setError(err instanceof Error ? err.message : '加入会议失败');
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" role="dialog" aria-modal="true" aria-label="加入会议">
      <form onSubmit={submit} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl dark:bg-[#22262E]">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">加入会议</h2>
          <button type="button" aria-label="关闭" onClick={onClose} className="text-slate-400 hover:text-slate-600">✕</button>
        </div>
        <div className="flex flex-col gap-4">
          <ErrorBanner message={error} />
          <TextField id="join-dlg-room" label="会议号" required inputMode="numeric" maxLength={9} value={roomId} onChange={(e) => setRoomId(e.target.value.replace(/\D/g, ''))} placeholder="输入 9 位会议号" />
          <TextField id="join-dlg-pwd" label="入会密码（如会议已设置）" type="text" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="可选" />
          <TextField id="join-dlg-hostkey" label="主持人密钥（以主持人身份进入）" type="text" value={hostKey} onChange={(e) => setHostKey(e.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX（可选）" />
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <SecondaryButton type="button" onClick={onClose}>取消</SecondaryButton>
          <PrimaryButton type="submit" disabled={loading}>{loading ? '加入中…' : '加入会议'}</PrimaryButton>
        </div>
      </form>
    </div>
  );
};

export default JoinMeetingDialog;
