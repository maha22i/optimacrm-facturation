'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';

const SETTINGS_URL = '/dashboard/parametres?section=mfa';

const ShieldIcon = ({ className }: { className: string }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" strokeWidth={1.7} stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m0-10.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.75c0 5.592 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.57-.598-3.75h-.152c-3.196 0-6.1-1.25-8.25-3.286Zm0 13.036h.008v.008H12v-.008Z" />
  </svg>
);

/** Fenêtre affichée juste après la connexion, puis bandeau, tant que la 2FA n'est pas activée. */
export function MfaReminderModal() {
  const { user, mfaReminder, setMfaReminder } = useAuth();
  const router = useRouter();

  if (!user || user.mfa_enabled || mfaReminder !== 'modal') return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-gray-900/50 p-4 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="mfa-reminder-title" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
          <ShieldIcon className="h-6 w-6" />
        </div>
        <h2 id="mfa-reminder-title" className="text-lg font-bold text-gray-900">Protégez votre compte</h2>
        <p className="mt-2 text-sm leading-relaxed text-gray-600">
          La double authentification n&apos;est pas encore activée. Avec Google Authenticator ou Microsoft Authenticator,
          un code à 6 chiffres sera demandé à chaque connexion : votre mot de passe seul ne suffira plus à accéder à vos factures.
        </p>
        <p className="mt-2 text-xs text-gray-400">Cela prend moins d&apos;une minute.</p>
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={() => setMfaReminder('banner')}
            className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
          >
            Plus tard
          </button>
          <button
            type="button"
            onClick={() => { setMfaReminder('hidden'); router.push(SETTINGS_URL); }}
            className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 cursor-pointer"
          >
            Activer maintenant
          </button>
        </div>
      </div>
    </div>
  );
}

export function MfaReminderBanner() {
  const { user, mfaReminder, setMfaReminder } = useAuth();
  const pathname = usePathname();

  if (!user || user.mfa_enabled || mfaReminder !== 'banner' || pathname === '/dashboard/parametres') return null;

  return (
    <div className="mb-4 flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
      <ShieldIcon className="h-5 w-5 shrink-0 text-amber-600" />
      <p className="flex-1 text-sm text-amber-800">
        <span className="font-semibold">Double authentification non activée.</span>{' '}
        Sécurisez l&apos;accès à votre compte en moins d&apos;une minute.
      </p>
      <Link href={SETTINGS_URL} className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700">
        Activer
      </Link>
      <button
        type="button"
        onClick={() => setMfaReminder('hidden')}
        aria-label="Masquer le rappel"
        className="shrink-0 rounded-md p-1 text-amber-600 hover:bg-amber-100 cursor-pointer"
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
      </button>
    </div>
  );
}
