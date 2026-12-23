// Écrire aux administrateurs : demandes privées, réponses, états, avis.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app.js';
import { buildTestApp, caller, grantAssistance, loginAll, pushSender, RESIDENCE_A, seedIds } from './helpers.js';

let app: App;
let call: ReturnType<typeof caller>;
let tokens: Record<string, string>;
let userId: (name: string) => string;

beforeAll(async () => {
  app = await buildTestApp();
  tokens = await loginAll(app, ['prepose1', 'prepose2', 'intervenant', 'responsable', 'admin', 'superadmin']);
  call = caller(app, tokens);
  ({ userId } = await seedIds(app));
});
afterAll(() => app.close());

const create = async (who: string, subject: string, kind = 'problem') => {
  const res = await call(who, 'POST', '/support-requests', { kind, subject, body: 'Le bouton ne répond pas.' });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
};

describe('écrire aux administrateurs', () => {
  it('toute personne d’une résidence peut écrire, l’intervenant externe aussi', async () => {
    for (const who of ['prepose2', 'intervenant', 'responsable']) {
      const created = await create(who, `  Idée de ${who} `, 'suggestion');
      expect(created).toMatchObject({
        kind: 'suggestion', subject: `Idée de ${who}`, status: 'open', unread: false,
        author: { id: userId(who) }, residence: { id: RESIDENCE_A },
        messages: [{ body: 'Le bouton ne répond pas.', fromAdmin: false }],
      });
    }
  });

  it('refuse un texte vide, un type inconnu et un administrateur', async () => {
    const valid = { kind: 'problem', subject: 'Objet', body: 'Texte' };
    for (const bad of [{ subject: '   ' }, { body: ' \n ' }, { kind: 'autre' }, { body: 'x'.repeat(4001) }]) {
      expect((await call('prepose1', 'POST', '/support-requests', { ...valid, ...bad })).statusCode).toBe(400);
    }
    expect((await call('admin', 'POST', '/support-requests', valid)).statusCode).toBe(403);
    expect((await call('admin', 'GET', '/support-requests')).statusCode).toBe(403);
  });

  it('une demande est privée : ni un collègue ni la responsable ne la voient', async () => {
    const { id } = await create('prepose1', 'Demande privée');
    for (const who of ['prepose2', 'responsable']) {
      expect((await call(who, 'GET', `/support-requests/${id}`)).statusCode).toBe(404);
      expect((await call(who, 'POST', `/support-requests/${id}/messages`, { body: 'Intrus' })).statusCode).toBe(404);
      const list = (await call(who, 'GET', '/support-requests?limit=100')).json();
      expect(list.items.map((r: { id: string }) => r.id)).not.toContain(id);
      expect((await call(who, 'GET', '/platform/support-requests')).statusCode).toBe(403);
      expect((await call(who, 'PATCH', `/platform/support-requests/${id}`, { status: 'closed' })).statusCode).toBe(403);
    }
    // Absente du journal de la résidence, présente (sans contenu) à celui de la plateforme
    const own = (await call('responsable', 'GET', '/audit?entity=support_request')).json();
    expect(own.items).toEqual([]);
    const log = await app.db.selectFrom('audit_log').selectAll().where('entity_id', '=', id).execute();
    expect(log).toMatchObject([{ action: 'create', residence_id: null, details: { kind: 'problem' } }]);
  });

  it('échange complet : réponse, fermeture, réouverture, pastilles des deux côtés', async () => {
    const { id } = await create('prepose1', 'Échange complet');
    const mine = async () => (await call('prepose1', 'GET', `/support-requests/${id}`)).json();
    const theirs = async () => (await call('admin', 'GET', `/platform/support-requests/${id}`)).json();
    const unread = async () => (await call('prepose1', 'GET', '/support-requests/summary')).json().unread;
    expect((await theirs()).unread).toBe(true);
    expect((await call('admin', 'GET', '/platform/support-requests/summary')).json().unread).toBeGreaterThan(0);

    // Lue par un administrateur : lue pour tous
    expect((await call('admin', 'POST', `/platform/support-requests/${id}/read`)).statusCode).toBe(204);
    expect((await call('superadmin', 'GET', `/platform/support-requests/${id}`)).json().unread).toBe(false);

    const before = await unread();
    const replied = await call('superadmin', 'POST', `/platform/support-requests/${id}/messages`, { body: 'Corrigé demain.' });
    expect(replied.statusCode, replied.body).toBe(201);
    expect(await mine()).toMatchObject({ status: 'in_progress', unread: true, messages: [{ fromAdmin: false }, { fromAdmin: true, body: 'Corrigé demain.' }] });
    expect(await unread()).toBe(before + 1);
    // Un collègue ne peut pas la marquer comme lue
    await call('prepose2', 'POST', `/support-requests/${id}/read`);
    expect((await mine()).unread).toBe(true);
    await call('prepose1', 'POST', `/support-requests/${id}/read`);
    expect(await unread()).toBe(before);

    const closed = await call('admin', 'PATCH', `/platform/support-requests/${id}`, { status: 'closed' });
    expect(closed.json()).toMatchObject({ status: 'closed' });
    const ids = async (status: string) => (await call('admin', 'GET', `/platform/support-requests?limit=100&status=${status}`)).json()
      .items.map((r: { id: string }) => r.id);
    expect(await ids('active')).not.toContain(id);
    expect(await ids('closed')).toContain(id);

    await call('prepose1', 'POST', `/support-requests/${id}/messages`, { body: 'Toujours en panne.' });
    expect(await theirs()).toMatchObject({ status: 'open', unread: true });
    expect(await ids('active')).toContain(id);
  });

  it('liste par pages', async () => {
    const created = [await create('prepose2', 'Page 1'), await create('prepose2', 'Page 2')];
    const first = (await call('prepose2', 'GET', '/support-requests?limit=1')).json();
    expect(first).toMatchObject({ items: [{ id: created[1].id }], nextOffset: 1 });
    expect((await call('prepose2', 'GET', '/support-requests?limit=1&offset=1')).json().items[0].id).toBe(created[0].id);
  });

  it('avis push aux administrateurs, puis à l’auteur, sans contenu', async () => {
    const endpoints = { admin: 'https://fcm.googleapis.com/support-admin', prepose1: 'https://fcm.googleapis.com/support-prepose1' };
    for (const [who, endpoint] of Object.entries(endpoints)) {
      const res = await call(who, 'POST', '/push/subscriptions', { endpoint, keys: { p256dh: 'p'.repeat(20), auth: 'a'.repeat(10) } });
      expect(res.statusCode).toBe(201);
    }
    const { id } = await create('prepose1', 'Sujet secret');
    await call('admin', 'POST', `/platform/support-requests/${id}/messages`, { body: 'Réponse secrète' });
    await app.notifier.flush();
    const sent = pushSender(app).sent.filter((s) => s.message.tag === `support-${id}` && Object.values(endpoints).includes(s.endpoint));
    expect(sent.map((s) => [s.endpoint, s.message.url])).toEqual(expect.arrayContaining([
      [endpoints.admin, `/plateforme/demandes/${id}`], [endpoints.prepose1, `/contact/${id}`],
    ]));
    expect(sent).toHaveLength(2);
    expect(JSON.stringify(sent)).not.toMatch(/secr/i);
  });

  it('fermé en accès d’assistance', async () => {
    const grant = (await grantAssistance(app, tokens.responsable!)).json();
    try {
      const start = (await call('admin', 'POST', `/platform/assistance/${grant.id}/start`)).json();
      const res = await app.inject({ method: 'GET', url: '/support-requests', headers: { authorization: `Bearer ${start.accessToken}` } });
      expect(res.statusCode).toBe(403);
      expect(res.json().error).toBe('assistance_forbidden');
    } finally {
      await call('responsable', 'POST', `/assistance/${grant.id}/revoke`);
    }
  });
});
