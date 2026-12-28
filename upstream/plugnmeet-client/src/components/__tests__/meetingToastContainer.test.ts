import { configureStore } from '@reduxjs/toolkit';
import { createInstance } from 'i18next';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import { Provider, type ProviderProps } from 'react-redux';
import type { ToastContainerProps } from 'react-toastify';
import { expect, it, vi } from 'vitest';

import MeetingToastContainer from '../meetingToastContainer';
import bottomIconsActivity, {
  setActiveSidePanel,
  toggleMinutesPanel,
} from '../../store/slices/bottomIconsActivitySlice';

// Use React Redux with the test store, without loading the browser-only app store.
vi.mock('../../store', async () => ({
  useAppSelector: (await import('react-redux')).useSelector,
}));

// Render Toastify's placement props without a DOM or the library's toast queue.
vi.mock('react-toastify', () => ({
  ToastContainer: ({ className, rtl, position = 'top-right' }: ToastContainerProps) =>
    createElement('div', { className, 'data-rtl': rtl, 'data-position': position }),
}));

it.each([
  { language: 'en', rtl: false },
  { language: 'ar', rtl: true },
])(
  'avoids docked panels and restores default placement in $language',
  async ({ language, rtl }) => {
    const store = configureStore({ reducer: { bottomIconsActivity } });
    const i18n = createInstance();
    await i18n.init({ lng: language, fallbackLng: false, resources: {} });

    const renderToast = () =>
      renderToStaticMarkup(
        createElement(
          Provider,
          { store } as ProviderProps,
          createElement(I18nextProvider, { i18n }, createElement(MeetingToastContainer)),
        ),
      );

    store.dispatch(setActiveSidePanel(null));
    const defaultPlacement = renderToast();
    expect(defaultPlacement).toContain('data-position="top-right"');
    expect(defaultPlacement).toContain(`data-rtl="${rtl}"`);
    expect(defaultPlacement).not.toContain('meeting-toast-with-side-panel');

    store.dispatch(toggleMinutesPanel());
    expect(renderToast()).toContain('meeting-toast-with-side-panel');

    store.dispatch(setActiveSidePanel('POLLS'));
    expect(renderToast()).toContain('meeting-toast-with-side-panel');

    store.dispatch(setActiveSidePanel(null));
    expect(renderToast()).toContain('meeting-toast-with-side-panel');

    store.dispatch(toggleMinutesPanel());
    expect(renderToast()).toBe(defaultPlacement);
  },
);
