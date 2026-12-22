// Feuilles de temps (routes/timesheets.ts, lib/timesheet.ts) sur une période
// de paie passée, aux chiffres connus d'avance.
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app.js';
import { hashPassword } from '../src/lib/passwords.js';
import { withResidence } from '../src/lib/rls.js';
import { addDays, localDate, payPeriod } from '../src/lib/time-calc.js';
import { buildTestApp, caller, ensureResidenceB, loginAll, PASSWORD, RESIDENCE_A, seedIds } from './helpers.js';

let app: App;
let call: ReturnType<typeof caller>;
let ids: Awaited<ReturnType<typeof seedIds>>;
let S: string;           // premier jour (dimanche) d'une période de paie passée
let inactiveId: string;

const TZ = 'America/Toronto';
const at = (day: string, time: string) => sql<Date>`(${day}::date + ${time}::time) AT TIME ZONE ${TZ}`;

beforeAll(async () => {
  app = await buildTestApp();
  await ensureResidenceB(app);
  call = caller(app, await loginAll(app, ['responsable', 'prepose1', 'prepose-b']));
  ids = await seedIds(app);
  S = payPeriod(addDays(localDate(new Date(), TZ), -45), '2026-01-04', 2).start;

  const jour = await app.db.selectFrom('shift_types').select('id').where('residence_id', '=', RESIDENCE_A).where('label', '=', 'Jour')
    .executeTakeFirstOrThrow();
  const repas = await withResidence(app.db, RESIDENCE_A, (db) => db.selectFrom('break_types').select('id').where('label', '=', 'Repas')
    .executeTakeFirstOrThrow());
  // Prévu : lundi et mardi, Jour 07:00-15:00
  await app.db.insertInto('shifts').values([1, 2].map((d) => ({
    residence_id: RESIDENCE_A, user_id: ids.userId('prepose1'), shift_type_id: jour.id, work_date: addDays(S, d),
    start_time: '07:00', end_time: '15:00', created_by: ids.userId('responsable'),
  }))).execute();

  inactiveId = (await app.db.insertInto('users').values({
    residence_id: RESIDENCE_A, email: 'ancien@exemple.test', password_hash: await hashPassword(PASSWORD),
    first_name: 'Ancien', last_name: 'Employé', role: 'prepose', is_active: false,
  }).returning('id').executeTakeFirstOrThrow()).id;

  const manual = (user: string) => ({ residence_id: RESIDENCE_A, user_id: user, method: 'manual' as const, recorded_by: ids.userId('responsable'), reason: 'test' });
  const p1 = manual(ids.userId('prepose1'));
  const p3 = manual(ids.userId('prepose3'));
  await withResidence(app.db, RESIDENCE_A, async (db) => {
    await db.insertInto('time_punches').values([
      // Lundi : 07:00-15:00, repas 30 min non payé → 7 h 30
      { ...p1, kind: 'shift_start', at: at(addDays(S, 1), '07:00') },
      { ...p1, kind: 'break_start', at: at(addDays(S, 1), '12:00'), break_type_id: repas.id },
      { ...p1, kind: 'break_end', at: at(addDays(S, 1), '12:30') },
      { ...p1, kind: 'shift_end', at: at(addDays(S, 1), '15:00') },
      // Mardi : prévu, aucun pointage → absence de 8 h
      // Mercredi : hors horaire, 08:00-12:00 → 4 h
      { ...p1, kind: 'shift_start', at: at(addDays(S, 3), '08:00') },
      { ...p1, kind: 'shift_end', at: at(addDays(S, 3), '12:00') },
      // Jeudi : départ jamais pointé → compte 0
      { ...p1, kind: 'shift_start', at: at(addDays(S, 4), '07:00') },
      // Ancien employé : 4 h le vendredi
      { ...manual(inactiveId), kind: 'shift_start', at: at(addDays(S, 5), '08:00') },
      { ...manual(inactiveId), kind: 'shift_end', at: at(addDays(S, 5), '12:00') },
    ]).execute();
    // prepose3, deuxième semaine : 5 × 9 h (dimanche → jeudi) = 45 h → 5 h supplémentaires
    for (let d = 7; d < 12; d++) {
      await db.insertInto('time_punches').values([
        { ...p3, kind: 'shift_start', at: at(addDays(S, d), '08:00') },
        { ...p3, kind: 'shift_end', at: at(addDays(S, d), '17:00') },
      ]).execute();
    }
  });
});

afterAll(async () => { await app.close(); });

type Row = { user: { id: string; isActive: boolean }; status: string; frozen: boolean; totals: Record<string, number>; openSessions: number; manualPunches: number };
const list = async (period = S) => (await call('responsable', 'GET', `/timesheets?period=${period}`)).json();
const rowOf = (rows: Row[], id: string) => rows.find((r) => r.user.id === id)!;

describe('feuilles de temps', () => {
  it('période de paie : deux semaines, voisines, et n’importe quel jour de la période', async () => {
    const res = await list(addDays(S, 9));
    expect(res.period).toEqual({ start: S, end: addDays(S, 13), previous: addDays(S, -14), next: addDays(S, 14), current: false });
  });

  it('heures prévues, travaillées, pauses, absences ; quart non fermé compté 0', async () => {
    const row = rowOf((await list()).rows, ids.userId('prepose1'));
    expect(row.status).toBe('pending');
    expect(row.totals).toEqual({
      plannedMinutes: 960, workedMinutes: 450 + 240, regularMinutes: 690, overtimeMinutes: 0,
      paidBreakMinutes: 0, unpaidBreakMinutes: 30, absenceMinutes: 480,
    });
    expect(row).toMatchObject({ daysWorked: 2, openSessions: 1, manualPunches: 7 });
  });

  it('au-delà de 40 h dans la semaine : heures supplémentaires', async () => {
    const row = rowOf((await list()).rows, ids.userId('prepose3'));
    expect(row.totals).toMatchObject({ workedMinutes: 2700, regularMinutes: 2400, overtimeMinutes: 300 });
  });

  it('employés listés : actifs, et désactivés qui ont pointé ; ni la responsable ni une autre résidence', async () => {
    const res = await list();
    const users = res.rows.map((r: Row) => r.user.id);
    expect(users).toContain(ids.userId('prepose4'));                       // actif, sans pointage
    expect(rowOf(res.rows, inactiveId)).toMatchObject({ user: { isActive: false }, totals: { workedMinutes: 240 } });
    expect(users).not.toContain(ids.userId('responsable'));
    expect(users).not.toContain(ids.userId('prepose-b'));
    // Total de l'équipe = somme des lignes
    expect(res.totals.workedMinutes).toBe(res.rows.reduce((s: number, r: Row) => s + r.totals.workedMinutes, 0));
  });

  it('feuille approuvée : totaux figés à l’approbation', async () => {
    await withResidence(app.db, RESIDENCE_A, (db) => db.insertInto('timesheets').values({
      residence_id: RESIDENCE_A, user_id: ids.userId('prepose3'), period_start: S, period_end: addDays(S, 13), status: 'approved',
      worked_minutes: 2000, regular_minutes: 2000, overtime_minutes: 0, paid_break_minutes: 0, unpaid_break_minutes: 0,
      absence_minutes: 0, reviewed_by: ids.userId('responsable'), reviewed_at: new Date(),
    }).execute());
    const row = rowOf((await list()).rows, ids.userId('prepose3'));
    expect(row).toMatchObject({ status: 'approved', frozen: true, totals: { workedMinutes: 2000, overtimeMinutes: 0 } });
  });

  it('détail jour par jour : quart prévu manqué, périodes, quart non fermé', async () => {
    const res = await call('responsable', 'GET', `/timesheets/${ids.userId('prepose1')}?period=${S}`);
    expect(res.statusCode).toBe(200);
    const detail = res.json();
    const day = (d: number) => detail.days.find((x: { date: string }) => x.date === addDays(S, d));
    expect(day(1)).toMatchObject({ workedMinutes: 450, shifts: [{ label: 'Jour', missed: false }], sessions: [{ manual: true, breaks: [{ label: 'Repas' }] }] });
    expect(day(2)).toMatchObject({ absenceMinutes: 480, shifts: [{ missed: true }], sessions: [] });
    expect(day(3)).toMatchObject({ workedMinutes: 240, shifts: [] });
    expect(day(4)).toMatchObject({ workedMinutes: 0, sessions: [{ end: null, workedMinutes: 0 }] });
    expect(detail).toMatchObject({ status: 'pending', events: [], reviewedAt: null });
  });

  it('réservé à la responsable ; employé d’une autre résidence introuvable', async () => {
    expect((await call('prepose1', 'GET', '/timesheets')).statusCode).toBe(403);
    expect((await call('responsable', 'GET', `/timesheets/${ids.userId('prepose-b')}`)).statusCode).toBe(404);
    expect((await call('responsable', 'GET', `/timesheets/${ids.userId('responsable')}`)).statusCode).toBe(404);
  });
});
