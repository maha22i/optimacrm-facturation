import * as platformEmail from '../email/platformEmail.service.js';
import * as emailService from './superAdminEmail.service.js';
import { getClientIp } from '../activity-logs/activityLog.service.js';
import { sendSuccess } from '../../utils/response.js';

function tracer(req, message) {
  console.info(`[SuperAdmin] ${message} — par ${req.user.email} (${getClientIp(req) || 'IP inconnue'})`);
}

export async function getConfig(req, res, next) {
  try {
    sendSuccess(res, await platformEmail.getPlatformEmailConfig());
  } catch (err) { next(err); }
}

export async function updateConfig(req, res, next) {
  try {
    const config = await platformEmail.updatePlatformEmailConfig(req.body, req.user.id);
    tracer(req, 'Modification du SMTP plateforme');
    sendSuccess(res, config, 'Configuration enregistrée');
  } catch (err) { next(err); }
}

export async function verify(req, res, next) {
  try {
    const config = await platformEmail.verifyPlatformSmtp();
    sendSuccess(res, config, 'Connexion SMTP vérifiée');
  } catch (err) { next(err); }
}

export async function sendTest(req, res, next) {
  try {
    const destinataire = req.body.destinataire || req.user.email;
    await platformEmail.sendPlatformTestEmail(destinataire);
    sendSuccess(res, null, `Email de test envoyé à ${destinataire}`);
  } catch (err) { next(err); }
}

export async function sendResetLink(req, res, next) {
  try {
    const envoi = await emailService.envoyerLienReinitialisation(
      req.params.id, req.params.userId, req.user, getClientIp(req),
    );
    tracer(req, `Lien de réinitialisation envoyé à ${envoi.email} (tenant ${req.params.id})`);
    sendSuccess(res, envoi, `Lien de réinitialisation envoyé à ${envoi.email}`);
  } catch (err) { next(err); }
}
