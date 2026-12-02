import { query } from '../../config/database.js';
import { ApiError } from '../../utils/ApiError.js';
import * as authService from '../auth/auth.service.js';
import * as mfaService from '../auth/mfa.service.js';

// ---------------------------------------------------------------------------
// Comptes super-admin (role = 'super_admin', tenant_id NULL).
//
// Aucune requête ne pose de contexte tenant : la policy RLS de `users`
// (069_rls_users) passe par son escape clause, seule à rendre visibles et
// modifiables les lignes sans tenant_id. Chaque requête filtre donc
// explicitement role = 'super_admin' pour ne jamais toucher un compte tenant.
//
// L'appelant est lui-même un super-admin actif : interdire d'agir sur son
// propre compte (désactivation, suppression, réinitialisation 2FA) suffit à
// garantir qu'il reste toujours au moins un super-admin actif.
// ---------------------------------------------------------------------------

const FIELDS = `id, email, first_name, last_name, is_active, mfa_enabled, mfa_enabled_at,
                last_login_at, created_at, updated_at`;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getSuperAdminOrThrow(id) {
  if (!UUID_RE.test(String(id))) throw ApiError.notFound('Super-admin introuvable');
  const { rows } = await query(
    `SELECT ${FIELDS} FROM users WHERE id = $1 AND role = 'super_admin'`,
    [id],
  );
  if (rows.length === 0) throw ApiError.notFound('Super-admin introuvable');
  return rows[0];
}

export async function listSuperAdmins() {
  const { rows } = await query(
    `SELECT ${FIELDS} FROM users WHERE role = 'super_admin' ORDER BY created_at`,
  );
  return rows;
}

export async function createSuperAdmin({ email, password, first_name, last_name }) {
  const created = await authService.createUser({
    email, password, first_name, last_name, role: 'super_admin', tenant_id: null,
  });
  return getSuperAdminOrThrow(created.id);
}

export async function updateSuperAdmin(id, data, acteurId) {
  const cible = await getSuperAdminOrThrow(id);
  const soiMeme = id === acteurId;

  if (soiMeme && data.is_active === false) {
    throw ApiError.badRequest('Vous ne pouvez pas désactiver votre propre compte');
  }
  if (soiMeme && data.password) {
    throw ApiError.badRequest('Changez votre propre mot de passe depuis vos paramètres, avec votre mot de passe actuel');
  }

  // Liste blanche : le rôle n'est jamais modifiable ici.
  const patch = {};
  for (const champ of ['first_name', 'last_name', 'email', 'is_active']) {
    if (data[champ] !== undefined) patch[champ] = data[champ];
  }
  if (typeof data.password === 'string' && data.password.length > 0) patch.password = data.password;

  if (Object.keys(patch).length === 0) return cible;

  await authService.updateUser(id, patch);
  return getSuperAdminOrThrow(id);
}

export async function deleteSuperAdmin(id, acteurId) {
  if (id === acteurId) throw ApiError.badRequest('Vous ne pouvez pas supprimer votre propre compte');
  await getSuperAdminOrThrow(id);

  try {
    const { rows } = await query(
      `DELETE FROM users WHERE id = $1 AND role = 'super_admin'
       RETURNING id, email, first_name, last_name`,
      [id],
    );
    return rows[0];
  } catch (err) {
    // Quelques tables référencent users sans ON DELETE (imports, devis…).
    if (err?.code === '23503') {
      throw ApiError.conflict('Ce compte est référencé par des données existantes : désactivez-le plutôt que de le supprimer.');
    }
    throw err;
  }
}

export async function resetSuperAdminMfa(id, acteurId) {
  if (id === acteurId) {
    throw ApiError.badRequest('Gérez votre propre double authentification depuis vos paramètres');
  }
  const cible = await getSuperAdminOrThrow(id);
  if (!cible.mfa_enabled) throw ApiError.badRequest('La double authentification n\'est pas activée sur ce compte');
  await mfaService.adminReset(id);
  return getSuperAdminOrThrow(id);
}
