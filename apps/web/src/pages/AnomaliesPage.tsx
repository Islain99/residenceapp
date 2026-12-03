// Anomalies du pointage (responsable), par période de paie : détectées par
// l'API (lib/anomalies.ts) à chaque lecture. La responsable justifie (motif
// obligatoire), accepte, ignore (fausse alerte) ou rouvre ; chaque décision
// est signée et gardée dans l'historique.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { useAnomalies, useAnomaly, useDecideAnomaly } from '../api/hooks';
import type { Anomaly, AnomalyDecision, AnomalySeverity } from '../api/types';
import { Badge, Button, Chip, Dialog, EmptyState, ErrorMessage, Loading, PageHeader, SelectField, TextArea } from '../components/ui';
import { formatDate, formatTime, formatWhen, fullName } from '../lib/format';
import { formatDuration } from '../lib/schedule';
import { periodRange } from '../lib/timesheets';

type Filter = 'open' | 'closed' | 'all';
type Action = AnomalyDecision['action'] | 'accept';

const SEVERITY_TONE: Record<AnomalySeverity, 'danger' | 'priority' | 'neutral'> = { high: 'danger', medium: 'priority', low: 'neutral' };

export function AnomaliesPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const period = params.get('periode') ?? undefined;
  const filter = (['open', 'closed', 'all'].includes(params.get('statut') ?? '') ? params.get('statut') : 'open') as Filter;
  const employee = params.get('employe') ?? '';
  const list = useAnomalies(period, filter);
  const data = list.data;
  const [acting, setActing] = useState<{ anomaly: Anomaly; action: Action } | null>(null);
  const [history, setHistory] = useState<Anomaly | null>(null);

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };

  const users = [...new Map((data?.anomalies ?? []).map((a) => [a.user.id, a.user])).values()]
    .sort((a, b) => a.lastName.localeCompare(b.lastName, 'fr-CA'));
  const rows = (data?.anomalies ?? []).filter((a) => !employee || a.user.id === employee);
  const empty = { open: 'empty', closed: 'emptyClosed', all: 'emptyAll' } as const;

  return (
    <>
      <PageHeader
        title={t('timeclock.anomalies.title')}
        subtitle={data && periodRange(data.period)}
        actions={data && (
          <>
            <Button onClick={() => setParam('periode', data.period.previous)} aria-label={t('timeclock.sheets.previous')}>←</Button>
            {!data.period.current && <Button onClick={() => setParam('periode', null)}>{t('timeclock.sheets.current')}</Button>}
            <Button onClick={() => setParam('periode', data.period.next)} aria-label={t('timeclock.sheets.next')}>→</Button>
          </>
        )}
      />
      {list.isPending ? <Loading /> : list.isError ? <ErrorMessage error={list.error} /> : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Chip active={filter === 'open'} onClick={() => setParam('statut', null)}>
              {t('timeclock.anomalies.open')} ({data!.counts.open})
            </Chip>
            <Chip active={filter === 'closed'} onClick={() => setParam('statut', 'closed')}>
              {t('timeclock.anomalies.closed')} ({data!.counts.closed})
            </Chip>
            <Chip active={filter === 'all'} onClick={() => setParam('statut', 'all')}>{t('timeclock.anomalies.all')}</Chip>
            {data!.counts.high > 0 && <Badge tone="danger">{t('timeclock.anomalies.high', { count: data!.counts.high })}</Badge>}
          </div>
          {users.length > 1 && (
            <div className="sm:max-w-sm">
              <SelectField label={t('timeclock.anomalies.employee')} value={employee} onChange={(e) => setParam('employe', e.target.value || null)}>
                <option value="">{t('timeclock.anomalies.allEmployees')}</option>
                {users.map((u) => <option key={u.id} value={u.id}>{fullName(u)}</option>)}
              </SelectField>
            </div>
          )}

          {rows.length === 0 ? <EmptyState>{t(`timeclock.anomalies.${empty[filter]}`)}</EmptyState> : (
            <ul className="flex flex-col gap-2">
              {rows.map((a) => (
                <AnomalyCard key={a.id} anomaly={a} period={data!.period.start}
                  onAction={(action) => setActing({ anomaly: a, action })} onHistory={() => setHistory(a)} />
              ))}
            </ul>
          )}
          <p className="text-xs text-muted">{t('timeclock.anomalies.hint')}</p>
        </div>
      )}

      <DecisionDialog acting={acting} onClose={() => setActing(null)} />
      <HistoryDialog anomaly={history} onClose={() => setHistory(null)} />
    </>
  );
}

// Titre : le type, ou la règle pour « hors des règles »
function useTitle() {
  const { t } = useTranslation();
  return (a: Anomaly) => (a.kind === 'rule_violation' && a.details.rule
    ? t(`timeclock.anomalies.rules.${a.details.rule}`)
    : t(`timeclock.anomalies.kinds.${a.kind}`));
}

// Phrase qui explique l'anomalie, à partir de ses paramètres
function useDescribe() {
  const { t } = useTranslation();
  return (a: Anomaly): string => {
    const d = a.details;
    const values = {
      punch: d.punch ? t(`timeclock.anomalies.punches.${d.punch}`) : '',
      time: d.at ? formatTime(d.at) : '',
      when: d.at ? formatWhen(d.at) : '',
      label: d.label ?? '',
      times: d.start && d.end ? `${formatTime(d.start)} – ${formatTime(d.end)}` : '',
      minutes: d.minutes ?? 0,
      max: d.rule === 'shift_too_long' ? formatDuration(d.maxMinutes ?? 0) : (d.maxMinutes ?? 0),
      duration: formatDuration(d.minutes ?? 0),
      absence: d.absence ? t(`absences.types.${d.absence}`) : '',
      worked: formatDuration(d.workedMinutes ?? 0),
      planned: formatDuration(d.plannedMinutes ?? 0),
      overtime: formatDuration(d.overtimeMinutes ?? 0),
    };
    const key = a.kind === 'rule_violation' && d.rule ? d.rule : a.kind;
    return t(`timeclock.anomalies.desc.${key as 'late'}`, values);
  };
}

function AnomalyCard({ anomaly: a, period, onAction, onHistory }:
  { anomaly: Anomaly; period: string; onAction: (action: Action) => void; onHistory: () => void }) {
  const { t } = useTranslation();
  const title = useTitle();
  const describe = useDescribe();
  const status = a.status === 'dismissed' ? 'dismissed' : a.resolution;
  return (
    <li className="rounded-xl border border-line bg-surface p-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Badge tone={SEVERITY_TONE[a.severity]}>{t(`timeclock.anomalies.severities.${a.severity}`)}</Badge>
        <span className="font-medium">{title(a)}</span>
        <span className="text-sm text-muted">· {fullName(a.user)} · {formatDate(a.workDate)}</span>
      </div>
      <p className="mt-1 text-sm">{describe(a)}</p>
      {a.status !== 'open' && status && (
        <p className="mt-1 text-xs text-muted">
          {t('timeclock.anomalies.decidedBy', {
            status: t(`timeclock.anomalies.resolutions.${status}`), who: a.resolvedBy ?? '', when: a.resolvedAt ? formatWhen(a.resolvedAt) : '',
          })}
          {a.resolutionNote && <span className="block">« {a.resolutionNote} »</span>}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {a.status === 'open' ? (
          <>
            <Button onClick={() => onAction('resolve')}>{t('timeclock.anomalies.actions.justify')}</Button>
            <Button onClick={() => onAction('accept')}>{t('timeclock.anomalies.actions.accept')}</Button>
            <Button variant="ghost" onClick={() => onAction('dismiss')}>{t('timeclock.anomalies.actions.dismiss')}</Button>
          </>
        ) : (
          <Button onClick={() => onAction('reopen')}>{t('timeclock.anomalies.actions.reopen')}</Button>
        )}
        <Button variant="ghost" onClick={onHistory}>{t('timeclock.anomalies.actions.history')}</Button>
        <Link to={`/presences/feuilles/${a.user.id}?periode=${period}`}
          className="inline-flex items-center px-2 text-sm text-primary hover:underline">
          {t('timeclock.anomalies.actions.sheet')}
        </Link>
      </div>
    </li>
  );
}

function DecisionDialog({ acting, onClose }: { acting: { anomaly: Anomaly; action: Action } | null; onClose: () => void }) {
  const { t } = useTranslation();
  const decide = useDecideAnomaly();
  const [note, setNote] = useState('');
  const action = acting?.action;
  const required = action === 'resolve';
  const title = action === 'resolve' ? 'justify' : action ?? 'justify';
  const close = () => { setNote(''); decide.reset(); onClose(); };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!acting) return;
    const text = note.trim() || undefined;
    const decision: AnomalyDecision = action === 'resolve' ? { action: 'resolve', resolution: 'justified', note: text }
      : action === 'accept' ? { action: 'resolve', resolution: 'accepted', note: text }
        : { action: action as 'dismiss' | 'reopen', note: text };
    decide.mutate({ id: acting.anomaly.id, decision }, { onSuccess: close });
  };

  return (
    <Dialog open={acting !== null} onClose={close} title={t(`timeclock.anomalies.dialog.${title}`)}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {action === 'resolve' && <p className="text-sm text-muted">{t('timeclock.anomalies.dialog.justifyHint')}</p>}
        {action === 'accept' && <p className="text-sm text-muted">{t('timeclock.anomalies.dialog.acceptHint')}</p>}
        <TextArea
          label={t(required ? 'timeclock.anomalies.dialog.noteRequired' : 'timeclock.anomalies.dialog.noteOptional')}
          value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={3} required={required}
        />
        {decide.isError && <ErrorMessage error={decide.error} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>{t('timeclock.anomalies.dialog.cancel')}</Button>
          <Button type="submit" variant="primary" busy={decide.isPending} disabled={required && !note.trim()}>
            {t('timeclock.anomalies.dialog.confirm')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function HistoryDialog({ anomaly, onClose }: { anomaly: Anomaly | null; onClose: () => void }) {
  const { t } = useTranslation();
  const title = useTitle();
  const detail = useAnomaly(anomaly?.id ?? null);
  return (
    <Dialog open={anomaly !== null} onClose={onClose} title={anomaly ? `${title(anomaly)} — ${fullName(anomaly.user)}` : ''}>
      {detail.isPending ? <Loading /> : detail.isError ? <ErrorMessage error={detail.error} /> : (
        <ul className="flex flex-col gap-2 text-sm">
          {detail.data!.events.map((e, i) => (
            <li key={`${e.at}-${i}`}>
              {t('timeclock.anomalies.eventLine', {
                action: t(`timeclock.anomalies.events.${e.action}`),
                who: e.actor ?? t('timeclock.anomalies.automatic'),
                when: formatWhen(e.at),
              })}
              {e.note && <span className="block text-muted">« {e.note} »</span>}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
