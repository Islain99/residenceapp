// Relève de quart : page d'accueil. Ce qui s'est passé depuis ma dernière
// relève, puis « J'ai pris connaissance ».
//
// Les consignes prioritaires se confirment une à une ; ensuite seulement,
// « J'ai pris connaissance » confirme la lecture des notes ordinaires.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAccess } from '../lib/access';
import { Link } from 'react-router';
import { PushPrompt } from '../components/PushPrompt';
import { useAckAnnouncement, useAcknowledgeHandover, useHandover, useMessagingSummary, useUncoveredShifts } from '../api/hooks';
import { isSupervisor, useUser } from '../auth/session';
import { AppointmentItem } from '../components/Appointments';
import { FollowUpItem } from '../components/FollowUps';
import { NoteCard } from '../components/NoteCard';
import { Badge, Button, EmptyState, ErrorMessage, Loading } from '../components/ui';
import { formatDate, formatDayHeading, formatWhen, fullName } from '../lib/format';
import { formatShiftTimes } from '../lib/schedule';

export function HandoverPage() {
  const { t } = useTranslation();
  const user = useUser();
  const handover = useHandover();
  const ack = useAcknowledgeHandover();
  const { can } = useAccess();   // sections des modules masqués : absentes
  const [done, setDone] = useState(false);
  const [today] = useState(() => new Date());

  if (handover.isPending) return <Loading />;
  if (handover.isError) return <ErrorMessage error={handover.error} />;

  const h = handover.data;
  const priority = h.notes.filter((n) => n.isPriority);
  const others = h.notes.filter((n) => !n.isPriority);
  const pending = priority.filter((n) => !n.readByMe).length;   // consignes à confirmer d'abord

  // Ce qui s'est passé, en une phrase ; ce qui est à zéro n'est pas dit
  const overdue = h.followUps.some((f) => f.isOverdue);
  const summary = [
    { text: t('journal.handover.notes', { count: h.counts.notes }), className: 'font-semibold' },
    ...(h.counts.priority ? [{ text: t('journal.handover.priority', { count: h.counts.priority }), className: 'font-semibold text-priority' }] : []),
    ...(h.counts.unread ? [{ text: t('journal.handover.unread', { count: h.counts.unread }), className: 'font-semibold' }] : []),
    ...(can('followUps') && h.followUps.length
      ? [{ text: t('journal.handover.followUps', { count: h.followUps.length }), className: overdue ? 'font-semibold text-danger' : 'font-semibold' }] : []),
  ];

  async function acknowledge() {
    await ack.mutateAsync(h.generatedAt);
    setDone(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <>
      <header className="mb-8">
        <p className="text-muted first-letter:uppercase">{formatDayHeading(today)}</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight md:text-5xl">{t('journal.handover.hello', { name: user.firstName })}</h1>
        <p className="mt-4 text-lg">
          {summary.map((part, i) => <span key={part.text}>{i > 0 && ', '}<span className={part.className}>{part.text}</span></span>)}
          {'. '}
          <span className="text-muted">
            {h.lastHandoverAt ? t('journal.handover.since', { when: formatWhen(h.since) }) : t('journal.handover.first')}
          </span>
        </p>
      </header>

      {done && (
        <p role="status" className="mb-6 rounded-lg bg-positive-soft px-4 py-3 font-medium text-positive">
          {t('journal.handover.confirmed')}
        </p>
      )}

      <PushPrompt />
      <AnnouncementsToConfirm />

      {priority.length > 0 && (
        <section className="mb-10">
          <h2 className="text-2xl font-bold text-priority">{t('journal.handover.priorityTitle')}</h2>
          <p className="mt-1 mb-3 text-muted">
            {pending > 0
              ? t('journal.handover.priorityPending', { count: pending })
              : t('journal.handover.priorityAllRead')}
          </p>
          <div>{priority.map((n) => <NoteCard key={n.id} note={n} />)}</div>
        </section>
      )}

      {/* Grand écran : ce qui est à faire à droite, à côté des notes. Ailleurs,
          ce qui est à faire passe avant les notes. */}
      <div className="grid gap-x-12 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="xl:order-2">
          {can('absences') && isSupervisor(user.role) && <ShiftsToFill />}

          {can('followUps') && (
            <section className="mb-10">
              <h2 className="mb-3 text-xl font-bold">{t('journal.handover.followUpsTitle')}</h2>
              {h.followUps.length === 0
                ? <EmptyState>{t('journal.handover.noFollowUps')}</EmptyState>
                : <ul>{h.followUps.map((f) => <FollowUpItem key={f.id} followUp={f} />)}</ul>}
            </section>
          )}

          {h.appointments.length > 0 && (
            <section className="mb-10">
              <div className="mb-3 flex items-baseline justify-between gap-3">
                <h2 className="text-xl font-bold">{t('journal.handover.appointments')}</h2>
                {can('agenda') && <Link to="/agenda" className="shrink-0 text-primary hover:underline">{t('journal.handover.agendaLink')}</Link>}
              </div>
              <ul>{h.appointments.map((a) => <AppointmentItem key={a.id} appointment={a} showDate />)}</ul>
            </section>
          )}
        </div>

        <section className="mb-10">
          <h2 className="mb-3 text-xl font-bold">{t('journal.handover.newNotes')}</h2>
          {others.length === 0
            ? <EmptyState>{t('journal.handover.noNewNotes')}</EmptyState>
            : <div>{others.map((n) => <NoteCard key={n.id} note={n} />)}</div>}
          {h.truncated && (
            <p className="mt-3 text-muted">
              {t('journal.handover.truncated')} <Link to="/journal" className="text-primary underline">{t('journal.handover.seeJournal')}</Link>
            </p>
          )}
        </section>
      </div>

      {/* Téléphone : espace réservé sous la dernière note, que la barre fixe ne cache pas */}
      <div aria-hidden className="h-24 md:hidden" />
      {/* Barre de confirmation. Téléphone : fixée juste au-dessus de la barre du
          bas (--nav-h), même quand la relève est courte. Ordinateur : bande
          collée au bas de l'écran en défilant. */}
      <div className="fixed inset-x-0 bottom-[var(--nav-h)] z-[5] flex flex-col items-center gap-x-5 gap-y-1 border-t border-line bg-surface px-4 py-3 md:sticky md:inset-x-auto md:bottom-0 md:-mx-8 md:flex-row md:px-8 md:py-4">
        <Button data-tour="handover-ack" variant="primary" className="min-h-12 w-full shrink-0 px-6 text-base whitespace-nowrap sm:w-auto" busy={ack.isPending} disabled={pending > 0} onClick={acknowledge}>
          {t('journal.handover.acknowledge')}
        </Button>
        <p className="text-center text-sm text-muted md:text-left">
          {pending > 0
            ? t('journal.handover.confirmFirst', { count: pending })
            : t('journal.handover.willMarkRead')}
        </p>
        <ErrorMessage error={ack.error} />
      </div>
    </>
  );
}

// Annonces de la messagerie pas encore confirmées : en tête de la relève
function AnnouncementsToConfirm() {
  const { t } = useTranslation();
  const { can, allowed } = useAccess();
  // Annonces masquées pour la personne (fonctionnalités activables) : rien à confirmer
  const summary = useMessagingSummary(allowed('announcements'));
  const ack = useAckAnnouncement();
  const pending = summary.data?.announcements ?? [];
  if (pending.length === 0) return null;
  return (
    <section className="mb-10">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-2xl font-bold text-priority">{t('journal.handover.announcementsTitle')}</h2>
        {can('messaging', 'full') && <Link to={`/messages/${pending[0]!.conversationId}`} className="shrink-0 text-primary hover:underline">{t('journal.handover.announcementsLink')}</Link>}
      </div>
      <ul>
        {pending.map((m) => (
          <li key={m.id} className="row">
            <p className="mb-1"><span className="font-semibold">{fullName(m.author)}</span> <span className="text-muted">{formatWhen(m.createdAt)}</span></p>
            <p className="max-w-[72ch] text-lg whitespace-pre-wrap break-words">{m.body}</p>
            <Button variant="primary" className="mt-3" busy={ack.isPending && ack.variables === m.id} onClick={() => ack.mutate(m.id)}>
              {t('journal.handover.announcementRead')}
            </Button>
          </li>
        ))}
      </ul>
      <ErrorMessage error={ack.error} />
    </section>
  );
}

// Responsable, infirmière : quarts d'employés absents encore à combler dans
// les prochaines 24 heures (sans le motif de l'absence)
function ShiftsToFill() {
  const { t } = useTranslation();
  const user = useUser();
  const uncovered = useUncoveredShifts();
  const [now] = useState(() => Date.now());
  const soon = uncovered.data?.filter((s) => new Date(s.startsAt).getTime() - now < 24 * 3_600_000) ?? [];
  if (soon.length === 0) return null;
  return (
    <section className="mb-10">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-xl font-bold text-danger">{t('absences.handover.title')}</h2>
        {user.role === 'responsable' && (
          <Link to="/horaires/absences?section=uncovered" className="shrink-0 text-primary hover:underline">{t('absences.handover.manage')}</Link>
        )}
      </div>
      <ul>
        {soon.map((s) => (
          <li key={s.shiftId} className="row flex flex-wrap items-center gap-2">
            <span className="first-letter:uppercase">
              {t('absences.handover.item', { date: formatDate(s.workDate), times: formatShiftTimes(s.startTime, s.endTime), type: s.shiftType, name: fullName(s.absentUser) })}
            </span>
            {s.offer
              ? <Badge tone="priority">{t('absences.manage.offered', { count: s.offer.available })}</Badge>
              : <Badge tone="danger">{t('absences.schedule.toFill')}</Badge>}
          </li>
        ))}
      </ul>
    </section>
  );
}
