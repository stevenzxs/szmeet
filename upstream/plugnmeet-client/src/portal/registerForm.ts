import {
  apiRequest,
  ApiError,
  getBootstrapStatus,
  registerFirstAdmin,
  type AuthResponse,
  type BootstrapStatusResponse,
} from './api';

export type RegisterMode = 'checking' | 'first-admin' | 'user';
export type ActiveRegisterMode = Exclude<RegisterMode, 'checking'>;

export const ADMIN_INITIALIZED_MESSAGE = '管理员已初始化，请使用普通注册或登录';

export interface RegisterFormFields {
  username: string;
  password: string;
  confirmPassword: string;
  email: string;
  emailCode: string;
}

export type RegisterSubmitResult =
  | { ok: true; response: AuthResponse }
  | { ok: false; mode?: ActiveRegisterMode; message: string };

export function resolveRegisterMode(status: BootstrapStatusResponse): ActiveRegisterMode {
  return status.needs_admin_setup ? 'first-admin' : 'user';
}

export async function probeRegisterMode(
  loadStatus: () => Promise<BootstrapStatusResponse> = getBootstrapStatus,
): Promise<{ mode: ActiveRegisterMode; warning: string }> {
  try {
    const status = await loadStatus();
    return { mode: resolveRegisterMode(status), warning: '' };
  } catch {
    return {
      mode: 'user',
      warning: '无法检测管理员初始化状态，已切换为普通注册。若这是首次部署，请重试检测。',
    };
  }
}

export function registerModeCopy(mode: RegisterMode): {
  title: string;
  subtitle: string;
  showEmailCode: boolean;
} {
  if (mode === 'first-admin') {
    return {
      title: '初始化管理员账户',
      subtitle: '首次部署无需邮箱验证码，设置管理员账户与邮箱即可登录',
      showEmailCode: false,
    };
  }
  return {
    title: '注册账户',
    subtitle: '使用账户名、密码与邮箱验证码完成注册',
    showEmailCode: true,
  };
}

export function validateRegisterFields(mode: RegisterMode, fields: RegisterFormFields): string {
  if (!/^[a-zA-Z0-9_-]{3,32}$/.test(fields.username.trim())) {
    return '账户名需为 3-32 位字母、数字、下划线或连字符';
  }
  if (fields.password.length < 8 || fields.password.length > 72) {
    return '密码长度需为 8-72 位';
  }
  if (fields.password !== fields.confirmPassword) {
    return '两次输入的密码不一致';
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(fields.email.trim())) {
    return '请输入有效的邮箱地址';
  }
  if (mode === 'user' && !fields.emailCode.trim()) {
    return '请输入邮箱验证码';
  }
  return '';
}

export async function submitRegisterForm(
  mode: ActiveRegisterMode,
  fields: RegisterFormFields,
  deps: {
    registerAdmin?: typeof registerFirstAdmin;
    registerUser?: (payload: {
      username: string;
      password: string;
      email: string;
      email_code: string;
    }) => Promise<AuthResponse>;
  } = {},
): Promise<RegisterSubmitResult> {
  const validationError = validateRegisterFields(mode, fields);
  if (validationError) {
    return { ok: false, message: validationError };
  }

  const base = {
    username: fields.username.trim(),
    password: fields.password,
    email: fields.email.trim(),
  };

  try {
    if (mode === 'first-admin') {
      const registerAdmin = deps.registerAdmin ?? registerFirstAdmin;
      return { ok: true, response: await registerAdmin(base) };
    }
    const registerUser =
      deps.registerUser ??
      ((body: { username: string; password: string; email: string; email_code: string }) =>
        apiRequest<AuthResponse>('/api/v1/auth/register', { method: 'POST', body }));
    return {
      ok: true,
      response: await registerUser({ ...base, email_code: fields.emailCode.trim() }),
    };
  } catch (error) {
    if (mode === 'first-admin' && error instanceof ApiError && error.status === 403) {
      return { ok: false, mode: 'user', message: ADMIN_INITIALIZED_MESSAGE };
    }
    return {
      ok: false,
      message: error instanceof Error ? error.message : '注册失败，请稍后重试',
    };
  }
}
