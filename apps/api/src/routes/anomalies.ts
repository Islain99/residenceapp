// Anomalies du pointage (responsable), par période de paie (lib/anomalies.ts).
//
//   GET  /timeclock/anomalies              ?period=AAAA-MM-JJ &status=open|closed|all &userId=
//                                          détecte (une fois par anomalie), puis liste
//   GET  /timeclock/anomalies/:id          une anomalie et son historique
//   POST /timeclock/anomalies/:id/resolve  { resolution: justified|accepted, note? }
//                                          justified : note obligatoire (motif)
//   POST /timeclock/anomalies/:id/dismiss  { note? }   fausse alerte
//   POST /timeclock/anomalies/:id/reopen   { note? }
//
// La détection est relancée à chaque consultation (anomalies, feuilles de
// temps) : une anomalie déjà connue n'est pas recréée (dedupe_key), ses
// paramètres sont mis à jour tant qu'elle est ouverte. Une anomalie ouverte
// qui n'est plus détectée (pointage corrigé) n'est plus listée.
// Seuls les employés qui pointent (module Pointage en Complet) sont analysés.
import { Type, type FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { FastifyRequest } from 'fastify';
import { sql } from 'kysely';
import { requireRole, residenceOf } from '../auth.js';
import type { Db } from '../db/index.js';
import { detectAnomalies, type DetectedAnomaly } from '../lib/anomalies.js';
import { audit } from '../lib/audit.js';
import { badRequest, HttpError, notFound } from '../lib/errors.js';
import { transaction } from '../lib/rls.js';
import { DateOnly, IdParams, Nullable, Text, Uuid } from '../lib/schemas.js';
import { iso } from './timeclock.js';
import { load, type PeriodData } from './timesheets.js';

const AnomalyBody = Type.Object({
  id: Type.String(),
  user: Type.Object({ id: Type.String(), firstName: Type.String(), lastName: Type.String() }),
  kind: Type.String(),
  severity: Type.String(),
  workDate: Type.String(),
  details: Type.Record(Type.String(), Type.Union([Type.String(), Type.Number(), Type.Null()])),
  status: Type.String(),                 // open, resolved, dismissed
  resolution: Nullable(Type.String()),   // justified, accepted, corrected
  resolutionNote: Nullable(Type.String()),
  resolvedBy: Nullable(Type.String()),
  resolvedAt: Nullable(Type.String()),
  detectedAt: Type.String(),
});

const EventBody = Type.Object({
  action: Type.String(), note: Nullable(Type.String()), actor: Nullable(Type.String()), at: Type.String(),
});

const ListBody = Type.Object({
  period: Type.Object({ start: Type.String(), end: Type.String(), previous: Type.String(), next: Type.String(), current: Type.Boolean() }),
  counts: Type.Object({ open: Type.Integer(), high: Type.Integer(), closed: Type.Integer() }),
  anomalies: Type.Array(AnomalyBody),
});

const NoteBody = Type.Object({ note: Type.Optional(Text(1000)) });

// Personnes qui pointent (le module peut être retiré à quelqu'un)
async function punchingStaff(request: FastifyRequest, data: PeriodData) {
  const residenceId = residenceOf(request);
  const levels = await Promise.all(data.staff.map((u) =>
    request.server.features.level(residenceId, u.id, u.role as 'prepose', 'timeclock')));
  return data.staff.filter((_, i) => levels[i] === 'full');
}

// Détection de la période et enregistrement des nouvelles anomalies. Rend
// les clés détectées (les anomalies ouvertes encore réelles).
export async function syncAnomalies(request: FastifyRequest, data: PeriodData): Promise<Set<string>> {
  const { db } = request;
  const residenceId = residenceOf(request);
  const staff = await punchingStaff(request, data);
  const ids = staff.map((u) => u.id);
  const first = ids.length === 0 ? [] : await db.selectFrom('time_punches')
    .select(['user_id', (eb) => eb.fn.min('at').as('first')])
    .where('user_id', 'in', ids).where('voided_at', 'is', null).groupBy('user_id').execute();
  const trackedSince = new Map(first.map((r) => [r.user_id, r.first as Date]));

  const detected: (DetectedAnomaly & { userId: string })[] = [];
  for (const u of staff) {
    const c = data.computed.get(u.id)!;
    for (const a of detectAnomalies({
      userId: u.id, sessions: c.sessions, issues: c.issues, punches: c.punches, shifts: c.shifts, days: c.sheet.days,
      rules: data.rules, settings: data.settings, timeZone: data.timeZone, period: data.period, now: data.now,
      trackedSince: trackedSince.get(u.id) ?? null,
    })) detected.push({ ...a, userId: u.id });
  }

  for (let i = 0; i < detected.length; i += 500) {
    const chunk = detected.slice(i, i + 500);
    const inserted = await db.insertInto('time_anomalies')
      .values(chunk.map((a) => ({
        residence_id: residenceId, user_id: a.userId, kind: a.kind, severity: a.severity, work_date: a.workDate,
        punch_id: a.punchId, shift_id: a.shiftId, details: JSON.stringify(a.details), dedupe_key: a.dedupeKey,
      })))
      .onConflict((oc) => oc.columns(['residence_id', 'dedupe_key'])
        .doUpdateSet((eb) => ({ details: eb.ref('excluded.details'), severity: eb.ref('excluded.severity') }))
        .where('time_anomalies.status', '=', 'open')
        .where(sql<boolean>`(time_anomalies.details, time_anomalies.severity) IS DISTINCT FROM (excluded.details, excluded.severity)`))
      .returning(['id', sql<boolean>`xmax = 0`.as('inserted')])
      .execute();
    const created = inserted.filter((r) => r.inserted);
    if (created.length > 0) {
      await db.insertInto('time_anomaly_events')
        .values(created.map((r) => ({ residence_id: residenceId, anomaly_id: r.id, action: 'detected' })))
        .execute();
    }
  }
  return new Set(detected.map((a) => a.dedupeKey));
}

// Anomalies de la période à montrer : ouvertes et encore détectées ; fermées
async function listAnomalies(db: Db, residenceId: string, period: { start: string; end: string }, keys: Set<string>,
  filter: { status: 'open' | 'closed' | 'all'; userId?: string }) {
  let query = db.selectFrom('time_anomalies as a')
    .innerJoin('users as u', 'u.id', 'a.user_id')
    .leftJoin('users as r', 'r.id', 'a.resolved_by')
    .select([
      'a.id', 'a.user_id', 'u.first_name', 'u.last_name', 'a.kind', 'a.severity', 'a.work_date', 'a.details', 'a.status',
      'a.resolution', 'a.resolution_note', 'a.resolved_at', 'a.detected_at', 'a.dedupe_key',
      'r.first_name as r_first', 'r.last_name as r_last',
    ])
    .where('a.residence_id', '=', residenceId)
    .where('a.work_date', '>=', period.start).where('a.work_date', '<=', period.end)
    .orderBy('a.work_date', 'desc').orderBy('u.last_name').orderBy('a.kind');
  if (filter.userId) query = query.where('a.user_id', '=', filter.userId);
  const rows = (await query.execute()).filter((a) => a.status !== 'open' || keys.has(a.dedupe_key));
  return rows.filter((a) => filter.status === 'all' || (filter.status === 'open') === (a.status === 'open'));
}

type Row = Awaited<ReturnType<typeof listAnomalies>>[number];
const toBody = (a: Row) => ({
  id: a.id,
  user: { id: a.user_id, firstName: a.first_name, lastName: a.last_name },
  kind: a.kind,
  severity: a.severity,
  workDate: a.work_date,
  details: a.details as Record<string, string | number | null>,
  status: a.status,
  resolution: a.resolution,
  resolutionNote: a.resolution_note,
  resolvedBy: a.r_first ? `${a.r_first} ${a.r_last}` : null,
  resolvedAt: a.resolved_at ? iso(a.resolved_at) : null,
  detectedAt: iso(a.detected_at),
});

const anomalyRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.get('/timeclock/anomalies', {
    preHandler: requireRole('responsable'),
    schema: {
      querystring: Type.Object({
        period: Type.Optional(DateOnly),
        status: Type.Optional(Type.Union([Type.Literal('open'), Type.Literal('closed'), Type.Literal('all')])),
        userId: Type.Optional(Uuid),
      }),
      response: { 200: ListBody },
    },
  }, async (request) => {
    const residenceId = residenceOf(request);
    const data = await load(request.db, residenceId, request.query.period);
    const keys = await syncAnomalies(request, data);
    const all = await listAnomalies(request.db, residenceId, data.period, keys, { status: 'all', userId: request.query.userId });
    const status = request.query.status ?? 'open';
    const open = all.filter((a) => a.status === 'open');
    return {
      period: data.period,
      counts: { open: open.length, high: open.filter((a) => a.severity === 'high').length, closed: all.length - open.length },
      anomalies: all.filter((a) => status === 'all' || (status === 'open') === (a.status === 'open')).map(toBody),
    };
  });

  app.get('/timeclock/anomalies/:id', {
    preHandler: requireRole('responsable'),
    schema: { params: IdParams, response: { 200: Type.Intersect([AnomalyBody, Type.Object({ events: Type.Array(EventBody) })]) } },
  }, async (request) => {
    const { db } = request;
    return { ...toBody(await one(db, residenceOf(request), request.params.id)), events: await events(db, request.params.id) };
  });

  // Changer l'état d'une anomalie (verrou sur la ligne : deux décisions en même temps)
  async function decide(request: FastifyRequest<{ Params: { id: string } }>, from: 'open' | 'closed',
    change: { status: 'resolved' | 'dismissed' | 'open'; resolution: 'justified' | 'accepted' | null; note: string | null },
    action: 'resolved' | 'dismissed' | 'reopened') {
    const { db } = request;
    const residenceId = residenceOf(request);
    await transaction(db, async (trx) => {
      const current = await trx.selectFrom('time_anomalies').select(['id', 'status', 'kind'])
        .where('id', '=', request.params.id).where('residence_id', '=', residenceId).forUpdate().executeTakeFirst();
      if (!current) throw notFound('Anomalie introuvable.');
      if (from === 'open' && current.status !== 'open') throw new HttpError(409, 'anomaly_not_open', 'Cette anomalie est déjà traitée.');
      if (from === 'closed' && current.status === 'open') throw new HttpError(409, 'anomaly_not_closed', 'Cette anomalie est encore ouverte.');
      const closing = change.status !== 'open';
      await trx.updateTable('time_anomalies').set({
        status: change.status,
        resolution: change.resolution,
        resolution_note: closing ? change.note : null,
        resolved_by: closing ? request.user.sub : null,
        resolved_at: closing ? new Date() : null,
      }).where('id', '=', current.id).execute();
      await trx.insertInto('time_anomaly_events').values({
        residence_id: residenceId, anomaly_id: current.id, action, note: change.note, actor_id: request.user.sub,
      }).execute();
      // Journal : la décision, jamais la note (peut contenir un motif personnel)
      await audit(trx, {
        action: 'update', entity: 'time_anomaly', entityId: current.id, userId: request.user.sub, residenceId, ip: request.ip,
        details: { kind: current.kind, status: change.status, resolution: change.resolution },
      });
    });
    return { ...toBody(await one(db, residenceId, request.params.id)), events: await events(db, request.params.id) };
  }

  const DecisionResponse = { 200: Type.Intersect([AnomalyBody, Type.Object({ events: Type.Array(EventBody) })]) };

  app.post('/timeclock/anomalies/:id/resolve', {
    preHandler: requireRole('responsable'),
    schema: {
      params: IdParams,
      body: Type.Object({
        resolution: Type.Union([Type.Literal('justified'), Type.Literal('accepted')]),
        note: Type.Optional(Text(1000)),
      }),
      response: DecisionResponse,
    },
  }, async (request) => {
    const note = request.body.note?.trim() || null;
    if (request.body.resolution === 'justified' && !note) throw badRequest('comment_required', 'Un motif est obligatoire.');
    return decide(request, 'open', { status: 'resolved', resolution: request.body.resolution, note }, 'resolved');
  });

  app.post('/timeclock/anomalies/:id/dismiss', {
    preHandler: requireRole('responsable'),
    schema: { params: IdParams, body: NoteBody, response: DecisionResponse },
  }, async (request) => decide(request, 'open', { status: 'dismissed', resolution: null, note: request.body.note?.trim() || null }, 'dismissed'));

  app.post('/timeclock/anomalies/:id/reopen', {
    preHandler: requireRole('responsable'),
    schema: { params: IdParams, body: NoteBody, response: DecisionResponse },
  }, async (request) => decide(request, 'closed', { status: 'open', resolution: null, note: request.body.note?.trim() || null }, 'reopened'));
};

async function one(db: Db, residenceId: string, id: string): Promise<Row> {
  const row = await db.selectFrom('time_anomalies as a')
    .innerJoin('users as u', 'u.id', 'a.user_id')
    .leftJoin('users as r', 'r.id', 'a.resolved_by')
    .select([
      'a.id', 'a.user_id', 'u.first_name', 'u.last_name', 'a.kind', 'a.severity', 'a.work_date', 'a.details', 'a.status',
      'a.resolution', 'a.resolution_note', 'a.resolved_at', 'a.detected_at', 'a.dedupe_key',
      'r.first_name as r_first', 'r.last_name as r_last',
    ])
    .where('a.id', '=', id).where('a.residence_id', '=', residenceId).executeTakeFirst();
  if (!row) throw notFound('Anomalie introuvable.');
  return row;
}

async function events(db: Db, anomalyId: string) {
  const rows = await db.selectFrom('time_anomaly_events as e')
    .leftJoin('users as a', 'a.id', 'e.actor_id')
    .select(['e.action', 'e.note', 'e.at', 'a.first_name', 'a.last_name'])
    .where('e.anomaly_id', '=', anomalyId).orderBy('e.at').orderBy('e.id').execute();
  return rows.map((e) => ({
    action: e.action, note: e.note, actor: e.first_name ? `${e.first_name} ${e.last_name}` : null, at: iso(e.at),
  }));
}

export default anomalyRoutes;
