// Absences : demandes, absences signalées, approbation, refus, annulation,
// quarts à combler, drapeaux, réglages, banque de vacances, confidentialité.
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app.js';
import { buildTestApp, caller, ensureResidenceB, loginAll, RESIDENCE_A, seedIds } from './helpers.js';

let app: App;
let call: ReturnType<typeof caller>;
let ids: Awaited<ReturnType<typeof seedIds>>;
let today: string;
let nextMonday: string;

const plus = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const DEFAULTS = {
  sickNeedsApproval: false, vacationNoticeDays: 14, maxAbsentPrepose: null, maxAbsentInfirmiere: null,
  weeklyHoursWarning: 40, uncoveredReminderHours: 12, autoConfirmMinutes: 60, vacationYearStart: '05-01',
};

async function request(who: string, body: object) {
  const res = await call(who, 'POST', '/absences', body);
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

beforeAll(async () => {
  app = await buildTestApp();
  await ensureResidenceB(app);
  call = caller(app, await loginAll(app, ['responsable', 'infirmiere', 'prepose1', 'prepose2', 'prepose3', 'prepose4', 'admin', 'prepose-b']));
  ids = await seedIds(app);
  const { rows } = await sql<{ today: string; monday: string }>`
    SELECT (now() AT TIME ZONE timezone)::date::text AS today,
           ((now() AT TIME ZONE timezone)::date + (8 - extract(isodow FROM (now() AT TIME ZONE timezone))::int))::text AS monday
    FROM residences WHERE id = ${RESIDENCE_A}`.execute(app.db);
  ({ today, monday: nextMonday } = rows[0]!);
});

afterAll(async () => {
  await call('responsable', 'PUT', '/absence-settings', DEFAULTS);
  await app.close();
});

describe('demande de vacances', () => {
  it('aperçu : quarts touchés, préavis court, jours estimés, solde de l’année', async () => {
    const res = await call('prepose1', 'GET', `/absences/preview?type=vacation&startDate=${nextMonday}&endDate=${plus(nextMonday, 6)}`);
    expect(res.statusCode, res.body).toBe(200);
    const p = res.json();
    expect(p.shifts.length).toBeGreaterThan(0);
    expect(p.vacationDays).toBe(p.shifts.length);
    expect(p.flags.shortNotice).toBe(true);
    expect(p.appliesImmediately).toBe(false);
    expect(p.balance).toMatchObject({ yearStart: expect.stringMatching(/-05-01$/) });
    expect(p.othersAbsent).toEqual([]);
  });

  it('en attente, puis approuvée : ses quarts deviennent à combler ; la décision est signée', async () => {
    const a = await request('prepose1', { type: 'vacation', startDate: nextMonday, endDate: plus(nextMonday, 2), comment: 'Voyage' });
    expect(a).toMatchObject({ status: 'pending', type: 'vacation', comment: 'Voyage', flags: { shortNotice: true }, decidedBy: null });

    const open = (await call('responsable', 'GET', '/absences?status=open')).json().map((x: { id: string }) => x.id);
    expect(open).toContain(a.id);

    const approved = await call('responsable', 'POST', `/absences/${a.id}/approve`, { vacationDays: 2.5, comment: 'Bon voyage' });
    expect(approved.json()).toMatchObject({ status: 'approved', vacationDays: 2.5, decidedBy: { id: ids.userId('responsable') }, autoApplied: false });
    const detail = (await call('prepose1', 'GET', `/absences/${a.id}`)).json();
    expect(detail.shifts.length).toBeGreaterThan(0);
    expect(detail.shifts.every((s: { status: string }) => s.status === 'uncovered')).toBe(true);
    // Jours déjà couverts par cette absence : plus comptés dans une autre demande de vacances
    const after = (await call('prepose1', 'GET', `/absences/preview?type=vacation&startDate=${nextMonday}&endDate=${plus(nextMonday, 6)}`)).json();
    const covered = new Set(detail.shifts.map((d: { shiftId: string }) => d.shiftId));
    expect(covered.size).toBeGreaterThan(0);
    expect(after.shifts.some((s: { shiftId: string }) => covered.has(s.shiftId))).toBe(false);
    expect(after.vacationDays).toBe(new Set(after.shifts.map((s: { workDate: string }) => s.workDate)).size);

    expect((await call('responsable', 'POST', `/absences/${a.id}/approve`, {})).json().error).toBe('absence_not_pending');
    const overlap = await call('prepose1', 'POST', '/absences', { type: 'personal', startDate: plus(nextMonday, 1) });
    expect(overlap.statusCode).toBe(409);
    expect(overlap.json().error).toBe('absence_overlap');
  });

  it('confidentialité : un collègue ou l’infirmière ne voient pas la demande', async () => {
    const a = await request('prepose2', { type: 'personal', startDate: plus(nextMonday, 3), comment: 'Rendez-vous personnel' });
    expect((await call('prepose1', 'GET', `/absences/${a.id}`)).statusCode).toBe(404);
    const nurse = (await call('infirmiere', 'GET', '/absences')).json().map((x: { id: string }) => x.id);
    expect(nurse).not.toContain(a.id);
    const audit = await app.db.selectFrom('audit_log').select('details').where('entity', '=', 'absence').where('entity_id', '=', a.id).execute();
    expect(JSON.stringify(audit)).not.toContain('Rendez-vous');
  });

  it('refus : commentaire obligatoire ; les quarts ne changent pas', async () => {
    const a = await request('prepose3', { type: 'training', startDate: plus(nextMonday, 4) });
    expect((await call('responsable', 'POST', `/absences/${a.id}/refuse`, { comment: '  ' })).statusCode).toBe(400);
    const refused = await call('responsable', 'POST', `/absences/${a.id}/refuse`, { comment: 'Formation reportée en janvier' });
    expect(refused.json()).toMatchObject({ status: 'refused', decisionComment: 'Formation reportée en janvier' });
    expect((await call('prepose3', 'GET', `/absences/${a.id}`)).json().shifts).toEqual([]);
  });

  it('refuse : date passée, « autre » sans commentaire, fin avant le début, préposé pour un autre', async () => {
    const errors = await Promise.all([
      call('prepose4', 'POST', '/absences', { type: 'vacation', startDate: plus(today, -3) }),
      call('prepose4', 'POST', '/absences', { type: 'other', startDate: plus(today, 30) }),
      call('prepose4', 'POST', '/absences', { type: 'vacation', startDate: plus(today, 30), endDate: plus(today, 29) }),
      call('prepose4', 'POST', '/absences', { type: 'vacation', startDate: plus(today, 30), userId: ids.userId('prepose3') }),
    ]);
    expect(errors.map((r) => r.json().error)).toEqual(['date_in_past', 'comment_required', 'invalid_range', 'forbidden']);
  });
});

describe('absence signalée (maladie, imprévu)', () => {
  it('s’applique tout de suite, sans approbation ; seulement pour aujourd’hui ou demain', async () => {
    const a = await request('prepose4', { type: 'sick', startDate: today });
    expect(a).toMatchObject({ status: 'approved', autoApplied: true, decidedBy: null });
    const later = await call('prepose4', 'POST', '/absences', { type: 'sick', startDate: plus(today, 5) });
    expect(later.json().error).toBe('report_window');
  });

  it('la résidence peut exiger l’approbation', async () => {
    await call('responsable', 'PUT', '/absence-settings', { ...DEFAULTS, sickNeedsApproval: true });
    try {
      const a = await request('prepose2', { type: 'unforeseen', startDate: plus(today, 1) });
      expect(a.status).toBe('pending');
    } finally {
      await call('responsable', 'PUT', '/absence-settings', DEFAULTS);
    }
  });

  it('un seul quart : la date est celle du quart ; un quart d’un autre employé est refusé', async () => {
    const shift = await app.db.selectFrom('shifts').select(['id', 'work_date', 'user_id'])
      .where('residence_id', '=', RESIDENCE_A).where('cancelled_at', 'is', null)
      .where('user_id', '=', ids.userId('prepose3')).where('work_date', '>=', plus(nextMonday, 4)).where('replaces_shift_id', 'is', null)
      .orderBy('work_date').executeTakeFirstOrThrow();
    const other = await call('prepose2', 'POST', '/absences', { type: 'personal', shiftId: shift.id });
    expect(other.json().error).toBe('invalid_shift');
    const a = await request('responsable', { type: 'personal', shiftId: shift.id, userId: ids.userId('prepose3') });
    expect(a).toMatchObject({ startDate: shift.work_date, endDate: shift.work_date, shiftId: shift.id, status: 'approved' });
    expect((await call('responsable', 'GET', `/absences/${a.id}`)).json().shifts.map((s: { shiftId: string }) => s.shiftId)).toEqual([shift.id]);
  });
});

describe('inscrite par la responsable et annulations', () => {
  it('pour un employé : approuvée d’office, même dans le passé', async () => {
    const a = await request('responsable', { type: 'sick', startDate: plus(today, -10), endDate: plus(today, -9), userId: ids.userId('prepose3') });
    expect(a).toMatchObject({ status: 'approved', autoApplied: false, decidedBy: { id: ids.userId('responsable') }, requestedBy: { id: ids.userId('responsable') } });
  });

  it('en attente : l’employé annule tout de suite', async () => {
    const a = await request('prepose3', { type: 'vacation', startDate: plus(today, 60), endDate: plus(today, 62) });
    const cancelled = await call('prepose3', 'POST', `/absences/${a.id}/cancel`, {});
    expect(cancelled.json()).toMatchObject({ status: 'cancelled', cancelledBy: { id: ids.userId('prepose3') } });
    expect((await call('prepose3', 'POST', `/absences/${a.id}/cancel`, {})).json().error).toBe('absence_closed');
  });

  it('approuvée : l’employé demande ; la responsable garde ou annule (motif), les quarts à combler sont libérés', async () => {
    const shift = await app.db.selectFrom('shifts').select('work_date')
      .where('residence_id', '=', RESIDENCE_A).where('cancelled_at', 'is', null).where('user_id', '=', ids.userId('prepose3'))
      .where('work_date', '>=', nextMonday).where('work_date', '<=', plus(nextMonday, 6))
      .where('work_date', '<>', plus(today, 1))
      // Pas un jour déjà couvert par une absence (maladie fictive du prochain
      // quart : la semaine prochaine quand les tests tournent la fin de semaine)
      .where(({ not, exists, selectFrom }) => not(exists(selectFrom('absences as x').select('x.id')
        .where('x.user_id', '=', ids.userId('prepose3')).where('x.status', 'in', ['pending', 'approved'])
        .whereRef('x.start_date', '<=', 'shifts.work_date').whereRef('x.end_date', '>=', 'shifts.work_date'))))
      .orderBy('work_date').executeTakeFirstOrThrow();
    const a = await request('prepose3', { type: 'vacation', startDate: shift.work_date });
    await call('responsable', 'POST', `/absences/${a.id}/approve`, {});
    const asked = await call('prepose3', 'POST', `/absences/${a.id}/cancel`, { reason: 'Voyage annulé' });
    expect(asked.json()).toMatchObject({ status: 'approved', cancelReason: 'Voyage annulé' });
    expect(asked.json().cancelRequestedAt).toBeTruthy();
    const kept = await call('responsable', 'POST', `/absences/${a.id}/keep`, { comment: 'Remplaçant déjà trouvé' });
    expect(kept.json()).toMatchObject({ status: 'approved', cancelRequestedAt: null });

    expect((await call('responsable', 'POST', `/absences/${a.id}/cancel`, {})).json().error).toBe('reason_required');
    const cancelled = await call('responsable', 'POST', `/absences/${a.id}/cancel`, { reason: 'Changement de plan' });
    expect(cancelled.json().status).toBe('cancelled');
    const shifts = (await call('responsable', 'GET', `/absences/${a.id}`)).json().shifts;
    expect(shifts.length).toBeGreaterThan(0);
    expect(shifts.every((s: { status: string }) => s.status === 'released')).toBe(true);
  });
});

describe('drapeaux pour la responsable', () => {
  it('période bloquée, maximum d’absents, solde dépassé (jamais refusés par l’application)', async () => {
    const start = plus(today, 40);
    await call('responsable', 'POST', '/absence-blackouts', { startDate: plus(start, -1), endDate: plus(start, 5), label: 'Fêtes (test)' });
    await call('responsable', 'PUT', '/absence-settings', { ...DEFAULTS, maxAbsentPrepose: 1 });
    try {
      await request('prepose2', { type: 'vacation', startDate: start, endDate: plus(start, 1) });
      const year = (await call('prepose4', 'GET', `/vacation/balance?date=${start}`)).json().yearStart;
      await call('responsable', 'PUT', '/vacation/entitlements', { userId: ids.userId('prepose4'), yearStart: year, days: 1 });
      const a = await request('prepose4', { type: 'vacation', startDate: start, endDate: plus(start, 3) });
      expect(a.status).toBe('pending');
      expect(a.flags).toMatchObject({ shortNotice: false, inBlackout: true, overLimit: true, overBalance: true });
    } finally {
      await call('responsable', 'PUT', '/absence-settings', DEFAULTS);
    }
  });
});

describe('réglages', () => {
  it('lus par toute l’équipe ; modifiés par la responsable ou la plateforme ; audités', async () => {
    expect((await call('prepose1', 'GET', '/absence-settings')).json().settings).toMatchObject({ vacationNoticeDays: 14 });
    expect((await call('prepose1', 'PUT', '/absence-settings', DEFAULTS)).statusCode).toBe(403);
    const platform = await call('admin', 'PUT', `/platform/residences/${RESIDENCE_A}/absence-settings`, { ...DEFAULTS, vacationNoticeDays: 21 });
    expect(platform.statusCode, platform.body).toBe(200);
    expect((await call('responsable', 'GET', '/absence-settings')).json().settings.vacationNoticeDays).toBe(21);
    const added = await call('admin', 'POST', `/platform/residences/${RESIDENCE_A}/absence-blackouts`, {
      startDate: plus(today, 200), endDate: plus(today, 210), label: 'Été (test)',
    });
    const id = added.json().blackouts.find((b: { label: string }) => b.label === 'Été (test)').id;
    const removed = await call('responsable', 'POST', `/absence-blackouts/${id}/remove`);
    expect(removed.json().blackouts.map((b: { id: string }) => b.id)).not.toContain(id);
    await call('responsable', 'PUT', '/absence-settings', DEFAULTS);
    const logged = await app.db.selectFrom('audit_log').select('action').where('entity', '=', 'absence_settings').execute();
    expect(logged.length).toBeGreaterThan(1);
  });
});

describe('banque de vacances', () => {
  it('droit annuel, ajustements avec motif, jours pris ; chacun voit le sien', async () => {
    const balance = (await call('prepose1', 'GET', '/vacation/balance')).json();
    expect(balance.yearStart).toMatch(/-05-01$/);
    const set = await call('responsable', 'PUT', '/vacation/entitlements', { userId: ids.userId('prepose1'), yearStart: balance.yearStart, days: 10 });
    expect(set.json()).toMatchObject({ entitlement: 10, remaining: 10 - set.json().taken });
    const adjusted = await call('responsable', 'POST', '/vacation/adjustments', {
      userId: ids.userId('prepose1'), yearStart: balance.yearStart, days: 2, reason: 'Report de l’an dernier',
    });
    expect(adjusted.json()).toMatchObject({ adjustments: 2, remaining: 12 - adjusted.json().taken });
    const list = await call('prepose1', 'GET', `/vacation/adjustments?yearStart=${balance.yearStart}`);
    expect(list.json()[0]).toMatchObject({ days: 2, reason: 'Report de l’an dernier' });

    const errors = await Promise.all([
      call('responsable', 'PUT', '/vacation/entitlements', { userId: ids.userId('prepose1'), yearStart: '2026-01-01', days: 10 }),
      call('responsable', 'POST', '/vacation/adjustments', { userId: ids.userId('prepose1'), yearStart: balance.yearStart, days: 0, reason: 'x' }),
      call('prepose2', 'GET', `/vacation/balance?userId=${ids.userId('prepose1')}`),
      call('prepose1', 'PUT', '/vacation/entitlements', { userId: ids.userId('prepose1'), yearStart: balance.yearStart, days: 30 }),
    ]);
    expect(errors.map((r) => r.statusCode)).toEqual([400, 400, 403, 403]);
    const team = (await call('responsable', 'GET', '/vacation/balances')).json();
    expect(team.find((b: { user: { id: string } }) => b.user.id === ids.userId('prepose1'))).toMatchObject({ entitlement: 10, adjustments: 2 });
  });

  it('autre résidence : employé inconnu', async () => {
    expect((await call('responsable', 'GET', `/vacation/balance?userId=${ids.userId('prepose-b')}`)).json().error).toBe('invalid_user');
  });
});

describe('journal d’audit', () => {
  it('nomme l’employé visé ; filtre par plusieurs types', async () => {
    const a = await request('prepose3', { type: 'training', startDate: plus(today, 120), comment: 'Cours PDSB' });
    await call('responsable', 'POST', `/absences/${a.id}/refuse`, { comment: 'Date à revoir' });
    const res = await call('responsable', 'GET', '/audit?entity=absence,vacation&limit=50');
    expect(res.statusCode, res.body).toBe(200);
    const items = res.json().items as { action: string; entity: string; entityId: string; target: { id: string } | null }[];
    expect(items.every((i) => ['absence', 'vacation'].includes(i.entity))).toBe(true);
    for (const action of ['request', 'refuse']) {
      expect(items.find((i) => i.entityId === a.id && i.action === action)?.target?.id).toBe(ids.userId('prepose3'));
    }
    expect((await call('responsable', 'GET', '/audit?entity=absence;drop')).statusCode).toBe(400);
  });
});
