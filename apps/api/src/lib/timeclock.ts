// Pointage : lecture des réglages, des pauses, des pointages et de l'horaire
// prévu, vérification de la zone géographique. Les calculs d'heures sont dans
// time-calc.ts. Toujours avec la base de la route (request.db, RLS).
import { sql } from 'kysely';
import type { Db } from '../db/index.js';
import type { BreakRule, CalcPunch, PunchKind } from './time-calc.js';

// ---------------------------------------------------------------------
// Réglages (sans ligne dans timeclock_settings : valeurs par défaut, les
// mêmes que la migration 0020)
// ---------------------------------------------------------------------
export interface TimeclockSettings {
  // Façons de pointer (au moins une) : compte de l'employé, tablette avec NIP
  accountEnabled: boolean;
  kioskEnabled: boolean;
  geofence: { enabled: boolean; lat: number | null; lng: number | null; radiusM: number };
  weeklyOvertimeHours: number;
  dailyOvertimeHours: number | null;
  weekStartsOn: number;          // 0 = dimanche
  payPeriodWeeks: number;        // 1 ou 2
  payPeriodAnchor: string;       // premier jour d'une période de paie
  lateGraceMinutes: number;
  earlyStartMinutes: number;
  maxShiftHours: number;
}

export const DEFAULT_SETTINGS: TimeclockSettings = {
  accountEnabled: true,
  kioskEnabled: false,
  geofence: { enabled: false, lat: null, lng: null, radiusM: 150 },
  weeklyOvertimeHours: 40,
  dailyOvertimeHours: null,
  weekStartsOn: 0,
  payPeriodWeeks: 2,
  payPeriodAnchor: '2026-01-04',
  lateGraceMinutes: 5,
  earlyStartMinutes: 30,
  maxShiftHours: 16,
};

const num = (value: string | number | null) => (value === null ? null : Number(value));

export async function loadSettings(db: Db, residenceId: string): Promise<TimeclockSettings> {
  const row = await db.selectFrom('timeclock_settings').selectAll()
    .where('residence_id', '=', residenceId).executeTakeFirst();
  if (!row) return DEFAULT_SETTINGS;
  return {
    accountEnabled: row.account_enabled,
    kioskEnabled: row.kiosk_enabled,
    geofence: { enabled: row.geofence_enabled, lat: num(row.geofence_lat), lng: num(row.geofence_lng), radiusM: row.geofence_radius_m },
    weeklyOvertimeHours: Number(row.weekly_overtime_hours),
    dailyOvertimeHours: num(row.daily_overtime_hours),
    weekStartsOn: row.week_starts_on,
    payPeriodWeeks: row.pay_period_weeks,
    payPeriodAnchor: row.pay_period_anchor,
    lateGraceMinutes: row.late_grace_minutes,
    earlyStartMinutes: row.early_start_minutes,
    maxShiftHours: row.max_shift_hours,
  };
}

export async function residenceTimezone(db: Db, residenceId: string): Promise<string> {
  const row = await db.selectFrom('residences').select('timezone').where('id', '=', residenceId).executeTakeFirstOrThrow();
  return row.timezone;
}

// ---------------------------------------------------------------------
// Pauses
// ---------------------------------------------------------------------
export interface BreakTypeRow {
  id: string; label: string; paid: boolean; expected_minutes: number; max_minutes: number | null;
  sort_order: number; is_active: boolean;
}
export const BREAK_TYPE_COLUMNS = ['id', 'label', 'paid', 'expected_minutes', 'max_minutes', 'sort_order', 'is_active'] as const;

export const toBreakType = (r: BreakTypeRow) => ({
  id: r.id, label: r.label, paid: r.paid, expectedMinutes: r.expected_minutes, maxMinutes: r.max_minutes,
  sortOrder: r.sort_order, isActive: r.is_active,
});

// Toutes les pauses de la résidence (même désactivées : d'anciens pointages
// peuvent s'y rapporter)
export async function loadBreakTypes(db: Db, residenceId: string): Promise<BreakTypeRow[]> {
  return db.selectFrom('break_types').select(BREAK_TYPE_COLUMNS)
    .where('residence_id', '=', residenceId).orderBy('sort_order').orderBy('label').execute();
}

export const breakRules = (rows: BreakTypeRow[]) =>
  new Map<string, BreakRule>(rows.map((r) => [r.id, { id: r.id, label: r.label, paid: r.paid, maxMinutes: r.max_minutes }]));

// ---------------------------------------------------------------------
// Pointages valides d'une personne
// ---------------------------------------------------------------------
export interface PunchRow extends CalcPunch {
  method: 'self' | 'manual';
  geoStatus: string | null;
}

// Pointages dont la date locale est dans [from, to] (fuseau de la résidence)
export async function punchesBetweenDates(db: Db, userId: string, from: string, to: string): Promise<PunchRow[]> {
  const rows = await db.selectFrom('time_punches as p')
    .innerJoin('residences as r', 'r.id', 'p.residence_id')
    .select(['p.id', 'p.kind', 'p.at', 'p.break_type_id', 'p.method', 'p.geo_status'])
    .where('p.user_id', '=', userId).where('p.voided_at', 'is', null)
    .where(sql<boolean>`(p.at AT TIME ZONE r.timezone)::date BETWEEN ${from}::date AND ${to}::date`)
    .execute();
  return rows.map(toPunch);
}

// Même chose pour plusieurs personnes (présences, feuilles de temps) : une requête
export async function punchesOfUsers(db: Db, userIds: string[], from: string, to: string): Promise<Map<string, PunchRow[]>> {
  const result = new Map<string, PunchRow[]>(userIds.map((id) => [id, []]));
  if (userIds.length === 0) return result;
  const rows = await db.selectFrom('time_punches as p')
    .innerJoin('residences as r', 'r.id', 'p.residence_id')
    .select(['p.id', 'p.user_id', 'p.kind', 'p.at', 'p.break_type_id', 'p.method', 'p.geo_status'])
    .where('p.user_id', 'in', userIds).where('p.voided_at', 'is', null)
    .where(sql<boolean>`(p.at AT TIME ZONE r.timezone)::date BETWEEN ${from}::date AND ${to}::date`)
    .execute();
  for (const r of rows) result.get(r.user_id)?.push(toPunch(r));
  return result;
}

// Pointages depuis un instant (état actuel)
export async function punchesSince(db: Db, userId: string, since: Date): Promise<PunchRow[]> {
  const rows = await db.selectFrom('time_punches as p')
    .select(['p.id', 'p.kind', 'p.at', 'p.break_type_id', 'p.method', 'p.geo_status'])
    .where('p.user_id', '=', userId).where('p.voided_at', 'is', null).where('p.at', '>=', since)
    .execute();
  return rows.map(toPunch);
}

// Dernier début de quart (le quart en cours, s'il y en a un, commence là)
export async function lastShiftStart(db: Db, userId: string): Promise<Date | null> {
  const row = await db.selectFrom('time_punches').select('at')
    .where('user_id', '=', userId).where('voided_at', 'is', null).where('kind', '=', 'shift_start')
    .orderBy('at', 'desc').limit(1).executeTakeFirst();
  return row?.at ?? null;
}

function toPunch(r: { id: string; kind: string; at: Date; break_type_id: string | null; method: string; geo_status: string | null }): PunchRow {
  return {
    id: r.id, kind: r.kind as PunchKind, at: r.at, breakTypeId: r.break_type_id,
    method: r.method as 'self' | 'manual', geoStatus: r.geo_status,
  };
}

// ---------------------------------------------------------------------
// Horaire prévu (module Horaires) : quarts en instants réels
// ---------------------------------------------------------------------
// absence : type de l'absence approuvée qui couvre ce quart (module Absences),
// sinon null. Un tel quart n'est pas attendu : ni retard, ni absence non justifiée.
export interface PlannedShift { id: string; label: string; workDate: string; start: Date; end: Date; absence: string | null }

export async function plannedShifts(db: Db, userId: string, from: string, to: string): Promise<PlannedShift[]> {
  return (await plannedShiftsOfUsers(db, [userId], from, to)).get(userId) ?? [];
}

// Quarts prévus de plusieurs personnes (une requête), triés par début
export async function plannedShiftsOfUsers(db: Db, userIds: string[], from: string, to: string): Promise<Map<string, PlannedShift[]>> {
  const result = new Map<string, PlannedShift[]>(userIds.map((id) => [id, []]));
  if (userIds.length === 0) return result;
  const rows = await db.selectFrom('shifts as s')
    .innerJoin('shift_types as t', 't.id', 's.shift_type_id')
    .innerJoin('residences as r', 'r.id', 's.residence_id')
    .select([
      's.id', 's.user_id', 't.label', 's.work_date',
      sql<Date>`(s.work_date + s.start_time) AT TIME ZONE r.timezone`.as('start_at'),
      sql<Date>`(s.work_date + s.end_time + CASE WHEN s.end_time <= s.start_time THEN interval '1 day' ELSE interval '0' END)
        AT TIME ZONE r.timezone`.as('end_at'),
      (eb) => eb.selectFrom('absence_shifts as x').innerJoin('absences as a', 'a.id', 'x.absence_id').select('a.type')
        .whereRef('x.shift_id', '=', 's.id').where('x.status', '<>', 'released').where('a.status', '=', 'approved')
        .limit(1).as('absence'),
    ])
    .where('s.user_id', 'in', userIds).where('s.cancelled_at', 'is', null)
    .where('s.work_date', '>=', from).where('s.work_date', '<=', to)
    .orderBy('start_at')
    .execute();
  for (const r of rows) {
    result.get(r.user_id)?.push({ id: r.id, label: r.label, workDate: r.work_date, start: r.start_at, end: r.end_at, absence: r.absence ?? null });
  }
  return result;
}

// Quart prévu pendant lequel « at » tombe (on peut pointer un peu avant le début)
export function shiftAt(shifts: PlannedShift[], at: Date, earlyStartMinutes: number): PlannedShift | null {
  const t = at.getTime();
  return shifts.find((s) => t >= s.start.getTime() - earlyStartMinutes * 60_000 && t <= s.end.getTime()) ?? null;
}

// ---------------------------------------------------------------------
// Zone géographique. La position reçue sert au calcul de la distance puis
// est oubliée : elle n'est ni enregistrée ni journalisée (Loi 25).
// ---------------------------------------------------------------------
export type GeoStatus = 'inside' | 'outside' | 'unavailable' | 'denied';
export interface GeoInput { lat: number; lng: number; accuracy: number }
export interface GeoResult { status: GeoStatus; distanceM: number | null; accuracyM: number | null }

const EARTH_RADIUS_M = 6_371_000;
const rad = (deg: number) => (deg * Math.PI) / 180;

// Distance à vol d'oiseau (formule de haversine), en mètres
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

// Résultat de la vérification ; null si la zone n'est pas activée
export function checkGeofence(settings: TimeclockSettings, location: GeoInput | undefined,
  locationError: 'denied' | 'unavailable' | undefined): GeoResult | null {
  const zone = settings.geofence;
  if (!zone.enabled || zone.lat === null || zone.lng === null) return null;
  if (!location) return { status: locationError ?? 'unavailable', distanceM: null, accuracyM: null };
  const distance = Math.round(distanceMeters({ lat: zone.lat, lng: zone.lng }, location));
  return { status: distance <= zone.radiusM ? 'inside' : 'outside', distanceM: distance, accuracyM: Math.round(location.accuracy) };
}
