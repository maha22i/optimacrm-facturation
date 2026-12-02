export const name = '085_add_visible_portail';

// ---------------------------------------------------------------------------
// Visibilité des documents sur le portail client : le tenant peut masquer
// une facture, un contrat ou un devis précis. Visible par défaut, y compris
// pour les documents existants.
// ---------------------------------------------------------------------------

const TABLES = ['factures', 'contrats', 'devis'];

export async function up(client) {
  for (const table of TABLES) {
    await client.query(`
      ALTER TABLE ${table}
        ADD COLUMN IF NOT EXISTS visible_portail BOOLEAN NOT NULL DEFAULT true
    `);
  }
}

export async function down(client) {
  for (const table of TABLES) {
    await client.query(`ALTER TABLE ${table} DROP COLUMN IF EXISTS visible_portail`);
  }
}
