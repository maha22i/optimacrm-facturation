'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import type { ApiResponse, TenantDetail } from '@/lib/types';
import { Card, CardHeader, MODULES_CONFIG, extractErrorMessage, isModuleActive } from '../../../_components/shared';

export default function ModulesTab({
  tenant, onUpdated,
}: {
  tenant: TenantDetail;
  onUpdated: (patch: Partial<TenantDetail>) => void;
}) {
  // Clé du toggle en cours de sauvegarde (un seul à la fois) et message
  // d'erreur par module (ex. 409 du garde-fou tickets).
  const [moduleSaving, setModuleSaving] = useState<string | null>(null);
  const [moduleErrors, setModuleErrors] = useState<Record<string, string>>({});

  async function handleToggleModule(key: string) {
    if (moduleSaving) return;
    const nextValue = !isModuleActive(tenant.modules_actifs, key);

    setModuleSaving(key);
    setModuleErrors((prev) => ({ ...prev, [key]: '' }));
    try {
      const res = await api.put<ApiResponse<TenantDetail>>(`/super-admin/tenants/${tenant.id}/modules`, { [key]: nextValue });
      onUpdated(res.data);
    } catch (err: unknown) {
      // Le toggle n'est jamais basculé de manière optimiste : son état visuel
      // dérive de `tenant.modules_actifs`, inchangé en cas d'erreur (ex. 409
      // du garde-fou tickets), donc l'UI retombe sur l'état précédent.
      setModuleErrors((prev) => ({ ...prev, [key]: extractErrorMessage(err, 'Une erreur est survenue') }));
    } finally {
      setModuleSaving(null);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Modules"
        description="Modules optionnels activables ou désactivables pour ce tenant. Devis, Email et Dashboard sont toujours actifs."
      />
      <div className="px-6">
        {MODULES_CONFIG.map((m) => {
          const active = isModuleActive(tenant.modules_actifs, m.key);
          const saving = moduleSaving === m.key;
          const error = moduleErrors[m.key];
          return (
            <div key={m.key} className="flex items-start justify-between gap-4 py-4 border-b border-gray-100 last:border-b-0">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-900">{m.label}</p>
                <p className="text-xs text-gray-500 mt-0.5">{m.description}</p>
                {error && (
                  <div className="mt-2 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                    {error}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2.5 shrink-0 pt-0.5">
                {saving && (
                  <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" />
                )}
                <button
                  type="button"
                  role="switch"
                  aria-checked={active}
                  aria-label={m.label}
                  disabled={saving}
                  onClick={() => handleToggleModule(m.key)}
                  className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                    active ? 'bg-slate-900' : 'bg-gray-300'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-lg transition ${
                      active ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
