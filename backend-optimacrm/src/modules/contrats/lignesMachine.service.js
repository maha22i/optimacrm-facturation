import { query } from '../../config/database.js';

// ---------------------------------------------------------------------------
// Lignes de contrat copieur dérivées des machines.
//
// Règle unique, partagée par l'import, la fiche contrat et le script de
// vérification. Le volume forfait est stocké à la périodicité de facturation
// du contrat : il est repris tel quel, sans aucune conversion.
// ---------------------------------------------------------------------------

// Colonnes historiques, encore alimentées par l'import Capasoft. Les services
// saisis sur la fiche vivent dans la liste libre `services`.
const SERVICES = [
  { champ: 'service_connectic', categorie_ligne: 'Service Connectic', reference: 'CNTC', designation: 'Service Pass' },
  { champ: 'service_collecteur', categorie_ligne: 'PLC', reference: 'AUT', designation: 'Service Collecteur' },
  { champ: 'service_divers', categorie_ligne: 'PLC', reference: 'AUT', designation: 'Service Divers' },
  { champ: 'service_autre', categorie_ligne: 'PLC', reference: 'AUT', designation: 'Service Autre' },
];

const SERVICE_LIBRE = { categorie_ligne: 'PLC', reference: 'AUT' };

const REFERENCES_SERVICE = new Set([...SERVICES.map(s => s.reference), SERVICE_LIBRE.reference]);

function versMontant(valeur) {
  if (typeof valeur === 'number') return Number.isFinite(valeur) ? valeur : 0;
  const n = parseFloat(String(valeur ?? '').replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

/** Liste libre nettoyée : libellé rogné, montant numérique, entrées vides retirées. */
export function normaliserServices(liste) {
  if (!Array.isArray(liste)) return [];
  return liste
    .map(s => ({ libelle: String(s?.libelle ?? '').trim(), montant: versMontant(s?.montant) }))
    .filter(s => s.libelle !== '' || s.montant !== 0);
}

/**
 * Services d'une machine tels qu'affichés sur la fiche : colonnes historiques
 * renseignées, sous le libellé de leur ligne, puis liste libre.
 */
export function servicesDeMachine(machine) {
  const historiques = SERVICES
    .filter(s => versMontant(machine[s.champ]) !== 0)
    .map(s => ({ libelle: s.designation, montant: versMontant(machine[s.champ]) }));
  return [...historiques, ...normaliserServices(machine.services)];
}

const FORFAITS = [
  {
    cout: 'cout_copie_nb', volume: 'volume_forfait_nb',
    categorie_ligne: 'Forfait Copie N&B', reference: 'FORF1', designation: 'Forfait coût copie noir et blanc',
  },
  {
    cout: 'cout_copie_couleur', volume: 'volume_forfait_couleur',
    categorie_ligne: 'Forfait Copie Couleur', reference: 'FORF2', designation: 'Forfait coût copie couleur',
  },
];

// Couples référence / désignation produits par la règle : c'est ce qui
// distingue une ligne générée par un import antérieur (non encore liée à sa
// machine) d'une ligne saisie à la main. Recopiées dans ContratForm.tsx
// (SIGNATURES_LIGNE_MACHINE) : les modifier aux deux endroits.
const SIGNATURES = new Set([...FORFAITS, ...SERVICES].map(s => `${s.reference}|${s.designation}`));

const signature = l => `${l.reference || ''}|${l.designation || ''}`;

// Un service historique passé sur la liste libre change de référence (CNTC →
// AUT) mais garde son libellé : c'est la même ligne, pas une nouvelle.
const memeService = (ligne, attendue) =>
  REFERENCES_SERVICE.has(ligne.reference) && REFERENCES_SERVICE.has(attendue.reference)
  && (ligne.designation || '') === attendue.designation;

const chercher = (lignes, attendue, accepte) =>
  lignes.find(l => accepte(l) && signature(l) === signature(attendue))
  || lignes.find(l => accepte(l) && memeService(l, attendue));

export function genererLignesDepuisMachine(machine) {
  const lignes = [];
  let ordre = 0;

  for (const f of FORFAITS) {
    const cout = parseFloat(machine[f.cout]) || 0;
    const volume = parseInt(machine[f.volume]) || 0;
    if (cout > 0 || volume > 0) {
      lignes.push({
        ordre: ordre++,
        categorie_ligne: f.categorie_ligne,
        reference: f.reference,
        designation: f.designation,
        quantite: volume || 0,
        prix_unitaire_ht: cout,
        taux_tva: 20,
      });
    }
  }

  for (const s of SERVICES) {
    const v = parseFloat(machine[s.champ]) || 0;
    if (v > 0) {
      lignes.push({
        ordre: ordre++,
        categorie_ligne: s.categorie_ligne,
        reference: s.reference,
        designation: s.designation,
        quantite: 1,
        prix_unitaire_ht: v,
        taux_tva: 20,
      });
    }
  }

  for (const s of normaliserServices(machine.services)) {
    if (s.montant > 0) {
      lignes.push({
        ordre: ordre++,
        categorie_ligne: SERVICE_LIBRE.categorie_ligne,
        reference: SERVICE_LIBRE.reference,
        designation: s.libelle,
        quantite: 1,
        prix_unitaire_ht: s.montant,
        taux_tva: 20,
      });
    }
  }

  return lignes;
}

const porteLeForfait = m =>
  Number(m.volume_forfait_nb) > 0 || Number(m.volume_forfait_couleur) > 0;

const REFERENCES_FORFAIT = new Set(FORFAITS.map(f => f.reference));

/**
 * Lignes attendues de chaque machine. Une machine hors lot porte toutes ses
 * lignes. Dans un lot, chaque machine qui a son propre forfait porte ses
 * forfaits ; si aucune n'en a, la première du lot porte les lignes de coût
 * copie. Les services sont facturés machine par machine, lot ou pas : chaque
 * machine porte les siens. Les machines inactives, ignorées par la
 * facturation, ne portent rien.
 *
 * @returns {Array<{ machine: object, attendues: Array }>}
 */
export function lignesAttenduesParMachine(machines) {
  const actives = machines.filter(m => m.actif !== false);
  const lotsSansForfait = new Map();
  for (const m of actives) {
    const lot = m.identifiant_lot ? String(m.identifiant_lot).toUpperCase() : null;
    if (!lot) continue;
    if (!lotsSansForfait.has(lot)) lotsSansForfait.set(lot, m);
    if (porteLeForfait(m)) lotsSansForfait.set(lot, null);
  }
  const premieresDeLotSansForfait = new Set([...lotsSansForfait.values()].filter(Boolean));

  return actives.map(machine => {
    const toutes = genererLignesDepuisMachine(machine);
    const porteSesForfaits = !machine.identifiant_lot
      || porteLeForfait(machine)
      || premieresDeLotSansForfait.has(machine);
    return {
      machine,
      attendues: porteSesForfaits ? toutes : toutes.filter(l => !REFERENCES_FORFAIT.has(l.reference)),
    };
  });
}

/**
 * Ligne « Abonnement » globale posée par l'import Capasoft (format ligne par
 * ligne) : un montant recopié de Capasoft, pas un calcul. Dès que les machines
 * du contrat donnent des lignes, elle est remplacée par elles : le montant du
 * contrat est toujours celui calculé depuis les machines.
 */
export const estAbonnementGlobal = l =>
  !l.est_auto && (l.machine_cle ?? l.machine_id) == null && l.actif !== false && !l.reference
  && String(l.designation || '').trim().toLowerCase() === 'abonnement';

/**
 * Lignes d'un contrat copieur facturées telles quelles, une fois par période :
 * les lignes saisies sur le contrat (service commun à toutes les machines,
 * location…). Les forfaits et services des machines sont facturés depuis les
 * machines ; la ligne « Abonnement » importée et les lignes importées qui
 * reprennent un forfait ou un service machine les feraient compter deux fois.
 */
export function lignesContratFacturablesCopieur(lignes) {
  return lignes.filter(l =>
    l.actif !== false
    && !l.est_auto
    && (l.machine_cle ?? l.machine_id) == null
    && !estAbonnementGlobal(l)
    && !SIGNATURES.has(signature(l)));
}

const CHAMPS_VALEURS = ['categorie_ligne', 'reference', 'designation', 'quantite', 'prix_unitaire_ht', 'taux_tva'];

function valeursDifferentes(ligne, attendue) {
  return CHAMPS_VALEURS.filter(champ => {
    if (['quantite', 'prix_unitaire_ht', 'taux_tva'].includes(champ)) {
      return Math.abs((Number(ligne[champ]) || 0) - (Number(attendue[champ]) || 0)) > 1e-10;
    }
    return (ligne[champ] || '') !== (attendue[champ] || '');
  });
}

/**
 * Compare les lignes d'un contrat copieur aux lignes attendues de ses machines.
 * Fonction pure : `machines` portent un identifiant `cle`, `lignes` portent
 * `cle`, `machine_cle` et `est_auto`.
 *
 * Les lignes manuelles ne sont jamais retournées, sauf une ligne issue d'un
 * import antérieur (même référence et désignation que la règle) qui est
 * rattachée à sa machine au lieu d'être dupliquée, et la ligne « Abonnement »
 * importée, supprimée au profit des lignes des machines.
 *
 * @returns {{ maj: Array, adoptees: Array, creees: Array, supprimees: Array }}
 */
export function planifierLignesMachines(machines, lignes) {
  const plan = { maj: [], adoptees: [], creees: [], supprimees: [] };
  const utilisees = new Set();

  const auto = lignes.filter(l => l.est_auto);
  const heritees = lignes.filter(l => !l.est_auto && l.machine_cle == null && SIGNATURES.has(signature(l)));
  const parMachine = lignesAttenduesParMachine(machines);

  if (parMachine.some(p => p.attendues.length > 0)) {
    for (const l of lignes.filter(estAbonnementGlobal)) plan.supprimees.push({ ligne: l, machine: null });
  }

  for (const { machine, attendues } of parMachine) {
    for (const attendue of attendues) {
      const existante = chercher(auto, attendue, l => !utilisees.has(l) && l.machine_cle === machine.cle);
      if (existante) {
        utilisees.add(existante);
        const ecarts = valeursDifferentes(existante, attendue);
        if (ecarts.length > 0) plan.maj.push({ ligne: existante, machine, attendue, ecarts });
        continue;
      }

      const heritee = chercher(heritees, attendue, l => !utilisees.has(l));
      if (heritee) {
        utilisees.add(heritee);
        plan.adoptees.push({ ligne: heritee, machine, attendue, ecarts: valeursDifferentes(heritee, attendue) });
        continue;
      }

      plan.creees.push({ machine, attendue });
    }
  }

  for (const l of auto) {
    if (!utilisees.has(l)) plan.supprimees.push({ ligne: l, machine: machines.find(m => m.cle === l.machine_cle) || null });
  }

  return plan;
}

export const planEstVide = plan =>
  plan.maj.length + plan.adoptees.length + plan.creees.length + plan.supprimees.length === 0;

/**
 * Applique le plan en mémoire et renvoie la liste de lignes résultante, dans
 * l'ordre d'origine (lignes créées en fin de liste). Sert à l'aperçu de la
 * fiche contrat, avant enregistrement.
 */
export function appliquerPlanEnMemoire(lignes, plan) {
  const remplacements = new Map();
  for (const { ligne, machine, attendue } of [...plan.maj, ...plan.adoptees]) {
    remplacements.set(ligne, { ...ligne, ...attendue, ordre: ligne.ordre, machine_cle: machine.cle, est_auto: true });
  }
  const supprimees = new Set(plan.supprimees.map(s => s.ligne));

  const resultat = lignes
    .filter(l => !supprimees.has(l))
    .map(l => remplacements.get(l) || l);

  for (const { machine, attendue } of plan.creees) {
    resultat.push({ ...attendue, cle: null, machine_cle: machine.cle, est_auto: true, actif: true });
  }

  return resultat;
}

/**
 * Aligne en base les lignes générées d'un contrat copieur sur ses machines.
 * Doit tourner dans la transaction de l'opération machine (requête HTTP ou
 * client passé en `db`). Sans effet hors copieur.
 *
 * @param {number} contratId
 * @param {{ db?: { query: Function }, simulation?: boolean }} options
 *        simulation : calcule le plan sans rien écrire.
 */
export async function synchroniserLignesMachines(contratId, { db = { query }, simulation = false } = {}) {
  const { rows: [contrat] } = await db.query(
    'SELECT id, numero_contrat, type_contrat FROM contrats WHERE id = $1',
    [contratId],
  );
  if (!contrat || contrat.type_contrat !== 'Copieur') return null;

  const { rows: machines } = await db.query(
    'SELECT * FROM contrat_machines WHERE contrat_id = $1 ORDER BY id',
    [contratId],
  );
  const { rows: lignes } = await db.query(
    'SELECT * FROM contrat_lignes WHERE contrat_id = $1 ORDER BY ordre, id',
    [contratId],
  );

  const plan = planifierLignesMachines(
    machines.map(m => ({ ...m, cle: m.id })),
    lignes.map(l => ({ ...l, cle: l.id, machine_cle: l.machine_id })),
  );

  if (simulation || planEstVide(plan)) return { contrat, plan, lignes };

  for (const { ligne } of plan.supprimees) {
    await db.query('DELETE FROM contrat_lignes WHERE id = $1', [ligne.id]);
  }

  for (const { ligne, machine, attendue } of [...plan.maj, ...plan.adoptees]) {
    await db.query(
      `UPDATE contrat_lignes SET
         categorie_ligne = $1, reference = $2, designation = $3,
         quantite = $4, prix_unitaire_ht = $5, taux_tva = $6,
         machine_id = $7, est_auto = true, updated_at = NOW()
       WHERE id = $8`,
      [
        attendue.categorie_ligne, attendue.reference, attendue.designation,
        attendue.quantite, attendue.prix_unitaire_ht, attendue.taux_tva,
        machine.id, ligne.id,
      ],
    );
  }

  let ordre = lignes.reduce((max, l) => Math.max(max, Number(l.ordre) || 0), -1) + 1;
  for (const { machine, attendue } of plan.creees) {
    await db.query(
      `INSERT INTO contrat_lignes (
         contrat_id, ordre, categorie_ligne, reference, designation,
         quantite, prix_unitaire_ht, taux_tva, actif, machine_id, est_auto
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,$9,true)`,
      [
        contratId, ordre++, attendue.categorie_ligne, attendue.reference, attendue.designation,
        attendue.quantite, attendue.prix_unitaire_ht, attendue.taux_tva, machine.id,
      ],
    );
  }

  return { contrat, plan, lignes };
}
