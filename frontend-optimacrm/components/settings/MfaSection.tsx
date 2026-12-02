'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '@/lib/api';
import type { ApiResponse } from '@/lib/types';

interface MfaStatus {
  enabled: boolean;
  enabled_at: string | null;
  recovery_codes_remaining: number;
}

interface MfaSetup {
  secret: string;
  otpauth_url: string;
  qr_code: string;
  issuer: string;
  account: string;
}

type Step = 'idle' | 'setup' | 'codes' | 'disable' | 'regenerate';

type ToastFn = (t: { message: string; type: 'success' | 'error' } | null) => void;

function errorMessage(err: unknown, fallback: string) {
  return err instanceof ApiError || err instanceof Error ? err.message : fallback;
}

const inputClass =
  'w-full rounded-xl border border-gray-200 bg-gray-50 py-3 px-4 text-sm text-gray-900 placeholder-gray-400 outline-none focus:bg-white focus:border-blue-400 focus:ring-2 focus:ring-blue-500/10 transition';

function CodeInput({ value, onChange, allowRecovery = false, autoFocus = true }: {
  value: string;
  onChange: (v: string) => void;
  allowRecovery?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <input
      required
      autoFocus={autoFocus}
      autoComplete="one-time-code"
      inputMode={allowRecovery ? 'text' : 'numeric'}
      maxLength={allowRecovery ? 11 : 6}
      value={value}
      onChange={(e) => onChange(allowRecovery ? e.target.value.toUpperCase() : e.target.value.replace(/\D/g, ''))}
      placeholder={allowRecovery ? '123456 ou XXXXX-XXXXX' : '000000'}
      className={`${inputClass} font-mono tracking-widest text-center text-lg`}
    />
  );
}

export default function MfaSection({ toast, onChange }: { toast: ToastFn; onChange: () => Promise<void> | void }) {
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [step, setStep] = useState<Step>('idle');
  const [setup, setSetup] = useState<MfaSetup | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [savedConfirmed, setSavedConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadStatus = useCallback(async () => {
    try {
      const res = await api.get<ApiResponse<MfaStatus>>('/auth/mfa');
      setStatus(res.data);
    } catch (err) {
      setError(errorMessage(err, 'Impossible de charger le statut'));
    }
  }, []);

  useEffect(() => { loadStatus(); }, [loadStatus]);

  function reset(nextStep: Step = 'idle') {
    setStep(nextStep);
    setCode('');
    setPassword('');
    setError('');
  }

  async function startSetup() {
    setBusy(true);
    setError('');
    try {
      const res = await api.post<ApiResponse<MfaSetup>>('/auth/mfa/setup', {});
      setSetup(res.data);
      reset('setup');
    } catch (err) {
      setError(errorMessage(err, 'Impossible de démarrer l\'activation'));
    } finally {
      setBusy(false);
    }
  }

  async function confirmSetup(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await api.post<ApiResponse<{ recovery_codes: string[] }>>('/auth/mfa/enable', { code });
      setRecoveryCodes(res.data.recovery_codes);
      setSavedConfirmed(false);
      setSetup(null);
      reset('codes');
      await Promise.all([loadStatus(), onChange()]);
      toast({ message: 'Double authentification activée', type: 'success' });
    } catch (err) {
      setError(errorMessage(err, 'Code invalide'));
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  async function disableMfa(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post('/auth/mfa/disable', { password, code });
      reset();
      await Promise.all([loadStatus(), onChange()]);
      toast({ message: 'Double authentification désactivée', type: 'success' });
    } catch (err) {
      setError(errorMessage(err, 'Impossible de désactiver'));
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  async function regenerateCodes(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await api.post<ApiResponse<{ recovery_codes: string[] }>>('/auth/mfa/recovery-codes', { code });
      setRecoveryCodes(res.data.recovery_codes);
      setSavedConfirmed(false);
      reset('codes');
      await loadStatus();
    } catch (err) {
      setError(errorMessage(err, 'Code invalide'));
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  function downloadCodes() {
    const content = [
      'Codes de secours OptimaCRM',
      `Générés le ${new Date().toLocaleString('fr-FR')}`,
      '',
      'Chaque code ne peut être utilisé qu\'une seule fois.',
      '',
      ...recoveryCodes,
    ].join('\n');
    const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'codes-secours-optimacrm.txt';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copyCodes() {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'));
      toast({ message: 'Codes copiés dans le presse-papiers', type: 'success' });
    } catch {
      toast({ message: 'Copie impossible, utilisez le téléchargement', type: 'error' });
    }
  }

  const header = (
    <div className="px-6 py-5 border-b border-gray-100">
      <div className="flex items-center gap-3">
        <div className="h-9 w-9 rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-600">
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.7} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285Z" /></svg>
        </div>
        <div className="flex-1">
          <h2 className="text-base font-bold text-gray-900">Double authentification</h2>
          <p className="text-xs text-gray-400">Protégez votre compte avec Google Authenticator ou Microsoft Authenticator</p>
        </div>
        {status && (
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
            status.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
          }`}>
            <span className={`h-1.5 w-1.5 rounded-full ${status.enabled ? 'bg-emerald-500' : 'bg-amber-500'}`} />
            {status.enabled ? 'Activée' : 'Désactivée'}
          </span>
        )}
      </div>
    </div>
  );

  const errorBox = error && (
    <div className="mb-5 rounded-xl bg-red-50 border border-red-100 p-3 text-sm text-red-700">{error}</div>
  );

  if (!status) {
    return (
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        {header}
        <div className="p-6">
          {errorBox || <div className="flex justify-center py-10"><div className="h-7 w-7 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" /></div>}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
      {header}
      <div className="p-6">
        {errorBox}

        {/* Codes de secours affichés une seule fois */}
        {step === 'codes' && (
          <div className="max-w-xl">
            <div className="mb-5 rounded-xl bg-amber-50 border border-amber-100 p-4">
              <p className="text-sm font-semibold text-amber-800">Conservez ces codes de secours en lieu sûr</p>
              <p className="text-xs text-amber-700 mt-1">
                Ils vous permettent de vous connecter si vous perdez votre téléphone. Chaque code ne sert qu&apos;une fois.
                Ils ne seront plus jamais affichés.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-gray-200 bg-gray-50 p-4 font-mono text-sm text-gray-900">
              {recoveryCodes.map((c) => <span key={c} className="text-center py-1">{c}</span>)}
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <button type="button" onClick={downloadCodes} className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer">Télécharger (.txt)</button>
              <button type="button" onClick={copyCodes} className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer">Copier</button>
            </div>
            <label className="mt-6 flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={savedConfirmed} onChange={(e) => setSavedConfirmed(e.target.checked)} className="h-4 w-4 rounded border-gray-300" />
              J&apos;ai enregistré mes codes de secours
            </label>
            <button
              type="button"
              disabled={!savedConfirmed}
              onClick={() => { setRecoveryCodes([]); reset(); }}
              className="mt-4 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
            >
              Terminer
            </button>
          </div>
        )}

        {/* Désactivée : présentation + bouton d'activation */}
        {step === 'idle' && !status.enabled && (
          <div className="max-w-xl">
            <p className="text-sm text-gray-600 leading-relaxed">
              En plus de votre mot de passe, un code à 6 chiffres généré par une application sur votre téléphone vous sera demandé
              à chaque connexion. Même si votre mot de passe est volé, personne ne pourra accéder à vos factures sans votre téléphone.
            </p>
            <ol className="mt-5 space-y-2 text-sm text-gray-600 list-decimal list-inside">
              <li>Installez <strong>Google Authenticator</strong> ou <strong>Microsoft Authenticator</strong> sur votre téléphone.</li>
              <li>Scannez le QR code qui va s&apos;afficher.</li>
              <li>Saisissez le code affiché par l&apos;application pour confirmer.</li>
            </ol>
            <button
              type="button"
              onClick={startSetup}
              disabled={busy}
              className="mt-6 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
            >
              {busy && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />}
              Activer la double authentification
            </button>
          </div>
        )}

        {/* Enrôlement : QR code + confirmation */}
        {step === 'setup' && setup && (
          <div className="grid gap-8 md:grid-cols-[auto_1fr]">
            <div className="flex flex-col items-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={setup.qr_code} alt="QR code à scanner avec votre application d'authentification" className="h-52 w-52 rounded-xl border border-gray-200 p-2" />
              <p className="mt-3 text-[11px] text-gray-400">{setup.issuer} · {setup.account}</p>
            </div>
            <div className="max-w-md">
              <p className="text-sm font-semibold text-gray-900">1. Scannez ce QR code</p>
              <p className="mt-1 text-sm text-gray-500">
                Dans l&apos;application, touchez « + » puis « Scanner un code QR ».
              </p>
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer text-blue-600 hover:text-blue-700">Impossible de scanner ? Saisir la clé manuellement</summary>
                <code className="mt-2 block rounded-lg bg-gray-50 border border-gray-200 px-3 py-2 font-mono text-sm text-gray-900 break-all select-all">{setup.secret}</code>
                <p className="mt-1 text-xs text-gray-400">Type : basé sur le temps (TOTP)</p>
              </details>

              <form onSubmit={confirmSetup} className="mt-6">
                <p className="text-sm font-semibold text-gray-900 mb-2">2. Saisissez le code à 6 chiffres affiché</p>
                <CodeInput value={code} onChange={setCode} />
                <div className="mt-4 flex gap-3">
                  <button type="button" onClick={() => { setSetup(null); reset(); }} className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer">Annuler</button>
                  <button type="submit" disabled={busy || code.length !== 6} className="flex-1 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer">
                    {busy ? 'Vérification...' : 'Activer'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Activée : statut + actions */}
        {step === 'idle' && status.enabled && (
          <div className="max-w-xl">
            <div className="rounded-xl bg-emerald-50/70 border border-emerald-100 p-4">
              <p className="text-sm font-semibold text-emerald-800">Votre compte est protégé</p>
              <p className="text-xs text-emerald-700 mt-0.5">
                Activée le {status.enabled_at ? new Date(status.enabled_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '—'}
                {' · '}{status.recovery_codes_remaining} code{status.recovery_codes_remaining > 1 ? 's' : ''} de secours restant{status.recovery_codes_remaining > 1 ? 's' : ''}
              </p>
            </div>
            {status.recovery_codes_remaining <= 3 && (
              <p className="mt-3 text-sm text-amber-700">Il vous reste peu de codes de secours : pensez à en générer de nouveaux.</p>
            )}
            <div className="mt-6 flex flex-wrap gap-3">
              <button type="button" onClick={() => reset('regenerate')} className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer">
                Générer de nouveaux codes de secours
              </button>
              <button type="button" onClick={() => reset('disable')} className="rounded-lg border border-red-200 bg-white px-4 py-2.5 text-sm font-medium text-red-600 hover:bg-red-50 cursor-pointer">
                Désactiver
              </button>
            </div>
          </div>
        )}

        {step === 'regenerate' && (
          <form onSubmit={regenerateCodes} className="max-w-md space-y-4">
            <p className="text-sm text-gray-600">Les anciens codes de secours cesseront de fonctionner. Confirmez avec un code de votre application.</p>
            <CodeInput value={code} onChange={setCode} allowRecovery />
            <div className="flex gap-3">
              <button type="button" onClick={() => reset()} className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer">Annuler</button>
              <button type="submit" disabled={busy || code.length < 6} className="flex-1 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer">
                {busy ? 'Génération...' : 'Générer'}
              </button>
            </div>
          </form>
        )}

        {step === 'disable' && (
          <form onSubmit={disableMfa} className="max-w-md space-y-4">
            <div className="rounded-xl bg-red-50 border border-red-100 p-3 text-sm text-red-700">
              Sans double authentification, votre mot de passe suffira pour accéder à votre compte.
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Mot de passe</label>
              <input type="password" required autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Code de l&apos;application ou code de secours</label>
              <CodeInput value={code} onChange={setCode} allowRecovery autoFocus={false} />
            </div>
            <div className="flex gap-3">
              <button type="button" onClick={() => reset()} className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer">Annuler</button>
              <button type="submit" disabled={busy || !password || code.length < 6} className="flex-1 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer">
                {busy ? 'Désactivation...' : 'Désactiver la double authentification'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
