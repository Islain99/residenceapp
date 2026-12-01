import type { Db } from '../db/index.js';
// Profil de santé d'un résident (migration 0015).
//
//   GET  /residents/:id/health           profil complet (infirmière, responsable), audité
//   PUT  /residents/:id/health           remplace le profil ; { version } attendue
//   GET  /residents/:id/health/history   versions précédentes (infirmière, responsable)
//   GET  /health-alerts?residentId=      alertes utiles au quart, pour toute l'équipe
//
// Règles :
//   * Le profil complet (diagnostics, médecin, pharmacie) est réservé à
//     l'infirmière et à la responsable. Les préposés voient seulement les
//     alertes : allergies, niveau de soins et réanimation, mobilité, régime,
//     risques (chute, fugue, déglutition) et autres alertes.
//   * Modifier : chaque enregistrement garde l'état précédent
//     (health_profile_versions). La version envoyée doit être la version
//     actuelle : deux personnes qui modifient en même temps ne s'écrasent pas
//     (409 health_conflict).
import { Type, type FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { sql, type Selectable } from 'kysely';
import { authenticate, requireRole, residenceOf, SUPERVISOR_ROLES } from '../auth.js';
import type { HealthProfiles } from '../db/types.js';
import { audit } from '../lib/audit.js';
import { HttpError } from '../lib/errors.js';
import { loadResidentRef, personOf, ResidentRef, toResidentRef } from '../lib/resident-ref.js';
import { DateOnly, IdParams, Nullable, optionalText, Person, Uuid } from '../lib/schemas.js';
import { transaction } from '../lib/rls.js';

export const CARE_LEVELS = ['A', 'B', 'C', 'D'] as const;
export const MOBILITY = ['autonomous', 'aid', 'assisted', 'wheelchair', 'bedridden'] as const;
const literals = <T extends readonly string[]>(values: T) => Type.Union(values.map((v) => Type.Literal(v)));

const editable = {
  allergies: Nullable(Type.String({ maxLength: 2000 })),
  diagnoses: Nullable(Type.String({ maxLength: 5000 })),
  physician: Nullable(Type.String({ maxLength: 200 })),
  pharmacy: Nullable(Type.String({ maxLength: 200 })),
  careLevel: Nullable(literals(CARE_LEVELS)),
  cpr: Nullable(Type.Boolean()),
  careLevelDate: Nullable(DateOnly),
  mobility: Nullable(literals(MOBILITY)),
  diet: Nullable(Type.String({ maxLength: 500 })),
  fallRisk: Type.Boolean(),
  wanderingRisk: Type.Boolean(),
  swallowingRisk: Type.Boolean(),
  otherAlerts: Nullable(Type.String({ maxLength: 1000 })),
};

const Profile = Type.Object({
  residentId: Type.String(),
  ...editable,
  careLevel: Nullable(Type.String()),
  mobility: Nullable(Type.String()),
  version: Type.Integer(),               // 0 : aucun profil encore
  updatedAt: Nullable(Type.String()),
  updatedBy: Nullable(Person),
  versionCount: Type.Integer(),
});

const Alerts = Type.Object({
  resident: ResidentRef,
  allergies: Nullable(Type.String()),
  careLevel: Nullable(Type.String()),
  cpr: Nullable(Type.Boolean()),
  mobility: Nullable(Type.String()),
  diet: Nullable(Type.String()),
  fallRisk: Type.Boolean(),
  wanderingRisk: Type.Boolean(),
  swallowingRisk: Type.Boolean(),
  otherAlerts: Nullable(Type.String()),
});

type ProfileRow = Selectable<HealthProfiles>;

// Contenu clinique d'un profil (versions, export)
export const profileFields = (p: ProfileRow) => ({
  allergies: p.allergies, diagnoses: p.diagnoses, physician: p.physician, pharmacy: p.pharmacy,
  careLevel: p.care_level, cpr: p.cpr, careLevelDate: p.care_level_date, mobility: p.mobility, diet: p.diet,
  fallRisk: p.fall_risk, wanderingRisk: p.wandering_risk, swallowingRisk: p.swallowing_risk, otherAlerts: p.other_alerts,
});

const EMPTY = {
  allergies: null, diagnoses: null, physician: null, pharmacy: null, careLevel: null, cpr: null, careLevelDate: null,
  mobility: null, diet: null, fallRisk: false, wanderingRisk: false, swallowingRisk: false, otherAlerts: null,
};

const healthRoutes: FastifyPluginAsyncTypebox = async (app) => {

  async function readProfile(db: Db, residenceId: string, residentId: string) {
    const row = await db.selectFrom('health_profiles as h')
      .leftJoin('users as u', 'u.id', 'h.updated_by')
      .selectAll('h')
      .select((eb) => ['u.first_name as by_first', 'u.last_name as by_last',
        eb.selectFrom('health_profile_versions as v')
          .whereRef('v.residence_id', '=', 'h.residence_id').whereRef('v.resident_id', '=', 'h.resident_id')
          .select((v) => v.fn.countAll<string>().as('n')).as('version_count')])
      .where('h.residence_id', '=', residenceId).where('h.resident_id', '=', residentId)
      .executeTakeFirst();
    if (!row) return { residentId, ...EMPTY, version: 0, updatedAt: null, updatedBy: null, versionCount: 0 };
    return {
      residentId, ...profileFields(row), version: row.version, updatedAt: row.updated_at.toISOString(),
      updatedBy: personOf(row.updated_by, row.by_first, row.by_last), versionCount: Number(row.version_count ?? 0),
    };
  }

  app.get('/residents/:id/health', {
    preHandler: requireRole(...SUPERVISOR_ROLES),
    schema: { params: IdParams, response: { 200: Profile } },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const resident = await loadResidentRef(db, residenceId, request.params.id);
    await audit(db, {
      action: 'view', entity: 'health_profile', entityId: resident.id, userId: request.user.sub,
      residenceId, ip: request.ip,
    });
    return readProfile(db, residenceId, resident.id);
  });

  app.put('/residents/:id/health', {
    preHandler: requireRole(...SUPERVISOR_ROLES),
    schema: {
      params: IdParams,
      body: Type.Object({ ...editable, version: Type.Integer({ minimum: 0 }) }),
      response: { 200: Profile },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const resident = await loadResidentRef(db, residenceId, request.params.id);
    const b = request.body;
    const values = {
      allergies: optionalText(b.allergies), diagnoses: optionalText(b.diagnoses),
      physician: optionalText(b.physician), pharmacy: optionalText(b.pharmacy),
      care_level: b.careLevel, cpr: b.cpr, care_level_date: b.careLevelDate,
      mobility: b.mobility, diet: optionalText(b.diet),
      fall_risk: b.fallRisk, wandering_risk: b.wanderingRisk, swallowing_risk: b.swallowingRisk,
      other_alerts: optionalText(b.otherAlerts),
      updated_by: request.user.sub,
    };
    const conflict = () => new HttpError(409, 'health_conflict',
      'Le profil a été modifié par quelqu’un d’autre entre-temps : rechargez-le avant d’enregistrer.');

    await transaction(db, async (trx) => {
      const current = await trx.selectFrom('health_profiles').selectAll()
        .where('residence_id', '=', residenceId).where('resident_id', '=', resident.id)
        .forUpdate().executeTakeFirst();
      if ((current?.version ?? 0) !== b.version) throw conflict();
      if (!current) {
        // Deux premiers enregistrements simultanés : le second échoue sur la clé primaire
        const inserted = await trx.insertInto('health_profiles')
          .values({ residence_id: residenceId, resident_id: resident.id, ...values })
          .onConflict((oc) => oc.doNothing()).returning('version').executeTakeFirst();
        if (!inserted) throw conflict();
      } else {
        await trx.insertInto('health_profile_versions').values({
          residence_id: residenceId, resident_id: resident.id, version: current.version,
          previous: { ...profileFields(current), updatedBy: current.updated_by, updatedAt: current.updated_at.toISOString() },
          edited_by: request.user.sub,
        }).execute();
        await trx.updateTable('health_profiles').set({ ...values, version: current.version + 1 })
          .where('residence_id', '=', residenceId).where('resident_id', '=', resident.id).execute();
      }
      // Jamais le contenu dans le journal d'audit : les champs modifiés seulement
      const before = current ? profileFields(current) : EMPTY;
      const after = profileFields({ ...(current ?? {}), ...values } as ProfileRow);
      const changed = (Object.keys(EMPTY) as (keyof typeof EMPTY)[])
        .filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
      await audit(trx, {
        action: current ? 'update' : 'create', entity: 'health_profile', entityId: resident.id,
        userId: request.user.sub, residenceId, details: { fields: changed }, ip: request.ip,
      });
    });
    return readProfile(db, residenceId, resident.id);
  });

  app.get('/residents/:id/health/history', {
    preHandler: requireRole(...SUPERVISOR_ROLES),
    schema: {
      params: IdParams,
      response: {
        200: Type.Array(Type.Object({
          version: Type.Integer(), editedAt: Type.String(), editedBy: Person,
          previous: Type.Record(Type.String(), Type.Unknown()),
        })),
      },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const resident = await loadResidentRef(db, residenceId, request.params.id);
    const rows = await db.selectFrom('health_profile_versions as v')
      .innerJoin('users as u', 'u.id', 'v.edited_by')
      .select(['v.version', 'v.edited_at', 'v.previous', 'u.id', 'u.first_name', 'u.last_name'])
      .where('v.residence_id', '=', residenceId).where('v.resident_id', '=', resident.id)
      .orderBy('v.edited_at', 'desc').execute();
    await audit(db, {
      action: 'view', entity: 'health_profile', entityId: resident.id, userId: request.user.sub,
      residenceId, details: { history: true }, ip: request.ip,
    });
    return rows.map((r) => ({
      version: r.version, editedAt: r.edited_at.toISOString(),
      editedBy: { id: r.id, firstName: r.first_name, lastName: r.last_name },
      previous: r.previous as Record<string, unknown>,
    }));
  });

  // Alertes des résidents actuels (ou d'un seul), pour toute l'équipe : fiche,
  // feuille d'administration des médicaments. Seulement les résidents qui ont
  // au moins une alerte.
  app.get('/health-alerts', {
    preHandler: authenticate,
    schema: {
      querystring: Type.Object({ residentId: Type.Optional(Uuid) }),
      response: { 200: Type.Array(Alerts) },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    let query = db.selectFrom('health_profiles as h')
      .innerJoin('residents as r', (j) => j.onRef('r.id', '=', 'h.resident_id').onRef('r.residence_id', '=', 'h.residence_id'))
      .select(['r.id', 'r.first_name', 'r.last_name', 'r.room', 'h.allergies', 'h.care_level', 'h.cpr', 'h.mobility',
        'h.diet', 'h.fall_risk', 'h.wandering_risk', 'h.swallowing_risk', 'h.other_alerts'])
      .where('h.residence_id', '=', residenceId)
      .where((eb) => eb.or([
        eb('h.allergies', 'is not', null), eb('h.care_level', 'is not', null), eb('h.cpr', 'is not', null),
        eb('h.mobility', 'is not', null), eb('h.diet', 'is not', null), eb('h.fall_risk', '=', true),
        eb('h.wandering_risk', '=', true), eb('h.swallowing_risk', '=', true), eb('h.other_alerts', 'is not', null),
      ]));
    query = request.query.residentId
      ? query.where('r.id', '=', request.query.residentId)
      : query.where('r.status', '=', 'actif');
    const rows = await query
      .orderBy(sql`r.last_name COLLATE "fr-CA-x-icu"`).orderBy(sql`r.first_name COLLATE "fr-CA-x-icu"`)
      .execute();
    return rows.map((r) => ({
      resident: toResidentRef(r),
      allergies: r.allergies, careLevel: r.care_level, cpr: r.cpr, mobility: r.mobility, diet: r.diet,
      fallRisk: r.fall_risk, wanderingRisk: r.wandering_risk, swallowingRisk: r.swallowing_risk,
      otherAlerts: r.other_alerts,
    }));
  });
};

export default healthRoutes;
