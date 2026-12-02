// Cohérence machines ↔ lignes de contrat copieur, jouée contre la base de dev.
//
// Chaque scénario base tourne dans une transaction systématiquement annulée :
// rien n'est persisté (seules les séquences avancent).
//
//   npm test

import test, { before } from 'node:test';
import assert from 'node:assert/strict';

import { pool, runWithTenantContext, getClient } from '../src/config/database.js';
import {
  genererLignesDepuisMachine,
  synchroniserLignesMachines,
  planifierLignesMachines,
  appliquerPlanEnMemoire,
} from '../src/modules/contrats/lignesMachine.service.js';
import {
  createContrat, addLigne, updateLigne, deleteLigne,
  addMachine, updateMachine, deleteMachine, getContratById,
} from '../src/modules/contrats/contrat.service.js';
import { appliquerAugmentationsDues } from '../src/modules/contrats/augmentationAnnuelle.service.js';
import { genererDepuisContrat } from '../src/modules/factures/facture.service.js';

const TENANT = process.env.TEST_TENANT_ID || '3c2424b8-b557-471a-8c4a-2a14b44aafb8';
const USER = process.env.TEST_USER_ID || '1d63a231-8ffd-4e46-9e39-55afabe1e53a';
const ROLLBACK = Symbol('rollback');

const YML62738 = {
  numero_serie: 'YML62738',
  modele: 'iR-ADV C5560i',
  marque: 'CANON',
  cout_copie_nb: 0.0045,
  cout_copie_couleur: 0.045,
  volume_forfait_nb: 4500,
  volume_forfait_couleur: 1500,
  service_connectic: 0,
  service_collecteur: 0,
  service_divers: 0,
  service_autre: 0,
};

const arrondi = n => Math.round(n * 100) / 100;

function totaux(lignes) {
  const ht = arrondi(lignes.reduce((s, l) => s + Number(l.quantite) * Number(l.prix_unitaire_ht), 0));
  const tva = arrondi(ht * 0.2);
  return { ht, tva, ttc: arrondi(ht + tva) };
}

const parRef = (lignes, ref) => lignes.filter(l => l.reference === ref);

async function dansUneTransactionAnnulee(fn) {
  let sortie;
  try {
    await runWithTenantContext(TENANT, async () => {
      sortie = await fn(getClient());
      throw ROLLBACK;
    });
  } catch (err) {
    if (err !== ROLLBACK) throw err;
  }
  return sortie;
}

async function creerContratCopieur(db, machines = [YML62738]) {
  const { rows: [client] } = await db.query(
    "SELECT id FROM clients WHERE COALESCE(statut, '') <> 'INACTIF' ORDER BY id LIMIT 1",
  );
  assert.ok(client, 'aucun client dans la base de test');
  return createContrat({
    type_contrat: 'Copieur',
    client_id: client.id,
    periodicite: 'Trimestriel',
    date_debut: '2026-01-01',
    statut: 'Brouillon',
    lignes: [],
    machines,
  });
}

async function lignesDuContrat(db, contratId) {
  const { rows } = await db.query(
    'SELECT * FROM contrat_lignes WHERE contrat_id = $1 ORDER BY ordre, id',
    [contratId],
  );
  return rows;
}

before(async () => {
  const { rows } = await pool.query('SELECT 1');
  assert.equal(rows.length, 1, 'base de test injoignable');
});

// ───────────────────────────────────────────────────────────────────────────
// Règle de génération (pure)
// ───────────────────────────────────────────────────────────────────────────

test('YML62738 trimestriel — FORF1 20,25 € + FORF2 67,50 € = 87,75 / 17,55 / 105,30', () => {
  const lignes = genererLignesDepuisMachine(YML62738);

  assert.deepEqual(lignes.map(l => l.reference), ['FORF1', 'FORF2']);
  const [nb, coul] = lignes;
  assert.equal(nb.categorie_ligne, 'Forfait Copie N&B');
  assert.equal(nb.designation, 'Forfait coût copie noir et blanc');
  assert.equal(nb.quantite, 4500, 'volume repris tel quel, sans conversion mensuelle');
  assert.equal(nb.prix_unitaire_ht, 0.0045);
  assert.equal(arrondi(nb.quantite * nb.prix_unitaire_ht), 20.25);
  assert.equal(coul.quantite, 1500);
  assert.equal(arrondi(coul.quantite * coul.prix_unitaire_ht), 67.5);
  assert.deepEqual(totaux(lignes), { ht: 87.75, tva: 17.55, ttc: 105.3 });
});

test('YML62738 + service collecteur 15 € — ligne AUT « Service Collecteur » : 102,75 / 20,55 / 123,30', () => {
  const lignes = genererLignesDepuisMachine({ ...YML62738, service_collecteur: 15 });

  const [aut] = parRef(lignes, 'AUT');
  assert.equal(aut.categorie_ligne, 'PLC');
  assert.equal(aut.designation, 'Service Collecteur');
  assert.equal(aut.quantite, 1);
  assert.equal(aut.prix_unitaire_ht, 15);
  assert.deepEqual(totaux(lignes), { ht: 102.75, tva: 20.55, ttc: 123.3 });
});

// ───────────────────────────────────────────────────────────────────────────
// Synchronisation en base
// ───────────────────────────────────────────────────────────────────────────

test('création — les lignes sont générées depuis la machine et rattachées', async () => {
  const lignes = await dansUneTransactionAnnulee(async db => {
    const contrat = await creerContratCopieur(db);
    return lignesDuContrat(db, contrat.id);
  });

  assert.deepEqual(lignes.map(l => l.reference), ['FORF1', 'FORF2']);
  assert.ok(lignes.every(l => l.est_auto && l.machine_id), 'lignes auto liées à la machine');
  assert.deepEqual(totaux(lignes), { ht: 87.75, tva: 17.55, ttc: 105.3 });
});

test('modification machine 4 500 → 6 000 : FORF1 à 6 000 (27,00 €), sans doublon, ligne manuelle conservée', async () => {
  const { lignes, manuelleId } = await dansUneTransactionAnnulee(async db => {
    const contrat = await creerContratCopieur(db);
    const manuelle = await addLigne(contrat.id, {
      categorie_ligne: 'Location Matériel', designation: 'Location bac supplémentaire',
      quantite: 1, prix_unitaire_ht: 12,
    });
    await updateMachine(contrat.id, contrat.machines[0].id, { volume_forfait_nb: 6000 });
    return { lignes: await lignesDuContrat(db, contrat.id), manuelleId: manuelle.id };
  });

  const forf1 = parRef(lignes, 'FORF1');
  assert.equal(forf1.length, 1, 'aucun doublon FORF1');
  assert.equal(Number(forf1[0].quantite), 6000);
  assert.equal(arrondi(Number(forf1[0].quantite) * Number(forf1[0].prix_unitaire_ht)), 27);
  const manuelle = lignes.find(l => l.id === manuelleId);
  assert.ok(manuelle, 'la ligne manuelle survit à la modification de la machine');
  assert.equal(manuelle.est_auto, false);
  assert.equal(Number(manuelle.prix_unitaire_ht), 12);
});

test('suppression machine : ses lignes auto disparaissent, la ligne manuelle reste', async () => {
  const lignes = await dansUneTransactionAnnulee(async db => {
    const contrat = await creerContratCopieur(db);
    await addLigne(contrat.id, { designation: 'Ligne saisie à la main', quantite: 2, prix_unitaire_ht: 5 });
    await deleteMachine(contrat.id, contrat.machines[0].id);
    return lignesDuContrat(db, contrat.id);
  });

  assert.equal(lignes.length, 1);
  assert.equal(lignes[0].designation, 'Ligne saisie à la main');
  assert.equal(lignes[0].est_auto, false);
});

test('ajout machine avec service : lignes générées dont le service collecteur', async () => {
  const lignes = await dansUneTransactionAnnulee(async db => {
    const contrat = await creerContratCopieur(db, []);
    await addMachine(contrat.id, { ...YML62738, service_collecteur: 15 });
    return lignesDuContrat(db, contrat.id);
  });

  assert.deepEqual(lignes.map(l => l.reference), ['FORF1', 'FORF2', 'AUT']);
  assert.deepEqual(totaux(lignes), { ht: 102.75, tva: 20.55, ttc: 123.3 });
});

test('lot à forfait partagé : la principale porte le forfait, une attachée seulement ses services', async () => {
  const { lignes, principaleId } = await dansUneTransactionAnnulee(async db => {
    const contrat = await creerContratCopieur(db, []);
    const inserer = (serie, volumeNb, service) => db.query(
      `INSERT INTO contrat_machines (contrat_id, numero_serie, cout_copie_nb, volume_forfait_nb,
         service_collecteur, identifiant_lot, est_principale)
       VALUES ($1, $2, 0.0045, $3, $4, 'LOT-TEST', $5) RETURNING id`,
      [contrat.id, serie, volumeNb, service, volumeNb > 0],
    );
    const { rows: [principale] } = await inserer('LOT-P', 4500, 0);
    await inserer('LOT-A1', 0, 15);
    await inserer('LOT-A2', 0, 0);
    await synchroniserLignesMachines(contrat.id);
    return { lignes: await lignesDuContrat(db, contrat.id), principaleId: principale.id };
  });

  assert.deepEqual(lignes.map(l => l.reference), ['FORF1', 'AUT']);
  assert.equal(lignes[0].machine_id, principaleId, 'forfait porté par la principale');
  assert.notEqual(lignes[1].machine_id, principaleId, 'service porté par sa machine');
  assert.equal(Number(lignes[1].prix_unitaire_ht), 15);
});

const ENAGIC = { cout_copie_nb: 0.0065, cout_copie_couleur: 0.065, identifiant_lot: 'LOT-ENAGIC' };

test('CNBD-P05 — lot de 3 machines à forfait propre : chaque machine calculée puis additionnée', () => {
  const machines = [
    { ...ENAGIC, cle: 'a', numero_serie: 'YML62429', volume_forfait_nb: 7500, volume_forfait_couleur: 12900,
      services: [{ libelle: 'KPAX', montant: 15 }, { libelle: 'FEC', montant: 26 }] },
    { ...ENAGIC, cle: 'b', numero_serie: 'YML62431', volume_forfait_nb: 7500, volume_forfait_couleur: 12900 },
    { ...ENAGIC, cle: 'c', numero_serie: '4HX43288', volume_forfait_nb: 7500, volume_forfait_couleur: 12900 },
  ];
  const lignes = appliquerPlanEnMemoire([], planifierLignesMachines(machines, []));

  assert.equal(parRef(lignes, 'FORF1').length, 3);
  assert.equal(parRef(lignes, 'FORF2').length, 3);
  assert.deepEqual(totaux(lignes), { ht: 2702.75, tva: 540.55, ttc: 3243.3 });
});

const KPAX_FEC = [{ libelle: 'KPAX', montant: 15 }, { libelle: 'FEC', montant: 26 }];

test('CNBD-P05 — la ligne « Abonnement » importée est remplacée par le calcul des machines, 2 784,75 HT', () => {
  const machines = ['a', 'b', 'c'].map(cle => ({
    ...ENAGIC, cle, volume_forfait_nb: 7500, volume_forfait_couleur: 12900, services: KPAX_FEC,
  }));
  const abonnement = {
    cle: 1, machine_cle: null, est_auto: false, categorie_ligne: 'Autre', reference: null,
    designation: 'Abonnement', quantite: 1, prix_unitaire_ht: 2743.75,
  };
  const manuelle = {
    cle: 2, machine_cle: null, est_auto: false, categorie_ligne: 'Services', reference: null,
    designation: 'Service contrat', quantite: 1, prix_unitaire_ht: 10,
  };

  const lignes = appliquerPlanEnMemoire([abonnement, manuelle], planifierLignesMachines(machines, [abonnement, manuelle]));

  assert.equal(lignes.filter(l => l.designation === 'Abonnement').length, 0, 'montant Capasoft retiré');
  assert.ok(lignes.includes(manuelle), 'une ligne saisie sur le contrat est conservée');
  assert.equal(parRef(lignes, 'FORF1').length, 3);
  assert.equal(parRef(lignes, 'AUT').length, 6, 'KPAX et FEC sur chaque machine');
  assert.deepEqual(totaux(lignes.filter(l => l !== manuelle)), { ht: 2784.75, tva: 556.95, ttc: 3341.7 });
});

test('ligne « Abonnement » conservée tant que les machines ne donnent aucun calcul', () => {
  const abonnement = {
    cle: 1, machine_cle: null, est_auto: false, reference: null, designation: 'Abonnement', quantite: 1, prix_unitaire_ht: 100,
  };
  const machines = [{ cle: 'a', numero_serie: 'SANS-TARIF' }];
  const lignes = appliquerPlanEnMemoire([abonnement], planifierLignesMachines(machines, [abonnement]));
  assert.deepEqual(lignes.map(l => l.designation), ['Abonnement']);
});

test('ligne auto en lecture seule : quantité / PU refusés, suppression refusée, ordre accepté', async () => {
  const resultat = await dansUneTransactionAnnulee(async db => {
    const contrat = await creerContratCopieur(db);
    const [forf1] = await lignesDuContrat(db, contrat.id);
    const erreurs = [];
    await updateLigne(contrat.id, forf1.id, { prix_unitaire_ht: 1, quantite: 1 }).catch(e => erreurs.push(e.message));
    await deleteLigne(contrat.id, forf1.id).catch(e => erreurs.push(e.message));
    const reordonnee = await updateLigne(contrat.id, forf1.id, { ordre: 9 });
    return { erreurs, reordonnee };
  });

  assert.equal(resultat.erreurs.length, 2);
  for (const message of resultat.erreurs) assert.match(message, /machine YML62738 : modifiez la machine/);
  assert.equal(resultat.reordonnee.ordre, 9);
  assert.equal(Number(resultat.reordonnee.prix_unitaire_ht), 0.0045);
});

test('saisie « 0,0045 » → stocké 0.0045 (ni 0, ni NaN)', async () => {
  const machine = await dansUneTransactionAnnulee(async db => {
    const contrat = await creerContratCopieur(db, []);
    return addMachine(contrat.id, {
      ...YML62738, cout_copie_nb: '0,0045', cout_copie_couleur: '0,045', volume_forfait_nb: '4500',
    });
  });

  assert.equal(Number(machine.cout_copie_nb), 0.0045);
  assert.equal(Number(machine.cout_copie_couleur), 0.045);
  assert.equal(machine.volume_forfait_nb, 4500);
});

// ───────────────────────────────────────────────────────────────────────────
// Services associés libres (nom + montant)
// ───────────────────────────────────────────────────────────────────────────

const SANS_SERVICES_HISTORIQUES = {
  ...YML62738,
  service_connectic: undefined, service_collecteur: undefined,
  service_divers: undefined, service_autre: undefined,
};

test('services libres — une ligne AUT par service nommé, montant FR accepté', () => {
  const lignes = genererLignesDepuisMachine({
    ...SANS_SERVICES_HISTORIQUES,
    services: [{ libelle: 'KPAX', montant: '12,5' }, { libelle: 'Collecteur', montant: 15 }, { libelle: 'Offert', montant: 0 }],
  });

  const services = parRef(lignes, 'AUT');
  assert.deepEqual(services.map(l => [l.categorie_ligne, l.designation, l.quantite, l.prix_unitaire_ht]), [
    ['PLC', 'KPAX', 1, 12.5],
    ['PLC', 'Collecteur', 1, 15],
  ]);
  assert.deepEqual(totaux(lignes), { ht: 115.25, tva: 23.05, ttc: 138.3 });
});

test('création avec services libres : liste stockée, lignes générées, colonnes historiques à 0', async () => {
  const { machine, lignes } = await dansUneTransactionAnnulee(async db => {
    const contrat = await creerContratCopieur(db, [{
      ...SANS_SERVICES_HISTORIQUES,
      services: [{ libelle: ' KPAX ', montant: '9,90' }],
    }]);
    const { rows: [m] } = await db.query('SELECT * FROM contrat_machines WHERE contrat_id = $1', [contrat.id]);
    return { machine: m, lignes: await lignesDuContrat(db, contrat.id) };
  });

  assert.deepEqual(machine.services, [{ libelle: 'KPAX', montant: 9.9 }]);
  assert.equal(Number(machine.service_collecteur), 0);
  assert.deepEqual(lignes.map(l => `${l.reference}|${l.designation}`), [
    'FORF1|Forfait coût copie noir et blanc', 'FORF2|Forfait coût copie couleur', 'AUT|KPAX',
  ]);
  assert.ok(lignes.every(l => l.est_auto));
});

test('machine importée (colonnes historiques) : convertie à l\'enregistrement, lignes importées reprises sans doublon', async () => {
  const r = await dansUneTransactionAnnulee(async db => {
    const contrat = await creerContratCopieur(db, []);
    const { rows: [m] } = await db.query(
      `INSERT INTO contrat_machines (contrat_id, numero_serie, cout_copie_nb, volume_forfait_nb,
         service_connectic, service_collecteur)
       VALUES ($1, 'IMPORT-1', 0.0045, 4500, 30, 15) RETURNING id`,
      [contrat.id],
    );
    const { rows: importees } = await db.query(
      `INSERT INTO contrat_lignes (contrat_id, ordre, categorie_ligne, reference, designation, quantite, prix_unitaire_ht)
       VALUES ($1, 0, 'Forfait Copie N&B', 'FORF1', 'Forfait coût copie noir et blanc', 4500, 0.0045),
              ($1, 1, 'Service Connectic', 'CNTC', 'Service Pass', 1, 30),
              ($1, 2, 'PLC', 'AUT', 'Service Collecteur', 1, 15)
       RETURNING id`,
      [contrat.id],
    );

    const fiche = await getContratById(contrat.id);
    const servicesAffiches = fiche.machines[0].services;
    await updateMachine(contrat.id, m.id, {
      services: [...servicesAffiches, { libelle: 'KPAX', montant: 9 }],
    });

    const { rows: [apres] } = await db.query('SELECT * FROM contrat_machines WHERE id = $1', [m.id]);
    return {
      servicesAffiches,
      apres,
      importeesIds: importees.map(l => l.id),
      lignes: await lignesDuContrat(db, contrat.id),
    };
  });

  assert.deepEqual(r.servicesAffiches, [
    { libelle: 'Service Pass', montant: 30 },
    { libelle: 'Service Collecteur', montant: 15 },
  ]);
  assert.equal(Number(r.apres.service_connectic), 0);
  assert.equal(Number(r.apres.service_collecteur), 0);
  assert.deepEqual(r.apres.services.map(s => s.libelle), ['Service Pass', 'Service Collecteur', 'KPAX']);

  assert.deepEqual(r.lignes.map(l => l.designation), [
    'Forfait coût copie noir et blanc', 'Service Pass', 'Service Collecteur', 'KPAX',
  ]);
  assert.ok(r.lignes.every(l => l.est_auto), 'toutes rattachées à la machine');
  for (const id of r.importeesIds) {
    assert.ok(r.lignes.some(l => l.id === id), `ligne importée ${id} reprise, pas dupliquée`);
  }
});

test('renommer un service remplace sa ligne, retirer un service la supprime', async () => {
  const { renommee, retiree } = await dansUneTransactionAnnulee(async db => {
    const contrat = await creerContratCopieur(db, [{
      ...SANS_SERVICES_HISTORIQUES, services: [{ libelle: 'KPAX', montant: 9 }],
    }]);
    const machineId = contrat.machines[0].id;
    await updateMachine(contrat.id, machineId, { services: [{ libelle: 'KPAX Pro', montant: 11 }] });
    const renommee = parRef(await lignesDuContrat(db, contrat.id), 'AUT');
    await updateMachine(contrat.id, machineId, { services: [] });
    return { renommee, retiree: parRef(await lignesDuContrat(db, contrat.id), 'AUT') };
  });

  assert.deepEqual(renommee.map(l => [l.designation, Number(l.prix_unitaire_ht)]), [['KPAX Pro', 11]]);
  assert.equal(retiree.length, 0);
});

test('service sans nom refusé', async () => {
  await assert.rejects(
    dansUneTransactionAnnulee(async db => {
      const contrat = await creerContratCopieur(db, []);
      await addMachine(contrat.id, { ...SANS_SERVICES_HISTORIQUES, services: [{ libelle: '  ', montant: 15 }] });
    }),
    /Service sans nom \(15 €\) sur la machine YML62738/,
  );
});

test('augmentation annuelle : les montants des services libres sont augmentés', async () => {
  const { services, details } = await dansUneTransactionAnnulee(async db => {
    const contrat = await creerContratCopieur(db, [{
      ...SANS_SERVICES_HISTORIQUES, services: [{ libelle: 'KPAX', montant: 15 }],
    }]);
    await db.query(
      `UPDATE contrats SET statut = 'Actif', date_installation = '2025-01-01',
         augmentation_active = true, augmentation_pourcentage = 10,
         augmentation_date_reference = '2025-06-01', augmentation_prochaine_date = '2026-01-01'
       WHERE id = $1`,
      [contrat.id],
    );
    const [application] = await appliquerAugmentationsDues(contrat.id, { dateReference: '2026-02-01', dbClient: db });
    const { rows: [m] } = await db.query('SELECT services FROM contrat_machines WHERE contrat_id = $1', [contrat.id]);
    return { services: m.services, details: application.details };
  });

  assert.deepEqual(services, [{ libelle: 'KPAX', montant: 16.5 }]);
  assert.ok(details.some(d => d.champ === 'services' && d.avant === 15 && d.apres === 16.5));
});

test('facturation : chaque service libre devient une ligne SERVICE à son nom', async () => {
  const lignes = await dansUneTransactionAnnulee(async db => {
    const contrat = await creerContratCopieur(db, [{
      ...SANS_SERVICES_HISTORIQUES,
      services: [{ libelle: 'KPAX', montant: 12.5 }, { libelle: 'Collecteur', montant: 15 }],
    }]);
    await db.query("UPDATE contrats SET statut = 'Actif' WHERE id = $1", [contrat.id]);
    const facture = await genererDepuisContrat(contrat.id, USER, {
      periode_debut: '2026-01-01', periode_fin: '2026-03-31',
    });
    const { rows } = await db.query(
      "SELECT designation, total_ht FROM facture_lignes WHERE facture_id = $1 AND type_ligne = 'SERVICE' ORDER BY position",
      [facture.id],
    );
    return rows;
  });

  assert.deepEqual(lignes.map(l => [l.designation, Number(l.total_ht)]), [['KPAX', 12.5], ['Collecteur', 15]]);
});

test.after(async () => { await pool.end(); });
