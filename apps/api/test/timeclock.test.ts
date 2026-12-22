// Pointage (routes/timeclock.ts, migration 0020) : quart et pauses, pointages
// incohérents, clics simultanés, zone géographique, rôles, isolation,
// fonctionnalité activable, heures supplémentaires, période verrouillée.
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app.js';
import { withResidence } from '../src/lib/rls.js';
import { addDays, localDate, weekStart } from '../src/lib/time-calc.js';
import { bearer, buildTestApp, caller, ensureResidenceB, loginAll, RESIDENCE_A, RESIDENCE_B, seedIds } from './helpers.js';

let app: App;
let call: ReturnType<typeof caller>;
let tokens: Record<string, string>;
let ids: Awaited<ReturnType<typeof seedIds>>;
let breaks: Record<string, string>;   // libellé → id

const TZ = 'America/Toronto';
// Centre fictif de la résidence et deux positions (≈ 50 m et ≈ 5 km)
const CENTER = { lat: 45.5017, lng: -73.5673 };
const NEAR = { lat: 45.5021, lng: -73.5670, accuracy: 15 };
const FAR = { lat: 45.5467, lng: -73.5673, accuracy: 15 };

beforeAll(async () => {
  app = await buildTestApp();
  await ensureResidenceB(app);
  tokens = await loginAll(app, ['responsable', 'infirmiere', 'prepose1', 'prepose2', 'prepose3', 'prepose4', 'prepose-b']);
  call = caller(app, tokens);
  ids = await seedIds(app);
  const list = (await call('prepose1', 'GET', '/timeclock/break-types')).json() as { id: string; label: string }[];
  breaks = Object.fromEntries(list.map((b) => [b.label, b.id]));
});

afterAll(async () => { await app.close(); });

const me = async (who: string) => (await call(who, 'GET', '/timeclock/me')).json();
const punch = (who: string, payload: object) => call(who, 'POST', '/timeclock/punch', payload);

describe('pointer un quart', () => {
  it('pauses par défaut : Pause (payée) et Repas (non payé)', async () => {
    const list = (await call('prepose1', 'GET', '/timeclock/break-types')).json();
    expect(list.map((b: { label: string; paid: boolean; expectedMinutes: number }) => [b.label, b.paid, b.expectedMinutes]))
      .toEqual([['Pause', true, 15], ['Repas', false, 30]]);
  });

  it('début, pause, départ pendant la pause ; les pointages incohérents sont refusés', async () => {
    expect(await me('prepose1')).toMatchObject({ status: 'off', canPunch: true, geofence: { enabled: false } });

    expect((await punch('prepose1', { kind: 'break_start', breakTypeId: breaks.Pause })).json().error).toBe('not_on_shift');
    expect((await punch('prepose1', { kind: 'shift_end' })).json().error).toBe('not_on_shift');

    const started = await punch('prepose1', { kind: 'shift_start' });
    expect(started.statusCode).toBe(201);
    expect(started.json()).toMatchObject({ status: 'working', geo: null });
    expect((await punch('prepose1', { kind: 'shift_start' })).json().error).toBe('already_on_shift');
    expect((await punch('prepose1', { kind: 'break_end' })).json().error).toBe('not_on_break');
    expect((await punch('prepose1', { kind: 'break_start' })).json().error).toBe('invalid_break_type');

    const onBreak = await punch('prepose1', { kind: 'break_start', breakTypeId: breaks.Repas });
    expect(onBreak.json()).toMatchObject({ status: 'on_break', currentBreak: { label: 'Repas', paid: false, expectedMinutes: 30 } });
    expect((await punch('prepose1', { kind: 'break_start', breakTypeId: breaks.Pause })).json().error).toBe('already_on_break');

    // Départ pendant la pause : fin de pause et fin de quart au même instant
    const ended = await punch('prepose1', { kind: 'shift_end' });
    expect(ended.statusCode).toBe(201);
    expect(ended.json().status).toBe('off');
    const rows = await withResidence(app.db, RESIDENCE_A, (db) => db.selectFrom('time_punches')
      .select(['kind', 'at', 'method', 'recorded_by']).where('user_id', '=', ids.userId('prepose1')).orderBy('recorded_at').execute());
    expect(rows.map((r) => r.kind)).toEqual(['shift_start', 'break_start', 'break_end', 'shift_end']);
    expect(rows[2]!.at.getTime()).toBe(rows[3]!.at.getTime());
    expect(rows.every((r) => r.method === 'self' && r.recorded_by === ids.userId('prepose1'))).toBe(true);

    const today = localDate(new Date(), TZ);
    const history = (await call('prepose1', 'GET', `/timeclock/me/history?from=${today}&to=${today}`)).json();
    expect(history.days[0].sessions).toHaveLength(1);
    expect(history.days[0].sessions[0]).toMatchObject({ abandoned: false, manual: false, breaks: [{ label: 'Repas' }] });
  });

  it('deux clics simultanés : un seul début de quart', async () => {
    const results = await Promise.all([punch('infirmiere', { kind: 'shift_start' }), punch('infirmiere', { kind: 'shift_start' })]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    const starts = await withResidence(app.db, RESIDENCE_A, (db) => db.selectFrom('time_punches').select('id')
      .where('user_id', '=', ids.userId('infirmiere')).where('kind', '=', 'shift_start').execute());
    expect(starts).toHaveLength(1);
    await punch('infirmiere', { kind: 'shift_end' });
  });

  it('quart oublié il y a 3 jours : l’employé est hors service et peut commencer un nouveau quart', async () => {
    const old = new Date(Date.now() - 3 * 86_400_000);
    await withResidence(app.db, RESIDENCE_A, (db) => db.insertInto('time_punches').values({
      residence_id: RESIDENCE_A, user_id: ids.userId('infirmiere'), kind: 'shift_start', at: old,
      method: 'manual', recorded_by: ids.userId('responsable'), reason: 'test',
    }).execute());
    expect((await me('infirmiere')).status).toBe('off');
    expect((await punch('infirmiere', { kind: 'shift_start' })).statusCode).toBe(201);
    expect((await punch('infirmiere', { kind: 'shift_end' })).statusCode).toBe(201);
  });

  it('un pointage enregistré ne se modifie pas ; l’annulation, oui (motif)', async () => {
    const [row] = await withResidence(app.db, RESIDENCE_A, (db) => db.selectFrom('time_punches').select('id')
      .where('user_id', '=', ids.userId('prepose1')).limit(1).execute());
    await expect(withResidence(app.db, RESIDENCE_A, (db) => db.updateTable('time_punches')
      .set({ at: new Date(0) }).where('id', '=', row!.id).execute())).rejects.toThrow(/ne se modifie pas/);
    await expect(withResidence(app.db, RESIDENCE_A, (db) => db.updateTable('time_punches')
      .set({ voided_at: new Date() }).where('id', '=', row!.id).execute())).rejects.toThrow();   // sans auteur ni motif
  });
});

describe('rôles et fonctionnalité activable', () => {
  it('la responsable ne pointe pas', async () => {
    expect((await call('responsable', 'GET', '/timeclock/me')).json().error).toBe('timeclock_employees_only');
    expect((await punch('responsable', { kind: 'shift_start' })).json().error).toBe('timeclock_employees_only');
  });

  it('Pointage en consultation : historique visible, pointage refusé ; masqué : tout refusé', async () => {
    const set = async (level: string | null) => {
      await app.db.insertInto('residence_features').values({ residence_id: RESIDENCE_A, feature: 'timeclock', role: 'prepose', level })
        .onConflict((oc) => oc.columns(['residence_id', 'feature', 'role']).doUpdateSet({ level })).execute();
      app.features.invalidate(RESIDENCE_A);
    };
    try {
      await set('read');
      expect((await me('prepose2')).canPunch).toBe(false);
      expect((await punch('prepose2', { kind: 'shift_start' })).json().error).toBe('feature_read_only');
      await set('off');
      expect((await call('prepose2', 'GET', '/timeclock/me')).json().error).toBe('feature_disabled');
    } finally {
      await set(null);
    }
  });

  it('pauses : la responsable les gère, l’employé non', async () => {
    expect((await call('prepose1', 'POST', '/timeclock/break-types', { label: 'X', paid: true, expectedMinutes: 10 })).statusCode).toBe(403);
    const created = await call('responsable', 'POST', '/timeclock/break-types', { label: 'Pause café', paid: true, expectedMinutes: 10, maxMinutes: 15 });
    expect(created.statusCode).toBe(201);
    expect((await call('responsable', 'POST', '/timeclock/break-types', { label: 'Pause café', paid: true, expectedMinutes: 10 })).statusCode).toBe(409);
    expect((await call('responsable', 'POST', '/timeclock/break-types', { label: 'Y', paid: true, expectedMinutes: 30, maxMinutes: 10 })).json().error)
      .toBe('invalid_break_max');
    const disabled = await call('responsable', 'PATCH', `/timeclock/break-types/${created.json().id}`, { isActive: false });
    expect(disabled.json().isActive).toBe(false);
    expect((await call('prepose1', 'GET', '/timeclock/break-types')).json().map((b: { label: string }) => b.label)).not.toContain('Pause café');
    expect((await call('responsable', 'GET', '/timeclock/break-types?all=true')).json().map((b: { label: string }) => b.label)).toContain('Pause café');
  });
});

describe('isolation des résidences', () => {
  it('une autre résidence ne voit ni ne modifie les pauses ; pas de pause d’une autre résidence', async () => {
    const res = await app.inject({ method: 'GET', url: '/timeclock/break-types', headers: bearer(tokens['prepose-b']!) });
    expect(res.json()).toEqual([]);   // la résidence B de test n'a pas de pauses
    await punch('prepose-b', { kind: 'shift_start' });
    expect((await punch('prepose-b', { kind: 'break_start', breakTypeId: breaks.Pause })).json().error).toBe('invalid_break_type');
    await punch('prepose-b', { kind: 'shift_end' });
    const own = await withResidence(app.db, RESIDENCE_B, (db) => db.selectFrom('time_punches').select('residence_id').execute());
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((r) => r.residence_id === RESIDENCE_B)).toBe(true);
  });
});

describe('zone géographique', () => {
  it('activée : position vérifiée, jamais enregistrée ; hors zone enregistré quand même', async () => {
    expect((await call('responsable', 'PATCH', '/timeclock/settings', { geofence: { enabled: true } })).json().error)
      .toBe('geofence_center_required');
    const set = await call('responsable', 'PATCH', '/timeclock/settings', { geofence: { enabled: true, ...CENTER, radiusM: 200 } });
    expect(set.json().geofence).toMatchObject({ enabled: true, radiusM: 200, lat: CENTER.lat });
    // L'employé sait que la zone est vérifiée, sans voir son centre
    expect((await call('prepose4', 'GET', '/timeclock/settings')).json().geofence).toMatchObject({ enabled: true, lat: null, lng: null });

    try {
      const inside = await punch('prepose4', { kind: 'shift_start', location: NEAR });
      expect(inside.json().geo).toMatchObject({ status: 'inside' });
      const outside = await punch('prepose4', { kind: 'break_start', breakTypeId: breaks.Pause, location: FAR });
      expect(outside.statusCode).toBe(201);
      expect(outside.json().geo.status).toBe('outside');
      expect(outside.json().geo.distanceM).toBeGreaterThan(4000);
      expect((await punch('prepose4', { kind: 'break_end', locationError: 'denied' })).json().geo.status).toBe('denied');
      expect((await punch('prepose4', { kind: 'shift_end' })).json().geo.status).toBe('unavailable');

      const rows = await withResidence(app.db, RESIDENCE_A, (db) => db.selectFrom('time_punches').selectAll()
        .where('user_id', '=', ids.userId('prepose4')).orderBy('recorded_at').execute());
      expect(rows.map((r) => r.geo_status)).toEqual(['inside', 'outside', 'denied', 'unavailable']);
      // Aucune coordonnée de l'employé nulle part dans la ligne
      expect(JSON.stringify(rows)).not.toContain(String(FAR.lat));
      expect(JSON.stringify(rows)).not.toContain(String(NEAR.lat));
    } finally {
      await call('responsable', 'PATCH', '/timeclock/settings', { geofence: { enabled: false } });
    }
  });

  it('réglages : période de paie alignée sur le premier jour de la semaine', async () => {
    expect((await call('responsable', 'PATCH', '/timeclock/settings', { payPeriodAnchor: '2026-01-05' })).json().error)
      .toBe('invalid_pay_period');   // lundi, semaine du dimanche
    // Premier jour de semaine le plus proche ; l'aller-retour redonne la même période
    const monday = await call('responsable', 'PATCH', '/timeclock/settings', { weekStartsOn: 1 });
    expect(monday.json()).toMatchObject({ weekStartsOn: 1, payPeriodAnchor: '2026-01-05' });
    const back = await call('responsable', 'PATCH', '/timeclock/settings', { weekStartsOn: 0 });
    expect(back.json()).toMatchObject({ weekStartsOn: 0, payPeriodAnchor: '2026-01-04', weeklyOvertimeHours: 40 });
    expect((await call('prepose1', 'PATCH', '/timeclock/settings', { weeklyOvertimeHours: 30 })).statusCode).toBe(403);
  });
});

describe('présences (responsable)', () => {
  it('chaque employé qui pointe, avec son statut ; ni la responsable ni une autre résidence', async () => {
    expect((await call('prepose1', 'GET', '/timeclock/presence')).statusCode).toBe(403);

    await punch('prepose2', { kind: 'shift_start' });
    const board = (await call('responsable', 'GET', '/timeclock/presence')).json();
    const byId = new Map(board.employees.map((e: { user: { id: string } }) => [e.user.id, e]));
    expect(byId.has(ids.userId('responsable'))).toBe(false);
    expect(board.employees.every((e: { user: { role: string } }) => ['prepose', 'infirmiere'].includes(e.user.role))).toBe(true);
    expect(byId.get(ids.userId('prepose2'))).toMatchObject({ status: 'working', since: expect.any(String) });
    expect(byId.get(ids.userId('prepose1'))).toMatchObject({ status: 'done' });   // quart fait plus haut
    expect(byId.get(ids.userId('prepose4'))).toMatchObject({ status: 'done', outsideZone: true });
    // Les compteurs correspondent à la liste
    const total = Object.values(board.counts as Record<string, number>).reduce((a, b) => a + b, 0);
    expect(total).toBe(board.employees.length);
    expect(board.counts.working).toBeGreaterThanOrEqual(1);

    await punch('prepose2', { kind: 'break_start', breakTypeId: breaks.Repas });
    const onBreak = (await call('responsable', 'GET', '/timeclock/presence')).json().employees
      .find((e: { user: { id: string } }) => e.user.id === ids.userId('prepose2'));
    expect(onBreak).toMatchObject({ status: 'on_break', currentBreak: { label: 'Repas', overMax: false } });
    await punch('prepose2', { kind: 'shift_end' });
  });

  it('module Pointage masqué pour un employé : absent du tableau', async () => {
    const set = (level: string | null) => app.db.insertInto('user_features')
      .values({ residence_id: RESIDENCE_A, user_id: ids.userId('prepose3'), feature: 'timeclock', level: level ?? 'off' }).execute();
    await set('off');
    app.features.invalidate(RESIDENCE_A);
    try {
      const board = (await call('responsable', 'GET', '/timeclock/presence')).json();
      expect(board.employees.some((e: { user: { id: string } }) => e.user.id === ids.userId('prepose3'))).toBe(false);
    } finally {
      await app.db.updateTable('user_features').set({ revoked_at: new Date(), revoke_reason: 'removed' })
        .where('user_id', '=', ids.userId('prepose3')).where('revoked_at', 'is', null).execute();
      app.features.invalidate(RESIDENCE_A);
    }
  });
});

describe('heures et heures supplémentaires', () => {
  // Cinq quarts de 9 h (8 h à 17 h, repas de 30 min non payé) du dimanche au
  // jeudi d'une semaine passée : 42 h 30 travaillées → 2 h 30 supplémentaires
  it('historique : heures travaillées, pauses, 40 h par semaine', async () => {
    const week = addDays(weekStart(localDate(new Date(), TZ), 0), -14);
    const user = ids.userId('prepose2');
    const at = (day: string, time: string) => sql<Date>`(${day}::date + ${time}::time) AT TIME ZONE ${TZ}`;
    await withResidence(app.db, RESIDENCE_A, async (db) => {
      for (let i = 0; i < 5; i++) {
        const day = addDays(week, i);
        const base = { residence_id: RESIDENCE_A, user_id: user, method: 'manual' as const, recorded_by: ids.userId('responsable'), reason: 'test' };
        await db.insertInto('time_punches').values([
          { ...base, kind: 'shift_start', at: at(day, '08:00') },
          { ...base, kind: 'break_start', at: at(day, '12:00'), break_type_id: breaks.Repas! },
          { ...base, kind: 'break_end', at: at(day, '12:30') },
          { ...base, kind: 'shift_end', at: at(day, '17:00') },
        ]).execute();
      }
    });
    const history = (await call('prepose2', 'GET', `/timeclock/me/history?from=${week}&to=${addDays(week, 6)}`)).json();
    expect(history.totals).toEqual({
      workedMinutes: 5 * 510, paidBreakMinutes: 0, unpaidBreakMinutes: 150, regularMinutes: 2400, overtimeMinutes: 150,
    });
    expect(history.days.map((d: { date: string; overtimeMinutes: number }) => [d.date, d.overtimeMinutes]))
      .toEqual([4, 3, 2, 1, 0].map((i) => [addDays(week, i), i === 4 ? 150 : 0]));
    expect(history.days[0].sessions[0].manual).toBe(true);

    // Une période plus courte garde les heures d'avant dans le seuil de la semaine
    const thursday = (await call('prepose2', 'GET', `/timeclock/me/history?from=${addDays(week, 4)}&to=${addDays(week, 4)}`)).json();
    expect(thursday.totals.overtimeMinutes).toBe(150);
    expect((await call('prepose2', 'GET', `/timeclock/me/history?from=${week}&to=${addDays(week, 90)}`)).json().error).toBe('invalid_range');
  });

  it('période verrouillée : pointage refusé', async () => {
    const today = localDate(new Date(), TZ);
    await withResidence(app.db, RESIDENCE_A, (db) => db.insertInto('timesheets').values({
      residence_id: RESIDENCE_A, user_id: ids.userId('prepose3'), period_start: addDays(today, -3), period_end: addDays(today, 3),
      status: 'approved', worked_minutes: 0, regular_minutes: 0, overtime_minutes: 0, paid_break_minutes: 0,
      unpaid_break_minutes: 0, absence_minutes: 0, reviewed_by: ids.userId('responsable'), reviewed_at: new Date(),
      locked_at: new Date(), locked_by: ids.userId('responsable'),
    }).execute());
    expect((await punch('prepose3', { kind: 'shift_start' })).json().error).toBe('period_locked');
  });
});
