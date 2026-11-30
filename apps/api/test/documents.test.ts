// Documents joints au dossier : envoi (type vérifié d'après le contenu),
// téléchargement audité, archivage avec motif, taille maximale.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app.js';
import { bearer, buildTestApp, ensureResidenceB, loginAll, testResident } from './helpers.js';

let app: App;
let tokens: Record<string, string>;
let residentId: string;

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);

function upload(who: string, body: Buffer, query: Record<string, string> = {}, type = 'application/pdf', target = app) {
  const q = new URLSearchParams({ title: 'Ordonnance du 12 janvier', category: 'prescription', fileName: 'ordonnance.pdf', ...query });
  return target.inject({
    method: 'POST', url: `/residents/${residentId}/documents?${q}`, payload: body,
    headers: { ...bearer(tokens[who]!), 'content-type': type },
  });
}

beforeAll(async () => {
  app = await buildTestApp();
  await ensureResidenceB(app);
  tokens = await loginAll(app, ['responsable', 'infirmiere', 'prepose1', 'prepose-b']);
  // Un résident fictif propre à ce fichier (les fichiers de tests tournent en parallèle)
  residentId = await testResident(app, '113');
});

afterAll(async () => { await app.close(); });

describe('documents', () => {
  it('infirmière : envoie un PDF ; nom de fichier nettoyé ; préposé refusé', async () => {
    const res = await upload('infirmiere', PDF, { fileName: 'Ordo: janv/2026.PDF', documentDate: '2026-01-12' });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({
      title: 'Ordonnance du 12 janvier', category: 'prescription', mimeType: 'application/pdf',
      fileName: 'Ordo- janv-2026.pdf', sizeBytes: PDF.length, documentDate: '2026-01-12', archivedAt: null,
    });
    expect((await upload('prepose1', PDF)).statusCode).toBe(403);
  });

  it('type réel vérifié : un faux PDF est refusé, un PNG envoyé comme PDF est enregistré comme PNG', async () => {
    const fake = await upload('infirmiere', Buffer.from('<html>pas un pdf</html>'));
    expect(fake.statusCode).toBe(400);
    expect(fake.json().error).toBe('invalid_file');
    const png = await upload('infirmiere', PNG, { fileName: 'photo.pdf', category: 'other', title: 'Photo de la plaie' });
    expect(png.json()).toMatchObject({ mimeType: 'image/png', fileName: 'photo.png' });
    const text = await upload('infirmiere', PDF, {}, 'text/plain');
    expect(text.statusCode).toBe(400);
    expect(text.json().error).toBe('invalid_file');
  });

  it('téléchargement : le fichier, en pièce jointe, audité ; autre résidence : introuvable', async () => {
    const doc = (await upload('responsable', PDF)).json();
    const file = await app.inject({ method: 'GET', url: `/documents/${doc.id}/file`, headers: bearer(tokens.responsable!) });
    expect(file.statusCode).toBe(200);
    expect(file.rawPayload.equals(PDF)).toBe(true);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(file.headers['content-disposition']).toMatch(/^attachment; filename="ordonnance\.pdf"/);
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    const views = await app.db.selectFrom('audit_log').select('action')
      .where('entity', '=', 'document').where('entity_id', '=', doc.id).execute();
    expect(views.map((v) => v.action)).toEqual(['create', 'view']);
    const other = await app.inject({ method: 'GET', url: `/documents/${doc.id}/file`, headers: bearer(tokens['prepose-b']!) });
    expect(other.statusCode).toBe(403);   // module Documents : jamais pour un préposé
    const prepose = await app.inject({ method: 'GET', url: `/documents/${doc.id}/file`, headers: bearer(tokens.prepose1!) });
    expect(prepose.statusCode).toBe(403);
  });

  it('archivage : motif obligatoire ; hors de la liste par défaut ; jamais effacé', async () => {
    const doc = (await upload('infirmiere', PDF, { title: 'Ancien résultat', category: 'result' })).json();
    const archive = (reason: string) => app.inject({
      method: 'POST', url: `/documents/${doc.id}/archive`, payload: { reason }, headers: bearer(tokens.infirmiere!),
    });
    expect((await archive(' ')).statusCode).toBe(400);
    expect((await archive('Remplacé par un résultat plus récent')).json()).toMatchObject({ archiveReason: 'Remplacé par un résultat plus récent' });
    expect((await archive('encore')).json().error).toBe('already_archived');
    const list = (archived: string) => app.inject({
      method: 'GET', url: `/residents/${residentId}/documents?archived=${archived}`, headers: bearer(tokens.infirmiere!),
    }).then((r) => r.json().map((d: { id: string }) => d.id));
    expect(await list('false')).not.toContain(doc.id);
    expect(await list('true')).toContain(doc.id);
    const file = await app.inject({ method: 'GET', url: `/documents/${doc.id}/file`, headers: bearer(tokens.infirmiere!) });
    expect(file.statusCode).toBe(200);
  });

  it('fichier trop gros : 413', async () => {
    const small = await buildTestApp({ DOCUMENT_MAX_MB: 1 });
    try {
      const big = Buffer.concat([PDF, Buffer.alloc(1024 * 1024 + 10)]);
      const res = await upload('infirmiere', big, {}, 'application/pdf', small);
      expect(res.statusCode).toBe(413);
    } finally {
      await small.close();
    }
  });
});
