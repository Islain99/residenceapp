// Relève de quart : page d'accueil et tableau de bord. Ce qui s'est passé depuis ma dernière
// relève, puis « J'ai pris connaissance ».
//
// Les consignes prioritaires se confirment une à une ; ensuite seulement,
// « J'ai pris connaissance » confirme la lecture des notes ordinaires.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAccess } from '../lib/access';
import { Link, useNavigate } from 'react-router';
import { PushPrompt } from '../components/PushPrompt';
import { useAckAnnouncement, useAcknowledgeHandover, useCreateNote, useHandover, useMessagingSummary, useUncoveredShifts } from '../api/hooks';
import { isSupervisor, useUser } from '../auth/session';
import { DashCard, MyShiftCard, NextAppointments, ReadingGauge, StatCard, TeamOnShift, WeekBars } from '../components/dashboard';
import { FollowUpItem } from '../components/FollowUps';
import { NavIcon } from '../components/NavIcon';
import { NoteCard } from '../components/NoteCard';
import { NoteForm } from '../components/NoteForm';
import { Badge, Button, Card, Dialog, ErrorMessage, Loading, PageTitle } from '../components/ui';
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
  const [writing, setWriting] = useState(false);
  const createNote = useCreateNote();
  const navigate = useNavigate();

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

  const overdueCount = h.followUps.filter((f) => f.isOverdue).length;

  return (
    <>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <p className="mb-1 text-muted first-letter:uppercase">{formatDayHeading(today)}</p>
          <PageTitle>{t('journal.handover.hello', { name: user.firstName })}</PageTitle>
          <p className="mt-1.5 text-muted">
            {h.lastHandoverAt ? t('journal.handover.since', { when: formatWhen(h.since) }) : t('journal.handover.first')}
          </p>
        </div>
        {can('journal', 'full') && (
          <Button variant="primary" className="min-h-12 px-6 text-base" onClick={() => setWriting(true)}>{t('journal.journal.newNote')}</Button>
        )}
      </header>

      {done && (
        <p role="status" className="mb-6 rounded-xl bg-positive-soft px-5 py-3 font-medium text-positive">
          {t('journal.handover.confirmed')}
        </p>
      )}
      <PushPrompt />

      <div className="enter mb-4 grid grid-cols-2 gap-3 sm:gap-4 xl:auto-cols-fr xl:grid-flow-col xl:grid-cols-none">
        <StatCard hero title={t('journal.dash.statUnread')} value={h.counts.unread} to="/journal?unread=true"
          note={t('journal.dash.ofNotes', { count: h.counts.notes })} />
        <StatCard title={t('journal.dash.statPriority')} value={pending} to="/journal?priority=true"
          note={priority.length === 0 ? t('journal.dash.noPriority') : pending ? t('journal.dash.ofPriority', { count: priority.length }) : t('journal.handover.priorityAllRead')} />
        {can('followUps') && (
          <StatCard title={t('journal.handover.followUpsTitle')} value={h.followUps.length} to="/suivis" alert={overdueCount > 0}
            note={overdueCount ? t('journal.dash.overdue', { count: overdueCount }) : t('journal.dash.noneOverdue')} />
        )}
        {can('agenda') && (
          <StatCard title={t('journal.dash.statAppointments')} value={h.appointments.length} to="/agenda" note={t('journal.dash.next24')} />
        )}
      </div>

      {/* Grand écran : deux colonnes. Téléphone et tablette : une seule, où ce
          qui est à confirmer et à faire passe avant les chiffres et les notes. */}
      <div className="flex flex-col gap-4 xl:grid xl:grid-cols-[minmax(0,1fr)_25rem] xl:items-start">
        <div className="enter contents min-w-0 flex-col gap-4 xl:flex">
          <AnnouncementsToConfirm />
          {priority.length > 0 && (
            <Card className="order-1 p-5">
              <h2 className="flex items-center gap-3 text-xl font-bold tracking-tight text-priority">
                <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-window text-side"><NavIcon name="incidents" className="size-5" /></span>
                {t('journal.handover.priorityTitle')}
              </h2>
              <p className="mt-2 mb-3 text-muted">
                {pending > 0
                  ? t('journal.handover.priorityPending', { count: pending })
                  : t('journal.handover.priorityAllRead')}
              </p>
              <div>{priority.map((n) => <NoteCard key={n.id} note={n} />)}</div>
            </Card>
          )}
          <div className="order-6 grid gap-4 md:grid-cols-2">
            {can('agenda') && <WeekBars />}
            <ReadingGauge counts={h.counts} toConfirm={pending} />
          </div>
          <DashCard title={t('journal.handover.newNotes')} link={can('journal') ? { to: '/journal', label: t('shell.nav.journal') } : undefined} className="order-8">
            {others.length === 0
              ? <p className="text-muted">{t('journal.handover.noNewNotes')}</p>
              : <div>{others.map((n) => <NoteCard key={n.id} note={n} />)}</div>}
            {h.truncated && (
              <p className="mt-3 text-muted">
                {t('journal.handover.truncated')} <Link to="/journal" className="text-primary underline">{t('journal.handover.seeJournal')}</Link>
              </p>
            )}
          </DashCard>
        </div>

        <div className="enter contents min-w-0 flex-col gap-4 xl:flex">
          {can('absences') && isSupervisor(user.role) && <ShiftsToFill />}
          <MyShiftCard className="order-3" />
          {can('followUps') && (
            <DashCard title={t('journal.handover.followUpsTitle')} link={{ to: '/suivis', label: t('shell.nav.followUps') }} className="order-4">
              {h.followUps.length === 0
                ? <p className="text-muted">{t('journal.handover.noFollowUps')}</p>
                : <ul>{h.followUps.map((f) => <FollowUpItem key={f.id} followUp={f} />)}</ul>}
            </DashCard>
          )}
          <NextAppointments appointments={h.appointments} className="order-5" />
          <TeamOnShift className="order-7" />
        </div>
      </div>

      <Dialog open={writing} onClose={() => setWriting(false)} title={t('journal.form.newNote')}>
        <NoteForm submitLabel={t('journal.form.saveNote')} onCancel={() => setWriting(false)}
          onSubmit={async (input) => {
            const note = await createNote.mutateAsync(input);
            setWriting(false);
            void navigate(`/notes/${note.id}`);
          }} />
      </Dialog>

      {/* Téléphone : espace réservé sous la dernière note, que la barre fixe ne cache pas */}
      <div aria-hidden className="h-24 md:hidden" />
      {/* Barre de confirmation. Téléphone : fixée juste au-dessus de la barre du
          bas (--nav-h), même quand la relève est courte. Ordinateur : bande
          flottante au bas de l'écran en défilant. */}
      <div className="fixed inset-x-0 bottom-[var(--nav-h)] z-[5] flex flex-col items-center gap-x-5 gap-y-1 border-t border-line bg-surface px-4 py-3 md:sticky md:inset-x-auto md:bottom-4 md:mx-auto md:mt-4 md:w-fit md:flex-row md:rounded-full md:border md:py-2 md:pr-7 md:pl-2 md:shadow-[0_10px_34px_-8px_rgb(18_41_74/0.35)]">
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
    <Card className="p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="flex items-center gap-3 text-xl font-bold tracking-tight text-priority">
                <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-window text-side"><NavIcon name="annonce" className="size-5" /></span>
                {t('journal.handover.announcementsTitle')}
              </h2>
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
    </Card>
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
    <Card className="order-2 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-lg font-semibold tracking-tight text-danger">{t('absences.handover.title')}</h2>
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
    </Card>
  );
}
