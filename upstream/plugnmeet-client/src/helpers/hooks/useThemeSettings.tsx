import { useEffect } from 'react';

import { useAppDispatch, useAppSelector } from '../../store';
import { updateTheme } from '../../store/slices/roomSettingsSlice';
import { getConfigValue } from '../utils';
import { getPortalTheme, PORTAL_THEME_EVENT, PORTAL_THEME_KEY } from '../../portal/theme';

const useThemeSettings = () => {
  const theme = useAppSelector((state) => state.roomSettings.theme);
  const dispatch = useAppDispatch();

  useEffect(() => {
    const disableDarkMode = getConfigValue<boolean>('disableDarkMode', false, '');
    if (disableDarkMode) {
      dispatch(updateTheme('light'));
      return;
    }

    // Share the portal's persisted theme preference so portal and meeting room match.
    dispatch(updateTheme(getPortalTheme()));

    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const changeTheme = (event: MediaQueryListEvent) => {
      if (!window.localStorage.getItem(PORTAL_THEME_KEY)) {
        dispatch(updateTheme(event.matches ? 'dark' : 'light'));
      }
    };
    const syncExternal = () => {
      dispatch(updateTheme(getPortalTheme()));
    };

    media?.addEventListener('change', changeTheme);
    window.addEventListener('storage', syncExternal);
    window.addEventListener(PORTAL_THEME_EVENT, syncExternal);
    return () => {
      media?.removeEventListener('change', changeTheme);
      window.removeEventListener('storage', syncExternal);
      window.removeEventListener(PORTAL_THEME_EVENT, syncExternal);
    };
  }, [dispatch]);

  useEffect(() => {
    const isDark = theme === 'dark';
    document.body?.classList.toggle('dark', isDark);
    document.documentElement.classList.toggle('dark', isDark);
    try {
      window.localStorage.setItem(PORTAL_THEME_KEY, theme);
    } catch {
      // Ignore storage restrictions.
    }
  }, [theme]);
};

export default useThemeSettings;
