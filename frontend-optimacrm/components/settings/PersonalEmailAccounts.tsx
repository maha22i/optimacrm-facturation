'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import type { ApiResponse } from '@/lib/types';

interface UserEmailAccount {
  id: string;
  provider: 'google' | 'microsoft';
  email: string;
  send_enabled: boolean;
  connected_at: string;
  token_expires_at: string | null;
}

interface OAuthStatus {
  google: boolean;
  microsoft: boolean;
  accounts: UserEmailAccount[];
}

type ToastFn = (t: { message: string; type: 'success' | 'error' }) => void;

export default function PersonalEmailAccounts({ toast }: { toast: ToastFn }) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<OAuthStatus>({ google: false, microsoft: false, accounts: [] });

  const load = useCallback(async () => {
    try {
      const res = await api.get<ApiResponse<OAuthStatus>>('/email/oauth/status');
      setStatus({
        google: !!res.data.google,
        microsoft: !!res.data.microsoft,
        accounts: res.data.accounts || [],
      });
    } catch {
      // endpoint absent / non configuré
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const oauth = searchParams.get('oauth');
    if (!oauth) return;
    if (oauth === 'success') {
      const provider = searchParams.get('provider') || '';
      toast({
        message: provider
          ? `Compte ${provider === 'google' ? 'Google' : 'Microsoft'} connecté. Activez-le pour envoyer depuis cette boîte.`
          : 'Compte email connecté.',
        type: 'success',
      });
      load();
    } else if (oauth === 'error') {
      toast({
        message: searchParams.get('message') || 'Échec de la connexion du compte email',
        type: 'error',
      });
    }
    router.replace('/dashboard/parametres?section=email');
  }, [searchParams, toast, load, router]);

  const googleAccount = status.accounts.find((a) => a.provider === 'google');
  const microsoftAccount = status.accounts.find((a) => a.provider === 'microsoft');
  const activeAccount = status.accounts.find((a) => a.send_enabled) || null;

  async function connect(provider: 'google' | 'microsoft') {
    setBusy(provider);
    try {
      const res = await api.get<ApiResponse<{ url: string }>>(`/email/oauth/${provider}/start`);
      if (!res.data?.url) throw new Error('URL OAuth manquante');
      window.location.href = res.data.url;
    } catch (err) {
      toast({
        message: err instanceof Error ? err.message : 'Impossible de démarrer la connexion',
        type: 'error',
      });
      setBusy(null);
    }
  }

  async function setActive(account: UserEmailAccount, enabled: boolean) {
    setBusy(account.id);
    try {
      if (enabled) {
        await api.post(`/email/oauth/accounts/${account.id}/activate`, {});
        toast({
          message: `Factures et devis partiront de ${account.email}`,
          type: 'success',
        });
      } else {
        await api.post(`/email/oauth/accounts/${account.id}/deactivate`, {});
        toast({
          message: 'Factures et devis partiront du SMTP société',
          type: 'success',
        });
      }
      await load();
    } catch (err) {
      toast({
        message: err instanceof Error ? err.message : 'Erreur',
        type: 'error',
      });
    } finally {
      setBusy(null);
    }
  }

  async function disconnect(account: UserEmailAccount) {
    if (!confirm(`Déconnecter ${account.email} ?`)) return;
    setBusy(`del-${account.id}`);
    try {
      await api.delete(`/email/oauth/accounts/${account.id}`);
      toast({ message: 'Compte déconnecté', type: 'success' });
      await load();
    } catch (err) {
      toast({
        message: err instanceof Error ? err.message : 'Erreur',
        type: 'error',
      });
    } finally {
      setBusy(null);
    }
  }

  if (loading) {
    return (
      <div className="p-6 border-b border-gray-100">
        <div className="h-20 rounded-xl bg-gray-50 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="p-6 space-y-5 border-b border-gray-100">
      <div className="flex items-start gap-3">
        <div className="h-7 w-7 rounded-lg bg-sky-50 flex items-center justify-center text-sky-600 shrink-0 mt-0.5">
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 0 1-2.25 2.25h-15a2.25 2.25 0 0 1-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0 0 19.5 4.5h-15a2.25 2.25 0 0 0-2.25 2.25m19.5 0v.243a2.25 2.25 0 0 1-1.07 1.916l-7.5 4.615a2.25 2.25 0 0 1-2.36 0L3.32 8.91a2.25 2.25 0 0 1-1.07-1.916V6.75" />
          </svg>
        </div>
        <div>
          <h3 className="text-sm font-bold text-gray-800">Mon compte d&apos;envoi</h3>
          <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">
            Connectez Google ou Microsoft pour envoyer factures et devis depuis votre boîte.
            Sinon, les emails partent du SMTP société.
          </p>
        </div>
      </div>

      {activeAccount ? (
        <div className="rounded-xl border border-sky-200 bg-sky-50/60 px-4 py-3 flex items-center gap-3">
          <span className="h-2 w-2 rounded-full bg-sky-500 animate-pulse shrink-0" />
          <p className="text-sm text-sky-900">
            Envoi actif depuis <strong>{activeAccount.email}</strong>
            {' '}({activeAccount.provider === 'google' ? 'Google' : 'Microsoft'})
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 flex items-center gap-3">
          <span className="h-2 w-2 rounded-full bg-gray-400 shrink-0" />
          <p className="text-sm text-gray-600">
            Envoi via le <strong>SMTP société</strong> (ex. contact@group-innov.fr)
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <ProviderCard
          provider="google"
          label="Google"
          configured={status.google}
          account={googleAccount}
          busy={busy}
          onConnect={() => connect('google')}
          onToggle={(enabled) => googleAccount && setActive(googleAccount, enabled)}
          onDisconnect={() => googleAccount && disconnect(googleAccount)}
        />
        <ProviderCard
          provider="microsoft"
          label="Microsoft"
          configured={status.microsoft}
          account={microsoftAccount}
          busy={busy}
          onConnect={() => connect('microsoft')}
          onToggle={(enabled) => microsoftAccount && setActive(microsoftAccount, enabled)}
          onDisconnect={() => microsoftAccount && disconnect(microsoftAccount)}
        />
      </div>

      {!status.google && !status.microsoft && (
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
          OAuth non configuré sur le serveur. L&apos;administrateur doit renseigner les clés Google / Microsoft dans la configuration backend.
        </p>
      )}
    </div>
  );
}

function ProviderCard({
  provider,
  label,
  configured,
  account,
  busy,
  onConnect,
  onToggle,
  onDisconnect,
}: {
  provider: 'google' | 'microsoft';
  label: string;
  configured: boolean;
  account?: UserEmailAccount;
  busy: string | null;
  onConnect: () => void;
  onToggle: (enabled: boolean) => void;
  onDisconnect: () => void;
}) {
  const isBusy = busy === provider || busy === account?.id || busy === `del-${account?.id}`;

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 flex flex-col gap-3">
      <div className="flex items-center gap-2.5">
        {provider === 'google' ? <GoogleIcon /> : <MicrosoftIcon />}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-gray-900">{label}</p>
          {account ? (
            <p className="text-xs text-gray-500 truncate">{account.email}</p>
          ) : (
            <p className="text-xs text-gray-400">Non connecté</p>
          )}
        </div>
      </div>

      {account ? (
        <>
          <div className="flex items-center justify-between gap-2 rounded-lg bg-gray-50 px-3 py-2.5">
            <div>
              <p className="text-xs font-medium text-gray-700">Envoyer depuis ce compte</p>
              <p className="text-[11px] text-gray-400">Factures &amp; devis</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={account.send_enabled}
              disabled={isBusy}
              onClick={() => onToggle(!account.send_enabled)}
              className={`relative inline-flex h-7 w-12 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out cursor-pointer disabled:opacity-50 ${
                account.send_enabled ? 'bg-blue-600' : 'bg-gray-300'
              }`}
            >
              <span className={`pointer-events-none inline-block h-6 w-6 rounded-full bg-white shadow-lg transition duration-200 ease-in-out ${account.send_enabled ? 'translate-x-5' : 'translate-x-0'}`} />
            </button>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onDisconnect}
            className="text-xs font-medium text-red-600 hover:text-red-700 cursor-pointer disabled:opacity-50 text-left"
          >
            Déconnecter
          </button>
        </>
      ) : (
        <button
          type="button"
          disabled={!configured || isBusy}
          onClick={onConnect}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-50 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {isBusy ? (
            <span className="h-4 w-4 border-2 border-gray-400 border-t-transparent rounded-full animate-spin" />
          ) : null}
          Connecter {label}
        </button>
      )}
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden>
      <path fill="#EA4335" d="M12 10.2v3.6h5.1c-.2 1.2-.9 2.3-1.9 3l3.1 2.4c1.8-1.7 2.9-4.1 2.9-7 0-.7-.1-1.3-.2-1.9H12z" />
      <path fill="#34A853" d="M6.6 14.3l-.9.7-2.6 2C4.8 20.1 8.1 22.2 12 22.2c2.4 0 4.5-.8 6-2.2l-3.1-2.4c-.8.6-1.9.9-2.9.9-2.3 0-4.2-1.5-4.9-3.6z" />
      <path fill="#4A90E2" d="M3.1 7c-.6 1.2-1 2.6-1 4s.4 2.8 1 4c0 .1 3.5-2.7 3.5-2.7-.2-.6-.3-1.2-.3-1.8s.1-1.2.3-1.8L3.1 7z" />
      <path fill="#FBBC05" d="M12 5.5c1.3 0 2.5.5 3.4 1.3l2.6-2.6C16.5 2.7 14.4 1.8 12 1.8 8.1 1.8 4.8 3.9 3.1 7l3.5 2.7C7.8 7 9.7 5.5 12 5.5z" />
    </svg>
  );
}

function MicrosoftIcon() {
  return (
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden>
      <path fill="#F25022" d="M1 1h10v10H1z" />
      <path fill="#00A4EF" d="M13 1h10v10H13z" />
      <path fill="#7FBA00" d="M1 13h10v10H1z" />
      <path fill="#FFB900" d="M13 13h10v10H13z" />
    </svg>
  );
}
