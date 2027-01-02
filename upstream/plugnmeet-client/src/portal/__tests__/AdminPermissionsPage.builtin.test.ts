// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '../../components/ui/tooltip';
import AdminPermissionsPage from '../pages/AdminPermissionsPage';
import { AdminSessionProvider, createAdminSessionValue } from '../adminSession';
import { PERMISSION_CATALOG } from '../adminRoles';

vi.hoisted(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

const roleMocks = vi.hoisted(() => ({
  getAdminRoles: vi.fn(),
  getAdminPermissions: vi.fn(),
  updateAdminRole: vi.fn(),
  createAdminRole: vi.fn(),
  deleteAdminRole: vi.fn(),
}));

vi.mock('../adminRoles', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../adminRoles')>();
  return { ...actual, ...roleMocks };
});

const menuMocks = vi.hoisted(() => ({
  refreshAdminMenus: vi.fn(),
}));

const testMenus = [
  {
    id: 'm1',
    key: 'users',
    name: '用户管理',
    path: '/manage/users',
    type: '菜单',
    sort: 1,
    status: '启用',
    parent_id: null,
  },
  {
    id: 'm2',
    key: 'scheduled',
    name: '会议预定',
    path: '/manage/scheduled',
    type: '菜单',
    sort: 2,
    status: '启用',
    parent_id: null,
  },
  {
    id: 'm3',
    key: 'history',
    name: '会议历史',
    path: '/manage/history',
    type: '菜单',
    sort: 3,
    status: '启用',
    parent_id: null,
  },
  {
    id: 'm4',
    key: 'permissions',
    name: '权限管理',
    path: '/manage/permissions',
    type: '菜单',
    sort: 4,
    status: '启用',
    parent_id: null,
  },
  {
    id: 'm5',
    key: 'menus',
    name: '菜单管理',
    path: '/manage/menus',
    type: '菜单',
    sort: 5,
    status: '启用',
    parent_id: null,
  },
  {
    id: 'm6',
    key: 'settings',
    name: '系统管理',
    path: '/manage/settings',
    type: '菜单',
    sort: 6,
    status: '启用',
    parent_id: null,
  },
];

vi.mock('../adminMenus', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../adminMenus')>();
  return {
    ...actual,
    refreshAdminMenus: menuMocks.refreshAdminMenus,
    useAdminMenus: () => ({ menus: testMenus, loaded: true }),
  };
});

const toastMocks = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock('../toast', () => toastMocks);

const g = globalThis as Record<string, unknown>;
let container: HTMLDivElement;
let root: Root;

const builtinRoles = [
  {
    id: '1',
    code: 'admin',
    name: '管理员',
    description: '系统管理员',
    isBuiltin: true,
    status: 'active',
    userCount: 1,
    menuKeys: ['users', 'scheduled', 'history', 'permissions', 'menus', 'settings'],
    permissionCodes: [
      'users:read',
      'users:create',
      'users:update',
      'users:reset-password',
      'scheduled:read',
      'scheduled:cancel',
      'history:read',
      'history:recording-download',
      'roles:read',
      'roles:create',
      'roles:update',
      'roles:delete',
      'menus:read',
      'menus:create',
      'menus:update',
      'menus:delete',
      'settings:read',
      'settings:update',
    ],
  },
  {
    id: '2',
    code: 'user',
    name: '普通用户',
    description: '默认用户角色',
    isBuiltin: true,
    status: 'active',
    userCount: 3,
    menuKeys: [],
    permissionCodes: [],
  },
];

function setInputValue(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!;
  setter.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function renderPage(permissions?: string[]) {
  const page = React.createElement(AdminPermissionsPage);
  const inner = permissions
    ? React.createElement(AdminSessionProvider, {
        value: createAdminSessionValue({
          user: { id: 9, username: 'tester', email: 'tester@example.com', role: 'custom' },
          menus: testMenus,
          permissions,
        }),
        children: page,
      })
    : page;
  const element = React.createElement(TooltipProvider, { children: inner });
  await act(async () => {
    root.render(element);
  });
  await flush();
}

function buttonByLabel(label: string, index = 0): HTMLButtonElement {
  const buttons = Array.from(
    document.querySelectorAll<HTMLButtonElement>(`button[aria-label="${label}"]`),
  );
  const button = buttons[index];
  if (!button) throw new Error(`button not found: ${label}#${index}`);
  return button;
}

function buttonByText(text: string, rootEl: ParentNode = document): HTMLButtonElement {
  const buttons = Array.from(rootEl.querySelectorAll<HTMLButtonElement>('button'));
  const button = buttons.find((item) => item.textContent?.trim() === text);
  if (!button) throw new Error(`button not found: ${text}`);
  return button;
}

describe('AdminPermissionsPage built-in role editing (TC-FB-002)', () => {
  beforeEach(() => {
    g.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    if (!Element.prototype.hasPointerCapture) {
      Element.prototype.hasPointerCapture = () => false;
      Element.prototype.setPointerCapture = () => {};
      Element.prototype.releasePointerCapture = () => {};
    }
    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = () => {};
    }
    if (!window.matchMedia) {
      window.matchMedia = (() => ({
        matches: false,
        addEventListener: () => {},
        removeEventListener: () => {},
      })) as unknown as typeof window.matchMedia;
    }
    vi.clearAllMocks();
    roleMocks.getAdminRoles.mockResolvedValue(builtinRoles);
    roleMocks.getAdminPermissions.mockResolvedValue(PERMISSION_CATALOG);
    menuMocks.refreshAdminMenus.mockResolvedValue(undefined);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = '';
  });

  it('enables editing and authorization for built-in roles while keeping delete disabled', async () => {
    await renderPage();
    expect(document.body.textContent).toContain('管理员');
    expect(document.body.textContent).toContain('普通用户');
    expect(document.body.textContent?.match(/内置/g)?.length).toBeGreaterThanOrEqual(4);

    const editButtons = Array.from(
      document.querySelectorAll<HTMLButtonElement>('button[aria-label="编辑角色"]'),
    );
    const authButtons = Array.from(
      document.querySelectorAll<HTMLButtonElement>('button[aria-label="配置授权"]'),
    );
    const deleteButtons = Array.from(
      document.querySelectorAll<HTMLButtonElement>('button[aria-label="删除角色"]'),
    );
    expect(editButtons).toHaveLength(2);
    expect(authButtons).toHaveLength(2);
    expect(editButtons.every((button) => !button.disabled)).toBe(true);
    expect(authButtons.every((button) => !button.disabled)).toBe(true);
    expect(deleteButtons).toHaveLength(2);
    expect(deleteButtons.every((button) => button.disabled)).toBe(true);
    expect(deleteButtons.every((button) => button.getAttribute('aria-disabled') === 'true')).toBe(
      true,
    );
  });

  it('edits a built-in role and writes the returned role back to the list', async () => {
    roleMocks.updateAdminRole.mockResolvedValue({
      ...builtinRoles[1],
      name: '普通成员',
      description: '更新后的描述',
    });
    await renderPage();

    await act(async () => {
      buttonByLabel('编辑角色', 1).click();
    });
    await flush();

    expect(document.body.textContent).toContain('编辑角色 · 普通用户');
    const codeInput = document.querySelector<HTMLInputElement>('#role-edit-code');
    expect(codeInput?.disabled).toBe(true);
    const nameInput = document.querySelector<HTMLInputElement>('#role-edit-name')!;
    const descInput = document.querySelector<HTMLTextAreaElement>('#role-edit-description')!;
    await act(async () => {
      setInputValue(nameInput, '普通成员');
      setInputValue(descInput, '更新后的描述');
    });
    await act(async () => {
      const form = nameInput.closest('form')!;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();

    expect(roleMocks.updateAdminRole).toHaveBeenCalledWith('2', {
      name: '普通成员',
      description: '更新后的描述',
      status: 'active',
    });
    expect(document.body.textContent).toContain('普通成员');
    expect(roleMocks.getAdminRoles).toHaveBeenCalledTimes(1);
    expect(toastMocks.showToast).toHaveBeenCalledWith('角色已保存');
  });

  it('disables the disabled status for built-in admin and shows the retention hint', async () => {
    await renderPage();

    await act(async () => {
      buttonByLabel('编辑角色', 0).click();
    });
    await flush();

    expect(document.body.textContent).toContain('编辑角色 · 管理员');
    expect(document.body.textContent).toContain(
      '管理员角色不可停用，且需保留「查看角色」「编辑角色」权限',
    );
    const disabledRadio = document.querySelector<HTMLInputElement>(
      'input[name="role-edit-status"][value="disabled"]',
    )!;
    const activeRadio = document.querySelector<HTMLInputElement>(
      'input[name="role-edit-status"][value="active"]',
    )!;
    expect(activeRadio.checked).toBe(true);
    expect(disabledRadio.disabled).toBe(true);
    expect(disabledRadio.getAttribute('aria-disabled')).toBe('true');
  });

  it('saves authorization for a built-in role through PATCH and updates the list', async () => {
    const savedRole = {
      ...builtinRoles[1],
      menuKeys: ['users'],
      permissionCodes: ['users:read'],
    };
    roleMocks.updateAdminRole.mockResolvedValue(savedRole);
    await renderPage();

    await act(async () => {
      buttonByLabel('配置授权', 1).click();
    });
    await flush();

    expect(document.body.textContent).toContain('配置授权 · 普通用户');
    const permissionCheckboxes = Array.from(
      document.querySelectorAll<HTMLButtonElement>('button[role="checkbox"]'),
    );
    expect(permissionCheckboxes.every((box) => !box.disabled)).toBe(true);
    expect(buttonByText('全选')).toBeTruthy();
    expect(buttonByText('清空')).toBeTruthy();

    const viewUsers = document.querySelector<HTMLButtonElement>(
      'button[role="checkbox"][aria-label="查看用户"]',
    )!;
    expect(viewUsers).not.toBeNull();
    await act(async () => {
      viewUsers.click();
    });
    const usersMenu = document.querySelector<HTMLButtonElement>(
      'button[role="checkbox"][aria-label="用户管理"]',
    )!;
    await act(async () => {
      usersMenu.click();
    });
    const dialog = document.querySelector<HTMLElement>('[data-slot="dialog-content"]')!;
    const saveButton = buttonByText('保存', dialog);
    await act(async () => {
      saveButton.click();
    });
    await flush();

    expect(roleMocks.updateAdminRole).toHaveBeenCalledWith('2', {
      menuKeys: ['users'],
      permissionCodes: ['users:read'],
    });
    expect(toastMocks.showToast).toHaveBeenCalledWith('授权已保存');
    expect(roleMocks.getAdminRoles).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain('1 / 1');
  });

  it('gates edit/authorize/delete actions by /auth/me permissions', async () => {
    await renderPage(['roles:read']);
    expect(document.querySelectorAll('button[aria-label="编辑角色"]')).toHaveLength(0);
    expect(document.querySelectorAll('button[aria-label="配置授权"]')).toHaveLength(0);
    expect(document.querySelectorAll('button[aria-label="删除角色"]')).toHaveLength(0);
  });
});
