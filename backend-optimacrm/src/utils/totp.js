import crypto from 'crypto';

// TOTP RFC 6238 (HMAC-SHA1, 6 chiffres, pas de 30 s) : paramètres par défaut
// de Google Authenticator / Microsoft Authenticator — ne pas les changer, la
// plupart des applications ignorent les variantes.
const STEP_SECONDS = 30;
const DIGITS = 6;
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

export function base32Decode(input) {
  const clean = String(input).toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const char of clean) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx === -1) throw new Error('Secret base32 invalide');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** Secret de 160 bits (taille recommandée par la RFC 4226 pour HMAC-SHA1). */
export function generateSecret() {
  return base32Encode(crypto.randomBytes(20));
}

export function currentStep(now = Date.now()) {
  return Math.floor(now / 1000 / STEP_SECONDS);
}

function codeForStep(secretBase32, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = crypto.createHmac('sha1', base32Decode(secretBase32)).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary = (hmac.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS;
  return String(binary).padStart(DIGITS, '0');
}

/**
 * Vérifie un code en tolérant ±1 pas (décalage d'horloge du téléphone).
 * Renvoie le pas de temps reconnu, ou null. Tout pas <= lastStep est refusé :
 * un code déjà accepté ne peut pas être rejoué.
 */
export function verifyTotp(secretBase32, code, { lastStep = null, window = 1, now = Date.now() } = {}) {
  const normalized = String(code ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(normalized)) return null;

  const step = currentStep(now);
  const given = Buffer.from(normalized);
  let matched = null;
  for (let delta = -window; delta <= window; delta++) {
    const candidate = step + delta;
    const expected = Buffer.from(codeForStep(secretBase32, candidate));
    // Comparaison sur toutes les fenêtres, sans sortie anticipée.
    if (crypto.timingSafeEqual(expected, given) && matched === null) matched = candidate;
  }
  if (matched === null) return null;
  if (lastStep !== null && lastStep !== undefined && matched <= Number(lastStep)) return null;
  return matched;
}

export function buildOtpAuthUrl({ secret, accountName, issuer }) {
  const label = encodeURIComponent(`${issuer}:${accountName}`);
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(DIGITS),
    period: String(STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}
