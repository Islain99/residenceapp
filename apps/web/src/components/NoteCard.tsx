import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { ResidentLink } from './ResidentLink';
import { useMarkRead } from '../api/hooks';
import type { Note } from '../api/types';
import { formatDay, formatTime, fullName } from '../lib/format';
import { cx } from '../lib/cx';
import { Badge, Button } from './ui';

export function NoteBadges({ note }: { note: Note }) {
  const { t } = useTranslation();
  return (
    <>
      <Badge>{note.category.label}</Badge>
      {note.isPriority && <Badge tone="priority">{t('journal.note.priority')}</Badge>}
      {note.isPositive && <Badge tone="positive">{t('journal.note.positive')}</Badge>}
      {note.status === 'annulee' && <Badge tone="danger">{t('journal.note.cancelled')}</Badge>}
      {note.isPriority && !note.readByMe && note.contentEditedAt && note.status === 'active'
        ? <Badge tone="priority">{t('journal.note.editedReread')}</Badge>
        : note.modifiedSinceRead ? <Badge tone="info">{t('journal.note.modifiedSinceRead')}</Badge>
          : note.versionCount > 0 && <Badge>{t('journal.note.edited')}</Badge>}
    </>
  );
}

export function ResidentLabel({ note }: { note: Note }) {
  const { t } = useTranslation();
  if (!note.resident) return <span className="text-muted">{t('journal.note.general')}</span>;
  return (
    <ResidentLink id={note.resident.id} className="font-semibold hover:underline">
      {fullName(note.resident)}
      {note.resident.room && <span className="font-normal text-muted"> · {t('journal.note.room', { room: note.resident.room })}</span>}
    </ResidentLink>
  );
}

// Note dans une liste, comme une ligne du cahier : l'heure dans la marge, puis
// l'essentiel et un lien vers le détail. showDay : le jour sous l'heure (inutile
// quand la liste est déjà regroupée par jour).
export function NoteCard({ note, showRead = true, showDay = true }: { note: Note; showRead?: boolean; showDay?: boolean }) {
  const { t } = useTranslation();
  const markRead = useMarkRead();
  const cancelled = note.status === 'annulee';
  const unread = !note.readByMe && !cancelled;
  return (
    <article className={cx('row @container', cancelled && 'opacity-70')}>
      <div className="grid gap-x-5 gap-y-1 @md:grid-cols-[6rem_minmax(0,1fr)]">
        <time dateTime={note.occurredAt} className="flex items-baseline gap-2 @md:block">
          <span className={cx('text-lg leading-6 whitespace-nowrap', unread ? 'font-bold' : 'text-muted')}>{formatTime(note.occurredAt)}</span>
          {showDay && <span className="text-sm text-muted @md:block">{formatDay(note.occurredAt)}</span>}
        </time>

        <div className="min-w-0">
          <header className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {unread && <span role="img" className="size-2.5 rounded-full bg-chart" title={t('journal.note.unread')} aria-label={t('journal.note.unread')} />}
            <ResidentLabel note={note} />
            <NoteBadges note={note} />
          </header>
          <Link to={`/notes/${note.id}`} className="group mt-1 block max-w-[72ch]">
            <p className={cx('line-clamp-4 whitespace-pre-line group-hover:underline group-hover:decoration-line group-hover:underline-offset-4', cancelled && 'line-through')}>{note.description}</p>
            {note.intervention && (
              <p className="mt-1 line-clamp-2 whitespace-pre-line text-muted">
                <span className="font-medium">{t('journal.note.interventionLabel')}</span>{note.intervention}
              </p>
            )}
          </Link>
          <footer className="mt-1.5 flex min-h-9 flex-wrap items-center justify-between gap-2 text-sm text-muted">
            <span>{fullName(note.author)}</span>
            {/* Consigne prioritaire : à confirmer une à une (la relève ne le fait pas) */}
            {showRead && unread && (
              <Button variant={note.isPriority ? 'primary' : 'ghost'} className="min-h-10 px-3" busy={markRead.isPending} onClick={() => markRead.mutate(note.id)}>
                {note.isPriority ? t('journal.note.readPriority') : t('journal.note.markRead')}
              </Button>
            )}
          </footer>
        </div>
      </div>
    </article>
  );
}
