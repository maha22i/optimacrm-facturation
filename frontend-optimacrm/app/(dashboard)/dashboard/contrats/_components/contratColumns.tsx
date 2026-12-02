import type { TableColumn } from '@/components/ColumnPicker';
import type { ChampConfig, Contrat, TypeChamp, TypeContrat } from '@/lib/types';

export const CONTRAT_COLUMN_GROUPS = [
  'Contrat', 'Client', 'Dates', 'Facturation', 'Financement', 'Renouvellement', 'Augmentation', 'Champs perso',
] as const;

type ContratColumn = TableColumn<Contrat> & { group: (typeof CONTRAT_COLUMN_GROUPS)[number] };

const TYPE_BADGES: Record<TypeContrat, { label: string; color: string }> = {
  Copieur:      { label: 'Copieur',      color: 'bg-blue-50 text-blue-700 ring-blue-600/20' },
  Telephonie:   { label: 'Téléphonie',   color: 'bg-green-50 text-green-700 ring-green-600/20' },
  Informatique: { label: 'Informatique', color: 'bg-purple-50 text-purple-700 ring-purple-600/20' },
  Securite:     { label: 'Sécurité',     color: 'bg-orange-50 text-orange-700 ring-orange-600/20' },
};

const STATUT_BADGES: Record<string, { color: string; dot: string }> = {
  Brouillon:  { color: 'text-gray-600 bg-gray-50 ring-gray-500/20',   dot: 'bg-gray-500' },
  Actif:      { color: 'text-emerald-700 bg-emerald-50 ring-emerald-600/20', dot: 'bg-emerald-500' },
  Suspendu:   { color: 'text-amber-700 bg-amber-50 ring-amber-600/20', dot: 'bg-amber-500' },
  'Résilié':  { color: 'text-red-700 bg-red-50 ring-red-600/20',       dot: 'bg-red-500' },
  'Échu':     { color: 'text-gray-500 bg-gray-50 ring-gray-400/20',    dot: 'bg-gray-400' },
  'Renouvelé': { color: 'text-blue-700 bg-blue-50 ring-blue-600/20',   dot: 'bg-blue-500' },
  'Inactif':  { color: 'text-slate-600 bg-slate-50 ring-slate-400/20', dot: 'bg-slate-400' },
};

const TYPE_FACTURATION_LABELS: Record<string, string> = { Unique: 'Unique', Periodique: 'Périodique' };
const TERME_LABELS: Record<string, string> = { TEC: 'Terme échu', TAE: 'Terme à échoir' };

export function formatMoney(n: number | string | null | undefined) {
  const val = typeof n === 'string' ? parseFloat(n) : n;
  if (val == null || isNaN(val)) return '0,00 €';
  return val.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
}

const EMPTY = <span className="text-xs text-gray-300">—</span>;

function textCell(value: string | number | null | undefined, className = 'text-sm text-gray-600') {
  if (value === null || value === undefined || value === '') return EMPTY;
  const text = String(value);
  return <p className={`max-w-[220px] truncate ${className}`} title={text}>{text}</p>;
}

function dateCell(value: string | null | undefined) {
  if (!value) return EMPTY;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return textCell(value);
  return (
    <span className="whitespace-nowrap text-sm text-gray-600">
      {date.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' })}
    </span>
  );
}

function moneyCell(value: number | string | null | undefined, { zeroAsEmpty = false } = {}) {
  if (value === null || value === undefined || value === '') return EMPTY;
  if (zeroAsEmpty && Number(value) === 0) return EMPTY;
  return <span className="whitespace-nowrap text-sm text-gray-700">{formatMoney(value)}</span>;
}

function monthsCell(value: number | null | undefined) {
  if (value === null || value === undefined) return EMPTY;
  return <span className="whitespace-nowrap text-sm text-gray-600">{value} mois</span>;
}

function boolCell(value: boolean | string | null | undefined) {
  const on = value === true || value === 'true';
  return on ? (
    <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">Oui</span>
  ) : (
    <span className="text-xs text-gray-400">Non</span>
  );
}

function champCell(value: string | undefined, type: TypeChamp) {
  if (!value) return EMPTY;
  if (type === 'BOOLEEN') return boolCell(value);
  if (type === 'DATE') return dateCell(value);
  if (type === 'NOMBRE' && !isNaN(Number(value))) return textCell(Number(value).toLocaleString('fr-FR'));
  return textCell(value);
}

const MAIN_COLUMNS: ContratColumn[] = [
  {
    id: 'numero_contrat',
    label: 'N° Contrat',
    group: 'Contrat',
    locked: true,
    render: c => <span className="whitespace-nowrap text-sm font-semibold text-gray-900">{c.numero_contrat}</span>,
  },
  {
    id: 'type_contrat',
    label: 'Type',
    group: 'Contrat',
    defaultVisible: true,
    render: c => {
      const badge = TYPE_BADGES[c.type_contrat];
      if (!badge) return textCell(c.type_contrat);
      return (
        <span className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium ring-1 ring-inset ${badge.color}`}>
          {badge.label}
        </span>
      );
    },
  },
  {
    id: 'type_facturation',
    label: 'Type de facturation',
    group: 'Facturation',
    render: c => textCell(TYPE_FACTURATION_LABELS[c.type_facturation] || c.type_facturation),
  },
  {
    id: 'client',
    label: 'Client',
    group: 'Client',
    defaultVisible: true,
    render: c => (
      <div>
        <p className="max-w-[180px] truncate text-sm font-medium text-gray-900" title={c.client_raison_sociale}>{c.client_raison_sociale}</p>
        <p className="text-xs text-gray-400">{c.client_code}</p>
      </div>
    ),
  },
  { id: 'client_code', label: 'Code client', group: 'Client', render: c => textCell(c.client_code, 'font-mono text-xs text-gray-600') },
  { id: 'client_email', label: 'Email client', group: 'Client', render: c => textCell(c.client_email) },
  { id: 'client_telephone', label: 'Téléphone client', group: 'Client', render: c => textCell(c.client_telephone) },
  {
    id: 'machines_resume',
    label: 'Machine / Service',
    group: 'Contrat',
    defaultVisible: true,
    render: c => textCell(c.machines_resume),
  },
  { id: 'nb_machines', label: 'Nb machines', group: 'Contrat', render: c => textCell(c.nb_machines) },
  { id: 'periodicite', label: 'Périodicité', group: 'Facturation', defaultVisible: true, render: c => textCell(c.periodicite) },
  {
    id: 'terme_facturation',
    label: 'Terme de facturation',
    group: 'Facturation',
    render: c => textCell(TERME_LABELS[c.terme_facturation] || c.terme_facturation),
  },
  { id: 'date_prochaine_facture', label: 'Proch. fact.', group: 'Facturation', defaultVisible: true, render: c => dateCell(c.date_prochaine_facture) },
  { id: 'date_signature', label: 'Date de signature', group: 'Dates', render: c => dateCell(c.date_signature) },
  { id: 'date_installation', label: "Date d'installation", group: 'Dates', render: c => dateCell(c.date_installation) },
  { id: 'date_debut', label: 'Date de début', group: 'Dates', render: c => dateCell(c.date_debut) },
  { id: 'duree_contrat_mois', label: 'Durée du contrat', group: 'Dates', render: c => monthsCell(c.duree_contrat_mois) },
  { id: 'date_echeance', label: 'Échéance', group: 'Dates', defaultVisible: true, render: c => dateCell(c.date_echeance) },
  { id: 'date_renouvellement', label: 'Date de renouvellement', group: 'Renouvellement', render: c => dateCell(c.date_renouvellement) },
  { id: 'duree_reconduction_mois', label: 'Durée de reconduction', group: 'Renouvellement', render: c => monthsCell(c.duree_reconduction_mois) },
  { id: 'preavis_renouvellement_mois', label: 'Préavis', group: 'Renouvellement', render: c => monthsCell(c.preavis_renouvellement_mois) },
  {
    id: 'statut',
    label: 'Statut',
    group: 'Contrat',
    defaultVisible: true,
    render: c => {
      const badge = STATUT_BADGES[c.statut] || STATUT_BADGES.Brouillon;
      return (
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium ring-1 ring-inset ${badge.color}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} />
          {c.statut}
        </span>
      );
    },
  },
  { id: 'location_interne', label: 'Location interne', group: 'Contrat', render: c => boolCell(c.location_interne) },
  { id: 'calage', label: 'Calage', group: 'Contrat', render: c => boolCell(c.calage) },
  { id: 'date_calage', label: 'Date de calage', group: 'Dates', render: c => dateCell(c.date_calage) },
  { id: 'loyer_ht', label: 'Loyer HT', group: 'Facturation', align: 'right', render: c => moneyCell(c.loyer_ht, { zeroAsEmpty: true }) },
  { id: 'ftc', label: 'FTC', group: 'Facturation', align: 'right', render: c => moneyCell(c.ftc, { zeroAsEmpty: true }) },
  { id: 'ect', label: 'PLC', group: 'Facturation', align: 'right', render: c => moneyCell(c.ect, { zeroAsEmpty: true }) },
  { id: 'derniere_facture_numero', label: 'Dernière facture', group: 'Facturation', render: c => textCell(c.derniere_facture_numero, 'font-mono text-xs text-gray-600') },
  { id: 'derniere_facture_date', label: 'Date dernière facture', group: 'Facturation', render: c => dateCell(c.derniere_facture_date) },
  {
    id: 'derniere_facture_montant_ht',
    label: 'Montant dernière facture',
    group: 'Facturation',
    align: 'right',
    render: c => moneyCell(c.derniere_facture_montant_ht),
  },
  { id: 'numero_dossier_financement', label: 'N° dossier financement', group: 'Financement', render: c => textCell(c.numero_dossier_financement) },
  { id: 'organisme_credit', label: 'Organisme de crédit', group: 'Financement', render: c => textCell(c.organisme_credit) },
  { id: 'montant_finance', label: 'Montant financé', group: 'Financement', align: 'right', render: c => moneyCell(c.montant_finance, { zeroAsEmpty: true }) },
  { id: 'augmentation_active', label: 'Augmentation annuelle', group: 'Augmentation', render: c => boolCell(c.augmentation_active) },
  {
    id: 'augmentation_pourcentage',
    label: "Taux d'augmentation",
    group: 'Augmentation',
    render: c => c.augmentation_active ? textCell(`${Number(c.augmentation_pourcentage).toLocaleString('fr-FR')} %`) : EMPTY,
  },
  { id: 'augmentation_prochaine_date', label: 'Prochaine augmentation', group: 'Augmentation', render: c => dateCell(c.augmentation_prochaine_date) },
  { id: 'augmentation_derniere_date', label: 'Dernière augmentation', group: 'Augmentation', render: c => dateCell(c.augmentation_derniere_date) },
  { id: 'augmentation_nb_appliquees', label: 'Augmentations appliquées', group: 'Augmentation', render: c => textCell(c.augmentation_nb_appliquees) },
  { id: 'notes', label: 'Notes', group: 'Contrat', render: c => textCell(c.notes, 'text-xs text-gray-600') },
  { id: 'created_at', label: 'Créé le', group: 'Dates', render: c => dateCell(c.created_at) },
  { id: 'updated_at', label: 'Modifié le', group: 'Dates', render: c => dateCell(c.updated_at) },
];

const TRAILING_COLUMNS: ContratColumn[] = [
  {
    id: 'montant_ht',
    label: 'Montant HT',
    group: 'Facturation',
    defaultVisible: true,
    align: 'right',
    render: c => <span className="whitespace-nowrap text-sm font-semibold text-gray-900">{formatMoney(c.montant_ht)}</span>,
  },
];

export const DEFAULT_CONTRAT_COLUMN_IDS = [...MAIN_COLUMNS, ...TRAILING_COLUMNS].filter(c => c.defaultVisible).map(c => c.id);

export function buildContratColumns(champs: ChampConfig[]): ContratColumn[] {
  const champColumns: ContratColumn[] = [...champs]
    .sort((a, b) => a.section_ordre - b.section_ordre || a.ordre - b.ordre)
    .map(cfg => ({
      id: `champ:${cfg.cle}`,
      label: cfg.label,
      group: 'Champs perso',
      render: c => champCell(c.champs_perso?.[cfg.cle], cfg.type),
    }));
  return [...MAIN_COLUMNS, ...champColumns, ...TRAILING_COLUMNS];
}
