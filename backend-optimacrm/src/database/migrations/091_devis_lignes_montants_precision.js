export const name = '091_devis_lignes_montants_precision';

// ---------------------------------------------------------------------------
// Les montants de ligne de devis (quantité × PU) ne sont plus arrondis au
// centime : 1 × 0,006 € doit valoir 0,006 €, pas 0,01 €. Seuls les totaux du
// devis (table devis) restent arrondis à 2 décimales.
//
// Les lignes existantes sont recalculées depuis quantité / PU / remise avec la
// même formule que calculerMontantsLigne(). Les totaux des devis ne sont pas
// modifiés.
// ---------------------------------------------------------------------------

export async function up(client) {
  await client.query(`
    ALTER TABLE devis_lignes
      ALTER COLUMN montant_ht  TYPE NUMERIC(20, 10),
      ALTER COLUMN montant_tva TYPE NUMERIC(20, 10),
      ALTER COLUMN montant_ttc TYPE NUMERIC(20, 10)
  `);

  await client.query(`
    UPDATE devis_lignes dl SET
      montant_ht  = c.ht,
      montant_tva = c.ht * dl.taux_tva / 100,
      montant_ttc = c.ht * (1 + dl.taux_tva / 100)
    FROM (
      SELECT id,
        CASE remise_ligne_type
          WHEN 'POURCENTAGE' THEN quantite * prix_unitaire_ht * (1 - remise_ligne_valeur / 100)
          ELSE quantite * prix_unitaire_ht - remise_ligne_valeur
        END AS ht
      FROM devis_lignes
      WHERE type NOT IN ('COMMENTAIRE', 'SAUT_DE_LIGNE', 'SOUS_TOTAL')
    ) c
    WHERE dl.id = c.id
  `);
}

export async function down(client) {
  await client.query(`
    ALTER TABLE devis_lignes
      ALTER COLUMN montant_ht  TYPE NUMERIC(12, 2),
      ALTER COLUMN montant_tva TYPE NUMERIC(12, 2),
      ALTER COLUMN montant_ttc TYPE NUMERIC(12, 2)
  `);
}
