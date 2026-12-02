'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import type { ApiResponse, TenantUser } from '@/lib/types';
import {
  ActionButton, Alert, Card, CardHeader, ICONE_CLE, INPUT_CLASS, ROLE_BADGE, ROLE_LABELS, Spinner,
  extractErrorMessage, formatDateHeure, initiales,
} from '../../../_components/shared';
import { useLienReinitialisation } from './useLienReinitialisation';

const INITIAL_ADMIN_FORM = { email: '', password: '', first_name: '', last_name: '' };

export default function EquipeTab({
  tenantId, users, onChanged,
}: {
  tenantId: string;
  users: TenantUser[];
  onChanged: () => void;
}) {
  const [adminForm, setAdminForm] = useState(INITIAL_ADMIN_FORM);
  const [adminSaving, setAdminSaving] = useState(false);
  const [adminError, setAdminError] = useState('');
  const [adminSuccess, setAdminSuccess] = useState('');
  const lienReinit = useLienReinitialisation(tenantId);

  async function handleCreateAdmin(e: React.FormEvent) {
    e.preventDefault();
    setAdminSaving(true);
    setAdminError('');
    setAdminSuccess('');
    try {
      const res = await api.post<ApiResponse<TenantUser>>(`/super-admin/tenants/${tenantId}/admin`, adminForm);
      setAdminSuccess(`Administrateur "${res.data.email}" créé avec succès.`);
      setAdminForm(INITIAL_ADMIN_FORM);
      onChanged();
    } catch (err: unknown) {
      setAdminError(extractErrorMessage(err, 'Une erreur est survenue'));
    } finally {
      setAdminSaving(false);
    }
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
      <Card className="xl:col-span-2 overflow-hidden">
        <CardHeader
          title={`Équipe du tenant (${users.length})`}
          description="Personnes qui travaillent dans le CRM de ce tenant. Les comptes de ses clients sont dans l’onglet Espace client."
        />
        {users.length === 0 ? (
          <div className="py-12 text-center text-sm text-gray-500">
            Aucun membre pour l&apos;instant. Créez l&apos;administrateur du tenant avec le formulaire.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Membre</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Rôle</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Statut</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Dernière connexion</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex items-center gap-3">
                        <div className="h-9 w-9 rounded-full bg-slate-100 flex items-center justify-center text-slate-700 text-sm font-medium">
                          {initiales(u.first_name, u.last_name)}
                        </div>
                        <div>
                          <div className="text-sm font-medium text-gray-900">{u.first_name} {u.last_name}</div>
                          <div className="text-sm text-gray-500">{u.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${ROLE_BADGE[u.role] ?? 'bg-gray-100 text-gray-700'}`}>
                        {ROLE_LABELS[u.role] || u.role}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${u.is_active ? 'text-green-700' : 'text-red-600'}`}>
                        <span className={`h-2 w-2 rounded-full ${u.is_active ? 'bg-green-500' : 'bg-red-400'}`} />
                        {u.is_active ? 'Actif' : 'Inactif'}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{formatDateHeure(u.last_login_at)}</td>
                    <td className="px-4 py-4 whitespace-nowrap text-right">
                      {u.is_active && (
                        <ActionButton title="Envoyer un lien de réinitialisation du mot de passe" onClick={() => lienReinit.demander(u, 'crm')}>
                          <path strokeLinecap="round" strokeLinejoin="round" d={ICONE_CLE} />
                        </ActionButton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Ajouter un administrateur"
          description="Les autres membres sont ensuite créés par cet administrateur, depuis le CRM du tenant."
        />
        <form onSubmit={handleCreateAdmin} className="space-y-4 p-6">
          {adminError && <Alert tone="error">{adminError}</Alert>}
          {adminSuccess && <Alert tone="success">{adminSuccess}</Alert>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Prénom</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={adminForm.first_name}
                onChange={(e) => setAdminForm((f) => ({ ...f, first_name: e.target.value }))}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Nom</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={adminForm.last_name}
                onChange={(e) => setAdminForm((f) => ({ ...f, last_name: e.target.value }))}
                className={INPUT_CLASS}
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
            <input
              type="email"
              required
              value={adminForm.email}
              onChange={(e) => setAdminForm((f) => ({ ...f, email: e.target.value }))}
              className={INPUT_CLASS}
              placeholder="admin@client.fr"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Mot de passe</label>
            <input
              type="password"
              required
              minLength={8}
              value={adminForm.password}
              onChange={(e) => setAdminForm((f) => ({ ...f, password: e.target.value }))}
              className={INPUT_CLASS}
              placeholder="Minimum 8 caractères"
            />
          </div>
          <button
            type="submit"
            disabled={adminSaving}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {adminSaving && <Spinner />}
            Créer l&apos;administrateur
          </button>
        </form>
      </Card>
      {lienReinit.rendu}
    </div>
  );
}
