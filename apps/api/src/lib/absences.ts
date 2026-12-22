// Absences du personnel (migration 0016) : réglages par défaut, dates de
// l'année de vacances, drapeaux d'une demande, effet sur l'horaire.
import { sql, type Selectable } from 'kysely';
import type { AbsenceSettings, Absences } from '../db/types.js';
import type { Db } from './note-view.js';

export const ABSENCE_TYPES = ['sick', 'unforeseen', 'vacation', 'personal', 'training', 'other'] as const;
export type AbsenceType = (typeof ABSENCE_TYPES)[number];
// Absences signalées (le jour même) : s'appliquent sans approbation, sauf réglage
export const REPORTED_TYPES: AbsenceType[] = ['sick', 'unforeseen'];

export interface Settings {
  sickNeedsApproval: boolean;
  vacationNoticeDays: number;
  maxAbsentPrepose: number | null;
  maxAbsentInfirmiere: number | null;
  weeklyHoursWarning: number;
  uncoveredReminderHours: number;
  autoConfirmMinutes: number;          // 0 : jamais
  vacationYearStart: string;           // MM-JJ
}

export const DEFAULT_SETTINGS: Settings = {
  sickNeedsApproval: false,
  vacationNoticeDays: 14,
  maxAbsentPrepose: null,
  maxAbsentInfirmiere: null,
  weeklyHoursWarning: 40,
  uncoveredReminderHours: 12,
  autoConfirmMinutes: 60,
  vacationYearStart: '05-01',
};

export const toSettings = (row: Selectable<AbsenceSettings> | undefined): Settings => row ? {
  sickNeedsApproval: row.sick_needs_approval,
  vacationNoticeDays: row.vacation_notice_days,
  maxAbsentPrepose: row.max_absent_prepose,
  maxAbsentInfirmiere: row.max_absent_infirmiere,
  weeklyHoursWarning: Number(row.weekly_hours_warning),
  uncoveredReminderHours: row.uncovered_reminder_hours,
  autoConfirmMinutes: row.auto_confirm_minutes,
  vacationYearStart: row.vacation_year_start,
} : { ...DEFAULT_SETTINGS };

export async function settingsFor(db: Db, residenceId: string): Promise<Settings> {
  return toSettings(await db.selectFrom('absence_settings').selectAll().where('residence_id', '=', residenceId).executeTakeFirst());
}

export const maxAbsentFor = (s: Settings, role: string) =>
  role === 'prepose' ? s.maxAbsentPrepose : role === 'infirmiere' ? s.maxAbsentInfirmiere : null;

// Date du jour à l'heure de la résidence (AAAA-MM-JJ)
export async function localToday(db: Db, residenceId: string): Promise<string> {
  const row = await db.selectFrom('residences')
    .select(sql<string>`(now() AT TIME ZONE timezone)::date::text`.as('today'))
    .where('id', '=', residenceId).executeTakeFirstOrThrow();
  return row.today;
}

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
export const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

// Année de référence des vacances qui contient une date : début (et fin, la veille du début suivant)
export function vacationYear(start: string, date: string): { yearStart: string; yearEnd: string } {
  const year = Number(date.slice(0, 4));
  let yearStart = `${year}-${start}`;
  if (date < yearStart) yearStart = `${year - 1}-${start}`;
  const next = `${Number(yearStart.slice(0, 4)) + 1}-${start}`;
  return { yearStart, yearEnd: addDays(next, -1) };
}

// Jours de vacances d'une période : les jours où l'employé a un quart à
// l'horaire ; horaire pas encore fait pour cette période → les jours du
// calendrier (estimation, ajustable par la responsable à l'approbation).
// Un quart déjà couvert par une autre absence (absence_shifts encore active)
// ne compte pas : ce jour-là n'est pas pris sur les vacances, comme dans la
// liste des quarts touchés (affectedShiftsQuery).
export async function estimateVacationDays(db: Db, residenceId: string, userId: string, start: string, end: string): Promise<number> {
  const row = await db.selectFrom('shifts as s')
    .select([
      sql<string>`count(DISTINCT s.work_date)`.as('scheduled'),
      sql<string>`count(DISTINCT s.work_date) FILTER (WHERE NOT EXISTS (
        SELECT 1 FROM absence_shifts x WHERE x.shift_id = s.id AND x.status <> 'released'))`.as('free'),
    ])
    .where('s.residence_id', '=', residenceId).where('s.user_id', '=', userId).where('s.cancelled_at', 'is', null)
    .where('s.work_date', '>=', start).where('s.work_date', '<=', end)
    .executeTakeFirstOrThrow();
  return Number(row.scheduled) > 0 ? Number(row.free) : daysBetween(start, end) + 1;
}

// Solde de vacances d'un employé pour une année de référence
export async function vacationBalance(db: Db, residenceId: string, userId: string, yearStart: string, yearEnd: string) {
  const [entitlement, adjustments, absences] = await Promise.all([
    db.selectFrom('vacation_entitlements').select('days')
      .where('user_id', '=', userId).where('residence_id', '=', residenceId).where('year_start', '=', yearStart)
      .executeTakeFirst(),
    db.selectFrom('vacation_adjustments').select((eb) => eb.fn.coalesce(eb.fn.sum<string>('days'), sql<string>`0`).as('n'))
      .where('user_id', '=', userId).where('residence_id', '=', residenceId).where('year_start', '=', yearStart)
      .executeTakeFirstOrThrow(),
    db.selectFrom('absences').select(['status', (eb) => eb.fn.coalesce(eb.fn.sum<string>('vacation_days'), sql<string>`0`).as('n')])
      .where('user_id', '=', userId).where('residence_id', '=', residenceId).where('type', '=', 'vacation')
      .where('status', 'in', ['pending', 'approved'])
      .where('start_date', '>=', yearStart).where('start_date', '<=', yearEnd)
      .groupBy('status').execute(),
  ]);
  const taken = Number(absences.find((a) => a.status === 'approved')?.n ?? 0);
  const pending = Number(absences.find((a) => a.status === 'pending')?.n ?? 0);
  const entitled = entitlement ? Number(entitlement.days) : null;
  const adjusted = Number(adjustments.n);
  return {
    yearStart, yearEnd,
    entitlement: entitled,
    adjustments: adjusted,
    taken,
    pending,
    // Sans droit saisi : pas de solde (la responsable ne l'a pas encore inscrit)
    remaining: entitled === null ? null : entitled + adjusted - taken,
  };
}

export interface Flags { shortNotice: boolean; inBlackout: boolean; overLimit: boolean; overBalance: boolean }

// Drapeaux d'une demande, pour la responsable : préavis court, période
// bloquée, trop d'absents du même rôle, solde dépassé. Ils signalent ; ils
// ne refusent jamais à sa place.
export async function computeFlags(db: Db, input: {
  residenceId: string; userId: string; role: string; type: AbsenceType; start: string; end: string;
  vacationDays: number | null; settings: Settings; today: string; excludeAbsenceId?: string;
}): Promise<Flags> {
  const { residenceId, userId, role, type, start, end, settings } = input;
  const vacation = type === 'vacation';
  const shortNotice = vacation && daysBetween(input.today, start) < settings.vacationNoticeDays;

  const inBlackout = vacation && Boolean(await db.selectFrom('absence_blackouts').select('id')
    .where('residence_id', '=', residenceId).where('removed_at', 'is', null)
    .where('start_date', '<=', end).where('end_date', '>=', start).executeTakeFirst());

  let overLimit = false;
  const max = maxAbsentFor(settings, role);
  if (max !== null) {
    // Le jour le plus chargé de la période : absents du même rôle (en attente ou approuvés), en plus de soi
    const busiest = await db.selectFrom(sql<{ day: string }>`generate_series(${start}::date, ${end}::date, interval '1 day')`.as('d'))
      .select((eb) => [
        eb.selectFrom('absences as a').innerJoin('users as u', 'u.id', 'a.user_id')
          .select((c) => c.fn.count<string>(sql`DISTINCT a.user_id`).as('n'))
          .where('a.residence_id', '=', residenceId).where('u.role', '=', role).where('a.user_id', '<>', userId)
          .where('a.status', 'in', ['pending', 'approved'])
          .where(sql<boolean>`d::date BETWEEN a.start_date AND a.end_date`)
          .$if(Boolean(input.excludeAbsenceId), (q) => q.where('a.id', '<>', input.excludeAbsenceId!))
          .as('n'),
      ])
      .execute();
    overLimit = busiest.some((d) => Number(d.n) + 1 > max);
  }

  let overBalance = false;
  if (vacation && input.vacationDays !== null) {
    const { yearStart, yearEnd } = vacationYear(settings.vacationYearStart, start);
    const balance = await vacationBalance(db, residenceId, userId, yearStart, yearEnd);
    // La demande elle-même est déjà comptée dans « pending » si elle existe
    const already = input.excludeAbsenceId ? input.vacationDays : 0;
    overBalance = balance.remaining !== null && balance.remaining - (balance.pending - already) - input.vacationDays < 0;
  }
  return { shortNotice, inBlackout, overLimit, overBalance };
}

// Quarts de l'employé touchés par une absence (encore à l'horaire, pas déjà
// touchés par une autre absence)
export function affectedShiftsQuery(db: Db, a: Pick<Selectable<Absences>, 'residence_id' | 'user_id' | 'start_date' | 'end_date' | 'shift_id'>) {
  let query = db.selectFrom('shifts as s')
    .where('s.residence_id', '=', a.residence_id).where('s.user_id', '=', a.user_id).where('s.cancelled_at', 'is', null)
    .where((eb) => eb.not(eb.exists(eb.selectFrom('absence_shifts as x').select('x.shift_id')
      .whereRef('x.shift_id', '=', 's.id').where('x.status', '<>', 'released'))));
  query = a.shift_id
    ? query.where('s.id', '=', a.shift_id)
    : query.where('s.work_date', '>=', a.start_date).where('s.work_date', '<=', a.end_date);
  return query;
}

// Absence approuvée : chacun de ses quarts devient « à combler »
export async function applyAbsence(trx: Db, absence: Selectable<Absences>): Promise<string[]> {
  const shifts = await affectedShiftsQuery(trx, absence).select('s.id').execute();
  if (shifts.length === 0) return [];
  await trx.insertInto('absence_shifts').values(shifts.map((s) => ({
    residence_id: absence.residence_id, absence_id: absence.id, shift_id: s.id,
  }))).execute();
  return shifts.map((s) => s.id);
}

// Absence annulée : les quarts encore à combler redeviennent normaux, leurs
// offres se ferment. Un quart déjà comblé reste au remplaçant.
export async function releaseAbsence(trx: Db, absenceId: string): Promise<string[]> {
  const released = await trx.updateTable('absence_shifts').set({ status: 'released' })
    .where('absence_id', '=', absenceId).where('status', 'in', ['uncovered', 'offered'])
    .returning('shift_id').execute();
  const ids = released.map((r) => r.shift_id);
  if (ids.length) {
    await trx.updateTable('shift_offers').set({ closed_at: new Date(), closed_reason: 'released' })
      .where('shift_id', 'in', ids).where('closed_at', 'is', null).execute();
  }
  return ids;
}
