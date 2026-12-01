// Durée des sessions (migration 0017, lib/session-policy.ts) : fin après une
// période d'inactivité (mesurée sur les actions de la personne, envoyées par
// l'interface), durée maximale depuis la connexion, appareil partagé, réglage
// par l'administration de la plateforme (appliqué aux sessions ouvertes).
//
// Les réglages sont communs à toute la plateforme : chaque test qui les
// change les remet aux valeurs par défaut (finally) et ne raccourcit jamais
// assez pour gêner les autres fichiers (leurs sessions sont actives).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app.js';
import { DEFAULT_POLICY } from '../src/lib/session-policy.js';
import { hashToken } from '../src/lib/tokens.js';
import { buildTestApp, caller, loginAll, PASSWORD, passwordLogin } from './helpers.js';

let app: App;
let call: ReturnType<typeof caller>;

beforeAll(async () => {
  app = await buildTestApp();
  call = caller(app, await loginAll(app, ['admin', 'responsable', 'prepose1']));
});

afterAll(async () => {
  await app.close();
});

// Connexion en mode « jeton » (le jeton de rafraîchissement est dans la réponse)
async function session(email = 'prepose3@exemple.test', extra: object = {}) {
  const res = await passwordLogin(app, email, PASSWORD, extra);
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as { refreshToken: string; sharedDevice: boolean; session: { idleMinutes: number; maxEndsAt: string } };
}

const refresh = (refreshToken: string, lastActivityAt?: string) =>
  app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken, ...(lastActivityAt ? { lastActivityAt } : {}) } });

// Recule la connexion ou la dernière action d'une session (simule le temps qui passe)
async function age(refreshToken: string, values: { startedMinutesAgo?: number; activityMinutesAgo?: number }) {
  const ago = (m: number) => new Date(Date.now() - m * 60_000);
  await app.db.updateTable('refresh_tokens').set({
    ...(values.startedMinutesAgo !== undefined ? { session_started_at: ago(values.startedMinutesAgo) } : {}),
    ...(values.activityMinutesAgo !== undefined ? { last_activity_at: ago(values.activityMinutesAgo) } : {}),
  }).where('token_hash', '=', hashToken(refreshToken)).execute();
}

const row = (refreshToken: string) => app.db.selectFrom('refresh_tokens')
  .select(['session_started_at', 'last_activity_at', 'expires_at', 'revoked_at'])
  .where('token_hash', '=', hashToken(refreshToken)).executeTakeFirstOrThrow();

describe('inactivité', () => {
  it('3 h sans action : la session se termine, même si l’onglet interroge l’API', async () => {
    const s = await session();
    expect(s.session.idleMinutes).toBe(DEFAULT_POLICY.idleMinutes);
    await age(s.refreshToken, { activityMinutesAgo: DEFAULT_POLICY.idleMinutes + 1 });
    // L'interface envoie l'heure de la dernière action : elle aussi trop ancienne
    const res = await refresh(s.refreshToken, new Date(Date.now() - (DEFAULT_POLICY.idleMinutes + 1) * 60_000).toISOString());
    expect(res.statusCode).toBe(401);
    expect(res.json().error).toBe('session_idle');
    expect((await row(s.refreshToken)).revoked_at).not.toBeNull();
    const logged = await app.db.selectFrom('audit_log').select('action').where('action', '=', 'session_idle').execute();
    expect(logged.length).toBeGreaterThanOrEqual(1);
  });

  it('une action récente prolonge la session ; la connexion d’origine est reportée', async () => {
    const s = await session();
    await age(s.refreshToken, { startedMinutesAgo: 120, activityMinutesAgo: 170 });
    const tenMinutesAgo = new Date(Date.now() - 10 * 60_000);
    const res = await refresh(s.refreshToken, tenMinutesAgo.toISOString());
    expect(res.statusCode, res.body).toBe(200);
    const next = await row(res.json().refreshToken);
    expect(Math.abs(next.last_activity_at.getTime() - tenMinutesAgo.getTime())).toBeLessThan(2000);
    expect(Date.now() - next.session_started_at.getTime()).toBeGreaterThan(119 * 60_000);   // pas remise à zéro
    // Fin : 3 h après la dernière action
    expect(Math.abs(next.expires_at.getTime() - (tenMinutesAgo.getTime() + DEFAULT_POLICY.idleMinutes * 60_000))).toBeLessThan(2000);
  });

  it('heure d’action dans le futur : ramenée à maintenant ; plus ancienne que la dernière connue : ignorée', async () => {
    const s = await session();
    const future = await refresh(s.refreshToken, new Date(Date.now() + 86_400_000).toISOString());
    expect(future.statusCode).toBe(200);
    const a = await row(future.json().refreshToken);
    expect(a.last_activity_at.getTime()).toBeLessThanOrEqual(Date.now());
    const older = await refresh(future.json().refreshToken, new Date(Date.now() - 3_600_000).toISOString());
    const b = await row(older.json().refreshToken);
    expect(b.last_activity_at.getTime()).toBe(a.last_activity_at.getTime());
  });

  it('appareil partagé : 15 minutes sans action', async () => {
    const s = await session('prepose1@exemple.test', { sharedDevice: true });
    expect(s.sharedDevice).toBe(true);
    expect(s.session.idleMinutes).toBe(DEFAULT_POLICY.sharedIdleMinutes);
    await age(s.refreshToken, { activityMinutesAgo: DEFAULT_POLICY.sharedIdleMinutes + 1 });
    expect((await refresh(s.refreshToken)).json().error).toBe('session_idle');
  });
});

describe('durée maximale', () => {
  it('12 h après la connexion : terminée, même active', async () => {
    const s = await session();
    expect(Date.parse(s.session.maxEndsAt) - Date.now()).toBeGreaterThan(11.9 * 3_600_000);
    await age(s.refreshToken, { startedMinutesAgo: DEFAULT_POLICY.maxHours * 60 + 1 });
    const res = await refresh(s.refreshToken, new Date().toISOString());
    expect(res.statusCode).toBe(401);
    expect(res.json().error).toBe('session_max');
  });

  it('session fermée par le serveur (expires_at dépassé) : refusée sans alerte de vol', async () => {
    const s = await session();
    await app.db.updateTable('refresh_tokens').set({ expires_at: new Date(Date.now() - 1000) })
      .where('token_hash', '=', hashToken(s.refreshToken)).execute();
    expect((await refresh(s.refreshToken)).json().error).toBe('invalid_refresh_token');
  });
});

describe('réglages de la plateforme', () => {
  it('lecture, validation, enregistrement audité ; réservé à l’administration de la plateforme', async () => {
    const res = await call('admin', 'GET', '/platform/session-policy');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ defaults: DEFAULT_POLICY, limits: { idleMinutes: { min: 15 } } });
    expect((await call('responsable', 'GET', '/platform/session-policy')).statusCode).toBe(403);
    expect((await call('prepose1', 'PUT', '/platform/session-policy', DEFAULT_POLICY)).statusCode).toBe(403);

    expect((await call('admin', 'PUT', '/platform/session-policy', { ...DEFAULT_POLICY, idleMinutes: 5 })).json().error).toBe('invalid_session_policy');
    expect((await call('admin', 'PUT', '/platform/session-policy', { idleMinutes: 600, maxHours: 8, sharedIdleMinutes: 15 })).json().error)
      .toBe('invalid_session_policy');   // inactivité plus longue que la durée maximale

    try {
      const saved = await call('admin', 'PUT', '/platform/session-policy', { idleMinutes: 240, maxHours: 14, sharedIdleMinutes: 20 });
      expect(saved.statusCode, saved.body).toBe(200);
      expect(saved.json()).toMatchObject({ policy: { idleMinutes: 240, maxHours: 14, sharedIdleMinutes: 20 }, updatedBy: { lastName: 'Plateforme' } });
      const s = await session();
      expect(s.session.idleMinutes).toBe(240);
      const audit = await app.db.selectFrom('audit_log').select('details')
        .where('entity', '=', 'session_policy').orderBy('at', 'desc').executeTakeFirstOrThrow();
      expect(audit.details).toMatchObject({ after: { idleMinutes: 240 } });
    } finally {
      await call('admin', 'PUT', '/platform/session-policy', DEFAULT_POLICY);
    }
  });

  it('un réglage plus court s’applique aux sessions ouvertes au renouvellement', async () => {
    const s = await session();
    await age(s.refreshToken, { activityMinutesAgo: 25 });
    try {
      await call('admin', 'PUT', '/platform/session-policy', { ...DEFAULT_POLICY, idleMinutes: 20 });
      expect((await refresh(s.refreshToken)).json().error).toBe('session_idle');
    } finally {
      await call('admin', 'PUT', '/platform/session-policy', DEFAULT_POLICY);
    }
  });
});
