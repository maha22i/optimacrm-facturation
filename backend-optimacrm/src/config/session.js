import jwt from 'jsonwebtoken';

// Le JWT de session expire après SESSION_IDLE_MINUTES sans activité : il est
// ré-émis (fenêtre glissante) à chaque requête authentifiée, sauf les appels
// marqués comme automatiques (polling) via BACKGROUND_REQUEST_HEADER — sans
// quoi un onglet laissé ouvert garderait la session vivante indéfiniment.
// SESSION_MAX_HOURS borne la durée totale depuis la connexion, activité ou non.
export const SESSION_IDLE_SECONDS = Math.max(60, Number(process.env.SESSION_IDLE_MINUTES || 30) * 60);
export const SESSION_MAX_SECONDS = Math.max(SESSION_IDLE_SECONDS, Number(process.env.SESSION_MAX_HOURS || 10) * 3600);

export const BACKGROUND_REQUEST_HEADER = 'x-background-request';

// Un cookie par application : sur un même domaine (localhost en dev, domaine
// parent en prod), CRM et espace client s'écraseraient sinon mutuellement.
export const CRM_COOKIE = 'token';
export const CLIENT_COOKIE = 'client_token';

// Pas de maxAge/expires : cookie de session, supprimé à la fermeture du navigateur.
const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
};

const nowSeconds = () => Math.floor(Date.now() / 1000);

export function signSessionToken({ userId, role, authTime = nowSeconds() }) {
  const remaining = authTime + SESSION_MAX_SECONDS - nowSeconds();
  return jwt.sign(
    { userId, role, auth_time: authTime },
    process.env.JWT_SECRET,
    { expiresIn: Math.max(1, Math.min(SESSION_IDLE_SECONDS, remaining)) },
  );
}

/** Lève une erreur si le payload n'est pas une session valide (ex. token de reset, session trop ancienne). */
export function assertSessionPayload(payload) {
  if (!payload?.userId || typeof payload.auth_time !== 'number' || payload.purpose) {
    throw Object.assign(new Error('Invalid session'), { name: 'JsonWebTokenError' });
  }
  if (nowSeconds() - payload.auth_time >= SESSION_MAX_SECONDS) {
    throw Object.assign(new Error('Session expired'), { name: 'TokenExpiredError' });
  }
}

export function setSessionCookie(res, token, name = CRM_COOKIE) {
  res.cookie(name, token, COOKIE_OPTIONS);
}

export function clearSessionCookie(res, name = CRM_COOKIE) {
  res.clearCookie(name, COOKIE_OPTIONS);
}

export function getSessionInfo(payload) {
  return {
    idle_timeout_seconds: SESSION_IDLE_SECONDS,
    absolute_expires_at: new Date((payload.auth_time + SESSION_MAX_SECONDS) * 1000).toISOString(),
  };
}
