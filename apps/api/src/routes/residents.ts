// Résidents de la résidence de l'utilisateur connecté.
//
// Règles :
//   * Liste et fiche : tous les rôles. Les notes réservées
//     (restricted_notes) ne sont lues et écrites que par une infirmière
//     ou une responsable.
//   * Créer ou modifier un résident : infirmière ou responsable.
//   * Aucune suppression : un départ = statut « parti » + date de départ ;
//     ses suivis encore ouverts sont alors fermés (« Départ du résident. »).
//   * Consultation de la fiche, création et modification sont auditées.
//   * Export complet d'un dossier (Loi 25, droit d'accès) : responsable
//     seulement, audité. GET /residents/:id/export
import { Type, type FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { sql, type Selectable, type Updateable } from 'kysely';
import { authenticate, isSupervisor, requireRole, residenceOf, SUPERVISOR_ROLES } from '../auth.js';
import { followUpQuery, orderFollowUps, toFollowUp } from '../lib/follow-up-view.js';
import { noteQuery, toNote } from '../lib/note-view.js';
import type { Residents } from '../db/types.js';
import { audit } from '../lib/audit.js';
import { badRequest, notFound } from '../lib/errors.js';
import { DateOnly, IdParams, Nullable, optionalText, Text } from '../lib/schemas.js';
import { transaction } from '../lib/rls.js';
import type { Db } from '../db/index.js';
import { documentQuery, toDocument } from './documents.js';
import { profileFields } from './health-records.js';
import { incidentQuery, toIncident } from './incidents.js';
import { administrationQuery, medicationQuery, toAdministration, toMedication } from './medications.js';

const Status = Type.Union([Type.Literal('actif'), Type.Literal('parti')]);
export const DEPARTURE_CLOSING_NOTE = 'Départ du résident.';

const ResidentSummary = Type.Object({
  id: Type.String(),
  firstName: Type.String(),
  lastName: Type.String(),
  room: Nullable(Type.String()),
  status: Type.String(),
  specialInstructions: Nullable(Type.String()),   // consignes visibles par toute l'équipe
});

const ResidentDetail = Type.Intersect([ResidentSummary, Type.Object({
  birthDate: Nullable(Type.String()),
  emergencyContact: Nullable(Type.String()),
  admittedAt: Nullable(Type.String()),
  leftAt: Nullable(Type.String()),
  restrictedNotes: Type.Optional(Nullable(Type.String())),   // absent si le rôle n'y a pas droit
  createdAt: Type.String(),
  updatedAt: Type.String(),
})]);

// Champs modifiables (création : prénom et nom obligatoires)
const editable = {
  room: Type.Optional(Nullable(Type.String({ maxLength: 20 }))),
  birthDate: Type.Optional(Nullable(DateOnly)),
  emergencyContact: Type.Optional(Nullable(Type.String({ maxLength: 500 }))),
  specialInstructions: Type.Optional(Nullable(Type.String({ maxLength: 2000 }))),
  restrictedNotes: Type.Optional(Nullable(Type.String({ maxLength: 5000 }))),
  admittedAt: Type.Optional(Nullable(DateOnly)),
};

type ResidentRow = Selectable<Residents>;

function toResident(row: Pick<ResidentRow, 'id' | 'first_name' | 'last_name' | 'room' | 'status' | 'special_instructions'>) {
  return {
    id: row.id, firstName: row.first_name, lastName: row.last_name, room: row.room,
    status: row.status, specialInstructions: row.special_instructions,
  };
}

function toDetail(row: ResidentRow, withRestricted: boolean) {
  return {
    ...toResident(row),
    birthDate: row.birth_date,
    emergencyContact: row.emergency_contact,
    admittedAt: row.admitted_at,
    leftAt: row.left_at,
    ...(withRestricted ? { restrictedNotes: row.restricted_notes } : {}),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const requiredName = (value: string, field: string) => {
  const text = value.trim();
  if (!text) throw badRequest('invalid_name', `${field} obligatoire.`);
  return text;
};

const residentRoutes: FastifyPluginAsyncTypebox = async (app) => {

  async function loadResident(db: Db, residenceId: string, id: string): Promise<ResidentRow> {
    const row = await db.selectFrom('residents').selectAll()
      .where('id', '=', id).where('residence_id', '=', residenceId)
      .executeTakeFirst();
    if (!row) throw notFound('Résident introuvable.');
    return row;
  }

  // Liste par nom de famille ; recherche sur le nom ou la chambre, sans accents
  app.get('/residents', {
    preHandler: authenticate,
    schema: {
      querystring: Type.Object({
        status: Type.Union([Status, Type.Literal('all')], { default: 'actif' }),
        q: Type.Optional(Type.String({ minLength: 1, maxLength: 100 })),
      }),
      response: { 200: Type.Array(ResidentSummary) },
    },
  }, async (request) => {
    const { db } = request;
    let query = db.selectFrom('residents')
      .select(['id', 'first_name', 'last_name', 'room', 'status', 'special_instructions'])
      .where('residence_id', '=', residenceOf(request));
    if (request.query.status !== 'all') query = query.where('status', '=', request.query.status);
    if (request.query.q) {
      const pattern = `%${request.query.q.trim().replace(/[\\%_]/g, '\\$&')}%`;
      query = query.where(sql<boolean>`(unaccent(first_name || ' ' || last_name) ILIKE unaccent(${pattern})
                                        OR room ILIKE ${pattern})`);
    }
    // Tri français (ICU) : la base est en classement C, où « Bélanger » viendrait après « Tremblay »
    const rows = await query
      .orderBy(sql`last_name COLLATE "fr-CA-x-icu"`)
      .orderBy(sql`first_name COLLATE "fr-CA-x-icu"`)
      .execute();
    return rows.map(toResident);
  });

  app.get('/residents/:id', {
    preHandler: authenticate,
    schema: { params: IdParams, response: { 200: ResidentDetail } },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const row = await loadResident(db, residenceId, request.params.id);
    await audit(db, {
      action: 'view', entity: 'resident', entityId: row.id, userId: request.user.sub,
      residenceId, ip: request.ip,
    });
    return toDetail(row, isSupervisor(request.user.role));
  });

  app.post('/residents', {
    preHandler: requireRole(...SUPERVISOR_ROLES),
    schema: {
      body: Type.Object({ firstName: Text(100), lastName: Text(100), ...editable }),
      response: { 201: ResidentDetail },
    },
  }, async (request, reply) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const b = request.body;
    const row = await transaction(db, async (trx) => {
      const row = await trx.insertInto('residents').values({
        residence_id: residenceId,
        first_name: requiredName(b.firstName, 'Prénom'),
        last_name: requiredName(b.lastName, 'Nom'),
        room: optionalText(b.room),
        birth_date: b.birthDate ?? null,
        emergency_contact: optionalText(b.emergencyContact),
        special_instructions: optionalText(b.specialInstructions),
        restricted_notes: optionalText(b.restrictedNotes),
        admitted_at: b.admittedAt ?? null,
      }).returningAll().executeTakeFirstOrThrow();
      await audit(trx, {
        action: 'create', entity: 'resident', entityId: row.id, userId: request.user.sub,
        residenceId, ip: request.ip,
      });
      return row;
    });
    return reply.code(201).send(toDetail(row, true));
  });

  // Modification partielle. Départ : status « parti » + leftAt ; retour : status « actif »
  app.patch('/residents/:id', {
    preHandler: requireRole(...SUPERVISOR_ROLES),
    schema: {
      params: IdParams,
      body: Type.Object({
        firstName: Type.Optional(Text(100)),
        lastName: Type.Optional(Text(100)),
        status: Type.Optional(Status),
        leftAt: Type.Optional(Nullable(DateOnly)),
        ...editable,
      }, { minProperties: 1 }),
      response: { 200: ResidentDetail },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const b = request.body;
    const current = await loadResident(db, residenceId, request.params.id);

    const changes: Updateable<Residents> = {};
    if (b.firstName !== undefined) changes.first_name = requiredName(b.firstName, 'Prénom');
    if (b.lastName !== undefined) changes.last_name = requiredName(b.lastName, 'Nom');
    if (b.room !== undefined) changes.room = optionalText(b.room);
    if (b.birthDate !== undefined) changes.birth_date = b.birthDate;
    if (b.emergencyContact !== undefined) changes.emergency_contact = optionalText(b.emergencyContact);
    if (b.specialInstructions !== undefined) changes.special_instructions = optionalText(b.specialInstructions);
    if (b.restrictedNotes !== undefined) changes.restricted_notes = optionalText(b.restrictedNotes);
    if (b.admittedAt !== undefined) changes.admitted_at = b.admittedAt;

    const status = b.status ?? current.status;
    if (status === 'parti') {
      const leftAt = b.leftAt !== undefined ? b.leftAt : current.left_at;
      if (!leftAt) throw badRequest('left_at_required', 'Date de départ obligatoire pour un résident parti.');
      changes.status = 'parti';
      changes.left_at = leftAt;
    } else {
      changes.status = 'actif';
      changes.left_at = null;
    }
    const admittedAt = changes.admitted_at !== undefined ? changes.admitted_at : current.admitted_at;
    if (changes.left_at && admittedAt && changes.left_at < admittedAt) {
      throw badRequest('invalid_left_at', "La date de départ précède la date d'admission.");
    }

    const row = await transaction(db, async (trx) => {
      const row = await trx.updateTable('residents').set(changes)
        .where('id', '=', current.id).returningAll().executeTakeFirstOrThrow();
      await audit(trx, {
        action: 'update', entity: 'resident', entityId: current.id, userId: request.user.sub, residenceId,
        details: { fields: Object.keys(b) }, ip: request.ip,
      });
      // Départ : ses suivis encore ouverts n'ont plus d'objet, ils sont fermés
      if (current.status !== 'parti' && row.status === 'parti') {
        const closed = await trx.updateTable('follow_ups')
          .set({ closed_at: new Date(), closed_by: request.user.sub, closing_note: DEPARTURE_CLOSING_NOTE })
          .where('residence_id', '=', residenceId)
          .where('closed_at', 'is', null)
          .where('note_id', 'in', (eb) => eb.selectFrom('notes').select('id')
            .where('residence_id', '=', residenceId).where('resident_id', '=', current.id))
          .returning('id')
          .execute();
        for (const f of closed) {
          await audit(trx, {
            action: 'close', entity: 'follow_up', entityId: f.id, userId: request.user.sub, residenceId,
            details: { reason: 'resident_departure' }, ip: request.ip,
          });
        }
      }
      return row;
    });
    return toDetail(row, true);
  });

  // Export complet du dossier d'un résident, pour répondre à une demande
  // d'accès (Loi 25, art. 27) : fiche entière (champs réservés compris),
  // toutes les notes (annulées comprises) avec leurs corrections, les suivis,
  // et l'historique des consultations et modifications du dossier.
  app.get('/residents/:id/export', {
    preHandler: requireRole('responsable'),
    schema: { params: IdParams },
  }, async (request, reply) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const resident = await loadResident(db, residenceId, request.params.id);

    const notes = await noteQuery(db, residenceId, request.user.sub)
      .where('n.resident_id', '=', resident.id)
      .orderBy('n.occurred_at').orderBy('n.id')
      .execute();
    const noteIds = notes.map((n) => n.id);

    // Dossier de santé : profil et ses versions, médicaments, doses, documents
    // (description, pas le contenu des fichiers), incidents et accidents
    const [profile, profileVersions, medications, administrations, documents, incidents] = await Promise.all([
      db.selectFrom('health_profiles').selectAll()
        .where('residence_id', '=', residenceId).where('resident_id', '=', resident.id).executeTakeFirst(),
      db.selectFrom('health_profile_versions').select(['version', 'previous', 'edited_by', 'edited_at'])
        .where('residence_id', '=', residenceId).where('resident_id', '=', resident.id).orderBy('edited_at').execute(),
      medicationQuery(db, residenceId).where('m.resident_id', '=', resident.id).orderBy('m.start_date').orderBy('m.name').execute(),
      administrationQuery(db, residenceId).where('a.resident_id', '=', resident.id).orderBy('a.given_at').execute(),
      documentQuery(db, residenceId).where('d.resident_id', '=', resident.id).orderBy('d.uploaded_at').execute(),
      incidentQuery(db, residenceId).where('i.resident_id', '=', resident.id).orderBy('i.occurred_at').execute(),
    ]);
    const medicationIds = medications.map((m) => m.id);
    const incidentIds = incidents.map((i) => i.id);
    const [medicationVersions, incidentVersions] = await Promise.all([
      medicationIds.length === 0 ? [] : db.selectFrom('medication_versions')
        .select(['medication_id', 'previous', 'edited_by', 'edited_at'])
        .where('medication_id', 'in', medicationIds).orderBy('edited_at').execute(),
      incidentIds.length === 0 ? [] : db.selectFrom('incident_versions')
        .select(['incident_id', 'version', 'previous', 'edited_by', 'edited_at'])
        .where('incident_id', 'in', incidentIds).orderBy('edited_at').execute(),
    ]);
    const healthEntities = [
      ...medicationIds.map((id) => ['medication', id] as const),
      ...administrations.map((a) => ['medication_administration', a.id] as const),
      ...documents.map((d) => ['document', d.id] as const),
      ...incidentIds.map((id) => ['incident', id] as const),
    ];

    const [versions, followUps, accessLog] = await Promise.all([
      noteIds.length === 0 ? [] : db.selectFrom('note_versions as v')
        .innerJoin('users as e', 'e.id', 'v.edited_by')
        .select(['v.note_id', 'v.edited_at', 'v.previous', 'e.id', 'e.first_name', 'e.last_name'])
        .where('v.note_id', 'in', noteIds)
        .orderBy('v.edited_at')
        .execute(),
      noteIds.length === 0 ? [] : orderFollowUps(followUpQuery(db, residenceId)
        .where('f.note_id', 'in', noteIds)).execute(),
      // Consultations et modifications du dossier et de ses notes
      db.selectFrom('audit_log as l')
        .leftJoin('users as u', 'u.id', 'l.user_id')
        .select(['l.at', 'l.action', 'l.entity', 'l.entity_id', 'u.id as user_id', 'u.first_name', 'u.last_name', 'u.role'])
        .where('l.residence_id', '=', residenceId)
        .where((eb) => eb.or([
          eb.and([eb('l.entity', 'in', ['resident', 'health_profile']), eb('l.entity_id', '=', resident.id)]),
          ...healthEntities.map(([entity, id]) => eb.and([eb('l.entity', '=', entity), eb('l.entity_id', '=', id)])),
          ...(noteIds.length ? [eb.and([eb('l.entity', '=', 'note'), eb('l.entity_id', 'in', noteIds)])] : []),
        ]))
        .orderBy('l.at')
        .execute(),
    ]);

    const exportedAt = new Date();
    await audit(db, {
      action: 'export', entity: 'resident', entityId: resident.id, userId: request.user.sub,
      residenceId, details: { notes: notes.length }, ip: request.ip,
    });

    const residence = await db.selectFrom('residences').select(['name'])
      .where('id', '=', residenceId).executeTakeFirstOrThrow();
    const fileName = `dossier-${resident.last_name}-${resident.first_name}-${exportedAt.toISOString().slice(0, 10)}`
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '-').toLowerCase();

    reply.header('content-disposition', `attachment; filename="${fileName}.json"`);
    return {
      format: 'residence-app/dossier-resident',
      version: 2,
      exportedAt: exportedAt.toISOString(),
      exportedBy: request.user.sub,
      residence: { id: residenceId, name: residence.name },
      resident: toDetail(resident, true),
      notes: notes.map((row) => ({
        ...toNote(row),
        corrections: versions.filter((v) => v.note_id === row.id).map((v) => ({
          editedAt: v.edited_at.toISOString(),
          editedBy: { id: v.id, firstName: v.first_name, lastName: v.last_name },
          previous: v.previous,
        })),
      })),
      followUps: followUps.map((f) => toFollowUp(f, exportedAt)),
      health: {
        profile: profile ? {
          ...profileFields(profile), version: profile.version, updatedBy: profile.updated_by,
          updatedAt: profile.updated_at.toISOString(),
        } : null,
        profileVersions: profileVersions.map((v) => ({
          version: v.version, editedBy: v.edited_by, editedAt: v.edited_at.toISOString(), previous: v.previous,
        })),
        medications: medications.map((m) => ({
          ...toMedication(m),
          corrections: medicationVersions.filter((v) => v.medication_id === m.id).map((v) => ({
            editedBy: v.edited_by, editedAt: v.edited_at.toISOString(), previous: v.previous,
          })),
        })),
        administrations: administrations.map(toAdministration),
        // Les fichiers eux-mêmes se téléchargent un à un depuis le dossier
        documents: documents.map(toDocument),
      },
      incidents: incidents.map((i) => ({
        ...toIncident(i),
        versions: incidentVersions.filter((v) => v.incident_id === i.id).map((v) => ({
          version: v.version, editedBy: v.edited_by, editedAt: v.edited_at.toISOString(), previous: v.previous,
        })),
      })),
      accessLog: accessLog.map((l) => ({
        at: l.at.toISOString(),
        action: l.action,
        entity: l.entity,
        entityId: l.entity_id,
        user: l.user_id ? { id: l.user_id, firstName: l.first_name, lastName: l.last_name, role: l.role } : null,
      })),
    };
  });
};

export default residentRoutes;
