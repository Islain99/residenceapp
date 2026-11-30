// Remplacements (migration 0016) : candidats admissibles, heures de la
// semaine, attribution d'un quart à combler, tâches périodiques (rappel
// « quart non comblé », confirmation automatique, offres expirées).
import { sql, type RawBuilder } from 'kysely';
import type { FastifyInstance } from 'fastify';
import { settingsFor } from './absences.js';
import { audit } from './audit.js';
import { badRequest, HttpError, notFound } from './errors.js';
import { pushIn } from './locale.js';
import type { Db } from './note-view.js';

// Début et fin d'un quart (alias de la table shifts), à l'heure de la résidence (alias res)
export const shiftStart = (s: string, res = 'res'): RawBuilder<Date> =>
  sql<Date>`((${sql.ref(`${s}.work_date`)} + ${sql.ref(`${s}.start_time`)}) AT TIME ZONE ${sql.ref(`${res}.timezone`)})`;
export const shiftEnd = (s: string, res = 'res'): RawBuilder<Date> =>
  sql<Date>`((${sql.ref(`${s}.work_date`)} + ${sql.ref(`${s}.end_time`)}
    + CASE WHEN ${sql.ref(`${s}.end_time`)} <= ${sql.ref(`${s}.start_time`)} THEN interval '1 day' ELSE interval '0' END)
    AT TIME ZONE ${sql.ref(`${res}.timezone`)})`;
// Durée en heures (heures de l'horaire, sans tenir compte d'un changement d'heure)
export const shiftHours = (s: string): RawBuilder<number> =>
  sql<number>`(extract(epoch FROM (${sql.ref(`${s}.end_time`)} - ${sql.ref(`${s}.start_time`)}
    + CASE WHEN ${sql.ref(`${s}.end_time`)} <= ${sql.ref(`${s}.start_time`)} THEN interval '1 day' ELSE interval '0' END)) / 3600)::float8`;

// Quart travaillé : à l'horaire et pas touché par une absence en cours
const worked = (s: string) => sql<boolean>`${sql.ref(`${s}.cancelled_at`)} IS NULL AND NOT EXISTS (
  SELECT 1 FROM absence_shifts ax WHERE ax.shift_id = ${sql.ref(`${s}.id`)} AND ax.status <> 'released')`;

export const mondayOf = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};

// Heures travaillées par employé la semaine (lundi → dimanche) d'une date
export async function weeklyHours(db: Db, residenceId: string, userIds: string[], date: string): Promise<Map<string, number>> {
  const result = new Map(userIds.map((id) => [id, 0]));
  if (userIds.length === 0) return result;
  const monday = mondayOf(date);
  const rows = await db.selectFrom('shifts as s')
    .select(['s.user_id', sql<number>`sum(${shiftHours('s')})::float8`.as('hours')])
    .where('s.residence_id', '=', residenceId).where('s.user_id', 'in', userIds)
    .where('s.work_date', '>=', monday).where('s.work_date', '<=', sql<string>`${monday}::date + 6`)
    .where(worked('s'))
    .groupBy('s.user_id').execute();
  for (const r of rows) result.set(r.user_id, Number(r.hours));
  return result;
}

export interface TargetShift {
  id: string; residence_id: string; user_id: string; shift_type_id: string; work_date: string;
  start_time: string; end_time: string; role: string; starts_at: Date; ends_at: Date; hours: number;
}

export async function loadTargetShift(db: Db, residenceId: string, shiftId: string): Promise<TargetShift> {
  const row = await db.selectFrom('shifts as s')
    .innerJoin('users as u', 'u.id', 's.user_id')
    .innerJoin('residences as res', 'res.id', 's.residence_id')
    .select(['s.id', 's.residence_id', 's.user_id', 's.shift_type_id', 's.work_date', 's.start_time', 's.end_time', 'u.role',
      shiftStart('s').as('starts_at'), shiftEnd('s').as('ends_at'), shiftHours('s').as('hours')])
    .where('s.id', '=', shiftId).where('s.residence_id', '=', residenceId).where('s.cancelled_at', 'is', null)
    .executeTakeFirst();
  if (!row) throw notFound('Quart introuvable.');
  return { ...row, hours: Number(row.hours) };
}

export interface Candidate {
  id: string; firstName: string; lastName: string; role: string;
  eligible: boolean; reason: 'busy' | 'absent' | null;
  available: boolean; respondedAt: string | null;
  weeklyHours: number; weeklyHoursWith: number; overThreshold: boolean;
}

// Employés du même rôle que le quart (jamais un autre rôle), avec ce qui les
// empêche de le prendre : un quart qui chevauche, une absence ce jour-là
export async function candidatesFor(db: Db, target: TargetShift, offerId?: string | null): Promise<Candidate[]> {
  const users = await db.selectFrom('users as u')
    .select(['u.id', 'u.first_name', 'u.last_name', 'u.role',
      // Déjà au travail pendant ce quart
      (eb) => eb.exists(eb.selectFrom('shifts as o').innerJoin('residences as res', 'res.id', 'o.residence_id')
        .select('o.id').whereRef('o.user_id', '=', 'u.id').where(worked('o'))
        .where(sql<boolean>`${shiftStart('o')} < ${target.ends_at} AND ${shiftEnd('o')} > ${target.starts_at}`)).as('busy'),
      // Absence approuvée ce jour-là
      (eb) => eb.exists(eb.selectFrom('absences as a').select('a.id').whereRef('a.user_id', '=', 'u.id')
        .where('a.status', '=', 'approved').where('a.shift_id', 'is', null)
        .where('a.start_date', '<=', target.work_date).where('a.end_date', '>=', target.work_date)).as('absent'),
    ])
    .where('u.residence_id', '=', target.residence_id).where('u.is_active', '=', true)
    .where('u.role', '=', target.role).where('u.id', '<>', target.user_id)
    .execute();
  const responses = offerId
    ? await db.selectFrom('shift_offer_responses').select(['user_id', 'available', 'responded_at']).where('offer_id', '=', offerId).execute()
    : [];
  const settings = await settingsFor(db, target.residence_id);
  const hours = await weeklyHours(db, target.residence_id, users.map((u) => u.id), target.work_date);
  return users.map((u) => {
    const r = responses.find((x) => x.user_id === u.id);
    const current = hours.get(u.id) ?? 0;
    const withShift = current + target.hours;
    return {
      id: u.id, firstName: u.first_name, lastName: u.last_name, role: u.role,
      eligible: !u.busy && !u.absent, reason: u.busy ? 'busy' as const : u.absent ? 'absent' as const : null,
      available: Boolean(r?.available), respondedAt: r?.available ? r.responded_at.toISOString() : null,
      weeklyHours: Math.round(current * 10) / 10, weeklyHoursWith: Math.round(withShift * 10) / 10,
      overThreshold: withShift > settings.weeklyHoursWarning,
    };
  }).sort((a, b) => Number(b.eligible) - Number(a.eligible) || Number(b.available) - Number(a.available)
    || (a.respondedAt ?? '').localeCompare(b.respondedAt ?? '') || a.weeklyHours - b.weeklyHours
    || a.lastName.localeCompare(b.lastName, 'fr'));
}

// Quart à combler en cours pour un quart (null : le quart n'est pas à combler)
export async function openAbsenceShift(db: Db, shiftId: string) {
  return db.selectFrom('absence_shifts').selectAll()
    .where('shift_id', '=', shiftId).where('status', 'in', ['uncovered', 'offered']).forUpdate().executeTakeFirst();
}

// Le quart à combler passe au remplaçant : un nouveau quart à son nom, relié
// au quart remplacé. coveredBy null = confirmation automatique.
export async function coverShift(trx: Db, input: {
  residenceId: string; shiftId: string; userId: string; coveredBy: string | null; actorId: string; ip: string | null;
}): Promise<{ replacementId: string; offerId: string | null; others: string[] }> {
  const open = await openAbsenceShift(trx, input.shiftId);
  if (!open || open.residence_id !== input.residenceId) throw badRequest('shift_not_uncovered', 'Ce quart n’est pas à combler.');
  const target = await loadTargetShift(trx, input.residenceId, input.shiftId);
  if (target.starts_at.getTime() <= Date.now() - 4 * 3_600_000) throw badRequest('shift_past', 'Ce quart est passé.');
  const candidate = (await candidatesFor(trx, target)).find((c) => c.id === input.userId);
  if (!candidate) throw badRequest('candidate_role', 'Seul un employé du même rôle peut remplacer ce quart.');
  if (!candidate.eligible) {
    throw badRequest('candidate_unavailable', candidate.reason === 'busy'
      ? 'Cet employé travaille déjà pendant ce quart.' : 'Cet employé est absent ce jour-là.');
  }
  const offer = await trx.selectFrom('shift_offers').select(['id'])
    .where('shift_id', '=', input.shiftId).where('closed_at', 'is', null).executeTakeFirst();
  let replacementId: string;
  try {
    const row = await trx.insertInto('shifts').values({
      residence_id: input.residenceId, user_id: input.userId, shift_type_id: target.shift_type_id, work_date: target.work_date,
      start_time: target.start_time, end_time: target.end_time, notes: 'Remplacement', created_by: input.actorId,
      replaces_shift_id: target.id, auto_confirmed: input.coveredBy === null,
    }).returning('id').executeTakeFirstOrThrow();
    replacementId = row.id;
  } catch (err) {
    if ((err as { code?: string }).code === '23505') throw new HttpError(409, 'already_scheduled', 'Cet employé a déjà ce quart ce jour-là.');
    throw err;
  }
  await trx.updateTable('absence_shifts').set({
    status: 'covered', replacement_shift_id: replacementId, covered_by: input.coveredBy, covered_at: new Date(),
  }).where('absence_id', '=', open.absence_id).where('shift_id', '=', open.shift_id).execute();
  let others: string[] = [];
  if (offer) {
    await trx.updateTable('shift_offers').set({ closed_at: new Date(), closed_reason: 'filled' }).where('id', '=', offer.id).execute();
    await trx.updateTable('shift_offer_responses').set({ confirmed_at: new Date() })
      .where('offer_id', '=', offer.id).where('user_id', '=', input.userId).execute();
    others = (await trx.selectFrom('shift_offer_responses').select('user_id')
      .where('offer_id', '=', offer.id).where('available', '=', true).where('user_id', '<>', input.userId).execute()).map((r) => r.user_id);
  }
  await audit(trx, {
    action: input.coveredBy ? 'cover' : 'cover_auto', entity: 'shift', entityId: target.id, userId: input.actorId,
    residenceId: input.residenceId, details: { replacement: replacementId, user: input.userId }, ip: input.ip,
  });
  return { replacementId, offerId: offer?.id ?? null, others };
}

// Avis après un remplacement (hors transaction)
export function notifyCovered(app: FastifyInstance, userId: string, others: string[]) {
  app.notifier.notify([userId], 'absences', { text: pushIn((t) => t.replacementConfirmed), url: '/horaires', tag: 'replacement' });
  if (others.length) app.notifier.notify(others, 'absences', { text: pushIn((t) => t.offerFilled), url: '/horaires/quarts-offerts', tag: 'offer-filled' });
}

// ---------------------------------------------------------------------
// Tâches périodiques (toutes les minutes, app.ts) : offres expirées,
// confirmation automatique, rappel « quart non comblé ». Chaque ligne est
// réservée (FOR UPDATE SKIP LOCKED) : deux API en parallèle ne la traitent
// pas deux fois.
// ---------------------------------------------------------------------
export async function runAbsenceJobs(app: FastifyInstance): Promise<{ expired: number; autoConfirmed: number; reminded: number }> {
  const { db } = app;
  const responsables = async (residenceId: string) =>
    (await db.selectFrom('users').select('id').where('residence_id', '=', residenceId)
      .where('role', '=', 'responsable').where('is_active', '=', true).execute()).map((u) => u.id);

  // 1. Offre d'un quart déjà commencé : fermée ; le quart reste à combler
  const expired = await db.transaction().execute(async (trx) => {
    const rows = await trx.selectFrom('shift_offers as o')
      .innerJoin('shifts as s', 's.id', 'o.shift_id').innerJoin('residences as res', 'res.id', 's.residence_id')
      .select(['o.id', 'o.shift_id']).where('o.closed_at', 'is', null).where(sql<boolean>`${shiftStart('s')} <= now()`)
      .forUpdate('o').skipLocked().execute();
    for (const r of rows) {
      await trx.updateTable('shift_offers').set({ closed_at: new Date(), closed_reason: 'expired' }).where('id', '=', r.id).execute();
      await trx.updateTable('absence_shifts').set({ status: 'uncovered' }).where('shift_id', '=', r.shift_id).where('status', '=', 'offered').execute();
    }
    return rows.length;
  });

  // 2. Confirmation automatique : aucune décision de la responsable à N minutes
  //    du début → le premier employé qui s'est dit disponible (et l'est encore)
  const due = await db.selectFrom('shift_offers as o')
    .innerJoin('shifts as s', 's.id', 'o.shift_id').innerJoin('residences as res', 'res.id', 's.residence_id')
    .leftJoin('absence_settings as cfg', 'cfg.residence_id', 's.residence_id')
    .select(['o.id', 'o.shift_id', 'o.residence_id', 'o.offered_by'])
    .where('o.closed_at', 'is', null)
    .where(sql<boolean>`coalesce(cfg.auto_confirm_minutes, 60) > 0`)
    .where(sql<boolean>`${shiftStart('s')} > now()`)
    .where(sql<boolean>`${shiftStart('s')} <= now() + make_interval(mins => coalesce(cfg.auto_confirm_minutes, 60))`)
    .execute();
  let autoConfirmed = 0;
  for (const offer of due) {
    const done = await db.transaction().execute(async (trx) => {
      const locked = await trx.selectFrom('shift_offers').select('id').where('id', '=', offer.id).where('closed_at', 'is', null)
        .forUpdate().skipLocked().executeTakeFirst();
      if (!locked) return null;
      const responses = await trx.selectFrom('shift_offer_responses').select('user_id')
        .where('offer_id', '=', offer.id).where('available', '=', true).orderBy('responded_at').execute();
      for (const r of responses) {
        try {
          const result = await coverShift(trx, {
            residenceId: offer.residence_id, shiftId: offer.shift_id, userId: r.user_id, coveredBy: null,
            actorId: offer.offered_by, ip: null,
          });
          return { userId: r.user_id, ...result };
        } catch (err) {
          if (err instanceof HttpError && err.statusCode < 500) continue;   // plus disponible : le suivant
          throw err;
        }
      }
      return null;
    });
    if (!done) continue;
    autoConfirmed++;
    notifyCovered(app, done.userId, done.others);
    const user = await db.selectFrom('users').select(['first_name', 'last_name']).where('id', '=', done.userId).executeTakeFirstOrThrow();
    app.notifier.notify(await responsables(offer.residence_id), 'absences', {
      text: pushIn((t) => t.autoConfirmed(`${user.first_name} ${user.last_name}`)), url: '/horaires/absences', tag: `auto-${offer.id}`,
    });
  }

  // 3. Rappel à la responsable : quart encore à combler N heures avant son début (une fois)
  const reminders = await db.updateTable('absence_shifts as x')
    .set({ reminded_at: new Date() })
    .from('shifts as s')
    .innerJoin('residences as res', 'res.id', 's.residence_id')
    .leftJoin('absence_settings as cfg', 'cfg.residence_id', 's.residence_id')
    .whereRef('s.id', '=', 'x.shift_id')
    .where('x.status', 'in', ['uncovered', 'offered']).where('x.reminded_at', 'is', null)
    .where(sql<boolean>`${shiftStart('s')} > now()`)
    .where(sql<boolean>`${shiftStart('s')} <= now() + make_interval(hours => coalesce(cfg.uncovered_reminder_hours, 12))`)
    .returning(['x.residence_id', 'x.shift_id']).execute();
  for (const residenceId of new Set(reminders.map((r) => r.residence_id))) {
    app.notifier.notify(await responsables(residenceId), 'absences', {
      text: pushIn((t) => t.uncoveredReminder), url: '/horaires/absences', tag: 'uncovered',
    });
  }
  return { expired, autoConfirmed, reminded: reminders.length };
}
