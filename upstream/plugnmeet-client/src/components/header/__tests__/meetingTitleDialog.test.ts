// @vitest-environment jsdom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import MeetingTitleDialog from '../meetingTitleDialog';

const setInputValue = (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

let container: HTMLDivElement;
let root: Root;
let onClose: ReturnType<typeof vi.fn>;
let onSave: ReturnType<typeof vi.fn>;

const input = () => document.getElementById('meeting-title-input') as HTMLInputElement;
const submit = () => {
  const form = input().closest('form')!;
  act(() => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
};
const button = (label: string) =>
  Array.from(document.querySelectorAll('button')).find(
    (candidate) => candidate.textContent?.trim() === label,
  ) as HTMLButtonElement | undefined;

const renderDialog = (options?: {
  open?: boolean;
  currentTitle?: string;
  onClose?: () => void;
  onSave?: (title: string, signal: AbortSignal) => Promise<void>;
}) => {
  const props = {
    open: options?.open ?? true,
    currentTitle: options?.currentTitle ?? '产品周会 · 方案评审',
    onClose: options?.onClose ?? onClose,
    onSave: options?.onSave ?? onSave,
  };
  act(() => {
    root.render(
      React.createElement(
        MeetingTitleDialog,
        props as React.ComponentProps<typeof MeetingTitleDialog>,
      ),
    );
  });
};

describe('MeetingTitleDialog (UI-20261228-01)', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    onClose = vi.fn();
    onSave = vi.fn(async () => undefined);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('renders only the trimmed dialog structure and prefills the current title', () => {
    renderDialog();
    const text = document.body.textContent ?? '';
    expect(text).toContain('编辑会议主题');
    expect(text).toContain('会议主题');
    expect(text).toContain('取消');
    expect(text).toContain('保存');
    expect(text).not.toContain(
      '修改本次主题；取消或关闭保留原主题，确认后需点击「快速会议」才创建房间。',
    );
    expect(text).not.toContain('仅用于本次待创建会议，最多 200 个字符；留空时提示请输入会议主题。');
    expect(document.querySelector('[data-slot="dialog-description"]')).toBeNull();
    const dialogButtons = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[data-slot="dialog-content"] button'),
    ).map((candidate) => candidate.textContent?.trim());
    expect(dialogButtons).toEqual(['取消', '保存']);
    expect(document.querySelector('[data-slot="dialog-content"] [aria-label="关闭"]')).toBeNull();
    expect(
      document.querySelector('[data-slot="dialog-content"] [data-slot="dialog-close"]'),
    ).toBeNull();
    expect(input().value).toBe('产品周会 · 方案评审');
    expect(input().maxLength).toBe(200);
    expect(input().hasAttribute('placeholder')).toBe(false);
    expect(document.querySelector('[data-meeting-title-error]')).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps a cleared input empty without a placeholder and shows the exact error on submit', () => {
    renderDialog();
    expect(input().getAttribute('placeholder')).toBeNull();
    act(() => setInputValue(input(), ''));
    expect(input().value).toBe('');
    expect(input().getAttribute('placeholder')).toBeNull();
    submit();
    const error = document.querySelector('[data-meeting-title-error]');
    expect(error?.textContent).toBe('请输入会议主题');
    expect(error?.previousElementSibling).toBe(input());
    expect(error?.className).toContain('text-xs');
    expect(error?.className).toContain('text-[#B42318]');
    expect(error?.className).toContain('dark:text-[#FCA5A5]');
    expect(input().value).toBe('');
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(input());
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('rejects an empty or whitespace-only title with the exact inline error and keeps focus', () => {
    renderDialog();
    act(() => setInputValue(input(), '   '));
    submit();
    const error = document.querySelector('[data-meeting-title-error]');
    expect(error?.textContent).toBe('请输入会议主题');
    expect(error?.previousElementSibling).toBe(input());
    expect(error?.className).toContain('text-[#B42318]');
    expect(error?.className).toContain('dark:text-[#FCA5A5]');
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect(input().getAttribute('aria-describedby')).toBe(error?.id);
    expect(document.activeElement).toBe(input());
    expect(input().value).toBe('   ');
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('limits the input to 200 characters', () => {
    renderDialog();
    expect(input().maxLength).toBe(200);
    act(() => setInputValue(input(), '会'.repeat(201)));
    expect(input().value).toHaveLength(200);
  });

  it('trims a valid title, calls onSave with an AbortSignal and closes only after success', async () => {
    const pending = deferred<void>();
    onSave.mockReturnValueOnce(pending.promise);
    renderDialog();
    act(() => setInputValue(input(), '  项目复盘  '));
    submit();
    expect(onSave).toHaveBeenCalledOnce();
    expect(onSave.mock.calls[0][0]).toBe('项目复盘');
    expect(onSave.mock.calls[0][1]).toBeInstanceOf(AbortSignal);
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => {
      pending.resolve();
      await pending.promise;
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('closes without calling the API when the trimmed title is unchanged', () => {
    renderDialog();
    act(() => setInputValue(input(), '  产品周会 · 方案评审  '));
    submit();
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('cancel, Escape and overlay close without saving', async () => {
    renderDialog();
    expect(document.querySelector('[data-slot="dialog-content"] [aria-label="关闭"]')).toBeNull();
    act(() => setInputValue(input(), '未保存的主题'));
    act(() => button('取消')?.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();

    renderDialog();
    act(() => setInputValue(input(), '未保存的主题'));
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onSave).not.toHaveBeenCalled();

    renderDialog();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const overlay = document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]');
    expect(overlay).not.toBeNull();
    await act(async () => {
      overlay?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
      overlay?.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
      await Promise.resolve();
    });
    expect(onClose).toHaveBeenCalledTimes(3);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('disables saving with aria-busy and prevents duplicate submits while pending', async () => {
    const pending = deferred<void>();
    onSave.mockReturnValueOnce(pending.promise);
    renderDialog();
    act(() => setInputValue(input(), '新主题'));
    submit();
    const saveButton = document.querySelector<HTMLButtonElement>('[data-meeting-title-save]')!;
    expect(saveButton.disabled).toBe(true);
    expect(saveButton.getAttribute('aria-busy')).toBe('true');
    expect(saveButton.textContent?.trim()).toBe('保存中…');
    submit();
    expect(onSave).toHaveBeenCalledOnce();
    await act(async () => {
      pending.resolve();
      await pending.promise;
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('keeps the dialog, typed value and original title on failure and allows retry', async () => {
    onSave.mockRejectedValueOnce(new Error('backend failure'));
    renderDialog();
    act(() => setInputValue(input(), '新主题'));
    submit();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(input().value).toBe('新主题');
    const error = document.querySelector('[data-meeting-title-error]');
    expect(error?.textContent).toBe('会议主题更新失败，请重试');
    expect(error?.previousElementSibling).toBe(input());
    const saveButton = document.querySelector<HTMLButtonElement>('[data-meeting-title-save]')!;
    expect(saveButton.disabled).toBe(false);
    expect(saveButton.textContent?.trim()).toBe('保存');

    onSave.mockResolvedValueOnce(undefined);
    submit();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('cancelling while saving aborts the request, closes and discards the result', async () => {
    const pending = deferred<void>();
    onSave.mockReturnValueOnce(pending.promise);
    renderDialog();
    act(() => setInputValue(input(), '新主题'));
    submit();
    const signal = onSave.mock.calls[0][1] as AbortSignal;
    expect(signal.aborted).toBe(false);
    act(() => button('取消')?.click());
    expect(signal.aborted).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();
    await act(async () => {
      pending.resolve();
      await pending.promise;
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('reopening resets the draft and clears the previous error', async () => {
    renderDialog();
    act(() => setInputValue(input(), '   '));
    submit();
    expect(document.querySelector('[data-meeting-title-error]')).not.toBeNull();
    renderDialog({ open: false });
    renderDialog({ open: true, currentTitle: 'admin 的快速会议' });
    expect(input().value).toBe('admin 的快速会议');
    expect(document.querySelector('[data-meeting-title-error]')).toBeNull();
  });
});
