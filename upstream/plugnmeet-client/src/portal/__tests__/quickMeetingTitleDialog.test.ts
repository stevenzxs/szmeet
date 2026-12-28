// @vitest-environment jsdom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import QuickMeetingTitleDialog from '../components/QuickMeetingTitleDialog';

const { onClose, onConfirm } = vi.hoisted(() => ({
  onClose: vi.fn(),
  onConfirm: vi.fn(),
}));

const setInputValue = (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

let container: HTMLDivElement;
let root: Root;

const renderDialog = (open = true, initialTitle = 'admin 的快速会议') => {
  act(() => {
    root.render(
      React.createElement(QuickMeetingTitleDialog, {
        open,
        initialTitle,
        onClose,
        onConfirm,
      }),
    );
  });
};

const input = () => document.getElementById('quick-meeting-title') as HTMLInputElement;
const submit = () => {
  const form = input().closest('form')!;
  act(() => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
};

describe('QuickMeetingTitleDialog (UI-20261226-05)', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    onClose.mockReset();
    onConfirm.mockReset();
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

  it('prefills this meeting title, limits length to 200 and shows the exact copy', () => {
    renderDialog();
    expect(document.body.textContent).toContain('编辑会议主题');
    expect(document.body.textContent).toContain(
      '修改本次主题；取消或关闭保留原主题，确认后需点击「快速会议」才创建房间。',
    );
    expect(document.body.textContent).toContain(
      '仅用于本次待创建会议，最多 200 个字符；留空时提示请输入会议主题。',
    );
    expect(input().value).toBe('admin 的快速会议');
    expect(input().maxLength).toBe(200);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('rejects an empty or whitespace-only title and keeps the dialog open', () => {
    renderDialog();
    act(() => setInputValue(input(), '   '));
    submit();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('请输入会议主题');
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(input());
  });

  it('trims and confirms a valid title without creating a room', () => {
    renderDialog();
    act(() => setInputValue(input(), '  项目复盘  '));
    submit();
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith('项目复盘');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('cancel closes without saving the draft', () => {
    renderDialog();
    act(() => setInputValue(input(), '未保存的主题'));
    const cancel = Array.from(document.querySelectorAll('button')).find(
      (button) => button.textContent === '取消',
    )!;
    act(() => cancel.click());
    expect(onClose).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('Escape closes without saving the draft', () => {
    renderDialog();
    act(() => setInputValue(input(), '未保存的主题'));
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('reopening resets the draft to the pending title', () => {
    renderDialog();
    act(() => setInputValue(input(), '临时修改'));
    renderDialog(false);
    renderDialog(true, '项目复盘');
    expect(input().value).toBe('项目复盘');
  });
});
