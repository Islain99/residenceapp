// Export complet de la résidence (responsable seulement) : toutes ses données
// dans un fichier ZIP chiffré, par exemple à la fin du contrat. Contenu :
// lib/residence-export/build.ts.
//
//   GET  /residence-exports               les 20 derniers exports et leur état
//   POST /residence-exports               { password, includeMessaging, messagingReason?, includeTrainingFiles }
//        → 201 { export, archivePassword } : préparation lancée. Le mot de passe
//        du fichier n'est donné qu'ici ; il n'est enregistré nulle part.
//   GET  /residence-exports/:id/url       adresse de téléchargement (5 min), auditée
//   POST /residence-exports/:id/delete    supprime le fichier tout de suite
//
// Règles :
//   * Mot de passe du compte redemandé (lib/confirm-password.ts).
//   * Un export à la fois ; le fichier est supprimé après EXPORT_KEEP_DAYS.
//   * Les échanges privés entre employés : seulement sur demande, avec un
//     motif inscrit au journal, comme la consultation d'une conversation.
//   * Jamais en accès d'assistance (auth.ts).
import { randomUUID } from 'node:crypto';
import { Type, type FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { sql } from 'kysely';
import { requireRole, residenceOf } from '../auth.js';
import { audit } from '../lib/audit.js';
import { ACCOUNT_LOCKED, confirmPassword } from '../lib/confirm-password.js';
import { badRequest, HttpError, notFound } from '../lib/errors.js';
import type { Db } from '../db/index.js';
import { archivePassword } from '../lib/residence-export/exporter.js';
import { afterCommit, keepWrites } from '../lib/rls.js';
import { IdParams, Nullable, optionalText, Person } from '../lib/schemas.js';

const URL_SECONDS = 5 * 60;

const ExportBody = Type.Object({
  id: Type.String(),
  status: Type.String(),               // running, ready, failed, expired, deleted
  error: Nullable(Type.String()),      // internal, interrupted, too_large
  requestedAt: Type.String(),
  requestedBy: Person,
  includeMessaging: Type.Boolean(),
  includeTrainingFiles: Type.Boolean(),
  sizeBytes: Nullable(Type.Number()),
  sha256: Nullable(Type.String()),
  residentCount: Nullable(Type.Integer()),
  missingFiles: Nullable(Type.Integer()),   // fichiers de formation introuvables dans le stockage
  readyAt: Nullable(Type.String()),
  expiresAt: Nullable(Type.String()),
});

const exportQuery = (db: Db, residenceId: string) => db.selectFrom('residence_exports as e')
  .innerJoin('users as u', 'u.id', 'e.requested_by')
  .select(['e.id', 'e.status', 'e.error', 'e.requested_at', 'e.requested_by', 'e.include_messaging', 'e.include_training_files',
    'e.size_bytes', 'e.sha256', 'e.resident_count', 'e.missing_file_count', 'e.ready_at', 'e.expires_at', 'u.first_name', 'u.last_name'])
  .where('e.residence_id', '=', residenceId);

type ExportRow = Awaited<ReturnType<ReturnType<typeof exportQuery>['executeTakeFirstOrThrow']>>;

const toExport = (e: ExportRow) => ({
  id: e.id,
  // Délai passé, fichier pas encore supprimé par la tâche périodique : déjà expiré
  status: e.status === 'ready' && e.expires_at! <= new Date() ? 'expired' : e.status,
  error: e.error, requestedAt: e.requested_at.toISOString(),
  requestedBy: { id: e.requested_by, firstName: e.first_name, lastName: e.last_name },
  includeMessaging: e.include_messaging, includeTrainingFiles: e.include_training_files,
  sizeBytes: e.size_bytes === null ? null : Number(e.size_bytes), sha256: e.sha256, residentCount: e.resident_count, missingFiles: e.missing_file_count,
  readyAt: e.ready_at?.toISOString() ?? null, expiresAt: e.expires_at?.toISOString() ?? null,
});

const residenceExportRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const responsable = requireRole('responsable');

  // Export dont le fichier peut encore être téléchargé
  async function loadReady(db: Db, residenceId: string, id: string) {
    const row = await db.selectFrom('residence_exports').select(['id', 'status', 'storage_key', 'file_name', 'expires_at'])
      .where('id', '=', id).where('residence_id', '=', residenceId).forUpdate().executeTakeFirst();
    if (!row) throw notFound('Export introuvable.');
    if (row.status !== 'ready' || row.expires_at! <= new Date()) {
      throw new HttpError(409, 'export_not_available', 'Le fichier de cet export n’est pas disponible.');
    }
    return row;
  }

  app.get('/residence-exports', {
    preHandler: responsable,
    schema: { response: { 200: Type.Array(ExportBody) } },
  }, async (request) =>
    (await exportQuery(request.db, residenceOf(request)).orderBy('e.requested_at', 'desc').limit(20).execute()).map(toExport));

  app.post('/residence-exports', {
    preHandler: responsable,
    schema: {
      body: Type.Object({
        password: Type.String({ minLength: 1, maxLength: 200 }),
        includeMessaging: Type.Boolean(),
        messagingReason: Type.Optional(Type.String({ maxLength: 500 })),
        includeTrainingFiles: Type.Boolean(),
      }),
    },
  }, async (request, reply) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const { password, includeMessaging, includeTrainingFiles } = request.body;
    const reason = optionalText(request.body.messagingReason);
    if (includeMessaging && !reason) throw badRequest('reason_required', 'Motif obligatoire.');
    const check = await confirmPassword(request, password, 'export_password_failed');
    if (check === 'locked') return reply.code(429).send(ACCOUNT_LOCKED);
    if (check === 'wrong') throw keepWrites(badRequest('wrong_password', 'Mot de passe incorrect.'));

    const id = randomUUID();
    const storageKey = `exports/${residenceId}/${id}.zip`;
    // Un seul en préparation : index unique partiel (migration 0024)
    const row = await db.insertInto('residence_exports').values({
      id, residence_id: residenceId, requested_by: request.user.sub, include_messaging: includeMessaging,
      include_training_files: includeTrainingFiles, storage_key: storageKey,
      file_name: `export-residence-${new Date().toISOString().slice(0, 10)}.zip`,
    }).onConflict((oc) => oc.column('residence_id').where('status', '=', 'running').doNothing()).returning('id').executeTakeFirst();
    if (!row) throw new HttpError(409, 'export_running', 'Un export est déjà en préparation.');
    await audit(db, {
      action: 'create', entity: 'residence_export', entityId: id, userId: request.user.sub, residenceId, ip: request.ip,
      details: { messaging: includeMessaging, training_files: includeTrainingFiles, ...(includeMessaging ? { reason } : {}) },
    });
    const secret = archivePassword();
    afterCommit(() => app.exporter.start({
      id, residenceId, storageKey, password: secret, includeMessaging, includeTrainingFiles,
    }));
    const created = await exportQuery(db, residenceId).where('e.id', '=', id).executeTakeFirstOrThrow();
    return reply.code(201).header('cache-control', 'no-store').send({ export: toExport(created), archivePassword: secret });
  });

  app.get('/residence-exports/:id/url', {
    preHandler: responsable,
    schema: { params: IdParams, response: { 200: Type.Object({ url: Type.String() }) } },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const row = await loadReady(db, residenceId, request.params.id);
    await audit(db, {
      action: 'download', entity: 'residence_export', entityId: row.id, userId: request.user.sub, residenceId, ip: request.ip,
    });
    return {
      url: await app.storage.downloadUrl(row.storage_key, {
        fileName: row.file_name, contentType: 'application/zip', inline: false, expiresInSeconds: URL_SECONDS,
      }),
    };
  });

  app.post('/residence-exports/:id/delete', {
    preHandler: responsable,
    schema: { params: IdParams, response: { 200: ExportBody } },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const row = await loadReady(db, residenceId, request.params.id);
    await app.storage.remove(row.storage_key);
    await db.updateTable('residence_exports').set({ status: 'deleted', file_deleted_at: sql<Date>`now()` }).where('id', '=', row.id).execute();
    await audit(db, {
      action: 'delete', entity: 'residence_export', entityId: row.id, userId: request.user.sub, residenceId, ip: request.ip,
    });
    return toExport(await exportQuery(db, residenceId).where('e.id', '=', row.id).executeTakeFirstOrThrow());
  });
};

export default residenceExportRoutes;
