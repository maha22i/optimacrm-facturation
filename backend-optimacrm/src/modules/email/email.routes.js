import { Router } from 'express';
import * as ctrl from './email.controller.js';
import * as oauthCtrl from './oauthMail.controller.js';
import { authenticate } from '../../middleware/authenticate.js';
import { tenantMiddleware } from '../../middleware/tenantContext.js';
import { checkPermission } from '../../middleware/checkPermission.js';

const router = Router();

// Callback OAuth : public (state JWT signé). Doit rester AVANT authenticate.
router.get('/oauth/:provider/callback', oauthCtrl.oauthCallback);

router.use(authenticate);
router.use(tenantMiddleware);

// Comptes personnels Google / Microsoft — tout utilisateur authentifié
router.get('/oauth/status', oauthCtrl.getAvailability);
router.get('/oauth/accounts', oauthCtrl.listAccounts);
router.get('/oauth/:provider/start', oauthCtrl.startOAuth);
router.post('/oauth/accounts/:id/activate', oauthCtrl.activateAccount);
router.post('/oauth/accounts/:id/deactivate', oauthCtrl.deactivateAccount);
router.delete('/oauth/accounts/:id', oauthCtrl.disconnectAccount);

// SMTP société — admins / permission paramètres
router.get('/config', checkPermission('parametres_societe'), ctrl.getConfig);
router.put('/config', checkPermission('parametres_societe'), ctrl.updateConfig);
router.post('/verify', checkPermission('parametres_societe'), ctrl.verifySmtp);
router.post('/test', checkPermission('parametres_societe'), ctrl.sendTest);
router.get('/logs', checkPermission('parametres_societe'), ctrl.getLogs);

export default router;
