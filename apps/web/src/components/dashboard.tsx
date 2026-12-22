// Cartes du tableau de bord (page Relève) : chiffres du moment, semaine de
// rendez-vous, lecture de la relève, quart en cours et équipe en poste.
// Couleurs : bleu = fait ou passé, sarcelle = aujourd'hui ou lu, ambre = à
// confirmer, hachures = prévu ou pas encore fait.
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useAppointments, useShifts } from '../api/hooks';
import type { Appointment, Handover, Shift } from '../api/types';
import { useUser } from '../auth/session';
import { worked } from '../lib/absences';
import { useAccess } from '../lib/access';
import { cx } from '../lib/cx';
import { addDays, formatDayHeading, formatTime, formatWhen, formatWith, fullName, sameDay, startOfWeek, toDateParam } from '../lib/format';
import { formatShiftTimes, shortTime } from '../lib/schedule';
import { Avatar } from './Avatar';
import { NavIcon, type NavIconName } from './NavIcon';
import { ResidentLink } from './ResidentLink';
import { Badge, Card } from './ui';

export function DashCard({ title, link, className, children }: {
  title: string; link?: { to: string; label: string }; className?: string; children: ReactNode;
}) {
  return (
    <Card className={cx('p-5', className)}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        {link && (
          <Link to={link.to} className="shrink-0 rounded-full border border-muted/45 px-3.5 py-1 text-sm font-medium hover:border-primary hover:bg-info-soft">{link.label}</Link>
        )}
      </div>
      {children}
    </Card>
  );
}

// Chiffre qui monte jusqu'à sa valeur ; tout de suite si l'appareil réduit les animations
function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(() => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? value : 0));
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const p = Math.min(1, (now - start) / 900);
      setShown(Math.round(value * (1 - (1 - p) ** 3)));
      if (p < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <><span aria-hidden>{shown}</span><span className="sr-only">{value}</span></>;
}

// Chiffre clé : toute la carte mène à la page où s'en occuper
export function StatCard({ title, value, note, to, hero, alert }: {
  title: string; value: number; note: string; to: string; hero?: boolean; alert?: boolean;
}) {
  return (
    <article className={cx('card-lift group relative flex min-h-36 flex-col rounded-[1.25rem] p-4 sm:p-5', hero ? 'night' : 'card')}>
      <div className="flex items-start justify-between gap-2">
        <h2 className="font-medium"><Link to={to} className="after:absolute after:inset-0 after:rounded-[1.25rem]">{title}</Link></h2>
        <span aria-hidden className={cx('flex size-8 shrink-0 items-center justify-center rounded-full transition-transform duration-300 group-hover:rotate-45 sm:size-9',
          hero ? 'bg-white text-side' : 'border-[1.5px] border-current')}>
          <NavIcon name="coin" className="size-4" />
        </span>
      </div>
      <p className="mt-auto pt-2 text-5xl leading-none font-bold tracking-[-0.04em] tabular-nums"><CountUp value={value} /></p>
      <p className={cx('mt-2 text-sm', hero ? 'text-side-text' : alert ? 'font-medium text-danger' : 'text-muted')}>{note}</p>
    </article>
  );
}

// Rendez-vous de la semaine : une colonne par jour
export function WeekBars({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { allowed } = useAccess();
  const [today] = useState(() => new Date());
  const monday = startOfWeek(today);
  const week = useAppointments({ from: monday.toISOString(), to: addDays(monday, 7).toISOString(), status: 'prevu' }, allowed('agenda'));
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(monday, i);
    return { day, count: week.data?.filter((a) => sameDay(new Date(a.startsAt), day)).length ?? 0 };
  });
  const max = Math.max(1, ...days.map((d) => d.count));
  return (
    <DashCard title={t('journal.dash.week')} link={{ to: '/agenda', label: t('shell.nav.agenda') }} className={cx('flex flex-col', className)}>
      <ol className="mt-auto grid h-48 grid-cols-7 gap-2 sm:gap-3">
        {days.map(({ day, count }, i) => {
          const isToday = sameDay(day, today);
          return (
            <li key={i} className="grid min-w-0 grid-rows-[minmax(0,1fr)_auto] gap-2 text-center"
              aria-label={`${formatDayHeading(day)} : ${t('journal.dash.appointments', { count })}`}>
              <div aria-hidden className="flex min-h-0 flex-col justify-end gap-1">
                <span className={cx('text-sm tabular-nums', count ? 'font-semibold' : 'text-muted')}>{count}</span>
                <span className="block min-h-3 overflow-hidden rounded-full" style={{ height: `${(count / max) * 80}%` }}>
                  <span style={{ animationDelay: `${200 + i * 60}ms` }} className={cx('bar-grow block size-full rounded-full',
                    !count ? 'bg-sunken' : isToday ? 'bg-chart' : day < today ? 'bg-side-hover' : 'hatch')} />
                </span>
              </div>
              <span aria-hidden className={cx('text-sm first-letter:uppercase', isToday ? 'font-bold' : 'text-muted')}>{formatWith(day, { weekday: 'short' })}</span>
            </li>
          );
        })}
      </ol>
    </DashCard>
  );
}

// Lecture de la relève : lues, à lire, consignes à confirmer
export function ReadingGauge({ counts, toConfirm, className }: { counts: Handover['counts']; toConfirm: number; className?: string }) {
  const { t } = useTranslation();
  const id = useId();
  const total = counts.notes;
  const read = total - counts.unread;
  const percent = total ? Math.round((read / total) * 100) : 100;
  const share = (n: number) => (total ? (n / total) * 100 : 0);
  const parts = [
    { key: 'read', value: read, stroke: 'var(--color-chart)', dot: 'bg-chart' },
    { key: 'confirm', value: toConfirm, stroke: 'var(--color-window)', dot: 'bg-window' },
    { key: 'unread', value: counts.unread - toConfirm, stroke: `url(#${id})`, dot: 'hatch' },
  ] as const;
  const arc = 'M32 120a98 98 0 0 1 196 0';
  return (
    <DashCard title={t('journal.dash.reading')} className={cx('flex flex-col', className)}>
      <div className="relative mx-auto mt-auto w-full max-w-64">
        <svg viewBox="0 0 260 128" className="w-full" aria-hidden>
          <defs>
            <pattern id={id} patternUnits="userSpaceOnUse" width="8" height="8">
              <rect width="8" height="8" fill="var(--color-surface)" />
              <path d="M-2 2l4-4M0 8l8-8M6 10l4-4" stroke="var(--color-hatch)" strokeWidth="2" />
            </pattern>
          </defs>
          <path d={arc} fill="none" strokeWidth="30" stroke={total ? 'var(--color-sunken)' : 'var(--color-chart)'} />
          {parts.map((p, i) => p.value > 0 && (
            <path key={p.key} d={arc} pathLength={100} fill="none" strokeWidth="30" stroke={p.stroke} className="gauge-draw"
              strokeDasharray={`${Math.max(0.5, share(p.value) - 0.8)} 100`}
              strokeDashoffset={-parts.slice(0, i).reduce((sum, q) => sum + share(q.value), 0)} />
          ))}
        </svg>
        <p className="absolute inset-x-0 bottom-0 text-center">
          <span className="block text-5xl leading-none font-bold tracking-[-0.04em]">{percent} %</span>
          <span className="text-sm text-muted">{t('journal.dash.readShare')}</span>
        </p>
      </div>
      <ul className="mt-5 flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-2"><span aria-hidden className={cx('size-3.5 rounded-full', p.dot)} />{t(`journal.dash.${p.key}`, { count: p.value })}</li>
        ))}
      </ul>
    </DashCard>
  );
}

const at = (date: string, time: string) => new Date(`${date}T${time.slice(0, 5)}:00`);
const startOf = (s: Shift) => at(s.workDate, s.startTime);
const endOf = (s: Shift) => {
  const end = at(s.workDate, s.endTime);
  return s.overnight ? addDays(end, 1) : end;
};

// Un chiffre du compte à rebours : la colonne 0 à 9 glisse jusqu'à lui
function Digit({ value }: { value: number }) {
  return (
    <span className="inline-block h-[1.1em] overflow-hidden leading-[1.1]">
      <span className="block transition-transform duration-500 ease-out" style={{ transform: `translateY(-${value * 10}%)` }}>
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <span key={n} className="block h-[1.1em]">{n}</span>)}
      </span>
    </span>
  );
}

// Mon quart : temps restant s'il est en cours, sinon le prochain
export function MyShiftCard({ className }: { className?: string }) {
  const { t } = useTranslation();
  const user = useUser();
  const { allowed } = useAccess();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  const shifts = useShifts(toDateParam(addDays(now, -1)), toDateParam(addDays(now, 13)), user.id, allowed('schedule'));
  if (!shifts.data) return null;
  const mine = worked(shifts.data).filter((s) => s.user.id === user.id && endOf(s) > now).sort((a, b) => startOf(a).getTime() - startOf(b).getTime());
  const shift = mine[0];
  const running = shift !== undefined && startOf(shift) <= now;
  const left = shift ? Math.floor(((running ? endOf(shift) : startOf(shift)).getTime() - now.getTime()) / 1000) : 0;
  const clock = [left / 3600, (left % 3600) / 60, left % 60].map((n) => String(Math.floor(n)).padStart(2, '0'));
  return (
    <section className={cx('night flex min-h-52 flex-col rounded-[1.25rem] p-5 shadow-card', className)}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">{running ? t('journal.dash.myShift') : t('journal.dash.nextShift')}</h2>
        {shift && <span className="rounded-full bg-white/15 px-3 py-0.5 text-sm">{shift.shiftType.label}</span>}
      </div>
      {!shift ? <p className="my-auto py-4 text-side-text">{t('journal.dash.noShift')}</p> : left < 24 * 3600 ? (
        <div className="my-auto py-3 text-center">
          <p aria-hidden className="flex justify-center text-5xl font-bold tracking-tight tabular-nums">
            {clock.map((pair, i) => (
              <span key={i} className="flex">{i > 0 && <span className="px-0.5 leading-[1.1]">:</span>}{[...pair].map((d, j) => <Digit key={j} value={Number(d)} />)}</span>
            ))}
          </p>
          <p className="mt-1 text-sm text-side-text">{running ? t('journal.dash.untilEnd') : t('journal.dash.untilStart')}</p>
        </div>
      ) : <p className="my-auto py-3 text-3xl leading-tight font-bold first-letter:uppercase">{formatDayHeading(startOf(shift))}</p>}
      <div className="mt-auto flex items-center justify-between gap-3">
        <span>{shift && formatShiftTimes(shift.startTime, shift.endTime)}</span>
        <Link to="/horaires" className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-side hover:bg-white/90">{t('journal.dash.mySchedule')}</Link>
      </div>
    </section>
  );
}

// Employés dont le quart est en cours
export function TeamOnShift({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { allowed } = useAccess();
  const [now] = useState(() => new Date());
  const shifts = useShifts(toDateParam(addDays(now, -1)), toDateParam(now), undefined, allowed('schedule'));
  if (!shifts.data) return null;
  const present = worked(shifts.data).filter((s) => startOf(s) <= now && endOf(s) > now);
  return (
    <DashCard title={t('journal.dash.team')} link={{ to: '/horaires?vue=equipe', label: t('shell.nav.schedule') }} className={className}>
      {present.length === 0 ? <p className="text-muted">{t('journal.dash.nobody')}</p> : (
        <ul className="flex flex-col gap-3">
          {present.map((s) => (
            <li key={s.id} className="flex items-center gap-3">
              <Avatar person={s.user} />
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate font-medium">{fullName(s.user)}</span>
                <span className="block truncate text-sm text-muted">{t(`common.roles.${s.user.role}`)}</span>
              </span>
              <Badge tone="positive">{t('journal.dash.until', { time: shortTime(s.endTime) })}</Badge>
            </li>
          ))}
        </ul>
      )}
    </DashCard>
  );
}

const KIND_ICON: Partial<Record<Appointment['kind'], NavIconName>> = { medical: 'medicaments', visite: 'residents', reunion: 'equipe' };

// Prochaines 24 heures : le premier rendez-vous en grand, les autres dessous
export function NextAppointments({ appointments, className }: { appointments: Appointment[]; className?: string }) {
  const { t } = useTranslation();
  const { can } = useAccess();
  const [first, ...rest] = appointments;
  if (!first) return null;
  const who = (a: Appointment) => (a.resident
    ? <ResidentLink id={a.resident.id} className="font-medium text-ink hover:underline">{fullName(a.resident)}{a.resident.room && ` · ${t('journal.note.room', { room: a.resident.room })}`}</ResidentLink>
    : <span>{t('agenda.item.residence')}</span>);
  return (
    <DashCard title={t('journal.handover.appointments')} link={can('agenda') ? { to: '/agenda', label: t('shell.nav.agenda') } : undefined} className={className}>
      <div className="flex gap-4 rounded-xl bg-positive-soft p-4">
        <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-full bg-chart text-white"><NavIcon name={KIND_ICON[first.kind] ?? 'agenda'} className="size-5" /></span>
        <div className="min-w-0">
          <p className="text-xl leading-tight font-bold tracking-tight">{first.title}</p>
          <p className="mt-1 font-medium text-positive first-letter:uppercase">{formatWhen(first.startsAt)}{first.endsAt && ` → ${formatTime(first.endsAt)}`}</p>
          <p className="mt-1 flex flex-wrap gap-x-3 text-sm text-muted">{who(first)}{first.location && <span>{first.location}</span>}</p>
          {first.details && <p className="mt-2 text-sm whitespace-pre-line">{first.details}</p>}
        </div>
      </div>
      {rest.length > 0 && (
        <ul className="mt-2">
          {rest.map((a) => (
            <li key={a.id} className="row">
              <p className="font-semibold">{a.title}</p>
              <p className="flex flex-wrap gap-x-3 text-sm text-muted"><span className="first-letter:uppercase">{formatWhen(a.startsAt)}</span>{who(a)}{a.location && <span>{a.location}</span>}</p>
              {a.details && <p className="mt-1 text-sm whitespace-pre-line">{a.details}</p>}
            </li>
          ))}
        </ul>
      )}
    </DashCard>
  );
}
