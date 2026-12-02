import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import QRCode from 'qrcode';
import { query } from '../../config/database.js';
import { ApiError } from '../../utils/ApiError.js';
import { generateSecret, verifyTotp, buildOtpAuthUrl } from '../../utils/totp.js';

const ISSUER = process.env.MFA_ISSUER || 'OptimaCRM';
const RECOVERY_CODE_COUNT = 10;
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const MFA_TOKEN_PURPOSE = 'mfa_login';
const MFA_TOKEN_TTL = '5m';

// ---------------------------------------------------------------------------
// Chiffrement des secrets TOTP (AES-256-GCM, format "iv:authTag:ciphertext")
// ---------------------------------------------------------------------------

// Changer de clé rend illisibles les secrets déjà enregistrés : les
// utilisateurs concernés devront faire réinitialiser leur 2FA par un admin.
function getKey() {
  const hex = process.env.MFA_ENCRYPTION_KEY || process.env.EMAIL_ENCRYPTION_KEY;
  const key = hex ? Buffer.from(hex, 'hex') : null;
  if (!key || key.length !== 32) {
    console.error('[MFA] MFA_ENCRYPTION_KEY (ou EMAIL_ENCRYPTION_KEY) absente ou invalide : 32 octets en hexadécimal attendus.');
    throw new ApiError(500, 'La double authentification n\'est pas configurée sur le serveur');
  }
  return key;
}

function encryptSecret(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${data.toString('hex')}`;
}

function decryptSecret(payload) {
  const [ivHex, tagHex, dataHex] = String(payload).split(':');
  const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
}

// ---------------------------------------------------------------------------
// Codes de secours : 10 caractères sans caractères ambigus (0/O, 1/I…),
// stockés uniquement sous forme d'empreinte SHA-256.
// ---------------------------------------------------------------------------

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function normalizeRecoveryCode(code) {
  return String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function hashRecoveryCode(code) {
  return crypto.createHash('sha256').update(normalizeRecoveryCode(code)).digest('hex');
}

function generateRecoveryCodes() {
  return Array.from({ length: RECOVERY_CODE_COUNT }, () => {
    const chars = Array.from(crypto.randomBytes(10), (b) => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]).join('');
    return `${chars.slice(0, 5)}-${chars.slice(5)}`;
  });
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

async function loadMfaRow(userId) {
  const { rows } = await query(
    `SELECT id, email, password, mfa_enabled, mfa_secret, mfa_pending_secret, mfa_enabled_at,
            mfa_last_step, mfa_recovery_codes, mfa_failed_attempts, mfa_locked_until
     FROM users WHERE id = $1`,
    [userId],
  );
  if (rows.length === 0) throw ApiError.notFound('Utilisateur introuvable');
  return rows[0];
}

export async function getStatus(userId) {
  const row = await loadMfaRow(userId);
  return {
    enabled: row.mfa_enabled,
    enabled_at: row.mfa_enabled_at,
    recovery_codes_remaining: row.mfa_enabled ? (row.mfa_recovery_codes || []).length : 0,
  };
}

// ---------------------------------------------------------------------------
// Vérification d'un second facteur (TOTP ou code de secours)
// ---------------------------------------------------------------------------

async function registerFailure(userId) {
  const { rows } = await query(
    `UPDATE users SET
       mfa_failed_attempts = CASE WHEN mfa_failed_attempts + 1 >= $2 THEN 0 ELSE mfa_failed_attempts + 1 END,
       mfa_locked_until    = CASE WHEN mfa_failed_attempts + 1 >= $2
                                  THEN NOW() + ($3 || ' minutes')::interval
                                  ELSE mfa_locked_until END
     WHERE id = $1
     RETURNING mfa_locked_until`,
    [userId, MAX_FAILED_ATTEMPTS, String(LOCK_MINUTES)],
  );
  const lockedUntil = rows[0]?.mfa_locked_until;
  if (lockedUntil && new Date(lockedUntil) > new Date()) {
    throw new ApiError(429, `Trop de codes erronés. Réessayez dans ${LOCK_MINUTES} minutes.`);
  }
}

function assertNotLocked(row) {
  if (row.mfa_locked_until && new Date(row.mfa_locked_until) > new Date()) {
    const minutes = Math.ceil((new Date(row.mfa_locked_until) - Date.now()) / 60000);
    throw new ApiError(429, `Trop de codes erronés. Réessayez dans ${minutes} minute${minutes > 1 ? 's' : ''}.`);
  }
}

/**
 * Valide un code à 6 chiffres ou un code de secours pour un utilisateur ayant
 * la 2FA active. Le code accepté est « consommé » de façon atomique : un code
 * TOTP ne peut servir qu'une fois, un code de secours est retiré de la liste.
 */
export async function verifySecondFactor(userId, code) {
  const row = await loadMfaRow(userId);
  if (!row.mfa_enabled || !row.mfa_secret) throw ApiError.badRequest('La double authentification n\'est pas activée');
  assertNotLocked(row);

  const raw = String(code ?? '').trim();
  let method = null;

  if (/^\d{3}\s?\d{3}$/.test(raw)) {
    const step = verifyTotp(decryptSecret(row.mfa_secret), raw, { lastStep: row.mfa_last_step });
    if (step !== null) {
      const { rowCount } = await query(
        `UPDATE users SET mfa_last_step = $2, mfa_failed_attempts = 0, mfa_locked_until = NULL
         WHERE id = $1 AND (mfa_last_step IS NULL OR mfa_last_step < $2)`,
        [userId, step],
      );
      if (rowCount === 1) method = 'totp';
    }
  } else if (normalizeRecoveryCode(raw).length === 10) {
    const { rowCount } = await query(
      `UPDATE users SET mfa_recovery_codes = mfa_recovery_codes - $2::text,
                        mfa_failed_attempts = 0, mfa_locked_until = NULL
       WHERE id = $1 AND mfa_recovery_codes ? $2::text`,
      [userId, hashRecoveryCode(raw)],
    );
    if (rowCount === 1) method = 'recovery';
  }

  if (!method) {
    await registerFailure(userId);
    // 400 et non 401 : côté front, un 401 sur une route authentifiée signifie
    // « session expirée » et déconnecte l'utilisateur.
    throw ApiError.badRequest('Code de vérification invalide');
  }
  return { method };
}

// ---------------------------------------------------------------------------
// Jeton intermédiaire de connexion (mot de passe validé, 2FA en attente)
// ---------------------------------------------------------------------------

export function signMfaToken(userId) {
  return jwt.sign({ userId, purpose: MFA_TOKEN_PURPOSE }, process.env.JWT_SECRET, { expiresIn: MFA_TOKEN_TTL });
}

export function readMfaToken(token) {
  let payload;
  try {
    payload = jwt.verify(String(token ?? ''), process.env.JWT_SECRET);
  } catch {
    throw ApiError.unauthorized('Étape de vérification expirée, reconnectez-vous');
  }
  if (payload.purpose !== MFA_TOKEN_PURPOSE || !payload.userId) {
    throw ApiError.unauthorized('Étape de vérification expirée, reconnectez-vous');
  }
  return payload.userId;
}

// ---------------------------------------------------------------------------
// Activation / désactivation par l'utilisateur
// ---------------------------------------------------------------------------

export async function startSetup(userId) {
  const row = await loadMfaRow(userId);
  if (row.mfa_enabled) throw ApiError.conflict('La double authentification est déjà activée');

  const secret = generateSecret();
  await query('UPDATE users SET mfa_pending_secret = $2 WHERE id = $1', [userId, encryptSecret(secret)]);

  const otpauthUrl = buildOtpAuthUrl({ secret, accountName: row.email, issuer: ISSUER });
  const qrCode = await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 220 });
  return {
    secret: secret.match(/.{1,4}/g).join(' '),
    otpauth_url: otpauthUrl,
    qr_code: qrCode,
    issuer: ISSUER,
    account: row.email,
  };
}

export async function confirmSetup(userId, code) {
  const row = await loadMfaRow(userId);
  if (row.mfa_enabled) throw ApiError.conflict('La double authentification est déjà activée');
  if (!row.mfa_pending_secret) throw ApiError.badRequest('Aucune configuration en cours, recommencez l\'activation');
  assertNotLocked(row);

  const step = verifyTotp(decryptSecret(row.mfa_pending_secret), code);
  if (step === null) {
    await registerFailure(userId);
    throw ApiError.badRequest('Code invalide. Vérifiez l\'heure de votre téléphone et réessayez.');
  }

  const recoveryCodes = generateRecoveryCodes();
  await query(
    `UPDATE users SET mfa_enabled = true, mfa_secret = mfa_pending_secret, mfa_pending_secret = NULL,
                      mfa_enabled_at = NOW(), mfa_last_step = $2, mfa_recovery_codes = $3::jsonb,
                      mfa_failed_attempts = 0, mfa_locked_until = NULL, updated_at = NOW()
     WHERE id = $1`,
    [userId, step, JSON.stringify(recoveryCodes.map(hashRecoveryCode))],
  );
  return { recovery_codes: recoveryCodes };
}

export async function disable(userId, password, code) {
  const row = await loadMfaRow(userId);
  if (!row.mfa_enabled) throw ApiError.badRequest('La double authentification n\'est pas activée');

  const validPassword = await bcrypt.compare(String(password ?? ''), row.password);
  if (!validPassword) throw ApiError.badRequest('Mot de passe incorrect');

  await verifySecondFactor(userId, code);
  await clearMfa(userId);
}

export async function regenerateRecoveryCodes(userId, code) {
  await verifySecondFactor(userId, code);
  const recoveryCodes = generateRecoveryCodes();
  await query(
    'UPDATE users SET mfa_recovery_codes = $2::jsonb, updated_at = NOW() WHERE id = $1',
    [userId, JSON.stringify(recoveryCodes.map(hashRecoveryCode))],
  );
  return { recovery_codes: recoveryCodes };
}

/** Désactivation forcée par un admin (téléphone perdu sans code de secours). */
export async function adminReset(userId) {
  const { rows } = await query(
    'SELECT id, email, first_name, last_name, mfa_enabled FROM users WHERE id = $1',
    [userId],
  );
  if (rows.length === 0) throw ApiError.notFound('Utilisateur introuvable');
  await clearMfa(userId);
  return rows[0];
}

async function clearMfa(userId) {
  await query(
    `UPDATE users SET mfa_enabled = false, mfa_secret = NULL, mfa_pending_secret = NULL,
                      mfa_enabled_at = NULL, mfa_last_step = NULL, mfa_recovery_codes = '[]'::jsonb,
                      mfa_failed_attempts = 0, mfa_locked_until = NULL, updated_at = NOW()
     WHERE id = $1`,
    [userId],
  );
}