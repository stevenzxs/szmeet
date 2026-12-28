import { describe, expect, it } from 'vitest';
import reducer, {
  setActiveSidePanel,
  toggleMinutesPanel,
  updateIsActiveScreenshare,
  updateIsActiveWhiteboard,
  updateShowRtmpModal,
} from '../bottomIconsActivitySlice';

describe('setActiveSidePanel close behavior', () => {
  it('toggles minutes independently without changing polls or left chat', () => {
    const withPolls = reducer(undefined, setActiveSidePanel('POLLS'));
    const withChat = reducer(withPolls, setActiveSidePanel('CHAT'));
    const opened = reducer(withChat, toggleMinutesPanel());
    expect(opened).toMatchObject({
      minutesOpen: true,
      activeSidePanel: 'POLLS',
      activeLeftPanel: 'CHAT',
    });

    const closed = reducer(opened, toggleMinutesPanel());
    expect(closed).toMatchObject({
      minutesOpen: false,
      activeSidePanel: 'POLLS',
      activeLeftPanel: 'CHAT',
    });
  });

  it.each([
    setActiveSidePanel('PARTICIPANTS'),
    setActiveSidePanel('POLLS'),
    setActiveSidePanel('BREAKOUT_ROOMS'),
    setActiveSidePanel(null),
    updateIsActiveScreenshare(true),
    updateIsActiveWhiteboard(true),
    updateShowRtmpModal(true),
  ])('preserves either minutes state through $type ($payload)', (action) => {
    const closed = reducer(undefined, setActiveSidePanel(null));
    const opened = reducer(closed, toggleMinutesPanel());
    expect(reducer(closed, action)).toMatchObject({ minutesOpen: false });
    expect(reducer(opened, action)).toMatchObject({ minutesOpen: true });
  });

  it('preserves legacy null-selection behavior for callers closing all panels', () => {
    const state = reducer(undefined, setActiveSidePanel(null));
    const withChat = { ...state, activeLeftPanel: 'CHAT' as const };
    const closed = reducer(withChat, setActiveSidePanel(null));

    expect(closed.activeSidePanel).toBeNull();
    expect(closed.activeLeftPanel).toBeNull();
  });
});
