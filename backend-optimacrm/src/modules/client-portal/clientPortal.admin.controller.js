import { ApiError } from '../../utils/ApiError.js';
import { sendSuccess } from '../../utils/response.js';
import * as service from './clientPortal.admin.service.js';
import * as comptesService from './clientPortal.comptes.service.js';
import * as invitationMasse from './clientPortal.invitationMasse.service.js';
import * as activityLog from '../activity-logs/activityLog.service.js';
import { MODULES } from '../../config/activityModules.js';

function ensureModuleActif(req, type) {
  const { module } = service.getDocumentType(type);
  if (module && req.user?.tenant_id && req.tenantModulesActifs?.[module] === false) {
    throw ApiError.forbidden(`Le module "${module}" est désactivé pour votre organisation`);
  }
}

export async function listDocuments(req, res, next) {
  try {
    ensureModuleActif(req, req.params.type);
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const { documents, masques, pagination } = await service.listDocuments(
      parseInt(req.params.clientId),
      req.params.type,
      { page, limit, search: req.query.search, visibilite: req.query.visibilite },
    );
    res.status(200).json({ success: true, message: 'Success', data: documents, masques, pagination });
  } catch (err) { next(err); }
}

export async function setVisibilite(req, res, next) {
  try {
    const { type, id } = req.params;
    ensureModuleActif(req, type);
    const visible = req.body.visible_portail;
    const doc = await service.setVisibilite(type, parseInt(id), visible);
    const { label } = service.getDocumentType(type);

    await activityLog.logRequest(req, {
      action: visible ? 'document_affiche_portail' : 'document_masque_portail',
      module: MODULES.ESPACE_CLIENT,
      description: `${label} ${doc.numero} ${visible ? 'rendu visible' : 'masqué'} sur le portail client`,
      entityType: type,
      entityId: doc.id,
      entityLabel: doc.numero,
      details: { client_id: doc.client_id, visible_portail: visible },
    });

    sendSuccess(res, doc, visible ? 'Document visible sur le portail' : 'Document masqué du portail');
  } catch (err) { next(err); }
}

// ── Comptes du portail ──────────────────────────────────────────────────────

export async function getInvitationInfo(req, res, next) {
  try {
    sendSuccess(res, await comptesService.getInvitationInfo(parseInt(req.params.clientId)));
  } catch (err) { next(err); }
}

export async function inviterCompte(req, res, next) {
  try {
    const { user, client, source, emailFiche } = await comptesService.inviterCompte({
      clientId: parseInt(req.body.client_id),
      firstName: req.body.first_name,
      lastName: req.body.last_name,
      emailSaisi: req.body.email,
      tenantId: req.user.tenant_id,
    });
    const nom = `${user.first_name} ${user.last_name}`;

    await activityLog.logRequest(req, {
      action: 'compte_client_invite',
      module: MODULES.ESPACE_CLIENT,
      description: `Invitation à l'espace client envoyée à ${user.email} pour ${client.raison_sociale}`
        + (source === 'saisie_manuelle' ? ' (email saisi manuellement, absent de la fiche client)' : '')
        + (source === 'modifie' ? ` (email modifié, la fiche client indique ${emailFiche})` : ''),
      entityType: 'utilisateur',
      entityId: user.id,
      entityLabel: nom,
      details: { email: user.email, email_fiche: emailFiche, client_id: client.id, source_email: source },
    });

    sendSuccess(res, user, `Invitation envoyée à ${user.email}`, 201);
  } catch (err) { next(err); }
}

export async function renvoyerInvitation(req, res, next) {
  try {
    const { user, client } = await comptesService.renvoyerInvitation(req.params.id);

    await activityLog.logRequest(req, {
      action: 'invitation_client_renvoyee',
      module: MODULES.ESPACE_CLIENT,
      description: `Invitation à l'espace client renvoyée à ${user.email} pour ${client.raison_sociale}`,
      entityType: 'utilisateur',
      entityId: user.id,
      entityLabel: `${user.first_name} ${user.last_name}`,
      details: { email: user.email, client_id: client.id },
    });

    sendSuccess(res, user, `Invitation renvoyée à ${user.email}`);
  } catch (err) { next(err); }
}

// ── Invitation groupée ──────────────────────────────────────────────────────

function statutsDemandes(valeur) {
  return valeur === true || valeur === 'true'
    ? invitationMasse.STATUTS_ETENDUS
    : invitationMasse.STATUTS_PAR_DEFAUT;
}

export async function apercuInvitationMasse(req, res, next) {
  try {
    sendSuccess(res, await invitationMasse.analyserClients(statutsDemandes(req.query.inclure_non_actifs)));
  } catch (err) { next(err); }
}

export async function lancerInvitationMasse(req, res, next) {
  try {
    const job = await invitationMasse.lancer({
      tenantId: req.user.tenant_id,
      user: req.user,
      ip: activityLog.getClientIp(req),
      statuts: statutsDemandes(req.body?.inclure_non_actifs),
    });
    sendSuccess(res, job, `Invitation de ${job.total} client(s) lancée`, 202);
  } catch (err) { next(err); }
}

export function statutInvitationMasse(req, res) {
  sendSuccess(res, invitationMasse.getStatut(req.user.tenant_id));
}
