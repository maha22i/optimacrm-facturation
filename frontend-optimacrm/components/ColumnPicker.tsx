'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

export interface TableColumn<T> {
  id: string;
  label: string;
  group: string;
  render: (row: T) => ReactNode;
  defaultVisible?: boolean;
  locked?: boolean;
  align?: 'left' | 'right';
  cellClassName?: string;
}

type ColumnOption = Pick<TableColumn<never>, 'id' | 'label' | 'group' | 'locked'>;

interface Props {
  columns: ColumnOption[];
  groups: readonly string[];
  visibleIds: string[];
  defaultIds: string[];
  onChange: (ids: string[]) => void;
}

export function isSameSelection(ids: string[], reference: string[]) {
  return ids.length === reference.length && reference.every(id => ids.includes(id));
}

function normalize(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function ColumnPicker({ columns, groups, visibleIds, defaultIds, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  const visible = useMemo(() => new Set(visibleIds), [visibleIds]);
  const isShown = (col: ColumnOption) => col.locked || visible.has(col.id);
  const shownCount = columns.filter(isShown).length;
  const customized = !isSameSelection(visibleIds, defaultIds);

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const grouped = useMemo(() => {
    const q = normalize(search.trim());
    const filtered = q ? columns.filter(c => normalize(c.label).includes(q)) : columns;
    return groups
      .map(group => ({ group, columns: filtered.filter(c => c.group === group) }))
      .filter(g => g.columns.length > 0);
  }, [columns, groups, search]);

  const toggle = (col: ColumnOption) => {
    if (col.locked) return;
    onChange(visible.has(col.id) ? visibleIds.filter(id => id !== col.id) : [...visibleIds, col.id]);
  };

  const toggleGroup = (groupColumns: ColumnOption[]) => {
    const toggleable = groupColumns.filter(c => !c.locked);
    const allShown = toggleable.every(c => visible.has(c.id));
    const ids = new Set(visibleIds);
    for (const c of toggleable) {
      if (allShown) ids.delete(c.id); else ids.add(c.id);
    }
    onChange([...ids]);
  };

  const showAll = () => {
    const ids = new Set(visibleIds);
    for (const c of columns) if (!c.locked) ids.add(c.id);
    onChange([...ids]);
  };

  const close = () => {
    setOpen(false);
    setSearch('');
  };

  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className={`inline-flex items-center gap-2 rounded-xl border py-2.5 pl-3.5 pr-3 text-sm font-medium transition cursor-pointer ${
          customized
            ? 'border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100/70'
            : 'border-gray-200 bg-gray-50/80 text-gray-700 hover:bg-white'
        }`}
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m6-15v15m-10.875 0h15.75c.621 0 1.125-.504 1.125-1.125V5.625c0-.621-.504-1.125-1.125-1.125H4.125C3.504 4.5 3 5.004 3 5.625v12.75c0 .621.504 1.125 1.125 1.125Z" />
        </svg>
        Colonnes
        <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${customized ? 'bg-blue-600 text-white' : 'bg-gray-200/80 text-gray-600'}`}>
          {shownCount}
        </span>
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={close} />
          <div
            role="dialog"
            aria-label="Choisir les colonnes affichées"
            className="absolute left-0 z-30 mt-2 flex w-80 flex-col overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-xl shadow-gray-900/10 lg:left-auto lg:right-0"
          >
            <div className="border-b border-gray-100 p-3">
              <div className="mb-2.5 flex items-center justify-between px-1">
                <p className="text-sm font-semibold text-gray-900">Colonnes affichées</p>
                <span className="text-xs text-gray-400">{shownCount} sur {columns.length}</span>
              </div>
              <div className="relative">
                <svg className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                </svg>
                <input
                  ref={searchRef}
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Rechercher un champ..."
                  className="w-full rounded-lg border border-gray-200 bg-gray-50/80 py-2 pl-9 pr-3 text-sm placeholder-gray-400 outline-none transition focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
            </div>

            <div className="max-h-[360px] overflow-y-auto p-1.5">
              {grouped.length === 0 ? (
                <p className="px-3 py-8 text-center text-sm text-gray-400">Aucun champ ne correspond à « {search} »</p>
              ) : grouped.map(({ group, columns: groupColumns }) => {
                const toggleable = groupColumns.filter(c => !c.locked);
                const allShown = toggleable.length > 0 && toggleable.every(c => visible.has(c.id));
                return (
                  <div key={group} className="mb-1 last:mb-0">
                    <div className="flex items-center justify-between px-2.5 pb-1 pt-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">{group}</p>
                      {toggleable.length > 1 && (
                        <button
                          type="button"
                          onClick={() => toggleGroup(groupColumns)}
                          className="text-[11px] font-medium text-blue-600 hover:text-blue-800 cursor-pointer"
                        >
                          {allShown ? 'Tout masquer' : 'Tout afficher'}
                        </button>
                      )}
                    </div>
                    {groupColumns.map(col => (
                      <label
                        key={col.id}
                        className={`flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm transition ${
                          col.locked ? 'cursor-default text-gray-400' : 'cursor-pointer text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isShown(col)}
                          disabled={col.locked}
                          onChange={() => toggle(col)}
                          className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500 cursor-pointer disabled:cursor-default disabled:opacity-50"
                        />
                        <span className="flex-1 truncate">{col.label}</span>
                        {col.locked && (
                          <svg className="h-3.5 w-3.5 text-gray-300" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" aria-label="Toujours affichée">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z" />
                          </svg>
                        )}
                      </label>
                    ))}
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between border-t border-gray-100 bg-gray-50/50 px-3 py-2.5">
              <button
                type="button"
                onClick={() => onChange(defaultIds)}
                disabled={!customized}
                className="text-xs font-medium text-gray-500 hover:text-gray-800 cursor-pointer disabled:cursor-default disabled:opacity-40"
              >
                Réinitialiser par défaut
              </button>
              <button
                type="button"
                onClick={showAll}
                disabled={shownCount === columns.length}
                className="text-xs font-semibold text-blue-600 hover:text-blue-800 cursor-pointer disabled:cursor-default disabled:opacity-40"
              >
                Tout afficher
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
