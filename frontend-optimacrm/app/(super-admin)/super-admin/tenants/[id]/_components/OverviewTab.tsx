import type { ReactNode } from 'react';
import { formatMontant } from '@/lib/utils/formatNumber';
import type { TenantDetail, TenantDetailedStats, UserRole } from '@/lib/types';
import {
  Alert, MODULES_CONFIG, ROLE_LABELS, StatTile, formatDateHeure, isModuleActive, statutCompte,
} from '../../../_components/shared';
import type { TenantTab } from './TenantTabs';

const ROLE_LABELS_PLURIEL: Record<UserRole, string> = {
  admin: 'Administrateurs',
  user: 'Utilisateurs',
  admin_technique: 'Admins Techniques',
  technicien: 'Techniciens',
  super_admin: 'Super Admins',
  client: 'Clients',
};

// Libellés lisibles pour les clés brutes de `factures.statut` renvoyées par
// factures_par_statut (cf. superAdmin.service.js#getTenantDetailedStats).
const FACTURE_STATUT_LABELS: Record<string, string> = {
  'Brouillon': 'Brouillon',
  'Validée': 'Validée',
  'Envoyée': 'Envoyée',
  'Payée': 'Payée',
  'Partiellement payée': 'Part. payée',
  'En retard': 'En retard',
  'Annulée': 'Annulée',
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">{title}</h2>
      {children}
    </section>
  );
}

function LinkTile({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group text-left rounded-xl transition-shadow hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 cursor-pointer"
    >
      {children}
    </button>
  );
}

function pluriel(n: number, singulier: string, pluriel = `${singulier}s`) {
  return `${n} ${n > 1 ? pluriel : singulier}`;
}

export default function OverviewTab({
  tenant, detailedStats, statsError, onNavigate,
}: {
  tenant: TenantDetail;
  detailedStats: TenantDetailedStats | null;
  statsError: string;
  onNavigate: (tab: TenantTab) => void;
}) {
  const rolesEquipe = tenant.users.reduce<Partial<Record<UserRole, number>>>((acc, u) => {
    acc[u.role] = (acc[u.role] ?? 0) + 1;
    return acc;
  }, {});
  const detailRoles = Object.entries(rolesEquipe)
    .map(([role, n]) => `${n} ${(n > 1 ? ROLE_LABELS_PLURIEL : ROLE_LABELS)[role as UserRole] ?? role}`)
    .join(' · ');

  const comptes = tenant.comptes_portail.map(statutCompte);
  const comptesActifs = comptes.filter((s) => s === 'actif').length;
  const comptesEnAttente = comptes.filter((s) => s === 'invitation' || s === 'expiree').length;
  const clientsSansCompte = Math.max(0, tenant.stats.clients - tenant.comptes_portail.length);

  const modulesActifs = MODULES_CONFIG.filter((m) => isModuleActive(tenant.modules_actifs, m.key));

  return (
    <div className="space-y-8">
      <Section title="Accès">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <LinkTile onClick={() => onNavigate('equipe')}>
            <StatTile
              label="Équipe du tenant"
              value={tenant.users.length}
              hint={detailRoles || 'Aucun membre'}
            />
          </LinkTile>
          <LinkTile onClick={() => onNavigate('espace-client')}>
            <StatTile
              label="Comptes espace client"
              value={tenant.comptes_portail.length}
              hint={tenant.comptes_portail.length === 0
                ? 'Aucun client invité'
                : `${pluriel(comptesActifs, 'actif')} · ${pluriel(comptesEnAttente, 'invitation')} en attente`}
            />
          </LinkTile>
          <StatTile
            label="Dernière activité"
            value={<span className="text-xl">{formatDateHeure(detailedStats?.derniere_activite)}</span>}
            hint={`${pluriel(clientsSansCompte, 'client')} sans espace client`}
          />
        </div>
      </Section>

      {statsError ? (
        <Alert tone="error">{statsError}</Alert>
      ) : !detailedStats ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-[98px] bg-gray-50 rounded-xl border border-gray-100 animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          <Section title="Activité commerciale">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <StatTile label="CA HT" value={`${formatMontant(detailedStats.ca_ht)} €`} hint="Hors brouillons et annulées" />
              <StatTile label="CA TTC" value={`${formatMontant(detailedStats.ca_ttc)} €`} hint="Hors brouillons et annulées" />
              <StatTile label="Factures" value={tenant.stats.factures} />
              <StatTile label="Clients" value={tenant.stats.clients} />
            </div>
            {Object.keys(detailedStats.factures_par_statut).length > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className="text-xs text-gray-500 mr-1">Factures par statut :</span>
                {Object.entries(detailedStats.factures_par_statut).map(([statut, count]) => (
                  <span key={statut} className="inline-flex items-center gap-1.5 rounded-full bg-white border border-gray-200 px-3 py-1 text-xs font-medium text-gray-700">
                    {FACTURE_STATUT_LABELS[statut] || statut}
                    <span className="font-bold">{count}</span>
                  </span>
                ))}
              </div>
            )}
          </Section>

          <Section title="Opérations">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <StatTile label="Devis" value={detailedStats.devis} />
              <StatTile label="Contrats" value={detailedStats.contrats} />
              <StatTile label="Tickets" value={detailedStats.tickets} />
            </div>
          </Section>
        </>
      )}

      <Section title="Modules">
        <div className="bg-white rounded-xl border border-gray-200 p-5 flex flex-wrap items-center gap-2">
          {MODULES_CONFIG.map((m) => {
            const actif = modulesActifs.includes(m);
            return (
              <span
                key={m.key}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
                  actif ? 'bg-slate-900 text-white' : 'bg-gray-100 text-gray-400 line-through'
                }`}
              >
                {m.label}
              </span>
            );
          })}
          <button
            type="button"
            onClick={() => onNavigate('modules')}
            className="ml-auto text-xs font-medium text-slate-700 hover:text-slate-900 hover:underline cursor-pointer"
          >
            Gérer les modules →
          </button>
        </div>
      </Section>
    </div>
  );
}
