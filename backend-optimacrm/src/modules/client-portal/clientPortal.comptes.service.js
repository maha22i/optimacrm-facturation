import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { query } from '../../config/database.js';
import { ApiError } from '../../utils/ApiError.js';
import { getEmailConfigRaw, createTransporter, logEmail, escapeHtml } from '../email/email.service.js';
import { lienPortail } from './clientPortal.links.js';

// ---------------------------------------------------------------------------
// Invitation des comptes du portail client, côté CRM.
//
// Un utilisateur interne ne choisit jamais le mot de passe (généré ici, jamais
// renvoyé dans la réponse HTTP) : sans quoi il pourrait se créer un accès au
// portail d'un client et s'y connecter à sa place. L'adresse est celle de la
// fiche client par défaut ; toute autre adresse est tracée dans le journal.
// ---------------------------------------------------------------------------

const SALT_ROUNDS = 12;
const TEMP_PASSWORD_LENGTH = 14;
const TEMP_PASSWORD_TTL_DAYS = 7;
const TEMP_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Adresse de remplacement posée par l'import clients quand la source n'en a pas.
const PLACEHOLDER_EMAIL_RE = /@placeholder\.fr$/i;

const COMPTE_FIELDS = 'id, email, first_name, last_name, role, is_active, client_id, must_change_password, temp_password_expires_at, created_at';

export function emailFicheClient(client) {
  const email = client.email_principal?.trim().toLowerCase();
  if (!email || PLACEHOLDER_EMAIL_RE.test(email) || !EMAIL_RE.test(email)) return null;
  return email;
}

function generateTempPassword() {
  return Array.from(
    { length: TEMP_PASSWORD_LENGTH },
    () => TEMP_PASSWORD_ALPHABET[crypto.randomInt(TEMP_PASSWORD_ALPHABET.length)],
  ).join('');
}

async function loadClient(clientId) {
  const { rows: [client] } = await query(
    `SELECT c.id, c.numero_client, c.raison_sociale, c.email_principal,
            cc.prenom AS contact_prenom, cc.nom AS contact_nom
     FROM clients c
     LEFT JOIN LATERAL (
       SELECT prenom, nom FROM client_contacts
       WHERE client_id = c.id
       ORDER BY est_principal DESC, id
       LIMIT 1
     ) cc ON true
     WHERE c.id = $1`,
    [clientId],
  );
  if (!client) throw ApiError.notFound('Client introuvable');
  return client;
}

export async function requireSmtpConfig() {
  const config = await getEmailConfigRaw();
  if (!config || !config.est_configure) {
    throw ApiError.badRequest('Le SMTP n\'est pas configuré. Configurez-le dans Paramètres > Email avant d\'inviter un client.');
  }
  return config;
}

/** Informations affichées dans la modale d'invitation pour un client donné. */
export async function getInvitationInfo(clientId) {
  const client = await loadClient(clientId);
  return {
    client_id: client.id,
    raison_sociale: client.raison_sociale,
    email_fiche: emailFicheClient(client),
    contact_prenom: client.contact_prenom || '',
    contact_nom: client.contact_nom || '',
  };
}

export async function inviterCompte({ clientId, firstName, lastName, emailSaisi, tenantId }) {
  const client = await loadClient(clientId);
  const emailFiche = emailFicheClient(client);
  const saisi = emailSaisi ? String(emailSaisi).trim().toLowerCase() : null;

  const email = saisi || emailFiche;
  if (!email) {
    throw ApiError.badRequest('La fiche client n\'a pas d\'email : saisissez l\'adresse du client.');
  }
  if (!EMAIL_RE.test(email)) throw ApiError.badRequest('Adresse email invalide');

  const config = await requireSmtpConfig();

  const { rows: [compteExistant] } = await query(
    `SELECT id, email, first_name, last_name, is_active
     FROM users WHERE role = 'client' AND client_id = $1`,
    [client.id],
  );
  if (compteExistant) {
    const nom = `${compteExistant.first_name || ''} ${compteExistant.last_name || ''}`.trim();
    throw ApiError.conflict(
      `Ce client a déjà un espace client (${nom || compteExistant.email}`
        + `${compteExistant.is_active ? '' : ', inactif'}). `
        + 'Supprimez-le ou renvoyez l\'invitation depuis la liste des comptes.',
    );
  }

  const { rows: [existing] } = await query(
    'SELECT role FROM users WHERE LOWER(email) = $1 LIMIT 1',
    [email],
  );
  if (existing) {
    throw ApiError.conflict(existing.role === 'client'
      ? `L'adresse ${email} est déjà utilisée par l'espace client d'un autre client. Saisissez une autre adresse.`
      : `L'adresse ${email} est déjà utilisée par un utilisateur du CRM. Un client et un utilisateur ne peuvent pas partager la même adresse : saisissez-en une autre.`);
  }

  const tempPassword = generateTempPassword();
  const hashed = await bcrypt.hash(tempPassword, SALT_ROUNDS);

  // L'unicité de users.email est globale alors que la RLS masque les comptes
  // des autres tenants au SELECT ci-dessus : le conflit peut n'apparaître qu'ici.
  let user;
  try {
    ({ rows: [user] } = await query(
      `INSERT INTO users (email, password, first_name, last_name, role, tenant_id, client_id,
                          must_change_password, temp_password_expires_at)
       VALUES ($1, $2, $3, $4, 'client', $5, $6, true, NOW() + make_interval(days => $7))
       RETURNING ${COMPTE_FIELDS}`,
      [email, hashed, firstName.trim(), lastName.trim(), tenantId, client.id, TEMP_PASSWORD_TTL_DAYS],
    ));
  } catch (err) {
    if (err.code === '23505') {
      if (String(err.constraint || err.detail || '').includes('client_id')
        || String(err.detail || '').includes('(client_id)')) {
        throw ApiError.conflict('Ce client a déjà un espace client. Supprimez-le ou renvoyez l\'invitation depuis la liste des comptes.');
      }
      throw ApiError.conflict(`L'adresse ${email} est déjà utilisée par un autre compte (utilisateur interne ou autre société). Le compte portail doit avoir sa propre adresse : saisissez-en une autre.`);
    }
    throw err;
  }

  // Un échec d'envoi remonte en 502 : la transaction de la requête est alors
  // annulée par tenantMiddleware, et le compte n'est pas créé.
  await envoyerEmailInvitation(config, user, client, tempPassword);

  let source = 'fiche_client';
  if (!emailFiche) source = 'saisie_manuelle';
  else if (email !== emailFiche) source = 'modifie';

  return { user, client, source, emailFiche };
}

export async function renvoyerInvitation(userId) {
  const { rows: [user] } = await query(
    `SELECT ${COMPTE_FIELDS.split(', ').map((f) => `u.${f}`).join(', ')}
     FROM users u
     WHERE u.id = $1 AND u.role = 'client'`,
    [userId],
  );
  if (!user) throw ApiError.notFound('Compte client introuvable');
  if (!user.is_active) throw ApiError.badRequest('Réactivez le compte avant de renvoyer l\'invitation');
  if (!user.must_change_password) {
    throw ApiError.badRequest('Ce client a déjà activé son compte : il peut utiliser « Mot de passe oublié » sur le portail.');
  }

  const client = await loadClient(user.client_id);
  const config = await requireSmtpConfig();

  const tempPassword = generateTempPassword();
  const hashed = await bcrypt.hash(tempPassword, SALT_ROUNDS);

  const { rows: [updated] } = await query(
    `UPDATE users
     SET password = $1, must_change_password = true,
         temp_password_expires_at = NOW() + make_interval(days => $2),
         password_reset_token_hash = NULL, password_reset_expires_at = NULL,
         updated_at = NOW()
     WHERE id = $3
     RETURNING ${COMPTE_FIELDS}`,
    [hashed, TEMP_PASSWORD_TTL_DAYS, user.id],
  );

  await envoyerEmailInvitation(config, updated, client, tempPassword);
  return { user: updated, client };
}

async function envoyerEmailInvitation(config, user, client, tempPassword) {
  const loginLink = await lienPortail('/login');
  const fromName = config.smtp_from_name || 'OptimaCRM';
  const fromEmail = config.smtp_from_email || config.smtp_user;
  const expiration = new Date(user.temp_password_expires_at).toLocaleDateString('fr-FR', {
    day: '2-digit', month: 'long', year: 'numeric',
  });
  const sujet = `Votre accès à l'espace client ${fromName}`;

  try {
    await createTransporter(config).sendMail({
      from: `"${fromName}" <${fromEmail}>`,
      to: user.email,
      replyTo: config.reply_to_email || fromEmail,
      subject: sujet,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px;">
          <div style="background:#4F46E5;padding:16px 20px;border-radius:8px 8px 0 0;text-align:center;">
            <h1 style="color:white;margin:0;font-size:18px;">${escapeHtml(fromName)}</h1>
          </div>
          <div style="background:#ffffff;padding:24px;border:1px solid #e5e7eb;border-top:0;border-radius:0 0 8px 8px;">
            <div style="color:#1a1a2e;font-size:14px;line-height:1.6;">
              <p>Bonjour ${escapeHtml(user.first_name)},</p>
              <p>Un espace client a été ouvert pour <strong>${escapeHtml(client.raison_sociale)}</strong>. Vous pourrez y consulter vos factures, devis, contrats et suivre vos demandes.</p>
              <table style="margin:20px 0;border-collapse:collapse;font-size:14px;">
                <tr><td style="padding:4px 12px 4px 0;color:#6b7280;">Identifiant</td><td style="padding:4px 0;font-weight:600;">${escapeHtml(user.email)}</td></tr>
                <tr><td style="padding:4px 12px 4px 0;color:#6b7280;">Mot de passe temporaire</td><td style="padding:4px 0;font-family:monospace;font-size:15px;font-weight:600;letter-spacing:1px;">${escapeHtml(tempPassword)}</td></tr>
              </table>
              <div style="text-align:center;margin:24px 0;">
                <a href="${loginLink}" style="display:inline-block;background:#4F46E5;color:white;text-decoration:none;padding:12px 32px;border-radius:8px;font-weight:600;font-size:14px;">Accéder à mon espace client</a>
              </div>
              <p style="color:#6b7280;font-size:13px;">Vous devrez choisir votre propre mot de passe lors de votre première connexion. Ce mot de passe temporaire est valable jusqu'au ${escapeHtml(expiration)}.</p>
              <p style="color:#9ca3af;font-size:12px;word-break:break-all;margin-top:16px;">Lien direct : ${loginLink}</p>
            </div>
          </div>
          <div style="text-align:center;padding:12px;color:#9ca3af;font-size:11px;">Envoyé via ${escapeHtml(fromName)}</div>
        </div>
      `,
    });
  } catch (err) {
    console.error('[EspaceClient] Échec de l\'envoi de l\'invitation :', err.message);
    throw new ApiError(502, `L'email d'invitation n'a pas pu être envoyé à ${user.email}. Vérifiez la configuration SMTP.`);
  }

  await logEmail({
    type_document: 'invitation_portail_client',
    destinataire: user.email,
    sujet,
    statut: 'envoyé',
  });
}
