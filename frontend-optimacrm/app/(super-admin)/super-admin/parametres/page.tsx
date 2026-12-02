'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import MfaSection from '@/components/settings/MfaSection';
import {
  Card, CardHeader, INPUT_CLASS, Spinner, extractErrorMessage, formatDateHeure, initiales,
} from '../_components/shared';

type Toast = { message: string; type: 'success' | 'error' } | null;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-medium text-gray-600 mb-1">{label}</label>
      {children}
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

function SubmitButton({ saving, disabled = false, children }: { saving: boolean; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="submit"
      disabled={saving || disabled}
      className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
    >
      {saving && <Spinner />}
      {children}
    </button>
  );
}

function ProfilSection({ toast }: { toast: (t: Toast) => void }) {
  const { user, refreshUser } = useAuth();
  const [form, setForm] = useState({ first_name: '', last_name: '', email: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) setForm({ first_name: user.first_name, last_name: user.last_name, email: user.email });
  }, [user]);

  if (!user) return null;

  const modifie = form.first_name !== user.first_name || form.last_name !== user.last_name || form.email !== user.email;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (form.first_name.trim().length < 2) errs.first_name = 'Minimum 2 caractères';
    if (form.last_name.trim().length < 2) errs.last_name = 'Minimum 2 caractères';
    if (!EMAIL_RE.test(form.email.trim())) errs.email = 'Email invalide';
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSaving(true);
    try {
      await api.put('/auth/profile', {
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        email: form.email.trim(),
      });
      await refreshUser();
      toast({ message: 'Informations mises à jour', type: 'success' });
    } catch (err) {
      toast({ message: extractErrorMessage(err, 'Erreur lors de la mise à jour'), type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader title="Informations personnelles" description="Votre nom et l'adresse email qui sert d'identifiant de connexion" />
      <form onSubmit={submit} className="p-6 space-y-4">
        <div className="flex items-center gap-4 pb-2">
          <div className="h-12 w-12 rounded-xl bg-amber-500/15 text-amber-700 flex items-center justify-center text-sm font-bold">
            {initiales(user.first_name, user.last_name)}
          </div>
          <div>
            <p className="text-sm font-semibold text-gray-900">{user.first_name} {user.last_name}</p>
            <p className="text-xs text-gray-500">Super Admin · compte créé le {formatDateHeure(user.created_at)}</p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Prénom" error={errors.first_name}>
            <input className={INPUT_CLASS} value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} />
          </Field>
          <Field label="Nom" error={errors.last_name}>
            <input className={INPUT_CLASS} value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} />
          </Field>
        </div>
        <Field label="Email" error={errors.email}>
          <input type="email" className={INPUT_CLASS} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </Field>
        <div className="flex justify-end">
          <SubmitButton saving={saving} disabled={!modifie}>Enregistrer</SubmitButton>
        </div>
      </form>
    </Card>
  );
}

function MotDePasseSection({ toast }: { toast: (t: Toast) => void }) {
  const vide = { old_password: '', new_password: '', confirm_password: '' };
  const [form, setForm] = useState(vide);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [visible, setVisible] = useState(false);
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!form.old_password) errs.old_password = 'Obligatoire';
    if (form.new_password.length < 8) errs.new_password = 'Minimum 8 caractères';
    else if (form.new_password === form.old_password) errs.new_password = 'Doit être différent de l\u2019actuel';
    if (form.confirm_password !== form.new_password) errs.confirm_password = 'Les mots de passe ne correspondent pas';
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSaving(true);
    try {
      await api.put('/auth/change-password', { old_password: form.old_password, new_password: form.new_password });
      setForm(vide);
      setVisible(false);
      toast({ message: 'Mot de passe modifié', type: 'success' });
    } catch (err) {
      const message = extractErrorMessage(err, 'Erreur lors du changement de mot de passe');
      if (message.toLowerCase().includes('incorrect')) setErrors({ old_password: 'Mot de passe actuel incorrect' });
      else toast({ message, type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const type = visible ? 'text' : 'password';

  return (
    <Card>
      <CardHeader
        title="Mot de passe"
        description="Au moins 8 caractères"
        action={
          <button type="button" onClick={() => setVisible((v) => !v)} className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer">
            {visible ? 'Masquer' : 'Afficher'}
          </button>
        }
      />
      <form onSubmit={submit} className="p-6 space-y-4">
        <Field label="Mot de passe actuel" error={errors.old_password}>
          <input type={type} autoComplete="current-password" className={INPUT_CLASS} value={form.old_password}
            onChange={(e) => setForm({ ...form, old_password: e.target.value })} />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Nouveau mot de passe" error={errors.new_password}>
            <input type={type} autoComplete="new-password" className={INPUT_CLASS} value={form.new_password}
              onChange={(e) => setForm({ ...form, new_password: e.target.value })} />
          </Field>
          <Field label="Confirmation" error={errors.confirm_password}>
            <input type={type} autoComplete="new-password" className={INPUT_CLASS} value={form.confirm_password}
              onChange={(e) => setForm({ ...form, confirm_password: e.target.value })} />
          </Field>
        </div>
        <div className="flex justify-end">
          <SubmitButton saving={saving}>Changer le mot de passe</SubmitButton>
        </div>
      </form>
    </Card>
  );
}

export default function SuperAdminParametresPage() {
  const { refreshUser } = useAuth();
  const [toast, setToast] = useState<Toast>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-bold text-gray-900">Paramètres du compte</h1>
        <p className="text-sm text-gray-500 mt-0.5">Vos informations, votre mot de passe et la double authentification.</p>
      </div>

      <ProfilSection toast={setToast} />
      <MotDePasseSection toast={setToast} />
      <MfaSection toast={setToast} onChange={refreshUser} />

      {toast && (
        <div className={`fixed bottom-6 right-6 z-50 rounded-lg px-4 py-3 text-sm font-medium shadow-lg ${
          toast.type === 'success' ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'
        }`}>
          {toast.message}
        </div>
      )}
    </div>
  );
}
