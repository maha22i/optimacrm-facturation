'use client';

import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import type { ChampConfig } from '@/lib/types';
import {
  CONTRAT_EXPORT_GROUPS,
  exportColumnsWithChamps,
  type ContratExportColumn,
} from './contratExportColumns';

const TYPE_OPTIONS = [
  { value: '', label: 'Tous les types' },
  { value: 'Copieur', label: 'Copieur' },
  { value: 'Telephonie', label: 'Téléphonie' },
  { value: 'Informatique', label: 'Informatique' },
  { value: 'Securite', label: 'Sécurité' },
] as const;

type ContractType = (typeof TYPE_OPTIONS)[number]['value'];

function typeLabel(value: string) {
  return TYPE_OPTIONS.find(option => option.value === value)?.label || value;
}

function normalize(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

type Props = {
  champs: ChampConfig[];
  listType: string;
  listStatut: string;
  listSearch: string;
  showPerimeter: boolean;
  onClose: () => void;
};

export function ExportContratsModal({ champs, listType, listStatut, listSearch, showPerimeter, onClose }: Props) {
  const [format, setFormat] = useState<'xlsx' | 'csv'>('xlsx');
  const [exportType, setExportType] = useState<ContractType>('');
  const [pickingColumns, setPickingColumns] = useState(false);
  const [columnIds, setColumnIds] = useState<string[]>([]);
  const [columnSearch, setColumnSearch] = useState('');
  const [includeLignes, setIncludeLignes] = useState(true);
  const [includeMachines, setIncludeMachines] = useState(true);
  const [applyFilters, setApplyFilters] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  const columns = useMemo(() => exportColumnsWithChamps(champs), [champs]);
  const selectedIds = useMemo(() => {
    if (!pickingColumns) return columns.map(column => column.id);
    const chosen = new Set(columnIds);
    return columns.filter(column => column.locked || chosen.has(column.id)).map(column => column.id);
  }, [pickingColumns, columnIds, columns]);
  const allColumnsSelected = !pickingColumns || columns.every(column => selectedIds.includes(column.id));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !exporting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [exporting, onClose]);

  const isChecked = (column: ContratExportColumn) => column.locked || !pickingColumns || columnIds.includes(column.id);

  const applySelection = (ids: Iterable<string>) => {
    const next = new Set(ids);
    for (const column of columns) if (column.locked) next.add(column.id);
    const complete = columns.every(column => next.has(column.id));
    setColumnIds([...next]);
    setPickingColumns(!complete);
  };

  const startPicking = () => {
    setColumnIds(columns.map(column => column.id));
    setPickingColumns(true);
    setColumnSearch('');
  };

  const toggleColumn = (column: ContratExportColumn) => {
    if (column.locked) return;
    const base = pickingColumns ? columnIds : columns.map(item => item.id);
    const next = new Set(base);
    if (next.has(column.id)) next.delete(column.id);
    else next.add(column.id);
    applySelection(next);
  };

  const toggleGroup = (groupColumns: ContratExportColumn[]) => {
    const toggleable = groupColumns.filter(column => !column.locked);
    const allOn = toggleable.every(column => isChecked(column));
    const next = new Set(pickingColumns ? columnIds : columns.map(column => column.id));
    for (const column of columns) if (column.locked) next.add(column.id);
    for (const column of toggleable) {
      if (allOn) next.delete(column.id);
      else next.add(column.id);
    }
    applySelection(next);
  };

  const handleExport = async () => {
    setExporting(true);
    setError('');
    try {
      const params = new URLSearchParams({ format });
      if (format === 'xlsx') {
        if (includeLignes) params.set('lignes', '1');
        if (includeMachines) params.set('machines', '1');
      }
      const type = exportType || (applyFilters ? listType : '');
      if (type) params.set('type_contrat', type);
      if (applyFilters) {
        if (listStatut) params.set('statut', listStatut);
        if (listSearch) params.set('search', listSearch);
      }
      if (allColumnsSelected) {
        params.set('colonnes', '*');
      } else {
        for (const id of selectedIds) params.append('colonnes', id);
      }
      await api.download(`/contrats/export?${params}`);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l\'export');
    } finally {
      setExporting(false);
    }
  };

  const query = normalize(columnSearch.trim());
  const visibleColumns = query
    ? columns.filter(column => normalize(column.label).includes(query))
    : columns;
  const grouped = CONTRAT_EXPORT_GROUPS
    .map(group => ({ group, columns: visibleColumns.filter(column => column.group === group) }))
    .filter(group => group.columns.length > 0);

  const resolvedType = exportType || (applyFilters ? listType : '');
  const perimeterDetails = [
    !exportType && listType ? `Type : ${typeLabel(listType)}` : '',
    listStatut ? `Statut : ${listStatut}` : '',
    listSearch ? `"${listSearch}"` : '',
  ].filter(Boolean).join(' + ');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-contrats-title"
        className="bg-white rounded-2xl shadow-2xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden"
      >
        <div className="bg-gradient-to-r from-blue-50 to-indigo-50 p-6 flex items-center gap-4 shrink-0">
          <div className="h-12 w-12 rounded-full bg-blue-100 flex items-center justify-center shrink-0">
            <svg className="h-6 w-6 text-blue-600" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
            </svg>
          </div>
          <div>
            <h3 id="export-contrats-title" className="text-lg font-bold text-gray-900">Exporter les contrats</h3>
            <p className="text-sm text-gray-500 mt-0.5">Type, colonnes et format du fichier</p>
          </div>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">Format du fichier</label>
            <div className="flex gap-3">
              {(['xlsx', 'csv'] as const).map(fmt => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setFormat(fmt)}
                  className={`flex-1 flex items-center gap-3 rounded-xl border-2 p-3.5 transition cursor-pointer text-left ${format === fmt ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:border-gray-300'}`}
                >
                  <div className={`h-10 w-10 rounded-lg flex items-center justify-center shrink-0 ${format === fmt ? 'bg-blue-100' : 'bg-gray-100'}`}>
                    <svg className={`h-5 w-5 ${format === fmt ? 'text-blue-600' : 'text-gray-500'}`} fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z" />
                    </svg>
                  </div>
                  <div>
                    <p className={`text-sm font-semibold ${format === fmt ? 'text-blue-700' : 'text-gray-700'}`}>{fmt === 'xlsx' ? 'Excel (.xlsx)' : 'CSV (.csv)'}</p>
                    <p className="text-xs text-gray-400">{fmt === 'xlsx' ? 'Détail, contrats, lignes, machines' : 'Détail complet en texte'}</p>
                  </div>
                </button>
              ))}
            </div>
            {format === 'csv' && (
              <p className="mt-2 text-xs text-gray-400">
                {allColumnsSelected
                  ? 'Le CSV contient une ligne par facturation, avec la machine, le coût copie noir et blanc, le coût copie couleur et les services associés.'
                  : 'Le CSV contient les colonnes de contrats choisies. Le détail des machines est dans le fichier complet.'}
              </p>
            )}
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">Type de contrat</label>
            <div className="grid grid-cols-2 gap-2">
              {TYPE_OPTIONS.map(option => {
                const selected = exportType === option.value;
                return (
                  <button
                    key={option.value || 'tous'}
                    type="button"
                    onClick={() => setExportType(option.value)}
                    className={`rounded-xl border-2 px-3 py-2.5 text-sm font-medium transition cursor-pointer ${option.value === '' ? 'col-span-2' : ''} ${selected ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-700 hover:border-gray-300'}`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-gray-400">
              {exportType
                ? `Uniquement les contrats ${typeLabel(exportType)}.`
                : applyFilters && listType
                  ? `Le filtre de la liste conserve les contrats ${typeLabel(listType)}.`
                  : 'Copieur, téléphonie, informatique et sécurité.'}
            </p>
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">Colonnes</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => { setPickingColumns(false); setColumnSearch(''); }}
                className={`rounded-xl border-2 px-3.5 py-3 text-left transition cursor-pointer ${!pickingColumns ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:border-gray-300'}`}
              >
                <p className={`text-sm font-semibold ${!pickingColumns ? 'text-blue-700' : 'text-gray-700'}`}>Toutes les colonnes</p>
                <p className="text-xs text-gray-400 mt-0.5">Lignes, machines, coûts copie, services</p>
              </button>
              <button
                type="button"
                onClick={() => { if (!pickingColumns) startPicking(); }}
                className={`rounded-xl border-2 px-3.5 py-3 text-left transition cursor-pointer ${pickingColumns ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:border-gray-300'}`}
              >
                <p className={`text-sm font-semibold ${pickingColumns ? 'text-blue-700' : 'text-gray-700'}`}>Choisir les colonnes</p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {pickingColumns ? `${selectedIds.length} sélectionnée${selectedIds.length > 1 ? 's' : ''}` : 'Cocher celles à garder'}
                </p>
              </button>
            </div>
            {!pickingColumns && (
              <p className="mt-2 text-xs text-gray-400">
                La première feuille, Détail, contient chaque ligne de facturation avec la machine, le coût copie noir et blanc, le coût copie couleur, les forfaits, les compteurs et chaque service associé. Les feuilles Contrats, Lignes et Machines suivent.
              </p>
            )}
            {pickingColumns && (
              <div className="mt-3 rounded-xl border border-gray-200 overflow-hidden">
                <div className="border-b border-gray-100 p-2.5">
                  <input
                    type="text"
                    value={columnSearch}
                    onChange={event => setColumnSearch(event.target.value)}
                    placeholder="Rechercher une colonne..."
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 placeholder-gray-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20 outline-none"
                  />
                </div>
                <div className="max-h-56 overflow-y-auto">
                  {grouped.length === 0 ? (
                    <p className="px-3 py-6 text-center text-sm text-gray-400">Aucune colonne</p>
                  ) : grouped.map(group => {
                    const toggleable = group.columns.filter(column => !column.locked);
                    const allOn = toggleable.length > 0 && toggleable.every(column => isChecked(column));
                    return (
                      <div key={group.group} className="border-b border-gray-100 last:border-b-0">
                        <div className="sticky top-0 z-10 flex items-center justify-between bg-gray-50/95 px-3 py-1.5">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">{group.group}</p>
                          {toggleable.length > 0 && !query && (
                            <button
                              type="button"
                              onClick={() => toggleGroup(group.columns)}
                              className="text-[11px] font-medium text-blue-600 hover:text-blue-800 cursor-pointer"
                            >
                              {allOn ? 'Retirer' : 'Tout'}
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2">
                          {group.columns.map(column => (
                            <label
                              key={column.id}
                              className={`flex items-center gap-2.5 px-3 py-2 ${column.locked ? 'cursor-default' : 'cursor-pointer hover:bg-gray-50'}`}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked(column)}
                                disabled={column.locked}
                                onChange={() => toggleColumn(column)}
                                className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500 disabled:opacity-60"
                              />
                              <span className={`text-sm ${column.locked ? 'text-gray-400' : 'text-gray-700'}`}>{column.label}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">Données à inclure</label>
            <div className="space-y-2">
              <label className="flex items-center gap-3 rounded-lg bg-gray-50 px-4 py-3">
                <input type="checkbox" checked disabled className="h-4 w-4 rounded border-gray-300 text-blue-600" />
                <div>
                  <p className="text-sm font-medium text-gray-700">Informations contrats</p>
                  <p className="text-xs text-gray-400">Feuille principale, selon les colonnes choisies</p>
                </div>
              </label>
              {format === 'xlsx' && (
                <>
                  <label className={`flex items-center gap-3 rounded-lg bg-gray-50 px-4 py-3 ${allColumnsSelected ? '' : 'cursor-pointer hover:bg-gray-100'} transition`}>
                    <input type="checkbox" checked={allColumnsSelected || includeLignes} disabled={allColumnsSelected} onChange={event => setIncludeLignes(event.target.checked)} className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500 cursor-pointer disabled:cursor-default" />
                    <div>
                      <p className="text-sm font-medium text-gray-700">Lignes de facturation</p>
                      <p className="text-xs text-gray-400">Désignation, quantité, prix, machine, coûts copie et services</p>
                    </div>
                  </label>
                  <label className={`flex items-center gap-3 rounded-lg bg-gray-50 px-4 py-3 ${allColumnsSelected ? '' : 'cursor-pointer hover:bg-gray-100'} transition`}>
                    <input type="checkbox" checked={allColumnsSelected || includeMachines} disabled={allColumnsSelected} onChange={event => setIncludeMachines(event.target.checked)} className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500 cursor-pointer disabled:cursor-default" />
                    <div>
                      <p className="text-sm font-medium text-gray-700">Machines / Équipements</p>
                      <p className="text-xs text-gray-400">N° série, coût copie noir et blanc, coût copie couleur, forfaits, services associés</p>
                    </div>
                  </label>
                </>
              )}
            </div>
          </div>

          {showPerimeter && (
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">Périmètre</label>
              <div className="space-y-2">
                <label className="flex items-center gap-3 rounded-lg bg-gray-50 px-4 py-3 cursor-pointer hover:bg-gray-100 transition">
                  <input type="radio" name="export-perimetre" checked={!applyFilters} onChange={() => setApplyFilters(false)} className="h-4 w-4 border-gray-300 text-blue-600 cursor-pointer" />
                  <div>
                    <p className="text-sm font-medium text-gray-700">Tous les contrats</p>
                    <p className="text-xs text-gray-400">Exporter la totalité</p>
                  </div>
                </label>
                <label className="flex items-center gap-3 rounded-lg bg-gray-50 px-4 py-3 cursor-pointer hover:bg-gray-100 transition">
                  <input type="radio" name="export-perimetre" checked={applyFilters} onChange={() => setApplyFilters(true)} className="h-4 w-4 border-gray-300 text-blue-600 cursor-pointer" />
                  <div>
                    <p className="text-sm font-medium text-gray-700">Avec les filtres actifs</p>
                    <p className="text-xs text-gray-400">{perimeterDetails || 'Filtres de la liste'}</p>
                  </div>
                </label>
              </div>
            </div>
          )}

          {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-gray-100 px-6 py-4 bg-gray-50/50 shrink-0">
          <p className="text-xs text-gray-400 min-w-0">
            {resolvedType ? typeLabel(resolvedType) : 'Tous les types'}
            {' · '}
            {allColumnsSelected ? 'toutes les colonnes' : `${selectedIds.length} colonne${selectedIds.length > 1 ? 's' : ''}`}
          </p>
          <div className="flex items-center gap-3 shrink-0">
            <button type="button" onClick={onClose} disabled={exporting} className="rounded-xl border border-gray-200 bg-white px-5 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-50 transition cursor-pointer disabled:opacity-60">Annuler</button>
            <button
              type="button"
              onClick={handleExport}
              disabled={exporting || selectedIds.length === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-500/25 hover:from-blue-700 hover:to-indigo-700 transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {exporting ? (
                <><span className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full" />Export en cours...</>
              ) : (
                <>
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
                  </svg>
                  Télécharger
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
