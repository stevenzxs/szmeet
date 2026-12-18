import React, { useEffect, useState } from 'react';
import { Moon, Sun } from '@ricons/tabler';
import { getPortalTheme, togglePortalTheme } from './theme';

export const ThemeToggle: React.FC = () => {
  const [dark, setDark] = useState(() => getPortalTheme() === 'dark');
  useEffect(() => {
    setDark(document.body.classList.contains('dark'));
  }, []);
  return (
    <button
      type="button"
      aria-label={dark ? '切换为浅色主题' : '切换为深色主题'}
      onClick={() => setDark(togglePortalTheme() === 'dark')}
      className="inline-flex h-10 items-center gap-2 rounded-lg px-3 text-sm text-slate-600 transition hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-700"
    >
      {dark ? <Sun width={18} height={18} aria-hidden="true" /> : <Moon width={18} height={18} aria-hidden="true" />}
      <span>{dark ? '浅色' : '深色'}</span>
    </button>
  );
};

export const Brand: React.FC<{ subtitle?: string }> = ({ subtitle }) => (
  <div className="flex items-center gap-3">
    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#1478F0] text-lg font-bold text-white shadow-sm dark:bg-[#3B8DFF]">
      会
    </div>
    <div>
      <div className="text-lg font-bold text-slate-900 dark:text-slate-100">会聚会议</div>
      {subtitle && <div className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</div>}
    </div>
  </div>
);

export const TextField: React.FC<{
  label: string;
  required?: boolean;
  error?: string;
} & React.InputHTMLAttributes<HTMLInputElement>> = ({ label, required, error, id, ...props }) => (
  <div className="flex flex-col gap-1.5">
    <label htmlFor={id} className="text-sm font-medium text-slate-700 dark:text-slate-300">
      {label}
      {required && <span className="ml-1 text-red-500">*</span>}
    </label>
    <input
      id={id}
      {...props}
      className="h-11 w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#1478F0] focus:bg-white focus:ring-4 focus:ring-[#1478F0]/15 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-[#3B8DFF] dark:focus:bg-slate-800"
    />
    {error && <p className="text-xs text-red-500">{error}</p>}
  </div>
);

export const PrimaryButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({
  children,
  className = '',
  ...props
}) => (
  <button
    {...props}
    className={`inline-flex h-11 items-center justify-center rounded-lg bg-[#1478F0] px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#0F67D6] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#3B8DFF] dark:hover:bg-[#2A7AE8] ${className}`}
  >
    {children}
  </button>
);

export const SecondaryButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({
  children,
  className = '',
  ...props
}) => (
  <button
    {...props}
    className={`inline-flex h-10 items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 ${className}`}
  >
    {children}
  </button>
);

export const ErrorBanner: React.FC<{ message?: string }> = ({ message }) =>
  message ? (
    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-600 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
      {message}
    </div>
  ) : null;
