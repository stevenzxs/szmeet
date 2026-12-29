import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * UI-20261225-02 (TC-MU-002): the right-hand polls panel must use a
 * three-section vertical flex layout so the 「创建新投票」 button is never
 * pushed below the visible area by a too-tall list:
 *   - outer .inner-wrapper: `flex h-full flex-col`
 *   - header row (.top): `shrink-0`
 *   - list (.polls-list-wrapper): `min-h-0 flex-1 overflow-y-auto` (scrolls
 *     instead of overflowing; no viewport-height hacks)
 *   - footer (.button-wrap): `shrink-0`, pinned to the panel bottom in the
 *     normal document flow (the create-vote Modal is portal-rendered by
 *     headlessui, so it does not participate in this flow).
 *
 * The component graph touches browser globals (window.plugNmeetConfig) at
 * module load, so we install minimal stubs before importing it.
 */

(globalThis as Record<string, unknown>).window ??= globalThis;
(globalThis as Record<string, unknown>).plugNmeetConfig ??= {};
(globalThis as Record<string, unknown>).addEventListener ??= () => {};
(globalThis as Record<string, unknown>).removeEventListener ??= () => {};

const mockEnv = {
  state: {
    session: {
      currentUser: {
        userId: 'user-1',
        name: 'Admin',
        metadata: { isAdmin: true },
      },
    },
  },
};

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('../../../store', () => ({
  store: {
    getState: () => mockEnv.state,
  },
  useAppDispatch: () => vi.fn(),
}));

vi.mock('../../../store/services/pollsApi', () => ({
  useGetPollListsQuery: () => ({
    currentData: { polls: [] },
    isFetching: false,
  }),
}));

// helpers/utils (pulled in via polls/utils) imports the real i18n module,
// which boots i18next with browser plugins at module load — stub it.
vi.mock('../../../helpers/i18n', () => ({
  default: { t: (key: string) => key },
}));

const { default: PollsComponent } = await import('../index');

const renderPolls = (): string => renderToStaticMarkup(React.createElement(PollsComponent));

describe('PollsComponent three-section flex layout (UI-20261225-02)', () => {
  beforeEach(() => {
    mockEnv.state.session.currentUser.metadata = { isAdmin: true };
  });

  it('outer panel keeps h-full and .inner-wrapper becomes a full-height flex column', () => {
    const html = renderPolls();

    expect(html).toContain('side-panel-bg-color relative z-10 w-full');
    expect(html).toContain('h-full');
    expect(html).toContain('inner-wrapper relative z-20 flex h-full w-full flex-col');
  });

  it('header row is non-shrinking', () => {
    const html = renderPolls();

    expect(html).toContain(
      'top flex items-center h-10 3xl:h-14 px-3 3xl:px-5 border-b border-Gray-200 dark:border-Gray-800 shrink-0',
    );
  });

  it('polls list is the single elastic scrolling region without viewport-height hacks', () => {
    const html = renderPolls();

    expect(html).toContain(
      'polls-list-wrapper relative min-h-0 flex-1 overflow-y-auto scrollBar px-3 3xl:px-5 pt-2 xl:pt-3',
    );
    expect(html).not.toContain('100vh-');
    expect(html).not.toContain('h-[204px]');
  });

  it('create-button footer cannot shrink and stays in the flow bottom for admins', () => {
    const html = renderPolls();

    expect(html).toContain(
      'button-wrap px-3 3xl:px-5 py-2 md:py-4 border-t border-Gray-200 dark:border-Gray-800 shrink-0',
    );
    expect(html).toContain('polls.create');
  });

  it('non-admins get no create-button footer at all', () => {
    mockEnv.state.session.currentUser.metadata = { isAdmin: false };
    const html = renderPolls();

    expect(html).not.toContain('button-wrap');
  });
});
