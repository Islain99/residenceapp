// Formations (migration 0018) : édition, fichiers (envoi direct au stockage,
// vérification du type réel), quiz, assignation, réussite automatique,
// attestation, certifications à renouveler, formation suivie ailleurs,
// catalogue de la plateforme, droits.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../src/app.js';
import { addMonths, dueTrainingReminders } from '../src/lib/trainings.js';
import { buildTestApp, caller, loginAll, RESIDENCE_A } from './helpers.js';

let app: App;
let call: ReturnType<typeof caller>;
let ids: Record<string, string>;

// Débuts de fichiers reconnus (le reste n'est pas lu)
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(2000, 32)]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(4000, 1)]);
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(1500, 2)]);

beforeAll(async () => {
  app = await buildTestApp();
  call = caller(app, await loginAll(app, ['admin', 'responsable', 'prepose1', 'prepose2', 'prepose3', 'infirmiere']));
  const users = await app.db.selectFrom('users').select(['id', 'email']).execute();
  ids = Object.fromEntries(users.map((u) => [u.email.split('@')[0]!, u.id]));
});

afterAll(async () => {
  await app.close();
});

const local = (url: string) => url.replace(/^\/api/, '');

// Envoi complet : réservation, PUT au stockage, vérification
async function upload(who: string, base: string, trainingId: string, fileName: string, mimeType: string, content: Buffer, files = base.replace('trainings', 'training-files')) {
  const res = await call(who, 'POST', `${base}/${trainingId}/files`, { fileName, size: content.length, mimeType });
  expect(res.statusCode, res.body).toBe(201);
  const { fileId, upload: target } = res.json();
  const put = await app.inject({ method: 'PUT', url: local(target.url), payload: content, headers: target.headers });
  expect(put.statusCode, put.body).toBe(200);
  return { fileId, complete: await call(who, 'POST', `${files}/${fileId}/complete`) };
}

async function createTraining(body: object, who = 'responsable', base = '/trainings') {
  const res = await call(who, 'POST', base, body);
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as string;
}

const mine = async (who: string, trainingId: string) =>
  (await call(who, 'GET', '/trainings/mine')).json().find((t: { id: string }) => t.id === trainingId);

describe('édition et fichiers', () => {
  it('fichiers : type, extension, taille, contenu vérifié après l’envoi', async () => {
    const id = await createTraining({ title: 'Prévention des chutes', category: 'safety', estimatedMinutes: 20 });

    const pdf = await upload('responsable', '/trainings', id, 'Guide chutes.pdf', 'application/pdf', PDF);
    expect(pdf.complete.statusCode, pdf.complete.body).toBe(200);
    expect(pdf.complete.json()).toMatchObject({ kind: 'document', inline: true, title: 'Guide chutes' });
    const video = await upload('responsable', '/trainings', id, 'Démonstration.mp4', 'video/mp4', MP4);
    expect(video.complete.json()).toMatchObject({ kind: 'video', fileName: 'Démonstration.mp4' });

    // Extension qui ne correspond pas au type annoncé
    expect((await call('responsable', 'POST', `/trainings/${id}/files`, { fileName: 'a.exe', size: 10, mimeType: 'video/mp4' })).json().error)
      .toBe('file_type_refused');
    expect((await call('responsable', 'POST', `/trainings/${id}/files`, { fileName: 'a.zip', size: 10, mimeType: 'application/zip' })).json().error)
      .toBe('file_type_refused');
    // Trop gros (300 Mo par défaut)
    const big = await call('responsable', 'POST', `/trainings/${id}/files`, { fileName: 'long.mp4', size: 301 * 1024 * 1024, mimeType: 'video/mp4' });
    expect(big.statusCode).toBe(413);
    // Contenu qui n'est pas une vidéo : refusé à la vérification
    const fake = await upload('responsable', '/trainings', id, 'faux.mp4', 'video/mp4', PDF);
    expect(fake.complete.json().error).toBe('file_type_refused');
    // Fichier jamais envoyé
    const reserved = (await call('responsable', 'POST', `/trainings/${id}/files`, { fileName: 'b.mp3', size: MP3.length, mimeType: 'audio/mpeg' })).json();
    expect((await call('responsable', 'POST', `/training-files/${reserved.fileId}/complete`)).json().error).toBe('upload_missing');
    // Taille différente de celle annoncée : refusée par le stockage
    const put = await app.inject({ method: 'PUT', url: local(reserved.upload.url), payload: MP3.subarray(0, 100), headers: reserved.upload.headers });
    expect(put.statusCode).toBe(400);

    const edit = (await call('responsable', 'GET', `/trainings/${id}/edit`)).json();
    expect(edit.files.map((f: { title: string }) => f.title)).toEqual(['Guide chutes', 'Démonstration']);
    // Ordre
    const reordered = await call('responsable', 'PUT', `/trainings/${id}/files/order`, { ids: [video.fileId, pdf.fileId] });
    expect(reordered.json().map((f: { id: string }) => f.id)).toEqual([video.fileId, pdf.fileId]);
  });

  it('lecture : adresse signée, Range pour avancer dans une vidéo, jeton expiré ou falsifié refusé', async () => {
    const id = await createTraining({ title: 'Lecture vidéo' });
    const { fileId } = await upload('responsable', '/trainings', id, 'clip.mp4', 'video/mp4', MP4);
    await call('responsable', 'POST', `/trainings/${id}/publish`);
    const { url } = (await call('prepose1', 'GET', `/training-files/${fileId}/url`)).json();
    const part = await app.inject({ method: 'GET', url: local(url), headers: { range: 'bytes=4-11' } });
    expect(part.statusCode).toBe(206);
    expect(part.headers['content-range']).toBe(`bytes 4-11/${MP4.length}`);
    expect(part.rawPayload.toString('latin1')).toBe('ftypmp42');
    expect(part.headers['content-disposition']).toContain('inline');
    const tampered = local(url).replace(/.$/, (c: string) => (c === 'A' ? 'B' : 'A'));
    expect((await app.inject({ method: 'GET', url: tampered })).statusCode).toBe(403);
  });

  it('publication : vide refusée ; brouillon invisible du personnel', async () => {
    const id = await createTraining({ title: 'Brouillon vide' });
    expect((await call('responsable', 'POST', `/trainings/${id}/publish`)).json().error).toBe('training_empty');
    expect((await call('prepose1', 'GET', `/trainings/${id}`)).statusCode).toBe(404);
    expect(await mine('prepose1', id)).toBeUndefined();
  });

  it('droits : le personnel ne crée ni n’assigne', async () => {
    expect((await call('prepose1', 'POST', '/trainings', { title: 'x' })).statusCode).toBe(403);
    expect((await call('infirmiere', 'GET', '/trainings/tracking')).statusCode).toBe(403);
    expect((await call('prepose1', 'GET', '/trainings/mine')).statusCode).toBe(200);
  });
});

describe('suivre une formation', () => {
  let trainingId: string;
  let files: string[];

  beforeAll(async () => {
    trainingId = await createTraining({ title: 'Hygiène des mains', category: 'hygiene', passingScore: 100 });
    files = [
      (await upload('responsable', '/trainings', trainingId, 'Procédure.pdf', 'application/pdf', PDF)).fileId,
      (await upload('responsable', '/trainings', trainingId, 'Capsule.mp3', 'audio/mpeg', MP3)).fileId,
    ];
    const quiz = await call('responsable', 'PUT', `/trainings/${trainingId}/questions`, {
      questions: [
        { prompt: 'Durée minimale du lavage ?', options: ['5 s', '20 s', '2 min'], correctOption: 1, explanation: 'Au moins 20 secondes.' },
        { prompt: 'Avant un soin ?', options: ['Oui', 'Non'], correctOption: 0 },
      ],
    });
    expect(quiz.statusCode, quiz.body).toBe(200);
    expect((await call('responsable', 'POST', `/trainings/${trainingId}/publish`)).statusCode).toBe(200);
  });

  it('assignée au rôle : à faire, avec échéance ; avis envoyé', async () => {
    const res = await call('responsable', 'POST', `/trainings/${trainingId}/assignments`, { roles: ['prepose'], dueDays: 14 });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()[0]).toMatchObject({ role: 'prepose', dueDays: 14 });
    expect((await call('responsable', 'POST', `/trainings/${trainingId}/assignments`, { roles: ['prepose'] })).statusCode).toBe(409);
    const t = await mine('prepose1', trainingId);
    expect(t.state).toMatchObject({ status: 'todo', assigned: true, files: 2, hasQuiz: true });
    expect(Date.parse(t.state.dueAt) - Date.now()).toBeGreaterThan(13 * 86_400_000);
    const reminder = await app.db.selectFrom('training_reminders').select('kind')
      .where('user_id', '=', ids.prepose1!).where('training_id', '=', trainingId).execute();
    expect(reminder.map((r) => r.kind)).toEqual(['assigned']);
  });

  it('quiz sans les réponses ; refusé avant d’avoir tout consulté', async () => {
    const view = (await call('prepose1', 'GET', `/trainings/${trainingId}`)).json();
    expect(view.questions[0]).not.toHaveProperty('correctOption');
    expect(view.questions[0]).not.toHaveProperty('explanation');
    expect(view.canManage).toBe(false);
    expect((await call('prepose1', 'POST', `/trainings/${trainingId}/attempts`, { answers: [1, 0] })).json().error).toBe('files_pending');
  });

  it('consulter, échouer (sans les bonnes réponses), réussir : attestation', async () => {
    const first = await call('prepose1', 'POST', `/training-files/${files[0]}/view`);
    expect(first.json().state).toMatchObject({ status: 'in_progress', viewed: 1 });
    await call('prepose1', 'POST', `/training-files/${files[1]}/view`);

    const fail = await call('prepose1', 'POST', `/trainings/${trainingId}/attempts`, { answers: [0, 0] });
    expect(fail.statusCode).toBe(201);
    expect(fail.json()).toMatchObject({ score: 50, passed: false, completionId: null });
    expect(fail.json().results[0]).toEqual({ questionId: expect.any(String), correct: false });

    const pass = await call('prepose1', 'POST', `/trainings/${trainingId}/attempts`, { answers: [1, 0] });
    expect(pass.json()).toMatchObject({ score: 100, passed: true, completionId: expect.any(String) });
    expect(pass.json().results[0]).toMatchObject({ correctOption: 1, explanation: 'Au moins 20 secondes.' });
    expect(pass.json().state).toMatchObject({ status: 'done', completion: { score: 100, source: 'app', expiresAt: null } });
    expect((await call('prepose1', 'POST', `/trainings/${trainingId}/attempts`, { answers: [1, 0] })).json().error).toBe('already_done');

    const pdf = await call('prepose1', 'GET', `/training-completions/${pass.json().completionId}/certificate`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    // L'attestation d'une autre personne : non
    expect((await call('prepose2', 'GET', `/training-completions/${pass.json().completionId}/certificate`)).statusCode).toBe(404);
    expect((await call('responsable', 'GET', `/training-completions/${pass.json().completionId}/certificate`)).statusCode).toBe(200);
  });

  it('suivi : tableau et état par personne', async () => {
    const people = (await call('responsable', 'GET', `/trainings/${trainingId}/people`)).json();
    const p1 = people.find((p: { person: { id: string } }) => p.person.id === ids.prepose1);
    expect(p1).toMatchObject({ state: { status: 'done' }, attempts: 2 });
    expect(people.find((p: { person: { id: string } }) => p.person.id === ids.prepose2).state.status).toBe('todo');
    const tracking = (await call('responsable', 'GET', '/trainings/tracking')).json();
    expect(tracking.trainings.some((t: { id: string }) => t.id === trainingId)).toBe(true);
    const catalog = (await call('responsable', 'GET', '/trainings')).json();
    expect(catalog.find((t: { id: string }) => t.id === trainingId).counts).toMatchObject({ done: 1 });
  });

  it('assignation retirée : la formation redevient facultative', async () => {
    const list = (await call('responsable', 'GET', `/trainings/${trainingId}/assignments`)).json();
    expect((await call('responsable', 'POST', `/training-assignments/${list[0].id}/remove`)).statusCode).toBe(204);
    expect((await mine('prepose2', trainingId)).state.status).toBe('available');
  });
});

describe('échéances et certifications', () => {
  it('échéance dépassée : en retard ; rappel une seule fois', async () => {
    const id = await createTraining({ title: 'Code blanc' });
    await upload('responsable', '/trainings', id, 'code-blanc.pdf', 'application/pdf', PDF);
    await call('responsable', 'POST', `/trainings/${id}/publish`);
    await call('responsable', 'POST', `/trainings/${id}/assignments`, { userIds: [ids.prepose3], dueDays: 0 });
    expect((await mine('prepose3', id)).state.status).toBe('overdue');
    const first = await dueTrainingReminders(app.db, RESIDENCE_A);
    expect(first).toContainEqual({ userId: ids.prepose3, trainingId: id, kind: 'overdue' });
    const again = await dueTrainingReminders(app.db, RESIDENCE_A);
    expect(again.filter((r) => r.trainingId === id)).toHaveLength(0);
  });

  it('formation suivie ailleurs : validité, renouvellement ouvert, expirée, annulation', async () => {
    const id = await createTraining({ title: 'RCR', category: 'safety', validityMonths: 24 });
    const { fileId } = await upload('responsable', '/trainings', id, 'rappel-rcr.mp4', 'video/mp4', MP4);
    await call('responsable', 'POST', `/trainings/${id}/publish`);
    await call('responsable', 'POST', `/trainings/${id}/assignments`, { roles: ['infirmiere'] });

    // RCR suivi il y a 23 mois et demi : renouvellement ouvert (30 jours)
    const date = (d: Date) => d.toISOString().slice(0, 10);
    const recent = new Date(Date.now() - (24 * 30.4 - 15) * 86_400_000);
    const rec = await call('responsable', 'POST', `/trainings/${id}/completions`, {
      userId: ids.infirmiere, completedAt: date(recent), note: 'Croix-Rouge, carte no 1234',
    });
    expect(rec.statusCode, rec.body).toBe(201);
    expect(rec.json().state.status).toBe('expiring');
    expect(Date.parse(rec.json().state.completion.expiresAt)).toBeCloseTo(addMonths(recent, 24).getTime(), -8);
    expect((await dueTrainingReminders(app.db, RESIDENCE_A)).filter((r) => r.trainingId === id))
      .toEqual([{ userId: ids.infirmiere, trainingId: id, kind: 'expiring' }]);

    // Ce qui a été consulté avant l'ouverture du renouvellement ne compte pas
    await app.db.insertInto('training_progress').values({
      residence_id: RESIDENCE_A, user_id: ids.infirmiere!, file_id: fileId, viewed_at: new Date(Date.now() - 60 * 86_400_000),
    }).execute();
    expect((await mine('infirmiere', id)).state.viewed).toBe(0);
    // Renouvellement dans l'application : nouvelle validité de 24 mois
    const renewed = await call('infirmiere', 'POST', `/training-files/${fileId}/view`);
    expect(renewed.json().state.status).toBe('done');
    expect(Date.parse(renewed.json().state.completion.expiresAt) - Date.now()).toBeGreaterThan(23 * 30 * 86_400_000);

    // Annuler la dernière réussite : l'ancienne inscription reprend
    expect((await call('responsable', 'POST', `/training-completions/${renewed.json().completionId}/revoke`, { reason: 'Erreur' })).statusCode).toBe(204);
    expect((await mine('infirmiere', id)).state.status).toBe('expiring');

    // Expirée
    const old = await call('responsable', 'POST', `/trainings/${id}/completions`, { userId: ids.prepose2, completedAt: date(new Date(Date.now() - 800 * 86_400_000)) });
    expect(old.json().state.status).toBe('expired');
    // Date dans le futur : refusée
    expect((await call('responsable', 'POST', `/trainings/${id}/completions`, { userId: ids.prepose2, completedAt: date(new Date(Date.now() + 5 * 86_400_000)) })).json().error)
      .toBe('date_in_future');
  });
});

describe('catalogue de la plateforme', () => {
  it('publiée par la plateforme : visible et assignable partout, non modifiable par la résidence', async () => {
    const id = await createTraining({ title: 'Loi 25 : confidentialité', category: 'regulation' }, 'admin', '/platform/trainings');
    const { fileId, complete } = await upload('admin', '/platform/trainings', id, 'loi25.pdf', 'application/pdf', PDF);
    expect(complete.statusCode, complete.body).toBe(200);
    expect((await call('admin', 'GET', `/platform/training-files/${fileId}/url`)).statusCode).toBe(200);
    // Brouillon de la plateforme : invisible dans les résidences
    expect((await call('responsable', 'GET', '/trainings')).json().some((t: { id: string }) => t.id === id)).toBe(false);
    expect((await call('admin', 'POST', `/platform/trainings/${id}/publish`)).statusCode).toBe(200);

    const catalog = (await call('responsable', 'GET', '/trainings')).json();
    expect(catalog.find((t: { id: string }) => t.id === id)).toMatchObject({ scope: 'platform', status: 'published' });
    expect((await call('responsable', 'PATCH', `/trainings/${id}`, { title: 'x' })).json().error).toBe('platform_training');
    expect((await call('responsable', 'POST', `/trainings/${id}/assignments`, { userIds: [ids.prepose2] })).statusCode).toBe(201);
    expect((await call('prepose2', 'POST', `/training-files/${fileId}/view`)).json().state.status).toBe('done');

    const platform = (await call('admin', 'GET', '/platform/trainings')).json();
    expect(platform.find((t: { id: string }) => t.id === id).usage).toEqual({ residences: 1, completions: 1 });
    // Une formation d'une résidence n'est pas modifiable par la plateforme
    const own = await createTraining({ title: 'Locale' });
    expect((await call('admin', 'PATCH', `/platform/trainings/${own}`, { title: 'x' })).statusCode).toBe(404);
    expect((await call('responsable', 'GET', '/platform/trainings')).statusCode).toBe(403);
  });
});
