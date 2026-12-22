// Édition des formations : mêmes routes pour une résidence (responsable,
// module Formations en Complet) et pour le catalogue de la plateforme
// (administration de la plateforme). Seul change le propriétaire :
// l'id de la résidence, ou NULL pour la plateforme.
//
//   POST   {base}                      créer (brouillon)
//   GET    {base}/:id/edit             tout : fichiers, questions avec réponses
//   PATCH  {base}/:id                  titre, description, catégorie, validité, note de passage, durée
//   POST   {base}/:id/publish          publier (ou republier une formation retirée)
//   POST   {base}/:id/archive          retirer : plus assignable ni visible, l'historique reste
//   POST   {base}/:id/files            { fileName, size, mimeType, title } → adresse d'envoi signée
//   PUT    {base}/:id/files/order      { ids } : ordre des fichiers
//   PUT    {base}/:id/questions        { questions } : remplace le quiz
//   POST   {files}/:id/complete        après l'envoi : vérifie taille et type réel, rend visible
//   PATCH  {files}/:id                 { title }
//   POST   {files}/:id/remove          retirer un fichier (reste dans le stockage)
//   GET    {files}/:id/url             adresse de lecture signée (aperçu)
//
// Une formation de la plateforme se lit dans les résidences mais ne s'y
// modifie pas (403 platform_training).
import { randomUUID } from 'node:crypto';
import { Type, type FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { FastifyRequest, preHandlerHookHandler } from 'fastify';
import { sql } from 'kysely';
import { audit } from '../lib/audit.js';
import { badRequest, HttpError, notFound } from '../lib/errors.js';
import type { Db } from '../lib/note-view.js';
import { personOf } from '../lib/resident-ref.js';
import { IdParams, Nullable, Person, Text, Uuid } from '../lib/schemas.js';
import { transaction } from '../lib/rls.js';
import type { Storage } from '../lib/storage.js';
import {
  ACCEPTED_TYPES, cleanFileName, extensionOf, FILE_TYPES, sniffMatches, TRAINING_CATEGORIES,
} from '../lib/trainings.js';

export interface EditorScope {
  base: string;                                        // /trainings ou /platform/trainings
  files: string;                                       // /training-files ou /platform/training-files
  guard: preHandlerHookHandler;
  owner: (request: FastifyRequest) => string | null;   // résidence, ou null : plateforme
  storage: Storage;
  preview: boolean;                                    // GET {files}/:id/url (la résidence a sa propre route)
}

// ---------------------------------------------------------------------
// Corps des réponses
// ---------------------------------------------------------------------
export const TrainingFileBody = Type.Object({
  id: Type.String(),
  position: Type.Integer(),
  title: Type.String(),
  kind: Type.String(),
  fileName: Type.String(),
  mimeType: Type.String(),
  sizeBytes: Type.Number(),
  inline: Type.Boolean(),
});

export const QuestionBody = Type.Object({
  id: Type.String(),
  prompt: Type.String(),
  options: Type.Array(Type.String()),
  correctOption: Type.Optional(Type.Integer()),        // éditeur seulement
  explanation: Type.Optional(Type.String()),
});

export const TrainingSummary = Type.Object({
  id: Type.String(),
  scope: Type.Union([Type.Literal('residence'), Type.Literal('platform')]),
  title: Type.String(),
  description: Type.String(),
  category: Type.String(),
  status: Type.String(),
  validityMonths: Nullable(Type.Integer()),
  passingScore: Type.Integer(),
  estimatedMinutes: Nullable(Type.Integer()),
  fileCount: Type.Integer(),
  questionCount: Type.Integer(),
  kinds: Type.Array(Type.String()),
  updatedAt: Type.String(),
  publishedAt: Nullable(Type.String()),
});

export const TrainingEditBody = Type.Object({
  ...TrainingSummary.properties,
  files: Type.Array(TrainingFileBody),
  questions: Type.Array(QuestionBody),
  createdBy: Person,
  updatedBy: Person,
});

const TrainingInput = Type.Object({
  title: Text(200),
  description: Type.Optional(Type.String({ maxLength: 5000 })),
  category: Type.Optional(Type.Union(TRAINING_CATEGORIES.map((c) => Type.Literal(c)))),
  validityMonths: Type.Optional(Nullable(Type.Integer({ minimum: 1, maximum: 120 }))),
  passingScore: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  estimatedMinutes: Type.Optional(Nullable(Type.Integer({ minimum: 1, maximum: 1440 }))),
});

const QuestionInput = Type.Object({
  prompt: Text(1000),
  options: Type.Array(Text(300), { minItems: 2, maxItems: 6 }),
  correctOption: Type.Integer({ minimum: 0, maximum: 5 }),
  explanation: Type.Optional(Type.String({ maxLength: 1000 })),
});

// ---------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------
export function summaryQuery(db: Db) {
  return db.selectFrom('trainings as t')
    .select((eb) => [
      't.id', 't.residence_id', 't.title', 't.description', 't.category', 't.status', 't.validity_months',
      't.passing_score', 't.estimated_minutes', 't.updated_at', 't.published_at', 't.created_by', 't.updated_by',
      eb.selectFrom('training_files as f').select(eb.fn.countAll<string>().as('n'))
        .whereRef('f.training_id', '=', 't.id').where('f.status', '=', 'ready').where('f.removed_at', 'is', null)
        .as('file_count'),
      eb.selectFrom('training_questions as q').select(eb.fn.countAll<string>().as('n'))
        .whereRef('q.training_id', '=', 't.id').where('q.removed_at', 'is', null)
        .as('question_count'),
      sql<string[]>`coalesce((SELECT array_agg(DISTINCT f.kind) FROM training_files f
        WHERE f.training_id = t.id AND f.status = 'ready' AND f.removed_at IS NULL), '{}')`.as('kinds'),
    ]);
}

type SummaryRow = Awaited<ReturnType<ReturnType<typeof summaryQuery>['executeTakeFirstOrThrow']>>;

export const toSummary = (t: SummaryRow) => ({
  id: t.id, scope: t.residence_id ? 'residence' as const : 'platform' as const,
  title: t.title, description: t.description, category: t.category, status: t.status,
  validityMonths: t.validity_months, passingScore: t.passing_score, estimatedMinutes: t.estimated_minutes,
  fileCount: Number(t.file_count ?? 0), questionCount: Number(t.question_count ?? 0), kinds: t.kinds ?? [],
  updatedAt: t.updated_at.toISOString(), publishedAt: t.published_at?.toISOString() ?? null,
});

export async function trainingFiles(db: Db, trainingId: string) {
  const rows = await db.selectFrom('training_files')
    .select(['id', 'position', 'title', 'kind', 'file_name', 'mime_type', 'size_bytes'])
    .where('training_id', '=', trainingId).where('status', '=', 'ready').where('removed_at', 'is', null)
    .orderBy('position').orderBy('uploaded_at').execute();
  return rows.map((f) => ({
    id: f.id, position: f.position, title: f.title, kind: f.kind, fileName: f.file_name, mimeType: f.mime_type,
    sizeBytes: Number(f.size_bytes), inline: FILE_TYPES[f.mime_type]?.inline ?? false,
  }));
}

export async function trainingQuestions(db: Db, trainingId: string, withAnswers: boolean) {
  const rows = await db.selectFrom('training_questions')
    .select(['id', 'prompt', 'options', 'correct_option', 'explanation'])
    .where('training_id', '=', trainingId).where('removed_at', 'is', null).orderBy('position').execute();
  return rows.map((q) => ({
    id: q.id, prompt: q.prompt, options: q.options as string[],
    ...(withAnswers ? { correctOption: q.correct_option, explanation: q.explanation } : {}),
  }));
}

async function editBody(db: Db, id: string) {
  const t = await summaryQuery(db).where('t.id', '=', id).executeTakeFirstOrThrow();
  const people = await db.selectFrom('users').select(['id', 'first_name', 'last_name'])
    .where('id', 'in', [t.created_by, t.updated_by]).execute();
  const who = (uid: string) => {
    const u = people.find((p) => p.id === uid);
    return personOf(uid, u?.first_name ?? null, u?.last_name ?? null)!;
  };
  return {
    ...toSummary(t),
    files: await trainingFiles(db, id),
    questions: await trainingQuestions(db, id, true),
    createdBy: who(t.created_by), updatedBy: who(t.updated_by),
  };
}

// Adresse de lecture signée d'un fichier
export async function fileUrl(storage: Storage, f: { storage_key: string; file_name: string; mime_type: string }) {
  const expiresInSeconds = 3 * 3600;   // une longue vidéo, avec des pauses
  const url = await storage.downloadUrl(f.storage_key, {
    fileName: f.file_name, contentType: f.mime_type,
    inline: FILE_TYPES[f.mime_type]?.inline ?? false, expiresInSeconds,
  });
  return { url, expiresAt: new Date(Date.now() + expiresInSeconds * 1000).toISOString() };
}

// ---------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------
export const trainingEditorRoutes = (scope: EditorScope): FastifyPluginAsyncTypebox => async (app) => {
  const { base, files, guard, owner, storage } = scope;
  const maxBytes = app.config.TRAINING_FILE_MAX_MB * 1024 * 1024;

  // Formation du propriétaire (résidence ou plateforme), sinon 404 / 403
  async function owned(request: FastifyRequest, id: string, trx: Db = request.db) {
    const t = await trx.selectFrom('trainings').select(['id', 'residence_id', 'status'])
      .where('id', '=', id).executeTakeFirst();
    const mine = owner(request);
    if (!t) throw notFound('Formation introuvable.');
    if (t.residence_id !== mine) {
      if (mine && t.residence_id === null) {
        throw new HttpError(403, 'platform_training', 'Formation du catalogue de la plateforme : elle ne se modifie pas ici.');
      }
      throw notFound('Formation introuvable.');
    }
    return t;
  }

  async function ownedFile(request: FastifyRequest, id: string, trx: Db = request.db) {
    const f = await trx.selectFrom('training_files')
      .select(['id', 'training_id', 'storage_key', 'file_name', 'mime_type', 'size_bytes', 'status', 'removed_at'])
      .where('id', '=', id).executeTakeFirst();
    if (!f || f.removed_at) throw notFound('Fichier introuvable.');
    await owned(request, f.training_id, trx);
    return f;
  }

  const log = (request: FastifyRequest, trx: Db, action: string, entity: string, entityId: string, details?: Record<string, string | number | boolean | null>) =>
    audit(trx, { action, entity, entityId, userId: request.user.sub, residenceId: owner(request), ip: request.ip, ...(details ? { details } : {}) });

  const touch = (trx: Db, id: string, userId: string) =>
    trx.updateTable('trainings').set({ updated_at: new Date(), updated_by: userId }).where('id', '=', id).execute();

  app.post(base, {
    preHandler: guard,
    schema: { body: TrainingInput, response: { 201: TrainingEditBody } },
  }, async (request, reply) => {
    const { db } = request;
    const b = request.body;
    const title = b.title.trim();
    if (!title) throw badRequest('invalid_title', 'Titre obligatoire.');
    const id = await transaction(db, async (trx) => {
      const row = await trx.insertInto('trainings').values({
        residence_id: owner(request), title, description: b.description?.trim() ?? '', category: b.category ?? 'other',
        validity_months: b.validityMonths ?? null, passing_score: b.passingScore ?? 80,
        estimated_minutes: b.estimatedMinutes ?? null, created_by: request.user.sub, updated_by: request.user.sub,
      }).returning('id').executeTakeFirstOrThrow();
      await log(request, trx, 'create', 'training', row.id, { title });
      return row.id;
    });
    return reply.code(201).send(await editBody(db, id));
  });

  app.get(`${base}/:id/edit`, {
    preHandler: guard,
    schema: { params: IdParams, response: { 200: TrainingEditBody } },
  }, async (request) => {
    const { db } = request;
    await owned(request, request.params.id);
    return editBody(db, request.params.id);
  });

  app.patch(`${base}/:id`, {
    preHandler: guard,
    schema: { params: IdParams, body: Type.Partial(TrainingInput, { minProperties: 1 }), response: { 200: TrainingEditBody } },
  }, async (request) => {
    const { db } = request;
    const b = request.body;
    if (b.title !== undefined && !b.title.trim()) throw badRequest('invalid_title', 'Titre obligatoire.');
    await transaction(db, async (trx) => {
      await owned(request, request.params.id, trx);
      await trx.updateTable('trainings').set({
        ...(b.title !== undefined ? { title: b.title.trim() } : {}),
        ...(b.description !== undefined ? { description: b.description.trim() } : {}),
        ...(b.category !== undefined ? { category: b.category } : {}),
        ...(b.validityMonths !== undefined ? { validity_months: b.validityMonths } : {}),
        ...(b.passingScore !== undefined ? { passing_score: b.passingScore } : {}),
        ...(b.estimatedMinutes !== undefined ? { estimated_minutes: b.estimatedMinutes } : {}),
        updated_at: new Date(), updated_by: request.user.sub,
      }).where('id', '=', request.params.id).execute();
      await log(request, trx, 'update', 'training', request.params.id, { fields: Object.keys(b).join(',') });
    });
    return editBody(db, request.params.id);
  });

  app.post(`${base}/:id/publish`, {
    preHandler: guard,
    schema: { params: IdParams, response: { 200: TrainingEditBody } },
  }, async (request) => {
    const { db } = request;
    await transaction(db, async (trx) => {
      const t = await owned(request, request.params.id, trx);
      if (t.status === 'published') throw badRequest('already_published', 'Cette formation est déjà publiée.');
      const content = await summaryQuery(trx).where('t.id', '=', t.id).executeTakeFirstOrThrow();
      if (Number(content.file_count) === 0 && Number(content.question_count) === 0) {
        throw badRequest('training_empty', 'Ajoutez au moins un fichier ou une question avant de publier.');
      }
      await trx.updateTable('trainings').set({
        status: 'published', published_at: sql<Date>`coalesce(published_at, now())`, archived_at: null,
        updated_at: new Date(), updated_by: request.user.sub,
      }).where('id', '=', t.id).execute();
      await log(request, trx, 'publish', 'training', t.id);
    });
    return editBody(db, request.params.id);
  });

  app.post(`${base}/:id/archive`, {
    preHandler: guard,
    schema: { params: IdParams, response: { 200: TrainingEditBody } },
  }, async (request) => {
    const { db } = request;
    await transaction(db, async (trx) => {
      const t = await owned(request, request.params.id, trx);
      if (t.status === 'archived') throw badRequest('already_archived', 'Cette formation est déjà retirée.');
      await trx.updateTable('trainings').set({
        status: 'archived', archived_at: new Date(), updated_at: new Date(), updated_by: request.user.sub,
      }).where('id', '=', t.id).execute();
      await log(request, trx, 'archive', 'training', t.id);
    });
    return editBody(db, request.params.id);
  });

  // Envoi d'un fichier : l'API réserve la place et signe l'adresse ; le
  // navigateur envoie ensuite le fichier directement dans le stockage.
  app.post(`${base}/:id/files`, {
    preHandler: guard,
    schema: {
      params: IdParams,
      body: Type.Object({
        fileName: Type.String({ minLength: 1, maxLength: 255 }),
        size: Type.Integer({ minimum: 1 }),
        mimeType: Type.String({ maxLength: 120 }),
        title: Type.Optional(Type.String({ maxLength: 200 })),
      }),
      response: {
        201: Type.Object({
          fileId: Type.String(),
          upload: Type.Object({
            method: Type.Literal('PUT'), url: Type.String(), headers: Type.Record(Type.String(), Type.String()),
            expiresAt: Type.String(),
          }),
        }),
      },
    },
  }, async (request, reply) => {
    const { db } = request;
    const b = request.body;
    const type = FILE_TYPES[b.mimeType];
    if (!type) {
      throw badRequest('file_type_refused', 'Type de fichier refusé : PDF, Word, PowerPoint, Excel, MP3, M4A, WAV, OGG, MP4, WebM ou MOV.');
    }
    if (!type.extensions.includes(extensionOf(b.fileName))) {
      throw badRequest('file_type_refused', 'L’extension du fichier ne correspond pas à son type.');
    }
    if (b.size > maxBytes) {
      throw new HttpError(413, 'file_too_large', `Fichier trop volumineux : ${app.config.TRAINING_FILE_MAX_MB} Mo au maximum.`);
    }
    const fileName = cleanFileName(b.fileName);
    const title = b.title?.trim() || fileName.replace(/\.[a-z0-9]+$/i, '');
    const result = await transaction(db, async (trx) => {
      const t = await owned(request, request.params.id, trx);
      const key = `trainings/${t.residence_id ?? 'platform'}/${t.id}/${randomUUID()}.${extensionOf(fileName)}`;
      const position = await trx.selectFrom('training_files')
        .select((eb) => eb.fn.coalesce(eb.fn.max('position'), eb.val(-1)).as('max'))
        .where('training_id', '=', t.id).executeTakeFirstOrThrow();
      const row = await trx.insertInto('training_files').values({
        training_id: t.id, position: Number(position.max) + 1, title, kind: type.kind, storage_key: key,
        file_name: fileName, mime_type: b.mimeType, size_bytes: b.size, uploaded_by: request.user.sub,
      }).returning('id').executeTakeFirstOrThrow();
      return { fileId: row.id, key };
    });
    const upload = await storage.uploadTarget(result.key, b.mimeType, b.size);
    return reply.code(201).send({ fileId: result.fileId, upload });
  });

  app.post(`${files}/:id/complete`, {
    preHandler: guard,
    schema: { params: IdParams, response: { 200: TrainingFileBody } },
  }, async (request) => {
    const { db } = request;
    const f = await ownedFile(request, request.params.id);
    if (f.status === 'pending') {
      const size = await storage.size(f.storage_key);
      if (size === null) throw badRequest('upload_missing', 'Fichier non reçu : relancez l’envoi.');
      if (size !== Number(f.size_bytes)) throw badRequest('upload_incomplete', 'Fichier incomplet : relancez l’envoi.');
      const head = await storage.readStart(f.storage_key, 64);
      if (!sniffMatches(head, f.mime_type)) {
        throw badRequest('file_type_refused', 'Le contenu du fichier ne correspond pas à son type.');
      }
      await transaction(db, async (trx) => {
        await trx.updateTable('training_files').set({ status: 'ready', ready_at: new Date() })
          .where('id', '=', f.id).where('status', '=', 'pending').execute();
        await touch(trx, f.training_id, request.user.sub);
        await log(request, trx, 'create', 'training_file', f.id, {
          training: f.training_id, type: f.mime_type, size: Number(f.size_bytes),
        });
      });
    }
    const list = await trainingFiles(db, f.training_id);
    return list.find((x) => x.id === f.id)!;
  });

  app.patch(`${files}/:id`, {
    preHandler: guard,
    schema: { params: IdParams, body: Type.Object({ title: Text(200) }), response: { 200: TrainingFileBody } },
  }, async (request) => {
    const { db } = request;
    const title = request.body.title.trim();
    if (!title) throw badRequest('invalid_title', 'Titre obligatoire.');
    const f = await ownedFile(request, request.params.id);
    await transaction(db, async (trx) => {
      await trx.updateTable('training_files').set({ title }).where('id', '=', f.id).execute();
      await touch(trx, f.training_id, request.user.sub);
    });
    const list = await trainingFiles(db, f.training_id);
    const file = list.find((x) => x.id === f.id);
    if (!file) throw notFound('Fichier introuvable.');
    return file;
  });

  app.post(`${files}/:id/remove`, {
    preHandler: guard,
    schema: { params: IdParams },
  }, async (request, reply) => {
    const { db } = request;
    const f = await ownedFile(request, request.params.id);
    await transaction(db, async (trx) => {
      await trx.updateTable('training_files').set({ removed_at: new Date(), removed_by: request.user.sub })
        .where('id', '=', f.id).execute();
      await touch(trx, f.training_id, request.user.sub);
      if (f.status === 'ready') await log(request, trx, 'remove', 'training_file', f.id, { training: f.training_id });
    });
    return reply.code(204).send();
  });

  if (scope.preview) app.get(`${files}/:id/url`, {
    preHandler: guard,
    schema: { params: IdParams, response: { 200: Type.Object({ url: Type.String(), expiresAt: Type.String() }) } },
  }, async (request) => {
    const f = await ownedFile(request, request.params.id);
    if (f.status !== 'ready') throw notFound('Fichier introuvable.');
    return fileUrl(storage, f);
  });

  app.put(`${base}/:id/files/order`, {
    preHandler: guard,
    schema: { params: IdParams, body: Type.Object({ ids: Type.Array(Uuid, { maxItems: 200 }) }), response: { 200: Type.Array(TrainingFileBody) } },
  }, async (request) => {
    const { db } = request;
    await transaction(db, async (trx) => {
      const t = await owned(request, request.params.id, trx);
      const current = await trx.selectFrom('training_files').select('id')
        .where('training_id', '=', t.id).where('status', '=', 'ready').where('removed_at', 'is', null).execute();
      const ids = request.body.ids;
      if (ids.length !== current.length || new Set(ids).size !== ids.length || !current.every((c) => ids.includes(c.id))) {
        throw badRequest('invalid_order', 'La liste doit contenir chaque fichier une fois.');
      }
      for (const [position, id] of ids.entries()) {
        await trx.updateTable('training_files').set({ position }).where('id', '=', id).execute();
      }
      await touch(trx, t.id, request.user.sub);
    });
    return trainingFiles(db, request.params.id);
  });

  app.put(`${base}/:id/questions`, {
    preHandler: guard,
    schema: {
      params: IdParams,
      body: Type.Object({ questions: Type.Array(QuestionInput, { maxItems: 50 }) }),
      response: { 200: TrainingEditBody },
    },
  }, async (request) => {
    const { db } = request;
    const questions = request.body.questions.map((q) => ({
      prompt: q.prompt.trim(), options: q.options.map((o) => o.trim()), correctOption: q.correctOption,
      explanation: q.explanation?.trim() ?? '',
    }));
    for (const q of questions) {
      if (!q.prompt || q.options.some((o) => !o)) throw badRequest('invalid_question', 'Chaque question et chaque choix doivent avoir un texte.');
      if (q.correctOption >= q.options.length) throw badRequest('invalid_question', 'La bonne réponse doit être un des choix.');
    }
    await transaction(db, async (trx) => {
      const t = await owned(request, request.params.id, trx);
      if (t.status === 'published' && questions.length === 0) {
        const files = await trx.selectFrom('training_files').select('id')
          .where('training_id', '=', t.id).where('status', '=', 'ready').where('removed_at', 'is', null).executeTakeFirst();
        if (!files) throw badRequest('training_empty', 'Une formation publiée doit garder au moins un fichier ou une question.');
      }
      await trx.updateTable('training_questions').set({ removed_at: new Date() })
        .where('training_id', '=', t.id).where('removed_at', 'is', null).execute();
      for (const [position, q] of questions.entries()) {
        await trx.insertInto('training_questions').values({
          training_id: t.id, position, prompt: q.prompt, options: JSON.stringify(q.options),
          correct_option: q.correctOption, explanation: q.explanation,
        }).execute();
      }
      await touch(trx, t.id, request.user.sub);
      await log(request, trx, 'update', 'training_quiz', t.id, { questions: questions.length });
    });
    return editBody(db, request.params.id);
  });
};
