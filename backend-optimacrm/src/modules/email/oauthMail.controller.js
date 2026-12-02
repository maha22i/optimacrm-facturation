import * as oauthMail from './oauthMail.service.js';
import * as activityLog from '../activity-logs/activityLog.service.js';
import { MODULES } from '../../config/activityModules.js';
import { sendSuccess } from '../../utils/response.js';

export async function getAvailability(req, res, next) {
  try {
    const availability = oauthMail.getOAuthAvailability();
    let accounts = [];
    try {
      accounts = await oauthMail.listUserAccounts(req.user.id);
    } catch (err) {
      // Table absente (migration non jouée) : on renvoie quand même google/microsoft
      // pour ne pas afficher « OAuth non configuré » à tort.
      console.warn('[OAuthMail] listUserAccounts:', err.message);
    }
    sendSuccess(res, { ...availability, accounts });
  } catch (err) { next(err); }
}

export async function startOAuth(req, res, next) {
  try {
    const provider = req.params.provider;
    const tenantId = req.user.tenant_id;
    if (!tenantId) {
      return res.status(400).json({
        success: false,
        message: 'Impossible de connecter un compte email sans société (tenant).',
      });
    }
    const { url } = oauthMail.buildAuthUrl(provider, {
      userId: req.user.id,
      tenantId,
    });
    sendSuccess(res, { url });
  } catch (err) { next(err); }
}

export async function oauthCallback(req, res) {
  const provider = req.params.provider;
  try {
    const { code, state, error, error_description: errDesc } = req.query;
    if (error) {
      return res.redirect(oauthMail.oauthErrorRedirect(String(errDesc || error)));
    }
    const { redirectUrl } = await oauthMail.handleOAuthCallback(provider, {
      code: String(code || ''),
      state: String(state || ''),
    });
    return res.redirect(redirectUrl);
  } catch (err) {
    return res.redirect(oauthMail.oauthErrorRedirect(err.message || 'Erreur OAuth'));
  }
}

export async function listAccounts(req, res, next) {
  try {
    const accounts = await oauthMail.listUserAccounts(req.user.id);
    sendSuccess(res, { accounts, ...oauthMail.getOAuthAvailability() });
  } catch (err) { next(err); }
}

export async function activateAccount(req, res, next) {
  try {
    const account = await oauthMail.setSendEnabled(req.user.id, req.params.id, true);
    await activityLog.logRequest(req, {
      action: 'email_oauth_active',
      module: MODULES.PARAMETRES,
      description: `Envoi factures/devis activé via ${account.provider} (${account.email})`,
      entityType: 'user_email_account',
      entityId: account.id,
      details: { provider: account.provider, email: account.email },
    });
    sendSuccess(res, account, 'Les factures et devis partiront de votre compte');
  } catch (err) { next(err); }
}

export async function deactivateAccount(req, res, next) {
  try {
    const account = await oauthMail.setSendEnabled(req.user.id, req.params.id, false);
    await activityLog.logRequest(req, {
      action: 'email_oauth_desactive',
      module: MODULES.PARAMETRES,
      description: `Envoi revenu au SMTP société (compte ${account.provider} désactivé)`,
      entityType: 'user_email_account',
      entityId: account.id,
      details: { provider: account.provider, email: account.email },
    });
    sendSuccess(res, account, 'Les factures et devis partiront du SMTP société');
  } catch (err) { next(err); }
}

export async function disconnectAccount(req, res, next) {
  try {
    await oauthMail.disconnectAccount(req.user.id, req.params.id);
    await activityLog.logRequest(req, {
      action: 'email_oauth_deconnecte',
      module: MODULES.PARAMETRES,
      description: 'Compte email personnel déconnecté',
      entityType: 'user_email_account',
      entityId: req.params.id,
    });
    sendSuccess(res, { success: true }, 'Compte déconnecté');
  } catch (err) { next(err); }
}
