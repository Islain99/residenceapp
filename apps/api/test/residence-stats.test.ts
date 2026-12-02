// Statistiques de la résidence : vue d'ensemble des résidents (catégories,
// période précédente, signaux à surveiller, occupation), tableau de bord des
// incidents (répartitions, résidents à risque, délais), santé dans les
// statistiques d'un résident. Infirmière et responsable seulement.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app.js';
import { buildTestApp, caller, loginAll, seedIds, testResident } from './helpers.js';

let app: App;
let call: ReturnType<typeof caller>;
let ids: Awaited<ReturnType<typeof seedIds>>;
let residentId: string;       // chambre 111 : propre à ce fichier
const year = new Date().getFullYear();

const incident = (extra: object = {}) => ({
  residentId, occurredAt: new Date(Date.now() - 2 * 3_600_000).toISOString(), location: 'Salle à manger',
  type: 'fall', severity: 'C', description: 'Glissé de sa chaise.', immediateActions: 'Aide au relevé.',
  consequences: null, witnesses: null, ...extra,
});

async function declare(extra: object = {}) {
  const res = await call('prepose1', 'POST', '/incidents', incident(extra));
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as { id: string };
}

beforeAll(async () => {
  app = await buildTestApp();
  call = caller(app, await loginAll(app, ['responsable', 'infirmiere', 'prepose1']));
  ids = await seedIds(app);
  residentId = await testResident(app, '111');
});

afterAll(async () => {
  await app.close();
});

describe('vue d’ensemble des résidents', () => {
  it('totaux, catégories, une valeur par jour, période précédente, occupation', async () => {
    const res = await call('infirmiere', 'GET', '/stats/residents?period=month');
    expect(res.statusCode, res.body).toBe(200);
    const s = res.json();
    expect(s.period.unit).toBe('month');
    const days = new Date(Date.UTC(Number(s.period.start.slice(0, 4)), Number(s.period.start.slice(5, 7)), 0)).getUTCDate();
    expect(s.timeline).toHaveLength(days);
    expect(s.timeline.reduce((n: number, b: { total: number }) => n + b.total, 0)).toBe(s.totals.notes);
    expect(s.timeline.reduce((n: number, b: { previous: number }) => n + b.previous, 0)).toBeLessThanOrEqual(s.totals.previousNotes);
    expect(s.categories.reduce((n: number, c: { count: number }) => n + c.count, 0)).toBe(s.totals.notes);
    expect(s.totals.residents).toBeGreaterThanOrEqual(15);
    expect(s.residents.length).toBeGreaterThanOrEqual(15);
    expect(s.residents.reduce((n: number, r: { notes: number }) => n + r.notes, 0)).toBe(s.totals.notes);
    expect(s.occupation.monthly).toHaveLength(12);
    expect(s.occupation.ageBands.reduce((n: number, b: { count: number }) => n + b.count, 0)).toBe(s.occupation.active);
    expect(s.occupation.averageAge).toBeGreaterThan(60);
    expect(s.occupation.averageStayDays).toBeGreaterThan(0);

    const yearly = (await call('responsable', 'GET', '/stats/residents?period=year')).json();
    expect(yearly.timeline).toHaveLength(12);
    expect((await call('prepose1', 'GET', '/stats/residents')).statusCode).toBe(403);
  });

  it('signale les chutes répétées ; résident à risque dans le tableau des incidents', async () => {
    await declare();
    await declare({ location: '  salle   à manger ', severity: 'D' });
    const s = (await call('responsable', 'GET', '/stats/residents?period=month')).json();
    const row = s.residents.find((r: { id: string }) => r.id === residentId);
    expect(row.falls).toBeGreaterThanOrEqual(2);
    expect(row.flags).toContain('repeatedFalls');

    const inc = (await call('infirmiere', 'GET', `/stats/incidents?year=${year}`)).json();
    expect(inc.atRisk.find((r: { id: string }) => r.id === residentId)).toMatchObject({ falls: expect.any(Number) });
    expect(inc.atRisk.find((r: { id: string }) => r.id === residentId).falls).toBeGreaterThanOrEqual(2);
    // Lieux regroupés sans tenir compte de la casse ni des espaces
    const dining = inc.byLocation.find((l: { location: string | null }) => l.location?.toLowerCase() === 'salle à manger');
    expect(dining.count).toBeGreaterThanOrEqual(2);
  });
});

describe('incidents', () => {
  it('répartitions cohérentes, année précédente, délais', async () => {
    const i = await declare({ residentId: null, type: 'equipment', severity: 'A', location: null, description: 'Lit électrique bloqué.' });
    await call('infirmiere', 'PATCH', `/incidents/${i.id}`, { version: 1, analysis: 'Fil arraché', preventiveMeasures: 'Vérification hebdomadaire' });
    expect((await call('responsable', 'POST', `/incidents/${i.id}/close`)).json().status).toBe('closed');

    const res = await call('responsable', 'GET', `/stats/incidents?year=${year}`);
    expect(res.statusCode, res.body).toBe(200);
    const s = res.json();
    const sum = (list: { count: number }[]) => list.reduce((n, x) => n + x.count, 0);
    expect(sum(s.byMonth)).toBe(s.totals.total);
    expect(sum(s.bySeverity)).toBe(s.totals.total);
    expect(sum(s.byType)).toBe(s.totals.total);
    expect(sum(s.byTimeOfDay)).toBe(s.totals.total);
    expect(sum(s.byWeekday)).toBe(s.totals.total);
    expect(sum(s.byLocation) + s.otherLocations).toBe(s.totals.total);
    expect(s.byLocation.some((l: { location: string | null }) => l.location === null)).toBe(true);   // non précisé
    expect(s.byMonth.reduce((n: number, m: { previous: number }) => n + m.previous, 0)).toBe(s.totals.previousTotal);
    expect(s.byType.reduce((n: number, t: { previous: number }) => n + t.previous, 0)).toBe(s.totals.previousTotal);
    expect(s.delays.closed).toBeGreaterThanOrEqual(1);
    expect(s.delays.averageDaysToClose).not.toBeNull();
    expect(s.delays.averageDaysToReview).not.toBeNull();
    expect(s.delays.open).toBe(s.totals.open);
    expect(s.delays.oldestOpen.length).toBeLessThanOrEqual(5);

    expect((await call('prepose1', 'GET', `/stats/incidents?year=${year}`)).statusCode).toBe(403);
    const audit = await app.db.selectFrom('audit_log').select('action')
      .where('entity', '=', 'incident_stats').where('user_id', '=', ids.userId('responsable')).execute();
    expect(audit.length).toBeGreaterThanOrEqual(1);
  });
});

describe('santé dans les statistiques d’un résident', () => {
  it('doses inscrites et incidents du résident', async () => {
    const s = (await call('infirmiere', 'GET', `/residents/${residentId}/stats?period=month`)).json();
    expect(s.doses).toMatchObject({ given: expect.any(Number), refused: expect.any(Number), held: expect.any(Number), missed: expect.any(Number) });
    expect(s.incidents.total).toBeGreaterThanOrEqual(2);
    expect(s.incidents.falls).toBeGreaterThanOrEqual(2);
    expect(s.incidents.items[0]).toMatchObject({ type: expect.any(String), severity: expect.any(String) });
  });
});
