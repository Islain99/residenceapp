// Formations d'une résidence (migration 0018).
//
// Tout le personnel (module Formations, consultation) :
//   GET  /trainings/mine                   mes formations : assignées, en cours, réussies, facultatives
//   GET  /trainings/:id                    suivre une formation : fichiers, quiz (sans les réponses), mon état
//   GET  /training-files/:id/url           adresse de lecture signée (PDF, audio, vidéo, document)
//   POST /training-files/:id/view          fichier consulté (la réussite suit automatiquement)
//   POST /trainings/:id/attempts           { answers } : correction par l'API
//   GET  /training-completions/:id/certificate   attestation PDF (la mienne ; la responsable : toutes)
//
// Responsable (module Formations, complet) :
//   GET  /trainings                        catalogue : formations de la résidence + plateforme, chiffres
//   GET  /trainings/tracking               tableau de suivi : personnes × formations assignées
//   GET  /trainings/:id/people             état de chaque personne pour une formation
//   GET  /trainings/:id/assignments        assignations
//   POST /trainings/:id/assignments        { userIds?, roles?, dueDays? }
//   POST /training-assignments/:id/remove
//   POST /trainings/:id/completions        { userId, completedAt, note? } : formation suivie ailleurs
//   POST /training-completions/:id/revoke  { reason }
//   GET  /users/:id/trainings              formations d'une personne
//   + édition (routes/training-editor.ts) : créer, fichiers, quiz, publier, retirer
//
// Une formation de la plateforme (catalogue commun) se suit et s'assigne
// dans toutes les résidences ; les résultats restent dans la résidence.
import { Type, type FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { FastifyRequest } from 'fastify';
import { sql } from 'kysely';
import { requireRole, residenceOf } from '../auth.js';
import { audit } from '../lib/audit.js';
import { certificatePdf } from '../lib/certificate.js';
import { badRequest, forbidden, HttpError, notFound } from '../lib/errors.js';
import { atLeast } from '../lib/features.js';
import { asLocale, pushIn } from '../lib/locale.js';
import type { Db } from '../lib/note-view.js';
import { transaction } from '../lib/rls.js';
import { DateOnly, IdParams, Nullable, Text, Uuid } from '../lib/schemas.js';
import type { Storage } from '../lib/storage.js';
import {
  addMonths, certificateCode, completeIfDone, personOf, residencePeople, TRAINING_ROLES, trainingStates,
  visibleIn, type Person, type PersonTraining,
} from '../lib/trainings.js';
import {
  fileUrl, QuestionBody, summaryQuery, toSummary, TrainingFileBody, TrainingSummary, trainingEditorRoutes,
  trainingFiles, trainingQuestions,
} from './training-editor.js';

const State = Type.Object({
  status: Type.String(),
  assigned: Type.Boolean(),
  dueAt: Nullable(Type.String()),
  completion: Nullable(Type.Object({
    id: Type.String(), completedAt: Type.String(), expiresAt: Nullable(Type.String()),
    score: Nullable(Type.Integer()), source: Type.String(),
  })),
  viewed: Type.Integer(),
  files: Type.Integer(),
  hasQuiz: Type.Boolean(),
  passed: Type.Boolean(),
  lastActivityAt: Nullable(Type.String()),
});

const MyTraining = Type.Object({ ...TrainingSummary.properties, state: State });

const TrainingView = Type.Object({
  ...TrainingSummary.properties,
  files: Type.Array(Type.Object({ ...TrainingFileBody.properties, viewed: Type.Boolean() })),
  questions: Type.Array(QuestionBody),
  state: State,
  lastAttempt: Nullable(Type.Object({ score: Type.Integer(), passed: Type.Boolean(), submittedAt: Type.String() })),
  canManage: Type.Boolean(),
});

const PersonBody = Type.Object({ id: Type.String(), firstName: Type.String(), lastName: Type.String(), role: Type.String() });

const toState = (s: PersonTraining | undefined) => s ? {
  status: s.status, assigned: s.assigned, dueAt: s.dueAt?.toISOString() ?? null,
  completion: s.completion ? {
    id: s.completion.id, completedAt: s.completion.completedAt.toISOString(),
    expiresAt: s.completion.expiresAt?.toISOString() ?? null, score: s.completion.score, source: s.completion.source,
  } : null,
  viewed: s.viewed, files: s.files, hasQuiz: s.hasQuiz, passed: s.passed,
  lastActivityAt: s.lastActivityAt?.toISOString() ?? null,
} : {
  status: 'available', assigned: false, dueAt: null, completion: null, viewed: 0, files: 0, hasQuiz: false,
  passed: false, lastActivityAt: null,
};

const toPerson = (p: Person) => ({ id: p.id, firstName: p.firstName, lastName: p.lastName, role: p.role });

// Ordre d'affichage : le plus urgent d'abord
const URGENCY: Record<string, number> = { expired: 0, overdue: 1, expiring: 2, in_progress: 3, todo: 4, available: 5, done: 6 };

export const trainingRoutes = (storage: Storage): FastifyPluginAsyncTypebox => async (app) => {
  const manager = requireRole('responsable');
  const anyone = requireRole('prepose', 'infirmiere', 'responsable');

  await app.register(trainingEditorRoutes({
    base: '/trainings', files: '/training-files', guard: manager, owner: residenceOf, storage, preview: false,
  }));

  async function me(request: FastifyRequest): Promise<Person> {
    const person = await personOf(request.db, residenceOf(request), request.user.sub);
    if (!person) throw forbidden();
    return person;
  }

  async function canManage(request: FastifyRequest) {
    if (request.user.role !== 'responsable') return false;
    const features = await app.features.forUser(residenceOf(request), request.user.sub, 'responsable');
    return atLeast(features.trainings, 'full');
  }

  // Formation visible dans la résidence ; brouillons et formations retirées
  // seulement pour la responsable (et les retirées pour qui a un historique)
  async function visible(request: FastifyRequest, id: string, trx: Db = request.db) {
    const residenceId = residenceOf(request);
    const t = await trx.selectFrom('trainings as t').select(['t.id', 't.residence_id', 't.status', 't.passing_score', 't.title'])
      .where('t.id', '=', id).where(visibleIn(residenceId)).executeTakeFirst();
    if (!t) throw notFound('Formation introuvable.');
    if (t.status !== 'published' && !(t.residence_id && await canManage(request))) {
      if (t.status === 'draft' || t.residence_id === null) throw notFound('Formation introuvable.');
    }
    return t;
  }

  // ---------------------------------------------------------------
  // Tout le personnel
  // ---------------------------------------------------------------
  app.get('/trainings/mine', {
    preHandler: anyone,
    schema: { response: { 200: Type.Array(MyTraining) } },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const person = await me(request);
    const published = await summaryQuery(db).where(visibleIn(residenceId)).where('t.status', '=', 'published').execute();
    const states = (await trainingStates(db, residenceId, [person])).get(person.id) ?? [];
    const byId = new Map(states.map((s) => [s.trainingId, s]));
    // Formations publiées + celles retirées depuis mais déjà réussies (historique)
    const extra = states.filter((s) => s.completion && !published.some((p) => p.id === s.trainingId)).map((s) => s.trainingId);
    const archived = extra.length ? await summaryQuery(db).where('t.id', 'in', extra).execute() : [];
    return [...published, ...archived]
      .map((t) => ({ ...toSummary(t), state: toState(byId.get(t.id)) }))
      .sort((a, b) => (URGENCY[a.state.status]! - URGENCY[b.state.status]!)
        || (a.state.dueAt ?? '9').localeCompare(b.state.dueAt ?? '9') || a.title.localeCompare(b.title, 'fr'));
  });

  app.get('/trainings/:id', {
    preHandler: anyone,
    schema: { params: IdParams, response: { 200: TrainingView } },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const t = await visible(request, request.params.id);
    const person = await me(request);
    const [summary, files, questions, states, lastAttempt, manage] = await Promise.all([
      summaryQuery(db).where('t.id', '=', t.id).executeTakeFirstOrThrow(),
      trainingFiles(db, t.id),
      trainingQuestions(db, t.id, false),
      trainingStates(db, residenceId, [person], { trainingIds: [t.id], includeAvailable: true }),
      db.selectFrom('training_attempts').select(['score', 'passed', 'submitted_at'])
        .where('residence_id', '=', residenceId).where('user_id', '=', person.id).where('training_id', '=', t.id)
        .orderBy('submitted_at', 'desc').executeTakeFirst(),
      canManage(request),
    ]);
    const state = states.get(person.id)?.find((s) => s.trainingId === t.id);
    const viewed = await db.selectFrom('training_progress').select('file_id').distinct()
      .where('residence_id', '=', residenceId).where('user_id', '=', person.id)
      .where('file_id', 'in', files.length ? files.map((f) => f.id) : ['00000000-0000-0000-0000-000000000000'])
      .$if(!!state?.cycleStart, (q) => q.where('viewed_at', '>=', state!.cycleStart!))
      .execute();
    const seen = new Set(viewed.map((v) => v.file_id));
    return {
      ...toSummary(summary),
      files: files.map((f) => ({ ...f, viewed: seen.has(f.id) })),
      questions,
      state: toState(state),
      lastAttempt: lastAttempt ? {
        score: lastAttempt.score, passed: lastAttempt.passed, submittedAt: lastAttempt.submitted_at.toISOString(),
      } : null,
      canManage: manage && t.residence_id !== null,
    };
  });

  async function visibleFile(request: FastifyRequest, id: string) {
    const f = await request.db.selectFrom('training_files')
      .select(['id', 'training_id', 'storage_key', 'file_name', 'mime_type', 'status', 'removed_at'])
      .where('id', '=', id).executeTakeFirst();
    if (!f || f.removed_at || f.status !== 'ready') throw notFound('Fichier introuvable.');
    const t = await visible(request, f.training_id);
    return { ...f, training: t };
  }

  app.get('/training-files/:id/url', {
    preHandler: anyone,
    schema: { params: IdParams, response: { 200: Type.Object({ url: Type.String(), expiresAt: Type.String() }) } },
  }, async (request) => fileUrl(storage, await visibleFile(request, request.params.id)));

  app.post('/training-files/:id/view', {
    preHandler: anyone,
    schema: {
      params: IdParams,
      response: { 200: Type.Object({ state: State, completionId: Nullable(Type.String()) }) },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const f = await visibleFile(request, request.params.id);
    if (f.training.status !== 'published') throw badRequest('training_not_published', 'Formation non publiée : aperçu seulement.');
    const person = await me(request);
    const completionId = await transaction(db, async (trx) => {
      await trx.insertInto('training_progress').values({ residence_id: residenceId, user_id: person.id, file_id: f.id })
        .onConflict((oc) => oc.doNothing()).execute();
      return completeIfDone(trx, residenceId, person, f.training_id);
    });
    const states = await trainingStates(db, residenceId, [person], { trainingIds: [f.training_id], includeAvailable: true });
    return { state: toState(states.get(person.id)?.[0]), completionId };
  });

  app.post('/trainings/:id/attempts', {
    preHandler: anyone,
    schema: {
      params: IdParams,
      body: Type.Object({ answers: Type.Array(Type.Integer({ minimum: 0, maximum: 5 }), { maxItems: 50 }) }),
      response: {
        201: Type.Object({
          score: Type.Integer(), passed: Type.Boolean(), passingScore: Type.Integer(),
          results: Type.Array(Type.Object({
            questionId: Type.String(), correct: Type.Boolean(),
            correctOption: Type.Optional(Type.Integer()), explanation: Type.Optional(Type.String()),
          })),
          completionId: Nullable(Type.String()),
          state: State,
        }),
      },
    },
  }, async (request, reply) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const t = await visible(request, request.params.id);
    if (t.status !== 'published') throw badRequest('training_not_published', 'Formation non publiée : aperçu seulement.');
    const person = await me(request);
    const questions = await trainingQuestions(db, t.id, true);
    if (!questions.length) throw badRequest('no_quiz', 'Cette formation n’a pas de questionnaire.');
    const answers = request.body.answers;
    if (answers.length !== questions.length) throw badRequest('answers_incomplete', 'Répondez à toutes les questions.');
    const before = (await trainingStates(db, residenceId, [person], { trainingIds: [t.id], includeAvailable: true })).get(person.id)?.[0];
    if (before && before.viewed < before.files) {
      throw badRequest('files_pending', 'Consultez d’abord tout le contenu de la formation.');
    }
    if (before?.status === 'done') throw badRequest('already_done', 'Formation déjà réussie.');
    const correct = questions.map((q, i) => answers[i] === q.correctOption);
    const score = Math.round((correct.filter(Boolean).length / questions.length) * 100);
    const passed = score >= t.passing_score;
    const completionId = await transaction(db, async (trx) => {
      const attempt = await trx.insertInto('training_attempts').values({
        residence_id: residenceId, user_id: person.id, training_id: t.id, answers: JSON.stringify(answers), score, passed,
      }).returning('id').executeTakeFirstOrThrow();
      return passed ? completeIfDone(trx, residenceId, person, t.id, { id: attempt.id, score }) : null;
    });
    const state = (await trainingStates(db, residenceId, [person], { trainingIds: [t.id], includeAvailable: true })).get(person.id)?.[0];
    return reply.code(201).send({
      score, passed, passingScore: t.passing_score,
      // Les bonnes réponses et les explications : seulement après une réussite
      results: questions.map((q, i) => ({
        questionId: q.id, correct: correct[i]!,
        ...(passed ? { correctOption: q.correctOption!, explanation: q.explanation ?? '' } : {}),
      })),
      completionId, state: toState(state),
    });
  });

  app.get('/training-completions/:id/certificate', {
    preHandler: anyone,
    schema: { params: IdParams },
  }, async (request, reply) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const c = await db.selectFrom('training_completions as c')
      .innerJoin('trainings as t', 't.id', 'c.training_id')
      .innerJoin('users as u', 'u.id', 'c.user_id')
      .innerJoin('residences as r', 'r.id', 'c.residence_id')
      .select(['c.id', 'c.user_id', 'c.completed_at', 'c.expires_at', 'c.score', 'c.source', 'c.certificate_code',
        'c.revoked_at', 't.title', 'u.first_name', 'u.last_name', 'r.name as residence', 'r.timezone'])
      .where('c.id', '=', request.params.id).where('c.residence_id', '=', residenceId).executeTakeFirst();
    if (!c || c.revoked_at) throw notFound('Attestation introuvable.');
    if (c.user_id !== request.user.sub && !(await canManage(request))) throw notFound('Attestation introuvable.');
    const viewer = await db.selectFrom('users').select('locale').where('id', '=', request.user.sub).executeTakeFirstOrThrow();
    const pdf = await certificatePdf({
      locale: asLocale(viewer.locale), person: `${c.first_name} ${c.last_name}`, training: c.title,
      residence: c.residence, completedAt: c.completed_at, expiresAt: c.expires_at, score: c.score,
      external: c.source === 'external', code: c.certificate_code, timezone: c.timezone,
    });
    await audit(db, { action: 'view', entity: 'training_certificate', entityId: c.id, userId: request.user.sub, residenceId, ip: request.ip });
    const name = `attestation-${c.title}-${c.last_name}`.normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-zA-Z0-9-]+/g, '-').replace(/-+/g, '-').slice(0, 120);
    return reply.header('content-type', 'application/pdf')
      .header('content-disposition', `attachment; filename="${name}.pdf"`)
      .header('cache-control', 'private, no-store')
      .send(Buffer.from(pdf));
  });

  // ---------------------------------------------------------------
  // Responsable
  // ---------------------------------------------------------------
  const Counts = Type.Object({
    assigned: Type.Integer(), done: Type.Integer(), inProgress: Type.Integer(), todo: Type.Integer(),
    overdue: Type.Integer(), expiring: Type.Integer(), expired: Type.Integer(),
  });
  const emptyCounts = () => ({ assigned: 0, done: 0, inProgress: 0, todo: 0, overdue: 0, expiring: 0, expired: 0 });
  const count = (c: ReturnType<typeof emptyCounts>, s: PersonTraining) => {
    if (s.assigned) c.assigned += 1;
    if (s.status === 'done') c.done += 1;
    else if (s.status === 'in_progress') c.inProgress += 1;
    else if (s.status === 'todo') c.todo += 1;
    else if (s.status === 'overdue') c.overdue += 1;
    else if (s.status === 'expiring') c.expiring += 1;
    else if (s.status === 'expired') c.expired += 1;
  };

  app.get('/trainings', {
    preHandler: manager,
    schema: { response: { 200: Type.Array(Type.Object({ ...TrainingSummary.properties, counts: Counts })) } },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const rows = await summaryQuery(db)
      .where((eb) => eb.or([eb('t.residence_id', '=', residenceId), eb.and([eb('t.residence_id', 'is', null), eb('t.status', '=', 'published')])]))
      .orderBy('t.title').execute();
    const people = await residencePeople(db, residenceId);
    const states = await trainingStates(db, residenceId, people);
    const counts = new Map<string, ReturnType<typeof emptyCounts>>();
    for (const list of states.values()) {
      for (const s of list) {
        const c = counts.get(s.trainingId) ?? emptyCounts();
        count(c, s);
        counts.set(s.trainingId, c);
      }
    }
    return rows.map((t) => ({ ...toSummary(t), counts: counts.get(t.id) ?? emptyCounts() }));
  });

  app.get('/trainings/tracking', {
    preHandler: manager,
    schema: {
      response: {
        200: Type.Object({
          trainings: Type.Array(Type.Object({ id: Type.String(), title: Type.String(), validityMonths: Nullable(Type.Integer()), scope: Type.String() })),
          people: Type.Array(Type.Object({
            person: PersonBody,
            items: Type.Array(Type.Object({
              trainingId: Type.String(), status: Type.String(), dueAt: Nullable(Type.String()),
              expiresAt: Nullable(Type.String()), completedAt: Nullable(Type.String()),
            })),
          })),
          totals: Counts,
        }),
      },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const people = await residencePeople(db, residenceId);
    const states = await trainingStates(db, residenceId, people);
    const totals = emptyCounts();
    const used = new Set<string>();
    const result = people.map((p) => {
      const items = (states.get(p.id) ?? []).filter((s) => s.assigned || s.completion);
      for (const s of items) {
        used.add(s.trainingId);
        count(totals, s);
      }
      return {
        person: toPerson(p),
        items: items.map((s) => ({
          trainingId: s.trainingId, status: s.status, dueAt: s.dueAt?.toISOString() ?? null,
          expiresAt: s.completion?.expiresAt?.toISOString() ?? null,
          completedAt: s.completion?.completedAt.toISOString() ?? null,
        })),
      };
    });
    const trainings = used.size
      ? await db.selectFrom('trainings').select(['id', 'title', 'validity_months', 'residence_id'])
        .where('id', 'in', [...used]).where('status', '=', 'published').orderBy('title').execute()
      : [];
    const shown = new Set(trainings.map((t) => t.id));
    return {
      trainings: trainings.map((t) => ({ id: t.id, title: t.title, validityMonths: t.validity_months, scope: t.residence_id ? 'residence' : 'platform' })),
      people: result.map((r) => ({ ...r, items: r.items.filter((i) => shown.has(i.trainingId)) })),
      totals,
    };
  });

  app.get('/trainings/:id/people', {
    preHandler: manager,
    schema: {
      params: IdParams,
      response: { 200: Type.Array(Type.Object({ person: PersonBody, state: State, attempts: Type.Integer() })) },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const t = await visible(request, request.params.id);
    const people = await residencePeople(db, residenceId);
    const states = await trainingStates(db, residenceId, people, { trainingIds: [t.id] });
    const attempts = await db.selectFrom('training_attempts').select(['user_id', (eb) => eb.fn.countAll<string>().as('n')])
      .where('residence_id', '=', residenceId).where('training_id', '=', t.id).groupBy('user_id').execute();
    return people
      .map((p) => ({ person: toPerson(p), state: states.get(p.id)?.[0], attempts: Number(attempts.find((a) => a.user_id === p.id)?.n ?? 0) }))
      .filter((r) => r.state)
      .map((r) => ({ ...r, state: toState(r.state) }))
      .sort((a, b) => URGENCY[a.state.status]! - URGENCY[b.state.status]!);
  });

  const AssignmentBody = Type.Object({
    id: Type.String(),
    user: Nullable(PersonBody),
    role: Nullable(Type.String()),
    dueDays: Nullable(Type.Integer()),
    createdAt: Type.String(),
    createdBy: Type.Object({ id: Type.String(), firstName: Type.String(), lastName: Type.String() }),
  });

  async function assignments(db: Db, residenceId: string, trainingId: string) {
    const rows = await db.selectFrom('training_assignments as a')
      .leftJoin('users as u', 'u.id', 'a.user_id')
      .innerJoin('users as c', 'c.id', 'a.created_by')
      .select(['a.id', 'a.user_id', 'a.role', 'a.due_days', 'a.created_at', 'u.first_name', 'u.last_name', 'u.role as user_role',
        'c.id as c_id', 'c.first_name as c_first', 'c.last_name as c_last'])
      .where('a.residence_id', '=', residenceId).where('a.training_id', '=', trainingId).where('a.removed_at', 'is', null)
      .orderBy('a.role').orderBy('u.last_name').execute();
    return rows.map((a) => ({
      id: a.id,
      user: a.user_id ? { id: a.user_id, firstName: a.first_name!, lastName: a.last_name!, role: a.user_role! } : null,
      role: a.role, dueDays: a.due_days, createdAt: a.created_at.toISOString(),
      createdBy: { id: a.c_id, firstName: a.c_first, lastName: a.c_last },
    }));
  }

  app.get('/trainings/:id/assignments', {
    preHandler: manager,
    schema: { params: IdParams, response: { 200: Type.Array(AssignmentBody) } },
  }, async (request) => {
    const t = await visible(request, request.params.id);
    return assignments(request.db, residenceOf(request), t.id);
  });

  app.post('/trainings/:id/assignments', {
    preHandler: manager,
    schema: {
      params: IdParams,
      body: Type.Object({
        userIds: Type.Optional(Type.Array(Uuid, { maxItems: 500 })),
        roles: Type.Optional(Type.Array(Type.Union(TRAINING_ROLES.map((r) => Type.Literal(r))), { maxItems: 3 })),
        dueDays: Type.Optional(Nullable(Type.Integer({ minimum: 0, maximum: 730 }))),
      }),
      response: { 201: Type.Array(AssignmentBody) },
    },
  }, async (request, reply) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const userIds = [...new Set(request.body.userIds ?? [])];
    const roles = [...new Set(request.body.roles ?? [])];
    if (!userIds.length && !roles.length) throw badRequest('assignment_empty', 'Choisissez au moins une personne ou un rôle.');
    const notifyIds = await transaction(db, async (trx) => {
      const t = await visible(request, request.params.id, trx);
      if (t.status !== 'published') throw badRequest('training_not_published', 'Publiez la formation avant de l’assigner.');
      if (userIds.length) {
        const found = await trx.selectFrom('users').select('id')
          .where('residence_id', '=', residenceId).where('id', 'in', userIds).where('is_active', '=', true)
          .where('role', '<>', 'intervenant').execute();
        if (found.length !== userIds.length) throw badRequest('invalid_user', 'Personne introuvable dans la résidence.');
      }
      const created: string[] = [];
      for (const userId of userIds) {
        const row = await trx.insertInto('training_assignments').values({
          residence_id: residenceId, training_id: t.id, user_id: userId, due_days: request.body.dueDays ?? null,
          created_by: request.user.sub,
        }).onConflict((oc) => oc.columns(['residence_id', 'training_id', 'user_id']).where('removed_at', 'is', null).where('user_id', 'is not', null).doNothing())
          .returning('id').executeTakeFirst();
        if (row) created.push(row.id);
      }
      for (const role of roles) {
        const row = await trx.insertInto('training_assignments').values({
          residence_id: residenceId, training_id: t.id, role, due_days: request.body.dueDays ?? null,
          created_by: request.user.sub,
        }).onConflict((oc) => oc.columns(['residence_id', 'training_id', 'role']).where('removed_at', 'is', null).where('role', 'is not', null).doNothing())
          .returning('id').executeTakeFirst();
        if (row) created.push(row.id);
      }
      if (!created.length) throw new HttpError(409, 'already_assigned', 'Déjà assignée à ces personnes ou à ces rôles.');
      await audit(trx, {
        action: 'assign', entity: 'training', entityId: t.id, userId: request.user.sub, residenceId, ip: request.ip,
        details: { users: userIds.length, roles: roles.join(','), dueDays: request.body.dueDays ?? null },
      });
      // Avis aux personnes concernées qui n'ont pas déjà réussi la formation
      const targets = await trx.selectFrom('users').select('id')
        .where('residence_id', '=', residenceId).where('is_active', '=', true)
        .where((eb) => eb.or([
          ...(userIds.length ? [eb('id', 'in', userIds)] : []),
          ...(roles.length ? [eb('role', 'in', roles)] : []),
        ])).execute();
      const people = await residencePeople(trx, residenceId);
      const states = await trainingStates(trx, residenceId, people.filter((p) => targets.some((x) => x.id === p.id)), { trainingIds: [t.id] });
      const ids = targets.map((x) => x.id).filter((id) => id !== request.user.sub && states.get(id)?.[0]?.status !== 'done');
      for (const id of ids) {
        await trx.insertInto('training_reminders').values({
          residence_id: residenceId, user_id: id, training_id: t.id, kind: 'assigned', cycle: created[0]!,
        }).onConflict((oc) => oc.doNothing()).execute();
      }
      return ids;
    });
    app.notifier.notify(notifyIds, 'trainings', {
      text: pushIn((x) => x.trainingAssigned), url: `/formations/${request.params.id}`, tag: `training-${request.params.id}`,
    });
    return reply.code(201).send(await assignments(db, residenceId, request.params.id));
  });

  app.post('/training-assignments/:id/remove', {
    preHandler: manager,
    schema: { params: IdParams },
  }, async (request, reply) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const removed = await db.updateTable('training_assignments')
      .set({ removed_at: new Date(), removed_by: request.user.sub })
      .where('id', '=', request.params.id).where('residence_id', '=', residenceId).where('removed_at', 'is', null)
      .returning(['id', 'training_id']).executeTakeFirst();
    if (!removed) throw notFound('Assignation introuvable.');
    await audit(db, {
      action: 'unassign', entity: 'training', entityId: removed.training_id, userId: request.user.sub, residenceId, ip: request.ip,
      details: { assignment: removed.id },
    });
    return reply.code(204).send();
  });

  app.post('/trainings/:id/completions', {
    preHandler: manager,
    schema: {
      params: IdParams,
      body: Type.Object({ userId: Uuid, completedAt: DateOnly, note: Type.Optional(Type.String({ maxLength: 500 })) }),
      response: { 201: Type.Object({ id: Type.String(), state: State }) },
    },
  }, async (request, reply) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const t = await visible(request, request.params.id);
    if (t.status !== 'published') throw badRequest('training_not_published', 'Formation non publiée.');
    const person = await personOf(db, residenceId, request.body.userId);
    if (!person) throw badRequest('invalid_user', 'Personne introuvable dans la résidence.');
    const residence = await db.selectFrom('residences').select('timezone').where('id', '=', residenceId).executeTakeFirstOrThrow();
    // Midi, heure de la résidence : la date reste la même partout
    const completedAt = (await sql<{ at: Date }>`SELECT (${request.body.completedAt}::date + time '12:00') AT TIME ZONE ${residence.timezone} AS at`
      .execute(db)).rows[0]!.at;
    if (completedAt.getTime() > Date.now() + 86_400_000) throw badRequest('date_in_future', 'La date ne peut pas être dans le futur.');
    const training = await db.selectFrom('trainings').select('validity_months').where('id', '=', t.id).executeTakeFirstOrThrow();
    const expiresAt = training.validity_months ? addMonths(completedAt, training.validity_months) : null;
    const id = await transaction(db, async (trx) => {
      const row = await trx.insertInto('training_completions').values({
        residence_id: residenceId, user_id: person.id, training_id: t.id, source: 'external', completed_at: completedAt,
        expires_at: expiresAt, note: request.body.note?.trim() ?? '', certificate_code: certificateCode(),
        recorded_by: request.user.sub,
      }).returning('id').executeTakeFirstOrThrow();
      await audit(trx, {
        action: 'record', entity: 'training_completion', entityId: row.id, userId: request.user.sub, residenceId, ip: request.ip,
        details: { training: t.id, user: person.id, completedAt: request.body.completedAt },
      });
      return row.id;
    });
    const states = await trainingStates(db, residenceId, [person], { trainingIds: [t.id], includeAvailable: true });
    return reply.code(201).send({ id, state: toState(states.get(person.id)?.[0]) });
  });

  app.post('/training-completions/:id/revoke', {
    preHandler: manager,
    schema: { params: IdParams, body: Type.Object({ reason: Text(500) }) },
  }, async (request, reply) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const reason = request.body.reason.trim();
    if (!reason) throw badRequest('reason_required', 'Motif obligatoire.');
    const done = await db.updateTable('training_completions')
      .set({ revoked_at: new Date(), revoked_by: request.user.sub, revoke_reason: reason })
      .where('id', '=', request.params.id).where('residence_id', '=', residenceId).where('revoked_at', 'is', null)
      .returning(['id', 'training_id', 'user_id']).executeTakeFirst();
    if (!done) throw notFound('Réussite introuvable.');
    await audit(db, {
      action: 'revoke', entity: 'training_completion', entityId: done.id, userId: request.user.sub, residenceId, ip: request.ip,
      details: { training: done.training_id, user: done.user_id },
    });
    return reply.code(204).send();
  });

  app.get('/users/:id/trainings', {
    preHandler: manager,
    schema: {
      params: IdParams,
      response: {
        200: Type.Object({
          person: PersonBody,
          trainings: Type.Array(Type.Object({ ...TrainingSummary.properties, state: State })),
        }),
      },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const person = await personOf(db, residenceId, request.params.id);
    if (!person) throw notFound('Personne introuvable.');
    const states = (await trainingStates(db, residenceId, [person])).get(person.id) ?? [];
    const rows = states.length ? await summaryQuery(db).where('t.id', 'in', states.map((s) => s.trainingId)).execute() : [];
    return {
      person: toPerson(person),
      trainings: rows.map((t) => ({ ...toSummary(t), state: toState(states.find((s) => s.trainingId === t.id)) }))
        .sort((a, b) => URGENCY[a.state.status]! - URGENCY[b.state.status]!),
    };
  });
};
