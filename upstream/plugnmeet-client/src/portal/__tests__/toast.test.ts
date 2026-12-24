import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getToasts, showToast, subscribeToasts, TOAST_DURATION_MS } from '../toastStore';

const toastView = readFileSync(new URL('../toast.tsx', import.meta.url), 'utf8');
const portalApp = readFileSync(new URL('../PortalApp.tsx', import.meta.url), 'utf8');

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('portal Message toast store (UI-20261224-06)', () => {
  it('adds a toast, notifies subscribers, and auto-dismisses after the contract duration', () => {
    const seen: number[] = [];
    const unsubscribe = subscribeToasts(() => seen.push(getToasts().length));

    const id = showToast('会议“项目周会”链接已复制');

    expect(getToasts()).toHaveLength(1);
    expect(getToasts()[0]).toMatchObject({
      id,
      message: '会议“项目周会”链接已复制',
      leaving: false,
    });
    expect(seen).toEqual([1]);

    // 2.5s 后开始退出，再经退场过渡后彻底移除（2.5–3s 契约，测试 4.3s 采样末尾不可见）。
    vi.advanceTimersByTime(TOAST_DURATION_MS);
    expect(getToasts()).toHaveLength(1);
    expect(getToasts()[0].leaving).toBe(true);
    vi.advanceTimersByTime(250);
    expect(getToasts()).toHaveLength(0);
    expect(seen).toEqual([1, 1, 0]);

    unsubscribe();
  });

  it('keeps the auto-dismiss duration inside the 2.5–3.5s contract', () => {
    expect(TOAST_DURATION_MS).toBeGreaterThanOrEqual(2500);
    expect(TOAST_DURATION_MS).toBeLessThanOrEqual(3000);
  });
});

describe('portal Message toast viewport (UI-20261224-06)', () => {
  it('portals to body inside a fixed top-center container with status semantics', () => {
    expect(toastView).toContain('createPortal');
    expect(toastView).toContain('document.body');
    expect(toastView).toContain('fixed inset-x-0 top-6');
    expect(toastView).toContain('role="status"');
    expect(toastView).toContain('aria-live="polite"');
  });

  it('stacks toast cards with icon + text and light/dark theme tokens', () => {
    expect(toastView).toContain('rounded-xl');
    expect(toastView).toContain('bg-suite-surface');
    expect(toastView).toContain('dark:bg-suite-surface-dark');
    expect(toastView).toContain('text-suite-success');
    expect(toastView).toContain('dark:text-suite-success-dark');
    expect(toastView).toContain('aria-hidden="true"');
  });

  it('floats above page content with a high z-index', () => {
    expect(toastView).toMatch(/z-\[(9999|99999)\]/);
  });

  it('stacks above the shared dialog overlay while a modal is open', () => {
    const dialogUi = readFileSync(
      new URL('../../components/ui/dialog.tsx', import.meta.url),
      'utf8',
    );
    const toastZ = Number(toastView.match(/z-\[(\d+)\]/)?.[1]);
    const dialogZ = Math.max(
      ...dialogUi.match(/z-\[(\d+)\]/g)!.map((cls) => Number(cls.match(/\d+/)?.[0])),
    );
    expect(Number.isFinite(toastZ)).toBe(true);
    expect(toastZ).toBeGreaterThan(dialogZ);
  });

  it('is mounted once at the PortalApp root so every portal page can toast', () => {
    expect(portalApp).toContain('ToastViewport');
  });
});
