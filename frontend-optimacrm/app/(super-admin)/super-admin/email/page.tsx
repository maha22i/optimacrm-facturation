'use client';

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type { ApiResponse, PlatformEmailConfig } from '@/lib/types';
import {
  Alert, Card, CardHeader, INPUT_CLASS, Spinner, extractErrorMessage, formatDateHeure,
} from '../_components/shared';
import { Toast } from '../_components/Modal';

type ToastState = { message: string; type: 'success' | 'error' } | null;

type Formulaire = {
  smtp_host: string;
  smtp_port: string;
  smtp_secure: boolean;
  smtp_user: string;
  smtp_password: string;
  smtp_from_name: string;
  smtp_from_email: string;
  reply_to_email: string;
};

const PRESETS: { label: string; host: string; port: string; secure: boolean }[] = [
  { label: 'Hostinger', host: 'smtp.hostinger.com', port: '465', secure: true },
  { label: 'Google Workspace', host: 'smtp.gmail.com', port: '587', secure: false },
  { label: 'Microsoft 365', host: 'smtp.office365.com', port: '587', secure: false },
  { label: 'OVH', host: 'ssl0.ovh.net', port: '465', secure: true },
];

function versFormulaire(c: PlatformEmailConfig): Formulaire {
  return {
    smtp_host: c.smtp_host ?? '',
    smtp_port: String(c.smtp_port ?? 587),
    smtp_secure: c.smtp_secure,
    smtp_user: c.smtp_user ?? '',
    smtp_password: c.smtp_password,
    smtp_from_name: c.smtp_from_name ?? '',
    smtp_from_email: c.smtp_from_email ?? '',
    reply_to_email: c.reply_to_email ?? '',
  };
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="block text-sm font-medium text-gray-700 mb-1">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-gray-400">{hint}</span>}
    </label>
  );
}

export default function SuperAdminEmailPage() {
  const { user } = useAuth();
  const [config, setConfig] = useState<PlatformEmailConfig | null>(null);
  const [form, setForm] = useState<Formulaire | null>(null);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [sending, setSending] = useState(false);
  const [destinataire, setDestinataire] = useState('');
  const [toast, setToast] = useState<ToastState>(null);
  const fermerToast = useCallback(() => setToast(null), []);

  const appliquer = (c: PlatformEmailConfig) => { setConfig(c); setForm(versFormulaire(c)); };

  useEffect(() => {
    api.get<ApiResponse<PlatformEmailConfig>>('/super-admin/email')
      .then((res) => appliquer(res.data))
      .catch((err) => setLoadError(extractErrorMessage(err, 'Impossible de charger la configuration')));
  }, []);

  useEffect(() => { if (user && !destinataire) setDestinataire(user.email); }, [user, destinataire]);

  if (loadError) return <Alert tone="error">{loadError}</Alert>;
  if (!config || !form) {
    return <div className="flex justify-center py-16"><Spinner className="h-6 w-6 border-2 border-slate-300 border-t-slate-700" /></div>;
  }

  const modifie = JSON.stringify(form) !== JSON.stringify(versFormulaire(config));
  const set = <K extends keyof Formulaire>(k: K, v: Formulaire[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));

  const enregistrer = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.put<ApiResponse<PlatformEmailConfig>>('/super-admin/email', {
        ...form,
        smtp_port: Number(form.smtp_port) || 587,
      });
      appliquer(res.data);
      setToast({
        message: res.data.est_configure ? 'Configuration enregistrée' : 'Configuration enregistrée : vérifiez la connexion pour l\u2019activer',
        type: 'success',
      });
    } catch (err) {
      setToast({ message: extractErrorMessage(err, 'Erreur lors de l\u2019enregistrement'), type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const verifier = async () => {
    setVerifying(true);
    try {
      const res = await api.post<ApiResponse<PlatformEmailConfig>>('/super-admin/email/verify', {});
      appliquer(res.data);
      setToast({ message: 'Connexion SMTP vérifiée : la plateforme peut envoyer des emails', type: 'success' });
    } catch (err) {
      setConfig((c) => (c ? { ...c, est_configure: false } : c));
      setToast({ message: extractErrorMessage(err, 'Échec de la vérification'), type: 'error' });
    } finally {
      setVerifying(false);
    }
  };

  const envoyerTest = async () => {
    setSending(true);
    try {
      const res = await api.post<ApiResponse<null>>('/super-admin/email/test', { destinataire });
      setToast({ message: res.message || 'Email de test envoyé', type: 'success' });
    } catch (err) {
      setToast({ message: extractErrorMessage(err, 'Échec de l\u2019envoi'), type: 'error' });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-xl font-bold text-gray-900">Email de la plateforme</h1>
        <p className="text-sm text-gray-500 mt-0.5">
          Serveur SMTP utilisé pour les emails envoyés par le support, et en secours pour les liens de
          réinitialisation de mot de passe des tenants qui n&apos;ont pas configuré leur propre SMTP.
        </p>
      </div>

      <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-5 py-4 ${
        config.est_configure ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'
      }`}>
        <div className="flex items-center gap-3">
          <span className={`h-2.5 w-2.5 rounded-full ${config.est_configure ? 'bg-emerald-500' : 'bg-amber-500'}`} />
          <div>
            <p className={`text-sm font-semibold ${config.est_configure ? 'text-emerald-800' : 'text-amber-800'}`}>
              {config.est_configure ? 'SMTP opérationnel' : 'SMTP non vérifié : aucun email ne part'}
            </p>
            <p className={`text-xs ${config.est_configure ? 'text-emerald-700' : 'text-amber-700'}`}>
              {config.est_configure
                ? `Dernière vérification : ${formatDateHeure(config.derniere_verification)}`
                : 'Enregistrez les paramètres, puis vérifiez la connexion.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={verifier}
          disabled={verifying || modifie || !config.smtp_host}
          title={modifie ? 'Enregistrez d\u2019abord vos modifications' : undefined}
          className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-medium text-gray-800 ring-1 ring-inset ring-gray-300 hover:bg-gray-50 disabled:opacity-50 cursor-pointer"
        >
          {verifying && <Spinner className="h-4 w-4 border-2 border-slate-300 border-t-slate-700" />}
          Vérifier la connexion
        </button>
      </div>

      <form onSubmit={enregistrer}>
        <Card>
          <CardHeader
            title="Serveur SMTP"
            description="Identifiants de la boîte d'envoi (ex. noreply@optimacrm.fr)"
            action={
              <div className="flex flex-wrap justify-end gap-1">
                {PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setForm((f) => (f ? { ...f, smtp_host: p.host, smtp_port: p.port, smtp_secure: p.secure } : f))}
                    className="rounded-md bg-gray-100 px-2 py-1 text-[11px] font-medium text-gray-600 hover:bg-gray-200 cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            }
          />
          <div className="grid grid-cols-1 gap-4 p-6 sm:grid-cols-6">
            <div className="sm:col-span-3">
              <Field label="Serveur">
                <input className={INPUT_CLASS} placeholder="smtp.hostinger.com" value={form.smtp_host}
                  onChange={(e) => set('smtp_host', e.target.value)} />
              </Field>
            </div>
            <div className="sm:col-span-1">
              <Field label="Port">
                <input className={INPUT_CLASS} inputMode="numeric" value={form.smtp_port}
                  onChange={(e) => set('smtp_port', e.target.value.replace(/\D/g, ''))} />
              </Field>
            </div>
            <div className="sm:col-span-2 flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                <input type="checkbox" className="h-4 w-4 rounded border-gray-300" checked={form.smtp_secure}
                  onChange={(e) => set('smtp_secure', e.target.checked)} />
                SSL/TLS direct (port 465)
              </label>
            </div>
            <div className="sm:col-span-3">
              <Field label="Identifiant">
                <input className={INPUT_CLASS} autoComplete="off" placeholder="noreply@optimacrm.fr" value={form.smtp_user}
                  onChange={(e) => set('smtp_user', e.target.value)} />
              </Field>
            </div>
            <div className="sm:col-span-3">
              <Field label="Mot de passe" hint="Stocké chiffré. Laissez les points pour conserver le mot de passe actuel.">
                <input type="password" className={INPUT_CLASS} autoComplete="new-password" value={form.smtp_password}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => set('smtp_password', e.target.value)} />
              </Field>
            </div>
          </div>

          <div className="border-t border-gray-100 px-6 py-4">
            <h3 className="text-sm font-semibold text-gray-800">Expéditeur</h3>
          </div>
          <div className="grid grid-cols-1 gap-4 px-6 pb-6 sm:grid-cols-3">
            <Field label="Nom affiché" hint="Par défaut : OptimaCRM">
              <input className={INPUT_CLASS} placeholder="OptimaCRM" value={form.smtp_from_name}
                onChange={(e) => set('smtp_from_name', e.target.value)} />
            </Field>
            <Field label="Adresse d'envoi" hint="Par défaut : l'identifiant">
              <input type="email" className={INPUT_CLASS} value={form.smtp_from_email}
                onChange={(e) => set('smtp_from_email', e.target.value)} />
            </Field>
            <Field label="Adresse de réponse" hint="Facultatif (ex. support@…)">
              <input type="email" className={INPUT_CLASS} value={form.reply_to_email}
                onChange={(e) => set('reply_to_email', e.target.value)} />
            </Field>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-gray-100 px-6 py-4">
            {modifie && <span className="text-xs text-amber-700">Modifications non enregistrées</span>}
            <button
              type="submit"
              disabled={saving || !modifie}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              {saving && <Spinner />}
              Enregistrer
            </button>
          </div>
        </Card>
      </form>

      <Card>
        <CardHeader title="Email de test" description="Vérifie la livraison de bout en bout (pensez à regarder les spams)." />
        <div className="flex flex-wrap items-end gap-3 p-6">
          <div className="min-w-[260px] flex-1">
            <Field label="Destinataire">
              <input type="email" className={INPUT_CLASS} value={destinataire} onChange={(e) => setDestinataire(e.target.value)} />
            </Field>
          </div>
          <button
            type="button"
            onClick={envoyerTest}
            disabled={sending || !config.est_configure || !destinataire}
            title={!config.est_configure ? 'Vérifiez d\u2019abord la connexion' : undefined}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            {sending && <Spinner />}
            Envoyer
          </button>
        </div>
      </Card>

      <Toast toast={toast} onDismiss={fermerToast} />
    </div>
  );
}
