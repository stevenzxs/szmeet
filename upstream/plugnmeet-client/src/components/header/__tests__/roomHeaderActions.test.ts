// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import DarkThemeSwitcher from '../darkThemeSwitcher';
import RoomNumber from '../roomNumber';
import { TooltipProvider } from '../../ui/tooltip';

const { copy, success, dispatch } = vi.hoisted(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  return { copy: vi.fn(() => true), success: vi.fn(), dispatch: vi.fn() };
});

vi.mock('copy-text-to-clipboard', () => ({ default: copy }));
vi.mock('react-toastify', () => ({ toast: { success } }));
vi.mock('../../../helpers/utils', () => ({ getConfigValue: () => false }));
vi.mock('../../../store', () => ({
  useAppSelector: (selector: (state: unknown) => unknown) =>
    selector({ roomSettings: { theme: 'light' } }),
  useAppDispatch: () => dispatch,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, text?: string) => text ?? key }),
}));

it('copies the exact room ID from the formatted header badge', () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    act(() =>
      root.render(
        React.createElement(
          TooltipProvider,
          null,
          React.createElement(RoomNumber, { roomId: '030504034' }),
        ),
      ),
    );
    expect(container.textContent).toContain('030 504 034');
    const button = container.querySelector<HTMLButtonElement>('button[aria-label="复制会议号"]');
    expect(button).not.toBeNull();
    act(() => button?.click());
    expect(copy).toHaveBeenCalledWith('030504034');
    expect(success).toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
  }
});

it('keeps the theme toggle named, icon-only and operable', () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    act(() => root.render(React.createElement(DarkThemeSwitcher)));
    const button = container.querySelector<HTMLButtonElement>('button');
    expect(button?.textContent).toBe('');
    expect(button?.getAttribute('aria-label')).toBe('切换为深色主题');
    expect(button?.getAttribute('title')).toBe('切换为深色主题');
    expect(button?.querySelector('svg')).not.toBeNull();
    act(() => button?.click());
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ payload: 'dark' }));
  } finally {
    act(() => root.unmount());
  }
});
