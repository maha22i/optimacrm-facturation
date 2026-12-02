import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { query } from '../../config/database.js';
import { ApiError } from '../../utils/ApiError.js';
import { signSessionToken } from '../../config/session.js';
import * as mfaService from './mfa.service.js';

const SALT_ROUNDS = 12;
const USER_FIELDS = 'id, email, first_name, last_name, role, is_active, client_id, mfa_enabled, created_at, updated_at';

function generateToken(userId, role) {
  return signSessionToken({ userId, role });
}

// Une adresse email identifie un seul compte, qu'il soit interne (admin,
// utilisateur, technicien…) ou espace client : c'est l'identifiant de connexion.
export function normaliserEmail(email) {
  return String(email ?? '').trim().toLowerCase();
}

const EMAIL_PRIS_INTERNE = 'Cette adresse email est déjà utilisée par un utilisateur. Chaque compte doit avoir sa propre adresse.';
const EMAIL_PRIS_CLIENT = 'Cette adresse email est déjà utilisée par un compte espace client. Un utilisateur et un client ne peuvent pas partager la même adresse.';
const EMAIL_PRIS_AILLEURS = 'Cette adresse email est déjà utilisée par un autre compte. Chaque compte doit avoir sa propre adresse.';

async function assertEmailDisponible(email, excludeId = null) {
  const { rows } = await query(
    `SELECT role FROM users WHERE LOWER(email) = $1 ${excludeId ? 'AND id <> $2' : ''} LIMIT 1`,
    excludeId ? [email, excludeId] : [email],
  );
  if (rows.length > 0) {
    throw ApiError.conflict(rows[0].role === 'client' ? EMAIL_PRIS_CLIENT : EMAIL_PRIS_INTERNE);
  }
}

// La RLS masque les comptes des autres sociétés au SELECT de contrôle :
// l'unicité globale de l'email ne se révèle alors qu'à l'écriture.
function conflitEmail(err) {
  if (err?.code === '23505' && String(err.constraint || '').includes('email')) {
    return ApiError.conflict(EMAIL_PRIS_AILLEURS);
  }
  return err;
}

// ---------------------------------------------------------------------------
// Public
// ---------------------------------------------------------------------------

export async function register({ email, password, first_name, last_name }) {
  const emailNorm = normaliserEmail(email);
  await assertEmailDisponible(emailNorm);

  const hashed = await bcrypt.hash(password, SALT_ROUNDS);

  const result = await query(
    `INSERT INTO users (email, password, first_name, last_name)
     VALUES ($1, $2, $3, $4)
     RETURNING ${USER_FIELDS}`,
    [emailNorm, hashed, first_name, last_name],
  ).catch((err) => { throw conflitEmail(err); });

  const user = result.rows[0];
  user.permissions = [];
  const token = generateToken(user.id, user.role);
  return { user, token };
}

export async function login(email, password) {
  // LEFT JOIN (pas INNER) : tenant_id est NULL pour un super_admin — même
  // raisonnement que authenticate.js. tenant_statut vaut NULL pour lui, ce
  // qui désactive naturellement le contrôle de suspension ci-dessous.
  // modules_actifs n'est pas aliasé : `users` n'a pas de colonne de ce nom,
  // donc pas de collision avec le `u.*` — le champ atterrit directement
  // dans safeUser sous la clé attendue par le frontend (User.modules_actifs).
  const result = await query(
    `SELECT u.*, t.statut AS tenant_statut, t.modules_actifs
     FROM users u
     LEFT JOIN tenants t ON t.id = u.tenant_id
     WHERE u.email = $1`,
    [normaliserEmail(email)],
  );
  if (result.rows.length === 0) {
    throw ApiError.unauthorized('Invalid credentials');
  }

  const user = result.rows[0];

  if (!user.is_active) {
    throw ApiError.forbidden('Account is deactivated');
  }

  const valid = await bcrypt.compare(password, user.password);
  if (!valid) {
    throw ApiError.unauthorized('Invalid credentials');
  }

  // Avant login() ce contrôle n'existait qu'au niveau de authenticate.js :
  // la connexion réussissait (token émis) puis le tout premier appel
  // authentifié suivant échouait en 403. Corrigé ici pour ne jamais émettre
  // de token/cookie pour un compte dont le tenant est suspendu.
  //
  // Message EXACT identique à authenticate.js ('Compte suspendu') : c'est le
  // contrat de détection utilisé par le frontend (lib/api.ts) pour déclencher
  // l'écran de suspension dédié — ne jamais faire diverger ce texte entre les
  // deux emplacements.
  if (user.tenant_id && user.tenant_statut === 'suspendu') {
    throw ApiError.forbidden('Compte suspendu');
  }

  // Mot de passe correct mais 2FA active : aucune session n'est ouverte tant
  // que le code n'a pas été validé via loginWithMfa().
  if (user.mfa_enabled) {
    return { mfaRequired: true, mfaToken: mfaService.signMfaToken(user.id), userId: user.id };
  }

  return completeLogin(user);
}

/** Seconde étape de connexion : vérifie le code TOTP / de secours puis ouvre la session. */
export async function loginWithMfa(mfaToken, code) {
  const userId = mfaService.readMfaToken(mfaToken);
  const user = await loadLoginUser('u.id = $1', userId);
  if (!user) throw ApiError.unauthorized('Étape de vérification expirée, reconnectez-vous');

  // Recontrôlé : le compte a pu être désactivé ou suspendu entre les deux étapes.
  if (!user.is_active) throw ApiError.forbidden('Account is deactivated');
  if (user.tenant_id && user.tenant_statut === 'suspendu') throw ApiError.forbidden('Compte suspendu');

  const { method } = await mfaService.verifySecondFactor(user.id, code);
  const result = await completeLogin(user);
  return { ...result, method };
}

async function loadLoginUser(whereClause, value) {
  const { rows } = await query(
    `SELECT u.*, t.statut AS tenant_statut, t.modules_actifs
     FROM users u
     LEFT JOIN tenants t ON t.id = u.tenant_id
     WHERE ${whereClause}`,
    [value],
  );
  return rows[0] || null;
}

async function completeLogin(user) {
  // Non bloquant : un souci sur cette colonne (purement informative, affichée
  // dans le portail super-admin) ne doit jamais empêcher la connexion.
  try {
    await query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [user.id]);
  } catch (err) {
    console.error('[Auth] Échec mise à jour last_login_at :', err.message);
  }

  const permResult = await query(
    'SELECT permission FROM user_permissions WHERE user_id = $1',
    [user.id],
  );

  const token = generateToken(user.id, user.role);
  const safeUser = sanitizeLoginUser(user);
  safeUser.permissions = permResult.rows.map(r => r.permission);
  return { user: safeUser, token };
}

// Liste blanche : `user` vient d'un `SELECT u.*`, toute nouvelle colonne
// sensible (secret 2FA, hash de jeton de reset…) fuirait sinon dans la réponse.
const LOGIN_USER_FIELDS = [...USER_FIELDS.split(', '), 'tenant_id', 'modules_actifs'];

function sanitizeLoginUser(user) {
  return Object.fromEntries(LOGIN_USER_FIELDS.map((f) => [f, user[f]]));
}

// ---------------------------------------------------------------------------
// Authenticated user
// ---------------------------------------------------------------------------

export async function getProfile(userId) {
  // LEFT JOIN tenants pour exposer modules_actifs (filtrage de menu côté
  // frontend) — NULL pour un super_admin (tenant_id NULL), sans incidence.
  const [userResult, permResult] = await Promise.all([
    query(
      `SELECT u.id, u.email, u.first_name, u.last_name, u.role, u.is_active,
              u.client_id, u.mfa_enabled, u.created_at, u.updated_at, t.modules_actifs
       FROM users u
       LEFT JOIN tenants t ON t.id = u.tenant_id
       WHERE u.id = $1`,
      [userId],
    ),
    query('SELECT permission FROM user_permissions WHERE user_id = $1', [userId]),
  ]);
  if (userResult.rows.length === 0) throw ApiError.notFound('User not found');
  const user = userResult.rows[0];
  user.permissions = permResult.rows.map(r => r.permission);
  return user;
}

export async function updateProfile(userId, data) {
  if (data.email !== undefined) {
    data.email = normaliserEmail(data.email);
    if (!data.email) throw ApiError.badRequest('L\'adresse email est obligatoire');
    await assertEmailDisponible(data.email, userId);
  }

  const sets = [];
  const vals = [];
  let i = 1;

  if (data.first_name !== undefined) { sets.push(`first_name = $${i++}`); vals.push(data.first_name); }
  if (data.last_name !== undefined)  { sets.push(`last_name = $${i++}`);  vals.push(data.last_name); }
  if (data.email !== undefined)      { sets.push(`email = $${i++}`);      vals.push(data.email); }

  if (sets.length === 0) throw ApiError.badRequest('No fields to update');

  sets.push('updated_at = NOW()');
  vals.push(userId);

  const result = await query(
    `UPDATE users SET ${sets.join(', ')} WHERE id = $${i} RETURNING ${USER_FIELDS}`,
    vals,
  ).catch((err) => { throw conflitEmail(err); });

  return result.rows[0];
}

export async function changePassword(userId, oldPassword, newPassword) {
  const result = await query('SELECT password FROM users WHERE id = $1', [userId]);
  if (result.rows.length === 0) throw ApiError.notFound('User not found');

  const valid = await bcrypt.compare(oldPassword, result.rows[0].password);
  // 400 et non 401 : côté front, un 401 sur une route authentifiée signifie
  // « session expirée » et déconnecte l'utilisateur.
  if (!valid) throw ApiError.badRequest('Mot de passe actuel incorrect');

  const hashed = await bcrypt.hash(newPassword, SALT_ROUNDS);
  await query('UPDATE users SET password = $1, updated_at = NOW() WHERE id = $2', [hashed, userId]);
}

// ---------------------------------------------------------------------------
// Admin — user management
// ---------------------------------------------------------------------------

export async function createUser({ email, password, first_name, last_name, role = 'user', tenant_id, client_id = null }) {
  const emailNorm = normaliserEmail(email);
  if (!emailNorm) throw ApiError.badRequest('L\'adresse email est obligatoire');
  await assertEmailDisponible(emailNorm);

  if (role !== 'super_admin' && !tenant_id) {
    throw ApiError.badRequest('tenant_id est requis pour créer un utilisateur non super_admin');
  }

  if (role === 'client' && !client_id) {
    throw ApiError.badRequest('client_id est requis pour créer un compte client');
  }
  if (role !== 'client' && client_id) {
    throw ApiError.badRequest('client_id ne peut être défini que pour le rôle client');
  }

  const hashed = await bcrypt.hash(password, SALT_ROUNDS);

  const result = await query(
    `INSERT INTO users (email, password, first_name, last_name, role, tenant_id, client_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING ${USER_FIELDS}`,
    [emailNorm, hashed, first_name, last_name, role, tenant_id ?? null, client_id],
  ).catch((err) => { throw conflitEmail(err); });

  const newUser = result.rows[0];

  const DEFAULT_PERMISSIONS = {
    admin_technique: [
      'tickets_read', 'tickets_write', 'tickets_admin', 'techniciens_manage',
      'clients_read', 'parc_read',
    ],
    technicien: [
      'tickets_read', 'tickets_write',
      'clients_read',
    ],
  };

  const defaultPerms = DEFAULT_PERMISSIONS[role];
  if (defaultPerms && defaultPerms.length > 0) {
    const placeholders = defaultPerms.map((_, idx) => `($1, $${idx + 2})`).join(', ');
    await query(
      `INSERT INTO user_permissions (user_id, permission) VALUES ${placeholders} ON CONFLICT DO NOTHING`,
      [newUser.id, ...defaultPerms],
    );
  }

  return newUser;
}

export async function getAllUsers(page = 1, limit = 20, roleFilter = null) {
  const offset = (page - 1) * limit;

  const params = [limit, offset];
  // Les comptes espace client ne sont pas des utilisateurs du CRM : ils ne
  // remontent que si on les demande explicitement (?role=client).
  let whereClause = `WHERE u.role <> 'client'`;
  let countWhereClause = `WHERE u.role <> 'client'`;

  if (roleFilter) {
    whereClause = 'WHERE u.role = $3';
    countWhereClause = 'WHERE u.role = $1';
    params.push(roleFilter);
  }

  const usersRes = await query(
    `SELECT ${USER_FIELDS.split(', ').map(f => `u.${f}`).join(', ')}, c.raison_sociale AS client_raison_sociale,
            u.must_change_password, u.temp_password_expires_at
     FROM users u
     LEFT JOIN clients c ON c.id = u.client_id
     ${whereClause}
     ORDER BY u.created_at DESC LIMIT $1 OFFSET $2`,
    params,
  );
  const countRes = await query(
    `SELECT COUNT(*)::int AS total FROM users u ${countWhereClause}`,
    roleFilter ? [roleFilter] : [],
  );

  return {
    users: usersRes.rows,
    pagination: {
      page,
      limit,
      total: countRes.rows[0].total,
      totalPages: Math.ceil(countRes.rows[0].total / limit),
    },
  };
}

export async function getUserById(id) {
  const result = await query(`SELECT ${USER_FIELDS} FROM users WHERE id = $1`, [id]);
  if (result.rows.length === 0) throw ApiError.notFound('User not found');
  return result.rows[0];
}

export async function updateUser(id, data) {
  if (data.email !== undefined) {
    data.email = normaliserEmail(data.email);
    if (!data.email) throw ApiError.badRequest('L\'adresse email est obligatoire');
    await assertEmailDisponible(data.email, id);
  }

  const sets = [];
  const vals = [];
  let i = 1;

  if (data.first_name !== undefined) { sets.push(`first_name = $${i++}`); vals.push(data.first_name); }
  if (data.last_name !== undefined)  { sets.push(`last_name = $${i++}`);  vals.push(data.last_name); }
  if (data.email !== undefined)      { sets.push(`email = $${i++}`);      vals.push(data.email); }
  if (data.role !== undefined)       { sets.push(`role = $${i++}`);       vals.push(data.role); }
  if (data.is_active !== undefined)  { sets.push(`is_active = $${i++}`);  vals.push(data.is_active); }
  if (data.password !== undefined && data.password.trim().length >= 8) {
    const hashed = await bcrypt.hash(data.password, SALT_ROUNDS);
    sets.push(`password = $${i++}`);
    vals.push(hashed);
  }

  if (sets.length === 0) throw ApiError.badRequest('No fields to update');

  sets.push('updated_at = NOW()');
  vals.push(id);

  const result = await query(
    `UPDATE users SET ${sets.join(', ')} WHERE id = $${i} RETURNING ${USER_FIELDS}`,
    vals,
  ).catch((err) => { throw conflitEmail(err); });

  if (result.rows.length === 0) throw ApiError.notFound('User not found');
  return result.rows[0];
}

export async function generateResetToken(userId) {
  const userRes = await query('SELECT id, email, first_name, last_name FROM users WHERE id = $1', [userId]);
  if (userRes.rows.length === 0) throw ApiError.notFound('User not found');

  const token = jwt.sign({ userId, purpose: 'reset' }, process.env.JWT_SECRET, { expiresIn: '24h' });
  return { user: userRes.rows[0], token };
}

export async function deleteUser(id) {
  const result = await query(
    'DELETE FROM users WHERE id = $1 RETURNING id, email, first_name, last_name, role',
    [id],
  );
  if (result.rows.length === 0) throw ApiError.notFound('User not found');
  return result.rows[0];
}

/**
 * Identité minimale portée par un token, pour journaliser une déconnexion sans
 * exiger un token encore valide. Renvoie null dès que le token est absent,
 * illisible ou orphelin.
 */
export async function getIdentiteDepuisToken(token) {
  if (!token) return null;
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET, { ignoreExpiration: true });
  } catch {
    return null;
  }
  if (!payload?.userId) return null;

  const { rows } = await query(
    'SELECT id, tenant_id, first_name, last_name FROM users WHERE id = $1',
    [payload.userId],
  );
  return rows[0] || null;
}

/** Identité portée par le jeton intermédiaire de 2FA, pour journaliser un code refusé. */
export async function getIdentiteDepuisMfaToken(mfaToken) {
  const userId = mfaService.readMfaToken(mfaToken);
  const { rows } = await query(
    'SELECT id, tenant_id, first_name, last_name FROM users WHERE id = $1',
    [userId],
  );
  return rows[0] || null;
}

/**
 * Identité minimale rattachée à un email, pour journaliser une tentative de
 * connexion échouée. Renvoie null si l'email est inconnu : activity_logs.tenant_id
 * est NOT NULL, une tentative sur un compte inexistant ne peut donc être
 * rattachée à aucun tenant et n'est pas stockable.
 */
export async function getIdentiteParEmail(email) {
  if (!email) return null;
  const { rows } = await query(
    'SELECT id, tenant_id, first_name, last_name FROM users WHERE email = $1',
    [String(email).toLowerCase()],
  );
  return rows[0] || null;
}
