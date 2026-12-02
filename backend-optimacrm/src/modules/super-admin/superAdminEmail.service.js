import crypto from 'crypto';
import { query, runWithTenantContext } from '../../config/database.js';
import { ApiError } from '../../utils/ApiError.js';
import { portalUrlForSlug } from '../../config/clientPortal.js';
import * as authService from '../auth/auth.service.js';
import * as activityLog from '../activity-logs/activityLog.service.js';
import { MODULES } from '../../config/activityModules.js';
import { escapeHtml, logEmail } from '../email/email.service.js';
import {
  boutonEmail, getPlatformMailConfig, layoutEmail, sendWithConfig,
} from '../email/platformEmail.service.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Même durée que le lien envoyé par un admin du tenant (JWT 24 h).
const PORTAIL_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Lien de réinitialisation envoyé par le super-admin, via le SMTP plateforme,
 * à un utilisateur d'un tenant : membre de l'équipe (lien vers le CRM) ou
 * compte de l'espace client (lien vers le portail du tenant).
 */
export async function envoyerLienReinitialisation(tenantId, userId, acteur, ip) {
  if (!UUID_RE.test(String(tenantId)) || !UUID_RE.test(String(userId))) {
    throw ApiError.notFound('Utilisateur introuvable dans ce tenant');
  }

  const { rows: [cible] } = await query(
    `SELECT u.id, u.email, u.first_name, u.last_name, u.role, u.is_active,
            t.nom AS tenant_nom, t.slug AS tenant_slug, t.statut AS tenant_statut
     FROM users u
     JOIN tenants t ON t.id = u.tenant_id
     WHERE u.id = $1 AND u.tenant_id = $2`,
    [userId, tenantId],
  );
  if (!cible) throw ApiError.notFound('Utilisateur introuvable dans ce tenant');
  if (!cible.is_active) throw ApiError.badRequest('Ce compte est désactivé : réactivez-le avant d\'envoyer un lien.');
  if (cible.tenant_statut === 'suspendu') throw ApiError.badRequest('Ce tenant est suspendu : ses utilisateurs ne peuvent pas se connecter.');

  const config = await getPlatformMailConfig();
  if (!config) {
    throw ApiError.badRequest('Le SMTP plateforme n\'est pas configuré. Renseignez-le et vérifiez la connexion dans Email.');
  }

  const estClient = cible.role === 'client';
  let lien;
  if (estClient) {
    const brut = crypto.randomBytes(32).toString('hex');
    await query(
      `UPDATE users SET password_reset_token_hash = $1, password_reset_expires_at = $2
       WHERE id = $3 AND tenant_id = $4`,
      [crypto.createHash('sha256').update(brut).digest('hex'), new Date(Date.now() + PORTAIL_TOKEN_TTL_MS), cible.id, tenantId],
    );
    lien = `${portalUrlForSlug(cible.tenant_slug)}/reset-password?token=${brut}`;
  } else {
    const { token } = await authService.generateResetToken(cible.id);
    lien = `${(process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '')}/reset-password?token=${token}`;
  }

  const espace = estClient ? `l'espace client ${cible.tenant_nom}` : `OptimaCRM (${cible.tenant_nom})`;
  const sujet = 'Réinitialisation de votre mot de passe';

  await sendWithConfig(config, {
    to: cible.email,
    subject: sujet,
    html: layoutEmail({
      titre: estClient ? cible.tenant_nom : 'OptimaCRM',
      contenu: `
        <p>Bonjour ${escapeHtml(cible.first_name || '')},</p>
        <p>Le support OptimaCRM vous envoie un lien pour choisir un nouveau mot de passe d'accès à ${escapeHtml(espace)}.</p>
        ${boutonEmail(lien, 'Choisir un nouveau mot de passe')}
        <p style="color:#6b7280;font-size:13px;">Ce lien est valable 24 heures. Si vous n'avez rien demandé, ignorez cet email : votre mot de passe actuel reste valable.</p>`,
    }),
  });

  const nomCible = `${cible.first_name || ''} ${cible.last_name || ''}`.trim() || cible.email;
  try {
    await runWithTenantContext(tenantId, () => logEmail({
      type_document: estClient ? 'reset_password_client' : 'reset_password',
      destinataire: cible.email,
      sujet: `${sujet} (envoyé par le support)`,
      statut: 'envoyé',
    }));
  } catch (err) {
    console.error('[SuperAdmin] Échec journalisation email :', err.message);
  }
  await activityLog.log({
    userId: acteur.id,
    userNom: `${activityLog.getUserName(acteur)} (support OptimaCRM)`,
    action: 'reset_password_link',
    module: MODULES.UTILISATEURS,
    description: `Lien de réinitialisation envoyé à ${cible.email} par le support OptimaCRM`,
    entityType: 'utilisateur',
    entityId: cible.id,
    entityLabel: nomCible,
    details: { espace: estClient ? 'portail_client' : 'crm' },
    ipAddress: ip,
    tenantId,
  });

  return { email: cible.email, nom: nomCible, espace: estClient ? 'portail_client' : 'crm' };
}
