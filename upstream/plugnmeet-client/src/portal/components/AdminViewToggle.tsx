import React from 'react';
import { AdminView } from '../viewPreference';

interface AdminViewToggleProps {
  value: AdminView;
  onChange: (view: AdminView) => void;
  label: string;
}

const AdminViewToggle: React.FC<AdminViewToggleProps> = ({ value, onChange, label }) => (
  <div
    role="group"
    aria-label={label}
    className="inline-flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800"
  >
    {(['table', 'cards'] as const).map((view) => (
      <button
        key={view}
        type="button"
        aria-pressed={value === view}
        onClick={() => onChange(view)}
        className={`rounded-md px-3 py-2 text-xs font-medium transition ${
          value === view
            ? 'bg-white text-slate-900 shadow-sm dark:bg-[#22262E] dark:text-slate-100'
            : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'
        }`}
      >
        {view === 'table' ? '表格' : '卡片'}
      </button>
    ))}
  </div>
);

export default AdminViewToggle;
