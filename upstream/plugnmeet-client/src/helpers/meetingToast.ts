import { toast, type ToastOptions } from 'react-toastify';

export const MEETING_NOTES_DISABLED_MESSAGE = '会议纪要已关闭，请联系管理员';
export const SCREENSHARE_UNSUPPORTED_MESSAGE = '当前设备暂不支持共享屏幕，请使用电脑端';

export const meetingToastOptions: ToastOptions = {
  position: 'top-center',
  autoClose: 3000,
};

export function showMeetingToast(message: string) {
  return toast(message, meetingToastOptions);
}

export function showMeetingNotesDisabledToast() {
  return showMeetingToast(MEETING_NOTES_DISABLED_MESSAGE);
}

export function showScreenshareUnsupportedToast() {
  return showMeetingToast(SCREENSHARE_UNSUPPORTED_MESSAGE);
}
