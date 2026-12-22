// Transaction de résidence pour chaque route (option C, lib/rls.ts) :
// request.db, COMMIT avant la réponse, annulation complète sur erreur,
// SAVEPOINT pour les blocs atomiques, keepWrites, actions après le COMMIT,
// et aucune route de résidence qui passerait à côté (app.db).
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app.js';
import { authenticate } from '../src/auth.js';
import { badRequest } from '../src/lib/errors.js';
import { afterCommit, keepWrites, transaction, withResidence } from '../src/lib/rls.js';
import { bearer, buildTestApp, loginAs, RESIDENCE_A } from './helpers.js';

let app: App;
let token: string;
const committed: string[] = [];   // actions afterCommit exécutées

// Catégorie témoin : écrite par les routes de test, relue ensuite
const marker = () => `rls-${crypto.randomUUID().slice(0, 8)}`;
const insertMarker = (db: App['db'] | Parameters<Parameters<typeof transaction>[1]>[0], label: string) =>
  db.insertInto('note_categories').values({ residence_id: RESIDENCE_A, label, sort_order: 999 }).execute();
const exists = (label: string) => withResidence(app.db, RESIDENCE_A, async (db) =>
  (await db.selectFrom('note_categories').select('id').where('label', '=', label).executeTakeFirst()) !== undefined);

beforeAll(async () => {
  app = await buildTestApp();
  const opts = { preHandler: authenticate };
  app.get('/test/rls/context', opts, async (request) => {
    const { rows: [r] } = await sql<{ residence: string }>`
      SELECT current_setting('app.residence_id') AS residence`.execute(request.db);
    return { residence: r!.residence, inTransaction: request.db.isTransaction };
  });
  app.post<{ Body: { label: string; mode: string } }>('/test/rls/write', opts, async (request, reply) => {
    const { label, mode } = request.body;
    await insertMarker(request.db, label);
    afterCommit(() => committed.push(label));
    if (mode === 'throw') throw badRequest('test_failure', 'Échec voulu.');
    if (mode === 'keep') throw keepWrites(badRequest('test_failure', 'Échec voulu, écriture gardée.'));
    if (mode === 'send-then-throw') {
      reply.code(201).send({ label });
      throw badRequest('test_failure', 'Échec après reply.send().');
    }
    return reply.code(201).send({ label });
  });
  app.post<{ Body: { label: string } }>('/test/rls/savepoint', opts, async (request) => {
    const { label } = request.body;
    // Bloc atomique qui échoue : seul ce bloc est annulé, la route continue
    await transaction(request.db, async (trx) => {
      await insertMarker(trx, `${label}-annule`);
      throw new Error('bloc annulé');
    }).catch(() => undefined);
    await insertMarker(request.db, label);
    return { ok: true };
  });
  token = await loginAs(app, 'prepose1@exemple.test');
});

afterAll(async () => { await app.close(); });

const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload, headers: bearer(token) });

describe('transaction de résidence par route', () => {
  it('request.db est une transaction réglée sur la résidence de la personne connectée', async () => {
    const res = await app.inject({ method: 'GET', url: '/test/rls/context', headers: bearer(token) });
    expect(res.json()).toEqual({ residence: RESIDENCE_A, inTransaction: true });
  });

  it('route publique : la base, sans résidence ni transaction', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
  });

  it('succès : COMMIT, puis réponse (reply.send retenu) et actions afterCommit', async () => {
    const label = marker();
    const res = await post('/test/rls/write', { label, mode: 'ok' });
    expect(res.statusCode).toBe(201);
    expect(await exists(label)).toBe(true);
    expect(committed).toContain(label);
  });

  it('erreur : tout ce que la route a écrit est annulé, aucune action afterCommit', async () => {
    const label = marker();
    const res = await post('/test/rls/write', { label, mode: 'throw' });
    expect(res.json().error).toBe('test_failure');
    expect(await exists(label)).toBe(false);
    expect(committed).not.toContain(label);
  });

  it('reply.send() puis erreur : la réponse envoyée est l’erreur, pas le 201', async () => {
    const label = marker();
    const res = await post('/test/rls/write', { label, mode: 'send-then-throw' });
    expect(res.statusCode).toBe(400);
    expect(await exists(label)).toBe(false);
  });

  it('keepWrites : l’écriture reste (compteur d’échecs, audit) et l’erreur est répondue', async () => {
    const label = marker();
    const res = await post('/test/rls/write', { label, mode: 'keep' });
    expect(res.statusCode).toBe(400);
    expect(await exists(label)).toBe(true);
    expect(committed).toContain(label);
  });

  it('bloc atomique (transaction) : SAVEPOINT, seul le bloc en échec est annulé', async () => {
    const label = marker();
    expect((await post('/test/rls/savepoint', { label })).statusCode).toBe(200);
    expect(await exists(label)).toBe(true);
    expect(await exists(`${label}-annule`)).toBe(false);
  });
});

describe('changement de mot de passe : les essais erronés restent comptés', () => {
  it('le compteur d’échecs n’est pas annulé avec la transaction de la route', async () => {
    const t = await loginAs(app, 'prepose2@exemple.test');
    const res = await app.inject({
      method: 'POST', url: '/auth/password/change', headers: bearer(t),
      payload: { currentPassword: 'pas-le-bon-mot-de-passe', newPassword: 'Nouveau-mot-de-passe-2026' },
    });
    expect(res.json().error).toBe('invalid_current_password');
    const user = await app.db.selectFrom('users').select('failed_login_count')
      .where('email', '=', 'prepose2@exemple.test').executeTakeFirstOrThrow();
    expect(user.failed_login_count).toBe(1);
    await app.db.updateTable('users').set({ failed_login_count: 0 })
      .where('email', '=', 'prepose2@exemple.test').execute();
  });
});

describe('aucune route de résidence ne contourne request.db', () => {
  // Fichiers sans transaction de résidence : routes publiques et plateforme
  // (admin, aucune résidence). Tous les autres passent par request.db.
  const WITHOUT_RESIDENCE = ['health.ts', 'password.ts', 'platform.ts', 'platform-features.ts', 'platform-sessions.ts', 'platform-trainings.ts', 'platform-usage.ts'];
  const routesDir = resolve(dirname(fileURLToPath(import.meta.url)), '../src/routes');

  it.each(readdirSync(routesDir).filter((f) => f.endsWith('.ts') && !WITHOUT_RESIDENCE.includes(f)))(
    '%s : ni app.db, ni server.db, ni db tiré de app', (file) => {
      const source = readFileSync(resolve(routesDir, file), 'utf8');
      expect(source).not.toMatch(/\bapp\.db\b/);
      expect(source).not.toMatch(/\bserver\.db\b/);
      expect(source).not.toMatch(/const \{[^}]*\bdb\b[^}]*\} = app\b/);
    });
});
