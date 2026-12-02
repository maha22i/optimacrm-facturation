'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { getLastActivity, markActivity } from '@/lib/session-channel';
import type { ApiResponse } from '@/lib/types';

interface SessionInfo {
  idle_timeout_seconds: number;
  absolute_expires_at: string;
}

const ACTIVITY_EVENTS = ['mousedown', 'mousemove', 'keydown', 'scroll', 'touchstart', 'wheel'] as const;
const DEFAULT_IDLE_SECONDS = 30 * 60;
const WARNING_SECONDS = 60;
const CHECK_INTERVAL_MS = 5_000;
const ACTIVITY_WRITE_THROTTLE_MS = 5_000;
// Le serveur ne prolonge la session que sur des requêtes : un utilisateur qui
// lit ou saisit longuement sans appel API doit quand même la garder ouverte.
const KEEPALIVE_INTERVAL_MS = 4 * 60_000;

export default function SessionGuard() {
  const { user, logout } = useAuth();
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  const idleMsRef = useRef(DEFAULT_IDLE_SECONDS * 1000);
  const absoluteExpiryRef = useRef<number | null>(null);
  const lastWriteRef = useRef(0);
  const lastKeepAliveRef = useRef(0);
  const warningRef = useRef(false);
  const loggingOutRef = useRef(false);

  const keepAlive = useCallback(async () => {
    lastKeepAliveRef.current = Date.now();
    try {
      const res = await api.post<ApiResponse<SessionInfo>>('/auth/session/keepalive', {});
      idleMsRef.current = res.data.idle_timeout_seconds * 1000;
      absoluteExpiryRef.current = new Date(res.data.absolute_expires_at).getTime();
    } catch { /* 401 géré globalement par api.ts */ }
  }, []);

  const markActive = useCallback((force = false) => {
    const now = Date.now();
    if (!force && now - lastWriteRef.current < ACTIVITY_WRITE_THROTTLE_MS) return;
    lastWriteRef.current = now;
    markActivity(now);
    if (force || now - lastKeepAliveRef.current >= KEEPALIVE_INTERVAL_MS) keepAlive();
  }, [keepAlive]);

  const check = useCallback(() => {
    if (loggingOutRef.current) return;
    const now = Date.now();
    const idleRemaining = getLastActivity() + idleMsRef.current - now;
    const absoluteRemaining = absoluteExpiryRef.current ? absoluteExpiryRef.current - now : Infinity;
    const remaining = Math.min(idleRemaining, absoluteRemaining);

    if (remaining <= 0) {
      loggingOutRef.current = true;
      setSecondsLeft(null);
      logout(idleRemaining <= 0 ? 'idle' : 'expired');
      return;
    }
    warningRef.current = idleRemaining <= WARNING_SECONDS * 1000;
    setSecondsLeft(warningRef.current ? Math.ceil(idleRemaining / 1000) : null);
  }, [logout]);

  useEffect(() => {
    if (!user) return;
    loggingOutRef.current = false;
    // Au rechargement, l'inactivité passée n'est plus connue côté navigateur :
    // le keepalive laisse le serveur refuser (401) une session déjà expirée.
    markActive(true);
    check();

    function onActivity() {
      if (!warningRef.current) markActive();
    }
    function onVisibility() {
      if (document.visibilityState === 'visible') check();
    }

    ACTIVITY_EVENTS.forEach((evt) => window.addEventListener(evt, onActivity, { passive: true }));
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', check);
    const interval = window.setInterval(check, CHECK_INTERVAL_MS);

    return () => {
      ACTIVITY_EVENTS.forEach((evt) => window.removeEventListener(evt, onActivity));
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', check);
      window.clearInterval(interval);
    };
  }, [user, markActive, keepAlive, check]);

  useEffect(() => {
    if (!user) setSecondsLeft(null);
  }, [user]);

  if (!user || secondsLeft === null) return null;

  function stayConnected() {
    warningRef.current = false;
    markActive(true);
    setSecondsLeft(null);
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-gray-900/50 backdrop-blur-sm px-4">
      <div role="alertdialog" aria-modal="true" aria-labelledby="session-timeout-title" className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-50">
          <svg className="h-6 w-6 text-amber-500" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
          </svg>
        </div>
        <h2 id="session-timeout-title" className="text-center text-lg font-semibold text-gray-900">
          Session inactive
        </h2>
        <p className="mt-2 text-center text-sm text-gray-500">
          Pour votre sécurité, vous serez déconnecté dans{' '}
          <span className="font-semibold text-gray-900 tabular-nums">{secondsLeft} s</span>.
        </p>
        <div className="mt-6 flex gap-3">
          <button
            onClick={() => { loggingOutRef.current = true; setSecondsLeft(null); logout(); }}
            className="flex-1 rounded-lg border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
          >
            Se déconnecter
          </button>
          <button
            onClick={stayConnected}
            autoFocus
            className="flex-1 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors cursor-pointer"
          >
            Rester connecté
          </button>
        </div>
      </div>
    </div>
  );
}
