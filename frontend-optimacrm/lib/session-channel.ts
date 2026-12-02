import type { LogoutReason } from './auth-context';

// État de session propre à l'onglet, gardé en mémoire uniquement : rien n'est
// écrit dans le localStorage / sessionStorage. Les autres onglets sont tenus à
// jour via BroadcastChannel (déconnexion et dernière activité).

type SessionMessage = { type: 'logout' } | { type: 'activity'; at: number };

let channel: BroadcastChannel | null = null;
let lastActivity = Date.now();
let logoutReason: LogoutReason | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!channel) {
    channel = new BroadcastChannel('optimacrm-session');
    channel.addEventListener('message', (e: MessageEvent<SessionMessage>) => {
      if (e.data?.type === 'activity' && e.data.at > lastActivity) lastActivity = e.data.at;
    });
  }
  return channel;
}

export function getLastActivity(): number {
  getChannel();
  return lastActivity;
}

export function markActivity(at = Date.now()) {
  lastActivity = at;
  getChannel()?.postMessage({ type: 'activity', at } satisfies SessionMessage);
}

export function broadcastLogout() {
  getChannel()?.postMessage({ type: 'logout' } satisfies SessionMessage);
}

export function onRemoteLogout(callback: () => void): () => void {
  const ch = getChannel();
  if (!ch) return () => {};
  const handler = (e: MessageEvent<SessionMessage>) => {
    if (e.data?.type === 'logout') callback();
  };
  ch.addEventListener('message', handler);
  return () => ch.removeEventListener('message', handler);
}

export function setLogoutReason(reason: LogoutReason | null) {
  logoutReason = reason;
}

export function consumeLogoutReason(): LogoutReason | null {
  const reason = logoutReason;
  logoutReason = null;
  return reason;
}
