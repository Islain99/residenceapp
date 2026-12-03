// Présences (responsable) : onglets « En direct » et « Feuilles de temps »,
// et la liste des feuilles de temps d'une période de paie. Les heures sont
// calculées par l'API (lib/timesheet.ts) : mêmes chiffres partout, exports
// compris.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, Outlet, useSearchParams } from 'react-router';
import { useTimesheets } from '../api/hooks';
import type { TimesheetRow, TimesheetStatus } from '../api/types';
import { Avatar } from '../components/Avatar';
import { Badge, Button, Chip, EmptyState, ErrorMessage, Loading, PageHeader, TextField } from '../components/ui';
import { cx } from '../lib/cx';
import { fullName } from '../lib/format';
import { periodRange, SHEET_STATUSES, SHEET_TONE } from '../lib/timesheets';
import { formatDuration } from '../lib/schedule';


const normalize = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

// Onglets de la page Présences
export function PresenceLayout() {
  const { t } = useTranslation();
  const tabs = [
    { to: '/presences', label: t('timeclock.tabs.live'), end: true },
    { to: '/presences/feuilles', label: t('timeclock.tabs.sheets'), end: false },
    { to: '/presences/anomalies', label: t('timeclock.tabs.anomalies'), end: false },
  ];
  return (
    <>
      <nav aria-label={t('timeclock.tabs.label')} className="mb-6 flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((tab) => (
          <NavLink key={tab.to} to={tab.to} end={tab.end}
            className={({ isActive }) => cx(
              '-mb-px whitespace-nowrap border-b-2 px-4 py-3 text-sm font-medium',
              isActive ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-ink',
            )}>
            {tab.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </>
  );
}

export function TimesheetsPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const period = params.get('periode') ?? undefined;
  const sheets = useTimesheets(period);
  const [status, setStatus] = useState<TimesheetStatus | 'all'>('all');
  const [query, setQuery] = useState('');
  const data = sheets.data;
  const go = (date: string | null) => setParams(date ? { periode: date } : {}, { replace: true });

  const rows = (data?.rows ?? []).filter((r) => (status === 'all' || r.status === status)
    && (!query.trim() || normalize(fullName(r.user)).includes(normalize(query.trim()))));
  const detailLink = (r: TimesheetRow) => `/presences/feuilles/${r.user.id}?periode=${data!.period.start}`;

  return (
    <>
      <PageHeader
        title={t('timeclock.sheets.title')}
        subtitle={data && (
          <span className="inline-flex flex-wrap items-center gap-2">
            {periodRange(data.period)}
            {data.period.current && <Badge tone="info">{t('timeclock.sheets.currentBadge')}</Badge>}
          </span>
        )}
        actions={data && (
          <>
            <Button onClick={() => go(data.period.previous)} aria-label={t('timeclock.sheets.previous')}>←</Button>
            {!data.period.current && <Button onClick={() => go(null)}>{t('timeclock.sheets.current')}</Button>}
            <Button onClick={() => go(data.period.next)} aria-label={t('timeclock.sheets.next')}>→</Button>
          </>
        )}
      />
      {sheets.isPending ? <Loading /> : sheets.isError ? <ErrorMessage error={sheets.error} /> :
        data!.rows.length === 0 ? <EmptyState>{t('timeclock.sheets.empty')}</EmptyState> : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2">
              <Chip active={status === 'all'} onClick={() => setStatus('all')}>{t('timeclock.sheets.all')} ({data!.rows.length})</Chip>
              {SHEET_STATUSES.map((s) => {
                const count = data!.rows.filter((r) => r.status === s).length;
                return count > 0 && (
                  <Chip key={s} active={status === s} onClick={() => setStatus(status === s ? 'all' : s)}>
                    {t(`timeclock.sheets.statuses.${s}`)} ({count})
                  </Chip>
                );
              })}
            </div>
            <div className="sm:max-w-sm">
              <TextField label={t('timeclock.sheets.search')} type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>

            {rows.length === 0 ? <EmptyState>{t('timeclock.sheets.noMatch')}</EmptyState> : (
              <>
                {/* Téléphone : une carte par employé */}
                <ul className="flex flex-col gap-2 md:hidden">
                  {rows.map((r) => (
                    <li key={r.user.id}>
                      <Link to={detailLink(r)} className="flex gap-3 rounded-xl border border-line bg-surface p-3 hover:bg-sunken">
                        <Avatar person={r.user} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{fullName(r.user)}</span>
                            <span className="ml-auto"><Badge tone={SHEET_TONE[r.status]}>{t(`timeclock.sheets.statuses.${r.status}`)}</Badge></span>
                          </div>
                          <dl className="mt-1 grid grid-cols-2 gap-x-3 text-sm tabular-nums">
                            <dt className="text-muted">{t('timeclock.sheets.columns.worked')}</dt><dd>{formatDuration(r.totals.workedMinutes)}</dd>
                            <dt className="text-muted">{t('timeclock.sheets.columns.overtime')}</dt><dd>{formatDuration(r.totals.overtimeMinutes)}</dd>
                            <dt className="text-muted">{t('timeclock.sheets.columns.absences')}</dt><dd>{formatDuration(r.totals.absenceMinutes)}</dd>
                          </dl>
                          <Flags row={r} />
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>

                {/* Ordinateur et tablette : tableau */}
                <div className="hidden overflow-x-auto rounded-xl border border-line bg-surface md:block">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-line text-left">
                        <th scope="col" className="px-4 py-3 font-semibold">{t('timeclock.sheets.columns.employee')}</th>
                        {(['planned', 'worked', 'regular', 'overtime', 'breaks', 'absences'] as const).map((c) => (
                          <th key={c} scope="col" className="px-3 py-3 text-right font-semibold">{t(`timeclock.sheets.columns.${c}`)}</th>
                        ))}
                        <th scope="col" className="px-3 py-3 font-semibold">{t('timeclock.sheets.columns.status')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {rows.map((r) => (
                        <tr key={r.user.id} className="hover:bg-sunken">
                          <th scope="row" className="px-4 py-3 text-left font-normal">
                            <Link to={detailLink(r)} className="flex items-center gap-2 font-medium text-primary hover:underline">
                              <Avatar person={r.user} size="sm" />{fullName(r.user)}
                            </Link>
                            <Flags row={r} />
                          </th>
                          <Num value={r.totals.plannedMinutes} />
                          <Num value={r.totals.workedMinutes} strong />
                          <Num value={r.totals.regularMinutes} />
                          <Num value={r.totals.overtimeMinutes} highlight />
                          <Num value={r.totals.paidBreakMinutes + r.totals.unpaidBreakMinutes} />
                          <Num value={r.totals.absenceMinutes} highlight />
                          <td className="px-3 py-3"><Badge tone={SHEET_TONE[r.status]}>{t(`timeclock.sheets.statuses.${r.status}`)}</Badge></td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-line bg-sunken/50">
                        <th scope="row" className="px-4 py-3 text-left font-semibold">{t('timeclock.sheets.teamTotal')}</th>
                        <Num value={data!.totals.plannedMinutes} />
                        <Num value={data!.totals.workedMinutes} strong />
                        <Num value={data!.totals.regularMinutes} />
                        <Num value={data!.totals.overtimeMinutes} />
                        <Num value={data!.totals.paidBreakMinutes + data!.totals.unpaidBreakMinutes} />
                        <Num value={data!.totals.absenceMinutes} />
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </>
            )}
            <p className="text-xs text-muted">{t('timeclock.sheets.openNote')}</p>
          </div>
        )}
    </>
  );
}

function Num({ value, strong, highlight }: { value: number; strong?: boolean; highlight?: boolean }) {
  return (
    <td className={cx('px-3 py-3 text-right tabular-nums', strong && 'font-semibold', highlight && value > 0 && 'text-priority', value === 0 && 'text-muted')}>
      {value === 0 ? '—' : formatDuration(value)}
    </td>
  );
}

// Pastilles : ce qui demande l'attention de la responsable
export function Flags({ row }: { row: TimesheetRow }) {
  const { t } = useTranslation();
  if (row.user.isActive && !row.openSessions && !row.manualPunches && !row.outsideZonePunches && !row.frozen && !row.openAnomalies) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {!row.user.isActive && <Badge>{t('timeclock.sheets.inactive')}</Badge>}
      {row.openSessions > 0 && <Badge tone="danger">{t('timeclock.sheets.open', { count: row.openSessions })}</Badge>}
      {row.manualPunches > 0 && <Badge tone="info">{t('timeclock.sheets.manual', { count: row.manualPunches })}</Badge>}
      {row.outsideZonePunches > 0 && <Badge tone="priority">{t('timeclock.sheets.outside', { count: row.outsideZonePunches })}</Badge>}
      {row.openAnomalies > 0 && <Badge tone="danger">{t('timeclock.sheets.anomalies', { count: row.openAnomalies })}</Badge>}
      {row.frozen && <Badge tone="positive">{t('timeclock.sheets.frozen')}</Badge>}
    </div>
  );
}
