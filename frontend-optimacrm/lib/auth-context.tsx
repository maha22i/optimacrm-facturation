'use client';

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
  type ReactNode,
} from 'react';
import { api, ApiError, isTenantSuspended, resetTenantSuspended, SESSION_EXPIRED_EVENT } from './api';
import { isDeletePermission, type User, type ApiResponse, type PermissionKey } from './types';
import { broadcastLogout, markActivity, onRemoteLogout, setLogoutReason } from './session-channel';
import { clearAllDrafts } from './draft-store';

export type LogoutReason = 'idle' | 'expired';

// Clés écrites par d'anciennes versions : supprimées des navigateurs existants.
const LEGACY_STORAGE_KEYS = [
  'auth_active', 'auth_logout', 'last_activity',
  'optimacrm_devis_nouveau_draft', 'optimacrm_client_draft',
];

function purgeLegacyStorage() {
  try {
    LEGACY_STORAGE_KEYS.forEach((k) => localStorage.removeItem(k));
    ['logout_reason', 'clients-list-scroll'].forEach((k) => sessionStorage.removeItem(k));
  } catch { /* ignore */ }
}

function startSession() {
  markActivity();
  setLogoutReason(null);
}

// Rappel d'activation de la 2FA, gardé en mémoire uniquement : fenêtre juste
// après une connexion, puis bandeau jusqu'à ce que l'utilisateur le ferme.
export type MfaReminder = 'modal' | 'banner' | 'hidden';

export type LoginResult = { mfaRequired: false } | { mfaRequired: true; mfaToken: string };

interface AuthState {
  user: User | null;
  isLoading: boolean;
  // Détecté via le coupe-circuit d'api.ts (403 "Compte suspendu"). Distinct
  // de "déconnecté" : on n'a pas forcément de `user` chargé (le tout premier
  // appel /auth/profile peut lui-même échouer en 403 si le tenant était déjà
  // suspendu avant ce chargement), mais l'écran dédié n'en a pas besoin.
  tenantSuspended: boolean;
  mfaReminder: MfaReminder;
}

interface AuthContextType extends AuthState {
  login: (email: string, password: string) => Promise<LoginResult>;
  verifyMfa: (mfaToken: string, code: string) => Promise<void>;
  setMfaReminder: (value: MfaReminder) => void;
  register: (data: { email: string; password: string; first_name: string; last_name: string }) => Promise<void>;
  logout: (reason?: LogoutReason) => Promise<void>;
  refreshUser: () => Promise<void>;
  hasPermission: (...perms: PermissionKey[]) => boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    isLoading: true,
    tenantSuspended: false,
    mfaReminder: 'banner',
  });

  const refreshUser = useCallback(async () => {
    if (typeof window === 'undefined') return;
    try {
      const res = await api.get<ApiResponse<User>>('/auth/profile');
      setState((s) => ({ ...s, user: res.data, isLoading: false, tenantSuspended: false }));
    } catch (err) {
      // Cookie présent mais session refusée par le serveur : on le purge, sinon
      // le middleware Next continuerait de rediriger /login vers /dashboard.
      if (err instanceof ApiError && (err.status === 401 || (err.status === 403 && !isTenantSuspended()))) {
        try { await api.post('/auth/logout', {}); } catch { /* ignore */ }
      }
      // Si le tenant est déjà suspendu au moment de ce chargement (ex. reload
      // de page), /auth/profile échoue en 403 "Compte suspendu" et le flag
      // module-level d'api.ts est déjà à jour de façon synchrone à ce stade
      // (mis à jour avant le throw). On distingue ce cas d'une vraie
      // déconnexion : pas de `user`, mais on signale `tenantSuspended`
      // pour que les layouts affichent l'écran dédié plutôt qu'un blanc.
      const suspended = isTenantSuspended();
      setState((s) => ({ ...s, user: null, isLoading: false, tenantSuspended: suspended }));
    }
  }, []);

  useEffect(() => {
    purgeLegacyStorage();
    refreshUser();
  }, [refreshUser]);

  // Prévient en live (sans reload) si la suspension est détectée pendant que
  // l'utilisateur est déjà dans l'app — ex. un super-admin suspend le tenant
  // pendant que l'un de ses utilisateurs navigue. Le prochain poll/fetch qui
  // échoue déclenche cet event depuis api.ts.
  useEffect(() => {
    function handleTenantSuspended() {
      setState((s) => ({ ...s, isLoading: false, tenantSuspended: true }));
    }
    window.addEventListener('tenant-suspended', handleTenantSuspended);
    return () => window.removeEventListener('tenant-suspended', handleTenantSuspended);
  }, []);

  const login = async (email: string, password: string): Promise<LoginResult> => {
    // Repart propre : si une session précédente dans cet onglet avait laissé
    // le coupe-circuit armé, il ne doit pas bloquer cette nouvelle tentative
    // (la requête /auth/login elle-même serait sinon court-circuitée).
    resetTenantSuspended();
    const res = await api.post<ApiResponse<{ user?: User; mfa_required?: boolean; mfa_token?: string }>>(
      '/auth/login',
      { email, password },
    );
    if (res.data.mfa_required && res.data.mfa_token) {
      return { mfaRequired: true, mfaToken: res.data.mfa_token };
    }
    openSession(res.data.user as User);
    return { mfaRequired: false };
  };

  const verifyMfa = async (mfaToken: string, code: string) => {
    const res = await api.post<ApiResponse<{ user: User }>>('/auth/login/mfa', { mfa_token: mfaToken, code });
    openSession(res.data.user);
  };

  function openSession(user: User) {
    startSession();
    setState({
      user,
      isLoading: false,
      tenantSuspended: false,
      mfaReminder: user.mfa_enabled ? 'hidden' : 'modal',
    });
  }

  const register = async (data: { email: string; password: string; first_name: string; last_name: string }) => {
    resetTenantSuspended();
    const res = await api.post<ApiResponse<{ user: User }>>('/auth/register', data);
    openSession(res.data.user);
  };

  const setMfaReminder = useCallback((value: MfaReminder) => {
    setState((s) => ({ ...s, mfaReminder: value }));
  }, []);

  const clearLocalSession = useCallback((reason?: LogoutReason) => {
    resetTenantSuspended();
    clearAllDrafts();
    setLogoutReason(reason ?? null);
    setState({ user: null, isLoading: false, tenantSuspended: false, mfaReminder: 'banner' });
  }, []);

  const logout = useCallback(async (reason?: LogoutReason) => {
    // Le nettoyage local (état + redirection) doit se faire quoi qu'il
    // arrive, même si l'appel serveur échoue ou ne part jamais (le coupe-
    // circuit d'api.ts laisse volontairement passer /auth/logout, mais on
    // ne dépend pas de son succès ici).
    try { await api.post('/auth/logout', {}); } catch { /* ignore */ }
    broadcastLogout();
    clearLocalSession(reason);
  }, [clearLocalSession]);

  const userRef = useRef<User | null>(null);
  useEffect(() => {
    userRef.current = state.user;
  }, [state.user]);

  useEffect(() => {
    function handleSessionExpired() {
      if (userRef.current) logout('expired');
    }
    const unsubscribe = onRemoteLogout(() => {
      if (userRef.current) clearLocalSession();
    });
    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
    return () => {
      window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
      unsubscribe();
    };
  }, [logout, clearLocalSession]);

  const hasPermission = useCallback((...perms: PermissionKey[]) => {
    if (!state.user) return false;

    // Une permission destructive (suppression, modification du numéro de
    // contrat) n'est jamais héritée d'un rôle : elle doit figurer
    // explicitement dans `permissions`. Même logique que le middleware
    // checkPermission côté backend, qui reste la seule barrière qui compte.
    const destructive = perms.some(isDeletePermission);

    if (!destructive) {
      if (state.user.role === 'admin') return true;
      if (state.user.role === 'admin_technique') {
        const adminTechPerms = new Set([
          'tickets_read', 'tickets_write', 'tickets_admin', 'techniciens_manage',
          'clients_read', 'parc_read', 'dashboard', 'users_manage',
        ]);
        const allAllowed = perms.every(p => adminTechPerms.has(p));
        if (allAllowed) return true;
      }
    }

    const userPerms = state.user.permissions || [];
    return perms.some(p => userPerms.includes(p));
  }, [state.user]);

  return (
    <AuthContext.Provider value={{ ...state, login, verifyMfa, setMfaReminder, register, logout, refreshUser, hasPermission }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
