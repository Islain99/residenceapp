// Registre des incidents et accidents : déclaration par toute l'équipe,
// numérotation, visibilité, analyse et fermeture, annulation, historique,
// registre CSV, avis push sans contenu.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app.js';
import { buildTestApp, caller, ensureResidenceB, loginAll, pushSender, seedIds, testResident } from './helpers.js';

let app: App;
let call: ReturnType<typeof caller>;
let ids: Awaited<ReturnType<typeof seedIds>>;
let residentId: string;
const year = new Date().getFullYear();

const fall = (extra: object = {}) => ({
  residentId, occurredAt: new Date(Date.now() - 30 * 60_000).toISOString(), location: 'Chambre 112',
  type: 'fall', severity: 'E1', description: 'Trouvée assise au sol près du lit.',
  immediateActions: 'Aide au relevé, signes vitaux pris, infirmière avisée.', consequences: 'Rougeur à la hanche gauche.',
  witnesses: null, ...extra,
});

async function declare(who = 'prepose1', extra: object = {}) {
  const res = await call(who, 'POST', '/incidents', fall(extra));
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

beforeAll(async () => {
  app = await buildTestApp();
  await ensureResidenceB(app);
  call = caller(app, await loginAll(app, ['responsable', 'infirmiere', 'prepose1', 'prepose2', 'prepose-b']));
  ids = await seedIds(app);
  residentId = await testResident(app, '112');
});

afterAll(async () => { await app.close(); });

describe('déclaration', () => {
  it('tout membre de l’équipe déclare ; numéro suivi dans l’année ; accident à partir de C', async () => {
    const first = await declare();
    expect(first).toMatchObject({
      year, kind: 'accident', status: 'declared', severity: 'E1', resident: { id: residentId },
      declaredBy: { id: ids.userId('prepose1') }, canEdit: true, canReview: false, version: 1,
    });
    expect(first.reference).toMatch(new RegExp(`^${year}-\\d{3}$`));
    const second = await declare('prepose2', { severity: 'B', type: 'medication', description: 'Erreur de pilulier repérée avant la prise.' });
    expect(second.number).toBe(first.number + 1);
    expect(second.kind).toBe('incident');
  });

  it('numéros uniques même en déclarant en même temps', async () => {
    const many = await Promise.all([1, 2, 3, 4].map(() => declare('prepose1', { severity: 'A' })));
    const numbers = many.map((i) => i.number);
    expect(new Set(numbers).size).toBe(4);
  });

  it('refuse : description vide, gravité inconnue, événement futur, résident d’une autre résidence', async () => {
    const errors = await Promise.all([
      call('prepose1', 'POST', '/incidents', fall({ description: '   ' })),
      call('prepose1', 'POST', '/incidents', fall({ severity: 'Z' })),
      call('prepose1', 'POST', '/incidents', fall({ occurredAt: new Date(Date.now() + 3_600_000).toISOString() })),
      call('prepose-b', 'POST', '/incidents', fall()),
    ]);
    expect(errors.map((r) => r.statusCode)).toEqual([400, 400, 400, 400]);
    expect([errors[0], errors[2], errors[3]].map((r) => r!.json().error)).toEqual(['invalid_description', 'invalid_occurred_at', 'invalid_resident']);
  });

  it('avis push à l’infirmière et à la responsable, sans nom ni contenu', async () => {
    const sender = pushSender(app);
    await app.db.insertInto('push_subscriptions').values([
      { user_id: ids.userId('infirmiere'), endpoint: 'https://fcm.googleapis.com/fcm/send/inc-inf', p256dh: 'k', auth: 'a' },
      { user_id: ids.userId('prepose2'), endpoint: 'https://fcm.googleapis.com/fcm/send/inc-p2', p256dh: 'k', auth: 'a' },
    ]).onConflict((oc) => oc.column('endpoint').doNothing()).execute();
    sender.sent.length = 0;
    const serious = await declare('prepose1', { severity: 'G', description: 'Fracture probable' });
    await app.notifier.flush();
    const mine = sender.sent.filter((s) => s.endpoint.includes('/inc-'));
    expect(mine.map((s) => s.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/inc-inf']);
    expect(mine[0]!.message.title).toContain(serious.reference);
    expect(mine[0]!.message.url).toBe(`/incidents/${serious.id}`);
    expect(JSON.stringify(mine[0]!.message)).not.toContain('Fracture');
  });
});

describe('visibilité et modifications', () => {
  it('un préposé voit ses déclarations seulement ; l’infirmière voit tout', async () => {
    const mine = await declare('prepose1');
    const other = await declare('prepose2');
    const list = (await call('prepose1', 'GET', `/incidents?year=${year}`)).json().map((i: { id: string }) => i.id);
    expect(list).toContain(mine.id);
    expect(list).not.toContain(other.id);
    expect((await call('prepose1', 'GET', `/incidents/${other.id}`)).statusCode).toBe(404);
    const all = (await call('infirmiere', 'GET', `/incidents?year=${year}`)).json().map((i: { id: string }) => i.id);
    expect(all).toEqual(expect.arrayContaining([mine.id, other.id]));
    expect((await call('prepose-b', 'GET', `/incidents/${mine.id}`)).statusCode).toBe(404);
  });

  it('le déclarant complète tant que l’analyse n’a pas commencé ; versions gardées ; conflit détecté', async () => {
    const i = await declare();
    const completed = await call('prepose1', 'PATCH', `/incidents/${i.id}`, {
      version: 1, familyNotifiedAt: new Date().toISOString(), familyNotifiedWhom: 'Sa fille, Julie',
    });
    expect(completed.json()).toMatchObject({ version: 2, familyNotifiedWhom: 'Sa fille, Julie', status: 'declared' });
    const stale = await call('prepose1', 'PATCH', `/incidents/${i.id}`, { version: 1, location: 'Salle à manger' });
    expect(stale.statusCode).toBe(409);
    expect((await call('prepose1', 'PATCH', `/incidents/${i.id}`, { version: 2, analysis: 'x' })).statusCode).toBe(403);

    const reviewed = await call('infirmiere', 'PATCH', `/incidents/${i.id}`, { version: 2, analysis: 'Pantoufles mal ajustées, lit trop haut.' });
    expect(reviewed.json()).toMatchObject({ status: 'reviewing', reviewedBy: { id: ids.userId('infirmiere') }, version: 3 });
    expect((await call('prepose1', 'PATCH', `/incidents/${i.id}`, { version: 3, location: 'x' })).statusCode).toBe(403);

    const detail = (await call('infirmiere', 'GET', `/incidents/${i.id}`)).json();
    expect(detail.versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
    expect(detail.versions[1].previous).toMatchObject({ familyNotifiedWhom: null });
  });

  it('fermeture : analyse et prévention exigées ; divulgation exigée pour un accident ; réouverture avec motif', async () => {
    const i = await declare();
    const close = () => call('responsable', 'POST', `/incidents/${i.id}/close`);
    expect((await close()).json().error).toBe('analysis_required');
    await call('infirmiere', 'PATCH', `/incidents/${i.id}`, {
      version: 1, analysis: 'Sol mouillé après le ménage.', preventiveMeasures: 'Affiche « plancher mouillé », ménage hors des heures de lever.',
    });
    expect((await close()).json().error).toBe('disclosure_required');
    await call('infirmiere', 'PATCH', `/incidents/${i.id}`, { version: 2, familyNotifiedAt: new Date().toISOString(), familyNotifiedWhom: 'Son fils' });
    const closed = await close();
    expect(closed.json()).toMatchObject({ status: 'closed', closedBy: { id: ids.userId('responsable') }, canEdit: false });
    expect((await call('infirmiere', 'PATCH', `/incidents/${i.id}`, { version: 4, location: 'x' })).json().error).toBe('incident_closed');
    expect((await call('prepose1', 'POST', `/incidents/${i.id}/close`)).statusCode).toBe(403);

    expect((await call('responsable', 'POST', `/incidents/${i.id}/reopen`, { reason: ' ' })).statusCode).toBe(400);
    const reopened = await call('responsable', 'POST', `/incidents/${i.id}/reopen`, { reason: 'Nouvelle information de la famille' });
    expect(reopened.json()).toMatchObject({ status: 'reviewing', closedAt: null });
  });

  it('incident (A ou B) sans résident : fermé sans divulgation', async () => {
    const i = await declare('prepose1', { residentId: null, type: 'equipment', severity: 'A', description: 'Rampe de l’escalier B desserrée.' });
    await call('responsable', 'PATCH', `/incidents/${i.id}`, { version: 1, analysis: 'Usure', preventiveMeasures: 'Vérification mensuelle des rampes' });
    expect((await call('responsable', 'POST', `/incidents/${i.id}/close`)).json().status).toBe('closed');
  });

  it('annulation : motif ; le déclarant (avant l’analyse) ou l’infirmière ; reste dans le registre', async () => {
    const i = await declare('prepose2');
    expect((await call('prepose1', 'POST', `/incidents/${i.id}/cancel`, { reason: 'x' })).statusCode).toBe(404);
    const cancelled = await call('prepose2', 'POST', `/incidents/${i.id}/cancel`, { reason: 'Déclaré en double' });
    expect(cancelled.json()).toMatchObject({ status: 'cancelled', cancelReason: 'Déclaré en double' });
    expect((await call('infirmiere', 'POST', `/incidents/${i.id}/cancel`, { reason: 'x' })).json().error).toBe('incident_closed');
    const cancelledList = (await call('infirmiere', 'GET', `/incidents?year=${year}&status=cancelled`)).json();
    expect(cancelledList.map((x: { id: string }) => x.id)).toContain(i.id);
  });
});

describe('registre', () => {
  it('chiffres de l’année (infirmière, responsable) ; refusés aux préposés', async () => {
    const summary = await call('responsable', 'GET', `/incidents/summary?year=${year}`);
    expect(summary.statusCode).toBe(200);
    const s = summary.json();
    expect(s.total).toBe(s.incidents + s.accidents);
    expect(s.byMonth).toHaveLength(12);
    expect(s.falls).toBeGreaterThan(0);
    expect((await call('prepose1', 'GET', `/incidents/summary?year=${year}`)).statusCode).toBe(403);
  });

  it('export CSV : en-tête, une ligne par déclaration, formules neutralisées, audité', async () => {
    await declare('prepose1', { description: '=HYPERLINK("x") tentative' });
    const res = await call('responsable', 'GET', `/incidents/export?year=${year}`);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe(`attachment; filename="registre-incidents-accidents-${year}.csv"`);
    const lines = res.body.replace(/^﻿/, '').trim().split('\r\n');
    expect(lines[0]).toMatch(/^Numéro;Date et heure;Type;Gravité/);
    expect(res.body).toContain(`"'=HYPERLINK(""x"") tentative"`);
    const logged = await app.db.selectFrom('audit_log').select('details')
      .where('entity', '=', 'incident_register').where('action', '=', 'export').orderBy('id', 'desc').executeTakeFirstOrThrow();
    expect(logged.details).toMatchObject({ year });
  });

  it('export du dossier d’un résident (Loi 25) : profil, médicaments, documents, incidents', async () => {
    const dossier = (await call('responsable', 'GET', `/residents/${residentId}/export`)).json();
    expect(dossier.version).toBe(2);
    expect(dossier.health).toMatchObject({ profile: null, medications: [], administrations: [], documents: [] });
    expect(dossier.incidents.length).toBeGreaterThan(3);
    expect(dossier.incidents[0]).toHaveProperty('versions');
  });
});
