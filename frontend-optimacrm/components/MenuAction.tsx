import type { ReactNode } from 'react';

export function MenuAction({
  icon,
  tone,
  title,
  hint,
  onClick,
  danger = false,
}: {
  icon: ReactNode;
  tone: string;
  title: string;
  hint: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition hover:bg-gray-50 cursor-pointer"
    >
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tone}`}>
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor">
          {icon}
        </svg>
      </span>
      <span className="min-w-0">
        <span className={`block text-sm font-medium ${danger ? 'text-red-600' : 'text-gray-900'}`}>{title}</span>
        <span className="block text-xs text-gray-400">{hint}</span>
      </span>
    </button>
  );
}
