import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { query } from '../../config/database.js';
import { ApiError } from '../../utils/ApiError.js';
import { analyzeReleves, executeImport, cleanupTempFile } from '../import-releves-compteurs/importRelevesCompteurs.service.js';

// La saisie manuelle passe par le moteur de l'import (analyse puis écriture) :
// ancien compteur, forfait, dépassement, lot et premier relevé sont calculés
// exactement comme pour un fichier, et la facturation lit ces valeurs telles
// quelles. Le moteur ne lit que des fichiers temporaires : on y dépose la
// saisie sous la même forme qu'un fichier importé.
const TEMP_DIR = path.resolve('uploads/import-temp');

const MAX_LIGNES = 200;
const COMPTEUR_MAX = 2147483647;

const MAPPING = {
  numero_serie: 'numero_serie',
  compteur_nb: 'compteur_nb',
  compteur_couleur: 'compteur_couleur',
  date_releve: 'date_releve',
};

export const NOM_LOT_MANUEL = 'Saisie manuelle';

function aujourdhui() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function estDateValide(val) {
  if (typeof val !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const d = new Date(`${val}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val;
}

function formatDateFR(iso) {
  const [y, m, d] = String(iso).split('-');
  return `${d}/${m}/${y}`;
}

function lireCompteur(val, label, ligne, { obligatoire }) {
  const brut = val == null ? '' : String(val).replace(/\s/g, '');
  if (brut === '') {
    if (obligatoire) throw ApiError.badRequest(`Ligne ${ligne} : le ${label} est obligatoire`);
    return 0;
  }
  if (!/^\d+$/.test(brut)) {
    throw ApiError.badRequest(`Ligne ${ligne} : le ${label} doit être un nombre entier positif`);
  }
  const n = parseInt(brut, 10);
  if (n > COMPTEUR_MAX) throw ApiError.badRequest(`Ligne ${ligne} : le ${label} est trop grand`);
  return n;
}

function validerPeriode(periode = {}) {
  const debut = periode?.date_debut || null;
  const fin = periode?.date_fin || null;
  if (debut && !estDateValide(debut)) throw ApiError.badRequest('Date de début de période invalide');
  if (fin && !estDateValide(fin)) throw ApiError.badRequest('Date de fin de période invalide');
  if (debut && fin && debut > fin) {
    throw ApiError.badRequest('La date de début de période doit précéder la date de fin');
  }
  return { date_debut: debut, date_fin: fin };
}

function validerSaisies(saisies) {
  if (!Array.isArray(saisies) || saisies.length === 0) {
    throw ApiError.badRequest('Ajoutez au moins un relevé');
  }
  if (saisies.length > MAX_LIGNES) {
    throw ApiError.badRequest(`Pas plus de ${MAX_LIGNES} relevés par saisie. Au-delà, utilisez l'import de fichier.`);
  }

  const today = aujourdhui();
  const vus = new Map();

  return saisies.map((s, i) => {
    const ligne = i + 1;
    const numeroSerie = String(s?.numero_serie ?? '').trim();
    if (!numeroSerie) throw ApiError.badRequest(`Ligne ${ligne} : choisissez une machine`);

    const dateReleve = String(s?.date_releve ?? '').trim();
    if (!estDateValide(dateReleve)) throw ApiError.badRequest(`Ligne ${ligne} : date du relevé invalide`);
    if (dateReleve > today) throw ApiError.badRequest(`Ligne ${ligne} : la date du relevé ne peut pas être dans le futur`);

    const cle = `${numeroSerie.toUpperCase()}::${dateReleve}`;
    if (vus.has(cle)) {
      throw ApiError.badRequest(
        `Lignes ${vus.get(cle)} et ${ligne} : deux relevés pour la machine ${numeroSerie} à la même date`,
      );
    }
    vus.set(cle, ligne);

    return {
      numero_serie: numeroSerie,
      compteur_nb: lireCompteur(s?.compteur_nb, 'compteur N/B', ligne, { obligatoire: true }),
      compteur_couleur: lireCompteur(s?.compteur_couleur, 'compteur couleur', ligne, { obligatoire: false }),
      date_releve: dateReleve,
    };
  });
}

/**
 * Contrôles propres à la saisie, que l'import ne fait pas. Ils signalent les
 * relevés qui fausseraient le calcul (l'ancien compteur retenu est toujours
 * le dernier relevé de la machine) ou qui seraient ignorés en silence à
 * l'écriture (un seul relevé par machine et par date).
 */
async function controlerLignes(lignes) {
  const machineIds = [...new Set(lignes.filter(l => l.machine_id).map(l => l.machine_id))];
  const derniereDate = new Map();
  if (machineIds.length > 0) {
    const { rows } = await query(
      `SELECT machine_id, MAX(date_releve) AS date_max
       FROM releves_compteurs WHERE machine_id = ANY($1) GROUP BY machine_id`,
      [machineIds],
    );
    for (const r of rows) derniereDate.set(r.machine_id, r.date_max);
  }

  for (const l of lignes) {
    l.blocage = null;
    if (!l.machine_id || l.statut === 'ANOMALIE') continue;

    const dateMax = derniereDate.get(l.machine_id);
    if (dateMax && l.date_releve === dateMax) {
      l.blocage = `Un relevé existe déjà pour cette machine au ${formatDateFR(dateMax)}`;
    } else if (dateMax && l.date_releve < dateMax) {
      l.blocage = `Date antérieure au dernier relevé de la machine (${formatDateFR(dateMax)})`;
    } else if (l.nouveau_compteur_couleur === 0 && l.ancien_compteur_couleur > 0) {
      l.blocage = `Compteur couleur à 0 alors que le précédent relevé indique ${l.ancien_compteur_couleur.toLocaleString('fr-FR')}`;
    }
  }
  return lignes;
}

async function analyserSaisies(saisies, periode) {
  const fileId = `releves_manuel_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  await fs.mkdir(TEMP_DIR, { recursive: true });
  await fs.writeFile(path.join(TEMP_DIR, `${fileId}.json`), JSON.stringify({
    headers: Object.values(MAPPING),
    rows: saisies.map(s => ({
      numero_serie: s.numero_serie,
      compteur_nb: String(s.compteur_nb),
      compteur_couleur: String(s.compteur_couleur),
      date_releve: s.date_releve,
    })),
  }));

  try {
    const { summary, lignes } = await analyzeReleves(fileId, MAPPING, periode);
    await controlerLignes(lignes);
    summary.lignes_bloquees = lignes.filter(l => l.blocage).length;
    // L'analyse trie par statut ; la saisie se relit dans l'ordre où elle a été faite.
    lignes.sort((a, b) => a.row_number - b.row_number);
    return { summary, lignes };
  } finally {
    await cleanupTempFile(fileId);
  }
}

export async function analyser(saisies, periode) {
  return analyserSaisies(validerSaisies(saisies), validerPeriode(periode));
}

export async function enregistrer(saisies, periode, user) {
  const lignesSaisies = validerSaisies(saisies);
  const periodeValide = validerPeriode(periode);

  // On recalcule plutôt que de reprendre l'aperçu envoyé par le navigateur :
  // c'est ce calcul-ci qui sera facturé.
  const { lignes } = await analyserSaisies(lignesSaisies, periodeValide);

  const aCorriger = lignes.filter(l => l.statut === 'ANOMALIE' || l.blocage);
  if (aCorriger.length > 0) {
    const detail = aCorriger
      .map(l => `ligne ${l.row_number} (${l.numero_serie || 'sans machine'}) : ${l.blocage || l.alertes.join(', ')}`)
      .join(' ; ');
    throw ApiError.badRequest(`Corrigez ou retirez les relevés suivants avant d'enregistrer — ${detail}`);
  }

  const result = await executeImport(
    lignes.map(l => ({ ...l, selected: true })),
    periodeValide,
    {
      name: NOM_LOT_MANUEL,
      size: 0,
      hash: crypto.createHash('sha256').update(`manuel:${Date.now()}:${crypto.randomUUID()}`).digest('hex'),
    },
    user,
  );

  await query(
    `UPDATE releves_compteurs SET source = 'Manuel', source_import = 'Saisie_Manuelle' WHERE import_id = $1`,
    [result.import_id],
  );
  await query(
    `UPDATE imports_releves SET notes = $1, updated_at = NOW() WHERE id = $2`,
    ['Relevés saisis manuellement', result.import_id],
  );

  return result;
}
