/**
 * 门户统一 Message 轻提示浮层状态源（UI-20261224-06）。
 *
 * 与 adminMenus 同一模式：纯 TS 外部 store（useSyncExternalStore 订阅），
 * 组件层（toast.tsx）只负责渲染到 body 下的 fixed 浮层视口。
 * 提示 2.5s 自动消失（+0.2s 退场过渡），自动满足 ≤4s 契约。
 */

export const TOAST_DURATION_MS = 2500;
export const TOAST_EXIT_DURATION_MS = 200;

export interface PortalToast {
  id: number;
  message: string;
  leaving: boolean;
}

type ToastListener = () => void;

const listeners = new Set<ToastListener>();
let toasts: PortalToast[] = [];
let nextToastId = 1;

export const getToasts = (): PortalToast[] => toasts;

export const subscribeToasts = (listener: ToastListener): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const emit = () => {
  listeners.forEach((listener) => listener());
};

export function showToast(message: string): number {
  const id = nextToastId;
  nextToastId += 1;
  toasts = [...toasts, { id, message, leaving: false }];
  emit();
  setTimeout(() => beginToastLeave(id), TOAST_DURATION_MS);
  return id;
}

function beginToastLeave(id: number) {
  const toast = toasts.find((t) => t.id === id);
  if (!toast || toast.leaving) return;
  toasts = toasts.map((t) => (t.id === id ? { ...t, leaving: true } : t));
  emit();
  setTimeout(() => removeToast(id), TOAST_EXIT_DURATION_MS);
}

function removeToast(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}
