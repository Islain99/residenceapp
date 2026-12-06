// Formations : pièces communes aux pages (état, icônes, onglets, carte).
import { useTranslation } from 'react-i18next';
import { Link, NavLink } from 'react-router';
import type { MyTraining, TrainingFileKind, TrainingState, TrainingStatus, TrainingSummary } from '../../api/types';
import { useUser } from '../../auth/session';
import { useAccess } from '../../lib/access';
import { cx } from '../../lib/cx';
import { longDate, STATUS_TONE } from '../../lib/trainings';
import { Badge, Card } from '../ui';

const KIND_PATHS: Record<TrainingFileKind, string> = {
  document: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4',
  audio: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14a2 2 0 0 1 2-2h1v7H6a2 2 0 0 1-2-2zM20 14a2 2 0 0 0-2-2h-1v7h1a2 2 0 0 0 2-2z',
  video: 'M4 6h11a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM16 10l5-3v10l-5-3',
};

export function KindIcon({ kind, className }: { kind: TrainingFileKind; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cx('h-4 w-4 shrink-0', className)}
      fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={KIND_PATHS[kind]} />
    </svg>
  );
}

export function StatusBadge({ status }: { status: TrainingStatus }) {
  const { t } = useTranslation();
  return <Badge tone={STATUS_TONE[status]}>{t(`trainings.status.${status}`)}</Badge>;
}

// Échéance, expiration ou réussite, selon l'état
export function DueLine({ state }: { state: TrainingState }) {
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
  return <p className={cx('text-sm', tone)}>{text}</p>;
}

export function Progress({ state }: { state: TrainingState }) {
  const { t } = useTranslation();
  if (state.files === 0 && !state.hasQuiz) return null;
  const steps = state.files + (state.hasQuiz ? 1 : 0);
  const done = state.status === 'done' ? steps : state.viewed + (state.passed ? 1 : 0);
  return (
    <div className="flex items-center gap-2 text-xs text-muted">
      <div className="h-1.5 w-24 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-valuemin={0} aria-valuemax={steps} aria-valuenow={done}>
        <div className="h-full rounded-full bg-primary" style={{ width: `${steps ? (done / steps) * 100 : 0}%` }} />
      </div>
      {state.status !== 'done' && state.files > 0 && <span>{t('trainings.progress', { viewed: state.viewed, total: state.files })}</span>}
    </div>
  );
}

// Catégorie, types de contenu, durée, validité
export function TrainingMeta({ training }: { training: TrainingSummary }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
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

export function TrainingCard({ training }: { training: MyTraining }) {
  const { t } = useTranslation();
  const s = training.state;
  const action = s.status === 'overdue' && s.viewed > 0 ? 'continue' : ACTION[s.status];
  return (
    <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Link to={`/formations/${training.id}`} className="font-semibold hover:underline">{training.title}</Link>
          <StatusBadge status={s.status} />
        </div>
        <TrainingMeta training={training} />
        <DueLine state={s} />
        <Progress state={s} />
      </div>
      <Link
        to={`/formations/${training.id}`}
        className={cx('inline-flex min-h-10 shrink-0 items-center justify-center rounded-lg px-4 text-sm font-medium',
          action === 'review' ? 'border border-line hover:bg-sunken' : 'bg-primary text-on-primary hover:bg-primary/90')}
      >
        {t(`trainings.mine.${action}`)}
      </Link>
    </Card>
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
    <nav aria-label={t('trainings.tabs.label')} className="mb-6 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((tab) => (
        <NavLink key={tab.to} to={tab.to} end={tab.end}
          className={({ isActive }) => cx('-mb-px whitespace-nowrap border-b-2 px-4 py-3 text-sm font-medium',
            isActive ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-ink')}>
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
}
