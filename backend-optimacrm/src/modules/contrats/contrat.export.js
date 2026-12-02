import * as XLSX from 'xlsx';
import { normaliserServices, servicesDeMachine } from './lignesMachine.service.js';

// Catalogue partagé avec l'écran d'export (contratExportColumns.ts).
// Un id ajouté ici doit l'être au même endroit côté frontend : le mode
// « toutes les colonnes » n'en dépend pas (le serveur envoie alors tout),
// le mode « choix » ne peut cocher que les id connus des deux côtés.
export const EXPORT_CONTRACT_TYPES = ['Copieur', 'Telephonie', 'Informatique', 'Securite'];

const TERME_LABELS = { TAE: 'Terme à échoir', TEC: 'Terme échu' };

function text(value) {
  if (value == null) return '';
  return String(value);
}

function num(value) {
  if (value == null || value === '') return 0;
  const n = typeof value === 'number' ? value : parseFloat(String(value).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function intOrEmpty(value) {
  if (value == null || value === '') return '';
  const n = typeof value === 'number' ? value : parseInt(String(value), 10);
  return Number.isFinite(n) ? n : '';
}

function ouiNon(value) {
  return value === true || value === 'true' || value === 't' || value === 1 || value === '1' ? 'Oui' : 'Non';
}

export function fmtDate(d) {
  if (!d) return '';
  if (typeof d === 'string') {
    const day = d.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (day) return `${day[3]}/${day[2]}/${day[1]}`;
  }
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function col(id, header, group, value, extra = {}) {
  return { id, header, group, value, ...extra };
}

export const CONTRAT_EXPORT_COLUMNS = [
  col('numero_contrat', 'N° Contrat', 'Contrat', c => text(c.numero_contrat), { locked: true }),
  col('type_contrat', 'Type', 'Contrat', c => text(c.type_contrat)),
  col('statut', 'Statut', 'Contrat', c => text(c.statut)),
  col('location_interne', 'Location interne', 'Contrat', c => ouiNon(c.location_interne)),
  col('calage', 'Calage', 'Contrat', c => ouiNon(c.calage)),
  col('machines_resume', 'Machines', 'Contrat', c => text(c.machines_resume)),
  col('nb_machines', 'Nb machines', 'Contrat', c => num(c.nb_machines)),
  col('notes', 'Notes', 'Contrat', c => text(c.notes)),
  col('client_raison_sociale', 'Client', 'Client', c => text(c.client_raison_sociale)),
  col('client_code', 'Code client', 'Client', c => text(c.client_code)),
  col('client_email', 'Email client', 'Client', c => text(c.client_email)),
  col('client_telephone', 'Téléphone client', 'Client', c => text(c.client_telephone)),
  col('date_signature', 'Date signature', 'Dates', c => fmtDate(c.date_signature)),
  col('date_installation', 'Date installation', 'Dates', c => fmtDate(c.date_installation)),
  col('date_debut', 'Date début', 'Dates', c => fmtDate(c.date_debut)),
  col('duree_contrat_mois', 'Durée (mois)', 'Dates', c => num(c.duree_contrat_mois)),
  col('date_echeance', 'Date échéance', 'Dates', c => fmtDate(c.date_echeance)),
  col('date_calage', 'Date calage', 'Dates', c => fmtDate(c.date_calage)),
  col('created_at', 'Date création', 'Dates', c => fmtDate(c.created_at)),
  col('updated_at', 'Date modification', 'Dates', c => fmtDate(c.updated_at)),
  col('type_facturation', 'Facturation', 'Facturation', c => text(c.type_facturation)),
  col('periodicite', 'Périodicité', 'Facturation', c => text(c.periodicite)),
  col('terme_facturation', 'Terme', 'Facturation', c => TERME_LABELS[c.terme_facturation] || text(c.terme_facturation)),
  col('date_prochaine_facture', 'Proch. facture', 'Facturation', c => fmtDate(c.date_prochaine_facture)),
  col('loyer_ht', 'Loyer HT', 'Facturation', c => num(c.loyer_ht)),
  col('montant_ht', 'Montant HT', 'Facturation', c => num(c.montant_ht)),
  col('ftc', 'FTC', 'Facturation', c => num(c.ftc)),
  col('ect', 'ECT', 'Facturation', c => num(c.ect)),
  col('derniere_facture_numero', 'Dernière facture', 'Facturation', c => text(c.derniere_facture_numero)),
  col('derniere_facture_date', 'Date dernière facture', 'Facturation', c => fmtDate(c.derniere_facture_date)),
  col('derniere_facture_montant_ht', 'Montant dernière facture', 'Facturation', c => num(c.derniere_facture_montant_ht)),
  col('numero_dossier_financement', 'N° dossier financement', 'Financement', c => text(c.numero_dossier_financement)),
  col('organisme_credit', 'Organisme crédit', 'Financement', c => text(c.organisme_credit)),
  col('montant_finance', 'Montant financé', 'Financement', c => num(c.montant_finance)),
  col('date_renouvellement', 'Date renouvellement', 'Renouvellement', c => fmtDate(c.date_renouvellement)),
  col('duree_reconduction_mois', 'Reconduction (mois)', 'Renouvellement', c => num(c.duree_reconduction_mois)),
  col('preavis_renouvellement_mois', 'Préavis (mois)', 'Renouvellement', c => num(c.preavis_renouvellement_mois)),
  col('renouvellement_traite_echeance', 'Échéance relancée', 'Renouvellement', c => fmtDate(c.renouvellement_traite_echeance)),
  col('renouvellement_traite_date', 'Date relance', 'Renouvellement', c => fmtDate(c.renouvellement_traite_date)),
  col('renouvellement_traite_par', 'Relance par', 'Renouvellement', c => text(c.renouvellement_traite_par)),
  col('augmentation_active', 'Augmentation annuelle', 'Augmentation', c => ouiNon(c.augmentation_active)),
  col('augmentation_pourcentage', 'Taux augmentation (%)', 'Augmentation', c => num(c.augmentation_pourcentage)),
  col('augmentation_date_reference', 'Date référence augmentation', 'Augmentation', c => fmtDate(c.augmentation_date_reference)),
  col('augmentation_prochaine_date', 'Prochaine augmentation', 'Augmentation', c => fmtDate(c.augmentation_prochaine_date)),
  col('augmentation_derniere_date', 'Dernière augmentation', 'Augmentation', c => fmtDate(c.augmentation_derniere_date)),
  col('augmentation_nb_appliquees', 'Augmentations appliquées', 'Augmentation', c => num(c.augmentation_nb_appliquees)),
];

function readChamps(row) {
  const raw = row?.champs_perso;
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' ? raw : {};
}

function formatChamp(value, type) {
  if (value == null || value === '') return '';
  if (type === 'BOOLEEN') {
    const v = String(value).trim().toLowerCase();
    if (['true', '1', 'oui', 'vrai'].includes(v)) return 'Oui';
    if (['false', '0', 'non', 'faux'].includes(v)) return 'Non';
    return String(value);
  }
  if (type === 'DATE') return fmtDate(value) || String(value);
  if (type === 'NOMBRE') {
    const n = parseFloat(String(value).replace(/\s/g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : String(value);
  }
  return String(value);
}

export function buildChampColumns(configs) {
  return (configs || [])
    .filter(cfg => cfg?.cle)
    .map(cfg => col(
      `champ:${cfg.cle}`,
      text(cfg.label) || cfg.cle,
      'Champs personnalisés',
      row => formatChamp(readChamps(row)[cfg.cle], cfg.type),
    ));
}

/**
 * `null` = toutes les colonnes (fichier complet, y compris les champs perso).
 * Un Set restreint la feuille Contrats. Le n° de contrat reste toujours présent.
 * Les id inconnus sont ignorés : ils ne sont jamais interpolés dans le SQL.
 */
export function parseColonnesParam(raw) {
  if (raw == null || raw === '') return null;
  const values = (Array.isArray(raw) ? raw : [raw]).map(v => String(v).trim()).filter(Boolean);
  if (values.length === 0) return null;
  if (values.some(v => v === '*' || v.toLowerCase() === 'all')) return null;

  const ids = [];
  for (const value of values) {
    if (value.includes(',') && !value.includes('champ:')) {
      ids.push(...value.split(',').map(s => s.trim()).filter(Boolean));
    } else {
      ids.push(value);
    }
  }
  if (ids.some(id => id === '*' || id.toLowerCase() === 'all')) return null;
  return new Set(ids.filter(id => id.length > 0 && id.length <= 150));
}

export function selectContratColumns(requested, champColumns = []) {
  const all = [...CONTRAT_EXPORT_COLUMNS, ...champColumns];
  if (requested == null) return all;
  const picked = all.filter(column => column.locked || requested.has(column.id));
  return picked.length > 0 ? picked : CONTRAT_EXPORT_COLUMNS.filter(column => column.locked);
}

function montantLigne(ligne) {
  const quantite = num(ligne.quantite);
  const prix = num(ligne.prix_unitaire_ht);
  const remise = num(ligne.remise_pourcentage);
  return quantite * prix * (1 - remise / 100);
}

function servicesBruts(machine) {
  if (!machine) return [];
  let services = machine.services ?? machine.machine_services;
  if (typeof services === 'string') {
    try { services = JSON.parse(services); } catch { services = []; }
  }
  return Array.isArray(services) ? services : normaliserServices(services);
}

/** Services tels qu'affichés sur la fiche : colonnes historiques, puis liste libre. */
export function listeServices(machine) {
  if (!machine) return [];
  return servicesDeMachine({ ...machine, services: servicesBruts(machine) });
}

function formatServices(machine) {
  return listeServices(machine)
    .map(s => `${s.libelle} : ${num(s.montant).toFixed(2).replace('.', ',')}`)
    .join(' ; ');
}

function machineDepuisLigne(ligne) {
  if (!ligne?.machine_id && !ligne?.machine_numero_serie) return null;
  return {
    id: ligne.machine_id,
    numero_serie: ligne.machine_numero_serie,
    modele: ligne.machine_modele,
    marque: ligne.machine_marque,
    designation: ligne.machine_designation,
    cout_copie_nb: ligne.machine_cout_copie_nb,
    cout_copie_couleur: ligne.machine_cout_copie_couleur,
    cout_copie_t1: ligne.machine_cout_copie_t1,
    cout_copie_t2: ligne.machine_cout_copie_t2,
    cout_copie_t3: ligne.machine_cout_copie_t3,
    volume_forfait_nb: ligne.machine_volume_forfait_nb,
    volume_forfait_couleur: ligne.machine_volume_forfait_couleur,
    volume_forfait_t1: ligne.machine_volume_forfait_t1,
    volume_forfait_t2: ligne.machine_volume_forfait_t2,
    compteur_initial_nb: ligne.machine_compteur_initial_nb,
    compteur_initial_couleur: ligne.machine_compteur_initial_couleur,
    dernier_compteur_nb: ligne.machine_dernier_compteur_nb,
    dernier_compteur_couleur: ligne.machine_dernier_compteur_couleur,
    date_dernier_releve: ligne.machine_date_dernier_releve,
    identifiant_lot: ligne.machine_identifiant_lot,
    est_principale: ligne.machine_est_principale,
    lot_role_fichier: ligne.machine_lot_role_fichier,
    service_connectic: ligne.machine_service_connectic,
    service_collecteur: ligne.machine_service_collecteur,
    service_divers: ligne.machine_service_divers,
    service_autre: ligne.machine_service_autre,
    services: ligne.machine_services,
    actif: ligne.machine_actif,
  };
}

function machineLibelle(machine) {
  if (!machine) return '';
  const serie = text(machine.numero_serie);
  const modele = text(machine.modele);
  if (serie && modele) return `${serie} — ${modele}`;
  return serie || modele;
}

function colonnesServices(count, getMachine) {
  const cols = [];
  for (let i = 0; i < count; i++) {
    const n = i + 1;
    cols.push({
      header: `Service associé ${n}`,
      value: row => listeServices(getMachine(row))[i]?.libelle || '',
    });
    cols.push({
      header: `Montant service ${n}`,
      value: row => {
        const service = listeServices(getMachine(row))[i];
        return service ? num(service.montant) : '';
      },
    });
  }
  return cols;
}

function nombreServices(machines, lignes) {
  let max = 0;
  for (const machine of machines) max = Math.max(max, listeServices(machine).length);
  for (const ligne of lignes) max = Math.max(max, listeServices(machineDepuisLigne(ligne)).length);
  return Math.min(max, 30);
}

const COLONNES_MACHINE = [
  { header: 'Machine', value: m => machineLibelle(m) },
  { header: 'N° série', value: m => text(m?.numero_serie) },
  { header: 'Modèle', value: m => text(m?.modele) },
  { header: 'Marque', value: m => text(m?.marque) },
  { header: 'Désignation machine', value: m => text(m?.designation) },
  { header: 'Coût copie noir et blanc', value: m => (m ? num(m.cout_copie_nb) : '') },
  { header: 'Coût copie couleur', value: m => (m ? num(m.cout_copie_couleur) : '') },
  { header: 'Coût copie T1', value: m => (m ? num(m.cout_copie_t1) : '') },
  { header: 'Coût copie T2', value: m => (m ? num(m.cout_copie_t2) : '') },
  { header: 'Coût copie T3', value: m => (m ? num(m.cout_copie_t3) : '') },
  { header: 'Forfait noir et blanc', value: m => (m ? num(m.volume_forfait_nb) : '') },
  { header: 'Forfait couleur', value: m => (m ? num(m.volume_forfait_couleur) : '') },
  { header: 'Forfait T1', value: m => (m ? num(m.volume_forfait_t1) : '') },
  { header: 'Forfait T2', value: m => (m ? num(m.volume_forfait_t2) : '') },
  { header: 'Compteur initial N&B', value: m => (m ? intOrEmpty(m.compteur_initial_nb) : '') },
  { header: 'Compteur initial couleur', value: m => (m ? intOrEmpty(m.compteur_initial_couleur) : '') },
  { header: 'Dernier compteur N&B', value: m => (m ? num(m.dernier_compteur_nb) : '') },
  { header: 'Dernier compteur couleur', value: m => (m ? num(m.dernier_compteur_couleur) : '') },
  { header: 'Date dernier relevé', value: m => fmtDate(m?.date_dernier_releve) },
  { header: 'Identifiant lot', value: m => text(m?.identifiant_lot) },
  { header: 'Machine principale', value: m => (m ? ouiNon(m.est_principale) : '') },
  { header: 'Rôle lot', value: m => text(m?.lot_role_fichier) },
  { header: 'Service Pass', value: m => (m ? num(m.service_connectic) : '') },
  { header: 'Service collecteur', value: m => (m ? num(m.service_collecteur) : '') },
  { header: 'Service divers', value: m => (m ? num(m.service_divers) : '') },
  { header: 'Service autre', value: m => (m ? num(m.service_autre) : '') },
  { header: 'Services associés', value: m => (m ? formatServices(m) : '') },
  { header: 'Machine active', value: m => (m ? ouiNon(m.actif) : '') },
];

function machineDeLigne(ligne, byMachine) {
  if (!ligne) return null;
  if (ligne.machine_id != null && byMachine?.has(Number(ligne.machine_id))) {
    return byMachine.get(Number(ligne.machine_id));
  }
  return machineDepuisLigne(ligne);
}

function ligneColumns(numeroOf, serviceCount, byMachine) {
  const machineOf = ligne => machineDeLigne(ligne, byMachine);
  return [
    { header: 'N° Contrat', value: l => numeroOf(l.contrat_id) },
    { header: 'Ordre', value: l => num(l.ordre) },
    { header: 'Catégorie', value: l => text(l.categorie_ligne) },
    { header: 'Référence', value: l => text(l.reference) },
    { header: 'Désignation', value: l => text(l.designation) },
    { header: 'Complément', value: l => text(l.complement_info) },
    { header: 'Quantité', value: l => num(l.quantite) },
    { header: 'Prix unitaire HT', value: l => num(l.prix_unitaire_ht) },
    { header: 'Remise (%)', value: l => num(l.remise_pourcentage) },
    { header: 'TVA (%)', value: l => num(l.taux_tva) },
    { header: 'Actif', value: l => ouiNon(l.actif) },
    { header: 'Montant ligne HT', value: l => montantLigne(l) },
    { header: 'Inclus abonnement', value: l => (l.inclus_abonnement === false || l.inclus_abonnement === 'false' ? 'Non' : 'Oui') },
    { header: 'Ligne automatique', value: l => ouiNon(l.est_auto) },
    ...COLONNES_MACHINE.map(col => ({ header: col.header, value: l => col.value(machineOf(l)) })),
    ...colonnesServices(serviceCount, machineOf),
  ];
}

function machineColumns(numeroOf, serviceCount) {
  return [
    { header: 'N° Contrat', value: m => numeroOf(m.contrat_id) },
    ...COLONNES_MACHINE,
    ...colonnesServices(serviceCount, m => m),
  ];
}

function detailColumns(contractColumns, serviceCount) {
  return [
    ...contractColumns.map(col => ({ header: col.header, value: row => col.value(row.contrat) })),
    { header: 'Catégorie ligne', value: row => text(row.ligne?.categorie_ligne) },
    { header: 'Référence', value: row => text(row.ligne?.reference) },
    { header: 'Désignation', value: row => text(row.ligne?.designation) },
    { header: 'Complément', value: row => text(row.ligne?.complement_info) },
    { header: 'Quantité', value: row => (row.ligne ? num(row.ligne.quantite) : '') },
    { header: 'Prix unitaire HT', value: row => (row.ligne ? num(row.ligne.prix_unitaire_ht) : '') },
    { header: 'Remise (%)', value: row => (row.ligne ? num(row.ligne.remise_pourcentage) : '') },
    { header: 'TVA (%)', value: row => (row.ligne ? num(row.ligne.taux_tva) : '') },
    { header: 'Montant ligne HT', value: row => (row.ligne ? montantLigne(row.ligne) : '') },
    { header: 'Ligne active', value: row => (row.ligne ? ouiNon(row.ligne.actif) : '') },
    { header: 'Ligne automatique', value: row => (row.ligne ? ouiNon(row.ligne.est_auto) : '') },
    { header: 'Inclus abonnement', value: row => (row.ligne ? (row.ligne.inclus_abonnement === false || row.ligne.inclus_abonnement === 'false' ? 'Non' : 'Oui') : '') },
    ...COLONNES_MACHINE.map(col => ({ header: col.header, value: row => col.value(row.machine) })),
    ...colonnesServices(serviceCount, row => row.machine),
  ];
}

function groupByContrat(rows) {
  const map = new Map();
  for (const row of rows) {
    const id = Number(row.contrat_id);
    if (!map.has(id)) map.set(id, []);
    map.get(id).push(row);
  }
  return map;
}

export function buildDetailRows(contrats, lignes, machines) {
  const byMachine = new Map(machines.map(machine => [Number(machine.id), machine]));
  const lignesByContrat = groupByContrat(lignes);
  const machinesByContrat = groupByContrat(machines);
  const rows = [];

  for (const contrat of contrats) {
    const id = Number(contrat.id);
    const sesLignes = lignesByContrat.get(id) || [];
    const sesMachines = machinesByContrat.get(id) || [];
    const couvertes = new Set();

    if (sesLignes.length === 0 && sesMachines.length === 0) {
      rows.push({ contrat, ligne: null, machine: null });
      continue;
    }

    for (const ligne of sesLignes) {
      const machine = machineDeLigne(ligne, byMachine);
      if (machine?.id != null) couvertes.add(Number(machine.id));
      rows.push({ contrat, ligne, machine });
    }
    for (const machine of sesMachines) {
      if (!couvertes.has(Number(machine.id))) rows.push({ contrat, ligne: null, machine });
    }
  }
  return rows;
}

function uniqueHeader(header, used) {
  const base = String(header || '').trim() || 'Colonne';
  let name = base;
  let n = 2;
  while (used.has(name)) name = `${base} (${n++})`;
  used.add(name);
  return name;
}

function fillSheet(rows, columns) {
  const used = new Set();
  const named = columns.map(column => ({ ...column, header: uniqueHeader(column.header, used) }));
  const headers = named.map(column => column.header);
  const aoa = [
    headers,
    ...rows.map(row => named.map(column => {
      const value = column.value(row);
      return value == null ? '' : value;
    })),
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = headers.map((header, index) => {
    let width = header.length;
    const sample = Math.min(rows.length, 40);
    for (let i = 0; i < sample; i++) {
      const len = String(aoa[i + 1][index] ?? '').length;
      if (len > width) width = len;
    }
    return { wch: Math.min(46, width + 2) };
  });
  if (headers.length > 0 && ws['!ref']) {
    ws['!autofilter'] = { ref: ws['!ref'] };
    ws['!views'] = [{ state: 'frozen', ySplit: 1 }];
  }
  return ws;
}

function indexContrats(contrats) {
  const numero = new Map();
  const rank = new Map();
  contrats.forEach((contrat, index) => {
    numero.set(Number(contrat.id), contrat.numero_contrat || '');
    rank.set(Number(contrat.id), index);
  });
  return { numero, rank };
}

function sortByContrat(rows, rank, tie) {
  return [...rows].sort((a, b) => {
    const delta = (rank.get(Number(a.contrat_id)) ?? 1e9) - (rank.get(Number(b.contrat_id)) ?? 1e9);
    return delta !== 0 ? delta : tie(a, b);
  });
}

export function buildContratWorkbook({ contrats, lignes, machines, columns, includeLignes, includeMachines, complet = false }) {
  const { numero, rank } = indexContrats(contrats);
  const numeroOf = id => numero.get(Number(id)) || '';
  const byMachine = new Map(machines.map(machine => [Number(machine.id), machine]));
  const serviceCount = nombreServices(machines, lignes);
  const wb = XLSX.utils.book_new();

  let detailSheet = null;
  if (complet) {
    detailSheet = fillSheet(buildDetailRows(contrats, lignes, machines), detailColumns(columns, serviceCount));
    XLSX.utils.book_append_sheet(wb, detailSheet, 'Détail');
  }

  const contratsSheet = fillSheet(contrats, columns);
  XLSX.utils.book_append_sheet(wb, contratsSheet, 'Contrats');

  if ((complet || includeLignes) && lignes.length > 0) {
    const sorted = sortByContrat(lignes, rank, (a, b) => (num(a.ordre) - num(b.ordre)) || (num(a.id) - num(b.id)));
    XLSX.utils.book_append_sheet(wb, fillSheet(sorted, ligneColumns(numeroOf, serviceCount, byMachine)), 'Lignes');
  }
  if ((complet || includeMachines) && machines.length > 0) {
    const sorted = sortByContrat(machines, rank, (a, b) => num(a.id) - num(b.id));
    XLSX.utils.book_append_sheet(wb, fillSheet(sorted, machineColumns(numeroOf, serviceCount)), 'Machines');
  }
  return { wb, contratsSheet, detailSheet };
}

export function workbookToXlsxBuffer(wb) {
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

export function contratsSheetToCsv(sheet) {
  return XLSX.utils.sheet_to_csv(sheet, { FS: ';' });
}

export function exportFilename({ type, format, date = new Date() }) {
  const day = date.toISOString().slice(0, 10);
  const typePart = type ? `_${String(type).toLowerCase()}` : '';
  const ext = format === 'xlsx' ? 'xlsx' : 'csv';
  return `contrats_export${typePart}_${day}.${ext}`;
}
