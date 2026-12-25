import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

/*
 * UI-20261225-02 (TC-MU-003): the 「更多选择」 three-dot icon must be
 * horizontally centered over its label. Root cause: MenusIcon's root node
 * carried the generic `menu` class, so the ToolbarButton children-branch
 * rule `[&_.menu]:!absolute [&_.menu]:-top-1.5 [&_.menu]:-right-3.5`
 * (needed by the mic/webcam device menus) pushed the whole menu root 16px
 * to the right. Fix: drop the `menu` class from the MenusIcon root and keep
 * its exclusive `footer-main-menu` class; the global `[&_.menu]` rule must
 * stay untouched for the device menus.
 *
 * The component graph touches browser globals (window.plugNmeetConfig) at
 * module load, so we install minimal stubs before importing it.
 */

(globalThis as Record<string, unknown>).window ??= globalThis;
(globalThis as Record<string, unknown>).plugNmeetConfig ??= {};
(globalThis as Record<string, unknown>).addEventListener ??= () => {};
(globalThis as Record<string, unknown>).removeEventListener ??= () => {};

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('../../../../store', () => ({
  store: {
    getState: () => ({}),
  },
  useAppSelector: () => false,
  useAppDispatch: () => vi.fn(),
}));

// Several modules in the MenusIcon graph (waiting-room, external-media-player,
// rtmpModal) import helpers/utils, which boots the real i18next with browser
// plugins at module load — stub it.
vi.mock('../../../../helpers/i18n', () => ({
  default: { t: (key: string) => key },
}));

// The menu panels themselves need a live NATS connection to render; they are
// not what this test targets, so stub them out.
vi.mock('../menus/iconsInMenu', () => ({ default: () => null }));
vi.mock('../menus/adminMenus', () => ({ default: () => null }));

const { default: MenusIcon } = await import('../menus');

const renderMenus = (isAdmin = false): string =>
  renderToStaticMarkup(React.createElement(MenusIcon, { isAdmin }));

describe('MenusIcon root class (UI-20261225-02)', () => {
  it('keeps footer-main-menu but no longer carries the generic menu class', () => {
    const html = renderMenus();

    const rootMatch = html.match(/<div class="([^"]*)"[^>]*>/);
    expect(rootMatch).not.toBeNull();
    const classTokens = (rootMatch?.[1] ?? '').split(/\s+/);
    expect(classTokens).toContain('footer-main-menu');
    expect(classTokens).not.toContain('menu');
  });

  it('still renders the three-dot menu button with its accessible name', () => {
    const html = renderMenus();

    expect(html).toContain('footer.icons.menu');
    expect(html).toContain('<button');
  });

  it('keeps the global [&_.menu] toolbar rule intact for device menus', () => {
    const toolbarButtonSource = readFileSync(
      new URL('../../toolbarButton.tsx', import.meta.url),
      'utf8',
    );
    expect(toolbarButtonSource).toContain('[&_.menu]:!absolute');
    expect(toolbarButtonSource).toContain('[&_.menu]:-right-3.5');
  });

  it('mic and webcam device menus keep their menu root class', () => {
    for (const mod of ['mic-menu/index.tsx', 'webcam-menu/index.tsx']) {
      const source = readFileSync(new URL(`../${mod}`, import.meta.url), 'utf8');
      expect(source).toContain('className="menu relative"');
    }
  });
});
