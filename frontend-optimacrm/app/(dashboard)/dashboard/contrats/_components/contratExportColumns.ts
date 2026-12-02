import type { ChampConfig } from '@/lib/types';

// Même ordre, mêmes id et mêmes libellés que CONTRAT_EXPORT_COLUMNS
// (backend-optimacrm/src/modules/contrats/contrat.export.js).
export const CONTRAT_EXPORT_GROUPS = [
  'Contrat',
  'Client',
  'Dates',
  'Facturation',
  'Financement',
  'Renouvellement',
  'Augmentation',
  'Champs personnalisés',
] as const;

export type ContratExportColumn = {
  id: string;
  label: string;
  group: (typeof CONTRAT_EXPORT_GROUPS)[number];
  locked?: boolean;
};

export const CONTRAT_EXPORT_COLUMNS: ContratExportColumn[] = [
  { id: 'numero_contrat', label: 'N° Contrat', group: 'Contrat', locked: true },
  { id: 'type_contrat', label: 'Type', group: 'Contrat' },
  { id: 'statut', label: 'Statut', group: 'Contrat' },
  { id: 'location_interne', label: 'Location interne', group: 'Contrat' },
  { id: 'calage', label: 'Calage', group: 'Contrat' },
  { id: 'machines_resume', label: 'Machines', group: 'Contrat' },
  { id: 'nb_machines', label: 'Nb machines', group: 'Contrat' },
  { id: 'notes', label: 'Notes', group: 'Contrat' },
  { id: 'client_raison_sociale', label: 'Client', group: 'Client' },
  { id: 'client_code', label: 'Code client', group: 'Client' },
  { id: 'client_email', label: 'Email client', group: 'Client' },
  { id: 'client_telephone', label: 'Téléphone client', group: 'Client' },
  { id: 'date_signature', label: 'Date signature', group: 'Dates' },
  { id: 'date_installation', label: 'Date installation', group: 'Dates' },
  { id: 'date_debut', label: 'Date début', group: 'Dates' },
  { id: 'duree_contrat_mois', label: 'Durée (mois)', group: 'Dates' },
  { id: 'date_echeance', label: 'Date échéance', group: 'Dates' },
  { id: 'date_calage', label: 'Date calage', group: 'Dates' },
  { id: 'created_at', label: 'Date création', group: 'Dates' },
  { id: 'updated_at', label: 'Date modification', group: 'Dates' },
  { id: 'type_facturation', label: 'Facturation', group: 'Facturation' },
  { id: 'periodicite', label: 'Périodicité', group: 'Facturation' },
  { id: 'terme_facturation', label: 'Terme', group: 'Facturation' },
  { id: 'date_prochaine_facture', label: 'Proch. facture', group: 'Facturation' },
  { id: 'loyer_ht', label: 'Loyer HT', group: 'Facturation' },
  { id: 'montant_ht', label: 'Montant HT', group: 'Facturation' },
  { id: 'ftc', label: 'FTC', group: 'Facturation' },
  { id: 'ect', label: 'ECT', group: 'Facturation' },
  { id: 'derniere_facture_numero', label: 'Dernière facture', group: 'Facturation' },
  { id: 'derniere_facture_date', label: 'Date dernière facture', group: 'Facturation' },
  { id: 'derniere_facture_montant_ht', label: 'Montant dernière facture', group: 'Facturation' },
  { id: 'numero_dossier_financement', label: 'N° dossier financement', group: 'Financement' },
  { id: 'organisme_credit', label: 'Organisme crédit', group: 'Financement' },
  { id: 'montant_finance', label: 'Montant financé', group: 'Financement' },
  { id: 'date_renouvellement', label: 'Date renouvellement', group: 'Renouvellement' },
  { id: 'duree_reconduction_mois', label: 'Reconduction (mois)', group: 'Renouvellement' },
  { id: 'preavis_renouvellement_mois', label: 'Préavis (mois)', group: 'Renouvellement' },
  { id: 'renouvellement_traite_echeance', label: 'Échéance relancée', group: 'Renouvellement' },
  { id: 'renouvellement_traite_date', label: 'Date relance', group: 'Renouvellement' },
  { id: 'renouvellement_traite_par', label: 'Relance par', group: 'Renouvellement' },
  { id: 'augmentation_active', label: 'Augmentation annuelle', group: 'Augmentation' },
  { id: 'augmentation_pourcentage', label: 'Taux augmentation (%)', group: 'Augmentation' },
  { id: 'augmentation_date_reference', label: 'Date référence augmentation', group: 'Augmentation' },
  { id: 'augmentation_prochaine_date', label: 'Prochaine augmentation', group: 'Augmentation' },
  { id: 'augmentation_derniere_date', label: 'Dernière augmentation', group: 'Augmentation' },
  { id: 'augmentation_nb_appliquees', label: 'Augmentations appliquées', group: 'Augmentation' },
];

export function exportColumnsWithChamps(champs: ChampConfig[]): ContratExportColumn[] {
  const perso: ContratExportColumn[] = [...champs]
    .sort((a, b) => a.section_ordre - b.section_ordre || a.ordre - b.ordre || a.label.localeCompare(b.label, 'fr'))
    .filter(cfg => cfg.cle)
    .map(cfg => ({
      id: `champ:${cfg.cle}`,
      label: cfg.label || cfg.cle,
      group: 'Champs personnalisés' as const,
    }));
  return [...CONTRAT_EXPORT_COLUMNS, ...perso];
}
