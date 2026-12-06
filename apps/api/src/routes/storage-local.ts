// Stockage local (STORAGE_DRIVER=local : développement et tests). Remplace
// le bucket S3 : le navigateur envoie et lit les fichiers avec l'adresse
// signée délivrée par l'API (lib/storage.ts), sans session.
//
//   PUT /storage/local?t=…   corps : le fichier brut (taille exacte annoncée)
//   GET /storage/local?t=…   lecture, avec Range (avancer dans une vidéo)
import { createReadStream, createWriteStream } from 'node:fs';
import { rename, stat, unlink } from 'node:fs/promises';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyPluginAsync } from 'fastify';
import { contentDisposition, LocalStorage } from '../lib/storage.js';

const denied = { error: 'storage_denied', message: 'Adresse de fichier invalide ou expirée.' };

export const storageLocalRoutes = (storage: LocalStorage): FastifyPluginAsync => async (app) => {
  // Corps brut, lu en flux (jamais gardé en mémoire)
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', (_request, payload, done) => done(null, payload));

  app.put<{ Querystring: { t?: string } }>('/storage/local', { bodyLimit: Number.MAX_SAFE_INTEGER }, async (request, reply) => {
    const token = storage.verify(request.query.t ?? '', 'put');
    if (!token) return reply.code(403).send(denied);
    if ((request.headers['content-type'] ?? '') !== token.ct) {
      return reply.code(400).send({ error: 'storage_type_mismatch', message: 'Type de fichier différent de celui annoncé.' });
    }
    const target = storage.path(token.key);
    const partial = `${target}.part`;
    await storage.prepare(token.key);
    let received = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _enc, callback) {
        received += chunk.length;
        if (received > token.size!) return callback(new Error('too_large'));
        callback(null, chunk);
      },
    });
    try {
      await pipeline(request.body as Readable, limit, createWriteStream(partial));
    } catch {
      await unlink(partial).catch(() => undefined);
      return reply.code(400).send({ error: 'storage_size_mismatch', message: 'Taille du fichier différente de celle annoncée.' });
    }
    if (received !== token.size) {
      await unlink(partial).catch(() => undefined);
      return reply.code(400).send({ error: 'storage_size_mismatch', message: 'Taille du fichier différente de celle annoncée.' });
    }
    await rename(partial, target);
    return reply.code(200).send();
  });

  app.get<{ Querystring: { t?: string } }>('/storage/local', async (request, reply) => {
    const token = storage.verify(request.query.t ?? '', 'get');
    if (!token) return reply.code(403).send(denied);
    const path = storage.path(token.key);
    let size: number;
    try {
      size = (await stat(path)).size;
    } catch {
      return reply.code(404).send({ error: 'not_found', message: 'Fichier introuvable.' });
    }
    reply
      .header('content-type', token.ct)
      .header('content-disposition', contentDisposition(token.fn ?? 'fichier', token.inl ?? false))
      .header('accept-ranges', 'bytes')
      .header('cache-control', 'private, max-age=300');
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? '');
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : size - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : size - 1;
      start = Math.max(0, start);
      end = Math.min(end, size - 1);
      if (start > end) return reply.code(416).header('content-range', `bytes */${size}`).send();
      return reply.code(206)
        .header('content-range', `bytes ${start}-${end}/${size}`)
        .header('content-length', end - start + 1)
        .send(createReadStream(path, { start, end }));
    }
    return reply.header('content-length', size).send(createReadStream(path));
  });
};
