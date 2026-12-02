export const name = '088_unique_client_portal_account';

// ---------------------------------------------------------------------------
// Un client métier (clients.id) ne peut avoir qu'un seul compte portail
// (users.role = 'client'). Empêche en base la création d'un 2e espace client
// pour la même fiche, même en cas de courses concurrentes.
// ---------------------------------------------------------------------------

export async function up(client) {
  await client.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_one_portal_per_client
    ON users (client_id)
    WHERE role = 'client' AND client_id IS NOT NULL
  `);
}

export async function down(client) {
  await client.query(`DROP INDEX IF EXISTS idx_users_one_portal_per_client`);
}
