// Facturation copieur machine par machine et lignes de contrat, jouée contre
// la base de dev sur le lot A-2938 (forfait porté par 3EQ05364, 3EQ05050
// attachée). Chaque scénario modifie le contrat dans une transaction
// annulée : rien n'est persisté. Contrat distinct de facturation-lot, dont
// les tests tournent en parallèle de ceux-ci.
//
//   npm test

import test, { before } from 'node:test';
import assert from 'node:assert/strict';

import { pool, runWithTenantContext, getClient } from '../src/config/database.js';
import { genererDepuisContrat } from '../src/modules/factures/facture.service.js';
import { lignesContratFacturablesCopieur } from '../src/modules/contrats/lignesMachine.service.js';

const TENANT = process.env.TEST_TENANT_ID || '3c2424b8-b557-471a-8c4a-2a14b44aafb8';
const USER = process.env.TEST_USER_ID || '1d63a231-8ffd-4e46-9e39-55afabe1e53a';
const PERIODE = { debut: '2026-07-01', fin: '2026-09-30' };
const ROLLBACK = Symbol('rollback');

const CONTRAT = 'A-2938';
const PRINCIPALE = { serie: '3EQ05364', parc_id: 565 };
const ATTACHEE = { serie: '3EQ05050', parc_id: 563 };

function releve({ parc_id, statut = 'OK', volume_nb = 0, volume_couleur = 0 }) {
  return { parc_id, statut, volume_nb, volume_couleur, compteur_nb: 100000, compteur_couleur: 50000 };
}

async function genererAvecRollback(releves, preparer = async () => {}) {
  let sortie = null;
  try {
    await runWithTenantContext(TENANT, async () => {
      const db = getClient();
      const { rows: [contrat] } = await db.query(
        'SELECT id FROM contrats WHERE numero_contrat = $1 AND deleted_at IS NULL', [CONTRAT]
      );
      assert.ok(contrat, `Contrat ${CONTRAT} absent de la base de test`);
      await preparer(db, contrat.id);

      for (const r of releves) {
        await db.query(
          `INSERT INTO releves_compteurs (
             machine_id, date_releve, date_debut_periode, date_fin_periode,
             compteur_nb, compteur_couleur, ancien_compteur_nb, ancien_compteur_couleur,
             volume_nb, volume_couleur, depassement_nb, depassement_couleur,
             montant_depassement_nb, montant_depassement_couleur,
             forfait_nb, forfait_couleur, statut, source, est_facture
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,0,0,0,0,0,$11,'Import',false)`,
          [
            r.parc_id, PERIODE.fin, PERIODE.debut, PERIODE.fin,
            r.compteur_nb, r.compteur_couleur,
            r.compteur_nb - r.volume_nb, r.compteur_couleur - r.volume_couleur,
            r.volume_nb, r.volume_couleur, r.statut,
          ]
        );
      }

      try {
        const facture = await genererDepuisContrat(contrat.id, USER, {
          periode_debut: PERIODE.debut, periode_fin: PERIODE.fin,
        });
        const { rows: lignes } = await db.query(
          `SELECT type_ligne, reference, designation, description, quantite,
                  prix_unitaire, total_ht
           FROM facture_lignes WHERE facture_id = $1 ORDER BY position`,
          [facture.id]
        );
        sortie = { total_ht: Number(facture.total_ht), lignes };
      } catch (err) {
        sortie = { erreur: err.message, lignes: [] };
      }

      throw ROLLBACK;
    });
  } catch (err) {
    if (err !== ROLLBACK) throw err;
  }
  return sortie;
}

const refs = (res, reference) => res.lignes.filter(l => l.reference === reference);

before(async () => {
  const { rows } = await pool.query('SELECT 1');
  assert.equal(rows.length, 1, 'base de test injoignable');
});

// ───────────────────────────────────────────────────────────────────────────
// Lot où deux machines ont leur forfait : plus de blocage, chaque machine est
// facturée avec son forfait et son propre dépassement.
// ───────────────────────────────────────────────────────────────────────────

const donnerUnForfaitALAttachee = async (db, contratId) => {
  await db.query(
    `UPDATE contrat_machines SET volume_forfait_nb = 1000, cout_copie_nb = 0.01
     WHERE contrat_id = $1 AND numero_serie = $2`,
    [contratId, ATTACHEE.serie]
  );
};

// Principale sous son forfait de 8925 ; l'attachée, relevée avant qu'elle
// ait son forfait, dépasse ses 1000 copies de 500.
const relevesDeuxForfaits = () => [
  releve({ parc_id: PRINCIPALE.parc_id, volume_nb: 5000 }),
  releve({ parc_id: ATTACHEE.parc_id, statut: 'LOT_ATTACHEE', volume_nb: 1500 }),
];

test('lot à deux forfaits — facturé machine par machine au lieu d\'être bloqué', async () => {
  const res = await genererAvecRollback(relevesDeuxForfaits(), donnerUnForfaitALAttachee);

  assert.equal(res.erreur, undefined);
  const forfaits = refs(res, 'FORF1');
  assert.equal(forfaits.length, 2, 'un forfait N&B par machine qui en a un');
  assert.match(forfaits[0].description, new RegExp(PRINCIPALE.serie));
  assert.match(forfaits[1].description, new RegExp(ATTACHEE.serie));
  assert.equal(Number(forfaits[1].total_ht), 10);
});

test('lot à deux forfaits — dépassement calculé sur le relevé de la machine, même ancien relevé « attaché »', async () => {
  const res = await genererAvecRollback(relevesDeuxForfaits(), donnerUnForfaitALAttachee);

  const regul = refs(res, 'REGUL_NB');
  assert.equal(regul.length, 1, 'seule l\'attachée dépasse son forfait');
  assert.equal(Number(regul[0].quantite), 500, '1500 relevées - 1000 de forfait');
  assert.equal(Number(regul[0].total_ht), 5);
  assert.match(regul[0].description, new RegExp(ATTACHEE.serie));
});

// ───────────────────────────────────────────────────────────────────────────
// Lignes saisies sur le contrat : facturées une fois, en plus des machines.
// ───────────────────────────────────────────────────────────────────────────

const ajouterLignesContrat = async (db, contratId) => {
  const { rows: [principale] } = await db.query(
    'SELECT id FROM contrat_machines WHERE contrat_id = $1 AND numero_serie = $2',
    [contratId, PRINCIPALE.serie]
  );
  const inserer = (categorie, reference, designation, prix, { est_auto = false, machine_id = null } = {}) => db.query(
    `INSERT INTO contrat_lignes (contrat_id, ordre, categorie_ligne, reference, designation,
       quantite, prix_unitaire_ht, taux_tva, actif, est_auto, machine_id)
     VALUES ($1, 100, $2, $3, $4, 1, $5, 20, true, $6, $7)`,
    [contratId, categorie, reference, designation, prix, est_auto, machine_id]
  );
  await inserer('Services', null, 'KPAX contrat', 30);
  await inserer('Autre', null, 'Abonnement', 999);
  await inserer('Forfait Copie N&B', 'FORF1', 'Forfait coût copie noir et blanc', 77, { est_auto: true, machine_id: principale.id });
};

test('lignes du contrat — un service saisi sur le contrat est facturé une seule fois', async () => {
  const releves = () => [
    releve({ parc_id: PRINCIPALE.parc_id, volume_nb: 5000 }),
    releve({ parc_id: ATTACHEE.parc_id, volume_nb: 1000 }),
  ];
  const sans = await genererAvecRollback(releves());
  const avec = await genererAvecRollback(releves(), ajouterLignesContrat);

  assert.equal(avec.erreur, undefined);
  const kpax = avec.lignes.filter(l => l.designation === 'KPAX contrat');
  assert.equal(kpax.length, 1);
  assert.equal(kpax[0].type_ligne, 'SERVICE');
  assert.equal(Number(kpax[0].total_ht), 30);
  assert.equal(avec.lignes.filter(l => l.designation === 'Abonnement').length, 0, 'la ligne Abonnement importée n\'est pas facturée');
  assert.equal(refs(avec, 'FORF1').length, refs(sans, 'FORF1').length, 'la ligne générée depuis la machine ne double pas son forfait');
  assert.equal(Math.round((avec.total_ht - sans.total_ht) * 100) / 100, 30, 'seul le service du contrat s\'ajoute');
});

test('lignes du contrat — tri des lignes facturables', () => {
  const lignes = [
    { designation: 'KPAX contrat', categorie_ligne: 'Services', reference: null, actif: true },
    { designation: 'Abonnement', categorie_ligne: 'Autre', reference: null, actif: true },
    { designation: 'Forfait coût copie noir et blanc', reference: 'FORF1', est_auto: true, machine_id: 3, actif: true },
    { designation: 'Service Pass', reference: 'CNTC', actif: true },
    { designation: 'Location', categorie_ligne: 'Location Matériel', actif: false },
  ];
  assert.deepEqual(lignesContratFacturablesCopieur(lignes).map(l => l.designation), ['KPAX contrat']);
});
