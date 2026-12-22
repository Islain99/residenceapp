import type { Db } from '../db/index.js';
// Quarts à combler et remplacements (migration 0016).
//
//   GET  /shifts/uncovered?from&to            responsable, infirmière : quarts à combler (sans le motif)
//   GET  /shifts/:id/candidates               responsable : employés du même rôle, disponibilités, heures
//   GET  /shifts/check?userId&workDate&shiftTypeId&startTime&endTime
//                                             responsable : avant de placer un quart (absence, heures)
//   POST /shifts/:id/offers                   responsable : offrir le quart à l'équipe { message? }
//   POST /shifts/:id/assign                   responsable : placer un remplaçant directement { userId }
//   GET  /shift-offers                        offres ouvertes (employé : celles de son rôle ; responsable : toutes)
//   POST /shift-offers/:id/respond            { available } : « Je suis disponible » ou plus disponible
//   POST /shift-offers/:id/confirm            responsable : { userId }
//   POST /shift-offers/:id/withdraw           responsable : retirer l'offre
//
// Règles : un quart n'est remplacé que par quelqu'un du même rôle, libre à ce
// moment-là et pas en absence. Au-delà du seuil d'heures de la semaine
// (40 h par défaut), un avertissement, jamais un blocage. Seule la
// responsable confirme ; sans décision N minutes avant le quart (60 par
// défaut), le premier disponible est confirmé automatiquement
// (lib/replacements.ts, runAbsenceJobs). Une offre ne dit jamais pourquoi le
// quart est libre.
import { Type, type FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { FastifyRequest } from 'fastify';
import { sql } from 'kysely';
import { authenticate, requireRole, residenceOf } from '../auth.js';
import { settingsFor } from '../lib/absences.js';
import { audit } from '../lib/audit.js';
import { badRequest, forbidden, HttpError, notFound } from '../lib/errors.js';
import { pushIn } from '../lib/locale.js';
import {
  candidatesFor, coverShift, loadTargetShift, notifyCovered, openAbsenceShift, shiftStart, weeklyHours,
} from '../lib/replacements.js';
import { DateOnly, IdParams, Nullable, optionalText, Person, Uuid } from '../lib/schemas.js';
import { transaction } from '../lib/rls.js';

const hhmm = (value: string) => value.slice(0, 5);
const Time = Type.String({ pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' });

const ShiftInfo = Type.Object({
  shiftId: Type.String(),
  workDate: Type.String(),
  startTime: Type.String(),
  endTime: Type.String(),
  startsAt: Type.String(),
  shiftType: Type.String(),
  role: Type.String(),
});

const Uncovered = Type.Intersect([ShiftInfo, Type.Object({
  absentUser: Person,
  status: Type.String(),                    // uncovered | offered
  offer: Nullable(Type.Object({ id: Type.String(), offeredAt: Type.String(), available: Type.Integer() })),
})]);

const CandidateBody = Type.Object({
  id: Type.String(), firstName: Type.String(), lastName: Type.String(), role: Type.String(),
  eligible: Type.Boolean(), reason: Nullable(Type.String()),
  available: Type.Boolean(), respondedAt: Nullable(Type.String()),
  weeklyHours: Type.Number(), weeklyHoursWith: Type.Number(), overThreshold: Type.Boolean(),
});

const OfferBody = Type.Intersect([ShiftInfo, Type.Object({
  id: Type.String(),
  message: Nullable(Type.String()),
  offeredAt: Type.String(),
  myResponse: Nullable(Type.Boolean()),     // employé : true disponible, false plus disponible, null pas répondu
  // Responsable seulement : qui s'est dit disponible, dans l'ordre d'arrivée
  responses: Type.Array(Type.Object({ user: Person, available: Type.Boolean(), respondedAt: Type.String() })),
  absentUser: Nullable(Person),             // responsable seulement
})]);

const replacementRoutes: FastifyPluginAsyncTypebox = async (app) => {

  // Offres ouvertes de la résidence (avec le quart)
  function offerQuery(db: Db, residenceId: string) {
    return db.selectFrom('shift_offers as o')
      .innerJoin('shifts as s', 's.id', 'o.shift_id')
      .innerJoin('shift_types as t', 't.id', 's.shift_type_id')
      .innerJoin('users as u', 'u.id', 's.user_id')
      .innerJoin('residences as res', 'res.id', 's.residence_id')
      .select(['o.id', 'o.message', 'o.offered_at', 'o.role', 'o.shift_id', 's.work_date', 's.start_time', 's.end_time', 't.label',
        'u.id as absent_id', 'u.first_name as absent_first', 'u.last_name as absent_last', shiftStart('s').as('starts_at')])
      .where('o.residence_id', '=', residenceId).where('o.closed_at', 'is', null);
  }

  const shiftInfo = (r: { shift_id: string; work_date: string; start_time: string; end_time: string; label: string; starts_at: Date }, role: string) => ({
    shiftId: r.shift_id, workDate: r.work_date, startTime: hhmm(r.start_time), endTime: hhmm(r.end_time),
    startsAt: r.starts_at.toISOString(), shiftType: r.label, role,
  });

  async function loadOffer(db: Db, residenceId: string, id: string) {
    const offer = await offerQuery(db, residenceId).where('o.id', '=', id).executeTakeFirst();
    if (!offer) throw notFound('Offre introuvable ou fermée.');
    return offer;
  }

  app.get('/shifts/uncovered', {
    preHandler: requireRole('responsable', 'infirmiere'),
    schema: {
      querystring: Type.Object({ from: Type.Optional(DateOnly), to: Type.Optional(DateOnly) }),
      response: { 200: Type.Array(Uncovered) },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    let query = db.selectFrom('absence_shifts as x')
      .innerJoin('shifts as s', 's.id', 'x.shift_id')
      .innerJoin('shift_types as t', 't.id', 's.shift_type_id')
      .innerJoin('users as u', 'u.id', 's.user_id')
      .innerJoin('residences as res', 'res.id', 's.residence_id')
      .leftJoin('shift_offers as o', (j) => j.onRef('o.shift_id', '=', 'x.shift_id').on('o.closed_at', 'is', null))
      .select((eb) => ['x.shift_id', 'x.status', 's.work_date', 's.start_time', 's.end_time', 't.label', 'u.role',
        'u.id as absent_id', 'u.first_name', 'u.last_name', shiftStart('s').as('starts_at'),
        'o.id as offer_id', 'o.offered_at',
        eb.selectFrom('shift_offer_responses as r').whereRef('r.offer_id', '=', 'o.id').where('r.available', '=', true)
          .select((c) => c.fn.countAll<string>().as('n')).as('available')])
      .where('x.residence_id', '=', residenceId).where('x.status', 'in', ['uncovered', 'offered']);
    // Par défaut : ce qui n'est pas encore passé
    query = request.query.from ? query.where('s.work_date', '>=', request.query.from) : query.where(sql<boolean>`${shiftStart('s')} > now() - interval '4 hours'`);
    if (request.query.to) query = query.where('s.work_date', '<=', request.query.to);
    const rows = await query.orderBy('s.work_date').orderBy('s.start_time').execute();
    return rows.map((r) => ({
      ...shiftInfo(r, r.role), absentUser: { id: r.absent_id, firstName: r.first_name, lastName: r.last_name }, status: r.status,
      offer: r.offer_id && r.offered_at ? { id: r.offer_id, offeredAt: r.offered_at.toISOString(), available: Number(r.available ?? 0) } : null,
    }));
  });

  app.get('/shifts/:id/candidates', {
    preHandler: requireRole('responsable'),
    schema: { params: IdParams, response: { 200: Type.Object({ threshold: Type.Number(), candidates: Type.Array(CandidateBody) }) } },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const target = await loadTargetShift(db, residenceId, request.params.id);
    const offer = await db.selectFrom('shift_offers').select('id').where('shift_id', '=', target.id).where('closed_at', 'is', null).executeTakeFirst();
    const settings = await settingsFor(db, residenceId);
    return { threshold: settings.weeklyHoursWarning, candidates: await candidatesFor(db, target, offer?.id) };
  });

  // Avant de placer un quart dans l'horaire : l'employé est-il absent ce
  // jour-là, et combien d'heures aura-t-il dans la semaine ?
  app.get('/shifts/check', {
    preHandler: requireRole('responsable'),
    schema: {
      querystring: Type.Object({
        userId: Uuid, workDate: DateOnly, shiftTypeId: Uuid, startTime: Type.Optional(Time), endTime: Type.Optional(Time),
      }),
      response: {
        200: Type.Object({
          absent: Type.Boolean(), weeklyHours: Type.Number(), weeklyHoursWith: Type.Number(),
          threshold: Type.Number(), overThreshold: Type.Boolean(),
        }),
      },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const q = request.query;
    const type = await db.selectFrom('shift_types').select(['start_time', 'end_time'])
      .where('id', '=', q.shiftTypeId).where('residence_id', '=', residenceId).executeTakeFirst();
    if (!type) throw badRequest('invalid_shift_type', 'Quart type inconnu ou désactivé.');
    const start = q.startTime ?? hhmm(type.start_time);
    const end = q.endTime ?? hhmm(type.end_time);
    const { hours } = await db.selectNoFrom(sql<number>`(extract(epoch FROM (${end}::time - ${start}::time
      + CASE WHEN ${end}::time <= ${start}::time THEN interval '1 day' ELSE interval '0' END)) / 3600)::float8`.as('hours'))
      .executeTakeFirstOrThrow();
    const [absent, current, settings] = await Promise.all([
      db.selectFrom('absences').select('id').where('residence_id', '=', residenceId).where('user_id', '=', q.userId)
        .where('status', '=', 'approved').where('shift_id', 'is', null)
        .where('start_date', '<=', q.workDate).where('end_date', '>=', q.workDate).executeTakeFirst(),
      weeklyHours(db, residenceId, [q.userId], q.workDate),
      settingsFor(db, residenceId),
    ]);
    const now = current.get(q.userId) ?? 0;
    const withShift = now + Number(hours);
    return {
      absent: Boolean(absent), weeklyHours: Math.round(now * 10) / 10, weeklyHoursWith: Math.round(withShift * 10) / 10,
      threshold: settings.weeklyHoursWarning, overThreshold: withShift > settings.weeklyHoursWarning,
    };
  });

  app.post('/shifts/:id/offers', {
    preHandler: requireRole('responsable'),
    schema: {
      params: IdParams,
      body: Type.Object({ message: Type.Optional(Nullable(Type.String({ maxLength: 500 }))) }),
      response: { 201: Type.Object({ id: Type.String(), notified: Type.Integer() }) },
    },
  }, async (request, reply) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const target = await loadTargetShift(db, residenceId, request.params.id);
    if (target.starts_at.getTime() <= Date.now()) throw badRequest('shift_past', 'Ce quart est déjà commencé.');
    const id = await transaction(db, async (trx) => {
      const open = await openAbsenceShift(trx, target.id);
      if (!open) throw badRequest('shift_not_uncovered', 'Ce quart n’est pas à combler.');
      if (open.status === 'offered') throw new HttpError(409, 'already_offered', 'Ce quart est déjà offert.');
      const row = await trx.insertInto('shift_offers').values({
        residence_id: residenceId, shift_id: target.id, role: target.role, message: optionalText(request.body.message),
        offered_by: request.user.sub,
      }).returning('id').executeTakeFirstOrThrow();
      await trx.updateTable('absence_shifts').set({ status: 'offered' })
        .where('absence_id', '=', open.absence_id).where('shift_id', '=', open.shift_id).execute();
      await audit(trx, { action: 'offer', entity: 'shift', entityId: target.id, userId: request.user.sub, residenceId, ip: request.ip });
      return row.id;
    });
    const eligible = (await candidatesFor(db, target)).filter((c) => c.eligible).map((c) => c.id);
    app.notifier.notify(eligible, 'absences', { text: pushIn((t) => t.shiftOffered), url: '/horaires/quarts-offerts', tag: `offer-${id}` });
    return reply.code(201).send({ id, notified: eligible.length });
  });

  async function cover(request: FastifyRequest, shiftId: string, userId: string) {
    const { db } = request;
    const residenceId = residenceOf(request);
    const result = await transaction(db, (trx) => coverShift(trx, {
      residenceId, shiftId, userId, coveredBy: request.user.sub, actorId: request.user.sub, ip: request.ip,
    }));
    notifyCovered(app, userId, result.others);
    return { replacementShiftId: result.replacementId };
  }

  app.post('/shifts/:id/assign', {
    preHandler: requireRole('responsable'),
    schema: { params: IdParams, body: Type.Object({ userId: Uuid }), response: { 200: Type.Object({ replacementShiftId: Type.String() }) } },
  }, async (request) => cover(request, request.params.id, request.body.userId));

  app.get('/shift-offers', {
    preHandler: authenticate,
    schema: { response: { 200: Type.Array(OfferBody) } },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const manager = request.user.role === 'responsable';
    let query = offerQuery(db, residenceId).where(sql<boolean>`${shiftStart('s')} > now()`);
    // Employé : les offres de son rôle, sauf pour son propre quart
    if (!manager) query = query.where('o.role', '=', request.user.role).where('s.user_id', '<>', request.user.sub);
    const offers = await query.orderBy('s.work_date').orderBy('s.start_time').execute();
    const responses = offers.length === 0 ? [] : await db.selectFrom('shift_offer_responses as r')
      .innerJoin('users as u', 'u.id', 'r.user_id')
      .select(['r.offer_id', 'r.user_id', 'r.available', 'r.responded_at', 'u.first_name', 'u.last_name'])
      .where('r.offer_id', 'in', offers.map((o) => o.id)).orderBy('r.responded_at').execute();
    return offers.map((o) => {
      const mine = responses.find((r) => r.offer_id === o.id && r.user_id === request.user.sub);
      return {
        ...shiftInfo(o, o.role), id: o.id, message: o.message, offeredAt: o.offered_at.toISOString(),
        myResponse: mine ? mine.available : null,
        responses: manager ? responses.filter((r) => r.offer_id === o.id).map((r) => ({
          user: { id: r.user_id, firstName: r.first_name, lastName: r.last_name }, available: r.available, respondedAt: r.responded_at.toISOString(),
        })) : [],
        absentUser: manager ? { id: o.absent_id, firstName: o.absent_first, lastName: o.absent_last } : null,
      };
    });
  });

  app.post('/shift-offers/:id/respond', {
    preHandler: authenticate,
    schema: { params: IdParams, body: Type.Object({ available: Type.Boolean() }), response: { 200: Type.Object({ available: Type.Boolean() }) } },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const offer = await loadOffer(db, residenceId, request.params.id);
    if (offer.starts_at.getTime() <= Date.now()) throw badRequest('shift_past', 'Ce quart est déjà commencé.');
    if (offer.role !== request.user.role || offer.absent_id === request.user.sub) {
      throw forbidden('Cette offre s’adresse à un autre rôle.');
    }
    if (request.body.available) {
      const target = await loadTargetShift(db, residenceId, offer.shift_id);
      const me = (await candidatesFor(db, target)).find((c) => c.id === request.user.sub);
      if (!me?.eligible) {
        throw badRequest('candidate_unavailable', me?.reason === 'busy'
          ? 'Vous travaillez déjà pendant ce quart.' : 'Vous êtes absent ce jour-là.');
      }
    }
    await transaction(db, async (trx) => {
      await trx.insertInto('shift_offer_responses').values({
        residence_id: residenceId, offer_id: offer.id, user_id: request.user.sub, available: request.body.available,
      }).onConflict((oc) => oc.columns(['offer_id', 'user_id']).doUpdateSet({ available: request.body.available, responded_at: new Date() }))
        .execute();
      await audit(trx, {
        action: request.body.available ? 'available' : 'unavailable', entity: 'shift_offer', entityId: offer.id,
        userId: request.user.sub, residenceId, ip: request.ip,
      });
    });
    return { available: request.body.available };
  });

  app.post('/shift-offers/:id/confirm', {
    preHandler: requireRole('responsable'),
    schema: { params: IdParams, body: Type.Object({ userId: Uuid }), response: { 200: Type.Object({ replacementShiftId: Type.String() }) } },
  }, async (request) => {
    const { db } = request;
    const offer = await loadOffer(db, residenceOf(request), request.params.id);
    return cover(request, offer.shift_id, request.body.userId);
  });

  app.post('/shift-offers/:id/withdraw', {
    preHandler: requireRole('responsable'),
    schema: { params: IdParams },
  }, async (request, reply) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const offer = await loadOffer(db, residenceId, request.params.id);
    await transaction(db, async (trx) => {
      await trx.updateTable('shift_offers').set({ closed_at: new Date(), closed_reason: 'withdrawn' }).where('id', '=', offer.id).execute();
      await trx.updateTable('absence_shifts').set({ status: 'uncovered' }).where('shift_id', '=', offer.shift_id).where('status', '=', 'offered').execute();
      await audit(trx, { action: 'withdraw', entity: 'shift_offer', entityId: offer.id, userId: request.user.sub, residenceId, ip: request.ip });
    });
    return reply.code(204).send();
  });

};

export default replacementRoutes;
