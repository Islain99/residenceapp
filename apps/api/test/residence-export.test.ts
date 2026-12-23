// Export complet de la résidence : contenu, chiffrement, droits, durée de vie.
import { createHash } from 'node:crypto';
import { BlobReader, TextWriter, Uint8ArrayWriter, ZipReader, type Entry } from '@zip.js/zip.js';
import { sql } from 'kysely';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { App } from '../src/app.js';
import { csvCell } from '../src/lib/csv.js';
import { pdfText } from '../src/lib/residence-export/pdf.js';
import { exportedTables, NOT_EXPORTED } from '../src/lib/residence-export/tables.js';
import { withResidence } from '../src/lib/rls.js';
import {
  buildTestApp, caller, ensureResidenceB, grantAssistance, loginAll, PASSWORD, RESIDENCE_A, RESIDENCE_B, seedIds, testResident,
} from './helpers.js';

let app: App;
let call: ReturnType<typeof caller>;
let tokens: Record<string, string>;
let ids: Awaited<ReturnType<typeof seedIds>>;

const PDF = Buffer.from('%PDF-1.4\nordonnance fictive\n%%EOF\n');
const options = { password: PASSWORD, includeMessaging: false, includeTrainingFiles: true };

beforeAll(async () => {
  app = await buildTestApp();
  await ensureResidenceB(app);
  tokens = await loginAll(app, ['prepose1', 'infirmiere', 'intervenant', 'responsable', 'admin']);
  call = caller(app, tokens);
  ids = await seedIds(app);
});
afterAll(() => app.close());

async function runExport(payload: object = options) {
  const res = await call('responsable', 'POST', '/residence-exports', payload);
  expect(res.statusCode, res.body).toBe(201);
  const { export: created, archivePassword } = res.json();
  await app.exporter.flush();
  const done = (await call('responsable', 'GET', '/residence-exports')).json().find((e: { id: string }) => e.id === created.id);
  return { created, done, archivePassword: archivePassword as string };
}

async function download(id: string): Promise<Buffer> {
  const res = await call('responsable', 'GET', `/residence-exports/${id}/url`);
  expect(res.statusCode, res.body).toBe(200);
  const file = await app.inject({ method: 'GET', url: res.json().url.replace(/^\/api/, '') });
  expect(file.statusCode).toBe(200);
  expect(file.headers['content-disposition']).toMatch(/^attachment; filename="export-residence-/);
  return file.rawPayload;
}

type FileEntry = Extract<Entry, { directory: false }>;
async function unzip(bytes: Buffer, password: string) {
  const reader = new ZipReader(new BlobReader(new Blob([new Uint8Array(bytes)])), { password });
  const entries = new Map((await reader.getEntries()).map((e) => [e.filename, e as FileEntry]));
  return {
    entries,
    text: (name: string) => entries.get(name)!.getData(new TextWriter()),
    bytes: (name: string) => entries.get(name)!.getData(new Uint8ArrayWriter()),
  };
}

describe('export complet de la résidence', () => {
  it('chaque table de la base est exportée, ou écartée avec une raison', async () => {
    const { rows } = await sql<{ name: string }>`SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public'`.execute(app.db);
    const known = [...exportedTables(true).map((t) => t.table), ...Object.keys(NOT_EXPORTED)];
    expect(rows.map((r) => r.name).sort()).toEqual([...known].sort());
  });

  it('réservé à la responsable, avec son mot de passe', async () => {
    for (const who of ['prepose1', 'infirmiere', 'intervenant', 'admin']) {
      expect((await call(who, 'POST', '/residence-exports', options)).statusCode).toBe(403);
      expect((await call(who, 'GET', '/residence-exports')).statusCode).toBe(403);
    }
    const wrong = await call('responsable', 'POST', '/residence-exports', { ...options, password: 'mauvais' });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().error).toBe('wrong_password');
    const user = await app.db.selectFrom('users').select('failed_login_count').where('id', '=', ids.userId('responsable')).executeTakeFirstOrThrow();
    expect(user.failed_login_count).toBe(1);
    expect((await call('responsable', 'GET', '/residence-exports')).json()).toEqual([]);
    await app.db.updateTable('users').set({ failed_login_count: 0 }).where('id', '=', ids.userId('responsable')).execute();
  });

  it('contient tout, chiffré, sans secret ni donnée d’une autre résidence', async () => {
    const resident = await testResident(app, '113');
    // Contenu particulier : document joint, note annulée, formule, caractères rares
    const doc = await app.inject({
      method: 'POST', url: `/residents/${resident}/documents?title=Ordonnance&category=prescription&fileName=o.pdf`,
      headers: { authorization: `Bearer ${tokens.infirmiere}`, 'content-type': 'application/pdf' }, payload: PDF,
    });
    expect(doc.statusCode, doc.body).toBe(201);
    await app.db.insertInto('notes').values([
      { residence_id: RESIDENCE_A, author_id: ids.userId('prepose1'), resident_id: resident, category_id: ids.categoryId, occurred_at: new Date(), description: '=1+1 😀 Zoë' },
      { residence_id: RESIDENCE_A, author_id: ids.userId('prepose1'), category_id: ids.categoryId, occurred_at: new Date(), description: 'Note générale unique' },
    ]).execute();
    const b = await app.db.selectFrom('note_categories').select('id').where('residence_id', '=', RESIDENCE_B).executeTakeFirstOrThrow();
    const author = await app.db.selectFrom('users').select('id').where('residence_id', '=', RESIDENCE_B).executeTakeFirstOrThrow();
    await app.db.insertInto('notes').values({ residence_id: RESIDENCE_B, author_id: author.id, category_id: b.id, occurred_at: new Date(), description: 'SECRET-RESIDENCE-B' }).execute();

    const { done, archivePassword } = await runExport();
    expect(done).toMatchObject({ status: 'ready', error: null, includeMessaging: false });
    expect(archivePassword).toMatch(/^([A-Z2-9]{5}-){4}[A-Z2-9]{5}$/);
    const bytes = await download(done.id);
    expect(bytes.length).toBe(done.sizeBytes);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(done.sha256);

    const zip = await unzip(bytes, archivePassword);
    const wrong = await unzip(bytes, 'AAAAA-AAAAA-AAAAA-AAAAA-AAAAA');
    await expect(wrong.text('LISEZ-MOI.txt')).rejects.toThrow();
    const names = [...zip.entries.keys()];
    expect([...zip.entries.values()].every((e) => e.encrypted && e.extraFieldAES?.strength === 3)).toBe(true);
    // Noms de fichiers lisibles sans mot de passe : jamais celui d'une personne
    for (const name of names) expect(name).toMatch(/^[a-zA-Z0-9/.-]+$/);

    // Inventaire : chaque fichier, avec sa taille et son empreinte
    const inventory = (await zip.text('inventaire.csv')).trim().split('\r\n').slice(1).map((l) => l.split(';'));
    expect(inventory.map((l) => l[0]).sort()).toEqual(names.filter((n) => n !== 'inventaire.csv').sort());
    let all = '';
    for (const [name, size, sha] of inventory) {
      const content = Buffer.from(await zip.bytes(name!));
      expect(content.length, name).toBe(Number(size));
      expect(createHash('sha256').update(content).digest('hex'), name).toBe(sha);
      if (/\.(csv|json|txt)$/.test(name!)) all += content.toString();
    }
    expect(all).not.toContain('SECRET-RESIDENCE-B');
    expect(all).not.toContain('$argon2');
    expect(all).not.toMatch(/password_hash|mfa_secret|storage_key/);

    // Tables : le nombre de lignes de la base
    const json = async (name: string) => JSON.parse(await zip.text(name)) as Record<string, unknown>[];
    const residents = await withResidence(app.db, RESIDENCE_A, (db) => db.selectFrom('residents').select('id').execute());
    expect((await json('registres/residents.json')).map((r) => r.id).sort()).toEqual(residents.map((r) => r.id).sort());
    expect(done.residentCount).toBe(residents.length);
    for (const [table, file] of [['notes', 'notes'], ['users', 'employes'], ['medication_administrations', 'medicaments-administration'], ['shifts', 'horaires-quarts']] as const) {
      const { n } = await app.db.selectFrom(table).select((eb) => eb.fn.countAll<string>().as('n')).where('residence_id', '=', RESIDENCE_A).executeTakeFirstOrThrow();
      expect((await json(`registres/${file}.json`)).length, file).toBe(Number(n));
    }
    expect(await zip.text('registres/notes.json')).toContain('=1+1 😀 Zoë');
    const csv = await zip.text('registres/notes.csv');
    expect(csv.split('\r\n')[0]).toContain('author_id;author_id_nom');
    expect(csv).toContain('\'=1+1 😀 Zoë');

    // Dossier : PDF valide, document joint d'origine, consultations
    const index = (await zip.text('index-residents.csv')).split('\r\n').map((l) => l.split(';'));
    expect(index.length - 2).toBe(residents.length);
    const folder = index.find((l) => l.at(-1) === resident)![0]!;
    expect((await PDFDocument.load(await zip.bytes(`${folder}/dossier.pdf`))).getPageCount()).toBeGreaterThan(0);
    expect(Buffer.from(await zip.bytes(`${folder}/documents/0001.pdf`))).toEqual(PDF);
    expect(await zip.text(`${folder}/acces.csv`)).toContain(doc.json().id);
    for (const file of ['registres/incidents-registre.pdf', 'registres/notes-generales.pdf']) await PDFDocument.load(await zip.bytes(file));

    // Messagerie : seulement les annonces ; le LISEZ-MOI le dit
    expect((await json('messagerie/conversations.json')).every((c) => c.kind === 'announcements')).toBe(true);
    const announcements = await app.db.selectFrom('messages as m').innerJoin('conversations as c', 'c.id', 'm.conversation_id')
      .select('m.id').where('m.residence_id', '=', RESIDENCE_A).where('c.kind', '=', 'announcements').execute();
    expect((await json('messagerie/messages.json')).map((m) => m.id).sort()).toEqual(announcements.map((m) => m.id).sort());
    expect(await zip.text('LISEZ-MOI.txt')).toContain('n’ont PAS été demandés');

    const log = await app.db.selectFrom('audit_log').select(['action', 'details']).where('entity_id', '=', done.id).orderBy('id').execute();
    expect(log.map((l) => l.action)).toEqual(['create', 'download']);
    expect(JSON.stringify(log)).not.toContain(archivePassword);
  });

  it('messages privés : seulement avec un motif, inscrit au journal', async () => {
    const refused = await call('responsable', 'POST', '/residence-exports', { ...options, includeMessaging: true, messagingReason: '  ' });
    expect(refused.json().error).toBe('reason_required');
    const { done, archivePassword } = await runExport({ ...options, includeMessaging: true, messagingReason: 'Fin du contrat' });
    const zip = await unzip(await download(done.id), archivePassword);
    const messages = JSON.parse(await zip.text('messagerie/messages.json'));
    const { n } = await app.db.selectFrom('messages').select((eb) => eb.fn.countAll<string>().as('n')).where('residence_id', '=', RESIDENCE_A).executeTakeFirstOrThrow();
    expect(messages.length).toBe(Number(n));
    const log = await app.db.selectFrom('audit_log').select('details').where('entity_id', '=', done.id).where('action', '=', 'create').executeTakeFirstOrThrow();
    expect(log.details).toMatchObject({ messaging: true, reason: 'Fin du contrat' });
  });

  it('inclut les fichiers des formations de la résidence, sauf demande contraire', async () => {
    const training = await app.db.insertInto('trainings').values({ residence_id: RESIDENCE_A, title: 'RCR', created_by: ids.userId('responsable'), updated_by: ids.userId('responsable') })
      .returning('id').executeTakeFirstOrThrow();
    const video = Buffer.alloc(300_000, 7);
    const target = await app.storage.uploadTarget('formations/test-export.mp4', 'video/mp4', video.length);
    expect((await app.inject({ method: 'PUT', url: target.url.replace(/^\/api/, ''), headers: target.headers, payload: video })).statusCode).toBe(200);
    await app.db.insertInto('training_files').values({
      training_id: training.id, position: 0, title: 'Vidéo', kind: 'video', storage_key: 'formations/test-export.mp4', file_name: 'rcr.MP4',
      mime_type: 'video/mp4', size_bytes: video.length, status: 'ready', uploaded_by: ids.userId('responsable'), ready_at: new Date(),
    }).execute();
    const full = await runExport();
    const zip = await unzip(await download(full.done.id), full.archivePassword);
    const line = (await zip.text('formations/index.csv')).split('\r\n').find((l) => l.includes('rcr.MP4'))!;
    expect(Buffer.from(await zip.bytes(line.split(';')[0]!)).equals(video)).toBe(true);

    const without = await runExport({ ...options, includeTrainingFiles: false });
    const names = [...(await unzip(await download(without.done.id), without.archivePassword)).entries.keys()];
    expect(names.filter((n) => n.startsWith('formations/'))).toEqual([]);

    // Fichier absent du stockage : le reste est exporté, le manque est signalé partout
    await app.storage.remove('formations/test-export.mp4');
    const partial = await runExport();
    expect(partial.done).toMatchObject({ status: 'ready', missingFiles: full.done.missingFiles + 1 });
    const incomplete = await unzip(await download(partial.done.id), partial.archivePassword);
    expect(await incomplete.text('formations/index.csv')).toMatch(/INTROUVABLE;RCR;/);
    expect(await incomplete.text('LISEZ-MOI.txt')).toContain('introuvable(s)');

    // Autre erreur du stockage (réseau, droits) : l'export échoue
    const read = vi.spyOn(app.storage, 'read').mockRejectedValue(new Error('stockage injoignable'));
    expect((await runExport()).done).toMatchObject({ status: 'failed', error: 'internal' });
    read.mockRestore();
    await app.db.updateTable('training_files').set({ removed_at: new Date(), removed_by: ids.userId('responsable') })
      .where('training_id', '=', training.id).execute();
  });

  it('un seul à la fois ; interrompu s’il ne donne plus signe de vie', async () => {
    const stuck = await app.db.insertInto('residence_exports').values({
      residence_id: RESIDENCE_A, requested_by: ids.userId('responsable'), storage_key: 'exports/bloque.zip', file_name: 'x.zip',
    }).returning('id').executeTakeFirstOrThrow();
    const busy = await call('responsable', 'POST', '/residence-exports', options);
    expect(busy.statusCode).toBe(409);
    expect(busy.json().error).toBe('export_running');
    await app.exporter.cleanUp();
    const status = () => app.db.selectFrom('residence_exports').select(['status', 'error', 'file_deleted_at']).where('id', '=', stuck.id).executeTakeFirstOrThrow();
    expect((await status()).status).toBe('running');
    await app.db.updateTable('residence_exports').set({ heartbeat_at: sql<Date>`now() - interval '11 minutes'` }).where('id', '=', stuck.id).execute();
    await app.exporter.cleanUp();
    expect(await status()).toMatchObject({ status: 'failed', error: 'interrupted', file_deleted_at: expect.any(Date) });
  });

  it('le fichier disparaît à l’expiration ou sur demande ; l’historique reste', async () => {
    const a = (await runExport()).done;
    const b = (await runExport()).done;
    const key = async (id: string) => (await app.db.selectFrom('residence_exports').select('storage_key').where('id', '=', id).executeTakeFirstOrThrow()).storage_key;
    expect(await app.storage.size(await key(a.id))).toBe(a.sizeBytes);

    const deleted = await call('responsable', 'POST', `/residence-exports/${a.id}/delete`);
    expect(deleted.json().status).toBe('deleted');
    await app.db.updateTable('residence_exports').set({ expires_at: sql<Date>`now() - interval '1 second'` }).where('id', '=', b.id).execute();
    expect((await call('responsable', 'GET', `/residence-exports/${b.id}/url`)).json().error).toBe('export_not_available');   // avant même le nettoyage
    await app.exporter.cleanUp();
    for (const e of [a, b]) {
      expect(await app.storage.size(await key(e.id))).toBeNull();
      expect((await call('responsable', 'GET', `/residence-exports/${e.id}/url`)).statusCode).toBe(409);
    }
    const list = (await call('responsable', 'GET', '/residence-exports')).json();
    expect(list.find((e: { id: string }) => e.id === b.id).status).toBe('expired');
  });

  it('fermé en accès d’assistance', async () => {
    const grant = await grantAssistance(app, tokens.responsable!);
    expect(grant.statusCode, grant.body).toBe(201);
    const session = await call('admin', 'POST', `/platform/assistance/${grant.json().id}/start`);
    const res = await app.inject({ method: 'GET', url: '/residence-exports', headers: { authorization: `Bearer ${session.json().accessToken}` } });
    await call('responsable', 'POST', `/assistance/${grant.json().id}/revoke`);
    expect(session.statusCode, session.body).toBe(200);
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe('assistance_forbidden');
  });
});

describe('texte', () => {
  it('PDF : garde les accents français, remplace ce que la police n’a pas', () => {
    expect(pdfText('L’œuvre « été » – 5 €\u00a0😀 Łódź Nguyễn')).toBe('L’œuvre « été » – 5 € ? ?ódz Nguyen');
  });
  it('CSV : neutralise les formules, pas les nombres négatifs', () => {
    expect([csvCell('=A1'), csvCell('-3.5'), csvCell(-2), csvCell('a;"b"'), csvCell(null)]).toEqual(['\'=A1', '-3.5', '-2', '"a;""b"""', '']);
  });
});
