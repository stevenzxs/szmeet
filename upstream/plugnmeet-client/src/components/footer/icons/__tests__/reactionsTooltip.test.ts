import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ReactionsIcon from '../reactions';
import type { ReactionsSurface } from '../reactionSurface';

const mockEnv = {
  state: {
    session: {
      userDeviceType: 'desktop',
      currentUser: {
        userId: 'user-1',
        name: 'Tester',
        metadata: {} as { lockSettings?: { lockReactions?: boolean } },
      },
      currentRoom: {
        metadata: {
          roomFeatures: {
            allowReactions: true,
            allowRaiseHand: true,
          },
        },
      },
    },
    bottomIconsActivity: {
      isActiveRaisehand: false,
    },
  },
};

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('../../../../store', () => ({
  store: {
    getState: () => mockEnv.state,
  },
  useAppDispatch: () => vi.fn(),
  useAppSelector: (selector: (state: unknown) => unknown) => selector(mockEnv.state),
}));

vi.mock('../../../../helpers/nats', () => ({
  getNatsConn: () => ({
    userName: 'Tester',
    sendDataMessage: vi.fn(),
    sendAnalyticsData: vi.fn(),
    sendMessageToSystemWorker: vi.fn(),
  }),
}));

const renderReactions = (surface?: ReactionsSurface): string =>
  renderToStaticMarkup(
    surface === undefined
      ? React.createElement(ReactionsIcon)
      : React.createElement(ReactionsIcon, { surface }),
  );

describe('ReactionsIcon tooltip visibility per surface', () => {
  beforeEach(() => {
    mockEnv.state.session.userDeviceType = 'desktop';
    mockEnv.state.session.currentUser.metadata = {};
    mockEnv.state.session.currentRoom.metadata.roomFeatures = {
      allowReactions: true,
      allowRaiseHand: true,
    };
    mockEnv.state.bottomIconsActivity.isActiveRaisehand = false;
  });

  it('renders no tooltip element or hover trigger for reactions and raise-hand on header', () => {
    const html = renderReactions('header');

    // No CSS tooltip trigger class and no tooltip span anywhere in header reactions/raise-hand
    expect(html).not.toContain('has-tooltip');
    expect(html).not.toContain('tooltip');
    expect(html).not.toContain('>footer.icons.reactions</span>');
    expect(html).not.toContain('>footer.icons.raise-hand</span>');

    // Icons, buttons and accessible names remain intact
    expect(html).toContain('aria-label="footer.icons.reactions"');
    expect(html).toContain('aria-label="footer.icons.raise-hand"');
    expect(html).toContain('<svg');
  });

  it('still renders no tooltip on header raise-hand when reactions are locked and lower-hand label when active', () => {
    mockEnv.state.session.currentUser.metadata = { lockSettings: { lockReactions: true } };
    mockEnv.state.bottomIconsActivity.isActiveRaisehand = true;

    const html = renderReactions('header');
    expect(html).not.toContain('has-tooltip');
    expect(html).not.toContain('tooltip');
    expect(html).toContain('aria-label="footer.icons.lower-hand"');
  });

  it('keeps header reactions popover trigger and raise-hand button markup unchanged', () => {
    const html = renderReactions('header');

    // Popover trigger button still present and interactive (collapsed by default)
    expect(html).toMatch(
      /<button[^>]*aria-label="footer\.icons\.reactions"[^>]*aria-expanded="false"/,
    );
    // Standalone raise-hand button keeps its size/border/scope classes
    expect(html).toContain('raise-hand relative footer-icon cursor-pointer');
    expect(html).toContain('!h-8 !w-8 !min-w-8 !rounded-[10px] !border-0 !p-0');
  });

  it('keeps reaction and raise-hand click handlers wired in source', () => {
    const source = readFileSync(new URL('../reactions.tsx', import.meta.url), 'utf8');
    expect(source).toContain('onClick={toggleRaiseHand}');
    expect(source).toContain('onClick={() => sendReaction(emoji)}');
    expect(source).toContain('NatsMsgClientToServerEvents.REQ_RAISE_HAND');
    expect(source).toContain('NatsMsgClientToServerEvents.REQ_LOWER_HAND');
    expect(source).toContain('conn.sendMessageToSystemWorker(data)');
    expect(source).toContain('conn.sendDataMessage(DataMsgBodyType.REACTION, JSON.stringify(msg))');
  });

  it('keeps desktop footer tooltips for reactions and raise-hand unchanged', () => {
    for (const surface of ['footer', undefined] as const) {
      const html = renderReactions(surface);
      expect(html).toContain('has-tooltip');
      expect(html).toContain('<span class="tooltip">footer.icons.reactions</span>');
      expect(html).toContain('<span class="tooltip">footer.icons.raise-hand</span>');
      expect(html).not.toContain('tooltip-header');
    }
  });

  it('keeps footer lower-hand tooltip text when hand is raised', () => {
    mockEnv.state.bottomIconsActivity.isActiveRaisehand = true;
    const html = renderReactions('footer');
    expect(html).toContain('aria-label="footer.icons.lower-hand"');
    expect(html).toContain('<span class="tooltip">footer.icons.lower-hand</span>');
  });

  it('keeps non-desktop footer behavior (tooltip span present, no hover trigger class)', () => {
    mockEnv.state.session.userDeviceType = 'mobile';
    const html = renderReactions('footer');
    expect(html).not.toContain('has-tooltip');
    expect(html).toContain('<span class="tooltip">footer.icons.reactions</span>');
    expect(html).toContain('<span class="tooltip">footer.icons.raise-hand</span>');
  });

  it('header topbar still mounts ReactionsIcon on header surface alongside other controls', () => {
    const headerSource = readFileSync(
      new URL('../../../header/index.tsx', import.meta.url),
      'utf8',
    );
    expect(headerSource).toContain('<ReactionsIcon surface="header" />');
    for (const control of [
      '<DarkThemeSwitcher />',
      '<RecordingIcon tooltipPlacement="bottom" />',
      '<UserNotifications />',
    ]) {
      expect(headerSource).toContain(control);
    }
  });
});
