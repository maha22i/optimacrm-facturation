import { Router } from 'express';
import * as ctrl from './relevesManuels.controller.js';
import { authenticate } from '../../middleware/authenticate.js';
import { tenantMiddleware } from '../../middleware/tenantContext.js';
import { checkPermission } from '../../middleware/checkPermission.js';
import { requireModule } from '../../middleware/requireModule.js';

const router = Router();

router.use(authenticate);
router.use(requireModule('parc_machines'));
router.use(tenantMiddleware);

router.post('/analyze', checkPermission('parc_import'), ctrl.analyser);
router.post('/execute', checkPermission('parc_import'), ctrl.enregistrer);

export default router;
