export const name = '090_unique_user_email_ci';

// ---------------------------------------------------------------------------
// L'email est l'identifiant de connexion de tous les comptes (utilisateurs
// internes et comptes espace client) : il doit être unique sans tenir compte
// de la casse ni des espaces, tous tenants confondus.
// ---------------------------------------------------------------------------

export async function up(client) {
  await client.query(`UPDATE users SET email = LOWER(TRIM(email)) WHERE email <> LOWER(TRIM(email))`);
  await client.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_ci
    ON users (LOWER(email))
  `);
}

export async function down(client) {
  await client.query(`DROP INDEX IF EXISTS idx_users_email_ci`);
}
