// Médicaments d'un résident et feuille d'administration (FADM), migration 0015.
//
// Médicaments
//   GET  /residents/:id/medications?status=active|stopped|all
//   POST /residents/:id/medications          infirmière, responsable
//   GET  /medications/:id                    avec l'historique des corrections
//   PATCH /medications/:id                   corriger une erreur de saisie (infirmière, responsable)
//   POST /medications/:id/stop               cesser : { reason, stoppedAt? }
//
// Administration
//   GET  /mar?date=AAAA-MM-JJ&residentId=     doses prévues du jour (heure de la résidence) et leur état
//   POST /medication-administrations          inscrire une dose : donnée, refusée, retenue, omise
//   POST /medication-administrations/:id/cancel   erreur de saisie : { reason }
//   GET  /residents/:id/medication-administrations?from&to   historique d'un résident
//
// Règles :
//   * Un changement de traitement (dose, heure) = cesser le médicament avec un
//     motif et en saisir un nouveau : l'historique reste lisible. PATCH sert à
//     corriger une erreur de saisie ; l'état précédent est gardé.
//   * Une dose prévue ne s'inscrit qu'une fois (409 already_recorded). Une
//     inscription erronée s'annule avec un motif : par la personne qui l'a
//     faite (24 h) ou par l'infirmière ou la responsable ; la dose peut alors
//     être réinscrite. Rien n'est supprimé.
//   * Dose non donnée (refus, retenue, omission) : motif obligatoire.
//     Médicament au besoin : raison (indication) obligatoire.
//   * Heures prévues : heure de la résidence (residences.timezone).
import { Type, type FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { sql, type Selectable } from 'kysely';
import { authenticate, isSupervisor, requireRole, residenceOf, SUPERVISOR_ROLES } from '../auth.js';
import type { Medications } from '../db/types.js';
import { audit } from '../lib/audit.js';
import { badRequest, forbidden, HttpError, notFound } from '../lib/errors.js';
import type { Db } from '../lib/note-view.js';
import { loadResidentRef, personOf, ResidentRef } from '../lib/resident-ref.js';
import { DateOnly, IdParams, Nullable, optionalText, Person, Text, Uuid } from '../lib/schemas.js';
import { transaction } from '../lib/rls.js';

export const ROUTES = ['oral', 'sublingual', 'topical', 'inhaled', 'ophthalmic', 'otic', 'nasal', 'rectal',
  'transdermal', 'injection', 'other'] as const;
export const OUTCOMES = ['given', 'refused', 'held', 'missed'] as const;
const literals = <T extends readonly string[]>(values: T) => Type.Union(values.map((v) => Type.Literal(v)));

const HOUR = 3_600_000;
const EARLY_LIMIT = 2 * HOUR;     // une dose ne s'inscrit pas plus de 2 h avant l'heure prévue
const LATE_AFTER = HOUR;          // dose non inscrite 1 h après l'heure prévue : en retard
const DUE_BEFORE = HOUR;          // à donner : à partir d'1 h avant
const CANCEL_WINDOW = 24 * HOUR;  // la personne qui a inscrit une dose peut l'annuler pendant 24 h

const Time = Type.String({ pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$' });

const MedicationBody = Type.Object({
  id: Type.String(),
  resident: ResidentRef,
  name: Type.String(),
  dose: Type.String(),
  route: Type.String(),
  times: Type.Array(Type.String()),
  asNeeded: Type.Boolean(),
  instructions: Nullable(Type.String()),
  prescriber: Nullable(Type.String()),
  startDate: Type.String(),
  endDate: Nullable(Type.String()),
  status: Type.String(),                   // active | stopped
  stoppedAt: Nullable(Type.String()),
  stoppedBy: Nullable(Person),
  stopReason: Nullable(Type.String()),
  createdBy: Person,
  createdAt: Type.String(),
  updatedAt: Type.String(),
  versionCount: Type.Integer(),
});

const AdministrationBody = Type.Object({
  id: Type.String(),
  medicationId: Type.String(),
  residentId: Type.String(),
  scheduledFor: Nullable(Type.String()),
  givenAt: Type.String(),
  recordedAt: Type.String(),
  outcome: Type.String(),
  reason: Nullable(Type.String()),
  comment: Nullable(Type.String()),
  recordedBy: Person,
  status: Type.String(),                   // active | cancelled
  cancelReason: Nullable(Type.String()),
  cancelledAt: Nullable(Type.String()),
  cancelledBy: Nullable(Person),
});

const editable = {
  name: Text(200),
  dose: Text(100),
  route: literals(ROUTES),
  times: Type.Array(Time, { maxItems: 12 }),
  asNeeded: Type.Boolean(),
  instructions: Nullable(Type.String({ maxLength: 1000 })),
  prescriber: Nullable(Type.String({ maxLength: 200 })),
  startDate: DateOnly,
  endDate: Nullable(DateOnly),
};

// ------------------------------------------------------------------ Lectures

export function medicationQuery(db: Db, residenceId: string) {
  return db.selectFrom('medications as m')
    .innerJoin('residents as r', 'r.id', 'm.resident_id')
    .innerJoin('users as c', 'c.id', 'm.created_by')
    .leftJoin('users as s', 's.id', 'm.stopped_by')
    .selectAll('m')
    .select((eb) => [
      'r.first_name as r_first', 'r.last_name as r_last', 'r.room as r_room',
      'c.first_name as c_first', 'c.last_name as c_last',
      's.first_name as s_first', 's.last_name as s_last',
      eb.selectFrom('medication_versions as v').whereRef('v.medication_id', '=', 'm.id')
        .select((v) => v.fn.countAll<string>().as('n')).as('version_count'),
    ])
    .where('m.residence_id', '=', residenceId);
}

type MedicationRow = Awaited<ReturnType<ReturnType<typeof medicationQuery>['executeTakeFirstOrThrow']>>;

export function toMedication(m: MedicationRow) {
  return {
    id: m.id,
    resident: { id: m.resident_id, firstName: m.r_first, lastName: m.r_last, room: m.r_room },
    name: m.name, dose: m.dose, route: m.route, times: m.times, asNeeded: m.as_needed,
    instructions: m.instructions, prescriber: m.prescriber, startDate: m.start_date, endDate: m.end_date,
    status: m.status, stoppedAt: m.stopped_at?.toISOString() ?? null,
    stoppedBy: personOf(m.stopped_by, m.s_first, m.s_last), stopReason: m.stop_reason,
    createdBy: { id: m.created_by, firstName: m.c_first, lastName: m.c_last },
    createdAt: m.created_at.toISOString(), updatedAt: m.updated_at.toISOString(),
    versionCount: Number(m.version_count ?? 0),
  };
}

// Contenu d'un médicament (versions, export)
const medicationFields = (m: Selectable<Medications>) => ({
  name: m.name, dose: m.dose, route: m.route, times: m.times, asNeeded: m.as_needed,
  instructions: m.instructions, prescriber: m.prescriber, startDate: m.start_date, endDate: m.end_date,
});

export function administrationQuery(db: Db, residenceId: string) {
  return db.selectFrom('medication_administrations as a')
    .innerJoin('users as u', 'u.id', 'a.recorded_by')
    .leftJoin('users as x', 'x.id', 'a.cancelled_by')
    .selectAll('a')
    .select(['u.first_name as u_first', 'u.last_name as u_last', 'x.first_name as x_first', 'x.last_name as x_last'])
    .where('a.residence_id', '=', residenceId);
}

type AdministrationRow = Awaited<ReturnType<ReturnType<typeof administrationQuery>['executeTakeFirstOrThrow']>>;

export function toAdministration(a: AdministrationRow) {
  return {
    id: a.id, medicationId: a.medication_id, residentId: a.resident_id,
    scheduledFor: a.scheduled_for?.toISOString() ?? null, givenAt: a.given_at.toISOString(),
    recordedAt: a.recorded_at.toISOString(), outcome: a.outcome, reason: a.reason, comment: a.comment,
    recordedBy: { id: a.recorded_by, firstName: a.u_first, lastName: a.u_last },
    status: a.status, cancelReason: a.cancel_reason, cancelledAt: a.cancelled_at?.toISOString() ?? null,
    cancelledBy: personOf(a.cancelled_by, a.x_first, a.x_last),
  };
}

// Heures triées, sans doublon ; un médicament au besoin peut ne pas en avoir
function cleanSchedule(times: string[], asNeeded: boolean): string[] {
  const clean = [...new Set(times)].sort();
  if (!asNeeded && clean.length === 0) throw badRequest('times_required', 'Au moins une heure de prise (ou « au besoin »).');
  return clean;
}

function checkDates(start: string, end: string | null) {
  if (end && end < start) throw badRequest('invalid_end_date', 'La date de fin précède la date de début.');
}

const medicationRoutes: FastifyPluginAsyncTypebox = async (app) => {

  async function loadMedication(db: Db, residenceId: string, id: string) {
    const row = await medicationQuery(db, residenceId).where('m.id', '=', id).executeTakeFirst();
    if (!row) throw notFound('Médicament introuvable.');
    return row;
  }

  // ------------------------------------------------------------ Médicaments

  app.get('/residents/:id/medications', {
    preHandler: authenticate,
    schema: {
      params: IdParams,
      querystring: Type.Object({
        status: Type.Union([Type.Literal('active'), Type.Literal('stopped'), Type.Literal('all')], { default: 'active' }),
      }),
      response: { 200: Type.Array(MedicationBody) },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const resident = await loadResidentRef(db, residenceId, request.params.id);
    let query = medicationQuery(db, residenceId).where('m.resident_id', '=', resident.id);
    if (request.query.status !== 'all') query = query.where('m.status', '=', request.query.status);
    const rows = await query.orderBy('m.as_needed').orderBy(sql`m.times[1]`).orderBy('m.name').execute();
    return rows.map(toMedication);
  });

  app.post('/residents/:id/medications', {
    preHandler: requireRole(...SUPERVISOR_ROLES),
    schema: {
      params: IdParams,
      body: Type.Object({
        ...editable,
        route: Type.Optional(literals(ROUTES)),
        times: Type.Optional(editable.times),
        asNeeded: Type.Optional(Type.Boolean()),
        instructions: Type.Optional(editable.instructions),
        prescriber: Type.Optional(editable.prescriber),
        endDate: Type.Optional(editable.endDate),
      }),
      response: { 201: MedicationBody },
    },
  }, async (request, reply) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const resident = await loadResidentRef(db, residenceId, request.params.id);
    if (resident.status !== 'actif') throw badRequest('resident_departed', 'Ce résident a quitté la résidence.');
    const b = request.body;
    const asNeeded = b.asNeeded ?? false;
    const name = b.name.trim();
    const dose = b.dose.trim();
    if (!name || !dose) throw badRequest('invalid_medication', 'Nom et dose obligatoires.');
    checkDates(b.startDate, b.endDate ?? null);
    const id = await transaction(db, async (trx) => {
      const row = await trx.insertInto('medications').values({
        residence_id: residenceId, resident_id: resident.id, name, dose, route: b.route ?? 'oral',
        times: cleanSchedule(b.times ?? [], asNeeded), as_needed: asNeeded,
        instructions: optionalText(b.instructions), prescriber: optionalText(b.prescriber),
        start_date: b.startDate, end_date: b.endDate ?? null, created_by: request.user.sub,
      }).returning('id').executeTakeFirstOrThrow();
      await audit(trx, {
        action: 'create', entity: 'medication', entityId: row.id, userId: request.user.sub,
        residenceId, details: { resident: resident.id }, ip: request.ip,
      });
      return row.id;
    });
    return reply.code(201).send(toMedication(await loadMedication(db, residenceId, id)));
  });

  app.get('/medications/:id', {
    preHandler: authenticate,
    schema: {
      params: IdParams,
      response: {
        200: Type.Intersect([MedicationBody, Type.Object({
          versions: Type.Array(Type.Object({
            editedAt: Type.String(), editedBy: Person, previous: Type.Record(Type.String(), Type.Unknown()),
          })),
        })]),
      },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const row = await loadMedication(db, residenceId, request.params.id);
    const versions = await db.selectFrom('medication_versions as v')
      .innerJoin('users as u', 'u.id', 'v.edited_by')
      .select(['v.edited_at', 'v.previous', 'u.id', 'u.first_name', 'u.last_name'])
      .where('v.medication_id', '=', row.id).orderBy('v.edited_at', 'desc').execute();
    return {
      ...toMedication(row),
      versions: versions.map((v) => ({
        editedAt: v.edited_at.toISOString(), editedBy: { id: v.id, firstName: v.first_name, lastName: v.last_name },
        previous: v.previous as Record<string, unknown>,
      })),
    };
  });

  // Correction d'une erreur de saisie (médicament en cours seulement)
  app.patch('/medications/:id', {
    preHandler: requireRole(...SUPERVISOR_ROLES),
    schema: {
      params: IdParams,
      body: Type.Partial(Type.Object(editable), { minProperties: 1 }),
      response: { 200: MedicationBody },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const b = request.body;
    await transaction(db, async (trx) => {
      const current = await trx.selectFrom('medications').selectAll()
        .where('id', '=', request.params.id).where('residence_id', '=', residenceId)
        .forUpdate().executeTakeFirst();
      if (!current) throw notFound('Médicament introuvable.');
      if (current.status !== 'active') throw badRequest('medication_stopped', 'Ce médicament est cessé : il ne se modifie plus.');
      const asNeeded = b.asNeeded ?? current.as_needed;
      const next = {
        name: b.name !== undefined ? b.name.trim() : current.name,
        dose: b.dose !== undefined ? b.dose.trim() : current.dose,
        route: b.route ?? current.route,
        times: cleanSchedule(b.times ?? current.times, asNeeded),
        as_needed: asNeeded,
        instructions: b.instructions !== undefined ? optionalText(b.instructions) : current.instructions,
        prescriber: b.prescriber !== undefined ? optionalText(b.prescriber) : current.prescriber,
        start_date: b.startDate ?? current.start_date,
        end_date: b.endDate !== undefined ? b.endDate : current.end_date,
      };
      if (!next.name || !next.dose) throw badRequest('invalid_medication', 'Nom et dose obligatoires.');
      checkDates(next.start_date, next.end_date);
      await trx.insertInto('medication_versions').values({
        residence_id: residenceId, medication_id: current.id,
        previous: medicationFields(current), edited_by: request.user.sub,
      }).execute();
      await trx.updateTable('medications').set(next).where('id', '=', current.id).execute();
      await audit(trx, {
        action: 'update', entity: 'medication', entityId: current.id, userId: request.user.sub,
        residenceId, details: { fields: Object.keys(b) }, ip: request.ip,
      });
    });
    return toMedication(await loadMedication(db, residenceId, request.params.id));
  });

  app.post('/medications/:id/stop', {
    preHandler: requireRole(...SUPERVISOR_ROLES),
    schema: {
      params: IdParams,
      body: Type.Object({ reason: Text(500), stoppedAt: Type.Optional(Type.String({ format: 'date-time' })) }),
      response: { 200: MedicationBody },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const reason = request.body.reason.trim();
    if (!reason) throw badRequest('reason_required', 'Motif obligatoire.');
    const stoppedAt = request.body.stoppedAt ? new Date(request.body.stoppedAt) : new Date();
    if (stoppedAt.getTime() > Date.now() + 5 * 60_000) throw badRequest('invalid_stopped_at', 'La date d’arrêt est dans le futur.');
    await transaction(db, async (trx) => {
      const updated = await trx.updateTable('medications')
        .set({ status: 'stopped', stopped_at: stoppedAt, stopped_by: request.user.sub, stop_reason: reason })
        .where('id', '=', request.params.id).where('residence_id', '=', residenceId).where('status', '=', 'active')
        .returning('id').executeTakeFirst();
      if (!updated) {
        await loadMedication(db, residenceId, request.params.id);   // 404 si inconnu
        throw badRequest('medication_stopped', 'Ce médicament est déjà cessé.');
      }
      await audit(trx, {
        action: 'stop', entity: 'medication', entityId: updated.id, userId: request.user.sub, residenceId, ip: request.ip,
      });
    });
    return toMedication(await loadMedication(db, residenceId, request.params.id));
  });

  // --------------------------------------------------- Administration (FADM)

  // Doses prévues d'une journée (heure de la résidence) et leur inscription
  app.get('/mar', {
    preHandler: authenticate,
    schema: {
      querystring: Type.Object({ date: Type.Optional(DateOnly), residentId: Type.Optional(Uuid) }),
      response: {
        200: Type.Object({
          date: Type.String(),
          timezone: Type.String(),
          doses: Type.Array(Type.Object({
            scheduledFor: Type.String(),
            time: Type.String(),
            state: Type.String(),          // done | due | late | upcoming
            medication: MedicationBody,
            administration: Nullable(AdministrationBody),
          })),
          // Doses au besoin et inscriptions hors horaire (heure corrigée depuis) de la journée
          other: Type.Array(Type.Intersect([AdministrationBody, Type.Object({ medication: MedicationBody })])),
          asNeeded: Type.Array(MedicationBody),   // médicaments au besoin en cours
          residents: Type.Array(ResidentRef),
        }),
      },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const { residentId } = request.query;
    const residence = await db.selectFrom('residences').select(['timezone'])
      .select(sql<string>`(now() AT TIME ZONE timezone)::date::text`.as('today'))
      .where('id', '=', residenceId).executeTakeFirstOrThrow();
    const date = request.query.date ?? residence.today;
    const tz = residence.timezone;
    const dayStart = sql<Date>`(${date}::date::timestamp AT TIME ZONE ${tz})`;
    const dayEnd = sql<Date>`((${date}::date + 1)::timestamp AT TIME ZONE ${tz})`;

    // Une ligne par médicament et par heure de prise de la journée
    let doseQuery = db.selectFrom('medications as m')
      .innerJoin('residents as r', 'r.id', 'm.resident_id')
      .innerJoin(sql<{ time: string }>`unnest(m.times)`.as('t'), (j) => j.onTrue())
      .select(['m.id', sql<string>`t`.as('time'),
        sql<Date>`((${date}::date + t::time) AT TIME ZONE ${tz})`.as('scheduled_for')])
      .where('m.residence_id', '=', residenceId)
      .where('m.as_needed', '=', false)
      .where('m.start_date', '<=', date)
      .where((eb) => eb.or([eb('m.end_date', 'is', null), eb('m.end_date', '>=', date)]))
      .where('r.status', '=', 'actif')
      .where(sql<boolean>`(m.status = 'active' OR m.stopped_at > ((${date}::date + t::time) AT TIME ZONE ${tz}))`);
    if (residentId) doseQuery = doseQuery.where('m.resident_id', '=', residentId);
    const slots = await doseQuery.execute();

    const medIds = [...new Set(slots.map((s) => s.id))];
    let adminQuery = administrationQuery(db, residenceId).where('a.status', '=', 'active')
      .where((eb) => eb.or([
        eb.and([eb('a.scheduled_for', '>=', dayStart), eb('a.scheduled_for', '<', dayEnd)]),
        eb.and([eb('a.scheduled_for', 'is', null), eb('a.given_at', '>=', dayStart), eb('a.given_at', '<', dayEnd)]),
      ]));
    if (residentId) adminQuery = adminQuery.where('a.resident_id', '=', residentId);
    const administrations = await adminQuery.orderBy('a.given_at').execute();

    let prnQuery = medicationQuery(db, residenceId).where('m.status', '=', 'active').where('m.as_needed', '=', true)
      .where('m.start_date', '<=', date)
      .where((eb) => eb.or([eb('m.end_date', 'is', null), eb('m.end_date', '>=', date)]))
      .where('r.status', '=', 'actif');
    if (residentId) prnQuery = prnQuery.where('m.resident_id', '=', residentId);
    const prn = await prnQuery.orderBy('r.last_name').orderBy('m.name').execute();

    const allMedIds = [...new Set([...medIds, ...administrations.map((a) => a.medication_id)])];
    const meds = allMedIds.length
      ? await medicationQuery(db, residenceId).where('m.id', 'in', allMedIds).execute() : [];
    const medById = new Map(meds.map((m) => [m.id, toMedication(m)]));

    const key = (medicationId: string, at: Date) => `${medicationId}|${at.getTime()}`;
    const byDose = new Map(administrations.filter((a) => a.scheduled_for)
      .map((a) => [key(a.medication_id, a.scheduled_for!), a]));
    const now = Date.now();
    const doses = slots.map((s) => {
      const administration = byDose.get(key(s.id, s.scheduled_for));
      if (administration) byDose.delete(key(s.id, s.scheduled_for));
      const at = s.scheduled_for.getTime();
      const state = administration ? 'done'
        : now > at + LATE_AFTER ? 'late'
          : now >= at - DUE_BEFORE ? 'due' : 'upcoming';
      return {
        scheduledFor: s.scheduled_for.toISOString(), time: s.time, state,
        medication: medById.get(s.id)!, administration: administration ? toAdministration(administration) : null,
      };
    }).sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor)
      || a.medication.resident.lastName.localeCompare(b.medication.resident.lastName, 'fr')
      || a.medication.name.localeCompare(b.medication.name, 'fr'));
    const matched = new Set(doses.map((d) => d.administration?.id).filter(Boolean));
    const other = administrations.filter((a) => !matched.has(a.id))
      .map((a) => ({ ...toAdministration(a), medication: medById.get(a.medication_id)! }));

    // Résidents présents dans la feuille (filtre de l'écran)
    const residentMap = new Map<string, { id: string; firstName: string; lastName: string; room: string | null }>();
    for (const m of [...medById.values(), ...prn.map(toMedication)]) residentMap.set(m.resident.id, m.resident);
    const residents = [...residentMap.values()]
      .sort((a, b) => a.lastName.localeCompare(b.lastName, 'fr') || a.firstName.localeCompare(b.firstName, 'fr'));

    return { date, timezone: tz, doses, other, asNeeded: prn.map(toMedication), residents };
  });

  app.post('/medication-administrations', {
    preHandler: authenticate,
    schema: {
      body: Type.Object({
        medicationId: Uuid,
        scheduledFor: Type.Optional(Type.String({ format: 'date-time' })),   // absent : dose au besoin
        outcome: literals(OUTCOMES),
        givenAt: Type.Optional(Type.String({ format: 'date-time' })),
        reason: Type.Optional(Nullable(Type.String({ maxLength: 500 }))),
        comment: Type.Optional(Nullable(Type.String({ maxLength: 1000 }))),
      }),
      response: { 201: AdministrationBody },
    },
  }, async (request, reply) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const b = request.body;
    const med = await db.selectFrom('medications as m')
      .innerJoin('residences as res', 'res.id', 'm.residence_id')
      .innerJoin('residents as r', 'r.id', 'm.resident_id')
      .select(['m.id', 'm.resident_id', 'm.as_needed', 'm.times', 'm.status', 'm.stopped_at', 'm.start_date', 'm.end_date',
        'res.timezone', 'r.status as resident_status'])
      .where('m.id', '=', b.medicationId).where('m.residence_id', '=', residenceId)
      .executeTakeFirst();
    if (!med) throw badRequest('invalid_medication', 'Médicament inconnu.');
    if (med.resident_status !== 'actif') throw badRequest('resident_departed', 'Ce résident a quitté la résidence.');
    const reason = optionalText(b.reason);
    const now = Date.now();
    const givenAt = b.givenAt ? new Date(b.givenAt) : new Date(now);
    if (givenAt.getTime() > now + 5 * 60_000) throw badRequest('invalid_given_at', 'L’heure de la prise est dans le futur.');

    let scheduledFor: Date | null = null;
    if (b.scheduledFor) {
      scheduledFor = new Date(b.scheduledFor);
      if (med.as_needed) throw badRequest('invalid_dose', 'Médicament au besoin : pas d’heure prévue.');
      // L'heure doit être l'une des heures de prise, un jour où le médicament est en cours
      const local = await db.selectNoFrom([
        sql<string>`to_char(${scheduledFor}::timestamptz AT TIME ZONE ${med.timezone}, 'HH24:MI')`.as('time'),
        sql<string>`(${scheduledFor}::timestamptz AT TIME ZONE ${med.timezone})::date::text`.as('date'),
      ]).executeTakeFirstOrThrow();
      const valid = med.times.includes(local.time) && local.date >= med.start_date
        && (!med.end_date || local.date <= med.end_date)
        && (med.status === 'active' || (med.stopped_at && med.stopped_at > scheduledFor))
        && scheduledFor.getTime() % 60_000 === 0;
      if (!valid) throw badRequest('invalid_dose', 'Cette dose n’est pas prévue pour ce médicament.');
      if (scheduledFor.getTime() - now > EARLY_LIMIT) throw badRequest('dose_too_early', 'Trop tôt pour inscrire cette dose.');
      if (b.outcome !== 'given' && !reason) throw badRequest('reason_required', 'Motif obligatoire pour une dose non donnée.');
    } else {
      if (!med.as_needed) throw badRequest('invalid_dose', 'Heure prévue obligatoire pour ce médicament.');
      if (med.status !== 'active') throw badRequest('medication_stopped', 'Ce médicament est cessé.');
      if (b.outcome !== 'given') throw badRequest('invalid_outcome', 'Une dose au besoin s’inscrit seulement quand elle est donnée.');
      if (!reason) throw badRequest('reason_required', 'Raison obligatoire pour une dose au besoin.');
    }

    const id = await transaction(db, async (trx) => {
      const row = await trx.insertInto('medication_administrations').values({
        residence_id: residenceId, medication_id: med.id, resident_id: med.resident_id,
        scheduled_for: scheduledFor, given_at: givenAt, outcome: b.outcome, reason,
        comment: optionalText(b.comment), recorded_by: request.user.sub,
      }).onConflict((oc) => oc.columns(['medication_id', 'scheduled_for'])
        .where('scheduled_for', 'is not', null).where('status', '=', 'active').doNothing())
        .returning('id').executeTakeFirst();
      if (!row) throw new HttpError(409, 'already_recorded', 'Cette dose est déjà inscrite.');
      await audit(trx, {
        action: 'create', entity: 'medication_administration', entityId: row.id, userId: request.user.sub,
        residenceId, details: { medication: med.id, outcome: b.outcome }, ip: request.ip,
      });
      return row.id;
    });
    const row = await administrationQuery(db, residenceId).where('a.id', '=', id).executeTakeFirstOrThrow();
    return reply.code(201).send(toAdministration(row));
  });

  app.post('/medication-administrations/:id/cancel', {
    preHandler: authenticate,
    schema: {
      params: IdParams,
      body: Type.Object({ reason: Text(500) }),
      response: { 200: AdministrationBody },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const reason = request.body.reason.trim();
    if (!reason) throw badRequest('reason_required', 'Motif obligatoire.');
    await transaction(db, async (trx) => {
      const current = await trx.selectFrom('medication_administrations').selectAll()
        .where('id', '=', request.params.id).where('residence_id', '=', residenceId)
        .forUpdate().executeTakeFirst();
      if (!current) throw notFound('Inscription introuvable.');
      if (current.status !== 'active') throw badRequest('already_cancelled', 'Cette inscription est déjà annulée.');
      const own = current.recorded_by === request.user.sub
        && Date.now() - current.recorded_at.getTime() < CANCEL_WINDOW;
      if (!own && !isSupervisor(request.user.role)) {
        throw forbidden('Seule la personne qui a inscrit la dose (dans les 24 h), l’infirmière ou la responsable peut l’annuler.');
      }
      await trx.updateTable('medication_administrations')
        .set({ status: 'cancelled', cancel_reason: reason, cancelled_by: request.user.sub, cancelled_at: new Date() })
        .where('id', '=', current.id).execute();
      await audit(trx, {
        action: 'cancel', entity: 'medication_administration', entityId: current.id, userId: request.user.sub,
        residenceId, ip: request.ip,
      });
    });
    const row = await administrationQuery(db, residenceId).where('a.id', '=', request.params.id).executeTakeFirstOrThrow();
    return toAdministration(row);
  });

  app.get('/residents/:id/medication-administrations', {
    preHandler: authenticate,
    schema: {
      params: IdParams,
      querystring: Type.Object({
        from: Type.String({ format: 'date-time' }),
        to: Type.String({ format: 'date-time' }),
      }),
      response: { 200: Type.Array(Type.Intersect([AdministrationBody, Type.Object({ medication: MedicationBody })])) },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const resident = await loadResidentRef(db, residenceId, request.params.id);
    const from = new Date(request.query.from);
    const to = new Date(request.query.to);
    if (to <= from || to.getTime() - from.getTime() > 93 * 24 * HOUR) {
      throw badRequest('invalid_range', 'Période invalide (au plus 3 mois).');
    }
    const rows = await administrationQuery(db, residenceId)
      .where('a.resident_id', '=', resident.id)
      .where('a.given_at', '>=', from).where('a.given_at', '<', to)
      .orderBy('a.given_at', 'desc').execute();
    const ids = [...new Set(rows.map((r) => r.medication_id))];
    const meds = ids.length ? await medicationQuery(db, residenceId).where('m.id', 'in', ids).execute() : [];
    const byId = new Map(meds.map((m) => [m.id, toMedication(m)]));
    return rows.map((r) => ({ ...toAdministration(r), medication: byId.get(r.medication_id)! }));
  });
};

export default medicationRoutes;
