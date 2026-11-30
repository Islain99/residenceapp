// Registre des incidents et accidents. Infirmière et responsable : tout le
// registre, chiffres de l'année, export CSV. Préposé : ses déclarations.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import { downloadIncidentRegister, useIncidents, useIncidentSummary } from '../api/hooks';
import type { IncidentType } from '../api/types';
import { isSupervisor, useUser } from '../auth/session';
import { IncidentForm, IncidentItem } from '../components/health/Incidents';
import { INCIDENT_TYPES } from '../lib/health';
import { Button, Card, Chip, Dialog, EmptyState, ErrorMessage, Loading, PageHeader, SelectField } from '../components/ui';
import { currentLocale } from '../i18n';
import { useAccess } from '../lib/access';

const STATUSES = ['open', 'closed', 'cancelled', 'all'] as const;
type StatusFilter = (typeof STATUSES)[number];

export function IncidentsPage() {
  const { t } = useTranslation();
  const user = useUser();
  const navigate = useNavigate();
  const { can } = useAccess();
  const supervisor = isSupervisor(user.role);
  const [params, setParams] = useSearchParams();
  const [thisYear] = useState(() => new Date().getFullYear());
  const year = Number(params.get('year')) || thisYear;
  const status = (STATUSES as readonly string[]).includes(params.get('status') ?? '') ? params.get('status') as StatusFilter : 'all';
  const type = (params.get('type') || undefined) as IncidentType | undefined;
  const incidents = useIncidents({ year, status, type });
  const [declaring, setDeclaring] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<unknown>(null);

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };

  async function exportCsv() {
    setExportError(null);
    setExporting(true);
    try {
      await downloadIncidentRegister(year);
    } catch (err) {
      setExportError(err);
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <PageHeader
        title={t('health.incidents.title')}
        subtitle={supervisor ? t('health.incidents.subtitle') : t('health.incidents.mineSubtitle')}
        actions={<>
          {supervisor && <Button busy={exporting} onClick={exportCsv}>{t('health.incidents.exportCsv')}</Button>}
          {can('incidents', 'full') && <Button variant="primary" onClick={() => setDeclaring(true)}>{t('health.incidents.declare')}</Button>}
        </>}
      />
      <ErrorMessage error={exportError} />

      {supervisor && <Summary year={year} />}

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="w-32">
          <SelectField label={t('health.incidents.year')} value={year} onChange={(e) => setParam('year', e.target.value === String(thisYear) ? '' : e.target.value)}>
            {Array.from({ length: 6 }, (_, i) => thisYear - i).map((y) => <option key={y} value={y}>{y}</option>)}
          </SelectField>
        </div>
        <div className="w-56">
          <SelectField label={t('health.incidents.type')} value={type ?? ''} onChange={(e) => setParam('type', e.target.value)}>
            <option value="">{t('health.incidents.allTypes')}</option>
            {INCIDENT_TYPES.map((k) => <option key={k} value={k}>{t(`health.incidents.types.${k}`)}</option>)}
          </SelectField>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('health.incidents.status')}>
          {STATUSES.map((s) => (
            <Chip key={s} active={status === s} onClick={() => setParam('status', s === 'all' ? '' : s)}>{t(`health.incidents.filters.${s}`)}</Chip>
          ))}
        </div>
      </div>

      {incidents.isPending ? <Loading /> : incidents.isError ? <ErrorMessage error={incidents.error} /> : !incidents.data.length
        ? <EmptyState>{t('health.incidents.none')}</EmptyState> : (
          <ul className="flex flex-col gap-2">{incidents.data.map((i) => <IncidentItem key={i.id} incident={i} />)}</ul>
        )}

      <Dialog open={declaring} onClose={() => setDeclaring(false)} title={t('health.incidents.declareTitle')}>
        <IncidentForm onDone={(saved) => {
          setDeclaring(false);
          if (saved) navigate(`/incidents/${saved.id}`);
        }} />
      </Dialog>
    </>
  );
}

function Summary({ year }: { year: number }) {
  const { t } = useTranslation();
  const summary = useIncidentSummary(year);
  if (!summary.data) return null;
  const s = summary.data;
  const max = Math.max(1, ...s.byMonth);
  const month = new Intl.DateTimeFormat(currentLocale(), { month: 'short', timeZone: 'UTC' });
  const tiles: [string, number][] = [
    [t('health.incidents.summary.total'), s.total], [t('health.incidents.summary.incidents'), s.incidents],
    [t('health.incidents.summary.accidents'), s.accidents], [t('health.incidents.summary.falls'), s.falls],
    [t('health.incidents.summary.open'), s.open],
  ];
  return (
    <Card className="mb-6 p-4">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {tiles.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="text-2xl font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 mb-2 text-xs text-muted">{t('health.incidents.summary.byMonth')}</p>
      <ol className="grid h-24 grid-cols-12 items-end gap-1" aria-label={t('health.incidents.summary.byMonth')}>
        {s.byMonth.map((n, i) => {
          const label = month.format(new Date(Date.UTC(year, i, 1)));
          return (
            <li key={label} className="flex h-full flex-col items-center justify-end gap-1" title={`${label} : ${n}`}>
              <span className="text-[10px] tabular-nums text-muted">{n || ''}</span>
              <span className="w-full rounded-t bg-chart" style={{ height: `${(n / max) * 100}%`, minHeight: n ? 4 : 0 }} />
              <span className="text-[10px] text-muted">{label}</span>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
