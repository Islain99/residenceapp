// Intervenant externe : ne voit que ses résidents assignés, dans toutes les
// routes ; tout ce qui n'est pas journal, fiche, alertes et rendez-vous lui est fermé.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app.js';
import { ROUTE_FEATURES } from '../src/lib/feature-routes.js';
import { withResidence } from '../src/lib/rls.js';
import { buildTestApp, caller, loginAll, outbox, passwordLogin, bearer, PASSWORD, RESIDENCE_A, seedIds, testResident, tokenFromMail } from './helpers.js';

let app: App;
let call: ReturnType<typeof caller>;
let mine: string;        // chambre 101 : assigné
let other: string;       // chambre 110 : pas assigné
let categoryId: string;
let userId: string;
const now = () => new Date().toISOString();

beforeAll(async () => {
  app = await buildTestApp();
  call = caller(app, await loginAll(app, ['responsable', 'infirmiere', 'prepose1', 'intervenant']));
  mine = await testResident(app, '101');
  other = await testResident(app, '110');
  const ids = await seedIds(app);
  categoryId = ids.categoryId;
  userId = ids.userId('intervenant');
});
afterAll(async () => { await app.close(); });

const note = (who: string, residentId: string | null, description = 'Séance de physiothérapie.') =>
  call(who, 'POST', '/notes', { occurredAt: now(), categoryId, residentId, description });

describe('intervenant : résidents assignés seulement', () => {
  it('liste et fiche', async () => {
    const list = (await call('intervenant', 'GET', '/residents?status=all')).json();
    expect(list.map((r: { room: string }) => r.room).sort()).toEqual(['101', '102', '103']);
    const detail = await call('intervenant', 'GET', `/residents/${mine}`);
    expect(detail.statusCode).toBe(200);
    expect(detail.json()).not.toHaveProperty('restrictedNotes');
    expect((await call('intervenant', 'GET', `/residents/${other}`)).statusCode).toBe(404);
  });

  it('notes : lire, écrire et corriger pour ses résidents, rien pour les autres', async () => {
    const hidden = (await note('prepose1', other, 'Note cachée')).json();
    const general = (await note('prepose1', null, 'Note générale')).json();
    const visible = (await note('prepose1', mine, 'Note visible')).json();

    const items = (await call('intervenant', 'GET', '/notes?limit=100&status=all')).json().items;
    expect(items.length).toBeGreaterThan(0);
    const allowed = new Set((await call('intervenant', 'GET', '/residents')).json().map((r: { id: string }) => r.id));
    for (const n of items) expect(allowed.has(n.resident?.id)).toBe(true);
    expect(items.some((n: { id: string }) => n.id === visible.id)).toBe(true);
    expect((await call('intervenant', 'GET', `/notes?residentId=${other}`)).json().items).toEqual([]);

    const detail = await call('intervenant', 'GET', `/notes/${visible.id}`);
    expect(detail.json()).toMatchObject({ description: 'Note visible', reads: [], unreadBy: [], followUps: [] });
    for (const n of [hidden, general]) {
      expect((await call('intervenant', 'GET', `/notes/${n.id}`)).statusCode).toBe(404);
      expect((await call('intervenant', 'POST', `/notes/${n.id}/read`)).statusCode).toBe(404);
      expect((await call('intervenant', 'PATCH', `/notes/${n.id}`, { description: 'x' })).statusCode).toBe(404);
      expect((await call('intervenant', 'POST', `/notes/${n.id}/cancel`, { reason: 'motif' })).statusCode).toBe(404);
    }

    const own = await note('intervenant', mine);
    expect(own.statusCode).toBe(201);
    expect((await call('intervenant', 'PATCH', `/notes/${own.json().id}`, { description: 'Corrigée.' })).statusCode).toBe(200);
    expect((await call('intervenant', 'PATCH', `/notes/${own.json().id}`, { residentId: other })).json().error).toBe('invalid_resident');
    expect((await call('intervenant', 'PATCH', `/notes/${own.json().id}`, { residentId: null })).json().error).toBe('resident_required');
    expect((await note('intervenant', null)).json().error).toBe('resident_required');
    expect((await note('intervenant', other)).json().error).toBe('invalid_resident');
    expect((await call('intervenant', 'PATCH', `/notes/${visible.id}`, { description: 'x' })).statusCode).toBe(403);
    expect((await call('intervenant', 'POST', '/notes', {
      occurredAt: now(), categoryId, residentId: mine, description: 'x', isPriority: true })).statusCode).toBe(403);
    // L'équipe lit la note de l'intervenant
    expect((await call('prepose1', 'GET', `/notes/${own.json().id}`)).statusCode).toBe(200);
  });

  it('une version antérieure qui portait sur un autre résident reste cachée', async () => {
    const n = (await note('infirmiere', other, 'Secret de l’autre résident')).json();
    await call('infirmiere', 'PATCH', `/notes/${n.id}`, { residentId: mine, description: 'Bon résident' });
    const seen = await call('intervenant', 'GET', `/notes/${n.id}`);
    expect(seen.statusCode).toBe(200);
    expect(seen.body).not.toContain('Secret');
    expect((await call('infirmiere', 'GET', `/notes/${n.id}`)).body).toContain('Secret');
  });

  it('rendez-vous et alertes de santé de ses résidents ; consultation seulement', async () => {
    const at = (residentId: string | null) => call('infirmiere', 'POST', '/appointments', {
      kind: 'medical', title: 'RDV', residentId, startsAt: new Date(Date.now() + 3600_000).toISOString() });
    const [a, b, c] = [(await at(mine)).json(), (await at(other)).json(), (await at(null)).json()];
    const range = `from=${new Date(Date.now() - 86_400_000).toISOString()}&to=${new Date(Date.now() + 86_400_000 * 30).toISOString()}`;
    const ids = (await call('intervenant', 'GET', `/appointments?${range}`)).json().map((x: { id: string }) => x.id);
    expect(ids).toContain(a.id);
    expect(ids).not.toContain(b.id);
    expect(ids).not.toContain(c.id);
    expect((await call('intervenant', 'GET', `/appointments/${b.id}`)).statusCode).toBe(404);
    expect((await call('intervenant', 'POST', `/appointments/${a.id}/cancel`, { reason: 'motif' })).statusCode).toBe(403);

    // Profils des deux résidents : seul celui qui est assigné ressort
    const all = (await call('infirmiere', 'GET', '/health-alerts')).json().map((x: { resident: { id: string } }) => x.resident.id);
    const seen = (await call('intervenant', 'GET', '/health-alerts')).json().map((x: { resident: { id: string } }) => x.resident.id);
    const allowed = (await call('intervenant', 'GET', '/residents')).json().map((r: { id: string }) => r.id);
    expect(seen.sort()).toEqual(all.filter((id: string) => allowed.includes(id)).sort());
    expect(all.length).toBeGreaterThan(seen.length);
    expect((await call('intervenant', 'GET', `/residents/${mine}/health`)).statusCode).toBe(403);
  });

  it('toute autre route de la résidence est refusée', async () => {
    const open = new Set(['GET /note-categories', 'GET /notes', 'GET /notes/:id', 'GET /residents', 'GET /residents/:id',
      'GET /appointments', 'GET /appointments/:id', 'GET /health-alerts', 'GET /features', 'GET /storage/local', 'GET /health',
      // Écrire aux administrateurs : ses propres demandes seulement (support.test.ts)
      'GET /support-requests', 'GET /support-requests/summary', 'GET /support-requests/:id']);
    const reached: string[] = [];
    for (const key of Object.keys(ROUTE_FEATURES)) {
      const [method, url] = key.split(' ') as ['GET', string];
      if (method !== 'GET' || open.has(key) || /^\/(auth|push)\//.test(url)) continue;
      const res = await call('intervenant', 'GET', url.replaceAll(/:\w+/g, mine));
      // 400 : paramètres manquants, vérifiés avant le rôle ; aucune donnée renvoyée
      if (![400, 403].includes(res.statusCode)) reached.push(`${key} → ${res.statusCode}`);
    }
    expect(reached).toEqual([]);
  });

  it('la base elle-même cache les autres résidents et refuse toute écriture de fiche', async () => {
    await withResidence(app.db, RESIDENCE_A, async (trx) => {
      expect(await trx.selectFrom('residents').select('id').where('id', '=', other).execute()).toEqual([]);
      expect(await trx.selectFrom('residents').select('id').where('id', '=', mine).execute()).toHaveLength(1);
    }, userId);
    await expect(withResidence(app.db, RESIDENCE_A, (trx) => trx.updateTable('residents').set({ room: '999' })
      .where('id', '=', mine).execute(), userId)).rejects.toMatchObject({ code: '42501' });
  });

  it('hors de l’équipe : ni dans la liste du personnel, ni assignable', async () => {
    const staff = (await call('responsable', 'GET', '/staff')).json();
    expect(staff.some((s: { id: string }) => s.id === userId)).toBe(false);
    const n = (await note('infirmiere', mine)).json();
    expect((await call('infirmiere', 'POST', `/notes/${n.id}/follow-ups`, { description: 'x', assignedTo: userId })).statusCode).toBe(400);
  });
});

describe('assignation par la responsable', () => {
  it('invite, assigne, retire : l’accès suit tout de suite, et chaque changement est tracé', async () => {
    const email = `kine-${Date.now()}@exemple.test`;
    const created = await call('responsable', 'POST', '/users', { email, firstName: 'Kim', lastName: 'Kiné', role: 'intervenant' });
    expect(created.json()).toMatchObject({ role: 'intervenant', assignedResidents: 0 });
    const id = created.json().id;
    const token = tokenFromMail(outbox(app).at(-1)!.text);
    await app.inject({ method: 'POST', url: '/auth/password/reset', payload: { token, password: PASSWORD } });
    const session = (await passwordLogin(app, email, PASSWORD)).json().accessToken;
    const residents = async () => (await app.inject({ method: 'GET', url: '/residents', headers: bearer(session) })).json()
      .map((r: { id: string }) => r.id);

    expect(await residents()).toEqual([]);   // personne tant que rien n'est assigné
    const put = (residentIds: string[]) => call('responsable', 'PUT', `/users/${id}/residents`, { residentIds });
    expect((await put([mine, other])).json()).toHaveLength(2);
    expect((await residents()).sort()).toEqual([mine, other].sort());
    expect((await put([other])).json().map((r: { id: string }) => r.id)).toEqual([other]);
    expect(await residents()).toEqual([other]);
    expect((await put([crypto.randomUUID()])).json().error).toBe('invalid_resident');

    const log = await app.db.selectFrom('audit_log').select(['action', 'entity_id']).where('action', 'in', ['intervenant_assign', 'intervenant_unassign'])
      .where((eb) => eb(eb.ref('details', '->>').key('user_id' as never), '=', id as never)).orderBy('id').execute();
    expect(log.map((l) => l.action)).toEqual(['intervenant_assign', 'intervenant_assign', 'intervenant_unassign']);

    // Changement de rôle : les assignations sont terminées
    await call('responsable', 'PATCH', `/users/${id}`, { role: 'prepose' });
    await call('responsable', 'PATCH', `/users/${id}`, { role: 'intervenant' });
    expect((await call('responsable', 'GET', `/users/${id}/residents`)).json()).toEqual([]);
    await call('responsable', 'PATCH', `/users/${id}`, { isActive: false });
  });

  it('réservée à la responsable, et aux comptes intervenants', async () => {
    for (const who of ['infirmiere', 'prepose1', 'intervenant']) {
      expect((await call(who, 'PUT', `/users/${userId}/residents`, { residentIds: [other] })).statusCode, who).toBe(403);
    }
    const nurse = (await seedIds(app)).userId('infirmiere');
    expect((await call('responsable', 'GET', `/users/${nurse}/residents`)).json().error).toBe('not_intervenant');
  });
});
