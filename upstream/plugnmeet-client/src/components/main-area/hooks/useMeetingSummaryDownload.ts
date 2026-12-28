import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { store, useAppSelector } from '../../../store';
import { MeetingSummaryError, requestMeetingSummary } from '../../../helpers/api/minutesAPI';
import { hasTranscriptWord } from '../../../helpers/transcriptText';
import { triggerMinutesDownload } from '../../../portal/minutesDownload';

/**
 * A 429 means another summary request is already running server-side. Keep the
 * action locked while it is expected to finish, then allow a manual retry.
 */
export const REMOTE_SUMMARY_LOCK_MS = 5_000;

export function getMeetingSummaryErrorMessage(
  t: (key: string, fallback: string) => string,
  status?: number,
  code?: string,
): string {
  if (status === 409 || code === 'no_transcript') {
    return t('productRoom.minutes.downloadNoTranscript', '暂无语音转写，无法生成会议总结');
  }
  if (status === 401 || status === 403) {
    return t('productRoom.minutes.downloadForbidden', '当前会话无法下载会议纪要，请检查连接和权限');
  }
  if (status === 422) {
    return t('productRoom.minutes.downloadTooLarge', '转写内容超出可生成会议总结的长度');
  }
  return t('productRoom.minutes.downloadFailed', '会议总结生成失败，请重试');
}

export function useMeetingSummaryDownload() {
  const { t } = useTranslation();
  const roomSid = useAppSelector((state) => state.session.currentRoom.sid);
  const active = useRef<AbortController | null>(null);
  const lockTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRoomSid = useRef(roomSid);
  const [pending, setPending] = useState(false);
  const [remoteLocked, setRemoteLocked] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    return () => {
      active.current?.abort();
      active.current = null;
      if (lockTimer.current !== null) {
        clearTimeout(lockTimer.current);
        lockTimer.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (lastRoomSid.current === roomSid) return;
    lastRoomSid.current = roomSid;
    active.current?.abort();
    active.current = null;
    if (lockTimer.current !== null) {
      clearTimeout(lockTimer.current);
      lockTimer.current = null;
    }
    setPending(false);
    setRemoteLocked(false);
    setError('');
  }, [roomSid]);

  const download = async () => {
    // Only the meeting host / room admin can trigger the download. The summary
    // endpoint enforces the same permission; this guard keeps other attendees
    // from issuing any request or local no-transcript precheck.
    if (store.getState().session.currentUser?.metadata?.isAdmin !== true) return;
    if (active.current || remoteLocked) return;
    // If the current minutes timeline proves there is no transcript/summary content
    // yet, do not issue the POST; the server 409 handling remains the race fallback.
    const hasAvailableContent = store
      .getState()
      .minutesPanel.items.some((item) =>
        item.kind === 'summary'
          ? hasTranscriptWord(item.text)
          : hasTranscriptWord(`${item.completedText}${item.partialText}`),
      );
    if (!hasAvailableContent) {
      setError(t('productRoom.minutes.downloadNoTranscript', '暂无语音转写，无法生成会议总结'));
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setError('');
    try {
      const { filename, content } = await requestMeetingSummary(controller.signal);
      if (controller.signal.aborted || store.getState().session.currentRoom.sid !== roomSid) {
        return;
      }
      triggerMinutesDownload(content, filename);
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err instanceof MeetingSummaryError) {
        if (err.status === 429 || err.code === 'summary_in_progress') {
          setRemoteLocked(true);
          lockTimer.current = setTimeout(() => {
            lockTimer.current = null;
            setRemoteLocked(false);
            setError(t('productRoom.minutes.downloadInProgress', '会议总结正在生成中，请稍后重试'));
          }, REMOTE_SUMMARY_LOCK_MS);
        } else {
          setError(getMeetingSummaryErrorMessage(t, err.status, err.code));
        }
      } else {
        setError(t('productRoom.minutes.downloadFailed', '会议总结生成失败，请重试'));
      }
    } finally {
      if (active.current === controller) {
        active.current = null;
        setPending(false);
      }
    }
  };

  return { download, pending: pending || remoteLocked, error };
}
