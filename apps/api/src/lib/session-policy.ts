// Durée des sessions (migration 0017) : inactivité, durée maximale depuis la
// connexion, inactivité sur un appareil partagé. Réglée par l'administration
// de la plateforme ; lue à chaque connexion et à chaque renouvellement.
//
// Fin d'une session = la plus proche de :
//   dernière action de la personne + inactivité permise
//   connexion + durée maximale
// L'interface envoie l'heure de la dernière action (clic, clavier,
// défilement) à chaque renouvellement : les requêtes automatiques
// (rafraîchissement des listes chaque minute) ne prolongent pas la session.
import type { Db } from './note-view.js';

export interface SessionPolicy {
  idleMinutes: number;
  maxHours: number;
  sharedIdleMinutes: number;
}

export const DEFAULT_POLICY: SessionPolicy = { idleMinutes: 180, maxHours: 12, sharedIdleMinutes: 15 };
export const POLICY_LIMITS = {
  idleMinutes: { min: 15, max: 1440 },
  maxHours: { min: 1, max: 168 },
  sharedIdleMinutes: { min: 5, max: 240 },
};

// Lu au plus toutes les 10 s par instance de l'API ; vidé quand on le change
const CACHE_MS = 10_000;
let cached: { policy: SessionPolicy; at: number } | null = null;

export async function sessionPolicy(db: Db): Promise<SessionPolicy> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.policy;
  const row = await db.selectFrom('platform_settings')
    .select(['session_idle_minutes', 'session_max_hours', 'shared_idle_minutes'])
    .executeTakeFirst();
  const policy = row
    ? { idleMinutes: row.session_idle_minutes, maxHours: row.session_max_hours, sharedIdleMinutes: row.shared_idle_minutes }
    : DEFAULT_POLICY;
  cached = { policy, at: Date.now() };
  return policy;
}

export function forgetSessionPolicy() {
  cached = null;
}

export const idleMinutesFor = (policy: SessionPolicy, sharedDevice: boolean) =>
  (sharedDevice ? policy.sharedIdleMinutes : policy.idleMinutes);

// Fins d'une session : par inactivité, par durée maximale, et la plus proche
export function sessionEnds(policy: SessionPolicy, sharedDevice: boolean, startedAt: Date, lastActivityAt: Date) {
  const idleEnd = new Date(lastActivityAt.getTime() + idleMinutesFor(policy, sharedDevice) * 60_000);
  const maxEnd = new Date(startedAt.getTime() + policy.maxHours * 3_600_000);
  return { idleEnd, maxEnd, end: idleEnd < maxEnd ? idleEnd : maxEnd };
}
