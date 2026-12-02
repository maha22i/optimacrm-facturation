// Export des contrats : colonnes, fichier complet, feuilles lignes et machines.
// Pur, sans écriture en base. Le pool est ouvert par l'import du module et refermé ici.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as XLSX from 'xlsx';

import { pool } from '../src/config/database.js';
import {
  CONTRAT_EXPORT_COLUMNS,
  buildChampColumns,
  buildContratWorkbook,
  contratsSheetToCsv,
  exportFilename,
  fmtDate,
  parseColonnesParam,
  selectContratColumns,
  workbookToXlsxBuffer,
} from '../src/modules/contrats/contrat.export.js';

test.after(async () => {
  await pool.end();
});

function sheetRows(wb, name) {
  const sheet = wb.Sheets[name];
  assert.ok(sheet, `feuille ${name} absente`);
  return XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
}

function cell(rows, header, rowIndex) {
  const index = rows[0].indexOf(header);
  assert.notEqual(index, -1, `colonne absente : ${header}`);
  return rows[rowIndex][index];
}

test('les colonnes de l\'écran et du serveur sont les mêmes', () => {
  const file = fileURLToPath(new URL(
    '../../frontend-optimacrm/app/(dashboard)/dashboard/contrats/_components/contratExportColumns.ts',
    import.meta.url,
  ));
  const source = readFileSync(file, 'utf8');
  const found = [...source.matchAll(/id:\s*'([^']+)'\s*,\s*label:\s*'([^']*)'\s*,\s*group:\s*'([^']+)'(\s*,\s*locked:\s*true)?/g)]
    .map(match => ({
      id: match[1],
      header: match[2],
      group: match[3],
      locked: Boolean(match[4]),
    }));

  assert.deepEqual(
    found,
    CONTRAT_EXPORT_COLUMNS.map(({ id, header, group, locked }) => ({
      id, header, group, locked: Boolean(locked),
    })),
  );
});

test('une date SQL reste au jour calendaire', () => {
  assert.equal(fmtDate('2024-03-15'), '15/03/2024');
  assert.equal(fmtDate(''), '');
  assert.equal(fmtDate(null), '');
});

test('colonnes=* exporte tout, une sélection ne garde que les colonnes demandées', () => {
  assert.equal(parseColonnesParam(undefined), null);
  assert.equal(parseColonnesParam(''), null);
  assert.equal(parseColonnesParam('*'), null);
  assert.equal(parseColonnesParam(['numero_contrat', '*']), null);

  const champs = buildChampColumns([
    { cle: 'code_site', label: 'Code site', type: 'TEXTE' },
    { cle: 'ouvert', label: 'Ouvert', type: 'BOOLEEN' },
  ]);
  assert.equal(selectContratColumns(null, champs).length, CONTRAT_EXPORT_COLUMNS.length + 2);

  const subset = selectContratColumns(parseColonnesParam('type_contrat,client_telephone'), champs);
  assert.deepEqual(subset.map(column => column.id), ['numero_contrat', 'type_contrat', 'client_telephone']);

  const avecChamp = selectContratColumns(new Set(['champ:code_site', 'inconnu']), champs);
  assert.deepEqual(avecChamp.map(column => column.id), ['numero_contrat', 'champ:code_site']);

  const cleAvecVirgule = parseColonnesParam(['champ:site,agence']);
  assert.equal(cleAvecVirgule.size, 1);
  assert.equal(cleAvecVirgule.has('champ:site,agence'), true);
});

test('le classeur complet contient chaque contrat et toutes les colonnes des lignes et machines', () => {
  const champs = buildChampColumns([{ cle: 'code_site', label: 'Notes', type: 'TEXTE' }]);
  const columns = selectContratColumns(null, champs);
  const contrats = [
    {
      id: 2,
      numero_contrat: 'D-0002',
      type_contrat: 'Telephonie',
      terme_facturation: 'TEC',
      date_debut: '2024-03-15',
      location_interne: false,
      calage: true,
      loyer_ht: '10.50',
      montant_ht: '20',
      client_raison_sociale: 'Beta',
      notes: 'Note B',
      champs_perso: { code_site: 'LYON' },
    },
    {
      id: 1,
      numero_contrat: 'C-0001',
      type_contrat: 'Copieur',
      terme_facturation: 'TAE',
      date_debut: '2020-01-02',
      client_telephone: '0600000000',
      notes: 'Note A',
    },
  ];
  const lignes = [
    {
      id: 10, contrat_id: 1, ordre: 2, designation: 'Ligne copieur',
      quantite: 2, prix_unitaire_ht: '10', remise_pourcentage: '10', taux_tva: 20,
      actif: true, est_auto: true, inclus_abonnement: false, machine_numero_serie: 'SN-1',
    },
    {
      id: 11, contrat_id: 2, ordre: 1, designation: 'Ligne tel',
      quantite: 1, prix_unitaire_ht: 5, remise_pourcentage: 0, actif: true,
    },
  ];
  const machines = [{
    id: 4,
    contrat_id: 1,
    numero_serie: 'SN-1',
    cout_copie_nb: '0.007000',
    service_connectic: '12.5',
    services: [{ libelle: 'Toner', montant: 3 }],
    compteur_initial_nb: null,
    compteur_initial_couleur: 0,
    actif: true,
    est_principale: false,
  }];

  const { wb, contratsSheet } = buildContratWorkbook({
    contrats, lignes, machines, columns, includeLignes: true, includeMachines: true,
  });
  const read = XLSX.read(workbookToXlsxBuffer(wb), { type: 'buffer' });
  assert.deepEqual(read.SheetNames, ['Contrats', 'Lignes', 'Machines']);

  const contratRows = sheetRows(read, 'Contrats');
  assert.equal(contratRows.length, 3);
  assert.equal(cell(contratRows, 'N° Contrat', 1), 'D-0002');
  assert.equal(cell(contratRows, 'Date début', 1), '15/03/2024');
  assert.equal(cell(contratRows, 'Terme', 1), 'Terme échu');
  assert.equal(cell(contratRows, 'Terme', 2), 'Terme à échoir');
  assert.equal(cell(contratRows, 'Calage', 1), 'Oui');
  assert.equal(cell(contratRows, 'Location interne', 1), 'Non');
  assert.equal(cell(contratRows, 'Loyer HT', 1), 10.5);
  assert.equal(cell(contratRows, 'Téléphone client', 2), '0600000000');
  assert.equal(cell(contratRows, 'Notes', 1), 'Note B');
  assert.equal(cell(contratRows, 'Notes (2)', 1), 'LYON');
  assert.equal(contratRows[0].length, columns.length);

  const ligneRows = sheetRows(read, 'Lignes');
  assert.deepEqual(ligneRows.slice(1).map(row => row[0]), ['D-0002', 'C-0001']);
  assert.equal(cell(ligneRows, 'Désignation', 2), 'Ligne copieur');
  assert.equal(cell(ligneRows, 'Montant ligne HT', 2), 18);
  assert.equal(cell(ligneRows, 'Ligne automatique', 2), 'Oui');
  assert.equal(cell(ligneRows, 'Inclus abonnement', 2), 'Non');
  assert.equal(cell(ligneRows, 'N° série', 2), 'SN-1');
  assert.deepEqual(ligneRows[0].slice(0, 11), [
    'N° Contrat', 'Ordre', 'Catégorie', 'Référence', 'Désignation', 'Complément',
    'Quantité', 'Prix unitaire HT', 'Remise (%)', 'TVA (%)', 'Actif',
  ]);

  const machineRows = sheetRows(read, 'Machines');
  assert.equal(cell(machineRows, 'N° série', 1), 'SN-1');
  assert.equal(cell(machineRows, 'Coût copie noir et blanc', 1), 0.007);
  assert.equal(cell(machineRows, 'Compteur initial N&B', 1), '');
  assert.equal(cell(machineRows, 'Compteur initial couleur', 1), 0);
  assert.equal(cell(machineRows, 'Services associés', 1), 'Service Pass : 12,50 ; Toner : 3,00');
  assert.equal(cell(machineRows, 'Service associé 1', 1), 'Service Pass');
  assert.equal(cell(machineRows, 'Service associé 2', 1), 'Toner');
  assert.equal(cell(machineRows, 'Montant service 2', 1), 3);
  assert.ok(machineRows[0].includes('Coût copie T1'));
  assert.ok(machineRows[0].includes('Identifiant lot'));

  const subset = selectContratColumns(new Set(['type_contrat']), []);
  const partiel = buildContratWorkbook({
    contrats, lignes: [], machines: [], columns: subset, includeLignes: false, includeMachines: false,
  });
  const partielRows = sheetRows(XLSX.read(workbookToXlsxBuffer(partiel.wb), { type: 'buffer' }), 'Contrats');
  assert.deepEqual(partielRows[0], ['N° Contrat', 'Type']);
  assert.equal(partiel.wb.SheetNames.includes('Lignes'), false);

  const csv = contratsSheetToCsv(contratsSheet);
  assert.match(csv, /N° Contrat;Type;/);
  assert.match(csv, /D-0002/);
  assert.equal(exportFilename({ type: 'Copieur', format: 'xlsx', date: new Date('2026-12-02T12:00:00Z') }), 'contrats_export_copieur_2026-12-02.xlsx');
  assert.equal(exportFilename({ type: '', format: 'csv', date: new Date('2026-12-02T12:00:00Z') }), 'contrats_export_2026-12-02.csv');
});

test('le fichier complet commence par le détail : ligne, machine, coûts copie et services', () => {
  const columns = selectContratColumns(null, []);
  const contrat = {
    id: 1,
    numero_contrat: 'C-0001',
    type_contrat: 'Copieur',
    client_raison_sociale: 'ACME',
    statut: 'Actif',
  };
  const machineLiee = {
    id: 4,
    contrat_id: 1,
    numero_serie: 'SN-1',
    modele: 'bizhub C250',
    cout_copie_nb: '0.007',
    cout_copie_couleur: '0.07',
    volume_forfait_nb: 2000,
    service_connectic: 12.5,
    services: [{ libelle: 'Maintenance', montant: 8 }],
    actif: true,
  };
  const machineSeule = {
    id: 5,
    contrat_id: 1,
    numero_serie: 'SN-2',
    cout_copie_nb: '0.004',
    cout_copie_couleur: '0.05',
    services: [],
    actif: true,
  };
  const ligne = {
    id: 10,
    contrat_id: 1,
    machine_id: 4,
    ordre: 1,
    categorie_ligne: 'Forfait Copie N&B',
    designation: 'Forfait coût copie noir et blanc',
    quantite: 2000,
    prix_unitaire_ht: '0.007',
    remise_pourcentage: 0,
    taux_tva: 20,
    actif: true,
    est_auto: true,
  };

  const { wb } = buildContratWorkbook({
    contrats: [contrat],
    lignes: [ligne],
    machines: [machineLiee, machineSeule],
    columns,
    includeLignes: true,
    includeMachines: true,
    complet: true,
  });
  const read = XLSX.read(workbookToXlsxBuffer(wb), { type: 'buffer' });
  assert.deepEqual(read.SheetNames, ['Détail', 'Contrats', 'Lignes', 'Machines']);

  const detail = sheetRows(read, 'Détail');
  assert.equal(detail.length, 3);
  assert.equal(cell(detail, 'N° Contrat', 1), 'C-0001');
  assert.equal(cell(detail, 'Désignation', 1), 'Forfait coût copie noir et blanc');
  assert.equal(cell(detail, 'Machine', 1), 'SN-1 — bizhub C250');
  assert.equal(cell(detail, 'Coût copie noir et blanc', 1), 0.007);
  assert.equal(cell(detail, 'Coût copie couleur', 1), 0.07);
  assert.equal(cell(detail, 'Forfait noir et blanc', 1), 2000);
  assert.equal(cell(detail, 'Services associés', 1), 'Service Pass : 12,50 ; Maintenance : 8,00');
  assert.equal(cell(detail, 'Service associé 1', 1), 'Service Pass');
  assert.equal(cell(detail, 'Service associé 2', 1), 'Maintenance');
  assert.equal(cell(detail, 'Montant service 2', 1), 8);
  assert.equal(cell(detail, 'N° série', 2), 'SN-2');
  assert.equal(cell(detail, 'Coût copie noir et blanc', 2), 0.004);
  assert.equal(cell(detail, 'Désignation', 2), '');

  const lignes = sheetRows(read, 'Lignes');
  assert.equal(cell(lignes, 'Coût copie noir et blanc', 1), 0.007);
  assert.equal(cell(lignes, 'Coût copie couleur', 1), 0.07);
  assert.equal(cell(lignes, 'Service associé 2', 1), 'Maintenance');
});
