/**
 * Résolution du tenant d'après l'adresse du portail, côté serveur uniquement.
 *
 *   gropinov.client.optimacrm.fr  → gropinov   (PORTAL_BASE_DOMAINS)
 *   gropinov.localhost:3002       → gropinov   (développement)
 *   clientgroupinnov.optimacrm.fr → groupe-innov (PORTAL_HOST_ALIASES)
 *
 * Purement cosmétique : l'adresse ne donne accès à rien, l'isolation des
 * données repose sur la session (JWT) et le RLS côté backend.
 *
 * PORTAL_BASE_DOMAINS  Domaines dont le premier sous-domaine est le slug du
 *                      tenant, séparés par des virgules (défaut : localhost).
 * PORTAL_HOST_ALIASES  Adresses historiques rattachées à un tenant, au format
 *                      hote=slug, séparées par des virgules.
 */

// Même format que les slugs acceptés à la création d'un tenant (backend).
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function normalizeSlug(value: string | undefined): string | null {
  const slug = value?.trim().toLowerCase();
  return slug && slug.length <= 100 && SLUG_RE.test(slug) ? slug : null;
}

function parseList(value: string | undefined): string[] {
  return (value ?? '').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
}

export function tenantSlugFromHost(rawHost: string | null): string | null {
  // X-Forwarded-Host peut contenir une liste (proxys successifs) : le premier
  // élément est l'hôte demandé par le navigateur.
  const host = rawHost?.split(',')[0].trim().toLowerCase().replace(/:\d+$/, '');
  if (!host) return null;

  for (const alias of parseList(process.env.PORTAL_HOST_ALIASES)) {
    const [aliasHost, slug] = alias.split('=');
    if (aliasHost?.trim() === host) return normalizeSlug(slug);
  }

  for (const base of parseList(process.env.PORTAL_BASE_DOMAINS || 'localhost')) {
    if (host.endsWith(`.${base}`)) return normalizeSlug(host.slice(0, -(base.length + 1)));
  }

  return null;
}
