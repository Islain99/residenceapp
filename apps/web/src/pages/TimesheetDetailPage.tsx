// Feuille de temps d'un employé pour une période (responsable) : totaux,
// jour par jour (prévu à l'horaire et pointé), historique des décisions.
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';
import { useTimesheet } from '../api/hooks';
import { Avatar } from '../components/Avatar';
import { Badge, EmptyState, ErrorMessage, Loading } from '../components/ui';
import { formatDate, formatTime, formatWhen, fullName } from '../lib/format';
import { formatDuration } from '../lib/schedule';
import { SessionLine } from './TimeClockPage';
import { periodRange, SHEET_TONE } from '../lib/timesheets';
import { Flags } from './TimesheetsPage';

export function TimesheetDetailPage() {
  const { t } = useTranslation();
  const { userId } = useParams();
  const [params] = useSearchParams();
  const period = params.get('periode') ?? undefined;
  const sheet = useTimesheet(userId!, period);
  const d = sheet.data;
  const back = `/presences/feuilles${period ? `?periode=${period}` : ''}`;

  return (
    <>
      <Link to={back} className="mb-4 inline-block text-sm text-primary hover:underline">{t('timeclock.sheets.detail.back')}</Link>
      {sheet.isPending ? <Loading /> : sheet.isError ? <ErrorMessage error={sheet.error} /> : (
        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center gap-3">
            <Avatar person={d!.user} size="lg" />
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-bold tracking-tight">{fullName(d!.user)}</h1>
              <p className="text-sm text-muted">
                {t(`common.roles.${d!.user.role}`)} · {t('timeclock.sheets.detail.period', { range: periodRange(d!.period) })}
              </p>
              <Flags row={d!} />
            </div>
            <Badge tone={SHEET_TONE[d!.status]}>{t(`timeclock.sheets.statuses.${d!.status}`)}</Badge>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Tile label={t('timeclock.sheets.columns.worked')} minutes={d!.totals.workedMinutes} />
            <Tile label={t('timeclock.sheets.columns.regular')} minutes={d!.totals.regularMinutes} />
            <Tile label={t('timeclock.sheets.columns.overtime')} minutes={d!.totals.overtimeMinutes} />
            <Tile label={t('timeclock.sheets.columns.absences')} minutes={d!.totals.absenceMinutes} />
            <Tile label={t('timeclock.sheets.columns.breaks')} minutes={d!.totals.paidBreakMinutes + d!.totals.unpaidBreakMinutes}
              hint={t('timeclock.sheets.breaksDetail', { paid: formatDuration(d!.totals.paidBreakMinutes), unpaid: formatDuration(d!.totals.unpaidBreakMinutes) })} />
            <Tile label={t('timeclock.sheets.columns.planned')} minutes={d!.totals.plannedMinutes} />
          </div>

          {d!.days.length === 0 ? <EmptyState>{t('timeclock.sheets.detail.noDays')}</EmptyState> : (
            <ul className="flex flex-col gap-2">
              {d!.days.map((day) => (
                <li key={day.date} className="rounded-xl border border-line bg-surface p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-medium">{formatDate(day.date)}</span>
                    <span className="text-sm tabular-nums">
                      {day.workedMinutes > 0 && t('timeclock.sheets.detail.day', { worked: formatDuration(day.workedMinutes) })}
                      {day.overtimeMinutes > 0 && <span className="ml-2 text-priority">{t('timeclock.sheets.detail.dayOvertime', { duration: formatDuration(day.overtimeMinutes) })}</span>}
                      {day.absenceMinutes > 0 && <span className="ml-2 text-danger">{t('timeclock.sheets.detail.dayAbsence', { duration: formatDuration(day.absenceMinutes) })}</span>}
                    </span>
                  </div>
                  <div className="mt-1 grid gap-x-6 gap-y-1 sm:grid-cols-2">
                    <div className="text-sm text-muted">
                      {day.shifts.length === 0 ? t('timeclock.sheets.detail.unplanned') : day.shifts.map((s) => (
                        <p key={s.id}>
                          {t('timeclock.sheets.detail.plannedShift', { label: s.label, times: `${formatTime(s.start)} – ${formatTime(s.end)}` })}
                          {s.missed && <span className="ml-2"><Badge tone="danger">{t('timeclock.sheets.detail.missed')}</Badge></span>}
                          {s.absence && <span className="ml-2"><Badge tone="info">{t('timeclock.sheets.detail.excused', { absence: t(`absences.types.${s.absence}`) })}</Badge></span>}
                        </p>
                      ))}
                    </div>
                    <ul className="flex flex-col gap-1">{day.sessions.map((s) => <SessionLine key={s.start} session={s} />)}</ul>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <section aria-labelledby="sheet-history" className="flex flex-col gap-2">
            <h2 id="sheet-history" className="text-lg font-semibold">{t('timeclock.sheets.detail.history')}</h2>
            {d!.events.length === 0 ? <p className="text-sm text-muted">{t('timeclock.sheets.detail.noEvents')}</p> : (
              <ul className="flex flex-col gap-1 text-sm">
                {d!.events.map((e) => (
                  <li key={e.at + e.action}>
                    <span className="font-medium">{t(`timeclock.sheets.detail.actions.${e.action as 'approved'}`)}</span>
                    {' — '}{t('timeclock.sheets.detail.reviewed', { who: e.actor, when: formatWhen(e.at) })}
                    {e.reason && <span className="block text-muted">{t('timeclock.sheets.detail.reason', { reason: e.reason })}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </>
  );
}

function Tile({ label, minutes, hint }: { label: string; minutes: number; hint?: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-xl font-bold tabular-nums">{formatDuration(minutes)}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}
