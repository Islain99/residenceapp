// Formations : pièces communes aux pages (état, icônes, onglets, carte).
import { useTranslation } from 'react-i18next';
import { Link, NavLink } from 'react-router';
import type {
  MyTraining, TrainingCategory, TrainingFile, TrainingFileKind, TrainingState, TrainingStatus, TrainingSummary,
} from '../../api/types';
import { useUser } from '../../auth/session';
import { useAccess } from '../../lib/access';
import { cx } from '../../lib/cx';
import { fileFormat, longDate, STATUS_TONE, trainingSteps, type FileFormat } from '../../lib/trainings';
import { Badge } from '../ui';
import { PlayerIcon } from './PlayerIcon';

const KIND_PATHS: Record<TrainingFileKind, string> = {
  document: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4',
  audio: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14a2 2 0 0 1 2-2h1v7H6a2 2 0 0 1-2-2zM20 14a2 2 0 0 0-2-2h-1v7h1a2 2 0 0 0 2-2z',
  video: 'M4 6h11a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM16 10l5-3v10l-5-3',
};

export function KindIcon({ kind, className = 'size-4' }: { kind: TrainingFileKind; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cx('shrink-0', className)}
      fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={KIND_PATHS[kind]} />
    </svg>
  );
}

// Vignette d'un fichier : icône et format, une couleur par format
const FORMAT_TONE: Record<FileFormat, string> = {
  pdf: 'bg-danger-soft text-danger', word: 'bg-info-soft text-primary', slides: 'bg-priority-soft text-priority',
  sheet: 'bg-positive-soft text-positive', audio: 'bg-auto-soft text-auto', video: 'bg-side-hover text-white',
};

export function FileTile({ file, large }: { file: Pick<TrainingFile, 'kind' | 'mimeType'>; large?: boolean }) {
  const { t } = useTranslation();
  const format = fileFormat(file);
  return (
    <span className={cx('flex shrink-0 flex-col items-center justify-center gap-0.5 font-bold', FORMAT_TONE[format],
      large ? 'h-28 w-24 rounded-2xl text-sm' : 'size-12 rounded-xl text-[0.6875rem] leading-none')}>
      <KindIcon kind={file.kind} className={large ? 'size-10' : 'size-5'} />
      {t(`trainings.formats.${format}`)}
    </span>
  );
}

// Bandeau d'une formation : une couleur et un pictogramme par catégorie
const CATEGORY_ART: Record<TrainingCategory, { color: string; path: string }> = {
  safety: { color: '#a35410', path: 'M12 3 4.5 6v5.500c0 4.5 3 8 7.5 9.5 4.5-1.5 7.5-5 7.5-9.500V6zM9 12l2.2 2.200L15.2 10' },
  care: { color: '#0d7a70', path: 'M12 20s-7.5-4.5-7.5-10A4.2 4.2 0 0 1 12 7.4 4.2 4.2 0 0 1 19.5 10c0 5.5-7.5 10-7.5 10z' },
  health: { color: '#a8324a', path: 'M3 12.500h4l2.5-6.5 4.5 12 2.5-5.500H21' },
  regulation: { color: '#1f5a9e', path: 'M12 4v16M8 20h8M5 7l7-1.500L19 7M5 7l-2.5 6.500a2.7 2.7 0 0 0 5 0zM19 7l-2.5 6.500a2.7 2.7 0 0 0 5 0z' },
  hygiene: { color: '#14708f', path: 'M12 3.500s6 6.5 6 10.500a6 6 0 0 1-12 0c0-4 6-10.5 6-10.500zM9.5 14.500a2.5 2.5 0 0 0 2.5 2.5' },
  onboarding: { color: '#6a45b0', path: 'M5 20V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v15M3 20h18M15 6.500l4 1V20M11.5 12v.5' },
  other: { color: '#4a5f7c', path: 'M12 6.500C10 5 7 4.5 3.5 4.500v13c3.5 0 6.5.5 8.5 2 2-1.5 5-2 8.5-2v-13C17 4.5 14 5 12 6.500zM12 6.500v13' },
};

export function CategoryArt({ category, className }: { category: TrainingCategory; className?: string }) {
  const art = CATEGORY_ART[category];
  return (
    <span aria-hidden className={cx('training-art flex items-center justify-center text-white', className)} style={{ '--art': art.color } as React.CSSProperties}>
      <svg viewBox="0 0 24 24" className="size-12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
        <path d={art.path} />
      </svg>
    </span>
  );
}

// Avancement sur fond bleu nuit : un anneau ; sur téléphone, une simple barre
export function ProgressRing({ state }: { state: TrainingState }) {
  const { t } = useTranslation();
  const { total, done, percent } = trainingSteps(state);
  if (!total) return null;
  const a11y = { role: 'progressbar', 'aria-label': t('trainings.view.progress'), 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': done } as const;
  return <>
    <div {...a11y} className="flex items-center gap-3 text-sm sm:hidden">
      <span className="h-2 flex-1 overflow-hidden rounded-full bg-white/15">
        <span className="block h-full rounded-full bg-window transition-[width] duration-700" style={{ width: `${percent}%` }} />
      </span>
      <span className="font-semibold tabular-nums">{t('trainings.view.steps', { done, total })}</span>
    </div>
    <div {...a11y} className="relative hidden size-28 shrink-0 items-center justify-center sm:flex">
      <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90" fill="none" strokeWidth="9" aria-hidden>
        <circle cx="50" cy="50" r="44" className="stroke-white/15" />
        {done > 0 && (
          <circle cx="50" cy="50" r="44" pathLength={100} strokeLinecap="round" strokeDasharray={`${percent} 100`}
            className="gauge-draw stroke-window transition-[stroke-dasharray] duration-700" />
        )}
      </svg>
      <span className="text-center">
        <span className="block text-2xl leading-none font-bold tabular-nums">{percent} %</span>
        <span className="mt-1 block text-xs text-side-text">{t('trainings.view.steps', { done, total })}</span>
      </span>
    </div>
  </>;
}

export function StatusBadge({ status }: { status: TrainingStatus }) {
  const { t } = useTranslation();
  return <Badge tone={STATUS_TONE[status]}>{t(`trainings.status.${status}`)}</Badge>;
}

// Échéance, expiration ou réussite, selon l'état
export function DueLine({ state, night }: { state: TrainingState; night?: boolean }) {
  const { t } = useTranslation();
  const date = longDate;
  let text: string | null = null;
  let tone = 'text-muted';
  const c = state.completion;
  if (state.status === 'expired' && c?.expiresAt) { text = t('trainings.due.expired', { date: date(c.expiresAt) }); tone = 'text-danger'; }
  else if (state.status === 'expiring' && c?.expiresAt) { text = t('trainings.due.expires', { date: date(c.expiresAt) }); tone = 'text-priority'; }
  else if (state.status === 'overdue' && state.dueAt) { text = t('trainings.due.late', { date: date(state.dueAt) }); tone = 'text-danger'; }
  else if (state.status === 'done' && c) {
    text = c.expiresAt
      ? `${t('trainings.due.completed', { date: date(c.completedAt) })} · ${t('trainings.due.validUntil', { date: date(c.expiresAt) })}`
      : t('trainings.due.completed', { date: date(c.completedAt) });
  } else if (state.dueAt) text = t('trainings.due.on', { date: date(state.dueAt) });
  if (!text) return null;
  // Sur fond bleu nuit, l'état se lit dans l'étiquette : texte clair partout
  return <p className={cx('text-sm', night ? 'text-side-text' : tone)}>{text}</p>;
}

export function Progress({ state }: { state: TrainingState }) {
  const { t } = useTranslation();
  const { total: steps, done, percent } = trainingSteps(state);
  if (!steps) return null;
  return (
    <div className="flex items-center gap-2 text-xs text-muted">
      <div className="h-1.5 w-24 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-valuemin={0} aria-valuemax={steps} aria-valuenow={done}>
        <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
      </div>
      {state.status !== 'done' && state.files > 0 && <span>{t('trainings.progress', { viewed: state.viewed, total: state.files })}</span>}
    </div>
  );
}

// Catégorie, types de contenu, durée, validité
export function TrainingMeta({ training, night }: { training: TrainingSummary; night?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className={cx('flex flex-wrap items-center gap-x-3 gap-y-1', night ? 'text-sm text-side-text' : 'text-xs text-muted')}>
      <span>{t(`trainings.categories.${training.category}`)}</span>
      {training.kinds.length > 0 && (
        <span className="flex items-center gap-1">
          {training.kinds.map((k) => <KindIcon key={k} kind={k} />)}
          <span className="sr-only">{training.kinds.map((k) => t(`trainings.kinds.${k}`)).join(', ')}</span>
        </span>
      )}
      {training.estimatedMinutes && <span>{t('trainings.minutes', { count: training.estimatedMinutes })}</span>}
      <span>{training.validityMonths ? t('trainings.validity', { count: training.validityMonths }) : t('trainings.validityNone')}</span>
      {training.scope === 'platform' && <Badge tone="info">{t('trainings.platformBadge')}</Badge>}
    </div>
  );
}

const ACTION: Record<TrainingStatus, 'start' | 'continue' | 'renew' | 'review'> = {
  todo: 'start', available: 'start', overdue: 'start', in_progress: 'continue', expiring: 'renew', expired: 'renew', done: 'review',
};

const trainingAction = (s: TrainingState) => (s.status === 'overdue' && s.viewed > 0 ? 'continue' : ACTION[s.status]);

// Toute la carte mène à la formation
export function TrainingCard({ training }: { training: MyTraining }) {
  const { t } = useTranslation();
  const s = training.state;
  return (
    <article className="card card-lift group relative flex flex-col overflow-hidden">
      <div className="relative">
        <CategoryArt category={training.category} className="h-28 w-full" />
        <span className="absolute top-3 left-3"><StatusBadge status={s.status} /></span>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-5">
        <h3 className="text-lg leading-snug font-semibold tracking-tight">
          <Link to={`/formations/${training.id}`} className="after:absolute after:inset-0 after:rounded-[1.25rem]">{training.title}</Link>
        </h3>
        <TrainingMeta training={training} />
        <DueLine state={s} />
        <div className="mt-auto flex flex-col gap-3 pt-2">
          {s.status !== 'done' && s.status !== 'available' && <Progress state={s} />}
          <span className="flex items-center gap-1 text-sm font-semibold text-primary">
            {t(`trainings.mine.${trainingAction(s)}`)}
            <PlayerIcon name="next" className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
          </span>
        </div>
      </div>
    </article>
  );
}

// La formation à reprendre en premier (la plus urgente), en grand
export function NextTraining({ training }: { training: MyTraining }) {
  const { t } = useTranslation();
  const s = training.state;
  return (
    <section className="night mb-8 flex flex-col gap-6 rounded-3xl p-6 shadow-card sm:flex-row sm:items-center sm:p-8">
      <div className="min-w-0 flex-1 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm font-medium text-window">{t('trainings.mine.next')}</p>
          <StatusBadge status={s.status} />
        </div>
        <h2 className="text-2xl leading-tight font-bold tracking-tight sm:text-3xl">{training.title}</h2>
        {training.description && <p className="line-clamp-2 max-w-prose text-side-text">{training.description}</p>}
        <TrainingMeta training={training} night />
        <DueLine state={s} night />
        <Link to={`/formations/${training.id}`} className="mt-2 inline-flex min-h-12 items-center gap-2 rounded-full bg-white px-6 font-semibold text-side transition hover:bg-white/90 active:scale-[0.98]">
          <PlayerIcon name="play" /> {t(`trainings.mine.${trainingAction(s)}`)}
        </Link>
      </div>
      <ProgressRing state={s} />
    </section>
  );
}

// Onglets : mes formations ; catalogue et suivi (responsable)
export function TrainingTabs() {
  const { t } = useTranslation();
  const user = useUser();
  const { can } = useAccess();
  const manager = user.role === 'responsable' && can('trainings', 'full');
  if (!manager) return null;
  const tabs = [
    { to: '/formations', label: t('trainings.tabs.mine'), end: true },
    { to: '/formations/catalogue', label: t('trainings.tabs.catalog'), end: false },
    { to: '/formations/suivi', label: t('trainings.tabs.tracking'), end: false },
  ];
  return (
    <nav aria-label={t('trainings.tabs.label')} className="tabs mb-6">
      {tabs.map((tab) => (
        <NavLink key={tab.to} to={tab.to} end={tab.end}
          >
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
}
