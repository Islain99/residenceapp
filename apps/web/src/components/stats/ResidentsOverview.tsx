// Statistiques › Résidents : chiffres clés, résidents à surveiller, notes
// dans le temps (avec la période précédente), par catégorie, occupation et
// âges, tableau par résident (triable).
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useResidenceStats } from '../../api/hooks';
import type { ResidenceResidentsStats, WatchFlag } from '../../api/types';
import { cx } from '../../lib/cx';
import { fullName } from '../../lib/format';
import { dayTitle, formatNumber, monthShort, monthTitle, sparseDay, utc } from '../../lib/stats';
import { usePeriodParams } from '../../lib/usePeriodParams';
import { ColumnChart, CompareBars, HBars, PreviousLegend, StatTile, type Column } from '../charts';
import { Badge, Card, EmptyState, ErrorMessage, Loading } from '../ui';
import { PeriodNav, PeriodUnitChips } from './PeriodBar';

type Row = ResidenceResidentsStats['residents'][number];

export function ResidentsOverview() {
  const period = usePeriodParams();
  const stats = useResidenceStats(period.unit, period.date);
  if (stats.isPending) return <Loading />;
  if (stats.isError) return <ErrorMessage error={stats.error} />;
  const s = stats.data;
  return (
    <>
      <div className="mb-2 flex justify-end"><PeriodUnitChips {...period} /></div>
      <PeriodNav unit={period.unit} start={s.period.start} go={period.go} fetching={stats.isFetching} />
      <Overview stats={s} />
    </>
  );
}

function Overview({ stats: s }: { stats: ResidenceResidentsStats }) {
  const { t } = useTranslation();
  const unit = s.period.unit;
  const previousLabel = unit === 'month' ? t('residents.stats.previousMonth') : t('residents.stats.previousYear');
  const o = s.occupation;
  const columns: Column[] = s.timeline.map((p) => {
    const d = utc(p.bucket);
    return {
      key: p.bucket, value: p.total, previous: p.previous,
      title: unit === 'month' ? dayTitle(d) : monthTitle(d),
      axisLabel: unit === 'month' ? sparseDay(d) : monthShort(d),
    };
  });
  const months: Column[] = o.monthly.map((m) => {
    const d = utc(`${m.month}-01`);
    return { key: m.month, value: m.active, title: monthTitle(d), axisLabel: monthShort(d) };
  });
  const stay = o.averageStayDays;

  return (
    <div className="flex flex-col gap-8">
      <section aria-label={t('stats.residents.keyFigures')} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label={t('stats.residents.residents')} value={o.active}
          hint={t('stats.residents.residentsHint', {
            admissions: t('stats.residents.admissions', { count: o.admissions }),
            departures: t('stats.residents.departures', { count: o.departures }),
          })} />
        <StatTile label={t('stats.residents.notes')} value={s.totals.notes} previous={s.totals.previousNotes} previousLabel={previousLabel} />
        <StatTile label={t('stats.residents.priority')} value={s.totals.priority} previous={s.totals.previousPriority} previousLabel={previousLabel} />
        <StatTile label={t('stats.residents.positive')} value={s.totals.positive} previous={s.totals.previousPositive} previousLabel={previousLabel} />
      </section>

      <Watch rows={s.residents} />

      <Card className="p-5">
        <h2 className="mb-2 text-lg font-semibold">{unit === 'month' ? t('stats.residents.byDay') : t('stats.residents.byMonth')}</h2>
        <PreviousLegend
          currentLabel={unit === 'month' ? t('residents.stats.currentMonth') : t('residents.stats.currentYear')}
          previousLabel={unit === 'month' ? t('residents.stats.lastMonth') : t('residents.stats.lastYear')} />
        <div className="pt-4">
          <ColumnChart columns={columns} label={unit === 'month' ? t('stats.residents.chartLabelDay') : t('stats.residents.chartLabelMonth')}
            previousText={(n) => t('stats.previous', { count: n })} />
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-4 text-lg font-semibold">{t('stats.residents.byCategory')}</h2>
          <CompareBars
            rows={s.categories.map((c) => ({ key: c.id, label: c.label, current: c.count, previous: c.previousCount }))}
            currentLabel={unit === 'month' ? t('residents.stats.currentMonth') : t('residents.stats.currentYear')}
            previousLabel={unit === 'month' ? t('residents.stats.lastMonth') : t('residents.stats.lastYear')} />
        </Card>
        <Card className="flex flex-col gap-5 p-5">
          <div>
            <h2 className="text-lg font-semibold">{t('stats.residents.occupation')}</h2>
            <p className="text-sm text-muted">{t('stats.residents.occupationHint')}</p>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-lg bg-sunken/60 p-3">
              <dt className="text-muted">{t('stats.residents.averageStay')}</dt>
              <dd className="text-xl font-semibold tabular-nums">
                {stay === null ? '—' : stay >= 365
                  ? t('stats.residents.averageStayValue', { years: formatNumber(stay / 365.25) })
                  : t('stats.residents.averageStayMonths', { months: formatNumber(stay / 30.44, 0) })}
              </dd>
            </div>
            <div className="rounded-lg bg-sunken/60 p-3">
              <dt className="text-muted">{t('stats.residents.averageAge')}</dt>
              <dd className="text-xl font-semibold tabular-nums">
                {o.averageAge === null ? '—' : t('stats.residents.averageAgeValue', { age: formatNumber(o.averageAge, 0) })}
              </dd>
            </div>
          </dl>
          <div>
            <h3 className="mb-2 text-sm font-semibold">{t('stats.residents.ages')}</h3>
            <HBars label={t('stats.residents.ages')} labelWidth="11rem"
              rows={o.ageBands.filter((b) => b.band !== 'unknown' || b.count > 0)
                .map((b) => ({ key: b.band, label: t(`stats.residents.bands.${b.band}`), value: b.count }))} />
          </div>
          <div>
            <h3 className="mb-6 text-sm font-semibold">{t('stats.residents.monthly')}</h3>
            <ColumnChart columns={months} height={96} label={t('stats.residents.monthlyLabel')}
              format={(n) => t('stats.residents.residentsCount', { count: n })} />
          </div>
        </Card>
      </div>

      <ResidentTable rows={s.residents} />
    </div>
  );
}

// Résidents signalés, avec la raison ; lien vers leurs statistiques
function Watch({ rows }: { rows: Row[] }) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  // Chutes et doses d'abord, puis le plus de signaux
  const weight = (r: Row) => (r.flags.includes('repeatedFalls') ? 4 : 0) + (r.flags.includes('dosesNotGiven') ? 2 : 0) + r.flags.length;
  const flagged = rows.filter((r) => r.flags.length > 0).sort((a, b) => weight(b) - weight(a));
  const LIMIT = 6;
  const shown = all ? flagged : flagged.slice(0, LIMIT);
  const reason = (r: Row, f: WatchFlag) => t(`stats.residents.flags.${f}`, {
    falls: r.falls ?? 0, priority: r.priority, previous: f === 'priorityUp' ? r.previousPriority : r.previousNotes,
    notes: r.notes, doses: r.dosesNotGiven ?? 0,
  });
  return (
    <section aria-label={t('stats.residents.watch')}
      className={cx('rounded-xl border p-4', flagged.length ? 'border-priority/40 bg-priority-soft' : 'border-line bg-surface')}>
      <h2 className="font-semibold">{t('stats.residents.watch')}</h2>
      <p className="mb-3 text-sm text-muted">{flagged.length ? t('stats.residents.watchHint') : t('stats.residents.watchNothing')}</p>
      {flagged.length > 0 && (
        <ul className="flex flex-col gap-2">
          {shown.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <Link to={`/residents/${r.id}/statistiques`} className="font-semibold text-primary hover:underline">
                {fullName(r)}{r.room && <span className="font-normal text-muted"> · {r.room}</span>}
              </Link>
              {r.flags.map((f) => <Badge key={f} tone="priority">{reason(r, f)}</Badge>)}
            </li>
          ))}
        </ul>
      )}
      {flagged.length > LIMIT && (
        <button type="button" className="mt-3 text-sm font-medium text-primary hover:underline" onClick={() => setAll(!all)}>
          {all ? t('stats.residents.watchLess') : t('stats.residents.watchMore', { count: flagged.length - LIMIT })}
        </button>
      )}
    </section>
  );
}

type SortKey = 'resident' | 'room' | 'notes' | 'priority' | 'falls' | 'incidents' | 'doses';

function ResidentTable({ rows }: { rows: Row[] }) {
  const { t } = useTranslation();
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'notes', desc: true });
  const withIncidents = rows.some((r) => r.falls !== null);
  const withDoses = rows.some((r) => r.dosesNotGiven !== null);
  const value = (r: Row, k: SortKey): string | number => ({
    resident: `${r.lastName} ${r.firstName}`, room: r.room ?? '', notes: r.notes, priority: r.priority,
    falls: r.falls ?? 0, incidents: r.incidents ?? 0, doses: r.dosesNotGiven ?? 0,
  })[k];
  const sorted = [...rows].sort((a, b) => {
    const x = value(a, sort.key); const y = value(b, sort.key);
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
    return (sort.desc ? -c : c) || a.lastName.localeCompare(b.lastName);
  });
  const columns: { key: SortKey; numeric: boolean }[] = [
    { key: 'resident', numeric: false }, { key: 'room', numeric: false }, { key: 'notes', numeric: true }, { key: 'priority', numeric: true },
    ...(withIncidents ? [{ key: 'falls' as const, numeric: true }, { key: 'incidents' as const, numeric: true }] : []),
    ...(withDoses ? [{ key: 'doses' as const, numeric: true }] : []),
  ];
  const head = (k: SortKey) => t(`stats.residents.columns.${k === 'doses' ? 'doses' : k}`);
  if (rows.length === 0) return <EmptyState>{t('stats.residents.empty')}</EmptyState>;
  return (
    <Card className="p-5">
      <h2 className="text-lg font-semibold">{t('stats.residents.table')}</h2>
      <p className="mb-3 text-sm text-muted">{t('stats.residents.tableHint')}</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem] text-sm">
          <thead>
            <tr className="border-b border-line text-muted">
              {columns.map((c) => (
                <th key={c.key} scope="col" className={cx('py-2 font-semibold', c.numeric ? 'text-right' : 'text-left')}
                  aria-sort={sort.key === c.key ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
                  <button type="button" className="hover:text-ink" aria-label={t('stats.residents.sortBy', { column: head(c.key) })}
                    onClick={() => setSort((p) => ({ key: c.key, desc: p.key === c.key ? !p.desc : c.numeric }))}>
                    {head(c.key)}{sort.key === c.key && (sort.desc ? ' ↓' : ' ↑')}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.id} className="border-b border-line last:border-0">
                <th scope="row" className="py-2 pr-3 text-left font-medium">
                  <Link to={`/residents/${r.id}/statistiques`} className="text-primary hover:underline">{fullName(r)}</Link>
                  {r.status !== 'actif' && <span className="ml-2 text-xs text-muted">{t('stats.residents.departed')}</span>}
                </th>
                <td className="py-2 pr-3">{r.room ?? '—'}</td>
                <td className="py-2 text-right tabular-nums">
                  {r.notes}<span className="ml-1 text-xs text-muted">/ {r.previousNotes}</span>
                </td>
                <td className="py-2 text-right tabular-nums">
                  {r.priority}<span className="ml-1 text-xs text-muted">/ {r.previousPriority}</span>
                </td>
                {withIncidents && <td className={cx('py-2 text-right tabular-nums', r.flags.includes('repeatedFalls') && 'font-semibold text-danger')}>{r.falls}</td>}
                {withIncidents && <td className="py-2 text-right tabular-nums">{r.incidents}</td>}
                {withDoses && <td className={cx('py-2 text-right tabular-nums', r.flags.includes('dosesNotGiven') && 'font-semibold text-danger')}>{r.dosesNotGiven}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
