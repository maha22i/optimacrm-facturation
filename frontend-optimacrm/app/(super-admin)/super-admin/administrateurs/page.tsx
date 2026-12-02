'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type { ApiResponse, SuperAdminAccount } from '@/lib/types';
import {
  ActionButton, Alert, Card, CardHeader, INPUT_CLASS, Spinner, StatTile, extractErrorMessage, formatDateHeure, initiales,
} from '../_components/shared';
import { ConfirmModal, Modal, Toast, type Confirmation } from '../_components/Modal';

type ToastState = { message: string; type: 'success' | 'error' } | null;

function genererMotDePasse(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*';
  const octets = crypto.getRandomValues(new Uint32Array(16));
  return Array.from(octets, (n) => alphabet[n % alphabet.length]).join('');
}

function AdminFormModal({
  compte, estMoi, onClose, onSaved,
}: {
  compte: SuperAdminAccount | null;
  estMoi: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const creation = compte === null;
  const [form, setForm] = useState({
    first_name: compte?.first_name ?? '',
    last_name: compte?.last_name ?? '',
    email: compte?.email ?? '',
    password: '',
  });
  const [motDePasseVisible, setMotDePasseVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const payload: Record<string, string> = {
      first_name: form.first_name.trim(),
      last_name: form.last_name.trim(),
      email: form.email.trim(),
    };
    if (form.password) payload.password = form.password;
    try {
      if (creation) {
        const res = await api.post<ApiResponse<SuperAdminAccount>>('/super-admin/admins', payload);
        onSaved(`Super-admin ${res.data.first_name} ${res.data.last_name} créé`);
      } else {
        await api.put<ApiResponse<SuperAdminAccount>>(`/super-admin/admins/${compte.id}`, payload);
        onSaved(form.password ? 'Compte et mot de passe mis à jour' : 'Compte mis à jour');
      }
    } catch (err) {
      setError(extractErrorMessage(err, 'Une erreur est survenue'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal titre={creation ? 'Nouveau super-admin' : `Modifier ${compte.first_name} ${compte.last_name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 p-6">
        {error && <Alert tone="error">{error}</Alert>}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Prénom</label>
            <input required minLength={2} maxLength={100} autoFocus className={INPUT_CLASS}
              value={form.first_name} onChange={(e) => setForm((f) => ({ ...f, first_name: e.target.value }))} />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Nom</label>
            <input required minLength={2} maxLength={100} className={INPUT_CLASS}
              value={form.last_name} onChange={(e) => setForm((f) => ({ ...f, last_name: e.target.value }))} />
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Email de connexion</label>
          <input type="email" required className={INPUT_CLASS}
            value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
        </div>

        {estMoi ? (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
            Pour changer votre propre mot de passe, passez par{' '}
            <Link href="/super-admin/parametres" className="font-medium underline">vos paramètres</Link>.
          </p>
        ) : (
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-sm font-medium text-gray-700">
                {creation ? 'Mot de passe' : 'Nouveau mot de passe'}
              </label>
              <button
                type="button"
                onClick={() => { setForm((f) => ({ ...f, password: genererMotDePasse() })); setMotDePasseVisible(true); }}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Générer
              </button>
            </div>
            <div className="relative">
              <input
                type={motDePasseVisible ? 'text' : 'password'}
                required={creation}
                minLength={8}
                autoComplete="new-password"
                className={`${INPUT_CLASS} pr-20 font-mono`}
                placeholder={creation ? 'Minimum 8 caractères' : 'Laisser vide pour ne pas le changer'}
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
              />
              <button
                type="button"
                onClick={() => setMotDePasseVisible((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs text-gray-500 hover:text-gray-800 cursor-pointer"
              >
                {motDePasseVisible ? 'Masquer' : 'Afficher'}
              </button>
            </div>
            <p className="mt-1 text-xs text-gray-400">
              Transmettez-le par un canal sûr. La personne pourra le changer dans ses paramètres.
            </p>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 cursor-pointer">
            Annuler
          </button>
          <button type="submit" disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer">
            {saving && <Spinner />}
            {creation ? 'Créer le compte' : 'Enregistrer'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function AdministrateursPage() {
  const { user, refreshUser } = useAuth();
  const [admins, setAdmins] = useState<SuperAdminAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState<ToastState>(null);
  const [formulaire, setFormulaire] = useState<{ compte: SuperAdminAccount | null } | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.get<ApiResponse<SuperAdminAccount[]>>('/super-admin/admins');
      setAdmins(res.data);
      setError('');
    } catch (err) {
      setError(extractErrorMessage(err, 'Impossible de charger les administrateurs'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  const fermerToast = useCallback(() => setToast(null), []);

  const termine = (message: string) => {
    setFormulaire(null);
    setConfirmation(null);
    setToast({ message, type: 'success' });
    load();
  };

  const nom = (a: SuperAdminAccount) => `${a.first_name} ${a.last_name}`;

  const basculerActif = (a: SuperAdminAccount) => setConfirmation(a.is_active ? {
    titre: 'Désactiver le compte',
    message: <>{nom(a)} ne pourra plus se connecter, et sa session en cours sera coupée à sa prochaine action. Vous pourrez réactiver le compte à tout moment.</>,
    libelle: 'Désactiver',
    danger: true,
    action: async () => { await api.put(`/super-admin/admins/${a.id}`, { is_active: false }); return `${nom(a)} a été désactivé`; },
  } : {
    titre: 'Réactiver le compte',
    message: <>{nom(a)} pourra de nouveau se connecter au portail super-admin.</>,
    libelle: 'Réactiver',
    action: async () => { await api.put(`/super-admin/admins/${a.id}`, { is_active: true }); return `${nom(a)} a été réactivé`; },
  });

  const reinitialiserMfa = (a: SuperAdminAccount) => setConfirmation({
    titre: 'Réinitialiser la double authentification',
    message: <>La 2FA de {nom(a)} sera désactivée et ses codes de secours supprimés. À la prochaine connexion, seul le mot de passe sera demandé : il devra la reconfigurer depuis ses paramètres.</>,
    libelle: 'Réinitialiser',
    danger: true,
    action: async () => { await api.post(`/super-admin/admins/${a.id}/mfa/reset`, {}); return `Double authentification réinitialisée pour ${nom(a)}`; },
  });

  const supprimer = (a: SuperAdminAccount) => setConfirmation({
    titre: 'Supprimer le compte',
    message: <>Le compte de <strong>{nom(a)}</strong> ({a.email}) sera supprimé définitivement. S&apos;il vous faut seulement couper son accès, préférez la désactivation.</>,
    libelle: 'Supprimer définitivement',
    danger: true,
    action: async () => { await api.delete(`/super-admin/admins/${a.id}`); return `${nom(a)} a été supprimé`; },
  });

  const actifs = admins.filter((a) => a.is_active);
  const sansMfa = actifs.filter((a) => !a.mfa_enabled);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Administrateurs plateforme</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Les super-admins ont accès à tous les tenants. Limitez ces comptes aux personnes qui en ont besoin.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setFormulaire({ compte: null })}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
          </svg>
          Nouveau super-admin
        </button>
      </div>

      {error && <Alert tone="error">{error}</Alert>}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatTile label="Comptes" value={admins.length} hint={`${admins.length - actifs.length} désactivé(s)`} />
        <StatTile label="Actifs" value={actifs.length} />
        <StatTile
          label="Double authentification"
          value={`${actifs.length - sansMfa.length} / ${actifs.length}`}
          hint={sansMfa.length > 0
            ? <span className="text-amber-700">{sansMfa.length} compte(s) actif(s) sans 2FA</span>
            : 'Tous les comptes actifs sont protégés'}
        />
      </div>

      <Card className="overflow-hidden">
        <CardHeader title={`Super-admins (${admins.length})`} />
        {loading ? (
          <div className="flex justify-center py-12"><Spinner className="h-6 w-6 border-2 border-slate-300 border-t-slate-700" /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Compte</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Statut</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">2FA</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Dernière connexion</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Créé le</th>
                  <th className="px-6 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {admins.map((a) => {
                  const estMoi = a.id === user?.id;
                  return (
                    <tr key={a.id} className="hover:bg-gray-50">
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          <div className={`h-9 w-9 rounded-full flex items-center justify-center text-sm font-medium ${
                            a.is_active ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-400'
                          }`}>
                            {initiales(a.first_name, a.last_name)}
                          </div>
                          <div>
                            <div className="flex items-center gap-2 text-sm font-medium text-gray-900">
                              {nom(a)}
                              {estMoi && <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-white">Vous</span>}
                            </div>
                            <div className="text-sm text-gray-500">{a.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${a.is_active ? 'text-green-700' : 'text-gray-500'}`}>
                          <span className={`h-2 w-2 rounded-full ${a.is_active ? 'bg-green-500' : 'bg-gray-300'}`} />
                          {a.is_active ? 'Actif' : 'Désactivé'}
                        </span>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        {a.mfa_enabled ? (
                          <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20">Activée</span>
                        ) : (
                          <span className="inline-flex rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20">Non activée</span>
                        )}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{formatDateHeure(a.last_login_at)}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                        {new Date(a.created_at).toLocaleDateString('fr-FR')}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          <ActionButton title="Modifier" onClick={() => setFormulaire({ compte: a })}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0 1 15.75 21H5.25A2.25 2.25 0 0 1 3 18.75V8.25A2.25 2.25 0 0 1 5.25 6H10" />
                          </ActionButton>
                          {!estMoi && (
                            <>
                              {a.mfa_enabled && (
                                <ActionButton title="Réinitialiser la double authentification" onClick={() => reinitialiserMfa(a)}>
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
                                </ActionButton>
                              )}
                              <ActionButton title={a.is_active ? 'Désactiver' : 'Réactiver'} onClick={() => basculerActif(a)}>
                                {a.is_active ? (
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M18.364 18.364A9 9 0 0 0 5.636 5.636m12.728 12.728A9 9 0 0 1 5.636 5.636m12.728 12.728L5.636 5.636" />
                                ) : (
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                                )}
                              </ActionButton>
                              <ActionButton title="Supprimer" danger onClick={() => supprimer(a)}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
                              </ActionButton>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {formulaire && (
        <AdminFormModal
          compte={formulaire.compte}
          estMoi={formulaire.compte?.id === user?.id}
          onClose={() => setFormulaire(null)}
          onSaved={(message) => {
            if (formulaire.compte?.id === user?.id) refreshUser();
            termine(message);
          }}
        />
      )}
      {confirmation && (
        <ConfirmModal confirmation={confirmation} onClose={() => setConfirmation(null)} onDone={termine} />
      )}

      <Toast toast={toast} onDismiss={fermerToast} />
    </div>
  );
}
