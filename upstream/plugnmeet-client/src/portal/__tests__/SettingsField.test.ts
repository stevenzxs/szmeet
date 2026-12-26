// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsField } from '../components/SettingsField';

vi.hoisted(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

// React maps onChange to the native `input` event; write through the prototype
// setter so React's value tracker observes the change, then dispatch `input`.
function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

// React 17+ listens for the bubbling `focusout` event to fire onBlur.
function blurInput(input: HTMLInputElement) {
  input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
}

let container: HTMLDivElement;
let root: Root;

type FieldProps = Parameters<typeof SettingsField>[0];

function renderField(save: ReturnType<typeof vi.fn>, overrides: Partial<FieldProps> = {}) {
  act(() => {
    root.render(
      React.createElement(SettingsField, {
        id: 'field',
        label: '字段',
        value: '',
        save,
        autoSave: true,
        autoSaveDelay: 600,
        ...overrides,
      } as FieldProps),
    );
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('SettingsField auto-save', () => {
  it('saves a draft after the debounce window without blurring', async () => {
    vi.useFakeTimers();
    const save = vi.fn().mockResolvedValue(undefined);
    renderField(save);
    const input = container.querySelector<HTMLInputElement>('#field')!;

    act(() => setInputValue(input, 'abc'));
    expect(save).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith('abc');
  });

  it('saves immediately on blur and does not re-submit from the cancelled debounce', async () => {
    vi.useFakeTimers();
    const save = vi.fn().mockResolvedValue(undefined);
    renderField(save);
    const input = container.querySelector<HTMLInputElement>('#field')!;

    act(() => setInputValue(input, 'abc'));
    await act(async () => {
      blurInput(input);
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith('abc');

    // The pending debounce timer was cancelled by the blur; no duplicate fire.
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('saves immediately on Enter without a second submit', async () => {
    vi.useFakeTimers();
    const save = vi.fn().mockResolvedValue(undefined);
    renderField(save);
    const input = container.querySelector<HTMLInputElement>('#field')!;

    act(() => {
      input.focus();
      setInputValue(input, 'abc');
    });
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith('abc');
  });

  it('does not submit a value equal to the committed prop', async () => {
    vi.useFakeTimers();
    const save = vi.fn().mockResolvedValue(undefined);
    renderField(save, { value: 'abc' });
    const input = container.querySelector<HTMLInputElement>('#field')!;

    act(() => setInputValue(input, 'abc'));
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(save).not.toHaveBeenCalled();
  });

  it('keeps the draft and surfaces an error when the save fails', async () => {
    vi.useFakeTimers();
    const save = vi.fn().mockRejectedValue(new Error('boom'));
    renderField(save);
    const input = container.querySelector<HTMLInputElement>('#field')!;

    act(() => setInputValue(input, 'abc'));
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(input.value).toBe('abc');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const status = container.querySelector<HTMLElement>('#field-status')!;
    expect(status.getAttribute('role')).toBe('alert');
    expect(status.textContent).toBe('保存失败，请修改字段后重试。');
  });

  it('does not auto-save when autoSave is disabled (SMTP contract)', async () => {
    vi.useFakeTimers();
    const save = vi.fn().mockResolvedValue(undefined);
    renderField(save, { autoSave: false });
    const input = container.querySelector<HTMLInputElement>('#field')!;

    act(() => setInputValue(input, 'abc'));
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    // Without autoSave the field only commits on blur/Enter.
    expect(save).not.toHaveBeenCalled();

    await act(async () => {
      blurInput(input);
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith('abc');
  });
});
