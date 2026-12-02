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
import { Badge, Button, EmptyState, ErrorMessage, Loading, PageHeader } from '../components/ui';
import { formatDate, formatWhen, fullName } from '../lib/format';
import { formatShiftTimes } from '../lib/schedule';

export function HandoverPage() {
  const { t } = useTranslation();
  const user = useUser();
  const handover = useHandover();
  const ack = useAcknowledgeHandover();
  const { can } = useAccess();   // sections des modules masqués : absentes
  const [done, setDone] = useState(false);

  if (handover.isPending) return <Loading />;
  if (handover.isError) return <ErrorMessage error={handover.error} />;

  const h = handover.data;
  const priority = h.notes.filter((n) => n.isPriority);
  const others = h.notes.filter((n) => !n.isPriority);
  const pending = priority.filter((n) => !n.readByMe).length;   // consignes à confirmer d'abord

  async function acknowledge() {
    await ack.mutateAsync(h.generatedAt);
    setDone(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <>
      <PageHeader
        title={t('journal.handover.hello', { name: user.firstName })}
        subtitle={h.lastHandoverAt
          ? t('journal.handover.since', { when: formatWhen(h.since) })
          : t('journal.handover.first')}
      />

      {done && (
        <p role="status" className="mb-4 rounded-lg bg-positive-soft px-4 py-3 text-sm font-medium text-positive">
          {t('journal.handover.confirmed')}
        </p>
      )}

      <div className="mb-6 flex flex-wrap gap-2">
        <Badge tone="info">{t('journal.handover.notes', { count: h.counts.notes })}</Badge>
        <Badge tone="priority">{t('journal.handover.priority', { count: h.counts.priority })}</Badge>
        <Badge>{t('journal.handover.unread', { count: h.counts.unread })}</Badge>
        {can('followUps') && (
          <Badge tone={h.followUps.some((f) => f.isOverdue) ? 'danger' : 'neutral'}>
            {t('journal.handover.followUps', { count: h.followUps.length })}
          </Badge>
        )}
      </div>

      <PushPrompt />
      <AnnouncementsToConfirm />
      {can('absences') && isSupervisor(user.role) && <ShiftsToFill />}

      {priority.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-1 text-lg font-semibold text-priority">{t('journal.handover.priorityTitle')}</h2>
          <p className="mb-3 text-sm text-muted">
            {pending > 0
              ? t('journal.handover.priorityPending', { count: pending })
              : t('journal.handover.priorityAllRead')}
          </p>
          <div className="flex flex-col gap-3">{priority.map((n) => <NoteCard key={n.id} note={n} />)}</div>
        </section>
      )}

      {h.appointments.length > 0 && (
        <section className="mb-8">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold">{t('journal.handover.appointments')}</h2>
            {can('agenda') && <Link to="/agenda" className="text-sm text-primary hover:underline">{t('journal.handover.agendaLink')}</Link>}
          </div>
          <ul className="flex flex-col gap-2">{h.appointments.map((a) => <AppointmentItem key={a.id} appointment={a} showDate />)}</ul>
        </section>
      )}

      {can('followUps') && (
        <section className="mb-8">
          <h2 className="mb-3 text-lg font-semibold">{t('journal.handover.followUpsTitle')}</h2>
          {h.followUps.length === 0
            ? <EmptyState>{t('journal.handover.noFollowUps')}</EmptyState>
            : <ul className="flex flex-col gap-3">{h.followUps.map((f) => <FollowUpItem key={f.id} followUp={f} />)}</ul>}
        </section>
      )}

      <section className="mb-8">
        <h2 className="mb-3 text-lg font-semibold">{t('journal.handover.newNotes')}</h2>
        {others.length === 0
          ? <EmptyState>{t('journal.handover.noNewNotes')}</EmptyState>
          : <div className="flex flex-col gap-3">{others.map((n) => <NoteCard key={n.id} note={n} />)}</div>}
        {h.truncated && (
          <p className="mt-3 text-sm text-muted">
            {t('journal.handover.truncated')} <Link to="/journal" className="text-primary underline">{t('journal.handover.seeJournal')}</Link>
          </p>
        )}
      </section>

      {/* Téléphone : espace réservé sous la dernière note, que la barre fixe ne cache pas */}
      <div aria-hidden className="h-24 md:hidden" />
      {/* Barre de confirmation. Téléphone : fixée juste au-dessus de la barre du
          bas (--nav-h), même quand la relève est courte. Ordinateur : carte
          collée au bas de l'écran en défilant. */}
      <div className="fixed inset-x-0 bottom-[var(--nav-h)] z-[5] flex flex-col items-center gap-1 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur md:sticky md:inset-x-auto md:bottom-4 md:rounded-xl md:border md:shadow-lg">
        <Button data-tour="handover-ack" variant="primary" className="w-full sm:w-auto" busy={ack.isPending} disabled={pending > 0} onClick={acknowledge}>
          {t('journal.handover.acknowledge')}
        </Button>
        <p className="text-center text-xs text-muted">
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
    <section className="mb-8">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-priority">{t('journal.handover.announcementsTitle')}</h2>
        {can('messaging', 'full') && <Link to={`/messages/${pending[0]!.conversationId}`} className="text-sm text-primary hover:underline">{t('journal.handover.announcementsLink')}</Link>}
      </div>
      <ul className="flex flex-col gap-3">
        {pending.map((m) => (
          <li key={m.id} className="rounded-xl border border-l-4 border-priority/60 bg-surface p-4">
            <p className="mb-1 text-sm"><span className="font-semibold">{fullName(m.author)}</span> <span className="text-muted">{formatWhen(m.createdAt)}</span></p>
            <p className="whitespace-pre-wrap break-words">{m.body}</p>
            <Button variant="primary" className="mt-3 min-h-9" busy={ack.isPending && ack.variables === m.id} onClick={() => ack.mutate(m.id)}>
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
    <section className="mb-8">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-danger">{t('absences.handover.title')}</h2>
        {user.role === 'responsable' && (
          <Link to="/horaires/absences?section=uncovered" className="text-sm text-primary hover:underline">{t('absences.handover.manage')}</Link>
        )}
      </div>
      <ul className="flex flex-col gap-2">
        {soon.map((s) => (
          <li key={s.shiftId} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface px-4 py-3 text-sm">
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
