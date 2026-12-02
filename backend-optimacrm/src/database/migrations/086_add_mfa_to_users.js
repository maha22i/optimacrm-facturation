export const name = '086_add_mfa_to_users';

// ---------------------------------------------------------------------------
// Double authentification TOTP (Google / Microsoft Authenticator…), activée
// par chaque utilisateur depuis ses paramètres.
//
// - mfa_secret / mfa_pending_secret : secrets chiffrés AES-256-GCM, jamais en
//   clair. Le secret « pending » n'existe que pendant l'enrôlement, tant que
//   l'utilisateur n'a pas confirmé un premier code.
// - mfa_last_step : dernier pas de temps TOTP accepté, pour refuser le rejeu
//   d'un code déjà utilisé.
// - mfa_recovery_codes : empreintes SHA-256 des codes de secours restants.
// - mfa_failed_attempts / mfa_locked_until : verrouillage temporaire du
//   compte après plusieurs codes erronés.
// ---------------------------------------------------------------------------

export async function up(client) {
  await client.query(`
    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS mfa_secret TEXT,
      ADD COLUMN IF NOT EXISTS mfa_pending_secret TEXT,
      ADD COLUMN IF NOT EXISTS mfa_enabled_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS mfa_last_step BIGINT,
      ADD COLUMN IF NOT EXISTS mfa_recovery_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS mfa_failed_attempts INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS mfa_locked_until TIMESTAMPTZ
  `);
}

export async function down(client) {
  await client.query(`
    ALTER TABLE users
      DROP COLUMN IF EXISTS mfa_enabled,
      DROP COLUMN IF EXISTS mfa_secret,
      DROP COLUMN IF EXISTS mfa_pending_secret,
      DROP COLUMN IF EXISTS mfa_enabled_at,
      DROP COLUMN IF EXISTS mfa_last_step,
      DROP COLUMN IF EXISTS mfa_recovery_codes,
      DROP COLUMN IF EXISTS mfa_failed_attempts,
      DROP COLUMN IF EXISTS mfa_locked_until
  `);
}
