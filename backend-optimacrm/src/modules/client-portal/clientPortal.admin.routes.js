import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { tenantMiddleware } from '../../middleware/tenantContext.js';
import { checkPermission } from '../../middleware/checkPermission.js';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import * as ctrl from './clientPortal.admin.controller.js';

// Routes internes (CRM) de gestion du portail client.
const router = Router();
router.use(authenticate);
router.use(tenantMiddleware);

router.get(
  '/clients/:clientId/documents/:type',
  checkPermission('clients_write'),
  ctrl.listDocuments,
);

router.put(
  '/documents/:type/:id/visibilite',
  checkPermission('clients_write'),
  validate({
    visible_portail: { required: true, type: 'boolean', label: 'Visibilité' },
  }),
  ctrl.setVisibilite,
);

// Comptes du portail : création uniquement par invitation (email de la fiche
// client, mot de passe généré et envoyé au client).
router.get('/clients/:clientId/invitation', authorize('admin'), ctrl.getInvitationInfo);

router.post(
  '/comptes',
  authorize('admin'),
  validate({
    client_id:  { required: true, label: 'Client' },
    first_name: { required: true, minLength: 2, maxLength: 100, label: 'Prénom' },
    last_name:  { required: true, minLength: 2, maxLength: 100, label: 'Nom' },
    email:      { type: 'email', label: 'Email' },
  }),
  ctrl.inviterCompte,
);

router.post('/comptes/:id/renvoyer-invitation', authorize('admin'), ctrl.renvoyerInvitation);

router.get('/invitation-masse/apercu', authorize('admin'), ctrl.apercuInvitationMasse);
router.get('/invitation-masse/statut', authorize('admin'), ctrl.statutInvitationMasse);
router.post('/invitation-masse', authorize('admin'), ctrl.lancerInvitationMasse);

export default router;
