// Session de l'utilisateur : restauration au chargement, connexion, déconnexion.
import { useQueryClient } from '@tanstack/react-query';
import i18n, { applyLanguage, savedLanguage } from '../i18n';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  api, isSharedDevice, SessionUnavailable, onAssistanceEnded, onSessionExpired, refreshSession, sessionEndReason, setAccessToken, setAssistanceToken,
  setSessionInfo, setSharedDevice,
} from '../api/client';
import type { AssistanceSession, LoginSession, MfaChallenge, MfaSetup, User } from '../api/types';
import { markActivity } from '../lib/activity';
import { disablePush } from '../lib/push';
import { AuthContext, type AssistanceState } from './session';

// Langue à la connexion : celle choisie sur cet appareil (page de connexion)
// est enregistrée dans le compte ; sinon l'appareil prend celle du compte.
async function syncLanguage(user: User): Promise<User> {
  const chosen = savedLanguage();
  if (!chosen) {
    applyLanguage(user.locale);
    return user;
  }
  if (chosen === user.locale) return user;
  return api<User>('/auth/me', { method: 'PATCH', body: { locale: chosen } }).catch(() => user);
}

// Au chargement : quelques essais si le serveur ne répond pas (redémarrage,
// réseau qui revient), avant d'abandonner
async function restore(): Promise<boolean> {
  for (const wait of [1_000, 3_000]) {
    try {
      return await refreshSession();
    } catch (error) {
      if (!(error instanceof SessionUnavailable)) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  return refreshSession();
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [sharedDevice, setShared] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [assistance, setAssistance] = useState<AssistanceState | null>(null);
  const [platformNotice, setPlatformNotice] = useState<string | null>(null);

  const leaveAssistance = useCallback((message?: string) => {
    setAssistanceToken(null);
    setAssistance(null);
    queryClient.clear();
    setPlatformNotice(message ?? null);
  }, [queryClient]);

  const startAssistance = useCallback(async (grantId: string) => {
    const session = await api<AssistanceSession>(`/platform/assistance/${grantId}/start`, { method: 'POST' });
    queryClient.clear();
    setAssistanceToken(session.accessToken);
    setPlatformNotice(null);
    setAssistance({ grantId, residence: session.residence, expiresAt: session.expiresAt });
  }, [queryClient]);

  // Fin prévue de l'accès : retour au tableau de bord de la plateforme
  useEffect(() => {
    if (!assistance) return;
    const ms = Date.parse(assistance.expiresAt) - Date.now();
    const timer = setTimeout(() => leaveAssistance(i18n.t('shell.assistance.expired')), Math.max(0, Math.min(ms, 2 ** 31 - 1)));
    return () => clearTimeout(timer);
  }, [assistance, leaveAssistance]);

  useEffect(() => {
    onAssistanceEnded((message) => leaveAssistance(message));
  }, [leaveAssistance]);

  const clear = useCallback(() => {
    setAccessToken(null);
    setAssistanceToken(null);
    setAssistance(null);
    setSharedDevice(false);
    setSessionInfo(null);
    setUser(null);
    setShared(false);
    queryClient.clear();
  }, [queryClient]);

  // Au chargement : le cookie de session (s'il existe) redonne un jeton d'accès
  useEffect(() => {
    onSessionExpired(() => {
      const reason = sessionEndReason();
      clear();
      setNotice(i18n.t(reason === 'session_idle' ? 'auth.session.idle' : reason === 'session_max' ? 'auth.session.max' : 'auth.session.expired'));
    });
    let cancelled = false;
    (async () => {
      try {
        if (await restore()) {
          const me = await api<User>('/auth/me');
          if (!cancelled) {
            setShared(isSharedDevice());
            setUser(await syncLanguage(me));
          }
        } else if (!cancelled) {
          // Retour sur la page après la fin de la session : on dit pourquoi
          const reason = sessionEndReason();
          if (reason === 'session_idle') setNotice(i18n.t('auth.session.idle'));
          if (reason === 'session_max') setNotice(i18n.t('auth.session.max'));
        }
      } catch (error) {
        // Serveur injoignable : écran de connexion avec un avis ; le cookie
        // reste valable, un rechargement plus tard rouvre la session
        if (!cancelled && error instanceof SessionUnavailable) setNotice(i18n.t('auth.session.unreachable'));
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => { cancelled = true; };
  }, [clear]);

  // Session ouverte : jeton en mémoire, utilisateur connu
  const open = useCallback((res: LoginSession) => {
    setAccessToken(res.accessToken);
    setSharedDevice(res.sharedDevice);
    setSessionInfo(res.session);
    markActivity(true);   // la connexion compte comme une action
    setShared(res.sharedDevice);
    setNotice(null);
    setUser(res.user);
    void syncLanguage(res.user).then(setUser);
  }, []);

  const login = useCallback(async (email: string, password: string, sharedDevice: boolean) => {
    const res = await api<LoginSession | MfaChallenge>('/auth/login', {
      method: 'POST', body: { email, password, session: 'cookie', sharedDevice },
    });
    if ('mfa' in res) return res;
    open(res);
    return null;
  }, [open]);

  const verifyMfa = useCallback(async (mfaToken: string, code: string) => {
    open(await api<LoginSession>('/auth/mfa/verify', { method: 'POST', body: { mfaToken, code } }));
  }, [open]);

  const setupMfa = useCallback(
    (mfaToken: string) => api<MfaSetup>('/auth/mfa/setup', { method: 'POST', body: { mfaToken } }),
    [],
  );

  const enableMfa = useCallback(async (mfaToken: string, code: string) => {
    const res = await api<LoginSession & { backupCodes: string[] }>('/auth/mfa/enable', { method: 'POST', body: { mfaToken, code } });
    // Jeton gardé dès maintenant (le cookie de session est déjà posé) ; l'écran
    // des codes de secours reste affiché jusqu'à finish()
    setAccessToken(res.accessToken);
    setSessionInfo(res.session);
    return { backupCodes: res.backupCodes, finish: () => open(res) };
  }, [open]);

  const logout = useCallback(async (reason?: string) => {
    try {
      // Plus d'avis sur cet appareil après une déconnexion volontaire
      await disablePush().catch(() => {});
      await api('/auth/logout', { method: 'POST', body: {} });
    } catch {
      // hors connexion : la session locale est fermée quand même
    } finally {
      clear();
      setNotice(reason ?? null);
    }
  }, [clear]);

  const clearPlatformNotice = useCallback(() => setPlatformNotice(null), []);
  const updateUser = useCallback((next: User) => setUser(next), []);

  // Mode assistance : l'admin voit la résidence comme sa responsable (lecture seule)
  const effectiveUser = useMemo(
    () => (user && assistance ? { ...user, role: 'responsable' as const, residenceId: assistance.residence.id } : user),
    [user, assistance],
  );

  const value = useMemo(
    () => ({
      user: effectiveUser, ready, sharedDevice, notice, login, logout, verifyMfa, setupMfa, enableMfa,
      assistance, startAssistance, leaveAssistance, platformNotice, clearPlatformNotice, updateUser,
    }),
    [effectiveUser, ready, sharedDevice, notice, login, logout, verifyMfa, setupMfa, enableMfa, assistance, startAssistance, leaveAssistance,
      platformNotice, clearPlatformNotice, updateUser],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
