export const name = '087_add_temp_password_to_users';

// ---------------------------------------------------------------------------
// Invitation des comptes du portail client.
//
// Le mot de passe d'un compte client n'est plus choisi par un utilisateur
// interne : il est généré par le serveur, envoyé uniquement à l'adresse du
// client, et doit être remplacé à la première connexion.
//
// - must_change_password : le portail reste bloqué sur l'écran de changement
//   de mot de passe tant que le client n'a pas choisi le sien.
// - temp_password_expires_at : un mot de passe temporaire non utilisé cesse
//   d'être accepté après ce délai (il faut alors renvoyer l'invitation).
// ---------------------------------------------------------------------------

export async function up(client) {
  await client.query(`
    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS temp_password_expires_at TIMESTAMPTZ
  `);
}

export async function down(client) {
  await client.query(`
    ALTER TABLE users
      DROP COLUMN IF EXISTS must_change_password,
      DROP COLUMN IF EXISTS temp_password_expires_at
  `);
}
