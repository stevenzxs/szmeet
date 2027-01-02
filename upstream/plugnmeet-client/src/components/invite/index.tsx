import React, { useCallback, useEffect, useMemo, useState } from 'react';
import copy from 'copy-text-to-clipboard';
import { toast } from 'react-toastify';
import { useTranslation } from 'react-i18next';

import { useAppSelector } from '../../store';
import Modal from '../../helpers/ui/modal';
import { getSessionToken } from '../../portal/api';
import { buildMeetingLink } from '../../portal/scheduleUtils';
import { captureMeetingNotesEnabledFromResponse } from '../../helpers/meetingNotesEntry';

interface InviteDialogProps {
  show: boolean;
  onClose: () => void;
}

interface InviteInfo {
  title: string;
  hasPassword: boolean;
  isHost: boolean;
}

export function formatRoomIdDisplay(roomId: string): string {
  return roomId.replace(/(\d{3})(?=\d)/g, '$1 ').trim();
}

const InviteDialog: React.FC<InviteDialogProps> = ({ show, onClose }) => {
  const { t } = useTranslation();
  const roomId = useAppSelector((state) => state.session.currentRoom.roomId);
  const metaTitle = useAppSelector((state) => state.session.currentRoom.metadata?.roomTitle);
  const isRoomAdmin = useAppSelector((state) => !!state.session.currentUser?.metadata?.isAdmin);

  const [info, setInfo] = useState<InviteInfo>({
    title: metaTitle || '',
    hasPassword: false,
    isHost: isRoomAdmin,
  });

  useEffect(() => {
    const sessionToken = getSessionToken();
    if (!sessionToken || !roomId) return;
    let cancelled = false;
    fetch(`${window.location.origin}/api/v1/meetings/${encodeURIComponent(roomId)}/invite-info`, {
      headers: { Authorization: `Bearer ${sessionToken}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          captureMeetingNotesEnabledFromResponse(data);
        }
        if (!cancelled && data?.status) {
          setInfo({
            title: data.title || metaTitle || '',
            hasPassword: !!data.has_password,
            isHost: !!data.is_host || isRoomAdmin,
          });
        }
      })
      .catch(() => {
        // Keep room-metadata fallback when portal session is unavailable.
      });
    return () => {
      cancelled = true;
    };
  }, [roomId, metaTitle, isRoomAdmin]);

  const meetingLink = useMemo(() => buildMeetingLink(window.location.origin, roomId), [roomId]);

  // Host key is only ever stored in this browser's sessionStorage by the
  // scheduler/host; the server never returns plaintext keys from an API.
  const hostKey = useMemo(() => {
    if (!info.isHost || !roomId) return '';
    try {
      return window.sessionStorage.getItem(`pnm_host_key_${roomId}`) ?? '';
    } catch {
      return '';
    }
  }, [info.isHost, roomId]);

  const copyText = useCallback((text: string, message: string) => {
    copy(text);
    toast.success(message, { autoClose: 2000 });
  }, []);

  const fullInvitation = useMemo(() => {
    const lines = [
      t('productRoom.invite.inviteHeader', {
        title: info.title || t('productRoom.invite.defaultTitle'),
      }),
      `${t('productRoom.invite.roomId')}: ${roomId}`,
      `${t('productRoom.invite.meetingLink')}: ${meetingLink}`,
    ];
    if (info.hasPassword) {
      lines.push(t('productRoom.invite.passwordProtected'));
    }
    if (hostKey) {
      lines.push(`${t('productRoom.invite.hostKey')}: ${hostKey}`);
    }
    lines.push(t('productRoom.invite.inviteFooter'));
    return lines.join('\n');
  }, [t, info.title, info.hasPassword, roomId, meetingLink, hostKey]);

  return (
    <Modal show={show} onClose={onClose} title={t('productRoom.invite.title')} maxWidth="max-w-md">
      <div className="flex flex-col gap-3.5 py-1">
        <h4 className="text-sm font-semibold text-Gray-900 dark:text-white">
          {info.title || t('productRoom.invite.defaultTitle')}
        </h4>

        <div className="flex items-center justify-between rounded-xl border border-[#1478F0]/25 bg-[#F0F6FF] px-4 py-3 dark:border-[#3B8DFF]/30 dark:bg-[#1E2A3A]">
          <div className="flex items-baseline gap-2">
            <span className="text-xs text-Gray-600 dark:text-Gray-300">
              {t('productRoom.invite.roomId')}
            </span>
            <span className="font-mono text-2xl font-bold tracking-wider text-Gray-950 dark:text-white">
              {formatRoomIdDisplay(roomId)}
            </span>
          </div>
          <button
            type="button"
            onClick={() => copyText(roomId, t('productRoom.invite.copiedRoomId'))}
            className="rounded-lg border border-Gray-200 bg-white px-3 py-1.5 text-xs font-medium text-Gray-800 transition hover:bg-Gray-50 dark:border-Gray-700 dark:bg-dark-secondary dark:text-white dark:hover:bg-Gray-700"
          >
            {t('productRoom.invite.copy')}
          </button>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-Gray-200 px-4 py-3 dark:border-Gray-800">
          <span className="text-xs text-Gray-500 dark:text-Gray-400">
            {t('productRoom.invite.password')}
          </span>
          <span
            className={`text-sm font-semibold ${
              info.hasPassword
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-Gray-700 dark:text-Gray-300'
            }`}
          >
            {info.hasPassword
              ? t('productRoom.invite.passwordSet')
              : t('productRoom.invite.passwordUnset')}
          </span>
        </div>

        <div>
          <p className="mb-1.5 text-xs font-medium text-Gray-600 dark:text-Gray-300">
            {t('productRoom.invite.meetingLink')}
          </p>
          <div className="flex items-stretch gap-2">
            <div className="min-w-0 flex-1 break-all rounded-lg bg-Gray-100 px-3 py-2.5 font-mono text-xs leading-relaxed text-Gray-700 dark:bg-dark-secondary dark:text-Gray-200">
              {meetingLink}
            </div>
            <button
              type="button"
              onClick={() => copyText(meetingLink, t('productRoom.invite.copiedLink'))}
              className="shrink-0 rounded-lg border border-Gray-200 px-3 text-xs font-medium text-Gray-700 transition hover:bg-Gray-50 dark:border-Gray-700 dark:text-white dark:hover:bg-dark-secondary"
            >
              {t('productRoom.invite.copy')}
            </button>
          </div>
        </div>

        {hostKey && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-900/50 dark:bg-amber-950/20">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-amber-800 dark:text-amber-300">
                {t('productRoom.invite.hostKey')}
              </span>
              <button
                type="button"
                onClick={() => copyText(hostKey, t('productRoom.invite.copiedHostKey'))}
                className="text-xs font-medium text-amber-700 hover:underline dark:text-amber-300"
              >
                {t('productRoom.invite.copy')}
              </button>
            </div>
            <p className="mt-1 font-mono text-sm font-semibold tracking-widest text-amber-900 dark:text-amber-200">
              {hostKey}
            </p>
            <p className="mt-1 text-[11px] text-amber-700/80 dark:text-amber-400/80">
              {t('productRoom.invite.hostKeyHint')}
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={() => copyText(fullInvitation, t('productRoom.invite.copiedFull'))}
          className="mt-1 h-11 w-full rounded-xl bg-[#1478F0] text-sm font-semibold text-white shadow-sm transition hover:bg-[#0f68d4] dark:bg-[#3B8DFF] dark:hover:bg-[#2f7de8]"
        >
          {t('productRoom.invite.copyFull')}
        </button>
        <p className="text-center text-xs text-Gray-500 dark:text-Gray-400">
          {t('productRoom.invite.hint')}
        </p>

        <div className="mt-1 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-Gray-200 px-4 py-2 text-xs font-medium text-Gray-700 transition hover:bg-Gray-50 dark:border-Gray-700 dark:text-white dark:hover:bg-dark-secondary"
          >
            {t('productRoom.invite.close')}
          </button>
        </div>
      </div>
    </Modal>
  );
};

export default InviteDialog;
