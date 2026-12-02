import crypto from 'node:crypto';
import { query, runWithTenantContext, tenantStore } from '../../config/database.js';
import { ApiError } from '../../utils/ApiError.js';
import * as activityLog from '../activity-logs/activityLog.service.js';
import { MODULES } from '../../config/activityModules.js';
import { inviterCompte, emailFicheClient, requireSmtpConfig } from './clientPortal.comptes.service.js';

// ---------------------------------------------------------------------------
// Invitation groupée des clients à l'espace client.
//
// Seuls les clients dont la fiche porte un email exploitable et propre à eux
// sont invités automatiquement. Les autres (pas d'email, email partagé entre
// plusieurs fiches, email déjà pris par un compte) sont mis de côté pour un
// traitement manuel : un email ne peut identifier qu'un seul compte, donc un
// seul client.
//
// L'envoi tourne en tâche de fond (plusieurs minutes pour quelques centaines
// d'emails) ; l'avancement est conservé en mémoire, par tenant, jusqu'au
// lancement suivant ou au redémarrage du serveur.
// ---------------------------------------------------------------------------

export const STATUTS_PAR_DEFAUT = ['ACTIF'];
export const STATUTS_ETENDUS = ['ACTIF', 'PROSPECT', 'INACTIF'];

const DELAI_ENTRE_ENVOIS_MS = 300;
const MAX_ECHECS_SMTP_CONSECUTIFS = 5;

const MOTIFS = {
  sans_email: 'Pas d\'email sur la fiche client',
  email_partage: 'Email partagé avec d\'autres fiches client',
  email_deja_utilise: 'Email déjà utilisé par un autre compte',
};

const jobs = new Map();

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

export async function analyserClients(statuts = STATUTS_PAR_DEFAUT) {
  const { rows: clients } = await query(
    `SELECT c.id, c.numero_client, c.raison_sociale, c.email_principal, c.statut,
            cc.prenom AS contact_prenom, cc.nom AS contact_nom
     FROM clients c
     LEFT JOIN LATERAL (
       SELECT prenom, nom FROM client_contacts
       WHERE client_id = c.id
       ORDER BY est_principal DESC, id
       LIMIT 1
     ) cc ON true
     WHERE c.statut = ANY($1)
       AND NOT EXISTS (SELECT 1 FROM users u WHERE u.role = 'client' AND u.client_id = c.id)
     ORDER BY LOWER(TRIM(c.raison_sociale)), c.id`,
    [statuts],
  );
  const { rows: emailsUtilises } = await query('SELECT LOWER(email) AS email FROM users');
  const { rows: [{ total: dejaInvites }] } = await query(
    `SELECT COUNT(*)::int AS total FROM users WHERE role = 'client'`,
  );

  const dejaPris = new Set(emailsUtilises.map((r) => r.email));
  const occurrences = new Map();
  for (const c of clients) {
    const email = emailFicheClient(c);
    if (email) occurrences.set(email, (occurrences.get(email) || 0) + 1);
  }

  const eligibles = [];
  const aTraiter = [];
  for (const c of clients) {
    const email = emailFicheClient(c);
    const base = {
      id: c.id,
      numero_client: c.numero_client,
      raison_sociale: c.raison_sociale,
      statut: c.statut,
    };

    let motif = null;
    let detail = null;
    if (!email) motif = 'sans_email';
    else if (dejaPris.has(email)) motif = 'email_deja_utilise';
    else if (occurrences.get(email) > 1) {
      motif = 'email_partage';
      detail = `${occurrences.get(email)} fiches utilisent ${email}`;
    }

    if (motif) {
      aTraiter.push({ ...base, email: email || null, motif, motif_label: MOTIFS[motif], detail });
    } else {
      eligibles.push({ ...base, email, contact_prenom: c.contact_prenom, contact_nom: c.contact_nom });
    }
  }

  return { eligibles, a_traiter: aTraiter, deja_invites: dejaInvites, statuts };
}

function vuePublique(job) {
  if (!job) return null;
  const { clients: _clients, ...rest } = job;
  return rest;
}

export function getStatut(tenantId) {
  return vuePublique(jobs.get(tenantId));
}

export async function lancer({ tenantId, user, ip, statuts }) {
  const enCours = jobs.get(tenantId);
  if (enCours?.statut === 'en_cours') {
    throw ApiError.conflict('Une invitation groupée est déjà en cours');
  }

  await requireSmtpConfig();
  const { eligibles, a_traiter: aTraiter } = await analyserClients(statuts);
  if (eligibles.length === 0) {
    throw ApiError.badRequest('Aucun client à inviter automatiquement : tous ont déjà un compte ou sont à traiter manuellement.');
  }

  const job = {
    id: crypto.randomUUID(),
    statut: 'en_cours',
    total: eligibles.length,
    traites: 0,
    invites: 0,
    echecs: [],
    mis_de_cote: aTraiter.length,
    statuts,
    lance_par: activityLog.getUserName(user),
    debut: new Date().toISOString(),
    fin: null,
    message: null,
    clients: eligibles,
  };
  jobs.set(tenantId, job);

  // Hors du contexte de la requête : sa connexion est rendue au pool dès la
  // réponse envoyée, chaque client a donc sa propre transaction.
  tenantStore.exit(() => {
    executer(job, { tenantId, user, ip }).catch((err) => {
      console.error('[InvitationMasse] Arrêt inattendu :', err);
      job.statut = 'interrompu';
      job.message = 'Arrêt inattendu du traitement';
      job.fin = new Date().toISOString();
    });
  });

  return vuePublique(job);
}

async function executer(job, { tenantId, user, ip }) {
  let echecsSmtpConsecutifs = 0;

  for (const c of job.clients) {
    try {
      await runWithTenantContext(tenantId, async () => {
        const { user: compte } = await inviterCompte({
          clientId: c.id,
          firstName: c.contact_prenom || c.raison_sociale.slice(0, 100),
          lastName: c.contact_nom || '',
          tenantId,
        });
        await activityLog.log({
          userId: user.id,
          userNom: activityLog.getUserName(user),
          action: 'compte_client_invite',
          module: MODULES.ESPACE_CLIENT,
          description: `Invitation à l'espace client envoyée à ${compte.email} pour ${c.raison_sociale} (invitation groupée)`,
          entityType: 'utilisateur',
          entityId: compte.id,
          entityLabel: `${compte.first_name} ${compte.last_name}`.trim(),
          details: { email: compte.email, client_id: c.id, source_email: 'fiche_client', invitation_groupee: job.id },
          ipAddress: ip,
          tenantId,
        });
      });
      job.invites += 1;
      echecsSmtpConsecutifs = 0;
    } catch (err) {
      job.echecs.push({
        id: c.id,
        numero_client: c.numero_client,
        raison_sociale: c.raison_sociale,
        email: c.email,
        motif: err.statusCode ? err.message : 'Erreur inattendue',
      });
      if (err.statusCode === 502) echecsSmtpConsecutifs += 1;
      else echecsSmtpConsecutifs = 0;
    }
    job.traites += 1;

    if (echecsSmtpConsecutifs >= MAX_ECHECS_SMTP_CONSECUTIFS) {
      job.statut = 'interrompu';
      job.message = `Arrêt après ${MAX_ECHECS_SMTP_CONSECUTIFS} échecs d'envoi consécutifs : vérifiez la configuration SMTP puis relancez (les clients déjà invités ne seront pas réinvités).`;
      break;
    }
    await sleep(DELAI_ENTRE_ENVOIS_MS);
  }

  if (job.statut === 'en_cours') job.statut = 'termine';
  job.fin = new Date().toISOString();
  job.clients = [];

  await runWithTenantContext(tenantId, () => activityLog.log({
    userId: user.id,
    userNom: activityLog.getUserName(user),
    action: 'invitation_groupee',
    module: MODULES.ESPACE_CLIENT,
    description: `Invitation groupée à l'espace client : ${job.invites} invité(s), ${job.echecs.length} échec(s), ${job.mis_de_cote} client(s) à traiter manuellement`,
    statut: job.statut === 'termine' && job.echecs.length === 0 ? 'succes' : 'echec',
    details: {
      job_id: job.id, total: job.total, invites: job.invites,
      echecs: job.echecs.length, mis_de_cote: job.mis_de_cote, statut: job.statut,
    },
    ipAddress: ip,
    tenantId,
  })).catch((err) => console.error('[InvitationMasse] Journalisation impossible :', err.message));
}
