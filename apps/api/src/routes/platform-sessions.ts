// Administration de la plateforme — durée des sessions (Plateforme › Sécurité)
//
//   GET /platform/session-policy   réglages en vigueur, valeurs par défaut, limites
//   PUT /platform/session-policy   { idleMinutes, maxHours, sharedIdleMinutes }
//
// Une seule politique pour toute la plateforme (résidences et administrateurs).
// Un changement s'applique aux sessions ouvertes à leur prochain
// renouvellement (au plus 15 minutes, la durée du jeton d'accès). Audité.
import { Type, type FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { requireRole } from '../auth.js';
import { audit } from '../lib/audit.js';
import { badRequest } from '../lib/errors.js';
import { DEFAULT_POLICY, forgetSessionPolicy, POLICY_LIMITS, sessionPolicy } from '../lib/session-policy.js';
import { Nullable } from '../lib/schemas.js';

const Policy = Type.Object({
  idleMinutes: Type.Integer(),
  maxHours: Type.Integer(),
  sharedIdleMinutes: Type.Integer(),
});
const Limit = Type.Object({ min: Type.Integer(), max: Type.Integer() });
const PolicyBody = Type.Object({
  policy: Policy,
  defaults: Policy,
  limits: Type.Object({ idleMinutes: Limit, maxHours: Limit, sharedIdleMinutes: Limit }),
  updatedAt: Type.String(),
  updatedBy: Nullable(Type.Object({ id: Type.String(), firstName: Type.String(), lastName: Type.String() })),
});

export const platformSessionRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const db = app.db;
  app.addHook('preHandler', requireRole('admin'));

  async function body() {
    forgetSessionPolicy();
    const policy = await sessionPolicy(db);
    const row = await db.selectFrom('platform_settings as s')
      .leftJoin('users as u', 'u.id', 's.updated_by')
      .select(['s.updated_at', 'u.id as user_id', 'u.first_name', 'u.last_name'])
      .executeTakeFirstOrThrow();
    return {
      policy, defaults: DEFAULT_POLICY, limits: POLICY_LIMITS,
      updatedAt: row.updated_at.toISOString(),
      updatedBy: row.user_id ? { id: row.user_id, firstName: row.first_name!, lastName: row.last_name! } : null,
    };
  }

  app.get('/platform/session-policy', { schema: { response: { 200: PolicyBody } } }, async () => body());

  app.put('/platform/session-policy', {
    schema: { body: Policy, response: { 200: PolicyBody } },
  }, async (request) => {
    const next = request.body;
    for (const key of Object.keys(POLICY_LIMITS) as (keyof typeof POLICY_LIMITS)[]) {
      const { min, max } = POLICY_LIMITS[key];
      if (next[key] < min || next[key] > max) throw badRequest('invalid_session_policy', `Valeur hors limites : ${key} (${min} à ${max}).`);
    }
    // L'inactivité ne peut pas dépasser la durée maximale (elle n'aurait aucun effet)
    if (next.idleMinutes > next.maxHours * 60 || next.sharedIdleMinutes > next.maxHours * 60) {
      throw badRequest('invalid_session_policy', 'L’inactivité permise ne peut pas dépasser la durée maximale de la session.');
    }
    const before = await sessionPolicy(db);
    await db.transaction().execute(async (trx) => {
      await trx.updateTable('platform_settings').set({
        session_idle_minutes: next.idleMinutes, session_max_hours: next.maxHours, shared_idle_minutes: next.sharedIdleMinutes,
        updated_by: request.user.sub, updated_at: new Date(),
      }).execute();
      await audit(trx, {
        action: 'update', entity: 'session_policy', userId: request.user.sub, residenceId: null, ip: request.ip,
        details: { before: { ...before }, after: { ...next } },
      });
    });
    return body();
  });
};
