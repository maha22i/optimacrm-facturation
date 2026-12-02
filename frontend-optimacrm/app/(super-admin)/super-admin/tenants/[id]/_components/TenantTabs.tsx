export type TenantTab = 'apercu' | 'equipe' | 'espace-client' | 'modules' | 'journal' | 'parametres';

export const TENANT_TABS: TenantTab[] = ['apercu', 'equipe', 'espace-client', 'modules', 'journal', 'parametres'];

const LABELS: Record<TenantTab, string> = {
  apercu: 'Vue d\u2019ensemble',
  equipe: 'Équipe',
  'espace-client': 'Espace client',
  modules: 'Modules',
  journal: 'Journal',
  parametres: 'Paramètres',
};

export default function TenantTabs({
  active, onChange, counts,
}: {
  active: TenantTab;
  onChange: (tab: TenantTab) => void;
  counts: Partial<Record<TenantTab, string | number>>;
}) {
  return (
    <div className="sticky top-16 z-20 -mx-6 mb-6 border-b border-gray-200 bg-[#f8fafc]/95 px-6 backdrop-blur">
      <nav className="flex gap-6 overflow-x-auto" aria-label="Sections du tenant">
        {TENANT_TABS.map((tab) => {
          const isActive = tab === active;
          const count = counts[tab];
          return (
            <button
              key={tab}
              type="button"
              onClick={() => onChange(tab)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex shrink-0 items-center gap-2 py-3.5 text-sm font-medium transition-colors cursor-pointer ${
                isActive ? 'text-slate-900' : 'text-gray-500 hover:text-gray-800'
              }`}
            >
              {LABELS[tab]}
              {count !== undefined && (
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  isActive ? 'bg-slate-900 text-white' : 'bg-gray-200 text-gray-600'
                }`}>
                  {count}
                </span>
              )}
              {isActive && <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-amber-500" />}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
