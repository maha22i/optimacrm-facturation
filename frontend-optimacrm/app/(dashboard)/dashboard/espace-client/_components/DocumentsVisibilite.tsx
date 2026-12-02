'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

type DocType = 'factures' | 'contrats' | 'devis';
type Visibilite = 'tous' | 'visibles' | 'masques';

interface PortalDocument {
  id: number;
  numero: string | null;
  date: string | null;
  montant: string | null;
  statut: string;
  libelle: string | null;
  visible_portail: boolean;
}

interface DocumentsRes {
  success: boolean;
  data: PortalDocument[];
  masques: number;
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface PortalClient {
  id: number;
  raison_sociale: string;
}

const TYPE_TABS: { key: DocType; label: string }[] = [
  { key: 'factures', label: 'Factures' },
  { key: 'contrats', label: 'Contrats' },
  { key: 'devis', label: 'Devis' },
];

const LIBELLE_HEADER: Record<DocType, string> = {
  factures: 'Période',
  contrats: 'Type',
  devis: 'Objet',
};

const MONTANT_HEADER: Record<DocType, string> = {
  factures: 'Total TTC',
  contrats: 'Loyer HT',
  devis: 'Total TTC',
};

function formatDate(d: string | null) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('fr-FR');
}

function formatMontant(v: string | null) {
  if (v === null || v === undefined) return '—';
  return parseFloat(v).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
}

export default function DocumentsVisibilite({ clients }: { clients: PortalClient[] }) {
  const { user } = useAuth();
  const contratsModuleActive = user?.modules_actifs?.contrats !== false;
  const tabs = useMemo(
    () => TYPE_TABS.filter(t => t.key !== 'contrats' || contratsModuleActive),
    [contratsModuleActive],
  );

  const [clientId, setClientId] = useState<number | null>(clients[0]?.id ?? null);
  const [type, setType] = useState<DocType>('factures');
  const [visibilite, setVisibilite] = useState<Visibilite>('tous');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [docs, setDocs] = useState<PortalDocument[]>([]);
  const [masques, setMasques] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    if (clientId === null && clients.length > 0) setClientId(clients[0].id);
  }, [clients, clientId]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const load = useCallback(async () => {
    if (!clientId) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '20' });
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (visibilite !== 'tous') params.set('visibilite', visibilite);
      const res = await api.get<DocumentsRes>(`/espace-client/clients/${clientId}/documents/${type}?${params}`);
      setDocs(res.data);
      setMasques(res.masques);
      setTotalPages(res.pagination.totalPages || 1);
    } catch (err) {
      setDocs([]);
      setToast({ message: err instanceof Error ? err.message : 'Erreur de chargement', type: 'error' });
    }
    setLoading(false);
  }, [clientId, type, page, debouncedSearch, visibilite]);

  useEffect(() => { load(); }, [load]);

  async function toggle(doc: PortalDocument) {
    const visible = !doc.visible_portail;
    setSavingId(doc.id);
    try {
      await api.put(`/espace-client/documents/${type}/${doc.id}/visibilite`, { visible_portail: visible });
      setDocs(prev => prev.map(d => (d.id === doc.id ? { ...d, visible_portail: visible } : d)));
      setMasques(m => m + (visible ? -1 : 1));
      setToast({
        message: visible ? `${doc.numero ?? 'Document'} visible sur le portail` : `${doc.numero ?? 'Document'} masqué du portail`,
        type: 'success',
      });
      if (visibilite !== 'tous') load();
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : 'Erreur', type: 'error' });
    }
    setSavingId(null);
  }

  if (clients.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm px-4 py-10 text-center text-sm text-gray-400">
        Aucun client n&apos;a encore de compte sur le portail. Creez un compte pour gerer les documents qu&apos;il peut voir.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {toast && (
        <div className={`fixed bottom-6 right-6 z-50 rounded-2xl px-5 py-3.5 text-sm font-semibold shadow-xl ${
          toast.type === 'success' ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'
        }`}>
          {toast.message}
        </div>
      )}

      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 flex flex-wrap items-end gap-4">
        <div className="min-w-[240px]">
          <label className="block text-xs font-medium text-gray-500 mb-1">Client</label>
          <select
            value={clientId ?? ''}
            onChange={e => { setClientId(parseInt(e.target.value)); setPage(1); }}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
          >
            {clients.map(c => <option key={c.id} value={c.id}>{c.raison_sociale}</option>)}
          </select>
        </div>
        <div className="flex-1 min-w-[200px]">
          <label className="block text-xs font-medium text-gray-500 mb-1">Recherche</label>
          <input
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(1); }}
            placeholder="Rechercher par numero..."
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Affichage</label>
          <div className="inline-flex rounded-lg border border-gray-300 p-0.5 bg-gray-50">
            {([['tous', 'Tous'], ['visibles', 'Visibles'], ['masques', 'Masques']] as const).map(([key, label]) => (
              <button
                key={key}
                onClick={() => { setVisibilite(key); setPage(1); }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  visibilite === key ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="flex items-center gap-1 border-b border-gray-200 px-2">
          {tabs.map(t => (
            <button
              key={t.key}
              onClick={() => { setType(t.key); setPage(1); }}
              className={`px-4 py-3 text-sm font-medium border-b-2 -mb-px transition-colors ${
                type === t.key ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              {t.label}
            </button>
          ))}
          {masques > 0 && (
            <span className="ml-auto mr-2 text-xs text-gray-500">
              {masques} masque{masques > 1 ? 's' : ''} pour ce client
            </span>
          )}
        </div>

        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50">
              <th className="px-4 py-3 text-left font-medium text-gray-500">Numero</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">{LIBELLE_HEADER[type]}</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">Date</th>
              <th className="px-4 py-3 text-right font-medium text-gray-500">{MONTANT_HEADER[type]}</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">Statut</th>
              <th className="px-4 py-3 text-right font-medium text-gray-500">Visible sur le portail</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={i} className="border-b border-gray-50 animate-pulse">
                  {Array.from({ length: 6 }).map((_, j) => (
                    <td key={j} className="px-4 py-3"><div className="h-4 bg-gray-100 rounded w-20" /></td>
                  ))}
                </tr>
              ))
            ) : docs.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-gray-400">Aucun document</td>
              </tr>
            ) : (
              docs.map(d => (
                <tr key={d.id} className={`border-b border-gray-50 hover:bg-gray-50/50 ${d.visible_portail ? '' : 'bg-gray-50/70'}`}>
                  <td className={`px-4 py-3 font-medium ${d.visible_portail ? 'text-gray-900' : 'text-gray-400'}`}>{d.numero || '—'}</td>
                  <td className="px-4 py-3 text-gray-600 max-w-xs truncate">{d.libelle || '—'}</td>
                  <td className="px-4 py-3 text-gray-600">{formatDate(d.date)}</td>
                  <td className="px-4 py-3 text-right text-gray-900">{formatMontant(d.montant)}</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-600">{d.statut}</span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      role="switch"
                      aria-checked={d.visible_portail}
                      disabled={savingId === d.id}
                      onClick={() => toggle(d)}
                      title={d.visible_portail ? 'Masquer du portail' : 'Rendre visible sur le portail'}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors disabled:opacity-50 ${
                        d.visible_portail ? 'bg-blue-600' : 'bg-gray-300'
                      }`}
                    >
                      <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        d.visible_portail ? 'translate-x-5' : 'translate-x-0.5'
                      }`} />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 text-sm">
            <span className="text-gray-500">Page {page} / {totalPages}</span>
            <div className="flex gap-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage(p => p - 1)}
                className="px-3 py-1 border border-gray-300 rounded-lg disabled:opacity-40 hover:bg-gray-50"
              >
                Precedent
              </button>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage(p => p + 1)}
                className="px-3 py-1 border border-gray-300 rounded-lg disabled:opacity-40 hover:bg-gray-50"
              >
                Suivant
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
