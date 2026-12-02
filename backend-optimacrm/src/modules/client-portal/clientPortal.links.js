import { query } from '../../config/database.js';
import { portalUrlForSlug } from '../../config/clientPortal.js';

// ---------------------------------------------------------------------------
// Liens vers le portail client envoyés par email (invitation, mot de passe
// oublié). Ils pointent vers l'adresse du portail du tenant (sous-domaine),
// pour que le client arrive sur une page à ses couleurs avant toute session.
//
// À appeler dans un contexte tenant (tenantMiddleware / runWithTenantContext).
// Hors contexte, ou sans CLIENT_PORTAL_URL_TEMPLATE, le lien reste l'adresse
// commune CLIENT_PORTAL_URL, comme auparavant.
// ---------------------------------------------------------------------------

export async function lienPortail(chemin, params = {}) {
  const { rows: [tenant] } = await query(
    `SELECT slug FROM tenants
     WHERE id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid`,
  );

  const qs = new URLSearchParams(params).toString();
  return `${portalUrlForSlug(tenant?.slug)}${chemin}${qs ? `?${qs}` : ''}`;
}
