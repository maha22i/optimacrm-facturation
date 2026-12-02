export const name = '092_contrat_lignes_machine_auto';

// ---------------------------------------------------------------------------
// Lignes de contrat copieur dérivées d'une machine (forfaits FORF1 / FORF2 et
// services). machine_id + est_auto identifient les lignes que la
// synchronisation machine → lignes a le droit de réécrire ; une ligne sans
// machine_id est une ligne manuelle, jamais touchée.
//
// ON DELETE CASCADE : supprimer la machine supprime ses lignes générées.
// ---------------------------------------------------------------------------

export async function up(client) {
  await client.query(`
    ALTER TABLE contrat_lignes
      ADD COLUMN IF NOT EXISTS machine_id INTEGER REFERENCES contrat_machines(id) ON DELETE CASCADE,
      ADD COLUMN IF NOT EXISTS est_auto   BOOLEAN NOT NULL DEFAULT false
  `);
  await client.query(`
    CREATE INDEX IF NOT EXISTS idx_contrat_lignes_machine
      ON contrat_lignes (machine_id)
      WHERE machine_id IS NOT NULL
  `);
}

export async function down(client) {
  await client.query(`DROP INDEX IF EXISTS idx_contrat_lignes_machine`);
  await client.query(`
    ALTER TABLE contrat_lignes
      DROP COLUMN IF EXISTS machine_id,
      DROP COLUMN IF EXISTS est_auto
  `);
}
