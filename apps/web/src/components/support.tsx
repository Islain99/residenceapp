// Demandes aux administrateurs : liste et échange, partagés par la page d'une
// résidence (« Écrire aux administrateurs ») et celle de la plateforme (« Demandes »).
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import {
  useMarkSupportRead, useSendSupportMessage, useSupportRequest, useSupportRequests, useSupportUnread,
  type SupportFilters, type SupportSide,
} from '../api/support';
import type { SupportRequest, SupportStatus, SupportSummary } from '../api/types';
import { useUser } from '../auth/session';
import { cx } from '../lib/cx';
import { formatFull, formatWhen, fullName } from '../lib/format';
import { Badge, Button, Card, EmptyState, ErrorMessage, Loading, PageHeader, TextArea } from './ui';

const PATH: Record<SupportSide, string> = { residence: '/contact', platform: '/plateforme/demandes' };
const STATUS_TONE: Record<SupportStatus, 'info' | 'priority' | 'neutral'> = { open: 'priority', in_progress: 'info', closed: 'neutral' };

// Pastille du menu : demandes avec du nouveau
export function SupportBadge({ side }: { side: SupportSide }) {
  const { t } = useTranslation();
  const count = useSupportUnread(side);
  if (!count) return null;
  return (
    <span className="block min-w-5 rounded-full bg-[#0b8377] px-1.5 text-center text-xs leading-5 font-bold text-white" aria-label={t('shell.badges.support', { count })}>
      {count > 99 ? '99+' : count}
    </span>
  );
}

function Tags({ request }: { request: SupportSummary }) {
  const { t } = useTranslation();
  return (
    <>
      <Badge>{t(`support.kinds.${request.kind}`)}</Badge>
      <Badge tone={STATUS_TONE[request.status]}>{t(`support.statuses.${request.status}`)}</Badge>
    </>
  );
}

const Sender = ({ request }: { request: SupportSummary }) => {
  const { t } = useTranslation();
  return <>{fullName(request.author)} ({t(`common.roles.${request.author.role}`)}) · {request.residence.name}</>;
};

export function SupportList({ side, filters, empty }: { side: SupportSide; filters?: SupportFilters; empty: string }) {
  const { t } = useTranslation();
  const list = useSupportRequests(side, filters);
  if (list.isPending) return <Loading />;
  if (list.isError) return <ErrorMessage error={list.error} />;
  const items = list.data.pages.flatMap((p) => p.items);
  if (items.length === 0) return <EmptyState>{empty}</EmptyState>;
  return (
    <>
      <ul className="card divide-y divide-line px-2 py-1">
        {items.map((r) => (
          <li key={r.id}>
            <Link to={`${PATH[side]}/${r.id}`} className="flex flex-col gap-1.5 rounded-lg px-3 py-3 hover:bg-sunken sm:flex-row sm:items-center sm:gap-4">
              <span className="min-w-0 flex-1">
                <span className={cx('block break-words', r.unread ? 'font-bold' : 'font-medium')}>{r.subject}</span>
                {side === 'platform' && <span className="block text-sm text-muted"><Sender request={r} /></span>}
              </span>
              <span className="flex flex-wrap items-center gap-2">
                {r.unread && <Badge tone="positive">{t('support.unread')}</Badge>}
                <Tags request={r} />
                <time dateTime={r.lastMessageAt} className="text-xs text-muted">{formatWhen(r.lastMessageAt)}</time>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {list.hasNextPage && (
        <div className="mt-4 flex justify-center">
          <Button busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{t('support.more')}</Button>
        </div>
      )}
    </>
  );
}

export function SupportThread({ side, id, actions }: { side: SupportSide; id: string; actions?: (request: SupportRequest) => ReactNode }) {
  const { t } = useTranslation();
  const me = useUser();
  const request = useSupportRequest(side, id);
  const { mutate: markRead } = useMarkSupportRead(side);

  // Demande ouverte à l'écran : lue
  const unread = request.data?.unread ?? false;
  const newestId = request.data?.messages.at(-1)?.id;
  useEffect(() => {
    if (unread) markRead(id);
  }, [id, unread, newestId, markRead]);

  if (request.isPending) return <Loading />;
  if (request.isError) return <><BackLink side={side} /><ErrorMessage error={request.error} /></>;
  const r = request.data;
  return (
    <>
      <BackLink side={side} />
      <PageHeader
        title={r.subject}
        subtitle={side === 'platform' ? <Sender request={r} /> : undefined}
        actions={actions?.(r)}
      />
      <p className="mb-4 flex flex-wrap gap-2"><Tags request={r} /></p>
      <ol className="mb-6 flex flex-col gap-3">
        {r.messages.map((m) => {
          const mine = m.fromAdmin === (side === 'platform');
          return (
            <li key={m.id} className={cx('max-w-[42rem] rounded-2xl px-4 py-3', mine ? 'ml-6 self-end bg-info-soft' : 'card mr-6 self-start')}>
              <p className="mb-1 text-xs text-muted">
                <span className="font-semibold text-ink">{m.author.id === me.id ? t('support.thread.you') : fullName(m.author)}</span>
                {m.fromAdmin && ` · ${t('support.thread.admin')}`}{' · '}
                <time dateTime={m.createdAt}>{formatFull(m.createdAt)}</time>
              </p>
              <p className="break-words whitespace-pre-wrap">{m.body}</p>
            </li>
          );
        })}
      </ol>
      <ReplyForm key={id} side={side} id={id} closed={r.status === 'closed'} />
    </>
  );
}

function BackLink({ side }: { side: SupportSide }) {
  const { t } = useTranslation();
  return <Link to={PATH[side]} className="mb-4 inline-flex min-h-11 items-center text-sm font-medium text-primary hover:underline">← {t('support.back')}</Link>;
}

function ReplyForm({ side, id, closed }: { side: SupportSide; id: string; closed: boolean }) {
  const { t } = useTranslation();
  const send = useSendSupportMessage(side, id);
  const [body, setBody] = useState('');
  function submit(event: FormEvent) {
    event.preventDefault();
    send.mutate(body, { onSuccess: () => setBody('') });
  }
  return (
    <Card className="p-5">
      <form onSubmit={submit} className="flex flex-col gap-3">
        <TextArea label={t('support.thread.reply')} required maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)}
          hint={closed ? t(side === 'platform' ? 'support.thread.closedAdmin' : 'support.thread.reopens') : undefined} />
        <ErrorMessage error={send.error} />
        <div className="flex justify-end">
          <Button type="submit" variant="primary" busy={send.isPending} disabled={!body.trim()}>{t('support.thread.send')}</Button>
        </div>
      </form>
    </Card>
  );
}
