// Documents joints au dossier d'un résident (migration 0015) : ordonnances,
// résultats, lettres, consentements, formulaire de niveau de soins.
//
//   GET  /residents/:id/documents?archived=false|true|all
//   POST /residents/:id/documents?title=&category=&documentDate=&fileName=
//        corps : le fichier brut (Content-Type application/pdf, image/jpeg ou image/png)
//   GET  /documents/:id/file              téléchargement, audité
//   POST /documents/:id/archive           { reason } : retiré de la liste, jamais effacé
//
// Règles :
//   * Infirmière et responsable seulement (module Documents).
//   * Le type réel du fichier est vérifié d'après son contenu (signature),
//     pas seulement d'après l'en-tête envoyé.
//   * Taille maximale : DOCUMENT_MAX_MB (10 Mo par défaut).
//   * Le contenu est gardé dans la base (sauvegardes chiffrées comprises),
//     dans une table à part que les listes ne lisent jamais.
import { createHash } from 'node:crypto';
import { Type, type FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { requireRole, residenceOf, SUPERVISOR_ROLES } from '../auth.js';
import { audit } from '../lib/audit.js';
import { badRequest, notFound } from '../lib/errors.js';
import type { Db } from '../lib/note-view.js';
import { loadResidentRef, personOf } from '../lib/resident-ref.js';
import { DateOnly, IdParams, Nullable, Person, Text } from '../lib/schemas.js';
import { transaction } from '../lib/rls.js';

export const DOCUMENT_CATEGORIES = ['prescription', 'result', 'letter', 'consent', 'care_level', 'other'] as const;
const MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
type Mime = (typeof MIME_TYPES)[number];

// Type réel d'après les premiers octets
function sniff(content: Buffer): Mime | null {
  if (content.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff) return 'image/jpeg';
  if (content.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}

const EXTENSION: Record<Mime, string> = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png' };

// Nom de fichier sûr (en-tête Content-Disposition, système de fichiers du client)
function cleanFileName(name: string, mime: Mime): string {
  const base = name.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, '-').replace(/\s+/g, ' ').trim()
    .replace(/\.(pdf|jpe?g|png)$/i, '').slice(0, 200) || 'document';
  return base + EXTENSION[mime];
}

const DocumentBody = Type.Object({
  id: Type.String(),
  residentId: Type.String(),
  title: Type.String(),
  category: Type.String(),
  documentDate: Nullable(Type.String()),
  fileName: Type.String(),
  mimeType: Type.String(),
  sizeBytes: Type.Integer(),
  uploadedAt: Type.String(),
  uploadedBy: Person,
  archivedAt: Nullable(Type.String()),
  archivedBy: Nullable(Person),
  archiveReason: Nullable(Type.String()),
});

export function documentQuery(db: Db, residenceId: string) {
  return db.selectFrom('resident_documents as d')
    .innerJoin('users as u', 'u.id', 'd.uploaded_by')
    .leftJoin('users as x', 'x.id', 'd.archived_by')
    .select(['d.id', 'd.resident_id', 'd.title', 'd.category', 'd.document_date', 'd.file_name', 'd.mime_type',
      'd.size_bytes', 'd.uploaded_at', 'd.uploaded_by', 'd.archived_at', 'd.archived_by', 'd.archive_reason',
      'u.first_name as u_first', 'u.last_name as u_last', 'x.first_name as x_first', 'x.last_name as x_last'])
    .where('d.residence_id', '=', residenceId);
}

type DocumentRow = Awaited<ReturnType<ReturnType<typeof documentQuery>['executeTakeFirstOrThrow']>>;

export function toDocument(d: DocumentRow) {
  return {
    id: d.id, residentId: d.resident_id, title: d.title, category: d.category, documentDate: d.document_date,
    fileName: d.file_name, mimeType: d.mime_type, sizeBytes: d.size_bytes, uploadedAt: d.uploaded_at.toISOString(),
    uploadedBy: { id: d.uploaded_by, firstName: d.u_first, lastName: d.u_last },
    archivedAt: d.archived_at?.toISOString() ?? null,
    archivedBy: personOf(d.archived_by, d.x_first, d.x_last), archiveReason: d.archive_reason,
  };
}

const documentRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const maxBytes = app.config.DOCUMENT_MAX_MB * 1024 * 1024;

  // Corps brut, seulement pour ces types et seulement dans ce module
  app.addContentTypeParser([...MIME_TYPES], { parseAs: 'buffer', bodyLimit: maxBytes },
    (_request, body, done) => done(null, body));

  app.get('/residents/:id/documents', {
    preHandler: requireRole(...SUPERVISOR_ROLES),
    schema: {
      params: IdParams,
      querystring: Type.Object({
        archived: Type.Union([Type.Literal('false'), Type.Literal('true'), Type.Literal('all')], { default: 'false' }),
      }),
      response: { 200: Type.Array(DocumentBody) },
    },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const resident = await loadResidentRef(db, residenceId, request.params.id);
    let query = documentQuery(db, residenceId).where('d.resident_id', '=', resident.id);
    if (request.query.archived === 'false') query = query.where('d.archived_at', 'is', null);
    if (request.query.archived === 'true') query = query.where('d.archived_at', 'is not', null);
    const rows = await query.orderBy('d.uploaded_at', 'desc').execute();
    return rows.map(toDocument);
  });

  app.post('/residents/:id/documents', {
    preHandler: requireRole(...SUPERVISOR_ROLES),
    bodyLimit: maxBytes,
    schema: {
      params: IdParams,
      querystring: Type.Object({
        title: Text(200),
        category: Type.Union(DOCUMENT_CATEGORIES.map((c) => Type.Literal(c))),
        documentDate: Type.Optional(DateOnly),
        fileName: Type.String({ minLength: 1, maxLength: 255 }),
      }),
      response: { 201: DocumentBody },
    },
  }, async (request, reply) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const resident = await loadResidentRef(db, residenceId, request.params.id);
    const content = request.body as unknown;
    if (!Buffer.isBuffer(content) || content.length === 0) {
      throw badRequest('invalid_file', 'Fichier manquant : PDF, JPEG ou PNG.');
    }
    const mime = sniff(content);
    if (!mime) throw badRequest('invalid_file', 'Type de fichier refusé : PDF, JPEG ou PNG seulement.');
    const title = request.query.title.trim();
    if (!title) throw badRequest('invalid_title', 'Titre obligatoire.');

    const id = await transaction(db, async (trx) => {
      const row = await trx.insertInto('resident_documents').values({
        residence_id: residenceId, resident_id: resident.id, title, category: request.query.category,
        document_date: request.query.documentDate ?? null, file_name: cleanFileName(request.query.fileName, mime),
        mime_type: mime, size_bytes: content.length,
        sha256: createHash('sha256').update(content).digest('hex'), uploaded_by: request.user.sub,
      }).returning('id').executeTakeFirstOrThrow();
      await trx.insertInto('resident_document_files').values({ document_id: row.id, residence_id: residenceId, content }).execute();
      await audit(trx, {
        action: 'create', entity: 'document', entityId: row.id, userId: request.user.sub, residenceId,
        details: { resident: resident.id, category: request.query.category, size: content.length }, ip: request.ip,
      });
      return row.id;
    });
    const row = await documentQuery(db, residenceId).where('d.id', '=', id).executeTakeFirstOrThrow();
    return reply.code(201).send(toDocument(row));
  });

  app.get('/documents/:id/file', {
    preHandler: requireRole(...SUPERVISOR_ROLES),
    schema: { params: IdParams },
  }, async (request, reply) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const doc = await db.selectFrom('resident_documents as d')
      .innerJoin('resident_document_files as f', 'f.document_id', 'd.id')
      .select(['d.id', 'd.file_name', 'd.mime_type', 'd.sha256', 'f.content'])
      .where('d.id', '=', request.params.id).where('d.residence_id', '=', residenceId)
      .executeTakeFirst();
    if (!doc) throw notFound('Document introuvable.');
    await audit(db, {
      action: 'view', entity: 'document', entityId: doc.id, userId: request.user.sub, residenceId, ip: request.ip,
    });
    const ascii = doc.file_name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
    return reply
      .header('content-type', doc.mime_type)
      .header('content-disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(doc.file_name)}`)
      .header('x-content-type-options', 'nosniff')
      .header('cache-control', 'private, no-store')
      .header('etag', `"${doc.sha256}"`)
      .send(doc.content);
  });

  app.post('/documents/:id/archive', {
    preHandler: requireRole(...SUPERVISOR_ROLES),
    schema: { params: IdParams, body: Type.Object({ reason: Text(500) }), response: { 200: DocumentBody } },
  }, async (request) => {
    const { db } = request;
    const residenceId = residenceOf(request);
    const reason = request.body.reason.trim();
    if (!reason) throw badRequest('reason_required', 'Motif obligatoire.');
    await transaction(db, async (trx) => {
      const updated = await trx.updateTable('resident_documents')
        .set({ archived_at: new Date(), archived_by: request.user.sub, archive_reason: reason })
        .where('id', '=', request.params.id).where('residence_id', '=', residenceId).where('archived_at', 'is', null)
        .returning('id').executeTakeFirst();
      if (!updated) {
        const exists = await trx.selectFrom('resident_documents').select('id')
          .where('id', '=', request.params.id).where('residence_id', '=', residenceId).executeTakeFirst();
        if (!exists) throw notFound('Document introuvable.');
        throw badRequest('already_archived', 'Ce document est déjà archivé.');
      }
      await audit(trx, {
        action: 'archive', entity: 'document', entityId: updated.id, userId: request.user.sub, residenceId, ip: request.ip,
      });
    });
    const row = await documentQuery(db, residenceId).where('d.id', '=', request.params.id).executeTakeFirstOrThrow();
    return toDocument(row);
  });
};

export default documentRoutes;
