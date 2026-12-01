// Absences du personnel (migration 0016).
//
//   GET  /absences?status=&userId=&from=&to=   les siennes ; la responsable : toutes
//   GET  /absences/preview?type&startDate&endDate&shiftId&userId   quarts touchés, drapeaux, solde (avant d'envoyer)
//   GET  /absences/:id                          avec les quarts touchés et leur remplacement
//   POST /absences                              demander ou signaler ; la responsable inscrit pour un employé
//   POST /absences/:id/approve                  responsable : { comment?, vacationDays? }
//   POST /absences/:id/refuse                   responsable : { comment }
//   POST /absences/:id/cancel                   { reason? } : l'employé (en attente : tout de suite ;
//                                               approuvée : demande d'annulation) ; la responsable
//   POST /absences/:id/keep                     responsable : garder une absence dont l'annulation est demandée
//
//   GET  /absence-settings                      réglages et périodes bloquées (toute l'équipe)
//   PUT  /absence-settings                      responsable
//   POST /absence-blackouts                     responsable : { startDate, endDate, label }
//   POST /absence-blackouts/:id/remove          responsable
//   GET|PUT /platform/residences/:id/absence-settings, POST /platform/residences/:id/absence-blackouts,
//   POST /platform/absence-blackouts/:id/remove    administration de la plateforme
//
//   GET  /vacation/balance?userId&date          solde d'une année de référence (le sien ; la responsable : tous)
//   GET  /vacation/balances?date                responsable : soldes de l'équipe
//   PUT  /vacation/entitlements                 responsable : { userId, yearStart, days }
//   GET  /vacation/adjustments?userId&yearStart
//   POST /vacation/adjustments                  responsable : { userId, yearStart, days, reason }
//
// Règles (voir le plan « Gestion des absences ») :
//   * Maladie et imprévu (signalés aujourd'hui ou demain) s'appliquent tout de
//     suite, sauf si la résidence exige l'approbation. Les autres types
//     attendent la responsable. Inscrite par la responsable : approuvée d'office.
//   * Une absence approuvée rend ses quarts « à combler » (absence_shifts) ;
//     annulée, les quarts encore à combler redeviennent normaux.
//   * Préavis court, période bloquée, maximum d'absents, solde dépassé :
//     signalés à la responsable, jamais refusés par l'application.
//   * Le type et les commentaires d'une absence ne sont lus que par l'employé
//     et la responsable (pas en accès d'assistance). Rien n'est supprimé.
import { Type, type FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { FastifyRequest } from 'fastify';
import { sql } from 'kysely';
import { authenticate, requireRole, residenceOf } from '../auth.js';
import {
  ABSENCE_TYPES, addDays, applyAbsence, affectedShiftsQuery, computeFlags, daysBetween, estimateVacationDays,
  localToday, releaseAbsence, REPORTED_TYPES, settingsFor, toSettings, vacationBalance, vacationYear,
  type AbsenceType, type Settings,
} from '../lib/absences.js';
import { audit } from '../lib/audit.js';
import { badRequest, forbidden, HttpError, notFound } from '../lib/errors.js';
import { pushIn } from '../lib/locale.js';
import type { Db } from '../lib/note-view.js';
import { personOf } from '../lib/resident-ref.js';
import { DateOnly, IdParams, Nullable, optionalText, Person, Text, Uuid } from '../lib/schemas.js';
import { transaction } from '../lib/rls.js';

const literals = <T extends readonly string[]>(values: T) => Type.Union(values.map((v) => Type.Literal(v)));
const hhmm = (value: string) => value.slice(0, 5);
const STAFF_ROLES = ['prepose', 'infirmiere', 'responsable'] as const;

const Employee = Type.Object({ id: Type.String(), firstName: Type.String(), lastName: Type.String(), role: Type.String() });
const Flags = Type.Object({ shortNotice: Type.Boolean(), inBlackout: Type.Boolean(), overLimit: Type.Boolean(), overBalance: Type.Boolean() });

const AbsenceShift = Type.Object({
  shiftId: Type.String(),
  workDate: Type.String(),
  startTime: Type.String(),
  endTime: Type.String(),
  shiftType: Type.String(),
  status: Type.String(),                    // uncovered | offered | covered | released
  replacement: Nullable(Type.Object({ shiftId: Type.String(), user: Person, autoConfirmed: Type.Boolean() })),
});

const AbsenceBody = Type.Object({
  id: Type.String(),
  user: Employee,
  type: Nullable(Type.String()),           // null : caché (accès d'assistance)
  startDate: Type.String(),
  endDate: Type.String(),
  shiftId: Nullable(Type.String()),
  comment: Nullable(Type.String()),
  status: Type.String(),                   // pending | approved | refused | cancelled
  autoApplied: Type.Boolean(),             // appliquée sans approbation (maladie, imprévu)
  requestedBy: Person,
  requestedAt: Type.String(),
  decidedBy: Nullable(Person),
  decidedAt: Nullable(Type.String()),
  decisionComment: Nullable(Type.String()),
  vacationDays: Nullable(Type.Number()),
  flags: Flags,
  cancelRequestedAt: Nullable(Type.String()),
  cancelledBy: Nullable(Person),
  cancelledAt: Nullable(Type.String()),
  cancelReason: Nullable(Type.String()),
});

const SettingsBody = Type.Object({
  sickNeedsApproval: Type.Boolean(),
  vacationNoticeDays: Type.Integer({ minimum: 0, maximum: 365 }),
  maxAbsentPrepose: Nullable(Type.Integer({ minimum: 1, maximum: 100 })),
  maxAbsentInfirmiere: Nullable(Type.Integer({ minimum: 1, maximum: 100 })),
  weeklyHoursWarning: Type.Number({ minimum: 1, maximum: 168 }),
  uncoveredReminderHours: Type.Integer({ minimum: 1, maximum: 168 }),
  autoConfirmMinutes: Type.Integer({ minimum: 0, maximum: 1440 }),
  vacationYearStart: Type.String({ pattern: '^(0[1-9]|1[0-2])-(0[1-9]|1[0-9]|2[0-8])$' }),
});

const Blackout = Type.Object({
  id: Type.String(), startDate: Type.String(), endDate: Type.String(), label: Type.String(), createdAt: Type.String(),
});

const Balance = Type.Object({
  user: Employee,
  yearStart: Type.String(),
  yearEnd: Type.String(),
  entitlement: Nullable(Type.Number()),
  adjustments: Type.Number(),
  taken: Type.Number(),
  pending: Type.Number(),
  remaining: Nullable(Type.Number()),
});

// ------------------------------------------------------------------ Lectures

export function absenceQuery(db: Db, residenceId: string) {
  return db.selectFrom('absences as a')
    .innerJoin('users as u', 'u.id', 'a.user_id')
    .innerJoin('users as rq', 'rq.id', 'a.requested_by')
    .leftJoin('users as dc', 'dc.id', 'a.decided_by')
    .leftJoin('users as cx', 'cx.id', 'a.cancelled_by')
    .selectAll('a')
    .select([
      'u.first_name as u_first', 'u.last_name as u_last', 'u.role as u_role',
      'rq.first_name as rq_first', 'rq.last_name as rq_last',
      'dc.first_name as dc_first', 'dc.last_name as dc_last',
      'cx.first_name as cx_first', 'cx.last_name as cx_last',
    ])
    .where('a.residence_id', '=', residenceId);
}

type AbsenceRow = Awaited<ReturnType<ReturnType<typeof absenceQuery>['executeTakeFirstOrThrow']>>;
const iso = (d: Date | null) => d?.toISOString() ?? null;

// Le type et les commentaires : l'employé lui-même et la responsable, jamais en assistance
const canSeeDetails = (request: FastifyRequest, a: { user_id: string }) =>
  !request.assistance && (request.user.sub === a.user_id || request.user.role === 'responsable');

export function toAbsence(a: AbsenceRow, details: boolean) {
  return {
    id: a.id,
    user: { id: a.user_id, firstName: a.u_first, lastName: a.u_last, role: a.u_role },
    type: details ? a.type : null,
    startDate: a.start_date, endDate: a.end_date, shiftId: a.shift_id,
    comment: details ? a.comment : null,
    status: a.status,
    autoApplied: a.status !== 'pending' && a.decided_at !== null && a.decided_by === null,
    requestedBy: { id: a.requested_by, firstName: a.rq_first, lastName: a.rq_last },
    requestedAt: a.requested_at.toISOString(),
    decidedBy: personOf(a.decided_by, a.dc_first, a.dc_last),
    decidedAt: iso(a.decided_at),
    decisionComment: details ? a.decision_comment : null,
    vacationDays: a.vacation_days === null ? null : Number(a.vacation_days),
    flags: { shortNotice: a.short_notice, inBlackout: a.in_blackout, overLimit: a.over_limit, overBalance: a.over_balance },
    cancelRequestedAt: iso(a.cancel_requested_at),
    cancelledBy: personOf(a.cancelled_by, a.cx_first, a.cx_last),
    cancelledAt: iso(a.cancelled_at),
    cancelReason: details ? a.cancel_reason : null,
  };
}

async function absenceShifts(db: Db, absenceId: string) {
  const rows = await db.selectFrom('absence_shifts as x')
    .innerJoin('shifts as s', 's.id', 'x.shift_id')
    .innerJoin('shift_types as t', 't.id', 's.shift_type_id')
    .leftJoin('shifts as r', 'r.id', 'x.replacement_shift_id')
    .leftJoin('users as ru', 'ru.id', 'r.user_id')
    .select(['x.shift_id', 'x.status', 's.work_date', 's.start_time', 's.end_time', 't.label',
      'r.id as r_id', 'r.auto_confirmed', 'ru.id as ru_id', 'ru.first_name as ru_first', 'ru.last_name as ru_last'])
    .where('x.absence_id', '=', absenceId)
    .orderBy('s.work_date').orderBy('s.start_time').execute();
  return rows.map((r) => ({
    shiftId: r.shift_id, workDate: r.work_date, startTime: hhmm(r.start_time), endTime: hhmm(r.end_time),
    shiftType: r.label, status: r.status,
    replacement: r.r_id && r.ru_id ? {
      shiftId: r.r_id, user: { id: r.ru_id, firstName: r.ru_first!, lastName: r.ru_last! }, autoConfirmed: Boolean(r.auto_confirmed),
    } : null,
  }));
}

const settingsRow = (s: Settings, updatedBy: string) => ({
  sick_needs_approval: s.sickNeedsApproval, vacation_notice_days: s.vacationNoticeDays,
  max_absent_prepose: s.maxAbsentPrepose, max_absent_infirmiere: s.maxAbsentInfirmiere,
  weekly_hours_warning: String(s.weeklyHoursWarning), uncovered_reminder_hours: s.uncoveredReminderHours,
  auto_confirm_minutes: s.autoConfirmMinutes, vacation_year_start: s.vacationYearStart,
  updated_by: updatedBy, updated_at: new Date(),
});

const absenceRoutes: FastifyPluginAsyncTypebox = async (app) => {

  async function loadAbsence(db: Db, residenceId: string, id: string) {
    const row = await absenceQuery(db, residenceId).where('a.id', '=', id).executeTakeFirst();
    if (!row) throw notFound('Absence introuvable.');
    return row;
  }

  // Une absence : la sienne, ou toutes pour la responsable
  async function loadVisible(request: FastifyRequest, id: string) {
    const { db } = request;
    const row = await loadAbsence(db, residenceOf(request), id);
    if (row.user_id !== request.user.sub && request.user.role !== 'responsable') throw notFound('Absence introuvable.');
    return row;
  }

  async function employee(db: Db, residenceId: string, userId: string) {
    const user = await db.selectFrom('users').select(['id', 'role', 'first_name', 'last_name', 'is_active'])
      .where('id', '=', userId).where('residence_id', '=', residenceId).executeTakeFirst();
    if (!user || !user.is_active || !(STAFF_ROLES as readonly string[]).includes(user.role)) {
      throw badRequest('invalid_user', 'Employé introuvable ou désactivé dans cette résidence.');
    }
    return user;
  }

  const responsables = async (db: Db, residenceId: string, exclude?: string) =>
    (await db.selectFrom('users').select('id').where('residence_id', '=', residenceId).where('role', '=', 'responsable')
      .where('is_active', '=', true).execute()).map((u) => u.id).filter((id) => id !== exclude);

  // Quand une absence s'applique : la responsable, et l'infirmière en quart
  // (seulement « absence » et le nom : jamais le type)
  async function notifyApplied(db: Db, residenceId: string, name: string, exclude: string) {
    const nurses = await db.selectFrom('users').select('id').where('residence_id', '=', residenceId)
      .where('role', '=', 'infirmiere').where('is_active', '=', true).execute();
    const onShift = new Set(await app.notifier.onShiftNow(residenceId));
    const recipients = [...await responsables(db, residenceId), ...nurses.map((n) => n.id).filter((id) => onShift.has(id))]
      .filter((id) => id !== exclude);
    app.notifier.notify(recipients, 'absences', { text: pushIn((t) => t.absenceReported(name)), url: '/horaires/absences', tag: 'absences' });
  }

  // -------------------------------------------------------------- Absences

  app.get('/absences', {
    preHandler: authenticate,
    schema: {
      querystring: Type.Object({
        status: Type.Optional(Type.Union([literals(['pending', 'approved', 'refused', 'cancelled'] as const), Type.Literal('open')])),
        userId: Type.Optional(Uuid),
        from: Type.Optional(DateOnly),
        to: Type.Optional(DateOnly),
      }),
      response: { 200: Type.Array(AbsenceBody) },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const q = request.query;
    let query = absenceQuery(db, residenceId);
    if (request.user.role !== 'responsable') query = query.where('a.user_id', '=', request.user.sub);
    else if (q.userId) query = query.where('a.user_id', '=', q.userId);
    // « open » : à traiter par la responsable (en attente, ou annulation demandée)
    if (q.status === 'open') {
      query = query.where((eb) => eb.or([
        eb('a.status', '=', 'pending'),
        eb.and([eb('a.status', '=', 'approved'), eb('a.cancel_requested_at', 'is not', null)]),
      ]));
    } else if (q.status) query = query.where('a.status', '=', q.status);
    if (q.from) query = query.where('a.end_date', '>=', q.from);
    if (q.to) query = query.where('a.start_date', '<=', q.to);
    const rows = await query.orderBy('a.start_date', 'desc').orderBy('a.requested_at', 'desc').limit(500).execute();
    return rows.map((r) => toAbsence(r, canSeeDetails(request, r)));
  });

  app.get('/absences/preview', {
    preHandler: authenticate,
    schema: {
      querystring: Type.Object({
        type: literals(ABSENCE_TYPES), startDate: DateOnly, endDate: DateOnly,
        shiftId: Type.Optional(Uuid), userId: Type.Optional(Uuid),
      }),
      response: {
        200: Type.Object({
          shifts: Type.Array(Type.Object({ shiftId: Type.String(), workDate: Type.String(), startTime: Type.String(), endTime: Type.String(), shiftType: Type.String() })),
          flags: Flags,
          vacationDays: Nullable(Type.Number()),
          balance: Nullable(Type.Object({ yearStart: Type.String(), yearEnd: Type.String(), entitlement: Nullable(Type.Number()), remaining: Nullable(Type.Number()), pending: Type.Number() })),
          appliesImmediately: Type.Boolean(),
          // Responsable seulement : qui d'autre est absent pendant la période
          othersAbsent: Type.Array(Type.Object({ user: Employee, startDate: Type.String(), endDate: Type.String(), status: Type.String() })),
        }),
      },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const q = request.query;
    if (q.endDate < q.startDate) throw badRequest('invalid_range', 'La fin de la période doit être après le début.');
    const forOther = q.userId && q.userId !== request.user.sub;
    if (forOther && request.user.role !== 'responsable') throw forbidden('Seule la responsable inscrit une absence pour un employé.');
    const user = await employee(db, residenceId, q.userId ?? request.user.sub);
    const [settings, today] = await Promise.all([settingsFor(db, residenceId), localToday(db, residenceId)]);
    const absence = { residence_id: residenceId, user_id: user.id, start_date: q.startDate, end_date: q.endDate, shift_id: q.shiftId ?? null };
    const shifts = await affectedShiftsQuery(db, absence)
      .innerJoin('shift_types as t', 't.id', 's.shift_type_id')
      .select(['s.id', 's.work_date', 's.start_time', 's.end_time', 't.label'])
      .orderBy('s.work_date').orderBy('s.start_time').execute();
    const vacationDays = q.type === 'vacation' ? await estimateVacationDays(db, residenceId, user.id, q.startDate, q.endDate) : null;
    const flags = await computeFlags(db, {
      residenceId, userId: user.id, role: user.role, type: q.type, start: q.startDate, end: q.endDate, vacationDays, settings, today,
    });
    let balance = null;
    if (q.type === 'vacation') {
      const { yearStart, yearEnd } = vacationYear(settings.vacationYearStart, q.startDate);
      const b = await vacationBalance(db, residenceId, user.id, yearStart, yearEnd);
      balance = { yearStart, yearEnd, entitlement: b.entitlement, remaining: b.remaining, pending: b.pending };
    }
    const others = request.user.role !== 'responsable' ? [] : await absenceQuery(db, residenceId)
      .where('a.user_id', '<>', user.id).where('a.status', 'in', ['pending', 'approved'])
      .where('a.start_date', '<=', q.endDate).where('a.end_date', '>=', q.startDate)
      .orderBy('a.start_date').execute();
    return {
      shifts: shifts.map((s) => ({ shiftId: s.id, workDate: s.work_date, startTime: hhmm(s.start_time), endTime: hhmm(s.end_time), shiftType: s.label })),
      flags, vacationDays, balance,
      appliesImmediately: Boolean(forOther) || (REPORTED_TYPES.includes(q.type) && !settings.sickNeedsApproval),
      othersAbsent: others.map((o) => ({
        user: { id: o.user_id, firstName: o.u_first, lastName: o.u_last, role: o.u_role },
        startDate: o.start_date, endDate: o.end_date, status: o.status,
      })),
    };
  });

  app.get('/absences/:id', {
    preHandler: authenticate,
    schema: {
      params: IdParams,
      response: { 200: Type.Intersect([AbsenceBody, Type.Object({ shifts: Type.Array(AbsenceShift) })]) },
    },
  }, async (request) => {
    const { db } = request;
    const row = await loadVisible(request, request.params.id);
    return { ...toAbsence(row, canSeeDetails(request, row)), shifts: await absenceShifts(db, row.id) };
  });

  app.post('/absences', {
    preHandler: authenticate,
    schema: {
      body: Type.Object({
        type: literals(ABSENCE_TYPES),
        startDate: Type.Optional(DateOnly),
        endDate: Type.Optional(DateOnly),
        shiftId: Type.Optional(Uuid),                   // un seul quart (absence du jour même)
        comment: Type.Optional(Nullable(Type.String({ maxLength: 1000 }))),
        userId: Type.Optional(Uuid),                    // responsable : pour un employé
      }),
      response: { 201: AbsenceBody },
    },
  }, async (request, reply) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const b = request.body;
    const forOther = Boolean(b.userId && b.userId !== request.user.sub);
    if (forOther && request.user.role !== 'responsable') throw forbidden('Seule la responsable inscrit une absence pour un employé.');
    const user = await employee(db, residenceId, b.userId ?? request.user.sub);
    const byManager = forOther || request.user.role === 'responsable';
    const [settings, today] = await Promise.all([settingsFor(db, residenceId), localToday(db, residenceId)]);
    const comment = optionalText(b.comment);
    if (b.type === 'other' && !comment) throw badRequest('comment_required', 'Préciser le motif dans le commentaire.');

    let start = b.startDate;
    let end = b.endDate ?? b.startDate;
    if (b.shiftId) {
      const shift = await db.selectFrom('shifts').select(['id', 'work_date', 'user_id'])
        .where('id', '=', b.shiftId).where('residence_id', '=', residenceId).where('cancelled_at', 'is', null)
        .executeTakeFirst();
      if (!shift || shift.user_id !== user.id) throw badRequest('invalid_shift', 'Ce quart n’est pas à l’horaire de cet employé.');
      start = end = shift.work_date;
    }
    if (!start || !end) throw badRequest('invalid_range', 'Dates de l’absence obligatoires.');
    if (end < start) throw badRequest('invalid_range', 'La fin de la période doit être après le début.');
    if (daysBetween(start, end) > 366) throw badRequest('invalid_range', 'Une absence dure au plus un an.');
    const reported = REPORTED_TYPES.includes(b.type as AbsenceType);
    if (!byManager) {
      // Maladie ou imprévu : signalé pour aujourd'hui ou demain ; le reste se demande d'avance
      if (reported && (start < today || start > addDays(today, 1))) {
        throw badRequest('report_window', 'Une maladie ou un imprévu se signale pour aujourd’hui ou demain ; sinon, faire une demande.');
      }
      if (!reported && start < today) throw badRequest('date_in_past', 'Une demande d’absence ne peut pas commencer dans le passé.');
    }
    const overlap = await db.selectFrom('absences').select('id')
      .where('residence_id', '=', residenceId).where('user_id', '=', user.id).where('status', 'in', ['pending', 'approved'])
      .where('start_date', '<=', end).where('end_date', '>=', start)
      .$if(Boolean(b.shiftId), (q) => q.where((eb) => eb.or([eb('shift_id', 'is', null), eb('shift_id', '=', b.shiftId!)])))
      .executeTakeFirst();
    if (overlap) throw new HttpError(409, 'absence_overlap', 'Une absence couvre déjà une partie de ces dates.');

    const vacationDays = b.type === 'vacation' ? await estimateVacationDays(db, residenceId, user.id, start, end) : null;
    const flags = await computeFlags(db, {
      residenceId, userId: user.id, role: user.role, type: b.type as AbsenceType, start, end, vacationDays, settings, today,
    });
    // Approuvée d'office : inscrite par la responsable, ou signalée sans approbation exigée
    const approved = byManager || (reported && !settings.sickNeedsApproval);

    const id = await transaction(db, async (trx) => {
      const row = await trx.insertInto('absences').values({
        residence_id: residenceId, user_id: user.id, type: b.type, start_date: start, end_date: end,
        shift_id: b.shiftId ?? null, comment, requested_by: request.user.sub,
        status: approved ? 'approved' : 'pending',
        decided_at: approved ? new Date() : null,
        decided_by: byManager ? request.user.sub : null,
        vacation_days: vacationDays === null ? null : String(vacationDays),
        short_notice: flags.shortNotice, in_blackout: flags.inBlackout, over_limit: flags.overLimit, over_balance: flags.overBalance,
      }).returningAll().executeTakeFirstOrThrow();
      const shifts = approved ? await applyAbsence(trx, row) : [];
      await audit(trx, {
        action: approved ? 'create_approved' : 'request', entity: 'absence', entityId: row.id, userId: request.user.sub,
        residenceId, details: { user: user.id, shifts: shifts.length }, ip: request.ip,
      });
      return row.id;
    });

    const name = `${user.first_name} ${user.last_name}`;
    if (!approved) {
      app.notifier.notify(await responsables(db, residenceId, request.user.sub), 'absences',
        { text: pushIn((t) => t.absenceRequested(name)), url: '/horaires/absences', tag: 'absences' });
    } else if (!forOther) {
      await notifyApplied(db, residenceId, name, request.user.sub);
    }
    const row = await loadAbsence(db, residenceId, id);
    return reply.code(201).send(toAbsence(row, canSeeDetails(request, row)));
  });

  // Décision de la responsable sur une demande en attente
  async function decide(request: FastifyRequest, id: string, approve: boolean, comment: string | null, vacationDays?: number) {
    const { db } = request;
    const residenceId = residenceOf(request);
    const absence = await transaction(db, async (trx) => {
      const current = await trx.selectFrom('absences').selectAll()
        .where('id', '=', id).where('residence_id', '=', residenceId).forUpdate().executeTakeFirst();
      if (!current) throw notFound('Absence introuvable.');
      if (current.status !== 'pending') throw badRequest('absence_not_pending', 'Cette demande a déjà une réponse.');
      if (vacationDays !== undefined && current.type !== 'vacation') {
        throw badRequest('invalid_vacation_days', 'Les jours de vacances ne s’appliquent qu’aux vacances.');
      }
      const updated = await trx.updateTable('absences').set({
        status: approve ? 'approved' : 'refused', decided_by: request.user.sub, decided_at: new Date(),
        decision_comment: comment,
        ...(vacationDays !== undefined ? { vacation_days: String(vacationDays) } : {}),
      }).where('id', '=', current.id).returningAll().executeTakeFirstOrThrow();
      const shifts = approve ? await applyAbsence(trx, updated) : [];
      await audit(trx, {
        action: approve ? 'approve' : 'refuse', entity: 'absence', entityId: current.id, userId: request.user.sub,
        residenceId, details: { shifts: shifts.length }, ip: request.ip,
      });
      return updated;
    });
    if (absence.user_id !== request.user.sub) {
      app.notifier.notify([absence.user_id], 'absences', {
        text: pushIn((t) => (approve ? t.absenceApproved : t.absenceRefused)), url: '/horaires/mes-absences', tag: `absence-${absence.id}`,
      });
    }
    const row = await loadAbsence(db, residenceId, id);
    return toAbsence(row, canSeeDetails(request, row));
  }

  app.post('/absences/:id/approve', {
    preHandler: requireRole('responsable'),
    schema: {
      params: IdParams,
      body: Type.Object({
        comment: Type.Optional(Nullable(Type.String({ maxLength: 1000 }))),
        vacationDays: Type.Optional(Type.Number({ minimum: 0, maximum: 366, multipleOf: 0.5 })),
      }),
      response: { 200: AbsenceBody },
    },
  }, async (request) => decide(request, request.params.id, true, optionalText(request.body.comment), request.body.vacationDays));

  app.post('/absences/:id/refuse', {
    preHandler: requireRole('responsable'),
    schema: { params: IdParams, body: Type.Object({ comment: Text(1000) }), response: { 200: AbsenceBody } },
  }, async (request) => {
    const { db } = request;
    const comment = request.body.comment.trim();
    if (!comment) throw badRequest('comment_required', 'Un commentaire est obligatoire pour refuser.');
    return decide(request, request.params.id, false, comment);
  });

  app.post('/absences/:id/cancel', {
    preHandler: authenticate,
    schema: {
      params: IdParams,
      body: Type.Object({ reason: Type.Optional(Nullable(Type.String({ maxLength: 500 }))) }),
      response: { 200: AbsenceBody },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const current = await loadVisible(request, request.params.id);
    const manager = request.user.role === 'responsable';
    const reason = optionalText(request.body.reason);
    if (current.status !== 'pending' && current.status !== 'approved') {
      throw badRequest('absence_closed', 'Cette absence est déjà refusée ou annulée.');
    }
    const today = await localToday(db, residenceId);

    // L'employé, absence approuvée : il demande l'annulation, la responsable décide
    if (!manager && current.status === 'approved') {
      if (current.end_date < today) throw badRequest('absence_past', 'Cette absence est terminée.');
      if (current.cancel_requested_at) throw badRequest('cancel_already_requested', 'L’annulation est déjà demandée.');
      await transaction(db, async (trx) => {
        await trx.updateTable('absences').set({ cancel_requested_at: new Date(), cancel_reason: reason })
          .where('id', '=', current.id).execute();
        await audit(trx, {
          action: 'cancel_request', entity: 'absence', entityId: current.id, userId: request.user.sub, residenceId, ip: request.ip,
        });
      });
      app.notifier.notify(await responsables(db, residenceId), 'absences', {
        text: pushIn((t) => t.absenceCancelRequested(`${current.u_first} ${current.u_last}`)), url: '/horaires/absences', tag: 'absences',
      });
    } else {
      if (manager && current.status === 'approved' && !reason && current.user_id !== request.user.sub && !current.cancel_requested_at) {
        throw badRequest('reason_required', 'Motif obligatoire pour annuler une absence approuvée.');
      }
      await transaction(db, async (trx) => {
        await trx.updateTable('absences').set({
          status: 'cancelled', cancelled_by: request.user.sub, cancelled_at: new Date(), cancel_reason: reason ?? current.cancel_reason,
        }).where('id', '=', current.id).execute();
        const released = await releaseAbsence(trx, current.id);
        await audit(trx, {
          action: 'cancel', entity: 'absence', entityId: current.id, userId: request.user.sub, residenceId,
          details: { released: released.length }, ip: request.ip,
        });
      });
      if (current.user_id !== request.user.sub) {
        app.notifier.notify([current.user_id], 'absences',
          { text: pushIn((t) => t.absenceCancelled), url: '/horaires/mes-absences', tag: `absence-${current.id}` });
      }
    }
    const row = await loadAbsence(db, residenceId, current.id);
    return toAbsence(row, canSeeDetails(request, row));
  });

  // Annulation demandée par l'employé, refusée : l'absence reste
  app.post('/absences/:id/keep', {
    preHandler: requireRole('responsable'),
    schema: { params: IdParams, body: Type.Object({ comment: Type.Optional(Nullable(Type.String({ maxLength: 1000 }))) }), response: { 200: AbsenceBody } },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const current = await loadAbsence(db, residenceId, request.params.id);
    if (current.status !== 'approved' || !current.cancel_requested_at) {
      throw badRequest('no_cancel_request', 'Aucune demande d’annulation pour cette absence.');
    }
    await transaction(db, async (trx) => {
      await trx.updateTable('absences').set({
        cancel_requested_at: null, cancel_reason: null,
        ...(request.body.comment !== undefined ? { decision_comment: optionalText(request.body.comment) } : {}),
      }).where('id', '=', current.id).execute();
      await audit(trx, { action: 'cancel_refused', entity: 'absence', entityId: current.id, userId: request.user.sub, residenceId, ip: request.ip });
    });
    app.notifier.notify([current.user_id], 'absences',
      { text: pushIn((t) => t.absenceApproved), url: '/horaires/mes-absences', tag: `absence-${current.id}` });
    const row = await loadAbsence(db, residenceId, current.id);
    return toAbsence(row, true);
  });

  // ------------------------------------------------------------- Réglages

  async function readSettings(db: Db, residenceId: string) {
    const [row, blackouts] = await Promise.all([
      db.selectFrom('absence_settings').selectAll().where('residence_id', '=', residenceId).executeTakeFirst(),
      db.selectFrom('absence_blackouts').select(['id', 'start_date', 'end_date', 'label', 'created_at'])
        .where('residence_id', '=', residenceId).where('removed_at', 'is', null)
        .orderBy('start_date').execute(),
    ]);
    return {
      settings: toSettings(row),
      blackouts: blackouts.map((b) => ({ id: b.id, startDate: b.start_date, endDate: b.end_date, label: b.label, createdAt: b.created_at.toISOString() })),
    };
  }

  async function writeSettings(request: FastifyRequest, residenceId: string, s: Settings) {
    const { db } = request;
    await transaction(db, async (trx) => {
      await trx.insertInto('absence_settings').values({ residence_id: residenceId, ...settingsRow(s, request.user.sub) })
        .onConflict((oc) => oc.column('residence_id').doUpdateSet(settingsRow(s, request.user.sub))).execute();
      await audit(trx, {
        action: 'update', entity: 'absence_settings', entityId: residenceId, userId: request.user.sub, residenceId,
        details: { ...s }, ip: request.ip,
      });
    });
    return readSettings(db, residenceId);
  }

  async function addBlackout(request: FastifyRequest, residenceId: string, b: { startDate: string; endDate: string; label: string }) {
    const { db } = request;
    if (b.endDate < b.startDate) throw badRequest('invalid_range', 'La fin de la période doit être après le début.');
    const label = b.label.trim();
    if (!label) throw badRequest('invalid_label', 'Nom de la période obligatoire.');
    await transaction(db, async (trx) => {
      const row = await trx.insertInto('absence_blackouts').values({
        residence_id: residenceId, start_date: b.startDate, end_date: b.endDate, label, created_by: request.user.sub,
      }).returning('id').executeTakeFirstOrThrow();
      await audit(trx, { action: 'create', entity: 'absence_blackout', entityId: row.id, userId: request.user.sub, residenceId, ip: request.ip });
    });
    return readSettings(db, residenceId);
  }

  async function removeBlackout(request: FastifyRequest, id: string, residenceId?: string) {
    const { db } = request;
    const row = await transaction(db, async (trx) => {
      const row = await trx.updateTable('absence_blackouts').set({ removed_at: new Date(), removed_by: request.user.sub })
        .where('id', '=', id).where('removed_at', 'is', null)
        .$if(Boolean(residenceId), (q) => q.where('residence_id', '=', residenceId!))
        .returning(['id', 'residence_id']).executeTakeFirst();
      if (!row) throw notFound('Période introuvable.');
      await audit(trx, {
        action: 'remove', entity: 'absence_blackout', entityId: row.id, userId: request.user.sub, residenceId: row.residence_id, ip: request.ip,
      });
      return row;
    });
    return readSettings(db, row.residence_id);
  }

  const SettingsResponse = Type.Object({ settings: SettingsBody, blackouts: Type.Array(Blackout) });
  const BlackoutInput = Type.Object({ startDate: DateOnly, endDate: DateOnly, label: Text(100) });

  app.get('/absence-settings', {
    preHandler: authenticate, schema: { response: { 200: SettingsResponse } },
  }, async (request) => readSettings(request.db, residenceOf(request)));

  app.put('/absence-settings', {
    preHandler: requireRole('responsable'), schema: { body: SettingsBody, response: { 200: SettingsResponse } },
  }, async (request) => writeSettings(request, residenceOf(request), request.body));

  app.post('/absence-blackouts', {
    preHandler: requireRole('responsable'), schema: { body: BlackoutInput, response: { 200: SettingsResponse } },
  }, async (request) => addBlackout(request, residenceOf(request), request.body));

  app.post('/absence-blackouts/:id/remove', {
    preHandler: requireRole('responsable'), schema: { params: IdParams, response: { 200: SettingsResponse } },
  }, async (request) => removeBlackout(request, request.params.id, residenceOf(request)));

  // Administration de la plateforme : mêmes réglages, pour une résidence
  async function platformResidence(db: Db, id: string) {
    const residence = await db.selectFrom('residences').select('id').where('id', '=', id).executeTakeFirst();
    if (!residence) throw notFound('Résidence introuvable.');
    return residence.id;
  }

  app.get('/platform/residences/:id/absence-settings', {
    preHandler: requireRole('admin'), schema: { params: IdParams, response: { 200: SettingsResponse } },
  }, async (request) => readSettings(request.db, await platformResidence(request.db, request.params.id)));

  app.put('/platform/residences/:id/absence-settings', {
    preHandler: requireRole('admin'), schema: { params: IdParams, body: SettingsBody, response: { 200: SettingsResponse } },
  }, async (request) => writeSettings(request, await platformResidence(request.db, request.params.id), request.body));

  app.post('/platform/residences/:id/absence-blackouts', {
    preHandler: requireRole('admin'), schema: { params: IdParams, body: BlackoutInput, response: { 200: SettingsResponse } },
  }, async (request) => addBlackout(request, await platformResidence(request.db, request.params.id), request.body));

  app.post('/platform/absence-blackouts/:id/remove', {
    preHandler: requireRole('admin'), schema: { params: IdParams, response: { 200: SettingsResponse } },
  }, async (request) => removeBlackout(request, request.params.id));

  // ------------------------------------------------------ Banque de vacances

  async function balanceOf(db: Db, residenceId: string, user: { id: string; first_name: string; last_name: string; role: string }, date: string) {
    const settings = await settingsFor(db, residenceId);
    const { yearStart, yearEnd } = vacationYear(settings.vacationYearStart, date);
    const b = await vacationBalance(db, residenceId, user.id, yearStart, yearEnd);
    return { user: { id: user.id, firstName: user.first_name, lastName: user.last_name, role: user.role }, ...b };
  }

  app.get('/vacation/balance', {
    preHandler: authenticate,
    schema: { querystring: Type.Object({ userId: Type.Optional(Uuid), date: Type.Optional(DateOnly) }), response: { 200: Balance } },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const userId = request.query.userId ?? request.user.sub;
    if (userId !== request.user.sub && request.user.role !== 'responsable') throw forbidden('Seule la responsable voit le solde des autres.');
    const user = await employee(db, residenceId, userId);
    return balanceOf(db, residenceId, user, request.query.date ?? await localToday(db, residenceId));
  });

  app.get('/vacation/balances', {
    preHandler: requireRole('responsable'),
    schema: { querystring: Type.Object({ date: Type.Optional(DateOnly) }), response: { 200: Type.Array(Balance) } },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const date = request.query.date ?? await localToday(db, residenceId);
    const users = await db.selectFrom('users').select(['id', 'first_name', 'last_name', 'role'])
      .where('residence_id', '=', residenceId).where('is_active', '=', true).where('role', 'in', [...STAFF_ROLES])
      .orderBy(sql`last_name COLLATE "fr-CA-x-icu"`).orderBy(sql`first_name COLLATE "fr-CA-x-icu"`).execute();
    return Promise.all(users.map((u) => balanceOf(db, residenceId, u, date)));
  });

  app.put('/vacation/entitlements', {
    preHandler: requireRole('responsable'),
    schema: {
      body: Type.Object({ userId: Uuid, yearStart: DateOnly, days: Type.Number({ minimum: 0, maximum: 366, multipleOf: 0.5 }) }),
      response: { 200: Balance },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const b = request.body;
    const user = await employee(db, residenceId, b.userId);
    const settings = await settingsFor(db, residenceId);
    if (vacationYear(settings.vacationYearStart, b.yearStart).yearStart !== b.yearStart) {
      throw badRequest('invalid_year_start', 'Date de début d’année de référence invalide.');
    }
    await transaction(db, async (trx) => {
      const values = { days: String(b.days), set_by: request.user.sub, set_at: new Date() };
      await trx.insertInto('vacation_entitlements').values({ residence_id: residenceId, user_id: user.id, year_start: b.yearStart, ...values })
        .onConflict((oc) => oc.columns(['user_id', 'year_start']).doUpdateSet(values)).execute();
      await audit(trx, {
        action: 'set_entitlement', entity: 'vacation', entityId: user.id, userId: request.user.sub, residenceId,
        details: { year_start: b.yearStart, days: b.days }, ip: request.ip,
      });
    });
    return balanceOf(db, residenceId, user, b.yearStart);
  });

  app.get('/vacation/adjustments', {
    preHandler: authenticate,
    schema: {
      querystring: Type.Object({ userId: Type.Optional(Uuid), yearStart: DateOnly }),
      response: {
        200: Type.Array(Type.Object({ id: Type.String(), days: Type.Number(), reason: Type.String(), createdAt: Type.String(), createdBy: Person })),
      },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const userId = request.query.userId ?? request.user.sub;
    if (userId !== request.user.sub && request.user.role !== 'responsable') throw forbidden('Seule la responsable voit le solde des autres.');
    const rows = await db.selectFrom('vacation_adjustments as v').innerJoin('users as c', 'c.id', 'v.created_by')
      .select(['v.id', 'v.days', 'v.reason', 'v.created_at', 'c.id as c_id', 'c.first_name', 'c.last_name'])
      .where('v.residence_id', '=', residenceId).where('v.user_id', '=', userId).where('v.year_start', '=', request.query.yearStart)
      .orderBy('v.created_at', 'desc').execute();
    return rows.map((r) => ({
      id: r.id, days: Number(r.days), reason: r.reason, createdAt: r.created_at.toISOString(),
      createdBy: { id: r.c_id, firstName: r.first_name, lastName: r.last_name },
    }));
  });

  app.post('/vacation/adjustments', {
    preHandler: requireRole('responsable'),
    schema: {
      body: Type.Object({
        userId: Uuid, yearStart: DateOnly,
        days: Type.Number({ minimum: -366, maximum: 366, multipleOf: 0.5 }), reason: Text(500),
      }),
      response: { 200: Balance },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const b = request.body;
    if (b.days === 0) throw badRequest('invalid_days', 'Un ajustement ajoute ou retire au moins une demi-journée.');
    const reason = b.reason.trim();
    if (!reason) throw badRequest('reason_required', 'Motif obligatoire.');
    const user = await employee(db, residenceId, b.userId);
    const settings = await settingsFor(db, residenceId);
    if (vacationYear(settings.vacationYearStart, b.yearStart).yearStart !== b.yearStart) {
      throw badRequest('invalid_year_start', 'Date de début d’année de référence invalide.');
    }
    await transaction(db, async (trx) => {
      const row = await trx.insertInto('vacation_adjustments').values({
        residence_id: residenceId, user_id: user.id, year_start: b.yearStart, days: String(b.days), reason, created_by: request.user.sub,
      }).returning('id').executeTakeFirstOrThrow();
      await audit(trx, {
        action: 'adjust', entity: 'vacation', entityId: row.id, userId: request.user.sub, residenceId,
        details: { user: user.id, year_start: b.yearStart, days: b.days }, ip: request.ip,
      });
    });
    return balanceOf(db, residenceId, user, b.yearStart);
  });
};

export default absenceRoutes;
