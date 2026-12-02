import type { ReactNode } from 'react';
import type { TenantPortalAccount, UserRole } from '@/lib/types';

export const STATUT_BADGE: Record<string, string> = {
  actif: 'bg-green-50 text-green-700 ring-green-600/20',
  suspendu: 'bg-red-50 text-red-700 ring-red-600/20',
  inactif: 'bg-gray-100 text-gray-600 ring-gray-500/20',
};
export const STATUT_DOT: Record<string, string> = {
  actif: 'bg-green-500',
  suspendu: 'bg-red-500',
  inactif: 'bg-gray-400',
};
export const STATUT_LABEL: Record<string, string> = {
  actif: 'Actif',
  suspendu: 'Suspendu',
  inactif: 'Inactif',
};

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Administrateur',
  user: 'Utilisateur',
  admin_technique: 'Admin Technique',
  technicien: 'Technicien',
  super_admin: 'Super Admin',
  client: 'Client',
};

export const ROLE_BADGE: Partial<Record<UserRole, string>> = {
  admin: 'bg-purple-50 text-purple-700',
  admin_technique: 'bg-blue-50 text-blue-700',
  technicien: 'bg-green-50 text-green-700',
};

// Modules optionnels — Devis, Email et Dashboard restent des modules socle
// toujours actifs (route publique de signature sans contexte tenant, envoi
// transverse, page d'atterrissage), ces 7-là sont les seuls pilotables par
// le super-admin.
export const MODULES_CONFIG: { key: string; label: string; description: string }[] = [
  { key: 'tickets', label: 'Tickets & Planning', description: 'Support client, tickets par email et planification des interventions' },
  { key: 'sepa', label: 'Prélèvements SEPA', description: 'Génération des fichiers de prélèvement bancaire' },
  { key: 'parc_machines', label: 'Parc Machine', description: 'Suivi du parc installé et relevés de compteurs' },
  { key: 'contrats', label: 'Contrats', description: 'Gestion des contrats et facturation récurrente' },
  { key: 'catalogue', label: 'Catalogue', description: 'Catalogue produits, fournisseurs et marques' },
  { key: 'champs_perso', label: 'Champs personnalisés', description: 'Création de champs sur mesure (clients, devis, contrats)' },
  { key: 'journal', label: 'Journal d\u2019activité', description: 'Historique consultable des actions' },
];

// Sémantique opt-out : une clé absente ou différente de `false` = module
// actif — ne jamais tester `=== true`. Cf. lib/types.ts#Tenant.modules_actifs.
export function isModuleActive(modulesActifs: Record<string, boolean> | undefined, key: string): boolean {
  return modulesActifs?.[key] !== false;
}

export function extractErrorMessage(err: unknown, fallback: string): string {
  return err && typeof err === 'object' && 'message' in err
    ? (err as { message: string }).message
    : fallback;
}

export function formatDateHeure(value: string | null | undefined): string {
  if (!value) return 'Jamais';
  return new Date(value).toLocaleString('fr-FR', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

export function initiales(firstName: string, lastName: string): string {
  return `${firstName?.[0] ?? ''}${lastName?.[0] ?? ''}`.toUpperCase() || '?';
}

export type StatutCompte = 'actif' | 'invitation' | 'expiree' | 'inactif';

// Mêmes règles que la page Espace client du tenant (dashboard/espace-client).
export function statutCompte(a: TenantPortalAccount): StatutCompte {
  if (!a.is_active) return 'inactif';
  if (a.must_change_password) {
    const expiree = a.temp_password_expires_at && new Date(a.temp_password_expires_at) < new Date();
    return expiree ? 'expiree' : 'invitation';
  }
  return 'actif';
}

export const STATUT_COMPTE: Record<StatutCompte, { label: string; className: string }> = {
  actif: { label: 'Actif', className: 'bg-green-50 text-green-700 ring-green-600/20' },
  invitation: { label: 'Invitation envoyée', className: 'bg-amber-50 text-amber-700 ring-amber-600/20' },
  expiree: { label: 'Invitation expirée', className: 'bg-red-50 text-red-700 ring-red-600/20' },
  inactif: { label: 'Inactif', className: 'bg-gray-100 text-gray-600 ring-gray-500/20' },
};

export const INPUT_BASE =
  'rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-slate-500 focus:ring-1 focus:ring-slate-500 outline-none';
export const INPUT_CLASS = `w-full ${INPUT_BASE}`;

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`bg-white rounded-xl border border-gray-200 ${className}`}>{children}</div>;
}

export function CardHeader({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-gray-100">
      <div>
        <h2 className="text-sm font-semibold text-gray-800">{title}</h2>
        {description && <p className="text-xs text-gray-400 mt-0.5">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function StatTile({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider">{label}</p>
      <p className="mt-1 text-2xl font-bold text-gray-900">{value}</p>
      {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
    </div>
  );
}

/** Bouton icône de fin de ligne de tableau ; `children` = tracés SVG (24×24). */
export function ActionButton({ onClick, title, danger = false, children }: {
  onClick: () => void; title: string; danger?: boolean; children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      className={`rounded-md p-1.5 transition-colors cursor-pointer ${
        danger ? 'text-gray-400 hover:bg-red-50 hover:text-red-600' : 'text-gray-400 hover:bg-gray-100 hover:text-gray-700'
      }`}
    >
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor">{children}</svg>
    </button>
  );
}

export const ICONE_CLE = 'M15.75 5.25a3 3 0 0 1 3 3m3 0a6 6 0 0 1-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1 1 21.75 8.25Z';

export function Spinner({ className = 'h-4 w-4 border-2 border-white border-t-transparent' }: { className?: string }) {
  return <div className={`animate-spin rounded-full ${className}`} />;
}

export function Alert({ tone, children }: { tone: 'error' | 'success'; children: ReactNode }) {
  const cls = tone === 'error'
    ? 'bg-red-50 border-red-200 text-red-700'
    : 'bg-emerald-50 border-emerald-200 text-emerald-700';
  return <div className={`rounded-lg border px-3 py-2 text-sm ${cls}`}>{children}</div>;
}
