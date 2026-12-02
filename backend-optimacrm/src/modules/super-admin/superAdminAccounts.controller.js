import * as accountsService from './superAdminAccounts.service.js';
import { getClientIp } from '../activity-logs/activityLog.service.js';
import { sendSuccess } from '../../utils/response.js';

// activity_logs.tenant_id est NOT NULL : une action sur un compte plateforme
// n'est rattachée à aucun tenant, elle est tracée dans les logs du serveur.
function tracer(req, message) {
  console.info(`[SuperAdmin] ${message} — par ${req.user.email} (${getClientIp(req) || 'IP inconnue'})`);
}

function nom(u) {
  return `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.email;
}

export async function list(req, res, next) {
  try {
    sendSuccess(res, await accountsService.listSuperAdmins());
  } catch (err) { next(err); }
}

export async function create(req, res, next) {
  try {
    const { email, password, first_name, last_name } = req.body;
    const compte = await accountsService.createSuperAdmin({ email, password, first_name, last_name });
    tracer(req, `Création du super-admin ${nom(compte)} <${compte.email}>`);
    sendSuccess(res, compte, 'Super-admin créé', 201);
  } catch (err) { next(err); }
}

export async function update(req, res, next) {
  try {
    const compte = await accountsService.updateSuperAdmin(req.params.id, req.body, req.user.id);
    const champs = Object.keys(req.body).filter((k) => k !== 'password');
    if (req.body.password) champs.push('mot de passe');
    tracer(req, `Modification du super-admin ${nom(compte)} <${compte.email}> (${champs.join(', ')})`);
    sendSuccess(res, compte, 'Super-admin modifié');
  } catch (err) { next(err); }
}

export async function remove(req, res, next) {
  try {
    const supprime = await accountsService.deleteSuperAdmin(req.params.id, req.user.id);
    tracer(req, `Suppression du super-admin ${nom(supprime)} <${supprime.email}>`);
    sendSuccess(res, null, 'Super-admin supprimé');
  } catch (err) { next(err); }
}

export async function resetMfa(req, res, next) {
  try {
    const compte = await accountsService.resetSuperAdminMfa(req.params.id, req.user.id);
    tracer(req, `Réinitialisation de la double authentification de ${nom(compte)} <${compte.email}>`);
    sendSuccess(res, compte, `Double authentification réinitialisée pour ${nom(compte)}`);
  } catch (err) { next(err); }
}
