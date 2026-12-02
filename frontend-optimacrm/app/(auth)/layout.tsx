export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex">
      {/* Left panel - Dark premium branding */}
      <div className="hidden lg:flex lg:w-[52%] auth-gradient-bg relative overflow-hidden items-center justify-center p-16">
        {/* Orbes décoratives */}
        <div className="auth-orb w-96 h-96 bg-blue-500/20 -top-20 -left-20" />
        <div className="auth-orb w-72 h-72 bg-indigo-500/15 bottom-20 right-10" style={{ animationDelay: '2s' }} />
        <div className="auth-orb w-56 h-56 bg-cyan-500/10 top-1/3 right-1/4" style={{ animationDelay: '4s' }} />

        {/* Grille subtile */}
        <div
          className="absolute inset-0 opacity-[0.03]"
          style={{
            backgroundImage: 'linear-gradient(rgba(255,255,255,0.1) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.1) 1px, transparent 1px)',
            backgroundSize: '60px 60px',
          }}
        />

        <div className="relative z-10 max-w-lg auth-slide-right">
          {/* Logo */}
          <div className="mb-10">
            <img
              src="/logo-optimacrm-light.png"
              alt="OptimaCRM"
              className="h-10 w-auto"
              width={192}
              height={40}
            />
          </div>

          {/* Titre principal */}
          <h1 className="text-4xl xl:text-5xl font-bold text-white leading-tight mb-5">
            Gérez votre activité{' '}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-300 to-cyan-300">
              en toute simplicité
            </span>
          </h1>
          <p className="text-lg text-slate-400 leading-relaxed mb-12">
            La plateforme tout-en-un pour la facturation, la gestion clients et le pilotage de votre entreprise.
          </p>

          {/* Feature cards */}
          <div className="space-y-4">
            {[
              {
                icon: (
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
                  </svg>
                ),
                title: 'Facturation intelligente',
                desc: 'Devis et factures en quelques clics',
              },
              {
                icon: (
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
                  </svg>
                ),
                title: 'Gestion clients avancée',
                desc: 'CRM complet et suivi personnalisé',
              },
              {
                icon: (
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
                  </svg>
                ),
                title: 'Tableaux de bord',
                desc: 'Analyses et KPIs en temps réel',
              },
            ].map((feature) => (
              <div key={feature.title} className="auth-glass rounded-xl p-4 flex items-start gap-4 group hover:bg-white/[0.08] transition-colors duration-300">
                <div className="w-10 h-10 rounded-lg bg-blue-500/15 flex items-center justify-center text-blue-300 shrink-0 group-hover:bg-blue-500/25 transition-colors duration-300">
                  {feature.icon}
                </div>
                <div>
                  <h3 className="text-white font-semibold text-sm">{feature.title}</h3>
                  <p className="text-slate-400 text-sm mt-0.5">{feature.desc}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Trust badge */}
          <div className="mt-12 flex items-center gap-3 text-slate-500 text-xs">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
            </svg>
            <span>Données sécurisées et chiffrées — Hébergement en France</span>
          </div>
        </div>
      </div>

      {/* Right panel - Form */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-slate-50 p-6 sm:p-10 xl:p-14">
        {/* Soft ambient background */}
        <div className="pointer-events-none absolute -left-20 top-[-120px] h-72 w-72 rounded-full bg-blue-200/40 blur-3xl" />
        <div className="pointer-events-none absolute -right-16 bottom-[-100px] h-72 w-72 rounded-full bg-indigo-200/40 blur-3xl" />

        {/* Subtle pattern */}
        <div
          className="absolute inset-0 opacity-[0.03]"
          style={{
            backgroundImage: 'radial-gradient(circle at 1px 1px, #94a3b8 1px, transparent 0)',
            backgroundSize: '30px 30px',
          }}
        />

        <div className="relative z-10 w-full max-w-[500px]">
          {/* Logo mobile */}
          <div className="mb-8 flex justify-center lg:hidden">
            <img
              src="/logo-optimacrm.png"
              alt="OptimaCRM"
              className="h-9 w-auto"
              width={172}
              height={36}
            />
          </div>

          <div className="rounded-3xl border border-slate-200/70 bg-white/95 p-6 shadow-[0_25px_70px_-35px_rgba(15,23,42,0.45)] backdrop-blur-sm sm:p-8">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-blue-100 bg-blue-50 px-3 py-1 text-xs font-medium text-blue-700">
              <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
              Espace sécurisé
            </div>

            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
