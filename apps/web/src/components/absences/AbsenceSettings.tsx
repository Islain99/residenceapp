// Réglages des absences et périodes bloquées. Même écran pour la responsable
// (Administration › Absences) et l'administration de la plateforme
// (fiche d'une résidence) : residenceId choisit l'adresse de l'API.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAbsenceSettings, useBlackoutAction, useSaveAbsenceSettings } from '../../api/hooks';
import type { AbsenceSettings as Settings } from '../../api/types';
import { absencePeriod } from '../../lib/absences';
import { Button, Card, Checkbox, ErrorMessage, Loading, TextField } from '../ui';

export function AbsenceSettingsPanel({ residenceId, readOnly }: { residenceId?: string; readOnly?: boolean }) {
  const { t } = useTranslation();
  const view = useAbsenceSettings(residenceId);
  if (view.isPending) return <Loading />;
  if (view.isError) return <ErrorMessage error={view.error} />;
  return (
    <div className="flex flex-col gap-6">
      <SettingsForm key={JSON.stringify(view.data.settings)} initial={view.data.settings} residenceId={residenceId} readOnly={readOnly} />
      <section>
        <h2 className="mb-1 text-lg font-semibold">{t('absences.settings.blackouts')}</h2>
        <p className="mb-3 text-sm text-muted">{t('absences.settings.blackoutsHint')}</p>
        <Blackouts residenceId={residenceId} blackouts={view.data.blackouts} readOnly={readOnly} />
      </section>
    </div>
  );
}

const numberOrNull = (v: string) => (v.trim() === '' ? null : Number(v));

function SettingsForm({ initial, residenceId, readOnly }: { initial: Settings; residenceId?: string; readOnly?: boolean }) {
  const { t } = useTranslation();
  const save = useSaveAbsenceSettings(residenceId);
  const [s, setS] = useState(initial);
  const [saved, setSaved] = useState(false);
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => { setSaved(false); setS((prev) => ({ ...prev, [key]: value })); };

  async function submit(event: FormEvent) {
    event.preventDefault();
    await save.mutateAsync(s);
    setSaved(true);
  }

  return (
    <Card className="p-4">
      <form onSubmit={submit}>
        <fieldset disabled={readOnly} className="flex flex-col gap-4">
          <legend className="mb-2 text-lg font-semibold">{t('absences.settings.title')}</legend>
          <div>
            <Checkbox label={t('absences.settings.sickNeedsApproval')} checked={s.sickNeedsApproval}
              onChange={(e) => set('sickNeedsApproval', e.target.checked)} />
            <p className="text-xs text-muted">{t('absences.settings.sickNeedsApprovalHint')}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label={t('absences.settings.vacationNoticeDays')} type="number" min={0} max={365} required
              value={s.vacationNoticeDays} onChange={(e) => set('vacationNoticeDays', Number(e.target.value))} />
            <TextField label={t('absences.settings.vacationYearStart')} pattern="\d{2}-\d{2}" required placeholder="05-01"
              value={s.vacationYearStart} onChange={(e) => set('vacationYearStart', e.target.value)} />
            <TextField label={t('absences.settings.maxAbsentPrepose')} type="number" min={1} hint={t('absences.settings.noLimit')}
              value={s.maxAbsentPrepose ?? ''} onChange={(e) => set('maxAbsentPrepose', numberOrNull(e.target.value))} />
            <TextField label={t('absences.settings.maxAbsentInfirmiere')} type="number" min={1} hint={t('absences.settings.noLimit')}
              value={s.maxAbsentInfirmiere ?? ''} onChange={(e) => set('maxAbsentInfirmiere', numberOrNull(e.target.value))} />
            <TextField label={t('absences.settings.weeklyHoursWarning')} type="number" min={1} max={168} step={0.5} required
              value={s.weeklyHoursWarning} onChange={(e) => set('weeklyHoursWarning', Number(e.target.value))} />
            <TextField label={t('absences.settings.uncoveredReminderHours')} type="number" min={1} max={168} required
              value={s.uncoveredReminderHours} onChange={(e) => set('uncoveredReminderHours', Number(e.target.value))} />
            <TextField label={t('absences.settings.autoConfirmMinutes')} type="number" min={0} max={1440} required
              value={s.autoConfirmMinutes} onChange={(e) => set('autoConfirmMinutes', Number(e.target.value))} />
          </div>
          <ErrorMessage error={save.error} />
          {saved && <p role="status" className="text-sm text-positive">{t('absences.settings.saved')}</p>}
          {!readOnly && <div><Button type="submit" variant="primary" busy={save.isPending}>{t('absences.settings.save')}</Button></div>}
        </fieldset>
      </form>
    </Card>
  );
}

function Blackouts({ residenceId, blackouts, readOnly }: {
  residenceId?: string; blackouts: { id: string; startDate: string; endDate: string; label: string }[]; readOnly?: boolean;
}) {
  const { t } = useTranslation();
  const action = useBlackoutAction(residenceId);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [label, setLabel] = useState('');

  async function add(event: FormEvent) {
    event.preventDefault();
    await action.mutateAsync({ add: { startDate, endDate: endDate || startDate, label: label.trim() } });
    setStartDate(''); setEndDate(''); setLabel('');
  }

  return (
    <div className="flex flex-col gap-3">
      {blackouts.length === 0 ? <p className="text-sm text-muted">{t('absences.settings.noBlackout')}</p> : (
        <ul className="flex flex-col gap-2">
          {blackouts.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2">
              <span><strong>{b.label}</strong> <span className="text-sm text-muted first-letter:uppercase">{absencePeriod({ ...b, shiftId: null })}</span></span>
              {!readOnly && (
                <Button variant="ghost" className="text-danger" busy={action.isPending} onClick={() => void action.mutateAsync({ remove: b.id })}>
                  {t('absences.settings.removeBlackout')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <form onSubmit={add} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_2fr_auto]">
          <TextField label={t('absences.form.startDate')} type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          <TextField label={t('absences.form.endDate')} type="date" min={startDate || undefined} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          <TextField label={t('absences.settings.blackoutLabel')} required maxLength={100} placeholder={t('absences.settings.blackoutLabelPlaceholder')}
            value={label} onChange={(e) => setLabel(e.target.value)} />
          <Button type="submit" busy={action.isPending}>{t('absences.settings.addBlackout')}</Button>
        </form>
      )}
      <ErrorMessage error={action.error} />
    </div>
  );
}
