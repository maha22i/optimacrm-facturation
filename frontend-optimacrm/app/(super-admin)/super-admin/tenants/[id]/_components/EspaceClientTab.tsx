'use client';

import { useMemo, useState } from 'react';
import type { TenantPortalAccount } from '@/lib/types';
import {
  ActionButton, Card, CardHeader, ICONE_CLE, INPUT_CLASS, STATUT_COMPTE, formatDateHeure, statutCompte,
  type StatutCompte,
} from '../../../_components/shared';
import { useLienReinitialisation } from './useLienReinitialisation';

const FILTRES: { key: StatutCompte | ''; label: string }[] = [
  { key: '', label: 'Tous' },
  { key: 'actif', label: 'Actifs' },
  { key: 'invitation', label: 'Invitation envoyée' },
  { key: 'expiree', label: 'Invitation expirée' },
  { key: 'inactif', label: 'Inactifs' },
];

function normaliser(value: string | null | undefined): string {
  return (value ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export default function EspaceClientTab({
  tenantId, portailUrl, comptes, nbClients,
}: {
  tenantId: string;
  portailUrl: string;
  comptes: TenantPortalAccount[];
  nbClients: number;
}) {
  const lienReinit = useLienReinitialisation(tenantId);
  const [recherche, setRecherche] = useState('');
  const [filtre, setFiltre] = useState<StatutCompte | ''>('');
  const [copie, setCopie] = useState(false);

  const comptesAvecStatut = useMemo(
    () => comptes.map((c) => ({ compte: c, statut: statutCompte(c) })),
    [comptes],
  );

  const compteurs = useMemo(() => {
    const acc: Record<string, number> = { '': comptesAvecStatut.length };
    for (const { statut } of comptesAvecStatut) acc[statut] = (acc[statut] ?? 0) + 1;
    return acc;
  }, [comptesAvecStatut]);

  const visibles = useMemo(() => {
    const q = normaliser(recherche.trim());
    return comptesAvecStatut.filter(({ compte: c, statut }) => {
      if (filtre && statut !== filtre) return false;
      if (!q) return true;
      return [c.client_raison_sociale, c.numero_client, c.email, `${c.first_name} ${c.last_name}`]
        .some((v) => normaliser(v).includes(q));
    });
  }, [comptesAvecStatut, filtre, recherche]);

  async function copierUrl() {
    try {
      await navigator.clipboard.writeText(portailUrl);
      setCopie(true);
      setTimeout(() => setCopie(false), 2000);
    } catch {
      // Presse-papiers indisponible (contexte non sécurisé) : l'adresse reste sélectionnable.
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-5">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider">Adresse du portail client</p>
            <p className="mt-1 font-mono text-sm text-gray-900 truncate select-all">{portailUrl}</p>
            <p className="mt-1 text-xs text-gray-500">
              {comptes.length} compte{comptes.length > 1 ? 's' : ''} pour {nbClients} client{nbClients > 1 ? 's' : ''} dans le CRM.
              Les invitations se font depuis le CRM du tenant, page Espace client.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={copierUrl}
              className="rounded-lg border border-gray-300 px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
            >
              {copie ? 'Copiée' : 'Copier'}
            </button>
            <a
              href={`${portailUrl}/login`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800"
            >
              Ouvrir le portail
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
              </svg>
            </a>
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader
          title={`Comptes de l’espace client (${comptes.length})`}
          description="Clients du tenant qui ont accès au portail. Ils ne voient que leurs propres factures, devis, contrats et tickets."
        />

        <div className="flex flex-wrap items-center gap-3 px-6 py-4 border-b border-gray-100">
          <input
            type="search"
            placeholder="Rechercher un client, un email…"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            className={`${INPUT_CLASS} max-w-xs`}
          />
          <div className="flex flex-wrap gap-1.5">
            {FILTRES.map((f) => {
              const actif = filtre === f.key;
              const n = compteurs[f.key] ?? 0;
              if (f.key && n === 0) return null;
              return (
                <button
                  key={f.key || 'tous'}
                  type="button"
                  onClick={() => setFiltre(f.key)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    actif ? 'bg-slate-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  {f.label} <span className="font-semibold">{n}</span>
                </button>
              );
            })}
          </div>
        </div>

        {comptes.length === 0 ? (
          <div className="py-12 text-center text-sm text-gray-500">
            Aucun client n&apos;a encore été invité sur l&apos;espace client.
          </div>
        ) : visibles.length === 0 ? (
          <div className="py-12 text-center text-sm text-gray-500">Aucun compte ne correspond à la recherche.</div>
        ) : (
          <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50 sticky top-0">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Client</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Contact</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Statut</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Dernière connexion</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Ouvert le</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {visibles.map(({ compte: c, statut }) => (
                  <tr key={c.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4">
                      <div className="text-sm font-medium text-gray-900">{c.client_raison_sociale || 'Client supprimé'}</div>
                      {c.numero_client && <div className="text-xs text-gray-500 font-mono">{c.numero_client}</div>}
                    </td>
                    <td className="px-6 py-4">
                      <div className="text-sm text-gray-900">{c.first_name} {c.last_name}</div>
                      <div className="text-sm text-gray-500">{c.email}</div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUT_COMPTE[statut].className}`}>
                        {STATUT_COMPTE[statut].label}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{formatDateHeure(c.last_login_at)}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                      {new Date(c.created_at).toLocaleDateString('fr-FR')}
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap text-right">
                      {c.is_active && (
                        <ActionButton title="Envoyer un lien de réinitialisation du mot de passe" onClick={() => lienReinit.demander(c, 'portail')}>
                          <path strokeLinecap="round" strokeLinejoin="round" d={ICONE_CLE} />
                        </ActionButton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {lienReinit.rendu}
    </div>
  );
}
