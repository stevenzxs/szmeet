// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { dispatch, toast, state } = vi.hoisted(() => ({
  dispatch: vi.fn(),
  toast: vi.fn(),
  state: {
    session: {
      currentRoom: { metadata: { meetingNotesEnabled: false } as Record<string, unknown> },
    },
    bottomIconsActivity: { minutesOpen: false },
  },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../../../../store', () => ({
  useAppDispatch: () => dispatch,
  useAppSelector: (selector: (value: typeof state) => unknown) => selector(state),
}));
vi.mock('../../../../helpers/meetingToast', () => ({
  showMeetingNotesDisabledToast: toast,
}));

import MeetingMinutesButton from '../meetingMinutes';

let container: HTMLDivElement;
let root: Root;

function clickButton() {
  const button = container.querySelector<HTMLButtonElement>('button')!;
  act(() => button.click());
}

beforeEach(() => {
  vi.hoisted(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  });
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  dispatch.mockReset();
  toast.mockReset();
  state.session.currentRoom.metadata = { meetingNotesEnabled: false };
  state.bottomIconsActivity.minutesOpen = false;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('MeetingMinutesButton notes-disabled behavior (UI-20261231-02 / 32)', () => {
  it('shows the toast and never toggles/open the panel or requests minutes when disabled', () => {
    act(() => root.render(React.createElement(MeetingMinutesButton)));
    clickButton();
    expect(toast).toHaveBeenCalledOnce();
    expect(dispatch).not.toHaveBeenCalled();
    expect(state.bottomIconsActivity.minutesOpen).toBe(false);
  });

  it('closes an already-open panel when disabled instead of leaving it open', () => {
    state.bottomIconsActivity.minutesOpen = true;
    act(() => root.render(React.createElement(MeetingMinutesButton)));
    clickButton();
    expect(toast).toHaveBeenCalledOnce();
    expect(dispatch).toHaveBeenCalledWith({ type: 'bottomIconsActivity/setMinutesPanelOpen', payload: false });
  });

  it('keeps the existing toggle behavior when meeting notes are enabled', () => {
    state.session.currentRoom.metadata = { meetingNotesEnabled: true };
    act(() => root.render(React.createElement(MeetingMinutesButton)));
    clickButton();
    expect(dispatch).toHaveBeenCalledWith({ type: 'bottomIconsActivity/toggleMinutesPanel', payload: undefined });
    expect(toast).not.toHaveBeenCalled();
  });
});
