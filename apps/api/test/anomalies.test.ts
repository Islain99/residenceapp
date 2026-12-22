// Anomalies du pointage : détection (lib/anomalies.ts, fonction pure), puis
// routes (routes/anomalies.ts) sur une période de paie passée.
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app.js';
import { detectAnomalies } from '../src/lib/anomalies.js';
import { withResidence } from '../src/lib/rls.js';
import { addDays, buildSessions, localDate, payPeriod, type BreakRule, type PunchKind } from '../src/lib/time-calc.js';
import { DEFAULT_SETTINGS, type PlannedShift, type PunchRow } from '../src/lib/timeclock.js';
import { computeTimesheet } from '../src/lib/timesheet.js';
import { buildTestApp, caller, ensureResidenceB, loginAll, RESIDENCE_A, seedIds } from './helpers.js';

// ---------------------------------------------------------------------
// Détection (sans base)
// ---------------------------------------------------------------------
const TZ = 'America/Toronto';
const local = (when: string) => new Date(`${when.replace(' ', 'T')}:00-05:00`);
const REPAS: BreakRule = { id: 'repas', label: 'Repas', paid: false, maxMinutes: 60 };
const RULES = new Map([[REPAS.id, REPAS]]);
let n = 0;
const punch = (kind: PunchKind, when: string, extra: Partial<PunchRow> = {}): PunchRow => ({
  id: `p${++n}`, kind, at: local(when), breakTypeId: kind === 'break_start' ? 'repas' : null, method: 'self', geoStatus: null, ...extra,
});
const shift = (id: string, date: string, absence: string | null = null): PlannedShift => ({
  id, label: 'Jour', workDate: date, start: local(`${date} 07:00`), end: local(`${date} 15:00`), absence,
});
// Période du 1er au 14 mars 2026 (dimanche → samedi)
const PERIOD = { start: '2026-03-01', end: '2026-03-14' };

function detect(punches: PunchRow[], shifts: PlannedShift[], now = '2026-03-20 12:00', trackedSince: Date | null = local('2026-02-01 00:00')) {
  const { sessions, issues } = buildSessions(punches, 16 * 3600_000);
  const settings = DEFAULT_SETTINGS;
  const sheet = computeTimesheet({ sessions, punches, shifts, rules: RULES, settings, timeZone: TZ, period: PERIOD, now: local(now) });
  return detectAnomalies({
    userId: 'u1', sessions, issues, punches, shifts, days: sheet.days, rules: RULES, settings, timeZone: TZ, period: PERIOD,
    now: local(now), trackedSince,
  });
}
const kinds = (list: { kind: string; details: Record<string, unknown> }[]) =>
  list.map((a) => (a.kind === 'rule_violation' ? `rule:${a.details.rule}` : a.kind)).sort();

describe('détection des anomalies', () => {
  it('journée normale : aucune anomalie', () => {
    const day = [punch('shift_start', '2026-03-02 06:58'), punch('break_start', '2026-03-02 11:00'),
      punch('break_end', '2026-03-02 11:30'), punch('shift_end', '2026-03-02 15:02')];
    expect(detect(day, [shift('s1', '2026-03-02')])).toEqual([]);
  });

  it('absence non justifiée ; une absence approuvée n’en est jamais une', () => {
    const found = detect([], [shift('s1', '2026-03-02'), shift('s2', '2026-03-03', 'vacation')]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: 'unexplained_absence', severity: 'high', shiftId: 's1', workDate: '2026-03-02', dedupeKey: 'unexplained_absence:s1' });
  });

  it('pas d’absence avant le premier pointage de l’employé (adoption du pointage)', () => {
    expect(detect([], [shift('s1', '2026-03-02')], undefined, null)).toEqual([]);
    expect(detect([], [shift('s1', '2026-03-02')], undefined, local('2026-03-05 07:00'))).toEqual([]);
  });

  it('travail pendant une absence approuvée : chevauchement', () => {
    const found = detect([punch('shift_start', '2026-03-03 07:00'), punch('shift_end', '2026-03-03 15:00')], [shift('s2', '2026-03-03', 'sick')]);
    expect(kinds(found)).toEqual(['overlap']);
    expect(found[0]).toMatchObject({ shiftId: 's2', details: { absence: 'sick' } });
  });

  it('retard, départ hâtif, pause trop longue, plus long que prévu', () => {
    const late = detect([punch('shift_start', '2026-03-02 07:20'), punch('shift_end', '2026-03-02 14:30')], [shift('s1', '2026-03-02')]);
    expect(kinds(late)).toEqual(['rule:late', 'rule:left_early']);
    expect(late.find((a) => a.details.rule === 'late')!.details.minutes).toBe(20);
    const breakTooLong = detect([punch('shift_start', '2026-03-02 07:00'), punch('break_start', '2026-03-02 11:00'),
      punch('break_end', '2026-03-02 12:30'), punch('shift_end', '2026-03-02 15:00')], [shift('s1', '2026-03-02')]);
    expect(kinds(breakTooLong)).toEqual(['rule:break_too_long']);
    expect(breakTooLong[0]!.details).toMatchObject({ minutes: 90, maxMinutes: 60 });
    const longer = detect([punch('shift_start', '2026-03-02 07:00'), punch('shift_end', '2026-03-02 17:00')], [shift('s1', '2026-03-02')]);
    expect(kinds(longer)).toEqual(['over_scheduled']);
    expect(longer[0]!.details).toEqual({ plannedMinutes: 480, workedMinutes: 600 });
  });

  it('double pointage, pause hors quart, départ jamais pointé, pause jamais terminée', () => {
    const found = detect([
      punch('shift_start', '2026-03-04 08:00'), punch('shift_start', '2026-03-04 08:05'), punch('shift_end', '2026-03-04 12:00'),
      punch('break_start', '2026-03-04 13:00'),
      punch('shift_start', '2026-03-05 08:00'), punch('break_start', '2026-03-05 10:00'),
      punch('shift_start', '2026-03-06 08:00'), punch('shift_end', '2026-03-06 12:00'),
    ], []);
    expect(kinds(found)).toEqual(['break_outside_shift', 'double_punch', 'missing_end', 'open_break']);
    expect(found.find((a) => a.kind === 'missing_end')).toMatchObject({ severity: 'high', workDate: '2026-03-05' });
  });

  it('quart encore en cours : pas d’anomalie ; ouvert au-delà de 16 h : départ manquant', () => {
    const open = [punch('shift_start', '2026-03-10 07:00')];
    expect(detect(open, [], '2026-03-10 12:00')).toEqual([]);
    expect(kinds(detect(open, [], '2026-03-11 12:00'))).toEqual(['missing_end']);
  });

  it('heures supplémentaires (au-delà de 40 h), saisie manuelle, hors zone', () => {
    const week = [1, 2, 3, 4, 5].flatMap((d) => [
      punch('shift_start', `2026-03-0${d} 08:00`, d === 1 ? { method: 'manual' } : {}),
      punch('shift_end', `2026-03-0${d} 17:00`, d === 2 ? { geoStatus: 'outside' } : {}),
    ]);
    const found = detect(week, []);
    expect(kinds(found)).toEqual(['manual_edit', 'overtime', 'rule:outside_zone']);
    expect(found.find((a) => a.kind === 'overtime')).toMatchObject({ workDate: '2026-03-05', details: { overtimeMinutes: 300 } });
  });

  it('hors de la période : ignoré', () => {
    expect(detect([], [shift('s1', '2026-02-27'), shift('s3', '2026-03-16')], '2026-03-20 12:00')).toEqual([]);
  });
});

// ---------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------
let app: App;
let call: ReturnType<typeof caller>;
let ids: Awaited<ReturnType<typeof seedIds>>;
let S: string;           // premier jour (dimanche) d'une période de paie passée
const at = (day: string, time: string) => sql<Date>`(${day}::date + ${time}::time) AT TIME ZONE ${TZ}`;

beforeAll(async () => {
  app = await buildTestApp();
  await ensureResidenceB(app);
  call = caller(app, await loginAll(app, ['responsable', 'prepose2', 'prepose-b']));
  ids = await seedIds(app);
  // Une autre période que les feuilles de temps (timesheets.test.ts)
  S = payPeriod(addDays(localDate(new Date(), TZ), -75), '2026-01-04', 2).start;
  const p2 = ids.userId('prepose2');
  const resp = ids.userId('responsable');

  const jour = await app.db.selectFrom('shift_types').select('id').where('residence_id', '=', RESIDENCE_A).where('label', '=', 'Jour')
    .executeTakeFirstOrThrow();
  // Lundi → jeudi, Jour 07:00-15:00
  const shifts = await app.db.insertInto('shifts').values([1, 2, 3, 4].map((d) => ({
    residence_id: RESIDENCE_A, user_id: p2, shift_type_id: jour.id, work_date: addDays(S, d),
    start_time: '07:00', end_time: '15:00', created_by: resp,
  }))).returning(['id', 'work_date']).execute();
  const shiftOn = (d: number) => shifts.find((s) => s.work_date === addDays(S, d))!.id;
  // Mercredi et jeudi : vacances approuvées
  const absence = await app.db.insertInto('absences').values({
    residence_id: RESIDENCE_A, user_id: p2, type: 'vacation', start_date: addDays(S, 3), end_date: addDays(S, 4),
    status: 'approved', requested_by: p2, decided_by: resp, decided_at: new Date(), vacation_days: '2',
  }).returning('id').executeTakeFirstOrThrow();
  await app.db.insertInto('absence_shifts').values([3, 4].map((d) => ({
    residence_id: RESIDENCE_A, absence_id: absence.id, shift_id: shiftOn(d),
  }))).execute();

  const self = { residence_id: RESIDENCE_A, user_id: p2, method: 'self' as const, recorded_by: p2 };
  await withResidence(app.db, RESIDENCE_A, (db) => db.insertInto('time_punches').values([
    // Lundi : arrivée à 07:20 (retard), départ 15:00
    { ...self, kind: 'shift_start', at: at(addDays(S, 1), '07:20') },
    { ...self, kind: 'shift_end', at: at(addDays(S, 1), '15:00') },
    // Mardi : rien → absence non justifiée
    // Mercredi : en vacances, mais a travaillé → chevauchement
    { ...self, kind: 'shift_start', at: at(addDays(S, 3), '07:00') },
    { ...self, kind: 'shift_end', at: at(addDays(S, 3), '15:00') },
    // Jeudi : en vacances, rien → aucune anomalie
  ]).execute());
});

afterAll(async () => { await app.close(); });

type Anomaly = { id: string; kind: string; status: string; workDate: string; details: Record<string, unknown>; user: { id: string } };
const list = async (query = '') => {
  const res = await call('responsable', 'GET', `/timeclock/anomalies?period=${S}${query}`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as { counts: { open: number; high: number; closed: number }; anomalies: Anomaly[] };
};
const mine = (list: Anomaly[]) => list.filter((a) => a.user.id === ids.userId('prepose2'));

describe('anomalies : routes', () => {
  it('détectées une seule fois ; l’absence approuvée n’est pas une absence', async () => {
    const first = mine((await list()).anomalies);
    expect(first.map((a) => (a.kind === 'rule_violation' ? `rule:${a.details.rule}` : `${a.kind}`)).sort())
      .toEqual(['overlap', 'rule:late', 'unexplained_absence']);
    expect(first.find((a) => a.kind === 'unexplained_absence')!.workDate).toBe(addDays(S, 2));
    expect(first.find((a) => a.kind === 'overlap')!.details).toMatchObject({ absence: 'vacation' });

    const again = mine((await list()).anomalies);
    expect(again.map((a) => a.id).sort()).toEqual(first.map((a) => a.id).sort());
    const detected = await withResidence(app.db, RESIDENCE_A, (db) => db.selectFrom('time_anomaly_events').select('id')
      .where('anomaly_id', 'in', first.map((a) => a.id)).where('action', '=', 'detected').execute());
    expect(detected).toHaveLength(first.length);
  });

  it('feuille de temps : vacances ni prévues ni absence ; anomalies ouvertes comptées', async () => {
    const sheet = (await call('responsable', 'GET', `/timesheets/${ids.userId('prepose2')}?period=${S}`)).json();
    expect(sheet.totals).toMatchObject({ plannedMinutes: 960, absenceMinutes: 480 });
    expect(sheet.openAnomalies).toBe(3);
    const thursday = sheet.days.find((d: { date: string }) => d.date === addDays(S, 4));
    expect(thursday).toMatchObject({ plannedMinutes: 0, absenceMinutes: 0, shifts: [{ absence: 'vacation', missed: false }] });
  });

  it('justifier (motif obligatoire), puis plus rien à faire ; rouvrir ; ignorer', async () => {
    const absence = mine((await list()).anomalies).find((a) => a.kind === 'unexplained_absence')!;
    const url = `/timeclock/anomalies/${absence.id}`;
    const noNote = await call('responsable', 'POST', `${url}/resolve`, { resolution: 'justified' });
    expect(noNote.statusCode).toBe(400);
    expect(noNote.json().error).toBe('comment_required');

    const resolved = await call('responsable', 'POST', `${url}/resolve`, { resolution: 'justified', note: 'Billet médical reçu' });
    expect(resolved.statusCode, resolved.body).toBe(200);
    expect(resolved.json()).toMatchObject({ status: 'resolved', resolution: 'justified', resolutionNote: 'Billet médical reçu', resolvedBy: expect.any(String) });
    expect((await call('responsable', 'POST', `${url}/resolve`, { resolution: 'accepted' })).json().error).toBe('anomaly_not_open');

    // Traitée : plus dans les ouvertes, dans les fermées ; pas recréée par la détection
    expect(mine((await list()).anomalies).map((a) => a.id)).not.toContain(absence.id);
    expect(mine((await list('&status=closed')).anomalies).map((a) => a.id)).toContain(absence.id);

    const reopened = await call('responsable', 'POST', `${url}/reopen`, {});
    expect(reopened.json()).toMatchObject({ status: 'open', resolution: null, resolvedBy: null });
    expect((await call('responsable', 'POST', `${url}/reopen`, {})).json().error).toBe('anomaly_not_closed');
    const dismissed = await call('responsable', 'POST', `${url}/dismiss`, {});
    expect(dismissed.json()).toMatchObject({ status: 'dismissed', resolution: null });
    expect(dismissed.json().events.map((e: { action: string }) => e.action)).toEqual(['detected', 'resolved', 'reopened', 'dismissed']);

    // Journal d'audit : la décision, jamais la note
    const audit = await app.db.selectFrom('audit_log').select('details').where('entity', '=', 'time_anomaly').where('entity_id', '=', absence.id).execute();
    expect(audit).toHaveLength(3);
    expect(JSON.stringify(audit)).not.toContain('Billet');
  });

  it('réservé à la responsable ; invisibles sans la résidence (RLS)', async () => {
    expect((await call('prepose2', 'GET', `/timeclock/anomalies?period=${S}`)).statusCode).toBe(403);
    expect((await call('prepose-b', 'GET', `/timeclock/anomalies?period=${S}`)).statusCode).toBe(403);
    const any = (await list('&status=all')).anomalies[0]!;
    expect((await call('prepose2', 'POST', `/timeclock/anomalies/${any.id}/dismiss`, {})).statusCode).toBe(403);
    // Sans app.residence_id, ou au nom d'une autre résidence : aucune ligne
    expect(await app.db.selectFrom('time_anomalies').select('id').where('id', '=', any.id).executeTakeFirst()).toBeUndefined();
    const fromB = await withResidence(app.db, '00000000-0000-4000-8000-0000000000b0', (db) =>
      db.selectFrom('time_anomalies').select('id').where('id', '=', any.id).executeTakeFirst());
    expect(fromB).toBeUndefined();
  });
});
