// Formations du personnel (migration 0018) : règles communes aux routes de
// la résidence, de la plateforme et aux rappels.
//
// État d'une formation pour une personne (le plus urgent l'emporte) :
//   done         réussie, valable
//   expiring     certification qui expire dans les RENEWAL_WINDOW_DAYS jours :
//                le renouvellement est ouvert
//   expired      certification expirée
//   overdue      assignée, échéance dépassée, jamais réussie
//   in_progress  commencée (fichier consulté ou essai du quiz)
//   todo         assignée, pas commencée
//   available    ni assignée ni commencée (formation facultative)
//
// Réussite (dans l'application) : tous les fichiers consultés ET, s'il y a
// un quiz, un essai réussi, pendant le cycle en cours. Le cycle commence à
// l'ouverture du renouvellement (fin de validité − RENEWAL_WINDOW_DAYS) :
// ce qui a été consulté avant ne compte pas pour le renouvellement.
import { randomBytes } from 'node:crypto';
import { sql } from 'kysely';
import type { Db } from './note-view.js';

export const RENEWAL_WINDOW_DAYS = 30;
export const DUE_SOON_DAYS = 3;
export const TRAINING_CATEGORIES = ['safety', 'care', 'health', 'regulation', 'hygiene', 'onboarding', 'other'] as const;
export const TRAINING_ROLES = ['prepose', 'infirmiere', 'responsable'] as const;

export type TrainingStatus = 'done' | 'expiring' | 'expired' | 'overdue' | 'in_progress' | 'todo' | 'available';
const DAY = 86_400_000;

// ---------------------------------------------------------------------
// Types de fichiers acceptés (vérifiés d'après le contenu)
// ---------------------------------------------------------------------
export type FileKind = 'document' | 'audio' | 'video';
interface FileType { kind: FileKind; extensions: string[]; inline: boolean }

export const FILE_TYPES: Record<string, FileType> = {
  'application/pdf': { kind: 'document', extensions: ['pdf'], inline: true },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { kind: 'document', extensions: ['docx'], inline: false },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': { kind: 'document', extensions: ['pptx'], inline: false },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { kind: 'document', extensions: ['xlsx'], inline: false },
  'audio/mpeg': { kind: 'audio', extensions: ['mp3'], inline: true },
  'audio/mp4': { kind: 'audio', extensions: ['m4a'], inline: true },
  'audio/wav': { kind: 'audio', extensions: ['wav'], inline: true },
  'audio/ogg': { kind: 'audio', extensions: ['ogg', 'oga'], inline: true },
  'video/mp4': { kind: 'video', extensions: ['mp4', 'm4v'], inline: true },
  'video/webm': { kind: 'video', extensions: ['webm'], inline: true },
  'video/quicktime': { kind: 'video', extensions: ['mov'], inline: true },
};
export const ACCEPTED_TYPES = Object.keys(FILE_TYPES);

export const extensionOf = (name: string) => /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toLowerCase() ?? '';

// Type réel d'après les premiers octets : le type annoncé doit être de la
// même famille (un MP4 annoncé en M4A et l'inverse se confondent : même
// conteneur, on s'en tient alors à l'extension).
export function sniffMatches(head: Buffer, mime: string): boolean {
  const ascii = (from: number, to: number) => head.subarray(from, to).toString('latin1');
  const isZip = head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
  const isFtyp = ascii(4, 8) === 'ftyp';
  switch (mime) {
    case 'application/pdf': return ascii(0, 5) === '%PDF-';
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    case 'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
      return isZip;
    case 'audio/mpeg':
      return ascii(0, 3) === 'ID3' || (head[0] === 0xff && ((head[1] ?? 0) & 0xe0) === 0xe0);
    case 'audio/wav': return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE';
    case 'audio/ogg': return ascii(0, 4) === 'OggS';
    case 'audio/mp4':
    case 'video/mp4':
      return isFtyp && ascii(8, 12) !== 'qt  ';
    case 'video/quicktime':
      return isFtyp ? ascii(8, 12) === 'qt  ' : ['moov', 'mdat', 'wide', 'free'].includes(ascii(4, 8));
    case 'video/webm': return head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
    default: return false;
  }
}

// Nom de fichier sûr, extension conservée
export function cleanFileName(name: string): string {
  const ext = extensionOf(name);
  const base = name.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, '-').replace(/\s+/g, ' ').trim()
    .replace(/\.[a-z0-9]{1,5}$/i, '').slice(0, 200) || 'fichier';
  return ext ? `${base}.${ext}` : base;
}

export const certificateCode = () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(10);
  const raw = [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
};

export const addMonths = (date: Date, months: number) => {
  const d = new Date(date);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
};

// ---------------------------------------------------------------------
// Accès : une formation visible dans une résidence
// ---------------------------------------------------------------------
export const visibleIn = (residenceId: string) =>
  sql<boolean>`(t.residence_id = ${residenceId} OR t.residence_id IS NULL)`;

// ---------------------------------------------------------------------
// État des formations d'un ensemble de personnes
// ---------------------------------------------------------------------
export interface Person {
  id: string;
  firstName: string;
  lastName: string;
  role: string;
  createdAt: Date;
}

export interface PersonTraining {
  trainingId: string;
  status: TrainingStatus;
  assigned: boolean;
  dueAt: Date | null;          // échéance de l'assignation, ou fin de validité à renouveler
  completion: { id: string; completedAt: Date; expiresAt: Date | null; score: number | null; source: string } | null;
  viewed: number;              // fichiers consultés pendant le cycle
  files: number;               // fichiers de la formation
  hasQuiz: boolean;
  passed: boolean;             // quiz réussi pendant le cycle
  lastActivityAt: Date | null;
  cycleStart: Date | null;
}

interface TrainingInfo { id: string; validity_months: number | null; status: string }

// Pour chaque personne : les formations assignées (actives) ou déjà
// commencées/réussies, avec leur état. trainingIds limite le calcul.
export async function trainingStates(
  db: Db,
  residenceId: string,
  people: Person[],
  options: { trainingIds?: string[]; includeAvailable?: boolean; now?: Date } = {},
): Promise<Map<string, PersonTraining[]>> {
  const now = options.now ?? new Date();
  const result = new Map<string, PersonTraining[]>(people.map((p) => [p.id, []]));
  if (!people.length) return result;
  const userIds = people.map((p) => p.id);
  const roles = [...new Set(people.map((p) => p.role))];
  const only = options.trainingIds;

  const [assignments, completions, views, attempts] = await Promise.all([
    db.selectFrom('training_assignments as a')
      .innerJoin('trainings as t', 't.id', 'a.training_id')
      .select(['a.training_id', 'a.user_id', 'a.role', 'a.due_days', 'a.created_at'])
      .where('a.residence_id', '=', residenceId).where('a.removed_at', 'is', null)
      .where('t.status', '=', 'published')
      .where((eb) => eb.or([eb('a.user_id', 'in', userIds), eb('a.role', 'in', roles)]))
      .$if(!!only, (q) => q.where('a.training_id', 'in', only!.length ? only! : ['00000000-0000-0000-0000-000000000000']))
      .execute(),
    db.selectFrom('training_completions')
      .select(['id', 'user_id', 'training_id', 'completed_at', 'expires_at', 'score', 'source'])
      .where('residence_id', '=', residenceId).where('user_id', 'in', userIds).where('revoked_at', 'is', null)
      .$if(!!only, (q) => q.where('training_id', 'in', only!.length ? only! : ['00000000-0000-0000-0000-000000000000']))
      .orderBy('completed_at', 'desc').execute(),
    db.selectFrom('training_progress as p')
      .innerJoin('training_files as f', 'f.id', 'p.file_id')
      .select(['p.user_id', 'f.training_id', 'p.file_id', 'p.viewed_at'])
      .where('p.residence_id', '=', residenceId).where('p.user_id', 'in', userIds)
      .where('f.status', '=', 'ready').where('f.removed_at', 'is', null)
      .$if(!!only, (q) => q.where('f.training_id', 'in', only!.length ? only! : ['00000000-0000-0000-0000-000000000000']))
      .execute(),
    db.selectFrom('training_attempts')
      .select(['user_id', 'training_id', 'passed', 'submitted_at'])
      .where('residence_id', '=', residenceId).where('user_id', 'in', userIds)
      .$if(!!only, (q) => q.where('training_id', 'in', only!.length ? only! : ['00000000-0000-0000-0000-000000000000']))
      .execute(),
  ]);

  const trainingIds = new Set<string>([
    ...assignments.map((a) => a.training_id), ...completions.map((c) => c.training_id),
    ...views.map((v) => v.training_id), ...attempts.map((a) => a.training_id), ...(only ?? []),
  ]);
  if (!trainingIds.size) return result;
  const ids = [...trainingIds];
  const [trainings, fileCounts, quizCounts] = await Promise.all([
    db.selectFrom('trainings').select(['id', 'validity_months', 'status']).where('id', 'in', ids).execute(),
    db.selectFrom('training_files').select(['training_id', (eb) => eb.fn.countAll<string>().as('n')])
      .where('training_id', 'in', ids).where('status', '=', 'ready').where('removed_at', 'is', null)
      .groupBy('training_id').execute(),
    db.selectFrom('training_questions').select(['training_id', (eb) => eb.fn.countAll<string>().as('n')])
      .where('training_id', 'in', ids).where('removed_at', 'is', null).groupBy('training_id').execute(),
  ]);
  const info = new Map<string, TrainingInfo>(trainings.map((t) => [t.id, t]));
  const fileCount = new Map(fileCounts.map((f) => [f.training_id, Number(f.n)]));
  const quiz = new Set(quizCounts.filter((q) => Number(q.n) > 0).map((q) => q.training_id));

  for (const person of people) {
    const list: PersonTraining[] = [];
    const mine = (r: { user_id: string | null }) => r.user_id === person.id;
    const assigned = assignments.filter((a) => a.user_id === person.id || a.role === person.role);
    const ids = new Set<string>([
      ...assigned.map((a) => a.training_id),
      ...completions.filter(mine).map((c) => c.training_id),
      ...views.filter(mine).map((v) => v.training_id),
      ...attempts.filter(mine).map((a) => a.training_id),
      ...(options.includeAvailable && only ? only : []),
    ]);
    for (const trainingId of ids) {
      const t = info.get(trainingId);
      if (!t) continue;
      const assignedHere = assigned.filter((a) => a.training_id === trainingId);
      // Échéance la plus proche parmi les assignations
      const dues = assignedHere.filter((a) => a.due_days !== null).map((a) => {
        const base = Math.max(a.created_at.getTime(), person.createdAt.getTime());
        return base + a.due_days! * DAY;
      });
      const assignmentDue = dues.length ? new Date(Math.min(...dues)) : null;
      const last = completions.find((c) => c.user_id === person.id && c.training_id === trainingId) ?? null;

      let cycleStart: Date | null = null;
      let status: TrainingStatus;
      let dueAt: Date | null = assignmentDue;
      if (last && (!last.expires_at || now.getTime() < last.expires_at.getTime() - RENEWAL_WINDOW_DAYS * DAY)) {
        status = 'done';
        dueAt = null;
      } else {
        if (last) {
          cycleStart = new Date(last.expires_at!.getTime() - RENEWAL_WINDOW_DAYS * DAY);
          dueAt = last.expires_at;
        }
        const files = views.filter((v) => v.user_id === person.id && v.training_id === trainingId
          && (!cycleStart || v.viewed_at >= cycleStart));
        const tries = attempts.filter((a) => a.user_id === person.id && a.training_id === trainingId
          && (!cycleStart || a.submitted_at >= cycleStart));
        const started = files.length > 0 || tries.length > 0;
        if (last) status = now >= last.expires_at! ? 'expired' : 'expiring';
        else if (assignmentDue && now >= assignmentDue && assignedHere.length) status = 'overdue';
        else if (started) status = 'in_progress';
        else status = assignedHere.length ? 'todo' : 'available';
      }
      const cycleViews = views.filter((v) => v.user_id === person.id && v.training_id === trainingId
        && (!cycleStart || v.viewed_at >= cycleStart));
      const cycleAttempts = attempts.filter((a) => a.user_id === person.id && a.training_id === trainingId
        && (!cycleStart || a.submitted_at >= cycleStart));
      const activity = [...cycleViews.map((v) => v.viewed_at), ...cycleAttempts.map((a) => a.submitted_at)];
      list.push({
        trainingId, status, assigned: assignedHere.length > 0, dueAt,
        completion: last ? {
          id: last.id, completedAt: last.completed_at, expiresAt: last.expires_at, score: last.score, source: last.source,
        } : null,
        viewed: new Set(cycleViews.map((v) => v.file_id)).size,
        files: fileCount.get(trainingId) ?? 0,
        hasQuiz: quiz.has(trainingId),
        passed: cycleAttempts.some((a) => a.passed),
        lastActivityAt: activity.length ? new Date(Math.max(...activity.map((d) => d.getTime()))) : null,
        cycleStart,
      });
    }
    result.set(person.id, list);
  }
  return result;
}

export async function personOf(db: Db, residenceId: string, userId: string): Promise<Person | null> {
  const u = await db.selectFrom('users').select(['id', 'first_name', 'last_name', 'role', 'created_at'])
    .where('id', '=', userId).where('residence_id', '=', residenceId).executeTakeFirst();
  return u ? { id: u.id, firstName: u.first_name, lastName: u.last_name, role: u.role, createdAt: u.created_at } : null;
}

export async function residencePeople(db: Db, residenceId: string): Promise<Person[]> {
  const rows = await db.selectFrom('users').select(['id', 'first_name', 'last_name', 'role', 'created_at'])
    .where('residence_id', '=', residenceId).where('is_active', '=', true).where('role', '<>', 'intervenant')
    .orderBy('last_name').orderBy('first_name').execute();
  return rows.map((u) => ({ id: u.id, firstName: u.first_name, lastName: u.last_name, role: u.role, createdAt: u.created_at }));
}

// ---------------------------------------------------------------------
// Réussite automatique : après une consultation ou un essai du quiz
// ---------------------------------------------------------------------
export async function completeIfDone(
  db: Db, residenceId: string, person: Person, trainingId: string, attempt?: { id: string; score: number },
): Promise<string | null> {
  // Deux requêtes en même temps (dernier fichier et quiz) : une seule réussite
  await sql`SELECT pg_advisory_xact_lock(hashtext(${`training:${person.id}:${trainingId}`}))`.execute(db);
  const states = await trainingStates(db, residenceId, [person], { trainingIds: [trainingId], includeAvailable: true });
  const state = states.get(person.id)?.find((s) => s.trainingId === trainingId);
  if (!state || state.status === 'done') return null;
  if (state.files === 0 && !state.hasQuiz) return null;           // formation vide
  if (state.viewed < state.files) return null;
  if (state.hasQuiz && !state.passed) return null;
  const training = await db.selectFrom('trainings').select(['validity_months']).where('id', '=', trainingId).executeTakeFirstOrThrow();
  const now = new Date();
  const lastAttempt = attempt ?? (state.hasQuiz
    ? await db.selectFrom('training_attempts').select(['id', 'score'])
      .where('residence_id', '=', residenceId).where('user_id', '=', person.id).where('training_id', '=', trainingId)
      .where('passed', '=', true).orderBy('submitted_at', 'desc').executeTakeFirst()
    : undefined);
  const row = await db.insertInto('training_completions').values({
    residence_id: residenceId, user_id: person.id, training_id: trainingId, source: 'app', completed_at: now,
    expires_at: training.validity_months ? addMonths(now, training.validity_months) : null,
    score: lastAttempt?.score ?? null, attempt_id: lastAttempt?.id ?? null,
    certificate_code: certificateCode(), recorded_by: person.id,
  }).returning('id').executeTakeFirstOrThrow();
  return row.id;
}

// ---------------------------------------------------------------------
// Rappels (tâche périodique, TRAINING_JOBS_INTERVAL_SECONDS) : échéance
// dans DUE_SOON_DAYS jours, échéance dépassée, certification qui expire
// (renouvellement ouvert). Un avis par échéance (training_reminders).
// ---------------------------------------------------------------------
export interface TrainingReminder { userId: string; trainingId: string; kind: 'due_soon' | 'overdue' | 'expiring' }

export async function dueTrainingReminders(db: Db, residenceId: string, now = new Date()): Promise<TrainingReminder[]> {
  const people = await residencePeople(db, residenceId);
  const states = await trainingStates(db, residenceId, people, { now });
  const sent: TrainingReminder[] = [];
  for (const [userId, list] of states) {
    for (const s of list) {
      let kind: TrainingReminder['kind'] | null = null;
      if (s.status === 'expiring') kind = 'expiring';
      else if (s.status === 'overdue' || s.status === 'expired') kind = 'overdue';
      else if ((s.status === 'todo' || s.status === 'in_progress') && s.dueAt
        && s.dueAt.getTime() - now.getTime() <= DUE_SOON_DAYS * DAY) kind = 'due_soon';
      if (!kind || !s.dueAt) continue;
      const row = await db.insertInto('training_reminders').values({
        residence_id: residenceId, user_id: userId, training_id: s.trainingId, kind, cycle: s.dueAt.toISOString().slice(0, 10),
      }).onConflict((oc) => oc.doNothing()).returning('user_id').executeTakeFirst();
      if (row) sent.push({ userId, trainingId: s.trainingId, kind });
    }
  }
  return sent;
}
