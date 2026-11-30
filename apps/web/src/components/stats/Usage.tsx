// Administration de la plateforme — utilisation : chiffres clés comparés à la
// période précédente, activité jour par jour (trois petits graphiques plutôt
// qu'un graphique à deux échelles), adoption par rôle, usage des modules.
// Toutes les résidences, ou une seule (residenceId). Aucun contenu.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { usePlatformUsage } from '../../api/hooks';
import type { PlatformUsage, UsageModule } from '../../api/types';
import { cx } from '../../lib/cx';
import { formatDate } from '../../lib/format';
import { dayShort, dayTitle, percent, utc } from '../../lib/stats';
import { ColumnChart, CompareBars, SegmentBar, SegmentLegend, StatTile, type Column } from '../charts';
import { Card, Chip, EmptyState, ErrorMessage, Loading } from '../ui';

const MODULES: UsageModule[] = ['notes', 'handovers', 'followUps', 'messages', 'announcements', 'appointments',
  'shifts', 'absences', 'doses', 'incidents', 'documents'];

const SEGMENTS = [
  { key: 'seen7', className: 'bg-chart-strong' },
  { key: 'seen30', className: 'bg-chart' },
  { key: 'seenOlder', className: 'bg-chart-faint' },
  { key: 'never', className: 'bg-chart-previous' },
] as const;

export function UsageView({ residenceId }: { residenceId?: string }) {
  const { t } = useTranslation();
  const [days, setDays] = useState<30 | 90>(30);
  const usage = usePlatformUsage(days, residenceId);
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-2" role="group" aria-label={t('stats.usage.period')}>
        {([30, 90] as const).map((d) => (
          <Chip key={d} active={days === d} onClick={() => setDays(d)}>{t('stats.usage.days', { count: d })}</Chip>
        ))}
        {usage.data && (
          <span className="ml-2 text-sm text-muted">
            {t('stats.usage.periodRange', { from: formatDate(usage.data.from), to: formatDate(usage.data.to) })}
            {usage.isFetching && ` · ${t('residents.stats.updating')}`}
          </span>
        )}
      </div>
      {usage.isPending ? <Loading /> : usage.isError ? <ErrorMessage error={usage.error} /> : <View u={usage.data} single={Boolean(residenceId)} />}
    </>
  );
}

function View({ u, single }: { u: PlatformUsage; single: boolean }) {
  const { t } = useTranslation();
  const previousLabel = t('stats.usage.previousPeriod', { count: u.days });
  const chart = (key: 'activeUsers' | 'notes' | 'logins'): Column[] => u.activity.map((d, i) => {
    const date = utc(d.date);
    const step = u.days === 30 ? 5 : 14;
    return {
      key: d.date, value: d[key], title: dayTitle(date),
      axisLabel: (u.activity.length - 1 - i) % step === 0 ? dayShort(date) : '',
    };
  });
  const charts = [
    { key: 'activeUsers' as const, title: t('stats.usage.activeChart'), format: (n: number) => t('stats.usage.people', { count: n }) },
    { key: 'notes' as const, title: t('stats.usage.notesChart'), format: (n: number) => t('stats.usage.notesCount', { count: n }) },
    { key: 'logins' as const, title: t('stats.usage.loginsChart'), format: (n: number) => t('stats.usage.loginsCount', { count: n }) },
  ];

  return (
    <div className="flex flex-col gap-8">
      <section aria-label={t('stats.residents.keyFigures')} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile label={t('stats.usage.activeUsers')} value={u.totals.activeUsers} previous={u.totals.previousActiveUsers}
          previousLabel={previousLabel} hint={t('stats.usage.activeUsersHint')} />
        <StatTile label={t('stats.usage.notes')} value={u.totals.notes} previous={u.totals.previousNotes} previousLabel={previousLabel} />
        <StatTile label={t('stats.usage.logins')} value={u.totals.logins} previous={u.totals.previousLogins} previousLabel={previousLabel} />
      </section>

      <Card className="p-5">
        <h2 className="mb-4 text-lg font-semibold">{t('stats.usage.perDay')}</h2>
        <div className="grid gap-8 lg:grid-cols-3">
          {charts.map((c) => (
            <div key={c.key}>
              <h3 className="mb-6 text-sm font-semibold">{c.title}</h3>
              <ColumnChart columns={chart(c.key)} label={c.title} format={c.format} height={120} />
            </div>
          ))}
        </div>
      </Card>

      <Adoption rows={u.adoption} />

      {single
        ? <ModulesOne row={u.modules[0]} previousLabel={previousLabel} />
        : <ModulesTable rows={u.modules} />}
    </div>
  );
}

function Adoption({ rows }: { rows: PlatformUsage['adoption'] }) {
  const { t } = useTranslation();
  const labels = SEGMENTS.map((s) => ({ ...s, label: t(`stats.usage.${s.key}`) }));
  return (
    <Card className="p-5">
      <h2 className="text-lg font-semibold">{t('stats.usage.adoption')}</h2>
      <p className="mb-3 text-sm text-muted">{t('stats.usage.adoptionHint')}</p>
      <div className="mb-4"><SegmentLegend segments={labels} /></div>
      <ul className="flex flex-col gap-4">
        {rows.filter((r) => r.total > 0).map((r) => {
          const values = { seen7: r.active7, seen30: r.active30 - r.active7, never: r.never, seenOlder: r.total - r.active30 - r.never };
          return (
            <li key={r.role} className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[9rem_1fr_16rem] sm:items-center">
              <span className="font-medium">{t(`stats.usage.roles.${r.role}`)}</span>
              <SegmentBar label={t(`stats.usage.roles.${r.role}`)} total={r.total}
                segments={labels.map((s) => ({ ...s, value: values[s.key] }))} />
              <span className="text-muted">
                {t('stats.usage.adoptionRow', { active7: r.active7, total: r.total, percent: percent(r.active7, r.total) })}
                {r.never > 0 && <> · <span className="text-ink">{t('stats.usage.neverRow', { count: r.never })}</span></>}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

// Une résidence : barres période / période précédente par module
function ModulesOne({ row, previousLabel }: { row: PlatformUsage['modules'][number] | undefined; previousLabel: string }) {
  const { t } = useTranslation();
  if (!row) return null;
  const shown = MODULES.filter((m) => !row.hidden.includes(m));
  return (
    <Card className="p-5">
      <h2 className="text-lg font-semibold">{t('stats.usage.modules')}</h2>
      <p className="mb-4 text-sm text-muted">{t('stats.usage.modulesHint')}</p>
      <CompareBars currentLabel={t('stats.usage.current')} previousLabel={previousLabel}
        rows={shown.map((m) => ({ key: m, label: t(`stats.usage.names.${m}`), current: row.counts[m], previous: row.previous[m] }))} />
      {row.hidden.length > 0 && (
        <p className="mt-4 text-sm text-muted">
          {t('platform.features.hiddenModules', { list: row.hidden.map((m) => t(`stats.usage.names.${m}`)).join(', ') })}
        </p>
      )}
    </Card>
  );
}

// Toutes les résidences : un tableau (résidences × modules). Le fond d'une
// case suit l'usage par employé, comparé aux autres résidences pour ce module.
function ModulesTable({ rows }: { rows: PlatformUsage['modules'] }) {
  const { t } = useTranslation();
  if (rows.length === 0) return <EmptyState>{t('stats.usage.noResidence')}</EmptyState>;
  const perStaff = (r: PlatformUsage['modules'][number], m: UsageModule) => (r.staffActive ? r.counts[m] / r.staffActive : 0);
  const max = Object.fromEntries(MODULES.map((m) => [m, Math.max(0, ...rows.filter((r) => !r.hidden.includes(m)).map((r) => perStaff(r, m)))]));
  return (
    <Card className="p-5">
      <h2 className="text-lg font-semibold">{t('stats.usage.modules')}</h2>
      <p className="mb-4 text-sm text-muted">{t('stats.usage.modulesHint')}</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[56rem] border-separate border-spacing-0.5 text-sm">
          <thead>
            <tr className="text-muted">
              <th scope="col" className="px-2 py-2 text-left font-semibold">{t('stats.usage.residence')}</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">{t('stats.usage.staff')}</th>
              {MODULES.map((m) => <th key={m} scope="col" className="px-2 py-2 text-right text-xs font-semibold">{t(`stats.usage.names.${m}`)}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.residenceId}>
                <th scope="row" className="px-2 py-2 text-left font-medium">
                  <Link to={`/plateforme/residences/${r.residenceId}/utilisation`} className="text-primary hover:underline">{r.name}</Link>
                </th>
                <td className="px-2 py-2 text-right tabular-nums">{r.staffActive}</td>
                {MODULES.map((m) => {
                  if (r.hidden.includes(m)) return <td key={m} className="px-2 py-2 text-right text-xs italic text-muted">{t('stats.usage.hidden')}</td>;
                  const share = max[m] ? perStaff(r, m) / max[m]! : 0;
                  return (
                    <td key={m} className={cx('rounded px-2 py-2 text-right tabular-nums', r.counts[m] === 0 && 'text-muted')}
                      style={r.counts[m] ? { background: `color-mix(in oklab, var(--color-chart) ${Math.round(6 + share * 24)}%, transparent)` } : undefined}>
                      {r.counts[m]}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
