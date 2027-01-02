import React, { useState } from 'react';
import { apiRequest } from '../api';
import { rememberMeetingNotesEnabledForToken } from '../../helpers/meetingNotesEntry';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { ErrorBanner, TextField } from '../ui';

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
      const res = await apiRequest<{
        status: boolean;
        token: string;
        meetingNotesEnabled?: boolean;
      }>('/api/v1/meetings/join', {
        method: 'POST',
        auth: true,
        body: {
          room_id: roomId.trim(),
          ...(password.trim() ? { password: password.trim() } : {}),
          ...(hostKey.trim() ? { host_key: hostKey.trim() } : {}),
        },
      });
      rememberMeetingNotesEnabledForToken(res.token, res.meetingNotesEnabled);
      window.location.href = `/?access_token=${encodeURIComponent(res.token)}`;
    } catch (err) {
      setError(err instanceof Error ? err.message : '加入会议失败');
      setLoading(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md" aria-label="加入会议">
        <DialogHeader>
          <DialogTitle className="text-xl">加入会议</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <ErrorBanner message={error} />
          <TextField
            id="join-dlg-room"
            label="会议号"
            required
            inputMode="numeric"
            maxLength={9}
            value={roomId}
            onChange={(e) => setRoomId(e.target.value.replace(/\D/g, ''))}
            placeholder="输入 9 位会议号"
          />
          <TextField
            id="join-dlg-pwd"
            label="入会密码（如会议已设置）"
            type="text"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="可选"
          />
          <TextField
            id="join-dlg-hostkey"
            label="主持人密钥（以主持人身份进入）"
            type="text"
            value={hostKey}
            onChange={(e) => setHostKey(e.target.value)}
            placeholder="XXXX-XXXX-XXXX-XXXX（可选）"
          />
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              取消
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? '加入中…' : '加入会议'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default JoinMeetingDialog;
