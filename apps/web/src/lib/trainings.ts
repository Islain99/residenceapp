// Formations : petites règles d'affichage partagées par les pages.
import type { TrainingCategory, TrainingFile, TrainingState, TrainingStatus } from '../api/types';
import { formatWith } from './format';

// Type à annoncer à l'API d'après l'extension (le navigateur ne connaît pas
// toujours le type d'un .m4a ou d'un .mov). Même liste que l'API
// (apps/api/src/lib/trainings.ts) ; l'API vérifie ensuite le contenu.
export const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
};
export const ACCEPT = Object.keys(MIME_BY_EXTENSION).map((e) => `.${e}`).join(',');
export const mimeFor = (name: string) => MIME_BY_EXTENSION[/\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? ''] ?? null;

export const TRAINING_CATEGORIES: TrainingCategory[] = ['safety', 'care', 'health', 'regulation', 'hygiene', 'onboarding', 'other'];

export type Tone = 'neutral' | 'priority' | 'positive' | 'danger' | 'info';
export const STATUS_TONE: Record<TrainingStatus, Tone> = {
  done: 'positive', expiring: 'priority', expired: 'danger', overdue: 'danger', in_progress: 'info', todo: 'neutral', available: 'neutral',
};



export function formatSize(bytes: number, locale: string) {
  const units = ['o', 'Ko', 'Mo', 'Go'];
  const en = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) { value /= 1024; i += 1; }
  const n = new Intl.NumberFormat(locale, { maximumFractionDigits: value < 10 && i > 0 ? 1 : 0 }).format(value);
  return `${n} ${(locale.startsWith('fr') ? units : en)[i]}`;
}

// Jours jusqu'à une date (négatif : dépassée)
export const daysUntil = (iso: string) => Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000);

// Une date sans l'heure, dans la langue choisie
export const longDate = (iso: string) => formatWith(new Date(iso), { day: 'numeric', month: 'long', year: 'numeric' });

// Position dans une vidéo ou un audio : 4:07, 1:02:30
export function clock(seconds: number) {
  const s = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const [h, m, r] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), String(s % 60).padStart(2, '0')];
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

// Étapes d'une formation : chaque contenu, puis le questionnaire
export function trainingSteps(state: TrainingState) {
  const total = state.files + (state.hasQuiz ? 1 : 0);
  const done = state.status === 'done' ? total : state.viewed + (state.passed ? 1 : 0);
  return { total, done, percent: total ? Math.round((done / total) * 100) : 0 };
}

// Format d'un fichier, d'après son type (étiquette de sa vignette)
export type FileFormat = 'pdf' | 'word' | 'slides' | 'sheet' | 'audio' | 'video';
export function fileFormat(file: Pick<TrainingFile, 'kind' | 'mimeType'>): FileFormat {
  if (file.kind !== 'document') return file.kind;
  if (file.mimeType === MIME_BY_EXTENSION.docx) return 'word';
  if (file.mimeType === MIME_BY_EXTENSION.pptx) return 'slides';
  if (file.mimeType === MIME_BY_EXTENSION.xlsx) return 'sheet';
  return 'pdf';
}
