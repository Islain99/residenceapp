// Pointage (migrations 0020 et 0021). Tablette et NIP : routes/kiosk.ts.
//
//   Employé (préposé, infirmière) — la responsable ne pointe pas
//     GET   /timeclock/me                   statut, heures du jour et de la semaine, quart prévu, pauses
//     POST  /timeclock/punch                { kind, breakTypeId?, location?, locationError?, note? }
//     GET   /timeclock/me/history           ?from&to (dates locales, 62 jours au plus)
//   Responsable
//     GET   /timeclock/presence             chaque employé qui pointe, maintenant (lib/presence.ts)
//     GET   /timeclock/settings             (tous : lecture, pour savoir si la zone est vérifiée)
//     PATCH /timeclock/settings             zone, heures supplémentaires, période de paie, tolérances
//     GET   /timeclock/break-types          ?all=true : aussi les désactivées (responsable)
//     POST  /timeclock/break-types          { label, paid, expectedMinutes, maxMinutes?, sortOrder? }
//     PATCH /timeclock/break-types/:id
//
// Règles :
//   * L'heure d'un pointage est celle du serveur, jamais celle de l'appareil.
//   * Un pointage incohérent est refusé (début de quart déjà commencé, pause
//     hors d'un quart…). Le compte est verrouillé le temps de la vérification
//     (SELECT … FOR UPDATE) : deux clics simultanés ne passent pas tous les deux.
//   * Un pointage enregistré ne se modifie pas (trigger de la migration 0020).
//   * Position : sert au calcul de la distance, puis oubliée (lib/timeclock.ts).
//   * Réglages et pauses : audités. Les pointages sont eux-mêmes une trace.
import { Type, type FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { FastifyRequest } from 'fastify';
import { authenticate, requireRole, residenceOf } from '../auth.js';
import type { Db } from '../db/index.js';
import { audit } from '../lib/audit.js';
import { badRequest, forbidden, HttpError, notFound } from '../lib/errors.js';
import type { FeatureStore } from '../lib/features.js';
import { transaction } from '../lib/rls.js';
import { DateOnly, IdParams, Nullable, Text, Uuid } from '../lib/schemas.js';
import {
  addDays, applyOvertime, buildSessions, clockStatus, dayTotals, daysBetween, localDate, PUNCH_KINDS,
  sessionTotals, toMinutes, weekday, weekStart, type PunchKind, type WorkSession,
} from '../lib/time-calc.js';
import {
  BREAK_TYPE_COLUMNS, breakRules, checkGeofence, lastShiftStart, loadBreakTypes, loadSettings, plannedShifts,
  plannedShiftsOfUsers, punchesBetweenDates, punchesOfUsers, punchesSince, residenceTimezone, shiftAt, toBreakType,
  type BreakTypeRow, type GeoInput, type PlannedShift, type TimeclockSettings,
} from '../lib/timeclock.js';
import { PRESENCE_STATUSES, presenceOf, type PresenceStatus } from '../lib/presence.js';

const MAX_RANGE_DAYS = 62;
export const EMPLOYEE_ROLES = ['prepose', 'infirmiere'];

// ---------------------------------------------------------------------
// Schémas
// ---------------------------------------------------------------------
const BreakTypeBody = Type.Object({
  id: Type.String(), label: Type.String(), paid: Type.Boolean(), expectedMinutes: Type.Integer(),
  maxMinutes: Nullable(Type.Integer()), sortOrder: Type.Integer(), isActive: Type.Boolean(),
});

const SettingsBody = Type.Object({
  accountEnabled: Type.Boolean(),     // pointer depuis son compte
  kioskEnabled: Type.Boolean(),       // pointer sur une tablette de la résidence (NIP)
  geofence: Type.Object({
    enabled: Type.Boolean(), lat: Nullable(Type.Number()), lng: Nullable(Type.Number()), radiusM: Type.Integer(),
  }),
  weeklyOvertimeHours: Type.Number(),
  dailyOvertimeHours: Nullable(Type.Number()),
  weekStartsOn: Type.Integer(),
  payPeriodWeeks: Type.Integer(),
  payPeriodAnchor: Type.String(),
  lateGraceMinutes: Type.Integer(),
  earlyStartMinutes: Type.Integer(),
  maxShiftHours: Type.Integer(),
});

export const Totals = Type.Object({
  workedMinutes: Type.Integer(), paidBreakMinutes: Type.Integer(), unpaidBreakMinutes: Type.Integer(),
});

const BreakSpanBody = Type.Object({
  breakTypeId: Type.String(), label: Type.String(), paid: Type.Boolean(),
  start: Type.String(), end: Nullable(Type.String()),
});

export const SessionBody = Type.Object({
  start: Type.String(),
  end: Nullable(Type.String()),
  abandoned: Type.Boolean(),          // départ jamais pointé
  manual: Type.Boolean(),             // au moins un pointage saisi par la responsable
  outsideZone: Type.Boolean(),        // au moins un pointage hors de la zone
  breaks: Type.Array(BreakSpanBody),
  ...Totals.properties,
});

export const PlannedShiftBody = Type.Object({
  id: Type.String(), label: Type.String(), workDate: Type.String(), start: Type.String(), end: Type.String(),
  absence: Nullable(Type.String()),   // type de l'absence approuvée qui couvre le quart (module Absences)
});

export const shiftBody = (s: PlannedShift) => ({
  id: s.id, label: s.label, workDate: s.workDate, start: iso(s.start), end: iso(s.end), absence: s.absence,
});

export const MeBody = Type.Object({
  status: Type.Union([Type.Literal('off'), Type.Literal('working'), Type.Literal('on_break')]),
  sessionStart: Nullable(Type.String()),
  currentBreak: Nullable(Type.Object({
    breakTypeId: Type.String(), label: Type.String(), paid: Type.Boolean(), start: Type.String(),
    expectedMinutes: Type.Integer(), maxMinutes: Nullable(Type.Integer()),
  })),
  today: Type.Object({ date: Type.String(), ...Totals.properties }),
  week: Type.Object({ start: Type.String(), workedMinutes: Type.Integer(), overtimeMinutes: Type.Integer() }),
  plannedShift: Nullable(PlannedShiftBody),
  breakTypes: Type.Array(BreakTypeBody),
  geofence: Type.Object({ enabled: Type.Boolean(), radiusM: Type.Integer() }),
  canPunch: Type.Boolean(),           // depuis son compte
  modes: Type.Object({ account: Type.Boolean(), kiosk: Type.Boolean() }),
  hasPin: Type.Boolean(),
  serverTime: Type.String(),
});

const PunchResult = Type.Intersect([MeBody, Type.Object({
  geo: Nullable(Type.Object({ status: Type.String(), distanceM: Nullable(Type.Integer()) })),
})]);

const HistoryBody = Type.Object({
  from: Type.String(),
  to: Type.String(),
  days: Type.Array(Type.Object({
    date: Type.String(),
    regularMinutes: Type.Integer(),
    overtimeMinutes: Type.Integer(),
    sessions: Type.Array(SessionBody),
    ...Totals.properties,
  })),
  totals: Type.Object({ regularMinutes: Type.Integer(), overtimeMinutes: Type.Integer(), ...Totals.properties }),
});

const PresenceStatusType = Type.String();   // PRESENCE_STATUSES (lib/presence.ts)
const PresenceBody = Type.Object({
  date: Type.String(),
  generatedAt: Type.String(),
  counts: Type.Record(Type.String(), Type.Integer()),
  employees: Type.Array(Type.Object({
    user: Type.Object({
      id: Type.String(), firstName: Type.String(), lastName: Type.String(), role: Type.String(),
      avatar: Nullable(Type.String()), avatarColor: Nullable(Type.String()),
    }),
    status: PresenceStatusType,
    since: Nullable(Type.String()),
    plannedShift: Nullable(PlannedShiftBody),
    workedTodayMinutes: Type.Integer(),
    lateMinutes: Nullable(Type.Integer()),
    currentBreak: Nullable(Type.Object({ label: Type.String(), start: Type.String(), overMax: Type.Boolean() })),
    outsideZone: Type.Boolean(),
  })),
});

const Location = Type.Object({
  lat: Type.Number({ minimum: -90, maximum: 90 }),
  lng: Type.Number({ minimum: -180, maximum: 180 }),
  accuracy: Type.Number({ minimum: 0, maximum: 100_000 }),
});

export const iso = (d: Date) => d.toISOString();
const isUniqueViolation = (err: unknown) => (err as { code?: string }).code === '23505';
const isCheckViolation = (err: unknown) => (err as { code?: string }).code === '23514';

function assertEmployee(request: FastifyRequest) {
  if (!EMPLOYEE_ROLES.includes(request.user.role)) {
    throw new HttpError(403, 'timeclock_employees_only', 'Le pointage est réservé aux employés (préposés, infirmières).');
  }
}

function cleanLabel(value: string) {
  const label = value.trim().replace(/\s+/g, ' ');
  if (!label) throw badRequest('invalid_label', 'Nom obligatoire.');
  return label;
}

// Totaux en minutes
export const minutes = (t: { workedSeconds: number; paidBreakSeconds: number; unpaidBreakSeconds: number }) => ({
  workedMinutes: toMinutes(t.workedSeconds),
  paidBreakMinutes: toMinutes(t.paidBreakSeconds),
  unpaidBreakMinutes: toMinutes(t.unpaidBreakSeconds),
});

// ---------------------------------------------------------------------
// État d'un employé : connecté à son compte, ou identifié par son NIP (kiosk.ts)
// ---------------------------------------------------------------------
export interface Puncher { residenceId: string; userId: string; role: string }
const puncherOf = (request: FastifyRequest): Puncher =>
  ({ residenceId: residenceOf(request), userId: request.user.sub, role: request.user.role });

export async function punchState(db: Db, features: FeatureStore, { residenceId, userId, role }: Puncher) {
  const [settings, timeZone, types] = await Promise.all([
    loadSettings(db, residenceId), residenceTimezone(db, residenceId), loadBreakTypes(db, residenceId),
  ]);
  const rules = breakRules(types);
  const now = new Date();
  const today = localDate(now, timeZone);
  const week = weekStart(today, settings.weekStartsOn);

  // Depuis le début de la semaine (veille comprise : quart de nuit), et depuis
  // le dernier début de quart s'il est plus ancien (quart resté ouvert)
  const lastStart = await lastShiftStart(db, userId);
  const weekPunches = await punchesBetweenDates(db, userId, addDays(week, -1), today);
  const extra = lastStart && localDate(lastStart, timeZone) < addDays(week, -1)
    ? await punchesSince(db, userId, lastStart) : [];
  const punches = [...new Map([...extra, ...weekPunches].map((p) => [p.id, p])).values()];
  const { sessions } = buildSessions(punches, settings.maxShiftHours * 3600_000);
  // Quart resté ouvert au-delà de la durée maximale : hors service (départ non pointé)
  const state = clockStatus(sessions, now, settings.maxShiftHours * 3600_000);

  const days = applyOvertime(dayTotals(sessions, rules, timeZone, now).filter((d) => d.date >= week), {
    weeklyHours: settings.weeklyOvertimeHours, dailyHours: settings.dailyOvertimeHours, weekStartsOn: settings.weekStartsOn,
  });
  const todayTotals = days.find((d) => d.date === today);
  // Quarts couverts par une absence approuvée : pas attendus
  const shifts = (await plannedShifts(db, userId, addDays(today, -1), addDays(today, 1))).filter((s) => !s.absence);
  // Quart prévu : celui en cours (ou qui commence bientôt), sinon le prochain d'aujourd'hui
  const planned = shiftAt(shifts, now, settings.earlyStartMinutes)
    ?? shifts.find((s) => s.workDate === today && s.start.getTime() > now.getTime()) ?? null;
  const breakType = state.openBreak ? types.find((t) => t.id === state.openBreak!.breakTypeId) : undefined;
  const level = await features.level(residenceId, userId, role as 'prepose', 'timeclock');
  const pin = await db.selectFrom('timeclock_pins').select('user_id').where('user_id', '=', userId).executeTakeFirst();

  return {
    settings,
    body: {
      status: state.status,
      sessionStart: state.session ? iso(state.session.start) : null,
      currentBreak: state.openBreak && breakType ? {
        breakTypeId: breakType.id, label: breakType.label, paid: breakType.paid, start: iso(state.openBreak.start),
        expectedMinutes: breakType.expected_minutes, maxMinutes: breakType.max_minutes,
      } : null,
      today: {
        date: today,
        ...minutes(todayTotals ?? { workedSeconds: 0, paidBreakSeconds: 0, unpaidBreakSeconds: 0 }),
      },
      week: {
        start: week,
        workedMinutes: toMinutes(days.reduce((s, d) => s + d.workedSeconds, 0)),
        overtimeMinutes: toMinutes(days.reduce((s, d) => s + d.overtimeSeconds, 0)),
      },
      plannedShift: planned ? shiftBody(planned) : null,
      breakTypes: types.filter((t) => t.is_active).map(toBreakType),
      geofence: { enabled: settings.geofence.enabled, radiusM: settings.geofence.radiusM },
      canPunch: level === 'full' && settings.accountEnabled,
      modes: { account: settings.accountEnabled, kiosk: settings.kioskEnabled },
      hasPin: pin !== undefined,
      serverTime: iso(now),
    },
    state,
    shifts,
  };
}

export interface PunchRequest {
  kind: PunchKind; breakTypeId?: string; location?: GeoInput; locationError?: 'denied' | 'unavailable'; note?: string;
}

// Vérifie et enregistre un pointage. Tablette (kioskId) : elle est dans la
// résidence, la zone géographique n'est pas vérifiée.
export function recordPunch(db: Db, features: FeatureStore, who: Puncher, b: PunchRequest, kioskId: string | null = null) {
  const { residenceId, userId } = who;
  const { kind } = b;
  return transaction(db, async (trx) => {
    // Un pointage à la fois pour cette personne
    await trx.selectFrom('users').select('id').where('id', '=', userId).forUpdate().executeTakeFirstOrThrow();
    const { settings, state, shifts, body } = await punchState(trx, features, who);

    switch (kind) {
      case 'shift_start':
        if (state.status !== 'off') throw new HttpError(409, 'already_on_shift', 'Votre quart est déjà commencé.');
        break;
      case 'break_start':
        if (state.status === 'off') throw new HttpError(409, 'not_on_shift', 'Commencez d’abord votre quart.');
        if (state.status === 'on_break') throw new HttpError(409, 'already_on_break', 'Une pause est déjà en cours.');
        if (!b.breakTypeId || !body.breakTypes.some((t) => t.id === b.breakTypeId)) {
          throw badRequest('invalid_break_type', 'Type de pause inconnu ou désactivé.');
        }
        break;
      case 'break_end':
        if (state.status !== 'on_break') throw new HttpError(409, 'not_on_break', 'Aucune pause en cours.');
        break;
      case 'shift_end':
        if (state.status === 'off') throw new HttpError(409, 'not_on_shift', 'Aucun quart en cours.');
        break;
    }

    const geoResult = kioskId ? null : checkGeofence(settings, b.location, b.locationError);
    const now = new Date();
    const base = {
      residence_id: residenceId, user_id: userId, at: now, method: 'self' as const, recorded_by: userId,
      geo_status: geoResult?.status ?? null, geo_distance_m: geoResult?.distanceM ?? null,
      geo_accuracy_m: geoResult?.accuracyM ?? null, kiosk_id: kioskId,
    };
    // Départ pendant une pause : la pause se termine au même instant
    if (kind === 'shift_end' && state.status === 'on_break') {
      await trx.insertInto('time_punches').values({ ...base, kind: 'break_end' }).execute();
    }
    await trx.insertInto('time_punches').values({
      ...base,
      kind,
      break_type_id: kind === 'break_start' ? b.breakTypeId! : null,
      shift_id: kind === 'shift_start' ? shiftAt(shifts, now, settings.earlyStartMinutes)?.id ?? null : null,
      note: b.note?.trim() || null,
    }).execute();
    return geoResult;
  }).catch((err: unknown) => {
    if (isUniqueViolation(err)) throw new HttpError(409, 'already_punched', 'Ce pointage vient déjà d’être enregistré.');
    if (isCheckViolation(err) && String((err as Error).message).includes('verrouillée')) {
      throw new HttpError(409, 'period_locked', 'Cette période est verrouillée : la responsable doit la rouvrir.');
    }
    throw err;
  });
}

// Période de travail → réponse (pauses nommées, totaux)
export function toSession(session: WorkSession, types: BreakTypeRow[], rules: ReturnType<typeof breakRules>,
  flags: Map<string, { manual: boolean; outside: boolean }>, until: Date | null) {
  const ids = [session.startPunchId, session.endPunchId, ...session.breaks.flatMap((b) => [b.startPunchId, b.endPunchId])]
    .filter((id): id is string => id !== null);
  return {
    start: iso(session.start),
    end: session.end ? iso(session.end) : null,
    abandoned: session.abandoned,
    manual: ids.some((id) => flags.get(id)?.manual),
    outsideZone: ids.some((id) => flags.get(id)?.outside),
    breaks: session.breaks.map((b) => {
      const type = types.find((t) => t.id === b.breakTypeId);
      return { breakTypeId: b.breakTypeId, label: type?.label ?? '', paid: type?.paid ?? false, start: iso(b.start), end: b.end ? iso(b.end) : null };
    }),
    ...minutes(sessionTotals(session, rules, until)),
  };
}

// ---------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------
const timeclockRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.get('/timeclock/me', {
    preHandler: authenticate,
    schema: { response: { 200: MeBody } },
  }, async (request) => {
    assertEmployee(request);
    return (await punchState(request.db, app.features, puncherOf(request))).body;
  });

  app.post('/timeclock/punch', {
    preHandler: authenticate,
    schema: {
      body: Type.Object({
        kind: Type.Union(PUNCH_KINDS.map((k) => Type.Literal(k))),
        breakTypeId: Type.Optional(Uuid),
        location: Type.Optional(Location),
        locationError: Type.Optional(Type.Union([Type.Literal('denied'), Type.Literal('unavailable')])),
        note: Type.Optional(Type.String({ maxLength: 500 })),
      }),
      response: { 201: PunchResult },
    },
  }, async (request, reply) => {
    assertEmployee(request);
    const { db } = request;
    const who = puncherOf(request);
    if (!(await loadSettings(db, who.residenceId)).accountEnabled) {
      throw new HttpError(403, 'account_punch_disabled', 'Dans votre résidence, le pointage se fait sur la tablette.');
    }
    const geo = await recordPunch(db, app.features, who, request.body);
    const { body } = await punchState(db, app.features, who);
    return reply.code(201).send({ ...body, geo: geo ? { status: geo.status, distanceM: geo.distanceM } : null });
  });

  app.get('/timeclock/me/history', {
    preHandler: authenticate,
    schema: {
      querystring: Type.Object({ from: DateOnly, to: DateOnly }),
      response: { 200: HistoryBody },
    },
  }, async (request) => {
    assertEmployee(request);
    const { db } = request;
    const { from, to } = request.query;
    const span = daysBetween(from, to);
    if (span < 0) throw badRequest('invalid_range', 'La fin de la période doit être après le début.');
    if (span > MAX_RANGE_DAYS) throw badRequest('invalid_range', `Période de ${MAX_RANGE_DAYS} jours au plus.`);

    const residenceId = residenceOf(request);
    const [settings, timeZone, types] = await Promise.all([
      loadSettings(db, residenceId), residenceTimezone(db, residenceId), loadBreakTypes(db, residenceId),
    ]);
    const rules = breakRules(types);
    // Semaines complètes (heures supplémentaires) et la veille (quart de nuit)
    const loadFrom = addDays(weekStart(from, settings.weekStartsOn), -1);
    const punches = await punchesBetweenDates(db, request.user.sub, loadFrom, addDays(to, 1));
    const { sessions } = buildSessions(punches, settings.maxShiftHours * 3600_000);
    const now = new Date();
    const days = applyOvertime(
      dayTotals(sessions, rules, timeZone, now).filter((d) => d.date >= weekStart(from, settings.weekStartsOn)),
      { weeklyHours: settings.weeklyOvertimeHours, dailyHours: settings.dailyOvertimeHours, weekStartsOn: settings.weekStartsOn },
    ).filter((d) => d.date >= from && d.date <= to);

    const flags = new Map(punches.map((p) => [p.id, { manual: p.method === 'manual', outside: p.geoStatus === 'outside' }]));
    const result = days.reverse().map((day) => ({
      date: day.date,
      ...minutes(day),
      regularMinutes: toMinutes(day.regularSeconds),
      overtimeMinutes: toMinutes(day.overtimeSeconds),
      sessions: sessions.filter((s) => localDate(s.start, timeZone) === day.date)
        .map((s) => toSession(s, types, rules, flags, now)),
    }));
    const sum = (key: 'workedSeconds' | 'paidBreakSeconds' | 'unpaidBreakSeconds' | 'regularSeconds' | 'overtimeSeconds') =>
      days.reduce((s, d) => s + d[key], 0);
    return {
      from, to, days: result,
      totals: {
        workedMinutes: toMinutes(sum('workedSeconds')), paidBreakMinutes: toMinutes(sum('paidBreakSeconds')),
        unpaidBreakMinutes: toMinutes(sum('unpaidBreakSeconds')), regularMinutes: toMinutes(sum('regularSeconds')),
        overtimeMinutes: toMinutes(sum('overtimeSeconds')),
      },
    };
  });

  // -------------------------------------------------------------------
  // Présences (responsable) : chaque employé qui pointe, maintenant
  // -------------------------------------------------------------------
  app.get('/timeclock/presence', {
    preHandler: requireRole('responsable'),
    schema: { response: { 200: PresenceBody } },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const [settings, timeZone, types, staff] = await Promise.all([
      loadSettings(db, residenceId), residenceTimezone(db, residenceId), loadBreakTypes(db, residenceId),
      db.selectFrom('users')
        .select(['id', 'first_name', 'last_name', 'role', 'avatar', 'avatar_color'])
        .where('residence_id', '=', residenceId).where('is_active', '=', true)
        .where('role', 'in', EMPLOYEE_ROLES)
        .execute(),
    ]);
    // Seulement les personnes qui pointent (module Pointage en Complet)
    const levels = await Promise.all(staff.map((u) =>
      request.server.features.level(residenceId, u.id, u.role as 'prepose', 'timeclock')));
    const employees = staff.filter((_, i) => levels[i] === 'full');
    const ids = employees.map((u) => u.id);

    const now = new Date();
    const today = localDate(now, timeZone);
    const [punches, shifts] = await Promise.all([
      punchesOfUsers(db, ids, addDays(today, -2), today),
      plannedShiftsOfUsers(db, ids, addDays(today, -1), today),
    ]);
    const rules = breakRules(types);
    const presenceRules = {
      timeZone, lateGraceMinutes: settings.lateGraceMinutes, earlyStartMinutes: settings.earlyStartMinutes,
      maxShiftHours: settings.maxShiftHours,
    };

    const rows = employees.map((u) => {
      const own = punches.get(u.id) ?? [];
      const { sessions } = buildSessions(own, settings.maxShiftHours * 3600_000);
      const p = presenceOf(sessions, shifts.get(u.id) ?? [], rules, presenceRules, now);
      const breakType = p.currentBreak ? types.find((t) => t.id === p.currentBreak!.breakTypeId) : undefined;
      return {
        user: { id: u.id, firstName: u.first_name, lastName: u.last_name, role: u.role, avatar: u.avatar, avatarColor: u.avatar_color },
        status: p.status,
        since: p.since ? iso(p.since) : null,
        plannedShift: p.plannedShift ? shiftBody(p.plannedShift) : null,
        workedTodayMinutes: p.workedTodayMinutes,
        lateMinutes: p.lateMinutes,
        currentBreak: p.currentBreak ? {
          label: breakType?.label ?? '', start: iso(p.currentBreak.start), overMax: p.currentBreak.overMax,
        } : null,
        outsideZone: own.some((x) => x.geoStatus === 'outside' && localDate(x.at, timeZone) === today),
      };
    });
    const order = (s: string) => PRESENCE_STATUSES.indexOf(s as PresenceStatus);
    rows.sort((a, b) => order(a.status) - order(b.status)
      || a.user.lastName.localeCompare(b.user.lastName, 'fr-CA') || a.user.firstName.localeCompare(b.user.firstName, 'fr-CA'));
    const counts = Object.fromEntries(PRESENCE_STATUSES.map((s) => [s, rows.filter((r) => r.status === s).length]));
    return { date: today, generatedAt: iso(now), counts, employees: rows };
  });

  // -------------------------------------------------------------------
  // Réglages (responsable)
  // -------------------------------------------------------------------
  app.get('/timeclock/settings', {
    preHandler: authenticate,
    schema: { response: { 200: SettingsBody } },
  }, async (request) => {
    const settings = await loadSettings(request.db, residenceOf(request));
    // Employés : savoir si la zone est vérifiée, sans le centre de la zone
    if (request.user.role !== 'responsable') {
      return { ...settings, geofence: { ...settings.geofence, lat: null, lng: null } };
    }
    return settings;
  });

  app.patch('/timeclock/settings', {
    preHandler: requireRole('responsable'),
    schema: {
      body: Type.Object({
        accountEnabled: Type.Optional(Type.Boolean()),
        kioskEnabled: Type.Optional(Type.Boolean()),
        geofence: Type.Optional(Type.Object({
          enabled: Type.Optional(Type.Boolean()),
          lat: Type.Optional(Nullable(Type.Number({ minimum: -90, maximum: 90 }))),
          lng: Type.Optional(Nullable(Type.Number({ minimum: -180, maximum: 180 }))),
          radiusM: Type.Optional(Type.Integer({ minimum: 25, maximum: 5000 })),
        }, { minProperties: 1 })),
        weeklyOvertimeHours: Type.Optional(Type.Number({ minimum: 1, maximum: 80, multipleOf: 0.5 })),
        dailyOvertimeHours: Type.Optional(Nullable(Type.Number({ minimum: 1, maximum: 24, multipleOf: 0.5 }))),
        weekStartsOn: Type.Optional(Type.Integer({ minimum: 0, maximum: 6 })),
        payPeriodWeeks: Type.Optional(Type.Union([Type.Literal(1), Type.Literal(2)])),
        payPeriodAnchor: Type.Optional(DateOnly),
        lateGraceMinutes: Type.Optional(Type.Integer({ minimum: 0, maximum: 60 })),
        earlyStartMinutes: Type.Optional(Type.Integer({ minimum: 0, maximum: 180 })),
        maxShiftHours: Type.Optional(Type.Integer({ minimum: 4, maximum: 24 })),
      }, { minProperties: 1 }),
      response: { 200: SettingsBody },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const b = request.body;
    const current = await loadSettings(db, residenceId);
    const next: TimeclockSettings = {
      ...current,
      ...Object.fromEntries(Object.entries(b).filter(([k]) => k !== 'geofence')),
      geofence: { ...current.geofence, ...b.geofence },
    } as TimeclockSettings;
    if (!next.accountEnabled && !next.kioskEnabled) {
      throw badRequest('punch_mode_required', 'Gardez au moins une façon de pointer.');
    }
    // Semaine qui commence un autre jour : la période de paie commence au
    // premier jour de semaine le plus proche (un aller-retour redonne la même
    // période : dimanche 4 → lundi 5 → dimanche 4)
    if (b.weekStartsOn !== undefined && b.payPeriodAnchor === undefined) {
      const back = (weekday(current.payPeriodAnchor) - b.weekStartsOn + 7) % 7;
      next.payPeriodAnchor = addDays(current.payPeriodAnchor, back <= 3 ? -back : 7 - back);
    }
    if (new Date(`${next.payPeriodAnchor}T00:00:00Z`).getUTCDay() !== next.weekStartsOn) {
      throw badRequest('invalid_pay_period', 'Une période de paie commence le premier jour de la semaine.');
    }
    if (next.geofence.enabled && (next.geofence.lat === null || next.geofence.lng === null)) {
      throw badRequest('geofence_center_required', 'Indiquez la position de la résidence pour activer la zone.');
    }
    const row = {
      account_enabled: next.accountEnabled,
      kiosk_enabled: next.kioskEnabled,
      geofence_enabled: next.geofence.enabled,
      geofence_lat: next.geofence.lat === null ? null : String(next.geofence.lat),
      geofence_lng: next.geofence.lng === null ? null : String(next.geofence.lng),
      geofence_radius_m: next.geofence.radiusM,
      weekly_overtime_hours: String(next.weeklyOvertimeHours),
      daily_overtime_hours: next.dailyOvertimeHours === null ? null : String(next.dailyOvertimeHours),
      week_starts_on: next.weekStartsOn,
      pay_period_weeks: next.payPeriodWeeks,
      pay_period_anchor: next.payPeriodAnchor,
      late_grace_minutes: next.lateGraceMinutes,
      early_start_minutes: next.earlyStartMinutes,
      max_shift_hours: next.maxShiftHours,
      updated_by: request.user.sub,
    };
    await transaction(db, async (trx) => {
      await trx.insertInto('timeclock_settings').values({ residence_id: residenceId, ...row })
        .onConflict((oc) => oc.column('residence_id').doUpdateSet(row)).execute();
      await audit(trx, {
        action: 'update', entity: 'timeclock_settings', entityId: residenceId, userId: request.user.sub, residenceId,
        // Champs modifiés seulement (la position de la résidence n'est pas un renseignement personnel)
        details: { fields: [...Object.keys(b).filter((k) => k !== 'geofence'), ...Object.keys(b.geofence ?? {}).map((k) => `geofence.${k}`)] },
        ip: request.ip,
      });
    });
    return loadSettings(db, residenceId);
  });

  // -------------------------------------------------------------------
  // Pauses
  // -------------------------------------------------------------------
  app.get('/timeclock/break-types', {
    preHandler: authenticate,
    schema: {
      querystring: Type.Object({ all: Type.Boolean({ default: false }) }),
      response: { 200: Type.Array(BreakTypeBody) },
    },
  }, async (request) => {
    if (request.query.all && request.user.role !== 'responsable') {
      throw forbidden('Seule la responsable voit les pauses désactivées.');
    }
    const rows = await loadBreakTypes(request.db, residenceOf(request));
    return rows.filter((r) => request.query.all || r.is_active).map(toBreakType);
  });

  const BreakInput = {
    label: Text(60),
    paid: Type.Boolean(),
    expectedMinutes: Type.Integer({ minimum: 1, maximum: 240 }),
    maxMinutes: Nullable(Type.Integer({ minimum: 1, maximum: 480 })),
    sortOrder: Type.Integer({ minimum: 0, maximum: 10_000 }),
    isActive: Type.Boolean(),
  };
  const assertMax = (expected: number, max: number | null) => {
    if (max !== null && max < expected) throw badRequest('invalid_break_max', 'La durée maximale doit être au moins la durée prévue.');
  };
  const duplicate = () => new HttpError(409, 'duplicate_label', 'Une pause porte déjà ce nom.');

  app.post('/timeclock/break-types', {
    preHandler: requireRole('responsable'),
    schema: {
      body: Type.Object({
        label: BreakInput.label, paid: BreakInput.paid, expectedMinutes: BreakInput.expectedMinutes,
        maxMinutes: Type.Optional(BreakInput.maxMinutes), sortOrder: Type.Optional(BreakInput.sortOrder),
      }),
      response: { 201: BreakTypeBody },
    },
  }, async (request, reply) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const b = request.body;
    assertMax(b.expectedMinutes, b.maxMinutes ?? null);
    try {
      const row = await transaction(db, async (trx) => {
        const row = await trx.insertInto('break_types').values({
          residence_id: residenceId, label: cleanLabel(b.label), paid: b.paid, expected_minutes: b.expectedMinutes,
          max_minutes: b.maxMinutes ?? null, sort_order: b.sortOrder ?? 0,
        }).returning(BREAK_TYPE_COLUMNS).executeTakeFirstOrThrow();
        await audit(trx, {
          action: 'create', entity: 'break_type', entityId: row.id, userId: request.user.sub, residenceId, ip: request.ip,
        });
        return row;
      });
      return reply.code(201).send(toBreakType(row));
    } catch (err) {
      if (isUniqueViolation(err)) throw duplicate();
      throw err;
    }
  });

  // Changer une pause ne modifie pas le calcul des pointages déjà faits…
  // sauf « payée » et la durée maximale, qui s'appliquent au calcul : les
  // feuilles de temps déjà approuvées gardent leurs totaux figés.
  app.patch('/timeclock/break-types/:id', {
    preHandler: requireRole('responsable'),
    schema: {
      params: IdParams,
      body: Type.Partial(Type.Object(BreakInput), { minProperties: 1 }),
      response: { 200: BreakTypeBody },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const b = request.body;
    try {
      const row = await transaction(db, async (trx) => {
        const current = await trx.selectFrom('break_types').select(BREAK_TYPE_COLUMNS)
          .where('id', '=', request.params.id).where('residence_id', '=', residenceId).forUpdate().executeTakeFirst();
        if (!current) throw notFound('Pause introuvable.');
        assertMax(b.expectedMinutes ?? current.expected_minutes, b.maxMinutes !== undefined ? b.maxMinutes : current.max_minutes);
        const row = await trx.updateTable('break_types').set({
          ...(b.label !== undefined ? { label: cleanLabel(b.label) } : {}),
          ...(b.paid !== undefined ? { paid: b.paid } : {}),
          ...(b.expectedMinutes !== undefined ? { expected_minutes: b.expectedMinutes } : {}),
          ...(b.maxMinutes !== undefined ? { max_minutes: b.maxMinutes } : {}),
          ...(b.sortOrder !== undefined ? { sort_order: b.sortOrder } : {}),
          ...(b.isActive !== undefined ? { is_active: b.isActive } : {}),
        }).where('id', '=', current.id).returning(BREAK_TYPE_COLUMNS).executeTakeFirstOrThrow();
        await audit(trx, {
          action: 'update', entity: 'break_type', entityId: current.id, userId: request.user.sub, residenceId,
          details: { fields: Object.keys(b) }, ip: request.ip,
        });
        return row;
      });
      return toBreakType(row);
    } catch (err) {
      if (isUniqueViolation(err)) throw duplicate();
      throw err;
    }
  });
};

export default timeclockRoutes;
