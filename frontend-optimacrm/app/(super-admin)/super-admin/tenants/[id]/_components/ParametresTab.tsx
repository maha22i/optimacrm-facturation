'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import type { ApiResponse, TenantDetail } from '@/lib/types';
import { Alert, Card, CardHeader, INPUT_CLASS, Spinner, extractErrorMessage } from '../../../_components/shared';

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export default function ParametresTab({
  tenant, onUpdated,
}: {
  tenant: TenantDetail;
  onUpdated: (patch: Partial<TenantDetail>) => void;
}) {
  const [editNom, setEditNom] = useState(tenant.nom);
  const [editSlug, setEditSlug] = useState(tenant.slug);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const slugModifie = editSlug !== tenant.slug;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      const res = await api.put<ApiResponse<TenantDetail>>(`/super-admin/tenants/${tenant.id}`, {
        nom: editNom,
        slug: editSlug,
      });
      onUpdated(res.data);
      setSaved(true);
    } catch (err: unknown) {
      setError(extractErrorMessage(err, 'Une erreur est survenue'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="max-w-2xl">
      <CardHeader title="Informations du tenant" description="Nom affiché dans le super-admin et identifiant utilisé dans l’adresse du portail client." />
      <form onSubmit={handleSave} className="space-y-4 p-6">
        {error && <Alert tone="error">{error}</Alert>}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Nom</label>
          <input
            type="text"
            required
            minLength={2}
            maxLength={255}
            value={editNom}
            onChange={(e) => setEditNom(e.target.value)}
            className={INPUT_CLASS}
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Slug</label>
          <input
            type="text"
            required
            minLength={2}
            maxLength={100}
            value={editSlug}
            onChange={(e) => setEditSlug(slugify(e.target.value))}
            className={`${INPUT_CLASS} font-mono`}
          />
          {slugModifie && (
            <p className="mt-1.5 text-xs text-amber-700">
              Changer le slug change l&apos;adresse du portail client de ce tenant : l&apos;ancienne
              adresse n&apos;affichera plus ses couleurs. Pensez à prévenir ses clients.
            </p>
          )}
        </div>
        <div className="flex items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {saving && <Spinner />}
            Enregistrer
          </button>
          {saved && (
            <span className="inline-flex items-center gap-1.5 text-sm text-green-600 font-medium">
              <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
              </svg>
              Enregistré
            </span>
          )}
        </div>
      </form>
    </Card>
  );
}
