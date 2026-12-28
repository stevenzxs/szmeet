import React from 'react';
import { Moon, Sun } from '@ricons/tabler';

import { useAppDispatch, useAppSelector } from '../../store';
import { updateTheme } from '../../store/slices/roomSettingsSlice';
import { getConfigValue } from '../../helpers/utils';

const DarkThemeSwitcher = () => {
  const theme = useAppSelector((state) => state.roomSettings.theme);
  const dispatch = useAppDispatch();

  const disableDarkMode = getConfigValue<boolean>('disableDarkMode', false, '');
  if (disableDarkMode) {
    if (theme !== 'light') updateTheme('light');
    return null;
  }

  const isDark = theme === 'dark';
  const themeLabel = isDark ? '切换为浅色主题' : '切换为深色主题';
  const toggleDarkMode = () => {
    dispatch(updateTheme(isDark ? 'light' : 'dark'));
  };

  return (
    <button
      type="button"
      onClick={toggleDarkMode}
      className="inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 text-xs whitespace-nowrap text-suite-muted transition-colors hover:bg-suite-subtle hover:text-suite-text focus-ring dark:text-suite-muted-dark dark:hover:bg-suite-subtle-dark dark:hover:text-suite-text-dark"
      aria-label={themeLabel}
      title={themeLabel}
    >
      {isDark ? (
        <Sun width={16} height={16} aria-hidden="true" />
      ) : (
        <Moon width={16} height={16} aria-hidden="true" />
      )}
    </button>
  );
};

export default DarkThemeSwitcher;
