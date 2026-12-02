'use client';

import { useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import SuspendedScreen from '@/components/SuspendedScreen';

// ── Portail super-admin ──────────────────────────────────────────────────
//
// Layout volontairement séparé de (dashboard) : ce dernier est structuré
// pour un tenant (sidebar métier, useSociete(), permissions liées à un
// tenant). Un super_admin (tenant_id NULL) a besoin de son propre espace,
// cross-tenant, sans aucune de ces dépendances.
//
// Palette délibérément différente (slate/ambre plutôt que la couleur de la
// société courante) pour qu'on identifie IMMÉDIATEMENT qu'on est dans le
// portail plateforme, et pas dans l'espace d'un client.
//
// 2e garde de rôle (la 1ère est dans (dashboard)/layout.tsx qui redirige un
// super_admin vers /super-admin) : défense en profondeur — un non
// super_admin qui arriverait ici par un autre chemin est aussi bloqué.

const NAV_ITEMS = [
  {
    href: '/super-admin/tenants',
    label: 'Tenants',
    icon: (
      <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 21h19.5m-18-18v18m10.5-18v18m6-13.5V21M6.75 6.75h.75m-.75 3h.75m-.75 3h.75m3-6h.75m-.75 3h.75m-.75 3h.75M6 21v-3.375c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21" />
      </svg>
    ),
  },
  {
    href: '/super-admin/administrateurs',
    label: 'Administrateurs',
    icon: (
      <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z" />
      </svg>
    ),
  },
  {
    href: '/super-admin/email',
    label: 'Email (SMTP)',
    icon: (
      <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 0 1-2.25 2.25h-15a2.25 2.25 0 0 1-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0 0 19.5 4.5h-15a2.25 2.25 0 0 0-2.25 2.25m19.5 0v.243a2.25 2.25 0 0 1-1.07 1.916l-7.5 4.615a2.25 2.25 0 0 1-2.36 0L3.32 8.91a2.25 2.25 0 0 1-1.07-1.916V6.75" />
      </svg>
    ),
  },
];

const COMPTE_ITEMS = [
  {
    href: '/super-admin/parametres',
    label: 'Paramètres',
    icon: (
      <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
      </svg>
    ),
  },
];

function SuperAdminLayoutInner({ children }: { children: React.ReactNode }) {
  const { user, isLoading, logout, tenantSuspended } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (isLoading) return;
    if (!user) {
      // Cas théorique pour un super_admin (tenant_id NULL, jamais concerné
      // par une suspension de tenant), mais on garde la même défense en
      // profondeur que le layout (dashboard) : pas de redirection si
      // tenantSuspended, pour laisser le rendu afficher l'écran dédié.
      if (!tenantSuspended) router.replace('/login');
      return;
    }
    if (user.role !== 'super_admin') { router.replace('/dashboard'); return; }
  }, [user, isLoading, router, tenantSuspended]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950">
        <div className="flex flex-col items-center gap-5">
          <div className="relative">
            <div className="h-12 w-12 rounded-full border-[3px] border-amber-500/20" />
            <div className="absolute inset-0 h-12 w-12 rounded-full border-[3px] border-transparent border-t-amber-400 animate-spin" />
          </div>
          <p className="text-amber-200/70 text-sm font-medium tracking-wide">Chargement...</p>
        </div>
      </div>
    );
  }

  if (tenantSuspended) return <SuspendedScreen />;

  if (!user || user.role !== 'super_admin') return null;

  const isActive = (href: string) => pathname === href || pathname.startsWith(href + '/');

  return (
    <div className="min-h-screen bg-[#f8fafc] flex">
      {/* Sidebar */}
      <aside className="fixed top-0 left-0 h-screen z-50 flex w-[240px] flex-col bg-slate-950">
        {/* Logo / bandeau */}
        <div className="flex items-center h-16 border-b border-white/10 shrink-0 px-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 flex items-center justify-center shrink-0">
              <svg className="w-4.5 h-4.5 text-amber-400" fill="none" viewBox="0 0 24 24" strokeWidth={2.2} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-bold text-white tracking-tight leading-tight">OptimaCRM</p>
              <p className="text-[10px] font-semibold text-amber-400 uppercase tracking-wider leading-tight">Super Admin</p>
            </div>
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto px-3 py-4">
          {[
            { titre: 'Plateforme', items: NAV_ITEMS },
            { titre: 'Mon compte', items: COMPTE_ITEMS },
          ].map((groupe, i) => (
            <div key={groupe.titre} className={i > 0 ? 'mt-6' : ''}>
              <p className="px-2 mb-3 text-[10px] uppercase tracking-[0.12em] font-semibold text-white/30">{groupe.titre}</p>
              <div className="space-y-0.5">
                {groupe.items.map((item) => {
                  const active = isActive(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`group relative flex items-center gap-3 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-all duration-200 ${
                        active ? 'bg-white/10 text-white' : 'text-white/60 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      {active && (
                        <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-r-full bg-amber-400" />
                      )}
                      <span className={`shrink-0 transition-colors duration-200 ${active ? 'text-amber-400' : 'text-white/40 group-hover:text-white/70'}`}>
                        {item.icon}
                      </span>
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* User card */}
        <div className="shrink-0 border-t border-white/10 p-3">
          <div className="rounded-lg p-2.5">
            <Link href="/super-admin/parametres" className="flex items-center gap-3 rounded-md -m-1 p-1 hover:bg-white/5 transition-colors">
              <div className="relative shrink-0">
                <div className="h-8 w-8 rounded-lg bg-amber-500/20 flex items-center justify-center text-amber-400 text-[11px] font-bold ring-2 ring-white/5">
                  {user.first_name[0]}{user.last_name[0]}
                </div>
                {!user.mfa_enabled && (
                  <span title="Double authentification non activée" className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-slate-950" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-semibold text-white truncate">{user.first_name} {user.last_name}</p>
                <p className="text-[11px] text-white/40 truncate">{user.email}</p>
              </div>
            </Link>
            <button
              onClick={() => { logout(); router.push('/login'); }}
              className="mt-2.5 w-full flex items-center justify-center gap-2 rounded-md bg-white/5 hover:bg-white/10 px-3 py-1.5 text-[11px] font-medium text-white/60 hover:text-white transition-all duration-200 cursor-pointer"
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0 0 13.5 3h-6a2.25 2.25 0 0 0-2.25 2.25v13.5A2.25 2.25 0 0 0 7.5 21h6a2.25 2.25 0 0 0 2.25-2.25V15m3 0 3-3m0 0-3-3m3 3H9" />
              </svg>
              Déconnexion
            </button>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex-1 flex flex-col ml-[240px]">
        <header className="sticky top-0 z-30 bg-white border-b border-gray-100">
          <div className="flex items-center justify-between h-16 px-6">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700 ring-1 ring-inset ring-amber-600/20">
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z" />
              </svg>
              Portail plateforme — accès cross-tenant
            </span>
            <span className="text-sm text-gray-400">Connecté en tant que <span className="font-medium text-gray-700">{user.first_name} {user.last_name}</span></span>
          </div>
        </header>

        <main className="flex-1 p-6">
          {children}
        </main>
      </div>
    </div>
  );
}

export default function SuperAdminLayout({ children }: { children: React.ReactNode }) {
  return <SuperAdminLayoutInner>{children}</SuperAdminLayoutInner>;
}
