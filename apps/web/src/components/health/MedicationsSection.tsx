// Médicaments d'un résident (fiche) : liste pour l'équipe ; ajout, correction
// et arrêt pour l'infirmière et la responsable.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useMedications, useSaveMedication, useStopMedication } from '../../api/hooks';
import type { Medication, MedicationInput, MedicationRoute } from '../../api/types';
import { isSupervisor, useUser } from '../../auth/session';
import { useAccess } from '../../lib/access';
import { cx } from '../../lib/cx';
import { formatDate } from '../../lib/format';
import { Badge, Button, Checkbox, Dialog, EmptyState, ErrorMessage, Loading, SelectField, TextArea, TextField } from '../ui';
import { todayParam } from '../../lib/health';
import { NavIcon } from '../NavIcon';
import { ReasonForm } from './common';

const ROUTES: MedicationRoute[] = ['oral', 'sublingual', 'topical', 'inhaled', 'ophthalmic', 'otic', 'nasal', 'rectal',
  'transdermal', 'injection', 'other'];

export function MedicationsSection({ residentId, active }: { residentId: string; active: boolean }) {
  const { t } = useTranslation();
  const user = useUser();
  const { can, allowed } = useAccess();
  const [showStopped, setShowStopped] = useState(false);
  const meds = useMedications(residentId, showStopped ? 'all' : 'active', allowed('medications'));
  const [dialog, setDialog] = useState<{ kind: 'add' } | { kind: 'edit' | 'stop'; med: Medication } | null>(null);
  const close = () => setDialog(null);
  const manage = isSupervisor(user.role) && can('medications', 'full');

  return (
    <section className="mt-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">{t('health.medications.title')}</h2>
        {manage && active && <Button className="min-h-10" onClick={() => setDialog({ kind: 'add' })}>{t('health.medications.add')}</Button>}
      </div>
      {meds.isPending ? <Loading /> : meds.isError ? <ErrorMessage error={meds.error} /> : !meds.data.length
        ? <EmptyState>{t('health.medications.none')}</EmptyState> : (
          <ul className="flex flex-col gap-2">
            {meds.data.map((m) => (
              <MedicationItem key={m.id} med={m} manage={manage}
                onEdit={() => setDialog({ kind: 'edit', med: m })} onStop={() => setDialog({ kind: 'stop', med: m })} />
            ))}
          </ul>
        )}
      <div className="mt-2">
        <Checkbox label={t('health.medications.showStopped')} checked={showStopped} onChange={(e) => setShowStopped(e.target.checked)} />
      </div>

      <Dialog open={dialog?.kind === 'add'} onClose={close} title={t('health.medications.addTitle')}>
        <MedicationForm residentId={residentId} onDone={close} />
      </Dialog>
      <Dialog open={dialog?.kind === 'edit'} onClose={close} title={t('health.medications.editTitle')}>
        {dialog?.kind === 'edit' && <MedicationForm residentId={residentId} med={dialog.med} onDone={close} />}
      </Dialog>
      <Dialog open={dialog?.kind === 'stop'} onClose={close}
        title={dialog?.kind === 'stop' ? t('health.medications.stopTitle', { name: dialog.med.name }) : ''}>
        {dialog?.kind === 'stop' && <StopForm med={dialog.med} onDone={close} />}
      </Dialog>
    </section>
  );
}

function MedicationItem({ med: m, manage, onEdit, onStop }: { med: Medication; manage: boolean; onEdit: () => void; onStop: () => void }) {
  const { t } = useTranslation();
  const stopped = m.status === 'stopped';
  return (
    <li className={cx('row', stopped && 'opacity-70')}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className={cx('flex flex-wrap items-center gap-2 font-semibold', stopped && 'line-through')}>
            {m.name}
            {m.asNeeded && <Badge tone="info">{t('health.medications.asNeeded')}</Badge>}
          </p>
          <p className="mt-1 text-sm">
            {m.dose} · {t(`health.medications.routes.${m.route}`)}
            {!m.asNeeded && <> · <span className="tabular-nums">{t('health.medications.at', { times: m.times.join(', ') })}</span></>}
          </p>
          {m.instructions && <p className="mt-1 whitespace-pre-line text-sm text-muted">{m.instructions}</p>}
          <p className="mt-1 text-xs text-muted">
            {t('health.medications.since', { date: formatDate(m.startDate) })}
            {m.endDate && ` · ${t('health.medications.until', { date: formatDate(m.endDate) })}`}
            {m.prescriber && ` · ${m.prescriber}`}
            {m.versionCount > 0 && ` · ${t('health.medications.corrections', { count: m.versionCount })}`}
          </p>
          {stopped && m.stoppedAt && (
            <p className="mt-1 text-sm text-danger">{t('health.medications.stopped', { date: formatDate(m.stoppedAt.slice(0, 10)), reason: m.stopReason })}</p>
          )}
        </div>
        {manage && !stopped && (
          <div className="flex gap-2 sm:shrink-0">
            <Button className="min-h-10" onClick={onEdit}>{t('health.medications.correct')}</Button>
            <Button variant="ghost" className="min-h-10 text-danger!" onClick={onStop}>{t('health.medications.stop')}</Button>
          </div>
        )}
      </div>
    </li>
  );
}

function MedicationForm({ residentId, med, onDone }: { residentId: string; med?: Medication; onDone: () => void }) {
  const { t } = useTranslation();
  const save = useSaveMedication(residentId, med?.id);
  const [form, setForm] = useState<MedicationInput>(() => med ? {
    name: med.name, dose: med.dose, route: med.route, times: med.times, asNeeded: med.asNeeded,
    instructions: med.instructions, prescriber: med.prescriber, startDate: med.startDate, endDate: med.endDate,
  } : {
    name: '', dose: '', route: 'oral', times: ['08:00'], asNeeded: false, instructions: null, prescriber: null,
    startDate: todayParam(), endDate: null,
  });
  const [newTime, setNewTime] = useState('');
  const set = <K extends keyof MedicationInput>(key: K, value: MedicationInput[K]) => setForm((f) => ({ ...f, [key]: value }));
  const addTime = () => {
    if (!/^\d{2}:\d{2}$/.test(newTime)) return;
    set('times', [...new Set([...form.times, newTime])].sort());
    setNewTime('');
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    await save.mutateAsync({ ...form, times: form.asNeeded && !form.times.length ? [] : form.times });
    onDone();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {med && <p className="text-sm text-muted">{t('health.medications.correctionExplain')}</p>}
      <TextField label={t('health.medications.fields.name')} placeholder={t('health.medications.fields.namePlaceholder')}
        required maxLength={200} value={form.name} onChange={(e) => set('name', e.target.value)} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('health.medications.fields.dose')} placeholder={t('health.medications.fields.dosePlaceholder')}
          required maxLength={100} value={form.dose} onChange={(e) => set('dose', e.target.value)} />
        <SelectField label={t('health.medications.fields.route')} value={form.route} onChange={(e) => set('route', e.target.value as MedicationRoute)}>
          {ROUTES.map((r) => <option key={r} value={r}>{t(`health.medications.routes.${r}`)}</option>)}
        </SelectField>
      </div>
      <Checkbox label={t('health.medications.fields.asNeeded')} checked={form.asNeeded}
        onChange={(e) => setForm((f) => ({ ...f, asNeeded: e.target.checked, times: e.target.checked ? [] : f.times.length ? f.times : ['08:00'] }))} />
      {!form.asNeeded && (
        <fieldset>
          <legend className="mb-1 text-sm font-medium">{t('health.medications.fields.times')}</legend>
          <p className="mb-2 text-xs text-muted">{t('health.medications.fields.timesHint')}</p>
          <div className="flex flex-wrap items-center gap-2">
            {form.times.map((time) => (
              <span key={time} className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1 text-sm tabular-nums">
                {time}
                <button type="button" aria-label={t('health.medications.fields.removeTime', { time })}
                  className="rounded-full px-1 text-muted hover:bg-sunken" onClick={() => set('times', form.times.filter((x) => x !== time))}><NavIcon name="fermer" className="size-4" /></button>
              </span>
            ))}
            <input type="time" aria-label={t('health.medications.fields.addTime')} value={newTime} onChange={(e) => setNewTime(e.target.value)}
              className="min-h-9 rounded-lg border border-muted/45 bg-surface px-2 text-sm" />
            <Button className="min-h-10" onClick={addTime} disabled={!newTime}>{t('health.medications.fields.addTime')}</Button>
          </div>
        </fieldset>
      )}
      <TextArea label={t('health.medications.fields.instructions')} placeholder={t('health.medications.fields.instructionsPlaceholder')}
        rows={2} maxLength={1000} value={form.instructions ?? ''} onChange={(e) => set('instructions', e.target.value || null)} />
      <TextField label={t('health.medications.fields.prescriber')} maxLength={200} value={form.prescriber ?? ''}
        onChange={(e) => set('prescriber', e.target.value || null)} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('health.medications.fields.startDate')} type="date" required value={form.startDate}
          onChange={(e) => set('startDate', e.target.value)} />
        <TextField label={t('health.medications.fields.endDate')} type="date" min={form.startDate} value={form.endDate ?? ''}
          onChange={(e) => set('endDate', e.target.value || null)} />
      </div>
      <ErrorMessage error={save.error} />
      <div className="flex justify-end gap-2">
        <Button onClick={onDone}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" busy={save.isPending} disabled={!form.asNeeded && !form.times.length}>{t('common.save')}</Button>
      </div>
    </form>
  );
}

function StopForm({ med, onDone }: { med: Medication; onDone: () => void }) {
  const { t } = useTranslation();
  const stop = useStopMedication();
  return (
    <ReasonForm explain={t('health.medications.stopExplain')} label={t('health.medications.stopReason')}
      submitLabel={t('health.medications.confirmStop')} busy={stop.isPending} error={stop.error} onCancel={onDone}
      onSubmit={async (reason) => { await stop.mutateAsync({ id: med.id, reason }); onDone(); }} />
  );
}
