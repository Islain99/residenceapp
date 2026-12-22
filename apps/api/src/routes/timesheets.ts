// Feuilles de temps (responsable), par période de paie (lib/timesheet.ts).
//
//   GET /timesheets             ?period=AAAA-MM-JJ (un jour de la période ; défaut : aujourd'hui)
//                               une ligne par employé : heures prévues, travaillées,
//                               régulières, supplémentaires, pauses, absences, statut
//   GET /timesheets/:userId     ?period=… détail jour par jour, historique des décisions
//
// Statut : « pending » (à vérifier) tant qu'aucune décision n'est prise
// (phase 7 : approuver, refuser, demander une correction, verrouiller). Une
// feuille approuvée montre ses totaux figés à l'approbation (frozen).
//
// Employés listés : préposés et infirmières actifs, et ceux désactivés depuis
// qui ont pointé pendant la période (leur paie reste à faire).
import { Type, type FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { FastifyRequest } from 'fastify';
import { sql } from 'kysely';
import { requireRole, residenceOf } from '../auth.js';
import type { Db } from '../db/index.js';
import { notFound } from '../lib/errors.js';
import { DateOnly, Nullable, Uuid } from '../lib/schemas.js';
import { addDays, buildSessions, localDate, payPeriod, type PunchIssue, type WorkSession } from '../lib/time-calc.js';
import {
  breakRules, loadBreakTypes, loadSettings, plannedShiftsOfUsers, punchesOfUsers, residenceTimezone,
  type PlannedShift, type PunchRow, type TimeclockSettings,
} from '../lib/timeclock.js';
import { computeTimesheet, type Timesheet, type TimesheetTotals } from '../lib/timesheet.js';
import { syncAnomalies } from './anomalies.js';
import { EMPLOYEE_ROLES, iso, PlannedShiftBody, SessionBody, shiftBody, toSession } from './timeclock.js';

const TotalsBody = Type.Object({
  plannedMinutes: Type.Integer(), workedMinutes: Type.Integer(), regularMinutes: Type.Integer(),
  overtimeMinutes: Type.Integer(), paidBreakMinutes: Type.Integer(), unpaidBreakMinutes: Type.Integer(),
  absenceMinutes: Type.Integer(),
});

const PeriodBody = Type.Object({
  start: Type.String(), end: Type.String(), previous: Type.String(), next: Type.String(), current: Type.Boolean(),
});

const UserBody = Type.Object({
  id: Type.String(), firstName: Type.String(), lastName: Type.String(), role: Type.String(), isActive: Type.Boolean(),
  avatar: Nullable(Type.String()), avatarColor: Nullable(Type.String()),
});

const Status = Type.String();   // pending, approved, rejected, correction_requested

const RowBody = Type.Object({
  user: UserBody,
  status: Status,
  frozen: Type.Boolean(),          // totaux figés à l'approbation
  locked: Type.Boolean(),
  totals: TotalsBody,
  daysWorked: Type.Integer(),
  openSessions: Type.Integer(),
  manualPunches: Type.Integer(),
  outsideZonePunches: Type.Integer(),
  openAnomalies: Type.Integer(),     // anomalies encore ouvertes (routes/anomalies.ts)
});

const ListBody = Type.Object({ period: PeriodBody, rows: Type.Array(RowBody), totals: TotalsBody });

const DetailBody = Type.Intersect([RowBody, Type.Object({
  period: PeriodBody,
  reviewedAt: Nullable(Type.String()),
  reviewedBy: Nullable(Type.String()),
  reviewReason: Nullable(Type.String()),
  days: Type.Array(Type.Object({
    date: Type.String(),
    shifts: Type.Array(Type.Intersect([PlannedShiftBody, Type.Object({ missed: Type.Boolean() })])),
    sessions: Type.Array(SessionBody),
    ...TotalsBody.properties,
  })),
  events: Type.Array(Type.Object({
    action: Type.String(), reason: Nullable(Type.String()), actor: Type.String(), at: Type.String(),
  })),
})]);

type Sheet = {
  user_id: string; status: string; worked_minutes: number | null; regular_minutes: number | null;
  overtime_minutes: number | null; paid_break_minutes: number | null; unpaid_break_minutes: number | null;
  absence_minutes: number | null; locked_at: Date | null;
};

// Feuille approuvée : totaux figés (les heures prévues restent celles de l'horaire)
function totalsOf(live: TimesheetTotals, sheet: Sheet | undefined): { totals: TimesheetTotals; frozen: boolean } {
  if (sheet?.status !== 'approved' || sheet.worked_minutes === null) return { totals: live, frozen: false };
  return {
    frozen: true,
    totals: {
      plannedMinutes: live.plannedMinutes,
      workedMinutes: sheet.worked_minutes, regularMinutes: sheet.regular_minutes!, overtimeMinutes: sheet.overtime_minutes!,
      paidBreakMinutes: sheet.paid_break_minutes!, unpaidBreakMinutes: sheet.unpaid_break_minutes!,
      absenceMinutes: sheet.absence_minutes!,
    },
  };
}

// Période de paie qui contient « ref », et ses voisines
function periodOf(ref: string, settings: TimeclockSettings, today: string) {
  const p = payPeriod(ref, settings.payPeriodAnchor, settings.payPeriodWeeks);
  return {
    ...p,
    previous: payPeriod(addDays(p.start, -1), settings.payPeriodAnchor, settings.payPeriodWeeks).start,
    next: addDays(p.end, 1),
    current: today >= p.start && today <= p.end,
  };
}

// Données de la période pour des employés (une requête par sorte). Aussi
// utilisé par les anomalies (routes/anomalies.ts).
export type PeriodData = Awaited<ReturnType<typeof load>>;
export type Computed = {
  sheet: Timesheet; sessions: WorkSession[]; issues: PunchIssue[]; punches: PunchRow[]; shifts: PlannedShift[];
};

export async function load(db: Db, residenceId: string, ref: string | undefined, userId?: string) {
  const [settings, timeZone, types] = await Promise.all([
    loadSettings(db, residenceId), residenceTimezone(db, residenceId), loadBreakTypes(db, residenceId),
  ]);
  const now = new Date();
  const period = periodOf(ref ?? localDate(now, timeZone), settings, localDate(now, timeZone));

  let users = db.selectFrom('users as u')
    .select(['u.id', 'u.first_name', 'u.last_name', 'u.role', 'u.is_active', 'u.avatar', 'u.avatar_color'])
    .where('u.residence_id', '=', residenceId).where('u.role', 'in', EMPLOYEE_ROLES)
    .where((eb) => eb.or([
      eb('u.is_active', '=', true),
      eb.exists(eb.selectFrom('time_punches as p').innerJoin('residences as r', 'r.id', 'p.residence_id').select('p.id')
        .whereRef('p.user_id', '=', 'u.id').where('p.voided_at', 'is', null)
        .where(sql<boolean>`(p.at AT TIME ZONE r.timezone)::date BETWEEN ${period.start}::date AND ${period.end}::date`)),
    ]))
    .orderBy(sql`u.last_name COLLATE "fr-CA-x-icu"`).orderBy(sql`u.first_name COLLATE "fr-CA-x-icu"`);
  if (userId) users = users.where('u.id', '=', userId);
  const staff = await users.execute();
  const ids = staff.map((u) => u.id);

  // Marges : la veille (quart de nuit) et le lendemain (fin d'un quart de nuit)
  const [punches, shifts, sheets] = await Promise.all([
    punchesOfUsers(db, ids, addDays(period.start, -1), addDays(period.end, 1)),
    plannedShiftsOfUsers(db, ids, period.start, period.end),
    ids.length === 0 ? Promise.resolve([]) : db.selectFrom('timesheets').selectAll()
      .where('user_id', 'in', ids).where('period_start', '=', period.start).execute(),
  ]);
  const rules = breakRules(types);
  const computed = new Map<string, Computed>();
  for (const id of ids) {
    const own = punches.get(id) ?? [];
    const planned = shifts.get(id) ?? [];
    const { sessions, issues } = buildSessions(own, settings.maxShiftHours * 3600_000);
    computed.set(id, {
      sessions, issues, punches: own, shifts: planned,
      sheet: computeTimesheet({ sessions, punches: own, shifts: planned, rules, settings, timeZone, period, now }),
    });
  }
  return {
    period, staff, computed, sheets: new Map(sheets.map((s) => [s.user_id, s])), types, rules, now, settings, timeZone,
  };
}

const userBody = (u: { id: string; first_name: string; last_name: string; role: string; is_active: boolean; avatar: string | null; avatar_color: string | null }) => ({
  id: u.id, firstName: u.first_name, lastName: u.last_name, role: u.role, isActive: u.is_active, avatar: u.avatar, avatarColor: u.avatar_color,
});

// Anomalies ouvertes (et encore détectées) de la période, par employé
async function openAnomalyCounts(request: FastifyRequest, data: PeriodData): Promise<Map<string, number>> {
  const keys = await syncAnomalies(request, data);
  const rows = await request.db.selectFrom('time_anomalies').select(['user_id', 'dedupe_key'])
    .where('residence_id', '=', residenceOf(request)).where('status', '=', 'open')
    .where('work_date', '>=', data.period.start).where('work_date', '<=', data.period.end).execute();
  const counts = new Map<string, number>();
  for (const r of rows) if (keys.has(r.dedupe_key)) counts.set(r.user_id, (counts.get(r.user_id) ?? 0) + 1);
  return counts;
}

function rowBody(u: Parameters<typeof userBody>[0], computed: Timesheet, sheet: Sheet | undefined, openAnomalies: number) {
  const { totals, frozen } = totalsOf(computed.totals, sheet);
  return {
    user: userBody(u),
    status: sheet?.status ?? 'pending',
    frozen,
    locked: Boolean(sheet?.locked_at),
    totals,
    daysWorked: computed.daysWorked,
    openSessions: computed.openSessions,
    manualPunches: computed.manualPunches,
    outsideZonePunches: computed.outsideZonePunches,
    openAnomalies,
  };
}

const timesheetRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.get('/timesheets', {
    preHandler: requireRole('responsable'),
    schema: {
      querystring: Type.Object({ period: Type.Optional(DateOnly) }),
      response: { 200: ListBody },
    },
  }, async (request) => {
    const data = await load(request.db, residenceOf(request), request.query.period);
    const { period, staff, computed, sheets } = data;
    const anomalies = await openAnomalyCounts(request, data);
    const rows = staff.map((u) => rowBody(u, computed.get(u.id)!.sheet, sheets.get(u.id), anomalies.get(u.id) ?? 0));
    const sum = (key: keyof TimesheetTotals) => rows.reduce((s, r) => s + r.totals[key], 0);
    const totals: TimesheetTotals = {
      plannedMinutes: sum('plannedMinutes'), workedMinutes: sum('workedMinutes'), regularMinutes: sum('regularMinutes'),
      overtimeMinutes: sum('overtimeMinutes'), paidBreakMinutes: sum('paidBreakMinutes'),
      unpaidBreakMinutes: sum('unpaidBreakMinutes'), absenceMinutes: sum('absenceMinutes'),
    };
    return { period, rows, totals };
  });

  app.get('/timesheets/:userId', {
    preHandler: requireRole('responsable'),
    schema: {
      params: Type.Object({ userId: Uuid }),
      querystring: Type.Object({ period: Type.Optional(DateOnly) }),
      response: { 200: DetailBody },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const data = await load(db, residenceId, request.query.period, request.params.userId);
    const { period, staff, computed, sheets, types, rules } = data;
    const user = staff[0];
    if (!user) throw notFound('Employé introuvable.');
    const anomalies = await openAnomalyCounts(request, data);
    const { sheet } = computed.get(user.id)!;
    const stored = sheets.get(user.id);
    const punches = await punchesOfUsers(db, [user.id], addDays(period.start, -1), addDays(period.end, 1));
    const flags = new Map((punches.get(user.id) ?? []).map((p) => [p.id, { manual: p.method === 'manual', outside: p.geoStatus === 'outside' }]));

    const events = stored ? await db.selectFrom('timesheet_events as e').innerJoin('users as a', 'a.id', 'e.actor_id')
      .select(['e.action', 'e.reason', 'e.at', 'a.first_name', 'a.last_name'])
      .where('e.timesheet_id', '=', stored.id).orderBy('e.at').execute() : [];
    const reviewer = stored?.reviewed_by ? await db.selectFrom('users').select(['first_name', 'last_name'])
      .where('id', '=', stored.reviewed_by).executeTakeFirst() : undefined;

    return {
      ...rowBody(user, sheet, stored, anomalies.get(user.id) ?? 0),
      period,
      reviewedAt: stored?.reviewed_at ? iso(stored.reviewed_at) : null,
      reviewedBy: reviewer ? `${reviewer.first_name} ${reviewer.last_name}` : null,
      reviewReason: stored?.review_reason ?? null,
      days: sheet.days.map((d) => ({
        date: d.date,
        shifts: d.shifts.map((s) => ({ ...shiftBody(s), missed: d.missedShiftIds.includes(s.id) })),
        // Feuille de temps : une période encore ouverte compte pour 0
        sessions: d.sessions.map((s) => toSession(s, types, rules, flags, null)),
        plannedMinutes: d.plannedMinutes, workedMinutes: d.workedMinutes, regularMinutes: d.regularMinutes,
        overtimeMinutes: d.overtimeMinutes, paidBreakMinutes: d.paidBreakMinutes, unpaidBreakMinutes: d.unpaidBreakMinutes,
        absenceMinutes: d.absenceMinutes,
      })),
      events: events.map((e) => ({ action: e.action, reason: e.reason, actor: `${e.first_name} ${e.last_name}`, at: iso(e.at) })),
    };
  });
};

export default timesheetRoutes;
