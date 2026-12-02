import type { ReactNode } from 'react';
import { headers } from 'next/headers';
import AuthShell from '@/components/AuthShell';
import { tenantSlugFromHost } from '@/lib/tenant';

/**
 * Le tenant est déduit de l'adresse du portail côté serveur : la page sait
 * dès le premier rendu qu'elle doit attendre les couleurs du tenant, sans
 * afficher d'abord l'identité OptimaCRM.
 */
export default async function AuthLayout({ children }: { children: ReactNode }) {
  const headerStore = await headers();
  const slug = tenantSlugFromHost(headerStore.get('x-forwarded-host') ?? headerStore.get('host'));

  return <AuthShell slug={slug}>{children}</AuthShell>;
}
