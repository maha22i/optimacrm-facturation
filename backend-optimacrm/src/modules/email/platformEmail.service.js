import { query } from '../../config/database.js';
import { ApiError } from '../../utils/ApiError.js';
import { encrypt, decrypt } from '../tickets/utils/cryptoImap.js';
import { createTransporter, escapeHtml, getEmailConfigRaw } from './email.service.js';

// ---------------------------------------------------------------------------
// SMTP de la plateforme (table platform_email_config, ligne unique id = 1).
//
// Sert aux envois du super-admin et, en secours, aux emails système d'un
// tenant qui n'a pas configuré son propre SMTP (cf. resolveSystemMailConfig).
// ---------------------------------------------------------------------------

const MASQUE = '••••••••';

const CHAMPS = [
  'smtp_host', 'smtp_port', 'smtp_secure', 'smtp_user',
  'smtp_from_name', 'smtp_from_email', 'reply_to_email',
];
const CHAMPS_CONNEXION = ['smtp_host', 'smtp_port', 'smtp_secure', 'smtp_user'];

async function lireLigne() {
  const { rows } = await query('SELECT * FROM platform_email_config WHERE id = 1');
  if (rows[0]) return rows[0];
  const { rows: [cree] } = await query(
    'INSERT INTO platform_email_config (id) VALUES (1) ON CONFLICT (id) DO UPDATE SET id = 1 RETURNING *',
  );
  return cree;
}

function chiffrer(motDePasse) {
  try {
    return encrypt(motDePasse);
  } catch (err) {
    console.error('[PlatformEmail]', err.message);
    throw ApiError.badRequest('Impossible de chiffrer le mot de passe SMTP : EMAIL_ENCRYPTION_KEY est absente ou invalide sur le serveur.');
  }
}

function dechiffrer(payload) {
  if (!payload) return null;
  try {
    return decrypt(payload);
  } catch (err) {
    console.error('[PlatformEmail] Mot de passe SMTP illisible :', err.message);
    return null;
  }
}

function versPublic(ligne) {
  const { smtp_password, updated_by, ...reste } = ligne;
  return { ...reste, smtp_password: smtp_password ? MASQUE : '' };
}

/** Configuration affichable (mot de passe masqué). */
export async function getPlatformEmailConfig() {
  return versPublic(await lireLigne());
}

/** Configuration exploitable par createTransporter (mot de passe en clair), ou null si inutilisable. */
export async function getPlatformMailConfig() {
  const ligne = await lireLigne();
  if (!ligne.est_configure || !ligne.smtp_host || !ligne.smtp_user) return null;
  const motDePasse = dechiffrer(ligne.smtp_password);
  if (ligne.smtp_password && motDePasse === null) return null;
  return { ...ligne, smtp_password: motDePasse };
}

export async function updatePlatformEmailConfig(data, userId) {
  const actuelle = await lireLigne();
  const sets = [];
  const params = [];
  let connexionModifiee = false;

  for (const champ of CHAMPS) {
    if (data[champ] === undefined) continue;
    let valeur = data[champ];
    if (champ === 'smtp_port') valeur = parseInt(valeur, 10) || 587;
    else if (champ === 'smtp_secure') valeur = !!valeur;
    else valeur = String(valeur).trim() || null;
    if (valeur === actuelle[champ]) continue;
    if (CHAMPS_CONNEXION.includes(champ)) connexionModifiee = true;
    params.push(valeur);
    sets.push(`${champ} = $${params.length}`);
  }

  if (typeof data.smtp_password === 'string' && data.smtp_password !== MASQUE) {
    connexionModifiee = true;
    params.push(data.smtp_password ? chiffrer(data.smtp_password) : null);
    sets.push(`smtp_password = $${params.length}`);
  }

  if (sets.length === 0) return versPublic(actuelle);

  // De nouveaux paramètres de connexion doivent être vérifiés avant d'envoyer.
  if (connexionModifiee) sets.push('est_configure = false');

  params.push(userId);
  sets.push(`updated_by = $${params.length}`, 'updated_at = NOW()');

  const { rows: [ligne] } = await query(
    `UPDATE platform_email_config SET ${sets.join(', ')} WHERE id = 1 RETURNING *`,
    params,
  );
  return versPublic(ligne);
}

function configPourConnexion(ligne) {
  if (!ligne.smtp_host || !ligne.smtp_user) {
    throw ApiError.badRequest('Configuration incomplète : renseignez au minimum le serveur et l\'identifiant SMTP.');
  }
  const motDePasse = dechiffrer(ligne.smtp_password);
  if (ligne.smtp_password && motDePasse === null) {
    throw ApiError.badRequest('Le mot de passe SMTP enregistré est illisible (clé de chiffrement modifiée ?). Saisissez-le à nouveau.');
  }
  return { ...ligne, smtp_password: motDePasse };
}

export async function verifyPlatformSmtp() {
  const config = configPourConnexion(await lireLigne());
  try {
    await createTransporter(config).verify();
  } catch (err) {
    await query('UPDATE platform_email_config SET est_configure = false, updated_at = NOW() WHERE id = 1');
    throw ApiError.badRequest(`Échec de connexion SMTP : ${err.message}`);
  }
  const { rows: [ligne] } = await query(
    `UPDATE platform_email_config
     SET est_configure = true, derniere_verification = NOW(), updated_at = NOW()
     WHERE id = 1 RETURNING *`,
  );
  return versPublic(ligne);
}

export async function sendPlatformTestEmail(destinataire) {
  const config = await getPlatformMailConfig();
  if (!config) throw ApiError.badRequest('Vérifiez d\'abord la connexion SMTP.');

  await sendWithConfig(config, {
    to: destinataire,
    subject: 'Test du SMTP plateforme — OptimaCRM',
    html: layoutEmail({
      titre: expediteurNom(config),
      contenu: `
        <p>Cet email confirme que le SMTP de la plateforme OptimaCRM fonctionne.</p>
        <p style="color:#6b7280;font-size:13px;">Envoyé le ${new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}</p>`,
    }),
  });
}

// ── Envois ──────────────────────────────────────────────────────────────────

export function expediteurNom(config) {
  return config.smtp_from_name || 'OptimaCRM';
}

export async function sendWithConfig(config, { to, subject, html }) {
  const fromEmail = config.smtp_from_email || config.smtp_user;
  await createTransporter(config).sendMail({
    from: `"${expediteurNom(config).replace(/"/g, '')}" <${fromEmail}>`,
    to,
    replyTo: config.reply_to_email || fromEmail,
    subject,
    html,
  });
}

/**
 * SMTP à utiliser pour un email système (réinitialisation de mot de passe)
 * d'un tenant : le sien s'il est configuré, sinon celui de la plateforme.
 * À appeler dans le contexte du tenant : email_config est protégée par RLS
 * et, hors contexte, renverrait la configuration d'un tenant quelconque.
 *
 * @returns {Promise<{ config: object, source: 'tenant' | 'plateforme' } | null>}
 */
export async function resolveSystemMailConfig() {
  const tenant = await getEmailConfigRaw();
  if (tenant?.est_configure) return { config: tenant, source: 'tenant' };
  const plateforme = await getPlatformMailConfig();
  return plateforme ? { config: plateforme, source: 'plateforme' } : null;
}

export function layoutEmail({ titre, contenu, couleur = '#0f172a' }) {
  return `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px;">
      <div style="background:${couleur};padding:16px 20px;border-radius:8px 8px 0 0;text-align:center;">
        <h1 style="color:white;margin:0;font-size:18px;">${escapeHtml(titre)}</h1>
      </div>
      <div style="background:#ffffff;padding:24px;border:1px solid #e5e7eb;border-top:0;border-radius:0 0 8px 8px;color:#1a1a2e;font-size:14px;line-height:1.6;">
        ${contenu}
      </div>
      <div style="text-align:center;padding:12px;color:#9ca3af;font-size:11px;">Envoyé via OptimaCRM</div>
    </div>`;
}

export function boutonEmail(lien, libelle, couleur = '#0f172a') {
  return `
    <div style="text-align:center;margin:24px 0;">
      <a href="${escapeHtml(lien)}" style="display:inline-block;background:${couleur};color:white;text-decoration:none;padding:12px 32px;border-radius:8px;font-weight:600;font-size:14px;">${escapeHtml(libelle)}</a>
    </div>
    <p style="color:#9ca3af;font-size:12px;word-break:break-all;margin-top:16px;">Lien direct : ${escapeHtml(lien)}</p>`;
}
