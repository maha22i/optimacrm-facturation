export const name = '089_user_email_accounts';

/**
 * Comptes OAuth personnels (Google / Microsoft) pour envoyer factures et devis
 * depuis la boîte de l'utilisateur, à la place du SMTP société.
 */
export async function up(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS user_email_accounts (
      id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id                 UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tenant_id               UUID NOT NULL,
      provider                VARCHAR(20) NOT NULL
                                CHECK (provider IN ('google', 'microsoft')),
      email                   VARCHAR(255) NOT NULL,
      access_token_encrypted  TEXT NOT NULL,
      refresh_token_encrypted TEXT,
      token_expires_at        TIMESTAMPTZ,
      scope                   TEXT,
      send_enabled            BOOLEAN NOT NULL DEFAULT false,
      connected_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (user_id, provider)
    )
  `);

  await client.query(`
    CREATE INDEX IF NOT EXISTS idx_user_email_accounts_user
      ON user_email_accounts (user_id)
  `);

  await client.query(`
    CREATE INDEX IF NOT EXISTS idx_user_email_accounts_tenant
      ON user_email_accounts (tenant_id)
  `);

  // Au plus un compte d'envoi actif par utilisateur
  await client.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_user_email_accounts_one_active
      ON user_email_accounts (user_id)
      WHERE send_enabled = true
  `);

  await client.query(`
    ALTER TABLE user_email_accounts ENABLE ROW LEVEL SECURITY;
    ALTER TABLE user_email_accounts FORCE ROW LEVEL SECURITY;
  `);

  await client.query(`DROP POLICY IF EXISTS tenant_isolation ON user_email_accounts`);
  await client.query(`
    CREATE POLICY tenant_isolation ON user_email_accounts
      USING (tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
      WITH CHECK (tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
  `);
}

export async function down(client) {
  await client.query(`DROP POLICY IF EXISTS tenant_isolation ON user_email_accounts`);
  await client.query(`ALTER TABLE user_email_accounts DISABLE ROW LEVEL SECURITY`);
  await client.query(`DROP TABLE IF EXISTS user_email_accounts`);
}
