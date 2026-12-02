// Statistiques › Incidents : chiffres clés comparés à l'année précédente,
// résidents à risque (chutes répétées), mois par mois, répartitions (gravité,
// type, lieu, moment, jour de la semaine), délais de traitement.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { useIncidentStats } from '../../api/hooks';
import type { IncidentStats } from '../../api/types';
import { currentLocale } from '../../i18n';
import { formatDate, fullName } from '../../lib/format';
import { formatNumber } from '../../lib/stats';
import { ColumnChart, CompareBars, HBars, PreviousLegend, StatTile, type Column } from '../charts';
import { Card, EmptyState, ErrorMessage, Loading, SelectField } from '../ui';

export function IncidentStatsView() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [thisYear] = useState(() => new Date().getFullYear());
  const year = Number(params.get('annee')) || thisYear;
  const stats = useIncidentStats(year);
  const setYear = (y: number) => {
    const p = new URLSearchParams(params);
    if (y === thisYear) p.delete('annee'); else p.set('annee', String(y));
    setParams(p, { replace: true });
  };
  return (
    <>
      <div className="mb-6 flex items-end gap-3">
        <div className="w-32">
          <SelectField label={t('stats.incidents.year')} value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {Array.from({ length: 6 }, (_, i) => thisYear - i).map((y) => <option key={y} value={y}>{y}</option>)}
          </SelectField>
        </div>
        {stats.isFetching && !stats.isPending && <p className="pb-3 text-sm text-muted">{t('residents.stats.updating')}</p>}
      </div>
      {stats.isPending ? <Loading /> : stats.isError ? <ErrorMessage error={stats.error} /> : <View stats={stats.data} />}
    </>
  );
}

function View({ stats: s }: { stats: IncidentStats }) {
  const { t } = useTranslation();
  const tot = s.totals;
  if (tot.total === 0 && tot.previousTotal === 0) return <EmptyState>{t('stats.incidents.empty')}</EmptyState>;
  const last = t('stats.incidents.vsLastYear');
  const monthFmt = new Intl.DateTimeFormat(currentLocale(), { month: 'short', timeZone: 'UTC' });
  const monthLong = new Intl.DateTimeFormat(currentLocale(), { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const weekdayFmt = new Intl.DateTimeFormat(currentLocale(), { weekday: 'long', timeZone: 'UTC' });
  const columns: Column[] = s.byMonth.map((m) => {
    const d = new Date(Date.UTC(s.year, m.month - 1, 1));
    return { key: String(m.month), value: m.count, previous: m.previous, title: monthLong.format(d), axisLabel: monthFmt.format(d) };
  });
  const days = (n: number | null) => (n === null ? t('stats.incidents.noDelay') : t('stats.incidents.days', { value: formatNumber(n) }));
  const sevIndex = (i: number) => i / (s.bySeverity.length - 1);

  return (
    <div className="flex flex-col gap-8">
      <section aria-label={t('stats.residents.keyFigures')} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label={t('stats.incidents.total')} value={tot.total} previous={tot.previousTotal} previousLabel={last} />
        <StatTile label={t('stats.incidents.accidents')} value={tot.accidents} previous={tot.previousAccidents} previousLabel={last}
          hint={t('stats.incidents.accidentsHint')} />
        <StatTile label={t('stats.incidents.falls')} value={tot.falls} previous={tot.previousFalls} previousLabel={last} />
        <StatTile label={t('stats.incidents.open')} value={tot.open}
          hint={s.delays.openOverLimit > 0 ? t('stats.incidents.openOver', { count: s.delays.openOverLimit }) : undefined} />
      </section>

      <section aria-label={t('stats.incidents.atRisk')}
        className={s.atRisk.length ? 'rounded-xl border border-danger/40 bg-danger-soft p-4' : 'rounded-xl border border-line bg-surface p-4'}>
        <h2 className="font-semibold">{t('stats.incidents.atRisk')}</h2>
        <p className="mb-3 text-sm text-muted">{s.atRisk.length ? t('stats.incidents.atRiskHint') : t('stats.incidents.atRiskNone')}</p>
        {s.atRisk.length > 0 && (
          <ul className="flex flex-col gap-2 text-sm">
            {s.atRisk.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline gap-x-3">
                <Link to={`/residents/${r.id}/statistiques`} className="font-semibold text-primary hover:underline">
                  {fullName(r)}{r.room && <span className="font-normal text-muted"> · {r.room}</span>}
                </Link>
                <span>{t('stats.incidents.atRiskRow', { falls: r.falls, date: formatDate(r.lastFallAt.slice(0, 10)) })}</span>
                <span className="text-muted">{t('stats.incidents.atRiskIncidents', { count: r.incidents })}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Card className="p-5">
        <h2 className="mb-2 text-lg font-semibold">{t('stats.incidents.byMonth')}</h2>
        <PreviousLegend currentLabel={String(s.year)} previousLabel={String(s.year - 1)} />
        <div className="pt-4">
          <ColumnChart columns={columns} label={t('stats.incidents.byMonthLabel')}
            format={(n) => t('stats.incidents.count', { count: n })}
            previousText={(n) => t('stats.incidents.previousYear', { count: n })} />
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-lg font-semibold">{t('stats.incidents.bySeverity')}</h2>
          <p className="mb-4 text-sm text-muted">{t('stats.incidents.bySeverityHint')}</p>
          <HBars label={t('stats.incidents.bySeverity')} labelWidth="2.5rem"
            rows={s.bySeverity.map((x, i) => ({
              key: x.severity, label: <abbr title={t(`health.incidents.severities.${x.severity}`)} className="font-semibold no-underline">{x.severity}</abbr>,
              value: x.count, shade: sevIndex(i), hint: t(`health.incidents.severities.${x.severity}`),
            }))} />
        </Card>
        <Card className="p-5">
          <h2 className="mb-4 text-lg font-semibold">{t('stats.incidents.byType')}</h2>
          <CompareBars
            rows={s.byType.filter((x) => x.count || x.previous)
              .map((x) => ({ key: x.type, label: t(`health.incidents.types.${x.type}`), current: x.count, previous: x.previous }))}
            currentLabel={String(s.year)} previousLabel={String(s.year - 1)} />
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-5">
          <h2 className="mb-4 text-lg font-semibold">{t('stats.incidents.byLocation')}</h2>
          <HBars label={t('stats.incidents.byLocation')} labelWidth="8rem"
            rows={[
              ...s.byLocation.map((l) => ({ key: l.location ?? '∅', label: l.location ?? <span className="text-muted">{t('stats.incidents.unspecified')}</span>, value: l.count })),
              ...(s.otherLocations ? [{ key: '…', label: <span className="text-muted">{t('stats.incidents.otherLocations')}</span>, value: s.otherLocations }] : []),
            ]} />
        </Card>
        <Card className="p-5">
          <h2 className="mb-4 text-lg font-semibold">{t('stats.incidents.byTimeOfDay')}</h2>
          <HBars label={t('stats.incidents.byTimeOfDay')} labelWidth="10.5rem"
            rows={s.byTimeOfDay.map((x) => ({ key: x.slot, label: t(`residents.stats.slots.${x.slot}`), value: x.count }))} />
        </Card>
        <Card className="p-5">
          <h2 className="mb-4 text-lg font-semibold">{t('stats.incidents.byWeekday')}</h2>
          <HBars label={t('stats.incidents.byWeekday')} labelWidth="6rem"
            rows={s.byWeekday.map((x) => ({
              key: String(x.weekday), label: <span className="first-letter:uppercase">{weekdayFmt.format(new Date(Date.UTC(2024, 0, x.weekday)))}</span>, value: x.count,
            }))} />
        </Card>
      </div>

      <Card className="p-5">
        <h2 className="text-lg font-semibold">{t('stats.incidents.delays')}</h2>
        <p className="mb-4 text-sm text-muted">{t('stats.incidents.delaysHint')}</p>
        <div className="grid gap-6 lg:grid-cols-[1fr_1fr_2fr]">
          <div>
            <p className="text-sm text-muted">{t('stats.incidents.toReview')}</p>
            <p className="text-3xl font-bold tabular-nums">{days(s.delays.averageDaysToReview)}</p>
          </div>
          <div>
            <p className="text-sm text-muted">{t('stats.incidents.toClose')}</p>
            <p className="text-3xl font-bold tabular-nums">{days(s.delays.averageDaysToClose)}</p>
            <p className="text-xs text-muted">{t('stats.incidents.toCloseHint', { median: days(s.delays.medianDaysToClose), count: s.delays.closed })}</p>
          </div>
          <div>
            <p className="mb-2 text-sm text-muted">{t('stats.incidents.oldestOpen')}</p>
            {s.delays.oldestOpen.length === 0 ? <p className="text-sm text-muted">{t('stats.incidents.noOpen')}</p> : (
              <ul className="flex flex-col gap-1 text-sm">
                {s.delays.oldestOpen.map((i) => (
                  <li key={i.id} className="flex items-baseline justify-between gap-3">
                    <Link to={`/incidents/${i.id}`} className="text-primary hover:underline">
                      <span className="font-mono">{i.year}-{String(i.number).padStart(3, '0')}</span> {t(`health.incidents.types.${i.type}`)}
                      <span className="text-muted"> · {t(`health.incidents.statuses.${i.status as 'declared'}`)}</span>
                    </Link>
                    <span className={i.days > 30 ? 'font-semibold text-danger tabular-nums' : 'tabular-nums'}>{t('stats.incidents.oldestRow', { days: i.days })}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
