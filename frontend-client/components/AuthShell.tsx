'use client';

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { api, resolveAssetUrl } from '@/lib/api';
import type { ApiResponse, Branding } from '@/lib/types';
import { computeAuthVars } from '@/lib/color';

const FEATURES = [
  { label: 'Factures & paiements', desc: 'Consultez et téléchargez en un clic' },
  { label: 'Suivi des tickets', desc: 'Restez informé en temps réel' },
  { label: 'Parc machines', desc: 'Visibilité complète sur vos équipements' },
];

// Au-delà, la page s'affiche avec le design par défaut plutôt que de rester
// masquée : la connexion ne doit jamais dépendre du branding.
const BRANDING_TIMEOUT_MS = 2000;

// Valeur par défaut de societe_config.couleur_principale (colonne NOT NULL) :
// seule, elle signifie que la société n'a pas encore défini son identité.
const DEFAULT_SOCIETE_COLOR = '#1e40af';

// Conservé entre deux montages (retour sur /login après une déconnexion) pour
// ne pas masquer la page une seconde fois le temps du même appel.
const brandingCache = new Map<string, Branding>();

function hasIdentity(branding: Branding | null | undefined): branding is Branding {
  if (!branding) return false;
  const customColor = !!branding.couleur_principale && branding.couleur_principale.toLowerCase() !== DEFAULT_SOCIETE_COLOR;
  return !!(branding.logo_url || branding.raison_sociale || customColor);
}

/**
 * Coquille commune à toutes les pages d'authentification (login, mot de
 * passe oublié, réinitialisation) : panneau de marque à gauche, carte de
 * contenu à droite. Chaque page ne fournit que le contenu de la carte.
 *
 * Aux couleurs du tenant désigné par `slug` quand il est connu, sinon
 * identique au design OptimaCRM d'origine.
 */
export default function AuthShell({ slug, children }: { slug: string | null; children: ReactNode }) {
  const [branding, setBranding] = useState<Branding | null>(() => (slug ? brandingCache.get(slug) ?? null : null));
  const [ready, setReady] = useState(() => !slug || brandingCache.has(slug));
  const [failedLogo, setFailedLogo] = useState<string | null>(null);

  useEffect(() => {
    if (!slug || brandingCache.has(slug)) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) setReady(true);
    }, BRANDING_TIMEOUT_MS);

    api.get<ApiResponse<Branding>>(`/public/branding/${encodeURIComponent(slug)}`)
      .then((res) => {
        if (hasIdentity(res.data)) brandingCache.set(slug, res.data);
        if (!cancelled) setBranding(res.data);
      })
      .catch(() => { /* tenant inconnu ou API indisponible : design par défaut */ })
      .finally(() => {
        clearTimeout(timer);
        if (!cancelled) setReady(true);
      });

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [slug]);

  const brand = hasIdentity(branding) ? branding : null;
  const themeVars = computeAuthVars(brand?.couleur_principale);
  const brandName = brand?.raison_sociale || null;
  const displayName = brandName || 'OptimaCRM';
  const logoUrl = brand?.logo_url ? resolveAssetUrl(brand.logo_url) : null;
  const tenantLogo = logoUrl && failedLogo !== logoUrl ? logoUrl : null;

  return (
    <div
      className={`auth-theme min-h-screen grid lg:grid-cols-2 bg-white transition-opacity duration-300 ${ready ? 'opacity-100' : 'opacity-0'}`}
      style={themeVars as CSSProperties}
      aria-busy={!ready}
    >
      {/* Left panel — brand / visual */}
      <div className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-(--auth-panel) p-12 text-white">
        {/* Ambient gradient blobs — couleurs de la marque */}
        <div className="pointer-events-none absolute -top-32 -left-32 h-96 w-96 rounded-full bg-(--auth-glow-1)/40 blur-[110px]" />
        <div className="pointer-events-none absolute bottom-[-6rem] right-[-6rem] h-96 w-96 rounded-full bg-(--auth-glow-2)/30 blur-[120px]" />
        <div className="pointer-events-none absolute top-1/3 right-1/4 h-64 w-64 rounded-full bg-(--auth-glow-3)/25 blur-[100px]" />

        {/* Subtle grid overlay */}
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              'linear-gradient(to right, white 1px, transparent 1px), linear-gradient(to bottom, white 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />

        {/* Logo */}
        <div className="relative z-10">
          {tenantLogo ? (
            <span className="inline-flex rounded-2xl bg-white px-3 py-2 shadow-sm">
              <img
                src={tenantLogo}
                alt={displayName}
                className="h-9 w-auto max-w-[200px] object-contain"
                onError={() => setFailedLogo(tenantLogo)}
              />
            </span>
          ) : brandName ? (
            <p className="text-2xl font-semibold tracking-tight text-white">{brandName}</p>
          ) : (
            <img
              src="/logo-optimacrm-light.png"
              alt="OptimaCRM"
              className="h-9 w-auto"
              width={172}
              height={36}
            />
          )}
        </div>

        {/* Hero copy */}
        <div className="relative z-10 max-w-md">
          <h2 className="text-4xl font-semibold leading-tight tracking-tight text-white">
            Votre espace client,
            <br />
            <span className="bg-gradient-to-r from-(--auth-hero-from) via-(--auth-hero-via) to-(--auth-hero-to) bg-clip-text text-transparent">
              simple et centralisé.
            </span>
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-white/60">
            Suivez vos factures, contrats, tickets et votre parc machines depuis un seul endroit, en toute sécurité.
          </p>

          <div className="mt-10 grid grid-cols-1 gap-4">
            {FEATURES.map((item) => (
              <div key={item.label} className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 backdrop-blur-sm">
                <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-400/20">
                  <svg className="h-3 w-3 text-emerald-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <div>
                  <p className="text-sm font-medium text-white/90">{item.label}</p>
                  <p className="text-xs text-white/50">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <p className="relative z-10 text-xs text-white/35">© {new Date().getFullYear()} {displayName} — Tous droits réservés</p>
      </div>

      {/* Right panel — content card */}
      <div className="relative flex items-center justify-center overflow-hidden bg-gray-50/70 px-6 py-12 sm:px-10">
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-(--auth-tint-1)/80 via-white to-(--auth-tint-2)/60" />
        <div className="pointer-events-none absolute -top-24 right-[-4rem] h-72 w-72 rounded-full bg-(--auth-halo-1)/30 blur-[100px]" />
        <div className="pointer-events-none absolute -bottom-24 left-[-4rem] h-72 w-72 rounded-full bg-(--auth-halo-2)/30 blur-[100px]" />

        <div className="relative w-full max-w-sm">
          {/* Mobile logo */}
          <div className="mb-8 flex justify-center lg:hidden">
            {tenantLogo ? (
              <img
                src={tenantLogo}
                alt={displayName}
                className="h-10 w-auto max-w-[220px] object-contain"
                onError={() => setFailedLogo(tenantLogo)}
              />
            ) : brandName ? (
              <p className="text-xl font-semibold tracking-tight text-gray-900">{brandName}</p>
            ) : (
              <img
                src="/logo-optimacrm.png"
                alt="OptimaCRM"
                className="h-9 w-auto"
                width={172}
                height={36}
              />
            )}
          </div>

          <div className="relative overflow-hidden rounded-3xl border border-gray-100 bg-white/90 p-8 shadow-2xl shadow-(color:--auth-shadow-deep)/[0.08] ring-1 ring-black/[0.02] backdrop-blur-sm sm:p-9">
            <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-(--auth-focus) via-(--auth-glow-3) to-(--auth-glow-2)" />
            {children}
          </div>

          <p className="mt-6 text-center text-xs text-gray-400 lg:hidden">Portail client {displayName}</p>
        </div>
      </div>
    </div>
  );
}
