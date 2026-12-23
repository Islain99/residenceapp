// Administration de la plateforme — utilisation (des chiffres seulement,
// jamais de contenu ni de nom de résident) :
//
//   GET /platform/usage?days=30|90&residenceId=
//     activity : par jour, employés actifs (une session, une note ou une
//                action inscrite au journal ce jour-là), notes, connexions ;
//     totals   : sur la période, et la période précédente de même durée ;
//     modules  : par résidence, combien de fois chaque module a servi
//                (notes écrites, messages, doses inscrites…) et les modules
//                masqués, pour distinguer « pas utilisé » de « pas offert » ;
//     adoption : par rôle, employés actifs, vus dans les 7 et 30 derniers
//                jours, jamais connectés.
//
// Les jours suivent le fuseau de la résidence choisie, ou celui de la
// plateforme (America/Toronto) pour toutes les résidences. Les comptes de
// l'administration de la plateforme ne comptent pas.
import { Type, type FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { sql } from 'kysely';
import { requireRole } from '../auth.js';
import { notFound } from '../lib/errors.js';
import { hiddenFeatures, settingsFromRows } from '../lib/features.js';
import { Uuid } from '../lib/schemas.js';

const PLATFORM_TZ = 'America/Toronto';
const Count = Type.Integer({ minimum: 0 });

// Module → ce qui compte comme une utilisation, et la fonctionnalité qui l'offre
export const USAGE_MODULES = [
  { key: 'notes', feature: 'journal' },
  { key: 'handovers', feature: 'handover' },
  { key: 'followUps', feature: 'followUps' },
  { key: 'messages', feature: 'messaging' },
  { key: 'announcements', feature: 'announcements' },
  { key: 'appointments', feature: 'agenda' },
  { key: 'shifts', feature: 'schedule' },
  { key: 'absences', feature: 'absences' },
  { key: 'doses', feature: 'mar' },
  { key: 'incidents', feature: 'incidents' },
  { key: 'documents', feature: 'documents' },
] as const;

const Counts = Type.Object(Object.fromEntries(USAGE_MODULES.map((m) => [m.key, Count])) as Record<(typeof USAGE_MODULES)[number]['key'], typeof Count>);

const UsageBody = Type.Object({
  days: Type.Integer(),
  from: Type.String(),            // premier jour (AAAA-MM-JJ)
  to: Type.String(),              // dernier jour, inclus (aujourd'hui)
  timezone: Type.String(),
  activity: Type.Array(Type.Object({ date: Type.String(), activeUsers: Count, notes: Count, logins: Count })),
  totals: Type.Object({
    activeUsers: Count, notes: Count, logins: Count,
    previousActiveUsers: Count, previousNotes: Count, previousLogins: Count,
  }),
  modules: Type.Array(Type.Object({
    residenceId: Type.String(), name: Type.String(), staffActive: Count,
    counts: Counts, previous: Counts,
    hidden: Type.Array(Type.String()),     // clés USAGE_MODULES dont le module est masqué pour tous les rôles
  })),
  adoption: Type.Array(Type.Object({ role: Type.String(), total: Count, active7: Count, active30: Count, never: Count })),
});

export const platformUsageRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const db = app.db;
  app.addHook('preHandler', requireRole('admin'));

  app.get('/platform/usage', {
    schema: {
      querystring: Type.Object({
        days: Type.Union([Type.Literal(30), Type.Literal(90)], { default: 30 }),
        residenceId: Type.Optional(Uuid),
      }),
      response: { 200: UsageBody },
    },
  }, async (request) => {
    const { days, residenceId = null } = request.query;
    let tz = PLATFORM_TZ;
    if (residenceId) {
      const r = await db.selectFrom('residences').select('timezone').where('id', '=', residenceId).executeTakeFirst();
      if (!r) throw notFound('Résidence introuvable.');
      tz = r.timezone;
    }

    // Bornes : les N derniers jours (aujourd'hui compris) et les N jours d'avant
    const { rows: [b] } = await sql<{ from_date: string; to_date: string; cur_from: Date; prev_from: Date; to_ts: Date }>`
      SELECT to_char(d - (${days} - 1), 'YYYY-MM-DD') AS from_date, to_char(d, 'YYYY-MM-DD') AS to_date,
             (d - (${days} - 1))::timestamp AT TIME ZONE ${tz} AS cur_from,
             (d - (2 * ${days} - 1))::timestamp AT TIME ZONE ${tz} AS prev_from,
             (d + 1)::timestamp AT TIME ZONE ${tz} AS to_ts
      FROM (SELECT (now() AT TIME ZONE ${tz})::date AS d) x`.execute(db);
    const p = b!;
    // Filtre de résidence (toutes : NULL)
    const inResidence = (col: string) => sql`(${residenceId}::uuid IS NULL OR ${sql.ref(col)} = ${residenceId}::uuid)`;

    // Activité : une ligne (employé, instant) par signe de vie
    const signs = sql`
      SELECT t.user_id, t.created_at AS at FROM refresh_tokens t JOIN users u ON u.id = t.user_id
        WHERE u.residence_id IS NOT NULL AND ${inResidence('u.residence_id')} AND t.created_at >= ${p.prev_from} AND t.created_at < ${p.to_ts}
      UNION ALL
      SELECT l.user_id, l.at FROM audit_log l JOIN users u ON u.id = l.user_id
        WHERE u.residence_id IS NOT NULL AND ${inResidence('u.residence_id')} AND l.at >= ${p.prev_from} AND l.at < ${p.to_ts}
      UNION ALL
      SELECT n.author_id, n.created_at FROM notes n
        WHERE ${inResidence('n.residence_id')} AND n.created_at >= ${p.prev_from} AND n.created_at < ${p.to_ts}`;

    const [activity, totals, residences, counts, adoption] = await Promise.all([
      sql<{ date: string; active_users: number; notes: number; logins: number }>`
        WITH days AS (SELECT g::date AS d FROM generate_series(${p.from_date}::date, ${p.to_date}::date, interval '1 day') g),
        s AS (${signs}),
        a AS (SELECT (at AT TIME ZONE ${tz})::date AS d, count(DISTINCT user_id)::int AS n FROM s GROUP BY 1),
        n AS (SELECT (created_at AT TIME ZONE ${tz})::date AS d, count(*)::int AS n FROM notes
              WHERE ${inResidence('residence_id')} AND status <> 'cancelled' AND created_at >= ${p.cur_from} AND created_at < ${p.to_ts} GROUP BY 1),
        l AS (SELECT (l.at AT TIME ZONE ${tz})::date AS d, count(*)::int AS n FROM audit_log l
              WHERE l.action = 'login' AND l.residence_id IS NOT NULL AND ${inResidence('l.residence_id')}
                AND l.at >= ${p.cur_from} AND l.at < ${p.to_ts} GROUP BY 1)
        SELECT to_char(days.d, 'YYYY-MM-DD') AS date, coalesce(a.n, 0) AS active_users, coalesce(n.n, 0) AS notes, coalesce(l.n, 0) AS logins
        FROM days LEFT JOIN a ON a.d = days.d LEFT JOIN n ON n.d = days.d LEFT JOIN l ON l.d = days.d
        ORDER BY days.d`.execute(db),

      sql<{ active: number; prev_active: number; notes: number; prev_notes: number; logins: number; prev_logins: number }>`
        WITH s AS (${signs})
        SELECT
          (SELECT count(DISTINCT user_id)::int FROM s WHERE at >= ${p.cur_from}) AS active,
          (SELECT count(DISTINCT user_id)::int FROM s WHERE at < ${p.cur_from}) AS prev_active,
          (SELECT count(*)::int FROM notes WHERE ${inResidence('residence_id')} AND status <> 'cancelled'
             AND created_at >= ${p.cur_from} AND created_at < ${p.to_ts}) AS notes,
          (SELECT count(*)::int FROM notes WHERE ${inResidence('residence_id')} AND status <> 'cancelled'
             AND created_at >= ${p.prev_from} AND created_at < ${p.cur_from}) AS prev_notes,
          (SELECT count(*)::int FROM audit_log l WHERE l.action = 'login' AND l.residence_id IS NOT NULL AND ${inResidence('l.residence_id')}
             AND l.at >= ${p.cur_from} AND l.at < ${p.to_ts}) AS logins,
          (SELECT count(*)::int FROM audit_log l WHERE l.action = 'login' AND l.residence_id IS NOT NULL AND ${inResidence('l.residence_id')}
             AND l.at >= ${p.prev_from} AND l.at < ${p.cur_from}) AS prev_logins`.execute(db),

      db.selectFrom('residences as r')
        .select(['r.id', 'r.name',
          sql<number>`(SELECT count(*)::int FROM users u WHERE u.residence_id = r.id AND u.is_active)`.as('staff_active'),
          sql<{ feature: string; role: string; level: string }[]>`coalesce((SELECT json_agg(json_build_object('feature', f.feature, 'role', f.role, 'level', f.level))
            FROM residence_features f WHERE f.residence_id = r.id AND f.level IS NOT NULL), '[]'::json)`.as('features')])
        .where('r.is_active', '=', true)
        .$if(residenceId !== null, (q) => q.where('r.id', '=', residenceId!))
        .orderBy('r.name').execute(),

      // Utilisations par résidence et par module, période et période précédente (cur = 1, prev = 0)
      sql<{ residence_id: string; module: string; cur: number; prev: number }>`
        WITH events AS (
          SELECT residence_id, 'notes' AS module, created_at AS at FROM notes WHERE status <> 'cancelled'
          UNION ALL SELECT residence_id, 'handovers', acknowledged_at FROM handovers
          UNION ALL SELECT residence_id, 'followUps', created_at FROM follow_ups
          UNION ALL SELECT m.residence_id, CASE WHEN c.kind = 'announcements' THEN 'announcements' ELSE 'messages' END, m.created_at
            FROM messages m JOIN conversations c ON c.id = m.conversation_id
          UNION ALL SELECT residence_id, 'appointments', created_at FROM appointments
          UNION ALL SELECT residence_id, 'shifts', created_at FROM shifts
          UNION ALL SELECT residence_id, 'absences', requested_at FROM absences
          UNION ALL SELECT residence_id, 'doses', recorded_at FROM medication_administrations
          UNION ALL SELECT residence_id, 'incidents', declared_at FROM incidents
          UNION ALL SELECT residence_id, 'documents', uploaded_at FROM resident_documents
        )
        SELECT residence_id, module,
          count(*) FILTER (WHERE at >= ${p.cur_from})::int AS cur,
          count(*) FILTER (WHERE at < ${p.cur_from})::int AS prev
        FROM events
        WHERE at >= ${p.prev_from} AND at < ${p.to_ts} AND ${inResidence('residence_id')}
        GROUP BY 1, 2`.execute(db),

      // Dernier signe de vie de chaque employé actif : connexion ou session renouvelée
      sql<{ role: string; total: number; active7: number; active30: number; never: number }>`
        WITH seen AS (
          SELECT u.role, greatest(u.last_login_at, (SELECT max(t.created_at) FROM refresh_tokens t WHERE t.user_id = u.id)) AS last_seen
          FROM users u WHERE u.residence_id IS NOT NULL AND u.is_active AND ${inResidence('u.residence_id')}
            AND u.residence_id IN (SELECT id FROM residences WHERE is_active)
        )
        SELECT role, count(*)::int AS total,
          count(*) FILTER (WHERE last_seen >= now() - interval '7 days')::int AS active7,
          count(*) FILTER (WHERE last_seen >= now() - interval '30 days')::int AS active30,
          count(*) FILTER (WHERE last_seen IS NULL)::int AS never
        FROM seen GROUP BY role`.execute(db),
    ]);

    const t = totals.rows[0]!;
    const zero = () => Object.fromEntries(USAGE_MODULES.map((m) => [m.key, 0])) as Record<(typeof USAGE_MODULES)[number]['key'], number>;
    const ROLES = ['prepose', 'infirmiere', 'responsable', 'intervenant'];
    return {
      days, from: p.from_date, to: p.to_date, timezone: tz,
      activity: activity.rows.map((r) => ({ date: r.date, activeUsers: r.active_users, notes: r.notes, logins: r.logins })),
      totals: {
        activeUsers: t.active, notes: t.notes, logins: t.logins,
        previousActiveUsers: t.prev_active, previousNotes: t.prev_notes, previousLogins: t.prev_logins,
      },
      modules: residences.map((r) => {
        const current = zero();
        const previous = zero();
        for (const c of counts.rows.filter((x) => x.residence_id === r.id)) {
          current[c.module as keyof typeof current] = c.cur;
          previous[c.module as keyof typeof previous] = c.prev;
        }
        const hiddenSet = new Set<string>(hiddenFeatures(settingsFromRows(r.features)));
        return {
          residenceId: r.id, name: r.name, staffActive: r.staff_active, counts: current, previous,
          hidden: USAGE_MODULES.filter((m) => hiddenSet.has(m.feature)).map((m) => m.key),
        };
      }),
      adoption: ROLES.map((role) => {
        const a = adoption.rows.find((x) => x.role === role);
        return { role, total: a?.total ?? 0, active7: a?.active7 ?? 0, active30: a?.active30 ?? 0, never: a?.never ?? 0 };
      }),
    };
  });
};
