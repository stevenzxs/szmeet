import { beforeEach, describe, expect, it, vi } from 'vitest';

const { toastMock } = vi.hoisted(() => ({ toastMock: vi.fn() }));
vi.mock('react-toastify', () => ({ toast: toastMock }));

import {
  MEETING_NOTES_DISABLED_MESSAGE,
  SCREENSHARE_UNSUPPORTED_MESSAGE,
  showMeetingNotesDisabledToast,
  showScreenshareUnsupportedToast,
} from '../meetingToast';

describe('meeting top-center toasts', () => {
  beforeEach(() => toastMock.mockReset());

  it('shows the exact disabled-notes copy top-center for about 3 seconds', () => {
    showMeetingNotesDisabledToast();
    expect(toastMock).toHaveBeenCalledWith(MEETING_NOTES_DISABLED_MESSAGE, {
      position: 'top-center',
      autoClose: 3000,
    });
    expect(MEETING_NOTES_DISABLED_MESSAGE).toBe('会议纪要已关闭，请联系管理员');
  });

  it('shows the exact unsupported-screenshare copy top-center for about 3 seconds', () => {
    showScreenshareUnsupportedToast();
    expect(toastMock).toHaveBeenCalledWith(SCREENSHARE_UNSUPPORTED_MESSAGE, {
      position: 'top-center',
      autoClose: 3000,
    });
    expect(SCREENSHARE_UNSUPPORTED_MESSAGE).toBe('当前设备暂不支持共享屏幕，请使用电脑端');
  });
});
