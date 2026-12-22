// Statistiques de la résidence (infirmière, responsable) :
//
//   GET /stats/residents?period=month|year&date=AAAA-MM-JJ
//     Tous les résidents : notes par catégorie et dans le temps, comparées à la
//     période précédente ; un tableau par résident avec des signaux « à
//     surveiller » ; occupation (admissions, départs, séjour, âges, 12 mois).
//   GET /stats/incidents?year=AAAA
//     Registre : répartitions (gravité, type, lieu, moment, jour), comparaison
//     avec l'année précédente, résidents à risque (chutes répétées sur 90 jours),
//     délais de traitement.
//
// Les chiffres de modules masqués pour la personne (incidents, administration
// des médicaments) sont omis (null). Notes et incidents annulés exclus. Les
// jours et les heures suivent le fuseau de la résidence. Chaque consultation
// est inscrite dans audit_log.
import { Type, type FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { sql } from 'kysely';
import { requireRole, residenceOf, SUPERVISOR_ROLES } from '../auth.js';
import { audit } from '../lib/audit.js';
import { atLeast } from '../lib/features.js';
import { featureLevels } from '../lib/feature-routes.js';
import type { Db } from '../lib/note-view.js';
import { periodBody, periodBounds } from '../lib/stats-period.js';
import { DateOnly, Nullable } from '../lib/schemas.js';
import { INCIDENT_TYPES, isAccident, SEVERITIES } from './incidents.js';

const Count = Type.Integer({ minimum: 0 });
const PeriodBody = Type.Object({ unit: Type.String(), start: Type.String(), end: Type.String(), previousStart: Type.String() });

// Seuils des signaux « à surveiller » (affichés dans l'aide)
export const WATCH = {
  repeatedFalls: 2,        // chutes sur la période
  priorityMin: 2,          // consignes prioritaires, et plus qu'à la période précédente
  notesMin: 5,             // notes, et au moins le double de la période précédente
  relative: 1.5,           // hausse au moins 1,5 fois celle de toute la résidence
  dosesNotGiven: 3,        // doses refusées, retenues ou omises
  riskDays: 90,            // résidents à risque : chutes sur 90 jours
  riskFalls: 2,
  openDays: 30,            // incidents ouverts depuis plus de 30 jours
};

const ResidentRow = Type.Object({
  id: Type.String(), firstName: Type.String(), lastName: Type.String(), room: Nullable(Type.String()),
  status: Type.String(),
  notes: Count, previousNotes: Count, priority: Count, previousPriority: Count,
  falls: Nullable(Count), incidents: Nullable(Count), dosesNotGiven: Nullable(Count),
  flags: Type.Array(Type.String()),     // repeatedFalls | priorityUp | notesUp | dosesNotGiven
});

const ResidentsStatsBody = Type.Object({
  period: PeriodBody,
  totals: Type.Object({
    residents: Count, notes: Count, priority: Count, positive: Count,
    previousNotes: Count, previousPriority: Count, previousPositive: Count,
  }),
  categories: Type.Array(Type.Object({ id: Type.String(), label: Type.String(), count: Count, previousCount: Count })),
  timeline: Type.Array(Type.Object({ bucket: Type.String(), total: Count, previous: Count })),
  residents: Type.Array(ResidentRow),
  occupation: Type.Object({
    active: Count,                     // aujourd'hui
    admissions: Count, previousAdmissions: Count,
    departures: Count, previousDepartures: Count,
    averageStayDays: Nullable(Type.Integer()),   // résidents actifs avec une date d'admission
    averageAge: Nullable(Type.Number()),
    ageBands: Type.Array(Type.Object({ band: Type.String(), count: Count })),   // <75, 75-84, 85-94, 95+, unknown
    monthly: Type.Array(Type.Object({ month: Type.String(), active: Count })),  // 12 mois finissant avec la période
  }),
});

const IncidentStatsBody = Type.Object({
  year: Type.Integer(),
  totals: Type.Object({
    total: Count, previousTotal: Count, accidents: Count, previousAccidents: Count,
    falls: Count, previousFalls: Count, open: Count,
  }),
  byMonth: Type.Array(Type.Object({ month: Type.Integer(), count: Count, previous: Count })),
  bySeverity: Type.Array(Type.Object({ severity: Type.String(), count: Count })),
  byType: Type.Array(Type.Object({ type: Type.String(), count: Count, previous: Count })),
  byLocation: Type.Array(Type.Object({ location: Nullable(Type.String()), count: Count })),   // null : non précisé ; « autres » regroupés
  otherLocations: Count,
  byTimeOfDay: Type.Array(Type.Object({ slot: Type.String(), count: Count })),
  byWeekday: Type.Array(Type.Object({ weekday: Type.Integer(), count: Count })),   // 1 lundi … 7 dimanche
  atRisk: Type.Array(Type.Object({
    id: Type.String(), firstName: Type.String(), lastName: Type.String(), room: Nullable(Type.String()),
    falls: Count, incidents: Count, lastFallAt: Type.String(),
  })),
  delays: Type.Object({
    closed: Count,
    averageDaysToClose: Nullable(Type.Number()),
    medianDaysToClose: Nullable(Type.Number()),
    averageDaysToReview: Nullable(Type.Number()),   // de la déclaration à la première analyse
    open: Count,
    openOverLimit: Count,
    oldestOpen: Type.Array(Type.Object({
      id: Type.String(), year: Type.Integer(), number: Type.Integer(), type: Type.String(), status: Type.String(),
      declaredAt: Type.String(), days: Count,
    })),
  }),
});

const SLOTS = ['nuit', 'matin', 'apres_midi', 'soir'] as const;   // 0-6 h, 6-12 h, 12-18 h, 18-24 h

const residenceTz = async (db: Db, id: string) =>
  (await db.selectFrom('residences').select('timezone').where('id', '=', id).executeTakeFirstOrThrow()).timezone;

export const residenceStatsRoutes: FastifyPluginAsyncTypebox = async (app) => {

  app.get('/stats/residents', {
    preHandler: requireRole(...SUPERVISOR_ROLES),
    schema: {
      querystring: Type.Object({
        period: Type.Union([Type.Literal('month'), Type.Literal('year')], { default: 'month' }),
        date: Type.Optional(DateOnly),
      }),
      response: { 200: ResidentsStatsBody },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const tz = await residenceTz(db, residenceId);
    const p = await periodBounds(db, tz, request.query.period, request.query.date);
    const levels = await featureLevels(request);
    const withIncidents = atLeast(levels.incidents, 'read');
    const withDoses = atLeast(levels.mar, 'read');
    const bucketUnit = p.unit === 'month' ? 'day' : 'month';
    const bucketStep = p.unit === 'month' ? '1 day' : '1 month';
    const step = p.unit === 'month' ? '1 month' : '1 year';

    const notes = () => db.selectFrom('notes as n')
      .where('n.residence_id', '=', residenceId).where('n.status', '=', 'active').where('n.resident_id', 'is not', null);

    const [totals, categories, timeline, perResident, occupation, ages, monthly] = await Promise.all([
      notes().where('n.occurred_at', '>=', p.prev_from).where('n.occurred_at', '<', p.cur_to)
        .select([
          sql<number>`count(*) FILTER (WHERE n.occurred_at >= ${p.cur_from})::int`.as('notes'),
          sql<number>`count(*) FILTER (WHERE n.occurred_at >= ${p.cur_from} AND n.is_positive)::int`.as('positive'),
          sql<number>`count(*) FILTER (WHERE n.occurred_at >= ${p.cur_from} AND n.is_priority)::int`.as('priority'),
          sql<number>`count(*) FILTER (WHERE n.occurred_at < ${p.cur_from})::int`.as('previous_notes'),
          sql<number>`count(*) FILTER (WHERE n.occurred_at < ${p.cur_from} AND n.is_positive)::int`.as('previous_positive'),
          sql<number>`count(*) FILTER (WHERE n.occurred_at < ${p.cur_from} AND n.is_priority)::int`.as('previous_priority'),
        ]).executeTakeFirstOrThrow(),

      db.selectFrom('note_categories as c')
        .leftJoin('notes as n', (join) => join.onRef('n.category_id', '=', 'c.id')
          .on('n.status', '=', 'active').on('n.resident_id', 'is not', null)
          .on('n.occurred_at', '>=', p.prev_from).on('n.occurred_at', '<', p.cur_to))
        .where('c.residence_id', '=', residenceId)
        .groupBy(['c.id', 'c.label', 'c.sort_order', 'c.is_active'])
        .having((eb) => eb.or([eb('c.is_active', '=', true), eb(eb.fn.count('n.id'), '>', 0)]))
        .select(['c.id', 'c.label',
          sql<number>`count(n.id) FILTER (WHERE n.occurred_at >= ${p.cur_from})::int`.as('count'),
          sql<number>`count(n.id) FILTER (WHERE n.occurred_at < ${p.cur_from})::int`.as('previous_count')])
        .orderBy('c.sort_order').orderBy('c.label').execute(),

      // Un point par jour (mois) ou par mois (année) ; « previous » : même rang dans la période précédente
      sql<{ bucket: string; total: number; previous: number }>`
        WITH buckets AS (
          SELECT g AS b, row_number() OVER (ORDER BY g) AS i
          FROM generate_series(${p.start_date}::timestamp, ${p.end_date}::timestamp - ${bucketStep}::interval, ${bucketStep}::interval) g
        ), cur AS (
          SELECT date_trunc(${bucketUnit}, occurred_at AT TIME ZONE ${tz}) AS b, count(*)::int AS n
          FROM notes WHERE residence_id = ${residenceId} AND status = 'active' AND resident_id IS NOT NULL
            AND occurred_at >= ${p.cur_from} AND occurred_at < ${p.cur_to} GROUP BY 1
        ), prev AS (
          SELECT date_trunc(${bucketUnit}, (occurred_at AT TIME ZONE ${tz}) + ${step}::interval) AS b, count(*)::int AS n
          FROM notes WHERE residence_id = ${residenceId} AND status = 'active' AND resident_id IS NOT NULL
            AND occurred_at >= ${p.prev_from} AND occurred_at < ${p.cur_from} GROUP BY 1
        )
        SELECT to_char(buckets.b, 'YYYY-MM-DD') AS bucket, coalesce(cur.n, 0) AS total, coalesce(prev.n, 0) AS previous
        FROM buckets LEFT JOIN cur ON cur.b = buckets.b LEFT JOIN prev ON prev.b = buckets.b
        ORDER BY buckets.i`.execute(db),

      // Par résident : actifs, et partis qui ont des notes sur la période
      sql<{
        id: string; first_name: string; last_name: string; room: string | null; status: string;
        notes: number; previous_notes: number; priority: number; previous_priority: number;
        falls: number; incidents: number; doses_not_given: number;
      }>`
        SELECT r.id, r.first_name, r.last_name, r.room, r.status,
          count(n.id) FILTER (WHERE n.occurred_at >= ${p.cur_from})::int AS notes,
          count(n.id) FILTER (WHERE n.occurred_at < ${p.cur_from})::int AS previous_notes,
          count(n.id) FILTER (WHERE n.occurred_at >= ${p.cur_from} AND n.is_priority)::int AS priority,
          count(n.id) FILTER (WHERE n.occurred_at < ${p.cur_from} AND n.is_priority)::int AS previous_priority,
          (SELECT count(*)::int FROM incidents i WHERE i.resident_id = r.id AND i.status <> 'cancelled' AND i.type = 'fall'
             AND i.occurred_at >= ${p.cur_from} AND i.occurred_at < ${p.cur_to}) AS falls,
          (SELECT count(*)::int FROM incidents i WHERE i.resident_id = r.id AND i.status <> 'cancelled'
             AND i.occurred_at >= ${p.cur_from} AND i.occurred_at < ${p.cur_to}) AS incidents,
          (SELECT count(*)::int FROM medication_administrations a WHERE a.resident_id = r.id AND a.status = 'active'
             AND a.outcome <> 'given' AND a.given_at >= ${p.cur_from} AND a.given_at < ${p.cur_to}) AS doses_not_given
        FROM residents r
        LEFT JOIN notes n ON n.resident_id = r.id AND n.status = 'active'
          AND n.occurred_at >= ${p.prev_from} AND n.occurred_at < ${p.cur_to}
        WHERE r.residence_id = ${residenceId}
        GROUP BY r.id
        HAVING r.status = 'actif' OR count(n.id) FILTER (WHERE n.occurred_at >= ${p.cur_from}) > 0
        ORDER BY r.last_name, r.first_name`.execute(db),

      sql<{
        active: number; admissions: number; previous_admissions: number; departures: number; previous_departures: number;
        average_stay: number | null;
      }>`
        SELECT count(*) FILTER (WHERE status = 'actif')::int AS active,
          count(*) FILTER (WHERE admitted_at >= ${p.start_date}::date AND admitted_at < ${p.end_date}::date)::int AS admissions,
          count(*) FILTER (WHERE admitted_at >= ${p.prev_date}::date AND admitted_at < ${p.start_date}::date)::int AS previous_admissions,
          count(*) FILTER (WHERE left_at >= ${p.start_date}::date AND left_at < ${p.end_date}::date)::int AS departures,
          count(*) FILTER (WHERE left_at >= ${p.prev_date}::date AND left_at < ${p.start_date}::date)::int AS previous_departures,
          round(avg(${p.today}::date - admitted_at) FILTER (WHERE status = 'actif' AND admitted_at IS NOT NULL))::int AS average_stay
        FROM residents WHERE residence_id = ${residenceId}`.execute(db),

      sql<{ band: string; count: number; average_age: number | null }>`
        WITH a AS (
          SELECT extract(year FROM age(${p.today}::date, birth_date))::int AS age
          FROM residents WHERE residence_id = ${residenceId} AND status = 'actif'
        )
        SELECT CASE WHEN age IS NULL THEN 'unknown' WHEN age < 75 THEN '<75' WHEN age < 85 THEN '75-84'
                    WHEN age < 95 THEN '85-94' ELSE '95+' END AS band,
               count(*)::int AS count,
               (SELECT round(avg(age)::numeric, 1)::float8 FROM a) AS average_age
        FROM a GROUP BY 1`.execute(db),

      // Résidents présents à la fin de chaque mois (12 mois finissant avec la période)
      sql<{ month: string; active: number }>`
        WITH months AS (
          SELECT g::date AS m FROM generate_series(
            date_trunc('month', ${p.end_date}::date - 1) - interval '11 months', date_trunc('month', ${p.end_date}::date - 1), interval '1 month') g
        )
        SELECT to_char(m, 'YYYY-MM') AS month,
          (SELECT count(*)::int FROM residents r WHERE r.residence_id = ${residenceId}
             AND coalesce(r.admitted_at, r.created_at::date) < (m + interval '1 month')::date
             AND (r.left_at IS NULL OR r.left_at >= (m + interval '1 month')::date)) AS active
        FROM months ORDER BY m`.execute(db),
    ]);

    const o = occupation.rows[0]!;
    const BANDS = ['<75', '75-84', '85-94', '95+', 'unknown'];
    // Hausse d'un résident : comparée à celle de toute la résidence, pour qu'une
    // hausse générale (plus de notes pour tout le monde, nouvelle installation)
    // ne signale pas chaque résident. Lissage : +1 par résident.
    const n = Math.max(1, perResident.rows.length);
    const overallNotes = (totals.notes + n) / (totals.previous_notes + n);
    const overallPriority = (totals.priority + n) / (totals.previous_priority + n);
    const growth = (cur: number, prev: number) => (cur + 1) / (prev + 1);
    const residents = perResident.rows.map((r) => {
      const flags: string[] = [];
      if (withIncidents && r.falls >= WATCH.repeatedFalls) flags.push('repeatedFalls');
      if (r.priority >= WATCH.priorityMin && r.priority > r.previous_priority
        && growth(r.priority, r.previous_priority) >= Math.max(1.5, WATCH.relative * overallPriority)) flags.push('priorityUp');
      if (r.notes >= WATCH.notesMin && growth(r.notes, r.previous_notes) >= Math.max(2, WATCH.relative * overallNotes)) flags.push('notesUp');
      if (withDoses && r.doses_not_given >= WATCH.dosesNotGiven) flags.push('dosesNotGiven');
      return {
        id: r.id, firstName: r.first_name, lastName: r.last_name, room: r.room, status: r.status,
        notes: r.notes, previousNotes: r.previous_notes, priority: r.priority, previousPriority: r.previous_priority,
        falls: withIncidents ? r.falls : null, incidents: withIncidents ? r.incidents : null,
        dosesNotGiven: withDoses ? r.doses_not_given : null, flags,
      };
    });

    await audit(db, { action: 'view', entity: 'residence_stats', userId: request.user.sub, residenceId, ip: request.ip,
      details: { period: p.unit, start: p.start_date } });

    return {
      period: periodBody(p),
      totals: {
        residents: o.active, notes: totals.notes, priority: totals.priority, positive: totals.positive,
        previousNotes: totals.previous_notes, previousPriority: totals.previous_priority, previousPositive: totals.previous_positive,
      },
      categories: categories.map((c) => ({ id: c.id, label: c.label, count: c.count, previousCount: c.previous_count })),
      timeline: timeline.rows,
      residents,
      occupation: {
        active: o.active, admissions: o.admissions, previousAdmissions: o.previous_admissions,
        departures: o.departures, previousDepartures: o.previous_departures,
        averageStayDays: o.average_stay,
        averageAge: ages.rows[0]?.average_age ?? null,
        ageBands: BANDS.map((band) => ({ band, count: ages.rows.find((a) => a.band === band)?.count ?? 0 })),
        monthly: monthly.rows,
      },
    };
  });

  app.get('/stats/incidents', {
    preHandler: requireRole(...SUPERVISOR_ROLES),
    schema: {
      querystring: Type.Object({ year: Type.Integer({ minimum: 2000, maximum: 2100 }) }),
      response: { 200: IncidentStatsBody },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const tz = await residenceTz(db, residenceId);
    const year = request.query.year;

    const [rows, atRisk, reviews] = await Promise.all([
      sql<{
        id: string; year: number; number: number; type: string; severity: string; status: string; location: string | null;
        month: number; hour: number; weekday: number; declared_at: Date; closed_at: Date | null;
      }>`
        SELECT id, year, number, type, severity, status, nullif(btrim(location), '') AS location,
          extract(month FROM occurred_at AT TIME ZONE ${tz})::int AS month,
          extract(hour FROM occurred_at AT TIME ZONE ${tz})::int AS hour,
          extract(isodow FROM occurred_at AT TIME ZONE ${tz})::int AS weekday,
          declared_at, closed_at
        FROM incidents WHERE residence_id = ${residenceId} AND year IN (${year}, ${year - 1}) AND status <> 'cancelled'`.execute(db),

      // Chutes répétées : sur les 90 derniers jours, quelle que soit l'année affichée
      sql<{
        id: string; first_name: string; last_name: string; room: string | null; falls: number; incidents: number; last_fall_at: Date;
      }>`
        SELECT r.id, r.first_name, r.last_name, r.room,
          count(*) FILTER (WHERE i.type = 'fall')::int AS falls, count(*)::int AS incidents,
          max(i.occurred_at) FILTER (WHERE i.type = 'fall') AS last_fall_at
        FROM incidents i JOIN residents r ON r.id = i.resident_id
        WHERE i.residence_id = ${residenceId} AND i.status <> 'cancelled' AND r.status = 'actif'
          AND i.occurred_at >= now() - make_interval(days => ${WATCH.riskDays})
        GROUP BY r.id
        HAVING count(*) FILTER (WHERE i.type = 'fall') >= ${WATCH.riskFalls}
        ORDER BY 5 DESC, 7 DESC`.execute(db),

      // Première analyse : première modification par une infirmière ou la responsable après la déclaration
      sql<{ id: string; reviewed_at: Date }>`
        SELECT l.entity_id AS id, min(l.at) AS reviewed_at
        FROM audit_log l JOIN users u ON u.id = l.user_id
        JOIN incidents i ON i.id = l.entity_id
        WHERE l.residence_id = ${residenceId} AND l.entity = 'incident' AND l.action IN ('update', 'close')
          AND u.role IN ('infirmiere', 'responsable') AND i.year = ${year}
        GROUP BY l.entity_id`.execute(db),
    ]);

    const cur = rows.rows.filter((r) => r.year === year);
    const prev = rows.rows.filter((r) => r.year === year - 1);
    const count = <T>(list: T[], pred: (r: T) => boolean) => list.filter(pred).length;
    const days = (from: Date, to: Date) => (to.getTime() - from.getTime()) / 86_400_000;
    const round1 = (n: number) => Math.round(n * 10) / 10;

    // Lieux : écrits librement ; regroupés sans tenir compte de la casse ni des espaces
    const locations = new Map<string, { label: string; count: number }>();
    let unspecified = 0;
    for (const r of cur) {
      if (!r.location) { unspecified += 1; continue; }
      const key = r.location.toLocaleLowerCase('fr').replace(/\s+/g, ' ');
      const entry = locations.get(key) ?? { label: r.location.replace(/\s+/g, ' '), count: 0 };
      entry.count += 1;
      locations.set(key, entry);
    }
    const sortedLocations = [...locations.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'fr'));
    const TOP = 8;

    const closed = cur.filter((r) => r.closed_at);
    const closeDays = closed.map((r) => days(r.declared_at, r.closed_at!)).sort((a, b) => a - b);
    const median = closeDays.length === 0 ? null
      : closeDays.length % 2 ? closeDays[(closeDays.length - 1) / 2]!
        : (closeDays[closeDays.length / 2 - 1]! + closeDays[closeDays.length / 2]!) / 2;
    const reviewDays = reviews.rows.flatMap((rv) => {
      const inc = cur.find((r) => r.id === rv.id);
      return inc ? [Math.max(0, days(inc.declared_at, rv.reviewed_at))] : [];
    });
    const now = new Date();
    const open = cur.filter((r) => r.status === 'declared' || r.status === 'reviewing')
      .map((r) => ({ ...r, age: Math.floor(days(r.declared_at, now)) }))
      .sort((a, b) => b.age - a.age);
    const avg = (list: number[]) => (list.length ? round1(list.reduce((s, n) => s + n, 0) / list.length) : null);

    await audit(db, { action: 'view', entity: 'incident_stats', userId: request.user.sub, residenceId, ip: request.ip, details: { year } });

    return {
      year,
      totals: {
        total: cur.length, previousTotal: prev.length,
        accidents: count(cur, (r) => isAccident(r.severity)), previousAccidents: count(prev, (r) => isAccident(r.severity)),
        falls: count(cur, (r) => r.type === 'fall'), previousFalls: count(prev, (r) => r.type === 'fall'),
        open: open.length,
      },
      byMonth: Array.from({ length: 12 }, (_, i) => ({
        month: i + 1, count: count(cur, (r) => r.month === i + 1), previous: count(prev, (r) => r.month === i + 1),
      })),
      bySeverity: SEVERITIES.map((severity) => ({ severity, count: count(cur, (r) => r.severity === severity) })),
      byType: INCIDENT_TYPES.map((type) => ({ type, count: count(cur, (r) => r.type === type), previous: count(prev, (r) => r.type === type) }))
        .sort((a, b) => b.count - a.count || b.previous - a.previous),
      byLocation: [
        ...sortedLocations.slice(0, TOP).map((l) => ({ location: l.label, count: l.count })),
        ...(unspecified ? [{ location: null, count: unspecified }] : []),
      ],
      otherLocations: sortedLocations.slice(TOP).reduce((s, l) => s + l.count, 0),
      byTimeOfDay: SLOTS.map((slot, i) => ({ slot, count: count(cur, (r) => Math.floor(r.hour / 6) === i) })),
      byWeekday: Array.from({ length: 7 }, (_, i) => ({ weekday: i + 1, count: count(cur, (r) => r.weekday === i + 1) })),
      atRisk: atRisk.rows.map((r) => ({
        id: r.id, firstName: r.first_name, lastName: r.last_name, room: r.room,
        falls: r.falls, incidents: r.incidents, lastFallAt: r.last_fall_at.toISOString(),
      })),
      delays: {
        closed: closed.length,
        averageDaysToClose: avg(closeDays),
        medianDaysToClose: median === null ? null : round1(median),
        averageDaysToReview: avg(reviewDays),
        open: open.length,
        openOverLimit: open.filter((r) => r.age > WATCH.openDays).length,
        oldestOpen: open.slice(0, 5).map((r) => ({
          id: r.id, year: r.year, number: r.number, type: r.type, status: r.status,
          declaredAt: r.declared_at.toISOString(), days: r.age,
        })),
      },
    };
  });
};
