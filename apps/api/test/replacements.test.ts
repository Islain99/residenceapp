// Remplacements : quarts à combler, candidats du même rôle, heures de la
// semaine, offres, disponibilités, confirmation (manuelle ou automatique 1 h
// avant), placement direct, rappel « quart non comblé », horaire enrichi.
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app.js';
import { runAbsenceJobs } from '../src/lib/replacements.js';
import { hashPassword } from '../src/lib/passwords.js';
import { bearer, buildTestApp, caller, loginAll, PASSWORD, passwordLogin, RESIDENCE_A, seedIds } from './helpers.js';

let app: App;
let call: ReturnType<typeof caller>;
let ids: Awaited<ReturnType<typeof seedIds>>;
let typeId: string;
let typeB: string;          // un deuxième quart type : un employé n'a qu'une fois le même quart type par jour
let today: string;

const plus = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const PREPOSES = ['prepose1', 'prepose2', 'prepose3', 'prepose4'];

async function shift(who: string, workDate: string, startTime: string, endTime: string, shiftTypeId = typeId) {
  const res = await call('responsable', 'POST', '/shifts', {
    userId: ids.userId(who), workDate, shiftTypeId, startTime, endTime, confirmAbsent: true,
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as string;
}

// Absence d'un seul quart, inscrite par la responsable : le quart devient à combler
async function absent(who: string, shiftId: string) {
  const res = await call('responsable', 'POST', '/absences', { type: 'personal', shiftId, userId: ids.userId(who) });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as string;
}

// Un préposé propre au test : aucun autre fichier ne lui donne de quart ni
// d'absence, quelle que soit l'heure où les tests tournent (un quart « dans
// 2 heures » peut tomber le lendemain, où d'autres fichiers placent des absences).
async function spareEmployee(label: string) {
  const email = `${label}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@exemple.test`;
  const user = await app.db.insertInto('users').values({
    residence_id: RESIDENCE_A, email, password_hash: await hashPassword(PASSWORD),
    first_name: 'Essai', last_name: label, role: 'prepose',
  }).returning('id').executeTakeFirstOrThrow();
  const token = (await passwordLogin(app, email, PASSWORD)).json().accessToken as string;
  return { id: user.id, token };
}

// Quart et absence d'un employé désigné par son identifiant
async function shiftFor(userId: string, workDate: string, startTime: string, endTime: string, shiftTypeId = typeId) {
  const res = await call('responsable', 'POST', '/shifts', { userId, workDate, shiftTypeId, startTime, endTime, confirmAbsent: true });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as string;
}
async function absentId(userId: string, shiftId: string) {
  const res = await call('responsable', 'POST', '/absences', { type: 'personal', shiftId, userId });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as string;
}

// Date et heure locales (résidence) dans N minutes
async function localIn(minutes: number) {
  const { rows } = await sql<{ d: string; t: string }>`
    SELECT to_char(now() AT TIME ZONE timezone + make_interval(mins => ${minutes}), 'YYYY-MM-DD') AS d,
           to_char(now() AT TIME ZONE timezone + make_interval(mins => ${minutes}), 'HH24:MI') AS t
    FROM residences WHERE id = ${RESIDENCE_A}`.execute(app.db);
  return rows[0]!;
}

const shiftsOn = async (date: string) => (await call('responsable', 'GET', `/shifts?from=${date}&to=${date}`)).json() as {
  id: string; absent: boolean; coverage: string | null; autoConfirmed: boolean;
  replacedBy: { id: string } | null; replaces: { shiftId: string; user: { id: string } } | null; user: { id: string };
}[];

beforeAll(async () => {
  app = await buildTestApp();
  call = caller(app, await loginAll(app, ['responsable', 'infirmiere', ...PREPOSES]));
  ids = await seedIds(app);
  const type = await call('responsable', 'POST', '/shift-types', { label: `Remplacement A (test ${Date.now()})`, startTime: '10:00', endTime: '14:00', sortOrder: 900 });
  typeId = type.json().id;
  const second = await call('responsable', 'POST', '/shift-types', { label: `Remplacement B (test ${Date.now()})`, startTime: '10:00', endTime: '14:00', sortOrder: 901 });
  typeB = second.json().id;
  today = (await localIn(0)).d;
});

afterAll(async () => { await app.close(); });

describe('quart à combler et candidats', () => {
  it('le quart apparaît « à combler », sans le motif ; préposé : refusé', async () => {
    const date = plus(today, 90);
    const s = await shift('prepose1', date, '10:00', '14:00');
    await absent('prepose1', s);
    const list = await call('infirmiere', 'GET', `/shifts/uncovered?from=${date}&to=${date}`);
    const mine = list.json().find((u: { shiftId: string }) => u.shiftId === s);
    expect(mine).toMatchObject({ status: 'uncovered', role: 'prepose', absentUser: { id: ids.userId('prepose1') }, offer: null });
    expect(JSON.stringify(mine)).not.toContain('personal');
    expect((await call('prepose2', 'GET', '/shifts/uncovered')).statusCode).toBe(403);
    expect((await shiftsOn(date)).find((x) => x.id === s)).toMatchObject({ absent: true, coverage: 'uncovered', replacedBy: null });
  });

  it('candidats du même rôle seulement ; occupé ou absent : non admissible ; heures de la semaine', async () => {
    const date = plus(today, 91);
    const s = await shift('prepose1', date, '10:00', '14:00');
    await absent('prepose1', s);
    await shift('prepose2', date, '12:00', '16:00');                        // chevauche
    const p3 = await shift('prepose3', date, '18:00', '20:00');
    await call('responsable', 'POST', '/absences', { type: 'vacation', startDate: date, userId: ids.userId('prepose3') });
    const res = await call('responsable', 'GET', `/shifts/${s}/candidates`);
    expect(res.statusCode, res.body).toBe(200);
    const { threshold, candidates } = res.json();
    expect(threshold).toBe(40);
    expect(candidates.every((c: { role: string }) => c.role === 'prepose')).toBe(true);
    expect(candidates.map((c: { id: string }) => c.id)).not.toContain(ids.userId('prepose1'));
    const by = (who: string) => candidates.find((c: { id: string }) => c.id === ids.userId(who));
    expect(by('prepose2')).toMatchObject({ eligible: false, reason: 'busy' });
    expect(by('prepose3')).toMatchObject({ eligible: false, reason: 'absent' });
    expect(by('prepose4')).toMatchObject({ eligible: true, reason: null });
    expect(by('prepose4').weeklyHoursWith).toBeCloseTo(by('prepose4').weeklyHours + 4);
    void p3;
  });
});

describe('offre, disponibilités, confirmation', () => {
  it('offre aux préposés admissibles ; « Je suis disponible » ; la responsable confirme ; l’horaire relie les deux quarts', async () => {
    const date = plus(today, 92);
    const s = await shift('prepose1', date, '10:00', '14:00');
    const absenceId = await absent('prepose1', s);
    await shift('prepose2', date, '09:00', '11:00');
    const offer = await call('responsable', 'POST', `/shifts/${s}/offers`, { message: 'Qui peut venir ?' });
    expect(offer.statusCode, offer.body).toBe(201);
    expect(offer.json().notified).toBeGreaterThan(0);
    expect((await call('responsable', 'POST', `/shifts/${s}/offers`, {})).json().error).toBe('already_offered');

    const seen = (await call('prepose4', 'GET', '/shift-offers')).json().find((o: { shiftId: string }) => o.shiftId === s);
    expect(seen).toMatchObject({ message: 'Qui peut venir ?', myResponse: null, responses: [], absentUser: null });
    expect((await call('prepose1', 'GET', '/shift-offers')).json().map((o: { shiftId: string }) => o.shiftId)).not.toContain(s);
    expect((await call('infirmiere', 'GET', '/shift-offers')).json().map((o: { shiftId: string }) => o.shiftId)).not.toContain(s);

    const offerId = offer.json().id;
    expect((await call('prepose4', 'POST', `/shift-offers/${offerId}/respond`, { available: true })).statusCode).toBe(200);
    expect((await call('prepose2', 'POST', `/shift-offers/${offerId}/respond`, { available: true })).json().error).toBe('candidate_unavailable');
    expect((await call('infirmiere', 'POST', `/shift-offers/${offerId}/respond`, { available: true })).statusCode).toBe(403);
    const managerView = (await call('responsable', 'GET', '/shift-offers')).json().find((o: { id: string }) => o.id === offerId);
    expect(managerView.responses).toMatchObject([{ user: { id: ids.userId('prepose4') }, available: true }]);
    expect(managerView.absentUser).toMatchObject({ id: ids.userId('prepose1') });

    const confirmed = await call('responsable', 'POST', `/shift-offers/${offerId}/confirm`, { userId: ids.userId('prepose4') });
    expect(confirmed.statusCode, confirmed.body).toBe(200);
    const day = await shiftsOn(date);
    expect(day.find((x) => x.id === s)).toMatchObject({ coverage: 'covered', replacedBy: { id: ids.userId('prepose4') } });
    expect(day.find((x) => x.id === confirmed.json().replacementShiftId)).toMatchObject({
      user: { id: ids.userId('prepose4') }, replaces: { shiftId: s, user: { id: ids.userId('prepose1') } }, autoConfirmed: false, absent: false,
    });
    expect((await call('prepose4', 'GET', '/shift-offers')).json().map((o: { id: string }) => o.id)).not.toContain(offerId);
    const detail = (await call('responsable', 'GET', `/absences/${absenceId}`)).json();
    expect(detail.shifts[0]).toMatchObject({ status: 'covered', replacement: { user: { id: ids.userId('prepose4') }, autoConfirmed: false } });
  });

  it('placement direct ; un autre rôle est refusé ; retirer le quart du remplaçant le remet à combler', async () => {
    const date = plus(today, 93);
    const s = await shift('prepose1', date, '10:00', '14:00');
    await absent('prepose1', s);
    expect((await call('responsable', 'POST', `/shifts/${s}/assign`, { userId: ids.userId('infirmiere') })).json().error).toBe('candidate_role');
    const assigned = await call('responsable', 'POST', `/shifts/${s}/assign`, { userId: ids.userId('prepose2') });
    expect(assigned.statusCode, assigned.body).toBe(200);
    expect((await call('responsable', 'POST', `/shifts/${s}/assign`, { userId: ids.userId('prepose3') })).json().error).toBe('shift_not_uncovered');
    await call('responsable', 'POST', `/shifts/${assigned.json().replacementShiftId}/cancel`);
    expect((await shiftsOn(date)).find((x) => x.id === s)).toMatchObject({ coverage: 'uncovered', replacedBy: null });
  });

  it('retirer une offre : le quart redevient à combler', async () => {
    const date = plus(today, 94);
    const s = await shift('prepose1', date, '10:00', '14:00');
    await absent('prepose1', s);
    const offer = (await call('responsable', 'POST', `/shifts/${s}/offers`, {})).json();
    expect((await call('responsable', 'POST', `/shift-offers/${offer.id}/withdraw`)).statusCode).toBe(204);
    expect((await shiftsOn(date)).find((x) => x.id === s)?.coverage).toBe('uncovered');
  });
});

describe('faire l’horaire', () => {
  it('employé en absence ce jour-là : confirmation exigée ; heures de la semaine avant de placer', async () => {
    const date = plus(today, 95);
    await call('responsable', 'POST', '/absences', { type: 'vacation', startDate: date, userId: ids.userId('prepose2') });
    const refused = await call('responsable', 'POST', '/shifts', { userId: ids.userId('prepose2'), workDate: date, shiftTypeId: typeId });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toBe('employee_absent');
    const check = await call('responsable', 'GET', `/shifts/check?userId=${ids.userId('prepose2')}&workDate=${date}&shiftTypeId=${typeId}`);
    expect(check.json()).toMatchObject({ absent: true, threshold: 40 });
    expect(check.json().weeklyHoursWith - check.json().weeklyHours).toBeCloseTo(4);
    const long = await call('responsable', 'GET',
      `/shifts/check?userId=${ids.userId('prepose3')}&workDate=${date}&shiftTypeId=${typeId}&startTime=00:00&endTime=23:59`);
    expect(long.json().weeklyHoursWith).toBeGreaterThan(long.json().weeklyHours + 23);
  });
});

describe('tâches périodiques', () => {
  it('sans décision 1 h avant : le premier disponible est confirmé automatiquement', async () => {
    // Un préposé propre à ce test : le quart commence dans 30 minutes, à
    // n'importe quelle heure de la journée. Les préposés fictifs peuvent tous
    // être pris à ce moment-là (quart de soir du préposé 3 ; préposé 4 absent
    // ou désactivé, préposé 2 changé de rôle par d'autres fichiers en parallèle).
    const spare = await spareEmployee('Remplacant');
    const absentee = await spareEmployee('Absent');
    const start = await localIn(30);
    const end = await localIn(90);
    const s = await shiftFor(absentee.id, start.d, start.t, end.t < start.t ? '23:59' : end.t);
    await absentId(absentee.id, s);
    const offer = (await call('responsable', 'POST', `/shifts/${s}/offers`, {})).json();
    const { candidates } = (await call('responsable', 'GET', `/shifts/${s}/candidates`)).json();
    expect(candidates.find((c: { id: string }) => c.id === spare.id)).toMatchObject({ eligible: true });
    const answer = await app.inject({
      method: 'POST', url: `/shift-offers/${offer.id}/respond`, headers: bearer(spare.token), payload: { available: true },
    });
    expect(answer.statusCode, answer.body).toBe(200);

    const result = await runAbsenceJobs(app);
    expect(result.autoConfirmed).toBeGreaterThanOrEqual(1);
    const day = await shiftsOn(start.d);
    const original = day.find((x) => x.id === s)!;
    expect(original).toMatchObject({ coverage: 'covered', replacedBy: { id: spare.id } });
    const replacement = day.find((x) => x.replaces?.shiftId === s)!;
    expect(replacement).toMatchObject({ autoConfirmed: true, user: { id: spare.id } });
    const row = await app.db.selectFrom('absence_shifts').select(['covered_by']).where('shift_id', '=', s).executeTakeFirstOrThrow();
    expect(row.covered_by).toBeNull();
  });

  it('rappel à la responsable 12 h avant, une seule fois ; offre d’un quart commencé : fermée', async () => {
    const soon = await localIn(120);
    const soonEnd = await localIn(150);
    const absentee = await spareEmployee('Rappel');
    const s = await shiftFor(absentee.id, soon.d, soon.t, soonEnd.t < soon.t ? '23:59' : soonEnd.t, typeB);
    await absentId(absentee.id, s);
    expect((await runAbsenceJobs(app)).reminded).toBeGreaterThanOrEqual(1);
    const reminded = await app.db.selectFrom('absence_shifts').select('reminded_at').where('shift_id', '=', s).executeTakeFirstOrThrow();
    expect(reminded.reminded_at).not.toBeNull();
    await runAbsenceJobs(app);
    const again = await app.db.selectFrom('absence_shifts').select('reminded_at').where('shift_id', '=', s).executeTakeFirstOrThrow();
    expect(again.reminded_at?.getTime()).toBe(reminded.reminded_at?.getTime());

    const past = await localIn(-30);
    const pastEnd = await localIn(-5);
    const late = await spareEmployee('Commence');
    const started = await shiftFor(late.id, past.d, past.t, pastEnd.t < past.t ? '23:59' : pastEnd.t, typeB);
    await absentId(late.id, started);
    const offer = await app.db.insertInto('shift_offers').values({
      residence_id: RESIDENCE_A, shift_id: started, role: 'prepose', offered_by: ids.userId('responsable'),
    }).returning('id').executeTakeFirstOrThrow();
    await app.db.updateTable('absence_shifts').set({ status: 'offered' }).where('shift_id', '=', started).execute();
    expect((await runAbsenceJobs(app)).expired).toBeGreaterThanOrEqual(1);
    const closed = await app.db.selectFrom('shift_offers').select('closed_reason').where('id', '=', offer.id).executeTakeFirstOrThrow();
    expect(closed.closed_reason).toBe('expired');
  });
});
