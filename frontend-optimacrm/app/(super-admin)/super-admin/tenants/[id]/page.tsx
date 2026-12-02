'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { api } from '@/lib/api';
import type { ApiResponse, TenantDetail, TenantDetailedStats } from '@/lib/types';
import {
  MODULES_CONFIG, STATUT_BADGE, STATUT_DOT, STATUT_LABEL, Spinner, extractErrorMessage, isModuleActive,
} from '../../_components/shared';
import TenantTabs, { TENANT_TABS, type TenantTab } from './_components/TenantTabs';
import OverviewTab from './_components/OverviewTab';
import EquipeTab from './_components/EquipeTab';
import EspaceClientTab from './_components/EspaceClientTab';
import ModulesTab from './_components/ModulesTab';
import JournalTab from './_components/JournalTab';
import ParametresTab from './_components/ParametresTab';

// L'onglet courant est gardé dans le hash (#equipe…) pour survivre à un
// rafraîchissement et pouvoir partager un lien direct.
function tabFromHash(): TenantTab {
  if (typeof window === 'undefined') return 'apercu';
  const hash = window.location.hash.slice(1) as TenantTab;
  return TENANT_TABS.includes(hash) ? hash : 'apercu';
}

export default function TenantDetailPage() {
  const params = useParams();
  const id = params.id as string;

  const [tenant, setTenant] = useState<TenantDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState<TenantTab>('apercu');

  // Stats détaillées — endpoint séparé (GET .../stats) pour ne pas alourdir
  // le chargement principal. Erreur isolée : un échec ici n'empêche pas
  // d'afficher le reste du détail tenant.
  const [detailedStats, setDetailedStats] = useState<TenantDetailedStats | null>(null);
  const [statsError, setStatsError] = useState('');

  const [statutSaving, setStatutSaving] = useState(false);
  const [statutError, setStatutError] = useState('');

  useEffect(() => { setTab(tabFromHash()); }, []);

  function changeTab(next: TenantTab) {
    setTab(next);
    window.history.replaceState(null, '', next === 'apercu' ? window.location.pathname : `#${next}`);
  }

  const load = useCallback(async (silencieux = false) => {
    if (!silencieux) setLoading(true);
    setLoadError('');
    try {
      const res = await api.get<ApiResponse<TenantDetail>>(`/super-admin/tenants/${id}`);
      setTenant(res.data);
    } catch (err: unknown) {
      setLoadError(extractErrorMessage(err, 'Tenant introuvable'));
    } finally {
      if (!silencieux) setLoading(false);
    }
  }, [id]);

  const loadStats = useCallback(async () => {
    setStatsError('');
    try {
      const res = await api.get<ApiResponse<TenantDetailedStats>>(`/super-admin/tenants/${id}/stats`);
      setDetailedStats(res.data);
    } catch (err: unknown) {
      setStatsError(extractErrorMessage(err, 'Erreur lors du chargement des statistiques'));
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadStats(); }, [loadStats]);

  const applyPatch = useCallback((patch: Partial<TenantDetail>) => {
    setTenant((prev) => (prev ? { ...prev, ...patch } : prev));
  }, []);

  async function handleToggleStatut() {
    if (!tenant) return;
    const suspending = tenant.statut === 'actif';
    const verbe = suspending ? 'suspendre' : 'réactiver';
    if (!confirm(`Confirmer : ${verbe} le tenant "${tenant.nom}" ?\n${suspending ? 'Tous ses utilisateurs seront bloqués immédiatement.' : 'Ses utilisateurs retrouveront l\'accès immédiatement.'}`)) {
      return;
    }
    setStatutSaving(true);
    setStatutError('');
    try {
      const action = suspending ? 'suspend' : 'reactivate';
      const res = await api.post<ApiResponse<TenantDetail>>(`/super-admin/tenants/${id}/${action}`, {});
      applyPatch(res.data);
    } catch (err: unknown) {
      setStatutError(extractErrorMessage(err, 'Une erreur est survenue'));
    } finally {
      setStatutSaving(false);
    }
  }

  const backLink = (
    <Link
      href="/super-admin/tenants"
      className="mb-4 inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700 transition-colors"
    >
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5 3 12m0 0 7.5-7.5M3 12h18" />
      </svg>
      Retour aux tenants
    </Link>
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="animate-spin h-8 w-8 border-4 border-slate-800 border-t-transparent rounded-full" />
      </div>
    );
  }

  if (loadError || !tenant) {
    return (
      <div>
        {backLink}
        <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
          {loadError || 'Tenant introuvable'}
        </div>
      </div>
    );
  }

  const nbModulesActifs = MODULES_CONFIG.filter((m) => isModuleActive(tenant.modules_actifs, m.key)).length;

  return (
    <div>
      {backLink}

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div className="h-12 w-12 shrink-0 rounded-xl bg-slate-900 flex items-center justify-center text-lg font-bold text-amber-400">
            {tenant.nom[0]?.toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-gray-900 truncate">{tenant.nom}</h1>
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUT_BADGE[tenant.statut]}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${STATUT_DOT[tenant.statut]}`} />
                {STATUT_LABEL[tenant.statut] || tenant.statut}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-500">
              <span className="font-mono text-gray-600">{tenant.slug}</span>
              <a
                href={`${tenant.portail_url}/login`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:text-gray-800 hover:underline"
              >
                {tenant.portail_url.replace(/^https?:\/\//, '')}
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
                </svg>
              </a>
              <span>Créé le {new Date(tenant.created_at).toLocaleDateString('fr-FR')}</span>
            </div>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <button
            onClick={handleToggleStatut}
            disabled={statutSaving}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-colors disabled:opacity-50 cursor-pointer ${
              tenant.statut === 'actif'
                ? 'border border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                : 'border border-green-200 bg-green-50 text-green-700 hover:bg-green-100'
            }`}
          >
            {statutSaving && <Spinner className="h-4 w-4 border-2 border-current border-t-transparent" />}
            {tenant.statut === 'actif' ? 'Suspendre le tenant' : 'Réactiver le tenant'}
          </button>
          {statutError && <p className="text-xs text-red-600">{statutError}</p>}
        </div>
      </div>

      <TenantTabs
        active={tab}
        onChange={changeTab}
        counts={{
          equipe: tenant.users.length,
          'espace-client': tenant.comptes_portail.length,
          modules: `${nbModulesActifs}/${MODULES_CONFIG.length}`,
        }}
      />

      {tab === 'apercu' && (
        <OverviewTab tenant={tenant} detailedStats={detailedStats} statsError={statsError} onNavigate={changeTab} />
      )}
      {tab === 'equipe' && <EquipeTab tenantId={tenant.id} users={tenant.users} onChanged={() => load(true)} />}
      {tab === 'espace-client' && (
        <EspaceClientTab tenantId={tenant.id} portailUrl={tenant.portail_url} comptes={tenant.comptes_portail} nbClients={tenant.stats.clients} />
      )}
      {tab === 'modules' && <ModulesTab tenant={tenant} onUpdated={applyPatch} />}
      {tab === 'journal' && <JournalTab tenantId={tenant.id} />}
      {tab === 'parametres' && <ParametresTab tenant={tenant} onUpdated={applyPatch} />}
    </div>
  );
}
