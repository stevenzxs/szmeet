// @vitest-environment jsdom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Provider } from 'react-redux';
import type { ProviderProps } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { create } from '@bufbuild/protobuf';
import { RoomMetadataSchema } from 'plugnmeet-protocol-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { storeRef, mockUpdateRoomTitle, toastSuccess } = vi.hoisted(() => ({
  storeRef: { current: null as ReturnType<typeof configureStore> | null },
  mockUpdateRoomTitle: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock('../../../store', async () => {
  const { useSelector, useDispatch } = await import('react-redux');
  return {
    useAppSelector: useSelector,
    useAppDispatch: useDispatch,
    store: {
      getState: () => storeRef.current!.getState(),
      dispatch: (action: unknown) => storeRef.current!.dispatch(action as never),
    },
  };
});

vi.mock('../../../helpers/api/roomTitleAPI', () => ({
  updateRoomTitle: mockUpdateRoomTitle,
}));

vi.mock('react-toastify', () => ({
  toast: { success: toastSuccess },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../menus', () => ({ default: () => null }));
vi.mock('../room-settings', () => ({ default: () => null }));
vi.mock('../keyboardShortcuts', () => ({ default: () => null }));
vi.mock('../../export-hub', () => ({ default: () => null }));
vi.mock('../volumeControl', () => ({ default: () => null }));
vi.mock('../durationView', () => ({ default: () => null }));
vi.mock('../darkThemeSwitcher', () => ({ default: () => null }));
vi.mock('../roomNumber', () => ({ default: () => null }));
vi.mock('../headerLogo', () => ({ default: () => null }));
vi.mock('../../footer/icons/reactions', () => ({ default: () => null }));
vi.mock('../../footer/icons/recording', () => ({ default: () => null }));
vi.mock('../../../helpers/nats', () => ({
  getNatsConn: () => ({ endSession: vi.fn() }),
}));
vi.mock('../../../assets/Icons/HeaderMenuIcon', () => ({ HeaderMenuIcon: () => null }));
vi.mock('../../user-notifications', () => ({ default: () => null }));
vi.mock('../connectionStatus', () => ({ default: () => null }));
vi.mock('../mediaDegradationBanner', () => ({ default: () => null }));
vi.mock('../../../helpers/ui/confirmationModal', () => ({ default: () => null }));
vi.mock('../../breakout-room/backToMainBtn', () => ({ default: () => null }));

import Header from '../index';
import sessionReducer, {
  addCurrentRoom,
  addCurrentUser,
  updateCurrentRoomMetadata,
  updateCurrentUserMetadata,
} from '../../../store/slices/sessionSlice';

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const CURRENT_TITLE = '产品周会 · 方案评审';
let container: HTMLDivElement;
let root: Root;
let store: ReturnType<typeof configureStore<{ session: ReturnType<typeof sessionReducer> }>>;

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

const createTestStore = (isAdmin: boolean) => {
  const testStore = configureStore({ reducer: { session: sessionReducer } });
  testStore.dispatch(
    addCurrentUser({
      sid: 'user-sid',
      userId: 'u-1',
      name: 'Host',
      metadata: { isAdmin } as never,
    }),
  );
  testStore.dispatch(
    addCurrentRoom({
      roomId: '500430441',
      sid: 'room-sid',
      metadata: create(RoomMetadataSchema, {
        metadataId: 'meta-1',
        roomTitle: CURRENT_TITLE,
        welcomeMessage: '欢迎',
      }),
    }),
  );
  storeRef.current = testStore;
  store = testStore;
  return testStore;
};

const renderHeader = () => {
  act(() => {
    root.render(
      React.createElement(Provider, { store } as ProviderProps, React.createElement(Header)),
    );
  });
};

const editButton = () =>
  container.querySelector<HTMLButtonElement>('button[aria-label="编辑会议主题"]');
const headerTitle = () => container.querySelector<HTMLHeadingElement>('h2.header-title')!;
const dialogInput = () => document.getElementById('meeting-title-input') as HTMLInputElement | null;
const dialogForm = () => dialogInput()!.closest('form')!;

const setInputValue = (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

const openDialog = async () => {
  const button = editButton();
  expect(button).not.toBeNull();
  await act(async () => {
    button!.click();
  });
};

const submitTitle = async (title: string) => {
  await act(async () => {
    setInputValue(dialogInput()!, title);
  });
  await act(async () => {
    dialogForm().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
};

describe('Header in-meeting title editing (UI-20261228-01)', () => {
  beforeEach(() => {
    Object.assign(globalThis, {
      IS_REACT_ACT_ENVIRONMENT: true,
      ResizeObserver: ResizeObserverStub,
    });
    document.title = '原始文档标题';
    mockUpdateRoomTitle.mockReset();
    toastSuccess.mockReset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = '';
    document.title = '';
    vi.restoreAllMocks();
  });

  it('renders the edit entry only for host/room admin and re-evaluates live on role changes', () => {
    createTestStore(false);
    renderHeader();
    expect(headerTitle().textContent).toBe(CURRENT_TITLE);
    expect(editButton()).toBeNull();

    act(() => {
      store.dispatch(updateCurrentUserMetadata({ isAdmin: true } as never));
    });
    const button = editButton();
    expect(button).not.toBeNull();
    expect(button!.textContent).toBe('');
    expect(button!.className).toContain('size-8');
    expect(button!.className).toContain('shrink-0');
    expect(button!.className).toContain('rounded-[7px]');
    expect(button!.className).toContain('bg-suite-primary-soft');
    expect(button!.className).toContain('text-suite-primary');
    expect(button!.className).toContain('dark:bg-suite-primary-soft-dark');
    expect(button!.className).toContain('dark:text-suite-primary-dark');
    expect(button!.querySelector('svg')).not.toBeNull();
    // 32x32 button + 8px gap + truncated 14px title group.
    const titleGroup = button!.parentElement!;
    expect(titleGroup.className).toContain('gap-2');
    expect(titleGroup.querySelector('h2.header-title')).toBe(headerTitle());
    expect(headerTitle().className).toContain('truncate');
    expect(headerTitle().className).toContain('min-w-0');

    act(() => {
      store.dispatch(updateCurrentUserMetadata({ isAdmin: false } as never));
    });
    expect(editButton()).toBeNull();
    expect(headerTitle().textContent).toBe(CURRENT_TITLE);
  });

  it('shows the exact 编辑会议主题 tooltip on hover/focus', async () => {
    createTestStore(true);
    renderHeader();
    const button = editButton()!;
    act(() => {
      button.focus();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    const tooltip = document.querySelector<HTMLElement>('[data-slot="tooltip-content"]');
    expect(tooltip?.textContent).toContain('编辑会议主题');
    expect(tooltip?.getAttribute('data-side')).toBe('bottom');
  });

  it('opens the trimmed dialog prefilled with the current title and never saves on cancel, Escape or unchanged submit', async () => {
    createTestStore(true);
    renderHeader();
    await openDialog();
    expect(dialogInput()?.value).toBe(CURRENT_TITLE);
    expect(dialogInput()?.getAttribute('placeholder')).toBeNull();
    const dialogContent = document.querySelector('[data-slot="dialog-content"]')!;
    expect(dialogContent.querySelector('[aria-label="关闭"]')).toBeNull();
    expect(
      Array.from(dialogContent.querySelectorAll('button')).map((button) =>
        button.textContent?.trim(),
      ),
    ).toEqual(['取消', '保存']);
    expect(document.body.textContent).not.toContain(
      '修改本次主题；取消或关闭保留原主题，确认后需点击「快速会议」才创建房间。',
    );
    expect(document.body.textContent).not.toContain('仅用于本次待创建会议');

    await act(async () => {
      setInputValue(dialogInput()!, '被取消的标题');
    });
    const cancel = Array.from(document.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === '取消',
    ) as HTMLButtonElement;
    await act(async () => {
      cancel.click();
    });
    expect(dialogInput()).toBeNull();
    expect(mockUpdateRoomTitle).not.toHaveBeenCalled();
    expect(headerTitle().textContent).toBe(CURRENT_TITLE);

    await openDialog();
    expect(dialogInput()?.value).toBe(CURRENT_TITLE);
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(dialogInput()).toBeNull();
    expect(mockUpdateRoomTitle).not.toHaveBeenCalled();

    await openDialog();
    await submitTitle(`  ${CURRENT_TITLE}  `);
    expect(dialogInput()).toBeNull();
    expect(mockUpdateRoomTitle).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(headerTitle().textContent).toBe(CURRENT_TITLE);
  });

  it('keeps a cleared title empty without a placeholder and shows the required error without closing', async () => {
    createTestStore(true);
    renderHeader();
    await openDialog();
    expect(dialogInput()?.getAttribute('placeholder')).toBeNull();
    await act(async () => {
      setInputValue(dialogInput()!, '');
    });
    expect(dialogInput()?.value).toBe('');
    expect(dialogInput()?.hasAttribute('placeholder')).toBe(false);
    await act(async () => {
      dialogForm().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(document.querySelector('[data-meeting-title-error]')?.textContent).toBe(
      '请输入会议主题',
    );
    expect(dialogInput()?.value).toBe('');
    expect(document.activeElement).toBe(dialogInput());
    expect(mockUpdateRoomTitle).not.toHaveBeenCalled();
    expect(headerTitle().textContent).toBe(CURRENT_TITLE);
  });

  it('saves the trimmed title, disables duplicate submits and updates header, state, title and message', async () => {
    createTestStore(true);
    renderHeader();
    const pending = deferred<{ roomId: string; title: string }>();
    mockUpdateRoomTitle.mockReturnValueOnce(pending.promise);

    await openDialog();
    await submitTitle('  项目复盘  ');
    expect(mockUpdateRoomTitle).toHaveBeenCalledExactlyOnceWith(
      '项目复盘',
      expect.any(AbortSignal),
    );
    const saveButton = document.querySelector<HTMLButtonElement>('[data-meeting-title-save]')!;
    expect(saveButton.disabled).toBe(true);
    expect(saveButton.getAttribute('aria-busy')).toBe('true');
    await act(async () => {
      dialogForm().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(mockUpdateRoomTitle).toHaveBeenCalledOnce();

    // A backend broadcast may update metadata (metadataId/other fields) while the
    // request is in flight; applying the response must only set roomTitle.
    act(() => {
      store.dispatch(
        updateCurrentRoomMetadata(
          create(RoomMetadataSchema, {
            metadataId: 'meta-2',
            roomTitle: CURRENT_TITLE,
            welcomeMessage: '广播更新',
          }),
        ),
      );
    });

    await act(async () => {
      pending.resolve({ roomId: '500430441', title: '项目复盘' });
      await pending.promise;
    });
    await flush();
    expect(dialogInput()).toBeNull();
    expect(headerTitle().textContent).toBe('项目复盘');
    expect(store.getState().session.currentRoom.metadata?.roomTitle).toBe('项目复盘');
    expect(store.getState().session.currentRoom.metadata?.metadataId).toBe('meta-2');
    expect(store.getState().session.currentRoom.metadata?.welcomeMessage).toBe('广播更新');
    expect(document.title).toBe('项目复盘');
    expect(toastSuccess).toHaveBeenCalledExactlyOnceWith('会议主题已更新', { autoClose: 2500 });
  });

  it('keeps the dialog, input and original title on failure and allows retry', async () => {
    createTestStore(true);
    renderHeader();
    mockUpdateRoomTitle.mockRejectedValueOnce(new Error('backend failure'));
    await openDialog();
    await submitTitle('新主题');
    await flush();

    expect(dialogInput()).not.toBeNull();
    expect(dialogInput()?.value).toBe('新主题');
    expect(document.querySelector('[data-meeting-title-error]')?.textContent).toBe(
      '会议主题更新失败，请重试',
    );
    expect(headerTitle().textContent).toBe(CURRENT_TITLE);
    expect(store.getState().session.currentRoom.metadata?.roomTitle).toBe(CURRENT_TITLE);
    expect(document.title).toBe('原始文档标题');
    expect(toastSuccess).not.toHaveBeenCalled();

    mockUpdateRoomTitle.mockResolvedValueOnce({ roomId: '500430441', title: '重试主题' });
    await submitTitle('重试主题');
    await flush();
    expect(dialogInput()).toBeNull();
    expect(headerTitle().textContent).toBe('重试主题');
    expect(store.getState().session.currentRoom.metadata?.roomTitle).toBe('重试主题');
  });

  it('closes the dialog without saving when permissions are revoked, including during an in-flight save', async () => {
    createTestStore(true);
    renderHeader();
    await openDialog();
    await act(async () => {
      setInputValue(dialogInput()!, '草稿主题');
    });
    act(() => {
      store.dispatch(updateCurrentUserMetadata({ isAdmin: false } as never));
    });
    expect(dialogInput()).toBeNull();
    expect(editButton()).toBeNull();
    expect(mockUpdateRoomTitle).not.toHaveBeenCalled();
    expect(headerTitle().textContent).toBe(CURRENT_TITLE);

    act(() => {
      store.dispatch(updateCurrentUserMetadata({ isAdmin: true } as never));
    });
    const pending = deferred<{ roomId: string; title: string }>();
    mockUpdateRoomTitle.mockReturnValueOnce(pending.promise);
    await openDialog();
    await submitTitle('进行中主题');
    const signal = mockUpdateRoomTitle.mock.calls[0][1] as AbortSignal;
    act(() => {
      store.dispatch(updateCurrentUserMetadata({ isAdmin: false } as never));
    });
    expect(signal.aborted).toBe(true);
    await act(async () => {
      pending.resolve({ roomId: '500430441', title: '进行中主题' });
      await pending.promise;
    });
    await flush();
    expect(headerTitle().textContent).toBe(CURRENT_TITLE);
    expect(store.getState().session.currentRoom.metadata?.roomTitle).toBe(CURRENT_TITLE);
    expect(document.title).toBe('原始文档标题');
    expect(toastSuccess).not.toHaveBeenCalled();
  });
});
