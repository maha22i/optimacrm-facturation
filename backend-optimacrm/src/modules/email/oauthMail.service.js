import jwt from 'jsonwebtoken';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import { query, runWithTenantContext } from '../../config/database.js';
import { ApiError } from '../../utils/ApiError.js';
import { encrypt, decrypt } from '../tickets/utils/cryptoImap.js';

const PROVIDERS = ['google', 'microsoft'];
const STATE_TTL_SEC = 600;

function frontendBase() {
  return (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '');
}

function redirectBase() {
  return (process.env.OAUTH_REDIRECT_BASE || process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '');
}

function callbackUrl(provider) {
  return `${redirectBase()}/api/email/oauth/${provider}/callback`;
}

export function isProviderConfigured(provider) {
  if (provider === 'google') {
    return Boolean(process.env.GOOGLE_OAUTH_CLIENT_ID && process.env.GOOGLE_OAUTH_CLIENT_SECRET);
  }
  if (provider === 'microsoft') {
    return Boolean(process.env.MICROSOFT_OAUTH_CLIENT_ID && process.env.MICROSOFT_OAUTH_CLIENT_SECRET);
  }
  return false;
}

export function getOAuthAvailability() {
  return {
    google: isProviderConfigured('google'),
    microsoft: isProviderConfigured('microsoft'),
  };
}

function assertProvider(provider) {
  if (!PROVIDERS.includes(provider)) {
    throw ApiError.badRequest('Fournisseur OAuth inconnu');
  }
  if (!isProviderConfigured(provider)) {
    throw ApiError.badRequest(
      `OAuth ${provider} non configuré sur le serveur. Contactez l'administrateur.`,
    );
  }
}

function signState({ userId, tenantId, provider }) {
  return jwt.sign(
    { typ: 'email_oauth', userId, tenantId, provider },
    process.env.JWT_SECRET,
    { expiresIn: STATE_TTL_SEC },
  );
}

function verifyState(state) {
  try {
    const payload = jwt.verify(state, process.env.JWT_SECRET);
    if (payload.typ !== 'email_oauth' || !payload.userId || !payload.provider) {
      throw new Error('state invalide');
    }
    return payload;
  } catch {
    throw ApiError.badRequest('Session OAuth expirée ou invalide. Réessayez.');
  }
}

export function buildAuthUrl(provider, { userId, tenantId }) {
  assertProvider(provider);
  const state = signState({ userId, tenantId, provider });
  const redirectUri = callbackUrl(provider);

  if (provider === 'google') {
    const params = new URLSearchParams({
      client_id: process.env.GOOGLE_OAUTH_CLIENT_ID,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: [
        'openid',
        'email',
        'profile',
        'https://www.googleapis.com/auth/gmail.send',
      ].join(' '),
      access_type: 'offline',
      prompt: 'consent',
      state,
    });
    return { url: `https://accounts.google.com/o/oauth2/v2/auth?${params}`, state };
  }

  const tenant = process.env.MICROSOFT_OAUTH_TENANT || 'common';
  const params = new URLSearchParams({
    client_id: process.env.MICROSOFT_OAUTH_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    response_mode: 'query',
    scope: [
      'openid',
      'email',
      'profile',
      'offline_access',
      'User.Read',
      'Mail.Send',
    ].join(' '),
    state,
  });
  return {
    url: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize?${params}`,
    state,
  };
}

async function exchangeGoogleCode(code) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_OAUTH_CLIENT_ID,
      client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET,
      redirect_uri: callbackUrl('google'),
      grant_type: 'authorization_code',
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw ApiError.badRequest(`Google OAuth : ${data.error_description || data.error || 'échec'}`);
  }
  return data;
}

async function exchangeMicrosoftCode(code) {
  const tenant = process.env.MICROSOFT_OAUTH_TENANT || 'common';
  const res = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: process.env.MICROSOFT_OAUTH_CLIENT_ID,
      client_secret: process.env.MICROSOFT_OAUTH_CLIENT_SECRET,
      redirect_uri: callbackUrl('microsoft'),
      grant_type: 'authorization_code',
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw ApiError.badRequest(`Microsoft OAuth : ${data.error_description || data.error || 'échec'}`);
  }
  return data;
}

async function fetchGoogleEmail(accessToken) {
  const res = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = await res.json();
  if (!res.ok || !data.email) {
    throw ApiError.badRequest('Impossible de récupérer l\'email Google');
  }
  return data.email;
}

async function fetchMicrosoftEmail(accessToken) {
  const res = await fetch('https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = await res.json();
  const email = data.mail || data.userPrincipalName;
  if (!res.ok || !email) {
    throw ApiError.badRequest('Impossible de récupérer l\'email Microsoft');
  }
  return email;
}

export async function handleOAuthCallback(provider, { code, state }) {
  assertProvider(provider);
  if (!code) throw ApiError.badRequest('Code OAuth manquant');
  const { userId, tenantId } = verifyState(state);

  const tokens = provider === 'google'
    ? await exchangeGoogleCode(code)
    : await exchangeMicrosoftCode(code);

  if (!tokens.access_token) {
    throw ApiError.badRequest('Jeton d\'accès manquant');
  }

  if (provider === 'google') {
    const granted = String(tokens.scope || '');
    if (!granted.includes('gmail.send') && !granted.includes('mail.google.com')) {
      throw ApiError.badRequest(
        'Permission Gmail manquante. Ajoutez le scope gmail.send dans Google Cloud (Accès aux données), puis reconnectez.',
      );
    }
  }

  const email = provider === 'google'
    ? await fetchGoogleEmail(tokens.access_token)
    : await fetchMicrosoftEmail(tokens.access_token);

  const expiresAt = tokens.expires_in
    ? new Date(Date.now() + Number(tokens.expires_in) * 1000)
    : null;

  // Callback hors middleware tenant : on pose le contexte RLS explicitement
  await runWithTenantContext(tenantId, async () => {
    const existing = await query(
      `SELECT refresh_token_encrypted FROM user_email_accounts
       WHERE user_id = $1 AND provider = $2`,
      [userId, provider],
    );
    const refreshEncrypted = tokens.refresh_token
      ? encrypt(tokens.refresh_token)
      : existing.rows[0]?.refresh_token_encrypted || null;

    if (!refreshEncrypted) {
      throw ApiError.badRequest(
        'Aucun refresh token reçu. Déconnectez l\'appli dans votre compte Google/Microsoft puis réessayez.',
      );
    }

    await query(
      `INSERT INTO user_email_accounts (
         user_id, tenant_id, provider, email,
         access_token_encrypted, refresh_token_encrypted, token_expires_at, scope,
         send_enabled, connected_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,false,NOW(),NOW())
       ON CONFLICT (user_id, provider) DO UPDATE SET
         email = EXCLUDED.email,
         access_token_encrypted = EXCLUDED.access_token_encrypted,
         refresh_token_encrypted = COALESCE(EXCLUDED.refresh_token_encrypted, user_email_accounts.refresh_token_encrypted),
         token_expires_at = EXCLUDED.token_expires_at,
         scope = EXCLUDED.scope,
         connected_at = NOW(),
         updated_at = NOW()`,
      [
        userId,
        tenantId,
        provider,
        email,
        encrypt(tokens.access_token),
        refreshEncrypted,
        expiresAt,
        tokens.scope || null,
      ],
    );
  });

  return {
    redirectUrl: `${frontendBase()}/dashboard/parametres?section=email&oauth=success&provider=${provider}`,
  };
}

export function oauthErrorRedirect(message) {
  const q = new URLSearchParams({ section: 'email', oauth: 'error', message: message.slice(0, 180) });
  return `${frontendBase()}/dashboard/parametres?${q}`;
}

function sanitizeAccount(row) {
  if (!row) return null;
  return {
    id: row.id,
    provider: row.provider,
    email: row.email,
    send_enabled: row.send_enabled,
    connected_at: row.connected_at,
    token_expires_at: row.token_expires_at,
  };
}

export async function listUserAccounts(userId) {
  const { rows } = await query(
    `SELECT id, provider, email, send_enabled, connected_at, token_expires_at
     FROM user_email_accounts
     WHERE user_id = $1
     ORDER BY provider`,
    [userId],
  );
  return rows.map(sanitizeAccount);
}

export async function setSendEnabled(userId, accountId, enabled) {
  const { rows } = await query(
    `SELECT id FROM user_email_accounts WHERE id = $1 AND user_id = $2`,
    [accountId, userId],
  );
  if (!rows[0]) throw ApiError.notFound('Compte email introuvable');

  if (enabled) {
    await query(
      `UPDATE user_email_accounts SET send_enabled = false, updated_at = NOW()
       WHERE user_id = $1 AND send_enabled = true`,
      [userId],
    );
  }

  const { rows: updated } = await query(
    `UPDATE user_email_accounts
     SET send_enabled = $3, updated_at = NOW()
     WHERE id = $1 AND user_id = $2
     RETURNING id, provider, email, send_enabled, connected_at, token_expires_at`,
    [accountId, userId, !!enabled],
  );
  return sanitizeAccount(updated[0]);
}

export async function disconnectAccount(userId, accountId) {
  const { rowCount } = await query(
    `DELETE FROM user_email_accounts WHERE id = $1 AND user_id = $2`,
    [accountId, userId],
  );
  if (!rowCount) throw ApiError.notFound('Compte email introuvable');
  return { success: true };
}

async function refreshGoogleToken(refreshToken) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_OAUTH_CLIENT_ID,
      client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw ApiError.badRequest(`Renouvellement Google échoué : ${data.error_description || data.error}`);
  }
  return data;
}

async function refreshMicrosoftToken(refreshToken) {
  const tenant = process.env.MICROSOFT_OAUTH_TENANT || 'common';
  const res = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.MICROSOFT_OAUTH_CLIENT_ID,
      client_secret: process.env.MICROSOFT_OAUTH_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
      scope: 'openid email profile offline_access User.Read Mail.Send',
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw ApiError.badRequest(`Renouvellement Microsoft échoué : ${data.error_description || data.error}`);
  }
  return data;
}

async function getFreshTokens(accountRow) {
  let accessToken = decrypt(accountRow.access_token_encrypted);
  const refreshToken = accountRow.refresh_token_encrypted
    ? decrypt(accountRow.refresh_token_encrypted)
    : null;

  const expiresSoon = accountRow.token_expires_at
    && new Date(accountRow.token_expires_at).getTime() < Date.now() + 60_000;

  if (expiresSoon || !accessToken) {
    if (!refreshToken) {
      throw ApiError.badRequest('Session email expirée. Reconnectez votre compte Google/Microsoft.');
    }
    const refreshed = accountRow.provider === 'google'
      ? await refreshGoogleToken(refreshToken)
      : await refreshMicrosoftToken(refreshToken);

    accessToken = refreshed.access_token;
    const expiresAt = refreshed.expires_in
      ? new Date(Date.now() + Number(refreshed.expires_in) * 1000)
      : null;
    const newRefresh = refreshed.refresh_token
      ? encrypt(refreshed.refresh_token)
      : accountRow.refresh_token_encrypted;

    await query(
      `UPDATE user_email_accounts
       SET access_token_encrypted = $2,
           refresh_token_encrypted = $3,
           token_expires_at = $4,
           updated_at = NOW()
       WHERE id = $1`,
      [accountRow.id, encrypt(accessToken), newRefresh, expiresAt],
    );
  }

  return { accessToken, refreshToken };
}

/**
 * Compte OAuth actif pour l'envoi (send_enabled), ou null → SMTP société.
 */
export async function getActiveSendAccount(userId) {
  if (!userId) return null;
  const { rows } = await query(
    `SELECT * FROM user_email_accounts
     WHERE user_id = $1 AND send_enabled = true
     LIMIT 1`,
    [userId],
  );
  return rows[0] || null;
}

/**
 * Construit un message MIME brut (base64url) pour l'API Gmail.
 */
async function buildGmailRawMessage({ fromName, fromEmail, to, replyTo, subject, html, attachments }) {
  const composer = new MailComposer({
    from: `"${fromName}" <${fromEmail}>`,
    to,
    replyTo: replyTo || fromEmail,
    subject,
    html,
    attachments: attachments || [],
  });
  const buffer = await composer.compile().build();
  return buffer.toString('base64url');
}

/**
 * Envoie un email via le compte OAuth personnel (API Gmail ou Microsoft Graph).
 */
export async function sendMailViaOAuth(accountRow, mail) {
  const { accessToken } = await getFreshTokens(accountRow);
  const fromName = mail.fromName || accountRow.email;
  const fromEmail = accountRow.email;

  if (accountRow.provider === 'google') {
    const raw = await buildGmailRawMessage({
      fromName,
      fromEmail,
      to: mail.to,
      replyTo: mail.replyTo || fromEmail,
      subject: mail.subject,
      html: mail.html,
      attachments: mail.attachments,
    });

    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
    });

    if (!res.ok) {
      const errText = await res.text();
      let msg = `Gmail API : ${res.status}`;
      try {
        const j = JSON.parse(errText);
        msg = j.error?.message || msg;
      } catch { /* ignore */ }
      if (/insufficient.*scope/i.test(msg) || res.status === 403) {
        throw ApiError.badRequest(
          'Permission Gmail insuffisante. Déconnectez puis reconnectez votre compte Google dans Paramètres > Email (et vérifiez le scope gmail.send dans Google Cloud).',
        );
      }
      throw ApiError.badRequest(`Erreur d'envoi Gmail : ${msg}`);
    }
    return;
  }

  // Microsoft Graph
  const attachments = (mail.attachments || []).map((a) => ({
    '@odata.type': '#microsoft.graph.fileAttachment',
    name: a.filename,
    contentType: a.contentType || 'application/octet-stream',
    contentBytes: Buffer.isBuffer(a.content)
      ? a.content.toString('base64')
      : Buffer.from(a.content).toString('base64'),
  }));

  const body = {
    message: {
      subject: mail.subject,
      body: { contentType: 'HTML', content: mail.html },
      toRecipients: [{ emailAddress: { address: mail.to } }],
      from: { emailAddress: { address: fromEmail, name: fromName } },
      replyTo: mail.replyTo
        ? [{ emailAddress: { address: mail.replyTo } }]
        : undefined,
      attachments: attachments.length ? attachments : undefined,
    },
    saveToSentItems: true,
  };

  const res = await fetch('https://graph.microsoft.com/v1.0/me/sendMail', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    let msg = `Microsoft Graph : ${res.status}`;
    try {
      const j = JSON.parse(errText);
      msg = j.error?.message || msg;
    } catch { /* ignore */ }
    throw ApiError.badRequest(`Erreur d'envoi Microsoft : ${msg}`);
  }
}
