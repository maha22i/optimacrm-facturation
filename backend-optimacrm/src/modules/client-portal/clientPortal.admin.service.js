import { query } from '../../config/database.js';
import { ApiError } from '../../utils/ApiError.js';

// ---------------------------------------------------------------------------
// Gestion, côté CRM, de la visibilité des documents sur le portail client.
// `portail` reprend exactement les conditions appliquées par
// clientPortal.service.js : la liste ne propose que les documents qu'un
// client verrait si on ne les masquait pas (pas de brouillons, pas de
// supprimés).
// ---------------------------------------------------------------------------

export const DOCUMENT_TYPES = {
  factures: {
    table: 'factures',
    label: 'Facture',
    numero: 'numero_facture',
    date: 'date_creation',
    montant: 'total_ttc',
    libelle: `CASE WHEN periode_debut IS NOT NULL
                THEN to_char(periode_debut, 'DD/MM/YYYY') || ' — ' || to_char(periode_fin, 'DD/MM/YYYY')
              END`,
    portail: "statut != 'Brouillon'",
    module: null,
  },
  contrats: {
    table: 'contrats',
    label: 'Contrat',
    numero: 'numero_contrat',
    date: 'date_debut',
    montant: 'loyer_ht',
    libelle: 'type_contrat',
    portail: 'deleted_at IS NULL',
    module: 'contrats',
  },
  devis: {
    table: 'devis',
    label: 'Devis',
    numero: 'numero_devis',
    date: 'date_creation',
    montant: 'montant_ttc',
    libelle: 'objet',
    portail: "deleted_at IS NULL AND statut != 'BROUILLON'",
    module: null,
  },
};

export function getDocumentType(type) {
  const config = DOCUMENT_TYPES[type];
  if (!config) throw ApiError.badRequest('Type de document invalide');
  return config;
}

export async function listDocuments(clientId, type, { page = 1, limit = 20, search, visibilite }) {
  const t = getDocumentType(type);
  const offset = (page - 1) * limit;
  const conditions = ['client_id = $1', t.portail];
  const params = [clientId];
  let idx = 2;

  if (visibilite === 'visibles') conditions.push('visible_portail = true');
  if (visibilite === 'masques') conditions.push('visible_portail = false');
  if (search) {
    conditions.push(`${t.numero} ILIKE $${idx++}`);
    params.push(`%${search}%`);
  }

  const where = `WHERE ${conditions.join(' AND ')}`;

  const [countRes, dataRes, masquesRes] = await Promise.all([
    query(`SELECT COUNT(*)::int AS total FROM ${t.table} ${where}`, params),
    query(
      `SELECT id, ${t.numero} AS numero, ${t.date} AS date, ${t.montant} AS montant,
              statut, ${t.libelle} AS libelle, visible_portail
       FROM ${t.table}
       ${where}
       ORDER BY ${t.date} DESC NULLS LAST, id DESC
       LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, limit, offset],
    ),
    query(
      `SELECT COUNT(*)::int AS total FROM ${t.table}
       WHERE client_id = $1 AND ${t.portail} AND visible_portail = false`,
      [clientId],
    ),
  ]);

  const total = countRes.rows[0].total;
  return {
    documents: dataRes.rows,
    masques: masquesRes.rows[0].total,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function setVisibilite(type, id, visible) {
  const t = getDocumentType(type);
  const { rows: [doc] } = await query(
    `UPDATE ${t.table} SET visible_portail = $1, updated_at = NOW()
     WHERE id = $2
     RETURNING id, ${t.numero} AS numero, client_id, visible_portail`,
    [visible, id],
  );
  if (!doc) throw ApiError.notFound(`${t.label} introuvable`);
  return doc;
}
