import * as authService from './auth.service.js';
import * as mfaService from './mfa.service.js';
import { sendSuccess, sendPaginated } from '../../utils/response.js';
import * as activityLog from '../activity-logs/activityLog.service.js';
import { MODULES } from '../../config/activityModules.js';
import { ApiError } from '../../utils/ApiError.js';
import { setSessionCookie, clearSessionCookie, getSessionInfo } from '../../config/session.js';

const FILTRES_ROLE = ['admin', 'user', 'admin_technique', 'technicien', 'client'];

function setTokenCookie(res, token) {
  setSessionCookie(res, token);
}

export async function register(req, res, next) {
  try {
    const result = await authService.register(req.body);
    setTokenCookie(res, result.token);
    const nom = `${result.user?.first_name || ''} ${result.user?.last_name || ''}`.trim();
    // Route publique : tenant_id explicite, cf. login.
    if (result.user?.tenant_id) {
      await activityLog.log({
        userId: result.user.id,
        userNom: nom,
        action: 'inscription',
        module: MODULES.UTILISATEURS,
        description: `Inscription de ${nom} (${result.user.email})`,
        entityType: 'utilisateur',
        entityId: result.user.id,
        entityLabel: nom,
        ipAddress: activityLog.getClientIp(req),
        tenantId: result.user.tenant_id,
      });
    }
    sendSuccess(res, { user: result.user }, 'Registration successful', 201);
  } catch (err) { next(err); }
}

export async function login(req, res, next) {
  try {
    const result = await authService.login(req.body.email, req.body.password);
    if (result.mfaRequired) {
      return sendSuccess(res, { mfa_required: true, mfa_token: result.mfaToken }, 'Code de vérification requis');
    }
    await openSession(req, res, result);
  } catch (err) {
    await logEchecConnexion(req, err);
    next(err);
  }
}

export async function loginMfa(req, res, next) {
  try {
    const result = await authService.loginWithMfa(req.body.mfa_token, req.body.code);
    await openSession(req, res, result, result.method === 'recovery' ? ' (code de secours)' : ' (double authentification)');
  } catch (err) {
    await logEchecMfa(req, err);
    next(err);
  }
}

async function openSession(req, res, result, suffixe = '') {
  setTokenCookie(res, result.token);
  const nom = `${result.user?.first_name || ''} ${result.user?.last_name || ''}`.trim();
  await activityLog.log({
    userId: result.user?.id,
    userNom: nom,
    action: 'connexion',
    module: MODULES.AUTHENTIFICATION,
    description: `Connexion de ${nom}${suffixe}`,
    ipAddress: activityLog.getClientIp(req),
    // Login public (avant tenantMiddleware) : aucun SET LOCAL n'a été posé
    // sur la connexion, il faut donc fournir tenant_id explicitement
    // (cf. commentaire de activityLog.service.js). NULL pour un
    // super_admin, comportement inchangé (colonne omise par log()).
    tenantId: result.user?.tenant_id || null,
  });
  sendSuccess(res, { user: result.user }, 'Login successful');
}

async function logEchecMfa(req, err) {
  let identite = null;
  try {
    identite = await authService.getIdentiteDepuisMfaToken(req.body?.mfa_token);
  } catch { /* jeton illisible : rien à rattacher */ }
  if (!identite?.tenant_id) return;

  const nom = `${identite.first_name || ''} ${identite.last_name || ''}`.trim();
  await activityLog.log({
    userId: identite.id,
    userNom: nom,
    action: 'connexion_echouee',
    module: MODULES.AUTHENTIFICATION,
    description: `Code de double authentification refusé pour ${nom}`,
    statut: 'echec',
    details: { motif: err?.message || 'Code invalide' },
    ipAddress: activityLog.getClientIp(req),
    tenantId: identite.tenant_id,
  });
}

// ── Double authentification (gérée par l'utilisateur lui-même) ─────────────

export async function getMfaStatus(req, res, next) {
  try {
    sendSuccess(res, await mfaService.getStatus(req.user.id));
  } catch (err) { next(err); }
}

export async function startMfaSetup(req, res, next) {
  try {
    sendSuccess(res, await mfaService.startSetup(req.user.id));
  } catch (err) { next(err); }
}

export async function enableMfa(req, res, next) {
  try {
    const result = await mfaService.confirmSetup(req.user.id, req.body.code);
    await logMfa(req, 'mfa_active', `Activation de la double authentification par ${activityLog.getUserName(req.user)}`);
    sendSuccess(res, result, 'Double authentification activée');
  } catch (err) { next(err); }
}

export async function disableMfa(req, res, next) {
  try {
    await mfaService.disable(req.user.id, req.body.password, req.body.code);
    await logMfa(req, 'mfa_desactive', `Désactivation de la double authentification par ${activityLog.getUserName(req.user)}`);
    sendSuccess(res, null, 'Double authentification désactivée');
  } catch (err) { next(err); }
}

export async function regenerateRecoveryCodes(req, res, next) {
  try {
    const result = await mfaService.regenerateRecoveryCodes(req.user.id, req.body.code);
    await logMfa(req, 'mfa_codes_regeneres', `Régénération des codes de secours par ${activityLog.getUserName(req.user)}`);
    sendSuccess(res, result, 'Nouveaux codes de secours générés');
  } catch (err) { next(err); }
}

export async function resetUserMfa(req, res, next) {
  try {
    const cible = await mfaService.adminReset(req.params.id);
    const nom = `${cible.first_name || ''} ${cible.last_name || ''}`.trim();
    await activityLog.logRequest(req, {
      action: 'mfa_reinitialise',
      module: MODULES.UTILISATEURS,
      description: `Réinitialisation de la double authentification de ${nom} par ${activityLog.getUserName(req.user)}`,
      entityType: 'utilisateur',
      entityId: cible.id,
      entityLabel: nom,
    });
    sendSuccess(res, null, `Double authentification réinitialisée pour ${nom}`);
  } catch (err) { next(err); }
}

async function logMfa(req, action, description) {
  // Routes sans tenantMiddleware (comme /profile) : tenant_id explicite.
  try {
    await activityLog.log({
      userId: req.user.id,
      userNom: activityLog.getUserName(req.user),
      action,
      module: MODULES.AUTHENTIFICATION,
      description,
      entityType: 'utilisateur',
      entityId: req.user.id,
      entityLabel: activityLog.getUserName(req.user),
      ipAddress: activityLog.getClientIp(req),
      tenantId: req.user.tenant_id || null,
    });
  } catch (logErr) { console.error('[ActivityLog]', logErr.message); }
}

/**
 * Trace une tentative de connexion refusée (mot de passe faux, compte
 * désactivé, tenant suspendu) : c'est le signal d'alerte d'une attaque par
 * force brute. L'email inconnu ne peut pas être stocké — activity_logs.tenant_id
 * est NOT NULL et aucun tenant ne lui correspond — il part alors en console.
 */
async function logEchecConnexion(req, err) {
  const email = req.body?.email;
  const identite = await authService.getIdentiteParEmail(email).catch(() => null);

  if (!identite?.tenant_id) {
    console.warn(`[Auth] Tentative de connexion refusée sur un compte inconnu : ${email} (${activityLog.getClientIp(req)})`);
    return;
  }

  const nom = `${identite.first_name || ''} ${identite.last_name || ''}`.trim();
  await activityLog.log({
    userId: identite.id,
    userNom: nom,
    action: 'connexion_echouee',
    module: MODULES.AUTHENTIFICATION,
    description: `Échec de connexion pour ${nom || email}`,
    statut: 'echec',
    details: { email, motif: err?.message || 'Identifiants invalides' },
    ipAddress: activityLog.getClientIp(req),
    tenantId: identite.tenant_id,
  });
}

export async function logout(req, res) {
  // Route publique (pas de middleware authenticate) : le cookie doit pouvoir
  // être purgé même avec un token expiré. On décode donc le token au mieux
  // pour savoir qui se déconnecte, sans jamais faire échouer la déconnexion.
  const identite = await authService.getIdentiteDepuisToken(
    req.cookies?.token || (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.split(' ')[1] : null),
  ).catch(() => null);

  clearSessionCookie(res);

  if (identite?.tenant_id) {
    const nom = `${identite.first_name || ''} ${identite.last_name || ''}`.trim();
    await activityLog.log({
      userId: identite.id,
      userNom: nom,
      action: 'deconnexion',
      module: MODULES.AUTHENTIFICATION,
      description: `Déconnexion de ${nom}`,
      ipAddress: activityLog.getClientIp(req),
      tenantId: identite.tenant_id,
    });
  }

  sendSuccess(res, null, 'Logged out');
}

/** Prolonge la session (appelé par le front quand l'utilisateur est actif sans faire d'appel API). */
export function keepAlive(req, res) {
  sendSuccess(res, getSessionInfo(req.session));
}

export async function getProfile(req, res, next) {
  try {
    const user = await authService.getProfile(req.user.id);
    sendSuccess(res, user);
  } catch (err) { next(err); }
}

export async function updateProfile(req, res, next) {
  try {
    const user = await authService.updateProfile(req.user.id, req.body);
    await activityLog.logRequest(req, {
      action: 'profil_modifie',
      module: MODULES.UTILISATEURS,
      description: `Modification de son propre profil par ${activityLog.getUserName(req.user)}`,
      entityType: 'utilisateur',
      entityId: user.id,
      entityLabel: `${user.first_name} ${user.last_name}`,
      details: { champs_modifies: Object.keys(req.body) },
    });
    sendSuccess(res, user, 'Profile updated');
  } catch (err) { next(err); }
}

export async function changePassword(req, res, next) {
  try {
    await authService.changePassword(req.user.id, req.body.old_password, req.body.new_password);
    await activityLog.logRequest(req, {
      action: 'mot_de_passe_modifie',
      module: MODULES.AUTHENTIFICATION,
      description: `Changement de son mot de passe par ${activityLog.getUserName(req.user)}`,
      entityType: 'utilisateur',
      entityId: req.user.id,
      entityLabel: activityLog.getUserName(req.user),
    });
    sendSuccess(res, null, 'Password changed successfully');
  } catch (err) { next(err); }
}

export async function createUser(req, res, next) {
  try {
    // admin_technique ne peut créer que des techniciens
    if (req.user.role === 'admin_technique' && req.body.role !== 'technicien') {
      return next(ApiError.forbidden('Vous ne pouvez créer que des comptes technicien'));
    }

    let tenant_id = req.user.tenant_id;
    if (!tenant_id) {
      if (!req.body.tenant_id) {
        return next(ApiError.badRequest('Un super_admin doit spécifier le tenant cible (tenant_id) pour créer un utilisateur'));
      }
      tenant_id = req.body.tenant_id;
    }

    // Un compte client ne se crée que par invitation (POST /api/espace-client/comptes) :
    // ici l'appelant choisirait l'email et le mot de passe du client.
    if (req.body.role === 'client') {
      return next(ApiError.forbidden('Les comptes clients se créent par invitation depuis Espace client'));
    }

    const user = await authService.createUser({ ...req.body, tenant_id });
    try {
      await activityLog.log({
        userId: req.user?.id, userNom: activityLog.getUserName(req.user),
        action: 'utilisateur_cree', module: MODULES.UTILISATEURS,
        description: `Création de l'utilisateur ${user.first_name} ${user.last_name} (rôle : ${user.role})`,
        entityType: 'utilisateur', entityId: user.id, entityLabel: `${user.first_name} ${user.last_name}`,
        details: { role: user.role, email: user.email },
        ipAddress: activityLog.getClientIp(req),
      });
    } catch (logErr) { console.error('[ActivityLog]', logErr.message); }
    sendSuccess(res, user, 'User created', 201);
  } catch (err) { next(err); }
}

export async function getAllUsers(req, res, next) {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    
    // admin_technique ne voit que les techniciens
    let roleFilter = req.user.role === 'admin_technique' ? 'technicien' : null;

    // Sans filtre, les comptes espace client sont exclus ; ?role=client sert
    // uniquement à la page de gestion de l'espace client.
    if (!roleFilter && req.query.role) {
      if (!FILTRES_ROLE.includes(req.query.role)) {
        throw ApiError.badRequest('Filtre de rôle invalide');
      }
      roleFilter = req.query.role;
    }
    
    const { users, pagination } = await authService.getAllUsers(page, limit, roleFilter);
    sendPaginated(res, users, pagination);
  } catch (err) { next(err); }
}

export async function getUserById(req, res, next) {
  try {
    const user = await authService.getUserById(req.params.id);
    sendSuccess(res, user);
  } catch (err) { next(err); }
}

export async function updateUser(req, res, next) {
  try {
    // admin_technique ne peut modifier que des techniciens
    if (req.user.role === 'admin_technique') {
      const targetUser = await authService.getUserById(req.params.id);
      if (targetUser.role !== 'technicien') {
        return next(ApiError.forbidden('Vous ne pouvez modifier que des comptes technicien'));
      }
      // Empêcher de changer le rôle vers autre chose que technicien
      if (req.body.role && req.body.role !== 'technicien') {
        return next(ApiError.forbidden('Vous ne pouvez pas changer le rôle'));
      }
    }

    // Sur un compte client, l'identifiant et le mot de passe n'appartiennent
    // qu'au client : seuls le nom et l'activation restent modifiables.
    const cible = await authService.getUserById(req.params.id);
    if (cible.role === 'client') {
      const changeEmail = req.body.email !== undefined && String(req.body.email).toLowerCase() !== cible.email;
      const changePassword = typeof req.body.password === 'string' && req.body.password.trim().length > 0;
      const changeRole = req.body.role !== undefined && req.body.role !== cible.role;
      if (changeEmail || changePassword || changeRole) {
        return next(ApiError.forbidden('L\'email, le mot de passe et le rôle d\'un compte client ne sont pas modifiables'));
      }
    } else if (req.body.role === 'client') {
      return next(ApiError.forbidden('Les comptes clients se créent par invitation depuis Espace client'));
    }

    const user = await authService.updateUser(req.params.id, req.body);
    try {
      await activityLog.log({
        userId: req.user?.id, userNom: activityLog.getUserName(req.user),
        action: 'utilisateur_modifie', module: MODULES.UTILISATEURS,
        description: `Modification de l'utilisateur ${user.first_name} ${user.last_name}`,
        entityType: 'utilisateur', entityId: user.id, entityLabel: `${user.first_name} ${user.last_name}`,
        details: { champs_modifies: Object.keys(req.body) },
        ipAddress: activityLog.getClientIp(req),
      });
    } catch (logErr) { console.error('[ActivityLog]', logErr.message); }
    sendSuccess(res, user, 'User updated');
  } catch (err) { next(err); }
}

export async function deleteUser(req, res, next) {
  try {
    const supprime = await authService.deleteUser(req.params.id);
    const nom = `${supprime.first_name || ''} ${supprime.last_name || ''}`.trim();
    await activityLog.logRequest(req, {
      action: 'utilisateur_supprime',
      module: MODULES.UTILISATEURS,
      description: `Suppression de l'utilisateur ${nom} (${supprime.email})`,
      entityType: 'utilisateur',
      entityId: supprime.id,
      entityLabel: nom,
      details: { email: supprime.email, role: supprime.role },
    });
    sendSuccess(res, null, 'User deleted');
  } catch (err) { next(err); }
}

export async function sendResetPasswordLink(req, res, next) {
  try {
    const { createTransporter, logEmail, escapeHtml } = await import('../email/email.service.js');
    const { resolveSystemMailConfig } = await import('../email/platformEmail.service.js');

    const smtp = await resolveSystemMailConfig();
    if (!smtp) {
      throw ApiError.badRequest('Le SMTP n\'est pas configuré. Configurez-le dans Paramètres > Email.');
    }
    const { config } = smtp;

    const cible = await authService.getUserById(req.params.id);
    if (cible.role === 'client') {
      throw ApiError.badRequest('Pour un compte client, renvoyez l\'invitation depuis Espace client ou laissez le client utiliser « Mot de passe oublié » sur le portail.');
    }

    const { user: targetUser, token } = await authService.generateResetToken(req.params.id);

    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    const resetLink = `${frontendUrl}/reset-password?token=${token}`;

    const fromName = config.smtp_from_name || 'OptimaCRM';
    const fromEmail = config.smtp_from_email || config.smtp_user;

    const signature = smtp.source === 'tenant' ? config.signature || '' : '';
    const signatureHtml = signature
      ? `<br><br><div style="color:#6b7280;font-size:13px;white-space:pre-line;border-top:1px solid #e5e7eb;padding-top:12px;margin-top:12px;">${escapeHtml(signature)}</div>`
      : '';

    const transporter = createTransporter(config);

    await transporter.sendMail({
      from: `"${fromName}" <${fromEmail}>`,
      to: targetUser.email,
      replyTo: config.reply_to_email || fromEmail,
      subject: 'Réinitialisation de votre mot de passe — OptimaCRM',
      html: `
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px;">
          <div style="background:#6B46C1;padding:16px 20px;border-radius:8px 8px 0 0;text-align:center;">
            <h1 style="color:white;margin:0;font-size:18px;">${escapeHtml(fromName)}</h1>
          </div>
          <div style="background:#ffffff;padding:24px;border:1px solid #e5e7eb;border-top:0;border-radius:0 0 8px 8px;">
            <div style="color:#1a1a2e;font-size:14px;line-height:1.6;">
              <p>Bonjour ${escapeHtml(targetUser.first_name)},</p>
              <p>Votre administrateur vous invite à réinitialiser votre mot de passe OptimaCRM.</p>
              <p>Cliquez sur le bouton ci-dessous pour choisir un nouveau mot de passe :</p>
              <div style="text-align:center;margin:24px 0;">
                <a href="${resetLink}" style="display:inline-block;background:#6B46C1;color:white;text-decoration:none;padding:12px 32px;border-radius:8px;font-weight:600;font-size:14px;">Réinitialiser mon mot de passe</a>
              </div>
              <p style="color:#6b7280;font-size:13px;">Ce lien est valable 24 heures. Si vous n'avez pas demandé cette réinitialisation, ignorez cet email.</p>
              <p style="color:#9ca3af;font-size:12px;word-break:break-all;margin-top:16px;">Lien direct : ${resetLink}</p>
            </div>
            ${signatureHtml}
          </div>
          <div style="text-align:center;padding:12px;color:#9ca3af;font-size:11px;">
            Envoyé via OptimaCRM
          </div>
        </div>
      `,
    });

    // Pas de document_id : la colonne est INTEGER et users.id un UUID.
    await logEmail({
      type_document: 'reset_password',
      destinataire: targetUser.email,
      sujet: 'Réinitialisation de mot de passe',
      statut: 'envoyé',
    });

    try {
      await activityLog.log({
        userId: req.user?.id,
        userNom: activityLog.getUserName(req.user),
        action: 'reset_password_link',
        module: MODULES.UTILISATEURS,
        description: `Lien de réinitialisation envoyé à ${targetUser.email}`,
        entityType: 'utilisateur',
        entityId: targetUser.id,
        entityLabel: `${targetUser.first_name} ${targetUser.last_name}`,
        ipAddress: activityLog.getClientIp(req),
      });
    } catch { /* ne pas bloquer */ }

    sendSuccess(res, null, `Lien de réinitialisation envoyé à ${targetUser.email}`);
  } catch (err) { next(err); }
}

export async function resetPasswordWithToken(req, res, next) {
  try {
    const { token, new_password } = req.body;
    if (!token || !new_password) {
      throw ApiError.badRequest('Token et nouveau mot de passe requis');
    }
    if (new_password.length < 8) {
      throw ApiError.badRequest('Le mot de passe doit contenir au moins 8 caractères');
    }

    const jwt = await import('jsonwebtoken');
    let payload;
    try {
      payload = jwt.default.verify(token, process.env.JWT_SECRET);
    } catch {
      throw ApiError.badRequest('Lien expiré ou invalide. Demandez un nouveau lien à votre administrateur.');
    }

    if (payload.purpose !== 'reset') {
      throw ApiError.badRequest('Token invalide');
    }

    await authService.updateUser(payload.userId, { password: new_password });

    // Route publique (aucun contexte tenant posé) : tenant_id doit être fourni
    // explicitement, comme pour le login.
    const identite = await authService.getIdentiteParEmail(payload.email).catch(() => null)
      || await authService.getIdentiteDepuisToken(token).catch(() => null);
    const nom = identite ? `${identite.first_name || ''} ${identite.last_name || ''}`.trim() : '';
    if (identite?.tenant_id) {
      await activityLog.log({
        userId: identite.id,
        userNom: nom,
        action: 'mot_de_passe_reinitialise',
        module: MODULES.AUTHENTIFICATION,
        description: `Réinitialisation du mot de passe de ${nom} via lien`,
        entityType: 'utilisateur',
        entityId: identite.id,
        entityLabel: nom,
        ipAddress: activityLog.getClientIp(req),
        tenantId: identite.tenant_id,
      });
    }

    sendSuccess(res, null, 'Mot de passe modifié avec succès');
  } catch (err) { next(err); }
}
