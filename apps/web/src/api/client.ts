// Client HTTP de l'API.
//
// Session :
//   * Jeton d'accès (15 min) : en mémoire seulement, jamais dans localStorage.
//   * Jeton de rafraîchissement : cookie httpOnly posé par l'API (mode
//     « cookie »), illisible ici. Un rechargement de page restaure la session
//     par POST /auth/refresh.
//   * Un 401 déclenche un seul rafraîchissement puis rejoue la requête.
//     Seul un refus de l'API ferme la session : une coupure réseau ou une
//     erreur du serveur pendant le rafraîchissement la garde (SessionUnavailable).
//     Plusieurs onglets ne rafraîchissent jamais en même temps (Web Locks) :
//     présenter deux fois le même jeton ferait révoquer toutes les sessions.
//   * Durée : le renouvellement envoie l'heure de la dernière action de la
//     personne (lib/activity.ts). L'API ferme la session après la période
//     d'inactivité ou la durée maximale réglées par l'administration de la
//     plateforme ; l'interface affiche les avertissements (IdleLogout).

import i18n, { currentLanguage } from '../i18n';
import { API_ERRORS_EN } from '../i18n/api-errors';
import { lastActivity } from '../lib/activity';

// Messages de l'API : rédigés en français par le serveur. Interface en
// anglais : message traduit d'après le code d'erreur (i18n/api-errors.ts),
// sinon celui du serveur.
function translateError(code: string, serverMessage: string): string {
  return currentLanguage() === 'en' ? API_ERRORS_EN[code] ?? serverMessage : serverMessage;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let accessToken: string | null = null;
let sharedDevice = false;           // session ouverte avec « appareil partagé » (selon l'API)
let refreshing: Promise<boolean> | null = null;
// Durée de la session en cours, d'après l'API (connexion et renouvellements)
export interface SessionInfo {
  idleMinutes: number;
  maxEndsAt: string;
}
let session: SessionInfo | null = null;
// Raison du dernier refus de renouvellement (session_idle, session_max…)
let endedBecause: string | null = null;
let onSessionLost: () => void = () => {};
// Accès d'assistance (admin plateforme) : jeton de consultation d'une
// résidence, en mémoire seulement. Utilisé pour toutes les requêtes sauf
// /auth/* et /platform/* (qui gardent le jeton de l'admin).
let assistanceToken: string | null = null;
let onAssistanceLost: (message: string) => void = () => {};

export function setAssistanceToken(token: string | null) {
  assistanceToken = token;
}

// Appelé quand l'accès d'assistance est retiré ou terminé
export function onAssistanceEnded(handler: (message: string) => void) {
  onAssistanceLost = handler;
}

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function setSharedDevice(value: boolean) {
  sharedDevice = value;
}

// Appareil partagé : période d'inactivité plus courte (IdleLogout)
export const isSharedDevice = () => sharedDevice;

export function setSessionInfo(value: SessionInfo | null) {
  session = value;
}
export const sessionInfo = () => session;
export const sessionEndReason = () => endedBecause;

// Appelé quand la session ne peut pas être renouvelée (retour à la connexion)
export function onSessionExpired(handler: () => void) {
  onSessionLost = handler;
}

// Le serveur n'a pas pu répondre (réseau coupé, erreur 5xx, trop de
// requêtes) : la session n'est PAS perdue, on réessaiera plus tard.
export class SessionUnavailable extends Error {}

// Vrai : session renouvelée. Faux : refusée par l'API (session terminée,
// jeton inconnu ou révoqué). SessionUnavailable : impossible de savoir.
async function doRefresh(): Promise<boolean> {
  const at = lastActivity();
  let res: Response;
  try {
    res = await fetch('/api/auth/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(at > 0 ? { lastActivityAt: new Date(at).toISOString() } : {}),
      credentials: 'same-origin',
    });
  } catch {
    throw new SessionUnavailable('network');
  }
  if (res.status === 429 || res.status >= 500) throw new SessionUnavailable(String(res.status));
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { error?: string } | null;
    endedBecause = body?.error ?? null;
    accessToken = null;
    session = null;
    return false;
  }
  const body = await res.json() as { accessToken: string; sharedDevice?: boolean; session?: SessionInfo };
  accessToken = body.accessToken;
  sharedDevice = body.sharedDevice ?? false;
  session = body.session ?? null;
  endedBecause = null;
  return true;
}

// Un seul renouvellement à la fois, dans cet onglet et entre les onglets.
// Rejette avec SessionUnavailable si le serveur n'a pas pu répondre.
export function refreshSession(): Promise<boolean> {
  refreshing ??= (
    'locks' in navigator
      ? navigator.locks.request('session-refresh', doRefresh)
      : doRefresh()
  ).finally(() => { refreshing = null; });
  return refreshing;
}

type Query = Record<string, string | number | boolean | null | undefined>;

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT';
  body?: unknown;
  query?: Query;
  // Fichier envoyé tel quel (documents joints), avec son type
  file?: Blob;
  // Réponse lue comme un fichier (téléchargement) plutôt qu'en JSON
  asBlob?: boolean;
}

function buildUrl(path: string, query?: Query) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const qs = params.toString();
  return `/api${path}${qs ? `?${qs}` : ''}`;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const assisted = assistanceToken !== null && !path.startsWith('/auth/') && !path.startsWith('/platform/');
  // Assistance : lecture seule (l'API refuse aussi) — message clair, sans appel
  if (assisted && (options.method ?? 'GET') !== 'GET') {
    throw new ApiError(403, 'assistance_read_only', i18n.t('common.assistanceReadOnly'));
  }
  const send = () => fetch(buildUrl(path, options.query), {
    method: options.method ?? 'GET',
    credentials: 'same-origin',
    headers: {
      ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(options.file ? { 'content-type': options.file.type } : {}),
      ...(assisted ? { authorization: `Bearer ${assistanceToken}` }
        : accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
    },
    body: options.file ?? (options.body !== undefined ? JSON.stringify(options.body) : undefined),
  });

  let res: Response;
  try {
    res = await send();
  } catch {
    throw new ApiError(0, 'network', i18n.t('common.network'));
  }

  if (res.status === 401 && assisted) {
    const body = await res.json().catch(() => null) as { message?: string } | null;
    const message = translateError('assistance_ended', body?.message ?? i18n.t('common.assistanceEnded'));
    assistanceToken = null;
    onAssistanceLost(message);
    throw new ApiError(401, 'assistance_ended', message);
  }

  if (res.status === 401 && !path.startsWith('/auth/')) {
    let renewed: boolean;
    try {
      renewed = await refreshSession();
    } catch {
      // Réseau coupé ou serveur en difficulté : on garde la session, la
      // requête échoue comme une erreur réseau (nouvel essai plus tard)
      throw new ApiError(0, 'network', i18n.t('common.network'));
    }
    if (renewed) {
      res = await send();
    } else {
      onSessionLost();
    }
  }

  if (!res.ok) {
    const body = await res.json().catch(() => null) as { error?: string; message?: string } | null;
    const code = body?.error ?? 'error';
    throw new ApiError(res.status, code, translateError(code, body?.message ?? i18n.t('common.httpError', { status: res.status })));
  }
  if (res.status === 204) return undefined as T;
  if (options.asBlob) return res.blob() as Promise<T>;
  return res.json() as Promise<T>;
}
