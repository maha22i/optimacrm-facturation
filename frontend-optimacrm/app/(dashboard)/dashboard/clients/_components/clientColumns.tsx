import type { TableColumn } from '@/components/ColumnPicker';
import type { Client, ClientChampPersonnalise, StatutClient } from '@/lib/types';

export const CLIENT_COLUMN_GROUPS = ['Identité', 'Coordonnées', 'Facturation', 'Bancaire', 'Suivi', 'Champs perso'] as const;

type ClientColumn = TableColumn<Client> & { group: (typeof CLIENT_COLUMN_GROUPS)[number] };

const STATUT_CONFIG: Record<StatutClient, { label: string; bg: string; text: string; dot: string }> = {
  ACTIF: { label: 'Actif', bg: 'bg-emerald-50', text: 'text-emerald-700', dot: 'bg-emerald-500' },
  PROSPECT: { label: 'Prospect', bg: 'bg-blue-50', text: 'text-blue-700', dot: 'bg-blue-500' },
  BLOQUE: { label: 'Bloqué', bg: 'bg-red-50', text: 'text-red-700', dot: 'bg-red-500' },
  INACTIF: { label: 'Inactif', bg: 'bg-gray-100', text: 'text-gray-500', dot: 'bg-gray-400' },
};

const FORME_LABELS: Record<string, string> = {
  SARL: 'SARL', SAS: 'SAS', EURL: 'EURL', SA: 'SA', SCI: 'SCI',
  AUTO_ENTREPRENEUR: 'Auto-Entr.', ASSOCIATION: 'Asso.', AUTRE: 'Autre',
};

const DELAI_LABELS: Record<string, string> = {
  COMPTANT: 'Comptant',
  '15_JOURS': '15 jours',
  '30_JOURS': '30 jours',
  '45_JOURS_FIN_MOIS': '45 jours fin de mois',
  '60_JOURS': '60 jours',
};

const MODE_LABELS: Record<string, string> = {
  VIREMENT: 'Virement',
  PRELEVEMENT_SEPA: 'Prélèvement SEPA',
  CHEQUE: 'Chèque',
  CARTE: 'Carte bancaire',
  ESPECES: 'Espèces',
};

const AVATAR_GRADIENTS = [
  'from-blue-500 to-indigo-600',
  'from-emerald-500 to-teal-600',
  'from-amber-500 to-orange-600',
  'from-purple-500 to-pink-600',
  'from-cyan-500 to-blue-600',
  'from-rose-500 to-red-600',
];

function getInitials(name: string) {
  return name.split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase();
}

function getGradient(str: string) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = str.charCodeAt(i) + ((h << 5) - h);
  return AVATAR_GRADIENTS[Math.abs(h) % AVATAR_GRADIENTS.length];
}

function StatusBadge({ statut }: { statut: StatutClient }) {
  const cfg = STATUT_CONFIG[statut];
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${cfg.bg} ${cfg.text}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}

const EMPTY = <span className="text-xs text-gray-300">—</span>;

function textCell(value: string | null | undefined, className = 'text-sm text-gray-700') {
  if (!value) return EMPTY;
  return <p className={`max-w-[220px] truncate ${className}`} title={value}>{value}</p>;
}

function hasValue<T>(value: T | null | undefined | ''): value is T {
  return value !== null && value !== undefined && value !== '';
}

function formatDate(value: string | null) {
  if (!value) return EMPTY;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return EMPTY;
  return (
    <span className="whitespace-nowrap text-xs text-gray-500">
      {date.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' })}
    </span>
  );
}

function formatPercent(value: number | string | null) {
  if (!hasValue(value)) return EMPTY;
  return <span className="whitespace-nowrap text-sm text-gray-700">{Number(value).toLocaleString('fr-FR')} %</span>;
}

function formatAmount(value: number | string | null, devise: string) {
  if (!hasValue(value)) return EMPTY;
  const formatted = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: devise || 'EUR' }).format(Number(value));
  return <span className="whitespace-nowrap text-sm text-gray-700">{formatted}</span>;
}

function maskIban(iban: string) {
  const compact = iban.replace(/\s+/g, '');
  if (compact.length <= 8) return compact;
  return `${compact.slice(0, 4)} •••• ${compact.slice(-4)}`;
}

function champsOf(client: Client): ClientChampPersonnalise[] {
  if (!Array.isArray(client.champs_personnalises)) return [];
  return client.champs_personnalises.filter(c => c.label && c.valeur);
}

function champKey(label: string) {
  return label.trim().toLocaleLowerCase('fr');
}

const PhoneIcon = (
  <svg className="h-3.5 w-3.5 shrink-0 text-gray-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 0 0 2.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 0 1-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 0 0-1.091-.852H4.5A2.25 2.25 0 0 0 2.25 4.5v2.25Z" />
  </svg>
);

export const BASE_COLUMNS: ClientColumn[] = [
  // Identité
  {
    id: 'numero_client',
    label: 'ID',
    group: 'Identité',
    defaultVisible: true,
    render: c => <span className="whitespace-nowrap font-mono text-xs font-bold text-gray-400">{c.numero_client}</span>,
  },
  {
    id: 'raison_sociale',
    label: 'Raison sociale',
    group: 'Identité',
    locked: true,
    cellClassName: 'max-w-[240px] px-4 py-3 xl:max-w-xs',
    render: c => (
      <div className="flex items-center gap-3">
        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${getGradient(c.raison_sociale)} text-[11px] font-bold text-white shadow-sm`}>
          {getInitials(c.raison_sociale)}
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-gray-900 transition-colors group-hover:text-blue-700">{c.raison_sociale}</p>
          <p className="text-[11px] text-gray-400">{FORME_LABELS[c.forme_juridique] || c.forme_juridique}</p>
        </div>
      </div>
    ),
  },
  {
    id: 'forme_juridique',
    label: 'Forme juridique',
    group: 'Identité',
    render: c => textCell(FORME_LABELS[c.forme_juridique] || c.forme_juridique),
  },
  { id: 'siret', label: 'SIRET', group: 'Identité', render: c => textCell(c.siret, 'font-mono text-xs text-gray-700') },
  { id: 'siren', label: 'SIREN', group: 'Identité', render: c => textCell(c.siren, 'font-mono text-xs text-gray-700') },
  { id: 'tva_intracommunautaire', label: 'N° TVA intracom.', group: 'Identité', render: c => textCell(c.tva_intracommunautaire, 'font-mono text-xs text-gray-700') },
  { id: 'code_ape', label: 'Code APE', group: 'Identité', render: c => textCell(c.code_ape) },
  { id: 'numero_rcs', label: 'N° RCS', group: 'Identité', render: c => textCell(c.numero_rcs) },

  // Coordonnées
  {
    id: 'email_principal',
    label: 'Email principal',
    group: 'Coordonnées',
    defaultVisible: true,
    render: c => textCell(c.email_principal),
  },
  { id: 'email_comptabilite', label: 'Email comptabilité', group: 'Coordonnées', render: c => textCell(c.email_comptabilite) },
  {
    id: 'telephone_principal',
    label: 'Téléphone',
    group: 'Coordonnées',
    defaultVisible: true,
    render: c => c.telephone_principal ? (
      <div className="flex items-center gap-1.5 whitespace-nowrap">
        {PhoneIcon}
        <span className="text-sm text-gray-600">{c.telephone_principal}</span>
      </div>
    ) : EMPTY,
  },
  {
    id: 'site_web',
    label: 'Site web',
    group: 'Coordonnées',
    render: c => c.site_web ? (
      <a
        href={/^https?:\/\//i.test(c.site_web) ? c.site_web : `https://${c.site_web}`}
        target="_blank"
        rel="noopener noreferrer"
        onClick={e => e.stopPropagation()}
        onAuxClick={e => e.stopPropagation()}
        className="block max-w-[200px] truncate text-sm text-blue-600 hover:underline"
        title={c.site_web}
      >
        {c.site_web.replace(/^https?:\/\//i, '')}
      </a>
    ) : EMPTY,
  },

  // Facturation
  { id: 'remise_globale', label: 'Remise globale', group: 'Facturation', render: c => formatPercent(c.remise_globale) },
  { id: 'taux_tva_defaut', label: 'TVA par défaut', group: 'Facturation', render: c => formatPercent(c.taux_tva_defaut) },
  { id: 'devise', label: 'Devise', group: 'Facturation', render: c => textCell(c.devise) },
  { id: 'plafond_encours', label: "Plafond d'encours", group: 'Facturation', render: c => formatAmount(c.plafond_encours, c.devise) },
  { id: 'delai_paiement', label: 'Délai de paiement', group: 'Facturation', render: c => textCell(DELAI_LABELS[c.delai_paiement] || c.delai_paiement) },
  {
    id: 'mode_paiement_prefere',
    label: 'Mode de paiement',
    group: 'Facturation',
    render: c => textCell(c.mode_paiement_prefere ? MODE_LABELS[c.mode_paiement_prefere] || c.mode_paiement_prefere : null),
  },

  // Bancaire
  { id: 'iban', label: 'IBAN', group: 'Bancaire', render: c => textCell(c.iban ? maskIban(c.iban) : null, 'font-mono text-xs text-gray-700') },
  { id: 'bic', label: 'BIC', group: 'Bancaire', render: c => textCell(c.bic, 'font-mono text-xs text-gray-700') },
  { id: 'reference_mandat_sepa', label: 'Réf. mandat SEPA', group: 'Bancaire', render: c => textCell(c.reference_mandat_sepa, 'font-mono text-xs text-gray-700') },
  { id: 'date_mandat_sepa', label: 'Date mandat SEPA', group: 'Bancaire', render: c => formatDate(c.date_mandat_sepa) },
  { id: 'sequence_mandat', label: 'Séquence mandat', group: 'Bancaire', render: c => textCell(c.sequence_mandat) },

  // Suivi
  { id: 'statut', label: 'Statut', group: 'Suivi', defaultVisible: true, render: c => <StatusBadge statut={c.statut} /> },
  { id: 'blocage_raison', label: 'Raison du blocage', group: 'Suivi', render: c => textCell(c.blocage_raison) },
  { id: 'notes', label: 'Notes', group: 'Suivi', render: c => textCell(c.notes, 'text-xs text-gray-600') },
  { id: 'created_at', label: 'Créé le', group: 'Suivi', defaultVisible: true, render: c => formatDate(c.created_at) },
  { id: 'updated_at', label: 'Modifié le', group: 'Suivi', render: c => formatDate(c.updated_at) },

  // Champs perso
  {
    id: 'champs_perso_apercu',
    label: 'Champs perso (aperçu)',
    group: 'Champs perso',
    defaultVisible: true,
    cellClassName: 'px-4 py-3',
    render: c => {
      const preview = champsOf(c).slice(0, 2);
      if (preview.length === 0) return EMPTY;
      return (
        <div className="flex max-w-[180px] flex-wrap gap-1.5">
          {preview.map((champ, idx) => (
            <span key={`${champ.label}-${idx}`} className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
              {champ.label}: {champ.valeur}
            </span>
          ))}
        </div>
      );
    },
  },
];

export const DEFAULT_COLUMN_IDS = BASE_COLUMNS.filter(c => c.defaultVisible).map(c => c.id);

const labelCollator = new Intl.Collator('fr', { sensitivity: 'base' });

export function customFieldColumns(clients: Client[]): ClientColumn[] {
  const labels = new Map<string, string>();
  for (const client of clients) {
    for (const champ of champsOf(client)) {
      const key = champKey(champ.label);
      if (!labels.has(key)) labels.set(key, champ.label.trim());
    }
  }

  return [...labels.entries()]
    .sort((a, b) => labelCollator.compare(a[1], b[1]))
    .map(([key, label]) => ({
      id: `champ:${key}`,
      label,
      group: 'Champs perso' as const,
      render: (client: Client) => textCell(
        champsOf(client).filter(c => champKey(c.label) === key).map(c => c.valeur).join(', '),
      ),
    }));
}
