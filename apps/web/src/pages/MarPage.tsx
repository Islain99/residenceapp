// Feuille d'administration des médicaments (FADM) d'une journée : doses à
// donner, en retard, plus tard et faites ; doses au besoin ; alertes des
// résidents. Inscription d'une dose en un geste (« Donné ») ou avec un motif.
import { useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { useCancelDose, useHealthAlerts, useMar, useRecordDose } from '../api/hooks';
import type { Administration, DoseOutcome, HealthAlerts, MarDose, Medication } from '../api/types';
import { isSupervisor, useUser } from '../auth/session';
import { AlertChips, ReasonForm } from '../components/health/common';
import { IncidentForm } from '../components/health/Incidents';
import { ResidentLink } from '../components/ResidentLink';
import { Badge, Button, Card, Dialog, EmptyState, ErrorMessage, Loading, PageHeader, SelectField, TextArea, TextField } from '../components/ui';
import { useAccess } from '../lib/access';
import { cx } from '../lib/cx';
import { todayParam, useNow } from '../lib/health';
import { formatDate, formatTime, fromLocalInput, fullName, toLocalInput } from '../lib/format';

const HOUR = 3_600_000;
const shiftDate = (date: string, days: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

type DialogState =
  | { kind: 'notGiven'; dose: MarDose }
  | { kind: 'prn'; med: Medication }
  | { kind: 'cancel'; administration: Administration; name: string }
  | { kind: 'incident'; administration: Administration; residentId: string };

export function MarPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const date = params.get('date') ?? todayParam();
  const residentId = params.get('residentId') ?? '';
  const { can, allowed } = useAccess();
  const mar = useMar(date, residentId || undefined);
  const alerts = useHealthAlerts(undefined, allowed('health'));
  const record = useRecordDose();
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const close = () => setDialog(null);
  const canRecord = can('mar', 'full');
  const isToday = date === todayParam();

  const alertsByResident = useMemo(
    () => new Map((alerts.data ?? []).map((a) => [a.resident.id, a])), [alerts.data]);
  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };

  const groups = useMemo(() => {
    const doses = mar.data?.doses ?? [];
    return (['late', 'due', 'upcoming', 'done'] as const)
      .map((state) => ({ state, doses: doses.filter((d) => d.state === state) }))
      .filter((g) => g.doses.length);
  }, [mar.data]);

  return (
    <>
      <PageHeader title={t('health.mar.title')} subtitle={t('health.mar.subtitle', { date: formatDate(date) })} />
      <div className="mb-5 flex flex-wrap items-end gap-2">
        <Button className="min-h-11" aria-label={t('health.mar.previousDay')} onClick={() => setParam('date', shiftDate(date, -1))}>‹</Button>
        <TextField label={t('health.mar.date')} type="date" value={date} required
          onChange={(e) => setParam('date', e.target.value)} />
        <Button className="min-h-11" aria-label={t('health.mar.nextDay')} onClick={() => setParam('date', shiftDate(date, 1))}>›</Button>
        {!isToday && <Button className="min-h-11" onClick={() => setParam('date', '')}>{t('health.mar.today')}</Button>}
        <div className="min-w-56 flex-1 sm:max-w-xs">
          <SelectField label={t('health.mar.resident')} value={residentId} onChange={(e) => setParam('residentId', e.target.value)}>
            <option value="">{t('health.mar.allResidents')}</option>
            {mar.data?.residents.map((r) => <option key={r.id} value={r.id}>{fullName(r)}{r.room ? ` · ${r.room}` : ''}</option>)}
          </SelectField>
        </div>
      </div>
      {!canRecord && <p className="mb-4 rounded-lg bg-sunken p-3 text-sm">{t('health.mar.readOnly')}</p>}

      {mar.isPending ? <Loading /> : mar.isError ? <ErrorMessage error={mar.error} /> : (
        <>
          {!groups.length && <EmptyState>{t('health.mar.none')}</EmptyState>}
          {groups.map((g) => (
            <section key={g.state} className="mb-6">
              <h2 className={cx('mb-3 text-lg font-semibold', g.state === 'late' && 'text-danger')}>
                {t(`health.mar.${g.state === 'due' ? 'toDo' : g.state}`)} <span className="text-sm font-normal text-muted">({g.doses.length})</span>
              </h2>
              <ul className="flex flex-col gap-2">
                {g.doses.map((d) => (
                  <DoseItem key={`${d.medication.id}-${d.scheduledFor}`} dose={d} canRecord={canRecord}
                    alerts={alertsByResident.get(d.medication.resident.id)}
                    busy={record.isPending && record.variables?.medicationId === d.medication.id && record.variables.scheduledFor === d.scheduledFor}
                    onGive={() => record.mutate({ medicationId: d.medication.id, scheduledFor: d.scheduledFor, outcome: 'given' })}
                    onNotGiven={() => setDialog({ kind: 'notGiven', dose: d })}
                    onCancel={(a) => setDialog({ kind: 'cancel', administration: a, name: d.medication.name })}
                    onIncident={(a) => setDialog({ kind: 'incident', administration: a, residentId: d.medication.resident.id })} />
                ))}
              </ul>
            </section>
          ))}
          <ErrorMessage error={record.error} />

          {!!mar.data.asNeeded.length && (
            <section className="mb-6">
              <h2 className="mb-3 text-lg font-semibold">{t('health.mar.prnSection')}</h2>
              <ul className="flex flex-col gap-2">
                {mar.data.asNeeded.map((m) => (
                  <li key={m.id} className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
                    <MedicationLine med={m} alerts={alertsByResident.get(m.resident.id)} />
                    {canRecord && isToday && <Button className="min-h-9 sm:shrink-0" onClick={() => setDialog({ kind: 'prn', med: m })}>{t('health.mar.givePrn')}</Button>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {!!mar.data.other.length && (
            <section className="mb-6">
              <h2 className="mb-3 text-lg font-semibold">{t('health.mar.otherSection')}</h2>
              <ul className="flex flex-col gap-2">
                {mar.data.other.map((a) => (
                  <li key={a.id} className="rounded-xl border border-line bg-surface p-4">
                    <MedicationLine med={a.medication} />
                    <AdministrationLine administration={a} canRecord={canRecord}
                      onCancel={() => setDialog({ kind: 'cancel', administration: a, name: a.medication.name })}
                      onIncident={() => setDialog({ kind: 'incident', administration: a, residentId: a.residentId })} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <Dialog open={dialog?.kind === 'notGiven'} onClose={close}
        title={dialog?.kind === 'notGiven' ? t('health.mar.notGivenTitle', { name: dialog.dose.medication.name }) : ''}>
        {dialog?.kind === 'notGiven' && <NotGivenForm dose={dialog.dose} onDone={close} />}
      </Dialog>
      <Dialog open={dialog?.kind === 'prn'} onClose={close}
        title={dialog?.kind === 'prn' ? t('health.mar.prnTitle', { name: dialog.med.name }) : ''}>
        {dialog?.kind === 'prn' && <PrnForm med={dialog.med} onDone={close} />}
      </Dialog>
      <Dialog open={dialog?.kind === 'cancel'} onClose={close} title={t('health.mar.cancelTitle')}>
        {dialog?.kind === 'cancel' && <CancelForm administration={dialog.administration} onDone={close} />}
      </Dialog>
      <Dialog open={dialog?.kind === 'incident'} onClose={close} title={t('health.mar.declareIncident')}>
        {dialog?.kind === 'incident' && (
          <IncidentForm defaultResidentId={dialog.residentId} defaultType="medication"
            medicationAdministrationId={dialog.administration.id} onDone={close} />
        )}
      </Dialog>
    </>
  );
}

function MedicationLine({ med: m, alerts }: { med: Medication; alerts?: HealthAlerts }) {
  const { t } = useTranslation();
  return (
    <div className="min-w-0">
      <p className="font-semibold">
        <ResidentLink id={m.resident.id} className="hover:underline">{fullName(m.resident)}</ResidentLink>
        {m.resident.room && <span className="font-normal text-muted"> · {m.resident.room}</span>}
      </p>
      <p className="text-sm">{m.name} — {m.dose} · {t(`health.medications.routes.${m.route}`)}</p>
      {m.instructions && <p className="text-sm text-muted">{m.instructions}</p>}
      {alerts && <div className="mt-2"><AlertChips alerts={alerts} compact /></div>}
    </div>
  );
}

function DoseItem({ dose: d, alerts, canRecord, busy, onGive, onNotGiven, onCancel, onIncident }: {
  dose: MarDose; alerts?: HealthAlerts; canRecord: boolean; busy: boolean;
  onGive: () => void; onNotGiven: () => void; onCancel: (a: Administration) => void; onIncident: (a: Administration) => void;
}) {
  const { t } = useTranslation();
  // Pas plus de 2 h avant l'heure prévue (même règle que l'API)
  const now = useNow();
  const tooEarly = new Date(d.scheduledFor).getTime() - now > 2 * HOUR;
  return (
    <li className={cx('rounded-xl border bg-surface p-4', d.state === 'late' ? 'border-danger/60' : 'border-line')}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <time dateTime={d.scheduledFor} className="w-16 shrink-0 text-lg font-semibold tabular-nums">{d.time}</time>
        <div className="min-w-0 flex-1">
          <MedicationLine med={d.medication} alerts={alerts} />
          {d.administration && (
            <AdministrationLine administration={d.administration} canRecord={canRecord}
              onCancel={() => onCancel(d.administration!)} onIncident={() => onIncident(d.administration!)} />
          )}
        </div>
        {!d.administration && canRecord && !tooEarly && (
          <div className="flex gap-2 sm:shrink-0">
            <Button variant="primary" className="min-h-11" busy={busy} onClick={onGive}>{t('health.mar.give')}</Button>
            <Button className="min-h-11" onClick={onNotGiven}>{t('health.mar.notGiven')}</Button>
          </div>
        )}
        {d.state === 'late' && !d.administration && <Badge tone="danger">{t('health.mar.late')}</Badge>}
      </div>
    </li>
  );
}

function AdministrationLine({ administration: a, canRecord, onCancel, onIncident }: {
  administration: Administration; canRecord: boolean; onCancel: () => void; onIncident: () => void;
}) {
  const { t } = useTranslation();
  const user = useUser();
  const { can } = useAccess();
  const now = useNow();
  const cancelled = a.status === 'cancelled';
  const canCancel = canRecord && !cancelled && (isSupervisor(user.role)
    || (a.recordedBy.id === user.id && now - new Date(a.recordedAt).getTime() < 24 * HOUR));
  const tone = a.outcome === 'given' ? 'positive' : 'priority';
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
      <span className={cx(cancelled && 'line-through opacity-70')}>
        <Badge tone={cancelled ? 'neutral' : tone}>{t(`health.mar.outcomes.${a.outcome}`)}</Badge>{' '}
        {t('health.mar.recordedBy', { time: formatTime(a.givenAt), name: fullName(a.recordedBy) })}
        {a.reason && <> — {a.reason}</>}
        {a.comment && <span className="text-muted"> ({a.comment})</span>}
      </span>
      {cancelled && a.cancelledBy && (
        <span className="text-danger">{t('health.mar.cancelled', { name: fullName(a.cancelledBy), reason: a.cancelReason })}</span>
      )}
      {canCancel && <Button variant="ghost" className="min-h-9" onClick={onCancel}>{t('health.mar.cancel')}</Button>}
      {!cancelled && can('incidents', 'full') && <Button variant="ghost" className="min-h-9" onClick={onIncident}>{t('health.mar.declareIncident')}</Button>}
    </div>
  );
}

function NotGivenForm({ dose, onDone }: { dose: MarDose; onDone: () => void }) {
  const { t } = useTranslation();
  const record = useRecordDose();
  const [outcome, setOutcome] = useState<Exclude<DoseOutcome, 'given'>>('refused');
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    await record.mutateAsync({ medicationId: dose.medication.id, scheduledFor: dose.scheduledFor, outcome, reason: reason.trim(), comment: comment.trim() || null });
    onDone();
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <p className="text-sm">{t('health.mar.dueAt', { time: dose.time })} · {fullName(dose.medication.resident)}</p>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{t('health.mar.outcome')}</legend>
        {(['refused', 'held', 'missed'] as const).map((o) => (
          <label key={o} className="flex cursor-pointer items-start gap-3 rounded-lg border border-line p-3 text-sm has-[:checked]:border-primary">
            <input type="radio" name="outcome" className="mt-0.5 size-5 accent-primary" checked={outcome === o} onChange={() => setOutcome(o)} />
            <span><strong>{t(`health.mar.outcomes.${o}`)}</strong> — {t(`health.mar.outcomeHints.${o}`)}</span>
          </label>
        ))}
      </fieldset>
      <TextArea label={t('health.mar.reason')} required rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      <TextField label={t('health.mar.comment')} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
      <ErrorMessage error={record.error} />
      <div className="flex justify-end gap-2">
        <Button onClick={onDone}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" busy={record.isPending} disabled={!reason.trim()}>{t('health.mar.record')}</Button>
      </div>
    </form>
  );
}

function PrnForm({ med, onDone }: { med: Medication; onDone: () => void }) {
  const { t } = useTranslation();
  const record = useRecordDose();
  const now = useNow();
  const [reason, setReason] = useState('');
  const [givenAt, setGivenAt] = useState(() => toLocalInput(new Date()));
  const [comment, setComment] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    await record.mutateAsync({ medicationId: med.id, outcome: 'given', reason: reason.trim(), givenAt: fromLocalInput(givenAt), comment: comment.trim() || null });
    onDone();
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Card className="p-3"><MedicationLine med={med} /></Card>
      <TextArea label={t('health.mar.prnReason')} placeholder={t('health.mar.prnReasonPlaceholder')} required rows={2} maxLength={500}
        value={reason} onChange={(e) => setReason(e.target.value)} />
      <TextField label={t('health.mar.givenAt')} type="datetime-local" required max={toLocalInput(new Date(now))}
        value={givenAt} onChange={(e) => setGivenAt(e.target.value)} />
      <TextField label={t('health.mar.comment')} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
      <ErrorMessage error={record.error} />
      <div className="flex justify-end gap-2">
        <Button onClick={onDone}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" busy={record.isPending} disabled={!reason.trim()}>{t('health.mar.record')}</Button>
      </div>
    </form>
  );
}

function CancelForm({ administration, onDone }: { administration: Administration; onDone: () => void }) {
  const { t } = useTranslation();
  const cancel = useCancelDose();
  return (
    <ReasonForm explain={t('health.mar.cancelExplain')} label={t('health.mar.cancelReason')}
      submitLabel={t('health.mar.confirmCancel')} busy={cancel.isPending} error={cancel.error} onCancel={onDone}
      onSubmit={async (reason) => { await cancel.mutateAsync({ id: administration.id, reason }); onDone(); }} />
  );
}
