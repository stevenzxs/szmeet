// @vitest-environment jsdom

import { create, toBinary } from '@bufbuild/protobuf';
import { createInstance } from 'i18next';
import { InsightsGetSupportedLanguagesResSchema, UserMetadataSchema } from 'plugnmeet-protocol-js';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { Provider, type ProviderProps } from 'react-redux';
import { expect, it, vi } from 'vitest';

import messages from '../../../assets/locales/zh-CN/translation.json';
import { store } from '../../../store';
import { addCurrentUser } from '../../../store/slices/sessionSlice';
import { updateDisplaySpeechSettingsModal } from '../../../store/slices/bottomIconsActivitySlice';
import Footer from '..';

vi.hoisted(() => {
  vi.stubGlobal('IS_PRODUCTION', true);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

vi.mock('../../../helpers/i18n', () => ({ default: createInstance() }));
// The media toolbar is outside this flow and requires a live LiveKit room.
vi.mock('../icons/webcam', () => ({ default: () => null }));
vi.mock('../icons/microphone', () => ({ default: () => null }));
vi.mock('../icons/screenshare', () => ({ default: () => null }));
vi.mock('../icons/hooks/useScreenshare', () => ({ default: () => ({}) }));
vi.mock('../../../helpers/api/plugNmeetAPI', () => ({
  default: async () =>
    toBinary(
      InsightsGetSupportedLanguagesResSchema,
      create(InsightsGetSupportedLanguagesResSchema, { status: true }),
    ),
}));

it('opens one transcription and translation dialog with both footer menu triggers mounted', async () => {
  const i18n = createInstance();
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: messages } } });
  store.dispatch(
    addCurrentUser({
      sid: 'admin',
      userId: 'admin',
      name: 'Admin',
      metadata: create(UserMetadataSchema, { isAdmin: true }),
    }),
  );

  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const dialogs = () => document.querySelectorAll('.speechServicesModal');
  const click = (element: HTMLElement) => act(async () => element.click());
  const waitFor = (assertion: () => void) => act(async () => vi.waitFor(assertion));

  try {
    await act(async () =>
      root.render(
        createElement(
          Provider,
          { store } as ProviderProps,
          createElement(I18nextProvider, { i18n }, createElement(Footer)),
        ),
      ),
    );
    expect(
      container.querySelectorAll('.footer-main-menu button[aria-haspopup="menu"]'),
    ).toHaveLength(2);
    expect(dialogs()).toHaveLength(0);

    await act(async () => store.dispatch(updateDisplaySpeechSettingsModal(true)));
    expect(dialogs()).toHaveLength(1);
    const dialog = dialogs()[0];
    const toggle = dialog.querySelector<HTMLButtonElement>('[role="switch"]')!;
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(dialog.querySelector('#speech-lang')).toBeNull();

    await click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(dialog.querySelectorAll('#speech-lang')).toHaveLength(1);
    await click(toggle);
    expect(dialog.querySelector('#speech-lang')).toBeNull();

    await click(dialog.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!);
    await waitFor(() => expect(dialogs()).toHaveLength(0));
    expect(store.getState().bottomIconsActivity.showSpeechSettingsModal).toBe(false);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
