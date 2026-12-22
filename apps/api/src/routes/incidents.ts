// Registre des incidents et accidents (migration 0015).
//
//   GET  /incidents?year=&status=&residentId=&type=   registre de l'année
//   GET  /incidents/summary?year=                     chiffres par mois, type, gravité (infirmière, responsable)
//   GET  /incidents/export?year=                      registre de l'année en CSV (infirmière, responsable), audité
//   GET  /incidents/:id                               déclaration, analyse et historique
//   POST /incidents                                   déclarer
//   PATCH /incidents/:id                              compléter ou corriger ; analyse (infirmière, responsable)
//   POST /incidents/:id/close                         fermer (infirmière, responsable)
//   POST /incidents/:id/reopen                        rouvrir : { reason }
//   POST /incidents/:id/cancel                        déclaration faite par erreur : { reason }
//
// Règles :
//   * Tout membre de l'équipe déclare. Un préposé voit ses propres
//     déclarations ; l'infirmière et la responsable voient tout le registre.
//   * Gravité : échelle de A à I (inspirée du formulaire AH-223). A et B :
//     incident (le résident n'a pas été touché) ; C à I : accident.
//   * Numéro par résidence et par année de l'événement (2026-001…).
//   * La personne qui a déclaré peut compléter sa déclaration tant que
//     l'analyse n'a pas commencé ; l'infirmière et la responsable, jusqu'à
//     la fermeture. Chaque modification garde l'état précédent.
//   * Fermer exige l'analyse (causes) et les mesures de prévention ; pour un
//     accident qui touche un résident, la divulgation à la famille ou au
//     représentant (date) aussi.
//   * Rien n'est supprimé : une déclaration erronée s'annule avec un motif.
//   * Une déclaration avertit l'infirmière et la responsable (notification
//     push, sans nom de résident ni contenu).
import { Type, type FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { sql, type Selectable } from 'kysely';
import { authenticate, isSupervisor, requireRole, residenceOf, SUPERVISOR_ROLES } from '../auth.js';
import type { Incidents } from '../db/types.js';
import { audit } from '../lib/audit.js';
import { badRequest, forbidden, HttpError, notFound } from '../lib/errors.js';
import { pushIn } from '../lib/locale.js';
import type { Db } from '../lib/note-view.js';
import { loadResidentRef, personOf, ResidentRef } from '../lib/resident-ref.js';
import { IdParams, Nullable, optionalText, Person, Text, Uuid } from '../lib/schemas.js';
import { transaction } from '../lib/rls.js';

export const INCIDENT_TYPES = ['fall', 'medication', 'behaviour', 'wandering', 'injury', 'choking', 'equipment', 'care', 'other'] as const;
export const SEVERITIES = ['A', 'B', 'C', 'D', 'E1', 'E2', 'F', 'G', 'H', 'I'] as const;
const SERIOUS = ['F', 'G', 'H', 'I'];                       // avis « accident grave »
export const isAccident = (severity: string) => !['A', 'B'].includes(severity);
const OPEN = ['declared', 'reviewing'] as const;
const literals = <T extends readonly string[]>(values: T) => Type.Union(values.map((v) => Type.Literal(v)));

const Timestamp = Type.String({ format: 'date-time' });

const declaration = {
  residentId: Nullable(Uuid),
  occurredAt: Timestamp,
  location: Nullable(Type.String({ maxLength: 200 })),
  type: literals(INCIDENT_TYPES),
  severity: literals(SEVERITIES),
  description: Text(5000),
  immediateActions: Nullable(Type.String({ maxLength: 3000 })),
  consequences: Nullable(Type.String({ maxLength: 3000 })),
  witnesses: Nullable(Type.String({ maxLength: 500 })),
  familyNotifiedAt: Nullable(Timestamp),
  familyNotifiedWhom: Nullable(Type.String({ maxLength: 200 })),
  physicianNotifiedAt: Nullable(Timestamp),
  medicationAdministrationId: Nullable(Uuid),
};
const review = {
  analysis: Nullable(Type.String({ maxLength: 5000 })),
  preventiveMeasures: Nullable(Type.String({ maxLength: 5000 })),
};

const IncidentBody = Type.Object({
  id: Type.String(),
  reference: Type.String(),                 // 2026-007
  year: Type.Integer(),
  number: Type.Integer(),
  kind: Type.String(),                      // incident | accident
  resident: Nullable(ResidentRef),
  occurredAt: Type.String(),
  location: Nullable(Type.String()),
  type: Type.String(),
  severity: Type.String(),
  description: Type.String(),
  immediateActions: Nullable(Type.String()),
  consequences: Nullable(Type.String()),
  witnesses: Nullable(Type.String()),
  familyNotifiedAt: Nullable(Type.String()),
  familyNotifiedWhom: Nullable(Type.String()),
  physicianNotifiedAt: Nullable(Type.String()),
  medicationAdministrationId: Nullable(Type.String()),
  declaredBy: Person,
  declaredAt: Type.String(),
  status: Type.String(),                    // declared | reviewing | closed | cancelled
  analysis: Nullable(Type.String()),
  preventiveMeasures: Nullable(Type.String()),
  reviewedBy: Nullable(Person),
  closedBy: Nullable(Person),
  closedAt: Nullable(Type.String()),
  cancelReason: Nullable(Type.String()),
  cancelledBy: Nullable(Person),
  cancelledAt: Nullable(Type.String()),
  version: Type.Integer(),
  updatedAt: Type.String(),
  // Ce que la personne connectée peut faire
  canEdit: Type.Boolean(),
  canReview: Type.Boolean(),
});

export const reference = (year: number, number: number) => `${year}-${String(number).padStart(3, '0')}`;

export function incidentQuery(db: Db, residenceId: string) {
  return db.selectFrom('incidents as i')
    .innerJoin('users as d', 'd.id', 'i.declared_by')
    .leftJoin('residents as r', 'r.id', 'i.resident_id')
    .leftJoin('users as rv', 'rv.id', 'i.reviewed_by')
    .leftJoin('users as cl', 'cl.id', 'i.closed_by')
    .leftJoin('users as cx', 'cx.id', 'i.cancelled_by')
    .selectAll('i')
    .select([
      'd.first_name as d_first', 'd.last_name as d_last',
      'r.first_name as r_first', 'r.last_name as r_last', 'r.room as r_room',
      'rv.first_name as rv_first', 'rv.last_name as rv_last',
      'cl.first_name as cl_first', 'cl.last_name as cl_last',
      'cx.first_name as cx_first', 'cx.last_name as cx_last',
    ])
    .where('i.residence_id', '=', residenceId);
}

type IncidentRow = Awaited<ReturnType<ReturnType<typeof incidentQuery>['executeTakeFirstOrThrow']>>;
const iso = (d: Date | null) => d?.toISOString() ?? null;

// Droits de la personne connectée sur une déclaration
function rightsOn(row: Pick<IncidentRow, 'status' | 'declared_by'>, user: { sub: string; role: string }) {
  const supervisor = isSupervisor(user.role as never);
  const open = (OPEN as readonly string[]).includes(row.status);
  return {
    canEdit: open && (supervisor || (row.declared_by === user.sub && row.status === 'declared')),
    canReview: supervisor && row.status !== 'cancelled',
  };
}

export function toIncident(i: IncidentRow, user?: { sub: string; role: string }) {
  return {
    id: i.id, reference: reference(i.year, i.number), year: i.year, number: i.number,
    kind: isAccident(i.severity) ? 'accident' : 'incident',
    resident: i.resident_id ? { id: i.resident_id, firstName: i.r_first!, lastName: i.r_last!, room: i.r_room } : null,
    occurredAt: i.occurred_at.toISOString(), location: i.location, type: i.type, severity: i.severity,
    description: i.description, immediateActions: i.immediate_actions, consequences: i.consequences,
    witnesses: i.witnesses, familyNotifiedAt: iso(i.family_notified_at), familyNotifiedWhom: i.family_notified_whom,
    physicianNotifiedAt: iso(i.physician_notified_at), medicationAdministrationId: i.medication_administration_id,
    declaredBy: { id: i.declared_by, firstName: i.d_first, lastName: i.d_last }, declaredAt: i.declared_at.toISOString(),
    status: i.status, analysis: i.analysis, preventiveMeasures: i.preventive_measures,
    reviewedBy: personOf(i.reviewed_by, i.rv_first, i.rv_last),
    closedBy: personOf(i.closed_by, i.cl_first, i.cl_last), closedAt: iso(i.closed_at),
    cancelReason: i.cancel_reason, cancelledBy: personOf(i.cancelled_by, i.cx_first, i.cx_last), cancelledAt: iso(i.cancelled_at),
    version: i.version, updatedAt: i.updated_at.toISOString(),
    ...(user ? rightsOn(i, user) : { canEdit: false, canReview: false }),
  };
}

// Contenu d'une déclaration (versions)
const snapshot = (i: Selectable<Incidents>) => ({
  residentId: i.resident_id, occurredAt: i.occurred_at.toISOString(), location: i.location, type: i.type,
  severity: i.severity, description: i.description, immediateActions: i.immediate_actions,
  consequences: i.consequences, witnesses: i.witnesses, familyNotifiedAt: iso(i.family_notified_at),
  familyNotifiedWhom: i.family_notified_whom, physicianNotifiedAt: iso(i.physician_notified_at),
  medicationAdministrationId: i.medication_administration_id, status: i.status, analysis: i.analysis,
  preventiveMeasures: i.preventive_measures,
});

function notFuture(value: string | null | undefined, code: string, message: string) {
  if (value && new Date(value).getTime() > Date.now() + 5 * 60_000) throw badRequest(code, message);
}

// CSV : séparateur « ; » (Excel en français), guillemets doublés, BOM UTF-8
const csvCell = (value: unknown) => {
  const text = value === null || value === undefined ? '' : String(value);
  // Une cellule qui commence par = + - @ serait lue comme une formule par un tableur
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

const incidentRoutes: FastifyPluginAsyncTypebox = async (app) => {

  async function loadVisible(db: Db, request: { user: { sub: string; role: string } }, residenceId: string, id: string) {
    const row = await incidentQuery(db, residenceId).where('i.id', '=', id).executeTakeFirst();
    // Un préposé ne voit que ses déclarations : les autres n'existent pas pour lui
    if (!row || (!isSupervisor(request.user.role as never) && row.declared_by !== request.user.sub)) {
      throw notFound('Déclaration introuvable.');
    }
    return row;
  }

  async function checkLinks(db: Db, residenceId: string, residentId: string | null | undefined, administrationId: string | null | undefined) {
    if (residentId) await loadResidentRef(db, residenceId, residentId, true);
    if (administrationId) {
      const adm = await db.selectFrom('medication_administrations').select(['id', 'resident_id'])
        .where('id', '=', administrationId).where('residence_id', '=', residenceId).executeTakeFirst();
      if (!adm) throw badRequest('invalid_administration', 'Dose de médicament inconnue.');
      if (residentId && adm.resident_id !== residentId) {
        throw badRequest('invalid_administration', 'Cette dose concerne un autre résident.');
      }
    }
  }

  app.get('/incidents', {
    preHandler: authenticate,
    schema: {
      querystring: Type.Object({
        year: Type.Optional(Type.Integer({ minimum: 2000, maximum: 2100 })),
        status: Type.Union([Type.Literal('open'), Type.Literal('closed'), Type.Literal('cancelled'), Type.Literal('all')], { default: 'all' }),
        residentId: Type.Optional(Uuid),
        type: Type.Optional(literals(INCIDENT_TYPES)),
      }),
      response: { 200: Type.Array(IncidentBody) },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const q = request.query;
    let query = incidentQuery(db, residenceId);
    // Sans année : les 12 derniers mois et tout ce qui reste ouvert
    if (q.year) query = query.where('i.year', '=', q.year);
    else if (!q.residentId) {
      query = query.where((eb) => eb.or([
        eb('i.occurred_at', '>=', sql<Date>`now() - interval '12 months'`), eb('i.status', 'in', [...OPEN]),
      ]));
    }
    if (q.status === 'open') query = query.where('i.status', 'in', [...OPEN]);
    if (q.status === 'closed' || q.status === 'cancelled') query = query.where('i.status', '=', q.status);
    if (q.residentId) query = query.where('i.resident_id', '=', q.residentId);
    if (q.type) query = query.where('i.type', '=', q.type);
    if (!isSupervisor(request.user.role)) query = query.where('i.declared_by', '=', request.user.sub);
    const rows = await query.orderBy('i.occurred_at', 'desc').orderBy('i.id').limit(1000).execute();
    return rows.map((r) => toIncident(r, request.user));
  });

  app.get('/incidents/summary', {
    preHandler: requireRole(...SUPERVISOR_ROLES),
    schema: {
      querystring: Type.Object({ year: Type.Integer({ minimum: 2000, maximum: 2100 }) }),
      response: {
        200: Type.Object({
          year: Type.Integer(),
          total: Type.Integer(),
          incidents: Type.Integer(),
          accidents: Type.Integer(),
          open: Type.Integer(),
          byMonth: Type.Array(Type.Integer()),                       // 12 valeurs
          byType: Type.Record(Type.String(), Type.Integer()),
          bySeverity: Type.Record(Type.String(), Type.Integer()),
          falls: Type.Integer(),
        }),
      },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const year = request.query.year;
    const rows = await db.selectFrom('incidents as i')
      .innerJoin('residences as res', 'res.id', 'i.residence_id')
      .select(['i.type', 'i.severity', 'i.status',
        sql<number>`extract(month from i.occurred_at AT TIME ZONE res.timezone)::int`.as('month')])
      .where('i.residence_id', '=', residenceId).where('i.year', '=', year).where('i.status', '<>', 'cancelled')
      .execute();
    const byMonth = Array.from({ length: 12 }, () => 0);
    const byType: Record<string, number> = Object.fromEntries(INCIDENT_TYPES.map((t) => [t, 0]));
    const bySeverity: Record<string, number> = Object.fromEntries(SEVERITIES.map((s) => [s, 0]));
    for (const r of rows) {
      byMonth[r.month - 1]! += 1;
      byType[r.type] = (byType[r.type] ?? 0) + 1;
      bySeverity[r.severity] = (bySeverity[r.severity] ?? 0) + 1;
    }
    const accidents = rows.filter((r) => isAccident(r.severity)).length;
    return {
      year, total: rows.length, incidents: rows.length - accidents, accidents,
      open: rows.filter((r) => (OPEN as readonly string[]).includes(r.status)).length,
      byMonth, byType, bySeverity, falls: byType.fall ?? 0,
    };
  });

  app.get('/incidents/export', {
    preHandler: requireRole(...SUPERVISOR_ROLES),
    schema: { querystring: Type.Object({ year: Type.Integer({ minimum: 2000, maximum: 2100 }) }) },
  }, async (request, reply) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const year = request.query.year;
    const rows = await incidentQuery(db, residenceId).where('i.year', '=', year)
      .orderBy('i.number').execute();
    const tz = (await db.selectFrom('residences').select('timezone').where('id', '=', residenceId).executeTakeFirstOrThrow()).timezone;
    const local = (d: Date | null) => d ? d.toLocaleString('sv-SE', { timeZone: tz }).slice(0, 16) : '';
    const name = (first: string | null, last: string | null) => first ? `${first} ${last}` : '';
    const header = ['Numéro', 'Date et heure', 'Type', 'Gravité', 'Incident/accident', 'Résident', 'Chambre', 'Lieu',
      'Description', 'Mesures immédiates', 'Conséquences', 'Témoins', 'Famille avisée le', 'Personne avisée',
      'Médecin avisé le', 'Déclaré par', 'Déclaré le', 'État', 'Analyse', 'Mesures de prévention', 'Fermé par',
      'Fermé le', 'Motif d’annulation'];
    const lines = rows.map((i) => [
      reference(i.year, i.number), local(i.occurred_at), i.type, i.severity, isAccident(i.severity) ? 'accident' : 'incident',
      name(i.r_first, i.r_last), i.r_room, i.location, i.description, i.immediate_actions, i.consequences, i.witnesses,
      local(i.family_notified_at), i.family_notified_whom, local(i.physician_notified_at), name(i.d_first, i.d_last),
      local(i.declared_at), i.status, i.analysis, i.preventive_measures, name(i.cl_first, i.cl_last), local(i.closed_at),
      i.cancel_reason,
    ].map(csvCell).join(';'));
    await audit(db, {
      action: 'export', entity: 'incident_register', userId: request.user.sub, residenceId,
      details: { year, count: rows.length }, ip: request.ip,
    });
    return reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="registre-incidents-accidents-${year}.csv"`)
      .header('cache-control', 'private, no-store')
      .send(`﻿${[header.map(csvCell).join(';'), ...lines].join('\r\n')}\r\n`);
  });

  app.get('/incidents/:id', {
    preHandler: authenticate,
    schema: {
      params: IdParams,
      response: {
        200: Type.Intersect([IncidentBody, Type.Object({
          versions: Type.Array(Type.Object({
            version: Type.Integer(), editedAt: Type.String(), editedBy: Person,
            previous: Type.Record(Type.String(), Type.Unknown()),
          })),
        })]),
      },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const row = await loadVisible(db, request, residenceId, request.params.id);
    const versions = await db.selectFrom('incident_versions as v')
      .innerJoin('users as u', 'u.id', 'v.edited_by')
      .select(['v.version', 'v.edited_at', 'v.previous', 'u.id', 'u.first_name', 'u.last_name'])
      .where('v.incident_id', '=', row.id).orderBy('v.edited_at', 'desc').execute();
    await audit(db, {
      action: 'view', entity: 'incident', entityId: row.id, userId: request.user.sub, residenceId, ip: request.ip,
    });
    return {
      ...toIncident(row, request.user),
      versions: versions.map((v) => ({
        version: v.version, editedAt: v.edited_at.toISOString(),
        editedBy: { id: v.id, firstName: v.first_name, lastName: v.last_name },
        previous: v.previous as Record<string, unknown>,
      })),
    };
  });

  app.post('/incidents', {
    preHandler: authenticate,
    schema: {
      body: Type.Object({
        ...declaration,
        residentId: Type.Optional(declaration.residentId),
        location: Type.Optional(declaration.location),
        immediateActions: Type.Optional(declaration.immediateActions),
        consequences: Type.Optional(declaration.consequences),
        witnesses: Type.Optional(declaration.witnesses),
        familyNotifiedAt: Type.Optional(declaration.familyNotifiedAt),
        familyNotifiedWhom: Type.Optional(declaration.familyNotifiedWhom),
        physicianNotifiedAt: Type.Optional(declaration.physicianNotifiedAt),
        medicationAdministrationId: Type.Optional(declaration.medicationAdministrationId),
      }),
      response: { 201: IncidentBody },
    },
  }, async (request, reply) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const b = request.body;
    const description = b.description.trim();
    if (!description) throw badRequest('invalid_description', 'Description obligatoire.');
    notFuture(b.occurredAt, 'invalid_occurred_at', 'L’événement ne peut pas être dans le futur.');
    notFuture(b.familyNotifiedAt, 'invalid_notified_at', 'La date d’avis est dans le futur.');
    notFuture(b.physicianNotifiedAt, 'invalid_notified_at', 'La date d’avis est dans le futur.');
    await checkLinks(db, residenceId, b.residentId, b.medicationAdministrationId);

    const id = await transaction(db, async (trx) => {
      // Numérotation par résidence et par année : une déclaration à la fois
      await sql`SELECT pg_advisory_xact_lock(hashtext(${`incidents:${residenceId}`}))`.execute(trx);
      const { year } = await trx.selectFrom('residences')
        .select(sql<number>`extract(year from ${new Date(b.occurredAt)}::timestamptz AT TIME ZONE timezone)::int`.as('year'))
        .where('id', '=', residenceId).executeTakeFirstOrThrow();
      const last = await trx.selectFrom('incidents').select((eb) => eb.fn.max('number').as('n'))
        .where('residence_id', '=', residenceId).where('year', '=', year).executeTakeFirst();
      const row = await trx.insertInto('incidents').values({
        residence_id: residenceId, year, number: Number(last?.n ?? 0) + 1,
        resident_id: b.residentId ?? null, occurred_at: new Date(b.occurredAt), location: optionalText(b.location),
        type: b.type, severity: b.severity, description, immediate_actions: optionalText(b.immediateActions),
        consequences: optionalText(b.consequences), witnesses: optionalText(b.witnesses),
        family_notified_at: b.familyNotifiedAt ? new Date(b.familyNotifiedAt) : null,
        family_notified_whom: optionalText(b.familyNotifiedWhom),
        physician_notified_at: b.physicianNotifiedAt ? new Date(b.physicianNotifiedAt) : null,
        medication_administration_id: b.medicationAdministrationId ?? null,
        declared_by: request.user.sub,
      }).returning(['id', 'year', 'number']).executeTakeFirstOrThrow();
      await audit(trx, {
        action: 'create', entity: 'incident', entityId: row.id, userId: request.user.sub, residenceId,
        details: { type: b.type, severity: b.severity }, ip: request.ip,
      });
      return row.id;
    });
    const row = await incidentQuery(db, residenceId).where('i.id', '=', id).executeTakeFirstOrThrow();

    // Avis à l'infirmière et à la responsable (pas à la personne qui déclare)
    const supervisors = await db.selectFrom('users').select('id')
      .where('residence_id', '=', residenceId).where('is_active', '=', true).where('role', 'in', SUPERVISOR_ROLES)
      .where('id', '<>', request.user.sub).execute();
    const ref = reference(row.year, row.number);
    app.notifier.notify(supervisors.map((s) => s.id), 'incidents', {
      text: pushIn((t) => (SERIOUS.includes(row.severity) ? t.incidentSerious(ref) : t.incident(ref))),
      url: `/incidents/${row.id}`, tag: `incident-${row.id}`,
    });
    return reply.code(201).send(toIncident(row, request.user));
  });

  app.patch('/incidents/:id', {
    preHandler: authenticate,
    schema: {
      params: IdParams,
      body: Type.Partial(Type.Object({ ...declaration, ...review, version: Type.Integer({ minimum: 1 }) }), { minProperties: 2 }),
      response: { 200: IncidentBody },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const b = request.body;
    if (b.version === undefined) throw badRequest('version_required', 'Version de la déclaration obligatoire.');
    const supervisor = isSupervisor(request.user.role);
    if (!supervisor && (b.analysis !== undefined || b.preventiveMeasures !== undefined)) {
      throw forbidden('L’analyse revient à l’infirmière ou à la responsable.');
    }
    notFuture(b.occurredAt, 'invalid_occurred_at', 'L’événement ne peut pas être dans le futur.');
    notFuture(b.familyNotifiedAt, 'invalid_notified_at', 'La date d’avis est dans le futur.');
    notFuture(b.physicianNotifiedAt, 'invalid_notified_at', 'La date d’avis est dans le futur.');
    const current = await loadVisible(db, request, residenceId, request.params.id);
    if (!rightsOn(current, request.user).canEdit) {
      throw current.status === 'closed' || current.status === 'cancelled'
        ? badRequest('incident_closed', 'Cette déclaration est fermée ou annulée.')
        : forbidden('L’analyse a commencé : seules l’infirmière et la responsable peuvent modifier la déclaration.');
    }
    const residentId = b.residentId !== undefined ? b.residentId : current.resident_id;
    const administrationId = b.medicationAdministrationId !== undefined ? b.medicationAdministrationId : current.medication_administration_id;
    await checkLinks(db, residenceId, residentId, administrationId);
    if (b.description !== undefined && !b.description.trim()) throw badRequest('invalid_description', 'Description obligatoire.');

    const date = (v: string | null | undefined) => (v ? new Date(v) : null);
    const changes = {
      ...(b.residentId !== undefined ? { resident_id: b.residentId } : {}),
      ...(b.occurredAt !== undefined ? { occurred_at: new Date(b.occurredAt) } : {}),
      ...(b.location !== undefined ? { location: optionalText(b.location) } : {}),
      ...(b.type !== undefined ? { type: b.type } : {}),
      ...(b.severity !== undefined ? { severity: b.severity } : {}),
      ...(b.description !== undefined ? { description: b.description.trim() } : {}),
      ...(b.immediateActions !== undefined ? { immediate_actions: optionalText(b.immediateActions) } : {}),
      ...(b.consequences !== undefined ? { consequences: optionalText(b.consequences) } : {}),
      ...(b.witnesses !== undefined ? { witnesses: optionalText(b.witnesses) } : {}),
      ...(b.familyNotifiedAt !== undefined ? { family_notified_at: date(b.familyNotifiedAt) } : {}),
      ...(b.familyNotifiedWhom !== undefined ? { family_notified_whom: optionalText(b.familyNotifiedWhom) } : {}),
      ...(b.physicianNotifiedAt !== undefined ? { physician_notified_at: date(b.physicianNotifiedAt) } : {}),
      ...(b.medicationAdministrationId !== undefined ? { medication_administration_id: b.medicationAdministrationId } : {}),
      ...(b.analysis !== undefined ? { analysis: optionalText(b.analysis) } : {}),
      ...(b.preventiveMeasures !== undefined ? { preventive_measures: optionalText(b.preventiveMeasures) } : {}),
    };
    // Une infirmière ou une responsable qui modifie : l'analyse commence
    const reviewing = supervisor ? { status: 'reviewing' as const, reviewed_by: request.user.sub } : {};

    await transaction(db, async (trx) => {
      const row = await trx.selectFrom('incidents').selectAll().where('id', '=', current.id).forUpdate().executeTakeFirstOrThrow();
      if (row.version !== b.version) {
        throw new HttpError(409, 'incident_conflict',
          'La déclaration a été modifiée entre-temps : rechargez-la avant d’enregistrer.');
      }
      if (!rightsOn(row, request.user).canEdit) throw badRequest('incident_closed', 'Cette déclaration est fermée ou annulée.');
      await trx.insertInto('incident_versions').values({
        residence_id: residenceId, incident_id: row.id, version: row.version, previous: snapshot(row), edited_by: request.user.sub,
      }).execute();
      await trx.updateTable('incidents').set({ ...changes, ...reviewing, version: row.version + 1 })
        .where('id', '=', row.id).execute();
      await audit(trx, {
        action: 'update', entity: 'incident', entityId: row.id, userId: request.user.sub, residenceId,
        details: { fields: Object.keys(b).filter((k) => k !== 'version') }, ip: request.ip,
      });
    });
    return toIncident(await incidentQuery(db, residenceId).where('i.id', '=', current.id).executeTakeFirstOrThrow(), request.user);
  });

  // Changement d'état (fermer, rouvrir, annuler) avec une version gardée
  async function transition(db: Db, 
    request: { user: { sub: string; role: string }; ip: string },
    residenceId: string, id: string, action: string,
    apply: (row: Selectable<Incidents>) => Partial<Selectable<Incidents>>,
    details?: Record<string, string>,
  ) {
    await transaction(db, async (trx) => {
      const row = await trx.selectFrom('incidents').selectAll()
        .where('id', '=', id).where('residence_id', '=', residenceId).forUpdate().executeTakeFirst();
      if (!row) throw notFound('Déclaration introuvable.');
      const changes = apply(row);
      await trx.insertInto('incident_versions').values({
        residence_id: residenceId, incident_id: row.id, version: row.version, previous: snapshot(row), edited_by: request.user.sub,
      }).execute();
      await trx.updateTable('incidents').set({ ...changes, version: row.version + 1 }).where('id', '=', row.id).execute();
      await audit(trx, {
        action, entity: 'incident', entityId: row.id, userId: request.user.sub, residenceId,
        ...(details ? { details } : {}), ip: request.ip,
      });
    });
    return toIncident(await incidentQuery(db, residenceId).where('i.id', '=', id).executeTakeFirstOrThrow(), request.user);
  }

  app.post('/incidents/:id/close', {
    preHandler: requireRole(...SUPERVISOR_ROLES),
    schema: { params: IdParams, response: { 200: IncidentBody } },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    return transition(db, request, residenceId, request.params.id, 'close', (row) => {
      if (!(OPEN as readonly string[]).includes(row.status)) throw badRequest('incident_closed', 'Cette déclaration est déjà fermée ou annulée.');
      if (!row.analysis || !row.preventive_measures) {
        throw badRequest('analysis_required', 'L’analyse et les mesures de prévention sont obligatoires pour fermer.');
      }
      if (isAccident(row.severity) && row.resident_id && !row.family_notified_at) {
        throw badRequest('disclosure_required', 'Accident : indiquer quand la famille ou le représentant a été avisé.');
      }
      return { status: 'closed', closed_at: new Date(), closed_by: request.user.sub };
    });
  });

  app.post('/incidents/:id/reopen', {
    preHandler: requireRole(...SUPERVISOR_ROLES),
    schema: { params: IdParams, body: Type.Object({ reason: Text(500) }), response: { 200: IncidentBody } },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const reason = request.body.reason.trim();
    if (!reason) throw badRequest('reason_required', 'Motif obligatoire.');
    return transition(db, request, residenceId, request.params.id, 'reopen', (row) => {
      if (row.status !== 'closed') throw badRequest('incident_not_closed', 'Seule une déclaration fermée se rouvre.');
      return { status: 'reviewing', closed_at: null, closed_by: null, reviewed_by: request.user.sub };
    }, { reason });
  });

  app.post('/incidents/:id/cancel', {
    preHandler: authenticate,
    schema: { params: IdParams, body: Type.Object({ reason: Text(500) }), response: { 200: IncidentBody } },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const reason = request.body.reason.trim();
    if (!reason) throw badRequest('reason_required', 'Motif obligatoire.');
    const current = await loadVisible(db, request, residenceId, request.params.id);
    if (!rightsOn(current, request.user).canEdit) {
      throw current.status === 'closed' || current.status === 'cancelled'
        ? badRequest('incident_closed', 'Cette déclaration est fermée ou annulée.')
        : forbidden('L’analyse a commencé : seules l’infirmière et la responsable peuvent annuler la déclaration.');
    }
    return transition(db, request, residenceId, current.id, 'cancel', (row) => {
      if (!(OPEN as readonly string[]).includes(row.status)) throw badRequest('incident_closed', 'Cette déclaration est fermée ou annulée.');
      return { status: 'cancelled', cancel_reason: reason, cancelled_at: new Date(), cancelled_by: request.user.sub };
    });
  });
};

export default incidentRoutes;
