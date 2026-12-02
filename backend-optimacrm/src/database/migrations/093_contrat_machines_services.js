export const name = '093_contrat_machines_services';

// ---------------------------------------------------------------------------
// Services associés d'une machine copieur, libres : liste [{ libelle, montant }]
// saisie sur la fiche contrat.
//
// Les colonnes service_connectic / collecteur / divers / autre restent lues
// (imports, machines existantes) : aucune donnée n'est convertie ici. Une
// machine passe sur la liste quand elle est enregistrée depuis la fiche.
// ---------------------------------------------------------------------------

export async function up(client) {
  await client.query(`
    ALTER TABLE contrat_machines
      ADD COLUMN IF NOT EXISTS services JSONB NOT NULL DEFAULT '[]'::jsonb
  `);
}

export async function down(client) {
  await client.query(`ALTER TABLE contrat_machines DROP COLUMN IF EXISTS services`);
}
