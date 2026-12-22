// Agenda : rendez-vous de la semaine, jour par jour. Semaine et filtres dans
// l'adresse (?semaine=AAAA-MM-JJ&residentId=…), donc partageables.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAccess } from '../lib/access';
import { useSearchParams } from 'react-router';
import { useAppointments, useResidents } from '../api/hooks';
import type { Appointment, AppointmentKind } from '../api/types';
import { AppointmentForm, AppointmentItem } from '../components/Appointments';
import { Button, Chip, Dialog, ErrorMessage, Loading, PageHeader, SelectField } from '../components/ui';
import { WeekNav } from '../components/WeekNav';
import { APPOINTMENT_KINDS } from '../lib/agenda';
import { cx } from '../lib/cx';
import {
  addDays, formatDayHeading, formatRange, formatWith, fromDateParam, fullName, sameDay, startOfWeek, toDateParam,
} from '../lib/format';

export function AgendaPage() {
  const { t } = useTranslation();
  const { can } = useAccess();
  const [params, setParams] = useSearchParams();
  const [today] = useState(() => new Date());
  // Nouveau rendez-vous : start absent = prochaine heure ronde ; sinon le jour choisi à 10 h
  const [creating, setCreating] = useState<{ start?: Date } | null>(null);
  const residents = useResidents('all');

  const weekStart = startOfWeek(fromDateParam(params.get('semaine')) ?? today);
  const weekEnd = addDays(weekStart, 7);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const residentId = params.get('residentId') ?? undefined;
  const kind = (params.get('type') as AppointmentKind | null) ?? undefined;
  const showCancelled = params.get('annules') === 'oui';

  const appointments = useAppointments({
    from: weekStart.toISOString(),
    to: weekEnd.toISOString(),
    residentId,
    kind,
    status: showCancelled ? 'all' : 'prevu',
  });

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };
  const goToWeek = (d: Date) => setParam('semaine', sameDay(startOfWeek(d), startOfWeek(today)) ? null : toDateParam(d));

  const byDay = (day: Date) => (appointments.data ?? []).filter((a: Appointment) => sameDay(new Date(a.startsAt), day));

  return (
    <>
      <PageHeader
        title={t('agenda.title')}
        subtitle={t('agenda.subtitle')}
        actions={can('agenda', 'full') && <Button variant="primary" onClick={() => setCreating({})}>{t('agenda.add')}</Button>}
      />

      <WeekNav previous={t('agenda.previousWeek')} next={t('agenda.nextWeek')} now={t('agenda.thisWeek')}
        title={formatRange(weekStart, addDays(weekStart, 6))}
        onPrevious={() => goToWeek(addDays(weekStart, -7))} onNext={() => goToWeek(addDays(weekStart, 7))} onNow={() => goToWeek(today)} />

      <div className="mt-5 mb-7 grid gap-3 sm:grid-cols-[minmax(0,16rem)_minmax(0,16rem)_auto] sm:items-end">
        <SelectField label={t('agenda.resident')} value={residentId ?? ''} onChange={(e) => setParam('residentId', e.target.value || null)}>
          <option value="">{t('agenda.allWithResidence')}</option>
          {residents.data?.map((r) => (
            <option key={r.id} value={r.id}>{fullName(r)}{r.status === 'parti' ? t('agenda.left') : ''}</option>
          ))}
        </SelectField>
        <SelectField label={t('agenda.type')} value={kind ?? ''} onChange={(e) => setParam('type', e.target.value || null)}>
          <option value="">{t('agenda.all')}</option>
          {APPOINTMENT_KINDS.map((k) => <option key={k} value={k}>{t(`agenda.kinds.${k}`)}</option>)}
        </SelectField>
        <div><Chip active={showCancelled} onClick={() => setParam('annules', showCancelled ? null : 'oui')}>{t('agenda.showCancelled')}</Chip></div>
      </div>

      {appointments.isPending ? <Loading /> : appointments.isError ? <ErrorMessage error={appointments.error} /> : (
        // Une ligne par jour : la date dans la marge, les rendez-vous à côté
        <div className="border-t border-line">
          {days.map((day) => {
            const items = byDay(day);
            const isToday = sameDay(day, today);
            return (
              <section key={day.toISOString()} aria-label={formatDayHeading(day)}
                className="grid gap-x-6 border-b border-line py-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
                <h3 className="flex items-baseline gap-2 sm:block">
                  <span className={cx('text-3xl leading-none font-bold', isToday && 'inline-flex min-w-11 justify-center rounded-lg bg-primary px-1.5 py-1.5 text-on-primary')}>{day.getDate()}</span>
                  <span className={cx('first-letter:uppercase sm:mt-1.5 sm:block', isToday ? 'font-semibold' : 'text-muted')}>{formatWith(day, { weekday: 'long' })}</span>
                </h3>
                <div className="flex min-w-0 flex-col items-start">
                  {items.length > 0 && <ul className="w-full border-0!">{items.map((a) => <AppointmentItem key={a.id} appointment={a} />)}</ul>}
                  {items.length === 0 && !can('agenda', 'full') && <p className="py-2 text-muted">{t('agenda.nothing')}</p>}
                  {can('agenda', 'full') && (
                    <Button variant="ghost" className="-ml-3 min-h-10 px-3"
                      onClick={() => { const start = new Date(day); start.setHours(10, 0, 0, 0); setCreating({ start }); }}>
                      {t('agenda.addOnDay')}
                    </Button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <Dialog open={creating !== null} onClose={() => setCreating(null)} title={t('agenda.newTitle')}>
        {creating && (
          <AppointmentForm
            defaultResidentId={residentId}
            defaultStart={creating.start}
            onDone={(saved) => {
              setCreating(null);
              // Rendez-vous ajouté dans une autre semaine : on y va, pour le voir
              if (saved) goToWeek(new Date(saved.startsAt));
            }}
          />
        )}
      </Dialog>
    </>
  );
}
