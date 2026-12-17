import { describe, expect, it } from 'vitest';
import reducer, { closeActiveSidePanel, setActiveSidePanel } from '../bottomIconsActivitySlice';

describe('setActiveSidePanel close behavior', () => {
  it('closes the right panel without closing left chat', () => {
    const state = reducer(undefined, setActiveSidePanel(null));

    const withChat = {
      ...state,
      activeSidePanel: 'MINUTES' as const,
      activeLeftPanel: 'CHAT' as const,
    };
    const closed = reducer(withChat, closeActiveSidePanel());

    expect(closed.activeSidePanel).toBeNull();
    expect(closed.activeLeftPanel).toBe('CHAT');
  });

  it('preserves legacy null-selection behavior for callers closing all panels', () => {
    const state = reducer(undefined, setActiveSidePanel(null));
    const withChat = { ...state, activeLeftPanel: 'CHAT' as const };
    const closed = reducer(withChat, setActiveSidePanel(null));

    expect(closed.activeSidePanel).toBeNull();
    expect(closed.activeLeftPanel).toBeNull();
  });
});
