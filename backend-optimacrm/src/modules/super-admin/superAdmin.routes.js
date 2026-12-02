import { Router } from 'express';
import * as ctrl from './superAdmin.controller.js';
import * as accounts from './superAdminAccounts.controller.js';
import * as email from './superAdminEmail.controller.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';

// ── Portail super-admin ──────────────────────────────────────────────────
//
// Volontairement SANS tenantMiddleware : le super-admin est cross-tenant
// par nature (tenant_id NULL). Poser un contexte tenant ici n'aurait pas de
// sens — ces routes doivent voir/gérer TOUS les tenants. Les requêtes de
// service passent donc par pool.query() (via query() sans contexte ALS) et
// retombent sur l'escape clause RLS ("aucun contexte posé" = tout visible)
// pour tenants/users/clients/factures — filtrage explicite par tenant_id
// fait à la main dans superAdmin.service.js où c'est nécessaire.
//
// Exception : POST /tenants/:id/admin, qui enveloppe explicitement l'appel
// service dans runWithTenantContext() pour l'INSERT dans `users` (cf.
// analyse dans superAdmin.controller.js).
//
// authorize('super_admin') suffit tel quel (cf. plan validé) : c'est un
// simple contrôle de rôle, agnostique du tenant.

const router = Router();

router.use(authenticate);
router.use(authorize('super_admin'));

router.get('/tenants', ctrl.listTenants);

router.post(
  '/tenants',
  validate({
    nom:    { required: true, minLength: 2, maxLength: 255, label: 'Nom' },
    slug:   { required: true, minLength: 2, maxLength: 100, label: 'Slug' },
    statut: { enum: ['actif', 'suspendu', 'inactif'] },
  }),
  ctrl.createTenant,
);

router.get('/tenants/:id', ctrl.getTenantById);
router.get('/tenants/:id/stats', ctrl.getTenantDetailedStats);
router.get('/tenants/:id/activity-logs', ctrl.getTenantActivityLogs);
router.get('/tenants/:id/activity-logs/modules', ctrl.getTenantActivityModules);

router.put(
  '/tenants/:id',
  validate({
    nom:  { minLength: 2, maxLength: 255, label: 'Nom' },
    slug: { minLength: 2, maxLength: 100, label: 'Slug' },
  }),
  ctrl.updateTenant,
);

router.post('/tenants/:id/suspend', ctrl.suspendTenant);
router.post('/tenants/:id/reactivate', ctrl.reactivateTenant);

router.post(
  '/tenants/:id/admin',
  validate({
    email:      { required: true, type: 'email', label: 'Email' },
    password:   { required: true, minLength: 8, label: 'Mot de passe' },
    first_name: { required: true, minLength: 2, maxLength: 100, label: 'Prénom' },
    last_name:  { required: true, minLength: 2, maxLength: 100, label: 'Nom' },
  }),
  ctrl.createTenantAdmin,
);

// Pas de validate() ici : le body EST directement l'objet modules_actifs
// (ex. { "sepa": true, "planning": false }), sa forme est vérifiée dans
// superAdmin.service.js (objet JSON non-null, non-array).
router.put('/tenants/:id/modules', ctrl.updateModules);

// ── Comptes super-admin ──────────────────────────────────────────────────
// Le profil, le mot de passe et la 2FA du super-admin connecté passent par
// les routes /api/auth/* communes à tous les utilisateurs internes.

router.get('/admins', accounts.list);

router.post(
  '/admins',
  validate({
    email:      { required: true, type: 'email', label: 'Email' },
    password:   { required: true, minLength: 8, label: 'Mot de passe' },
    first_name: { required: true, minLength: 2, maxLength: 100, label: 'Prénom' },
    last_name:  { required: true, minLength: 2, maxLength: 100, label: 'Nom' },
  }),
  accounts.create,
);

router.put(
  '/admins/:id',
  validate({
    email:      { type: 'email', label: 'Email' },
    password:   { minLength: 8, label: 'Mot de passe' },
    first_name: { minLength: 2, maxLength: 100, label: 'Prénom' },
    last_name:  { minLength: 2, maxLength: 100, label: 'Nom' },
    is_active:  { type: 'boolean', label: 'Actif' },
  }),
  accounts.update,
);

router.delete('/admins/:id', accounts.remove);
router.post('/admins/:id/mfa/reset', accounts.resetMfa);

// ── SMTP plateforme ──────────────────────────────────────────────────────

router.get('/email', email.getConfig);
router.put(
  '/email',
  validate({
    smtp_host:       { maxLength: 255, label: 'Serveur SMTP' },
    smtp_user:       { maxLength: 255, label: 'Identifiant' },
    smtp_from_email: { type: 'email', label: 'Email expéditeur' },
    reply_to_email:  { type: 'email', label: 'Email de réponse' },
    smtp_secure:     { type: 'boolean', label: 'SSL/TLS' },
  }),
  email.updateConfig,
);
router.post('/email/verify', email.verify);
router.post(
  '/email/test',
  validate({ destinataire: { type: 'email', label: 'Destinataire' } }),
  email.sendTest,
);
router.post('/tenants/:id/users/:userId/reset-password-link', email.sendResetLink);

export default router;
