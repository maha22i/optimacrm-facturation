// ---------------------------------------------------------------------------
// Adresses du portail client.
//
// CLIENT_PORTAL_URL           Adresse historique, commune à tous les tenants
//                             (ex. https://clientgroupinnov.optimacrm.fr).
// CLIENT_PORTAL_URL_TEMPLATE  Adresse propre à chaque tenant, {slug} étant
//                             remplacé par le slug du tenant
//                             (ex. https://{slug}.client.optimacrm.fr).
//                             Facultative : tant qu'elle n'est pas définie, les
//                             emails pointent vers CLIENT_PORTAL_URL. Origine
//                             seule (schéma + hôte + port), sans chemin.
// ---------------------------------------------------------------------------

const SLUG_PATTERN = '[a-z0-9]+(?:-[a-z0-9]+)*';
const SLUG_PLACEHOLDER = '{slug}';

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function defaultPortalUrl() {
  return process.env.CLIENT_PORTAL_URL || 'http://localhost:3002';
}

function portalUrlTemplate() {
  const template = process.env.CLIENT_PORTAL_URL_TEMPLATE?.trim().replace(/\/+$/, '');
  return template?.includes(SLUG_PLACEHOLDER) ? template : null;
}

/** Adresse du portail d'un tenant (adresse commune à défaut de template ou de slug). */
export function portalUrlForSlug(slug) {
  const template = portalUrlTemplate();
  return template && slug ? template.replaceAll(SLUG_PLACEHOLDER, slug) : defaultPortalUrl();
}

let originPatterns = null;

function buildOriginPatterns() {
  const patterns = [];

  const template = portalUrlTemplate();
  if (template) {
    const source = escapeRegExp(template).replaceAll(escapeRegExp(SLUG_PLACEHOLDER), SLUG_PATTERN);
    patterns.push(new RegExp(`^${source}$`));
  }

  // En développement, le portail tourne sur localhost : ses sous-domaines
  // (gropinov.localhost:3002) sont résolus nativement par le navigateur.
  try {
    const url = new URL(defaultPortalUrl());
    if (url.hostname === 'localhost') {
      const port = url.port ? `:${url.port}` : '';
      patterns.push(new RegExp(`^${escapeRegExp(url.protocol)}//${SLUG_PATTERN}\\.localhost${escapeRegExp(port)}$`));
    }
  } catch { /* CLIENT_PORTAL_URL invalide : aucune origine supplémentaire */ }

  return patterns;
}

/** Vrai si `origin` est l'adresse du portail d'un tenant (CORS). */
export function isTenantPortalOrigin(origin) {
  originPatterns ??= buildOriginPatterns();
  return originPatterns.some((re) => re.test(origin));
}
