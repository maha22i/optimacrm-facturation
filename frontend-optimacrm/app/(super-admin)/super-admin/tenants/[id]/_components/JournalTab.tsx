'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { ApiResponse, Pagination, TenantActivityLog } from '@/lib/types';
import { Alert, Card, CardHeader, INPUT_BASE, extractErrorMessage, formatDateHeure } from '../../../_components/shared';

const LIMIT = 20;

export default function JournalTab({ tenantId }: { tenantId: string }) {
  // Filtres en texte libre (module/action) : contrairement au journal du
  // dashboard tenant, il n'y a pas de liste fixe de modules côté super-admin
  // (le module "super-admin" s'ajoute à tous les modules métier).
  const [logs, setLogs] = useState<TenantActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pagination, setPagination] = useState<Pagination>({ page: 1, limit: LIMIT, total: 0, totalPages: 1 });
  const [availableModules, setAvailableModules] = useState<string[]>([]);
  const [moduleFilter, setModuleFilter] = useState('');
  const [actionInput, setActionInput] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [dateDebut, setDateDebut] = useState('');
  const [dateFin, setDateFin] = useState('');

  // Debounce sur le champ action (ILIKE côté backend) : évite une requête
  // réseau à chaque frappe.
  useEffect(() => {
    const timer = setTimeout(() => setActionFilter(actionInput), 300);
    return () => clearTimeout(timer);
  }, [actionInput]);

  useEffect(() => {
    api.get<ApiResponse<string[]>>(`/super-admin/tenants/${tenantId}/activity-logs/modules`)
      .then((res) => setAvailableModules(res.data))
      .catch(() => { /* Non bloquant : le filtre reste sur "Tous les modules". */ });
  }, [tenantId]);

  const fetchLogs = useCallback(async (page = 1) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', String(LIMIT));
      if (moduleFilter) params.set('module', moduleFilter);
      if (actionFilter) params.set('action', actionFilter);
      if (dateDebut) params.set('date_debut', dateDebut);
      if (dateFin) params.set('date_fin', dateFin);

      const res = await api.get<{ data: TenantActivityLog[]; pagination: Pagination }>(
        `/super-admin/tenants/${tenantId}/activity-logs?${params}`,
      );
      setLogs(res.data);
      setPagination(res.pagination);
    } catch (err: unknown) {
      setError(extractErrorMessage(err, 'Erreur lors du chargement du journal'));
    } finally {
      setLoading(false);
    }
  }, [tenantId, moduleFilter, actionFilter, dateDebut, dateFin]);

  useEffect(() => { fetchLogs(1); }, [fetchLogs]);

  const filtresActifs = moduleFilter || actionInput || dateDebut || dateFin;

  return (
    <Card className="overflow-hidden">
      <CardHeader
        title="Journal d’activité"
        description="Actions effectuées dans ce tenant, tous utilisateurs confondus, y compris celles du super-admin."
      />

      <div className="px-6 py-4 border-b border-gray-100 flex flex-wrap gap-3">
        <select
          value={moduleFilter}
          onChange={(e) => setModuleFilter(e.target.value)}
          className={`${INPUT_BASE} flex-1 min-w-[160px] cursor-pointer`}
        >
          <option value="">Tous les modules</option>
          {availableModules.map((m) => (
            <option key={m} value={m}>{m}</option>
          ))}
        </select>
        <input
          type="text"
          placeholder="Filtrer par action (ex. email)"
          value={actionInput}
          onChange={(e) => setActionInput(e.target.value)}
          className={`${INPUT_BASE} flex-1 min-w-[160px]`}
        />
        <input
          type="date"
          aria-label="Date de début"
          value={dateDebut}
          onChange={(e) => setDateDebut(e.target.value)}
          className={INPUT_BASE}
        />
        <input
          type="date"
          aria-label="Date de fin"
          value={dateFin}
          onChange={(e) => setDateFin(e.target.value)}
          className={INPUT_BASE}
        />
        {filtresActifs && (
          <button
            type="button"
            onClick={() => { setModuleFilter(''); setActionInput(''); setActionFilter(''); setDateDebut(''); setDateFin(''); }}
            className="px-3 py-2 text-xs font-medium text-red-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
          >
            Réinitialiser
          </button>
        )}
      </div>

      {error && <div className="mx-6 mt-4"><Alert tone="error">{error}</Alert></div>}

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <div className="animate-spin h-6 w-6 border-4 border-slate-800 border-t-transparent rounded-full" />
        </div>
      ) : logs.length === 0 ? (
        <div className="py-10 text-center text-sm text-gray-500">Aucune activité pour l&apos;instant.</div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Date/Heure</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Utilisateur</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Module</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Action</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Description</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{formatDateHeure(log.created_at)}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{log.user_nom || 'Système'}</td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className="inline-flex rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-700">{log.module}</span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600">{log.action.replace(/_/g, ' ')}</td>
                    <td className="px-6 py-4 text-sm text-gray-700 max-w-md">{log.description}</td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                        log.statut === 'succes' ? 'text-green-700' : log.statut === 'erreur' ? 'text-red-600' : 'text-amber-600'
                      }`}>
                        <span className={`h-2 w-2 rounded-full ${
                          log.statut === 'succes' ? 'bg-green-500' : log.statut === 'erreur' ? 'bg-red-400' : 'bg-amber-400'
                        }`} />
                        {log.statut}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between px-6 py-4 border-t border-gray-200">
            <p className="text-xs text-gray-500">
              Page {pagination.page} sur {pagination.totalPages} — {pagination.total} entrée(s)
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => fetchLogs(pagination.page - 1)}
                disabled={pagination.page <= 1 || loading}
                className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                Précédent
              </button>
              <button
                type="button"
                onClick={() => fetchLogs(pagination.page + 1)}
                disabled={pagination.page >= pagination.totalPages || loading}
                className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                Suivant
              </button>
            </div>
          </div>
        </>
      )}
    </Card>
  );
}
