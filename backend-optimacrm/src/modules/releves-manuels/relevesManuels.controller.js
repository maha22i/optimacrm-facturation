import * as service from './relevesManuels.service.js';
import { sendSuccess } from '../../utils/response.js';
import * as activityLog from '../activity-logs/activityLog.service.js';
import { MODULES } from '../../config/activityModules.js';

export async function analyser(req, res, next) {
  try {
    const { saisies, periode } = req.body;
    const result = await service.analyser(saisies, periode || {});
    sendSuccess(res, result, 'Analyse terminée');
  } catch (err) { next(err); }
}

export async function enregistrer(req, res, next) {
  try {
    const { saisies, periode } = req.body;
    const result = await service.enregistrer(saisies, periode || {}, req.user);
    try {
      await activityLog.log({
        userId: req.user?.id, userNom: activityLog.getUserName(req.user),
        action: 'releves_saisis', module: MODULES.RELEVES,
        description: `Saisie manuelle ${result.numero_batch || ''} — ${result.imported} relevé(s) enregistré(s)${result.depassements ? ` (${result.depassements} dépassements)` : ''}`,
        entityType: 'import_releves',
        entityId: result.import_id,
        entityLabel: result.numero_batch,
        details: {
          lignes_total: result.total,
          imported: result.imported,
          ignored: result.ignored,
          depassements: result.depassements,
          montant_total: result.montant_total_depassement_ht,
          lignes_erreur: result.errors,
        },
        statut: result.errors > 0 ? 'partiel' : 'succes',
        ipAddress: activityLog.getClientIp(req),
      });
    } catch (logErr) { console.error('[ActivityLog]', logErr.message); }
    sendSuccess(res, result, 'Relevés enregistrés');
  } catch (err) { next(err); }
}
