export const name = '094_platform_email_config';

// ---------------------------------------------------------------------------
// SMTP de la plateforme, géré par le super-admin.
//
// Ligne unique (id = 1), sans tenant_id ni RLS : la table n'est lue que par
// le module super-admin et par les envois système (liens de réinitialisation
// de mot de passe) quand le tenant n'a pas configuré son propre SMTP.
//
// smtp_password est chiffré en AES-256-GCM (EMAIL_ENCRYPTION_KEY, même
// format iv:authTag:ciphertext que les boîtes IMAP des tickets).
// ---------------------------------------------------------------------------

export async function up(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS platform_email_config (
      id                     SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      smtp_host              VARCHAR(255),
      smtp_port              INTEGER NOT NULL DEFAULT 587,
      smtp_secure            BOOLEAN NOT NULL DEFAULT false,
      smtp_user              VARCHAR(255),
      smtp_password          TEXT,
      smtp_from_name         VARCHAR(255),
      smtp_from_email        VARCHAR(255),
      reply_to_email         VARCHAR(255),
      est_configure          BOOLEAN NOT NULL DEFAULT false,
      derniere_verification  TIMESTAMPTZ,
      updated_by             UUID REFERENCES users(id) ON DELETE SET NULL,
      updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await client.query('INSERT INTO platform_email_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING');
}

export async function down(client) {
  await client.query('DROP TABLE IF EXISTS platform_email_config');
}
