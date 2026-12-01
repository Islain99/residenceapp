// Formulaires d'absence, avec aperçu (quarts touchés, jours de vacances,
// solde, signaux) avant l'envoi :
//   request : « Demander un congé » (vacances, congé, formation, autre)
//   report  : « Je ne peux pas venir » (maladie, imprévu ; aujourd'hui ou demain,
//             toute la journée ou un seul quart)
//   record  : la responsable inscrit l'absence d'un employé (approuvée d'office)
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAbsencePreview, useAbsenceSettings, useCreateAbsence, useShifts, useStaff } from '../../api/hooks';
import type { AbsenceType } from '../../api/types';
import { useUser } from '../../auth/session';
import { ABSENCE_TYPES, absencePeriod, dayParam, REPORTED_TYPES, REQUEST_TYPES } from '../../lib/absences';
import { formatDate, fullName } from '../../lib/format';
import { formatShiftTimes } from '../../lib/schedule';
import { Button, Chip, ErrorMessage, SelectField, TextArea, TextField } from '../ui';

type Mode = 'request' | 'report' | 'record';

export function AbsenceForm({ mode, onDone }: { mode: Mode; onDone: () => void }) {
  const { t } = useTranslation();
  const user = useUser();
  const create = useCreateAbsence();
  const staff = useStaff(mode === 'record');
  const settings = useAbsenceSettings(undefined, mode === 'request');
  const [userId, setUserId] = useState('');
  const [type, setType] = useState<AbsenceType>(mode === 'report' ? 'sick' : 'vacation');
  const [startDate, setStartDate] = useState(mode === 'report' ? dayParam(0) : '');
  const [endDate, setEndDate] = useState('');
  const [shiftId, setShiftId] = useState('');
  const [comment, setComment] = useState('');

  const end = mode === 'report' ? startDate : endDate || startDate;
  // Signalement : mes quarts du jour choisi, pour viser un seul quart
  const dayShifts = useShifts(startDate, startDate, user.id, mode === 'report');
  const preview = useAbsencePreview(startDate && (mode !== 'record' || userId)
    ? { type, startDate, endDate: end, shiftId: shiftId || undefined, userId: mode === 'record' ? userId : undefined }
    : null);
  const p = preview.data;
  const types = mode === 'request' ? REQUEST_TYPES : mode === 'report' ? REPORTED_TYPES : ABSENCE_TYPES;

  async function submit(event: FormEvent) {
    event.preventDefault();
    await create.mutateAsync({
      type,
      ...(shiftId ? { shiftId } : { startDate, endDate: end }),
      comment: comment.trim() || null,
      ...(mode === 'record' ? { userId } : {}),
    });
    onDone();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {mode === 'record' && <p className="text-sm text-muted">{t('absences.form.recordExplain')}</p>}
      {mode === 'record' && (
        <SelectField label={t('absences.form.employee')} required value={userId} onChange={(e) => setUserId(e.target.value)}>
          <option value="" disabled>{t('common.choose')}</option>
          {staff.data?.filter((s) => s.role !== 'responsable').map((s) => (
            <option key={s.id} value={s.id}>{fullName(s)} — {t(`common.roles.${s.role}`)}</option>
          ))}
        </SelectField>
      )}

      {mode === 'report' ? (
        <>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('absences.form.type')}>
            {types.map((k) => <Chip key={k} active={type === k} onClick={() => setType(k)}>{t(`absences.types.${k}`)}</Chip>)}
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('absences.form.reportDay')}>
            <Chip active={startDate === dayParam(0)} onClick={() => { setStartDate(dayParam(0)); setShiftId(''); }}>{t('absences.form.today')}</Chip>
            <Chip active={startDate === dayParam(1)} onClick={() => { setStartDate(dayParam(1)); setShiftId(''); }}>{t('absences.form.tomorrow')}</Chip>
          </div>
          {(dayShifts.data?.length ?? 0) > 1 && (
            <SelectField label={t('absences.form.reportWhich')} value={shiftId} onChange={(e) => setShiftId(e.target.value)}>
              <option value="">{t('absences.form.reportWholeDays')}</option>
              {dayShifts.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {t('absences.form.reportShift', { type: s.shiftType.label, date: formatDate(s.workDate), times: formatShiftTimes(s.startTime, s.endTime) })}
                </option>
              ))}
            </SelectField>
          )}
        </>
      ) : (
        <>
          <SelectField label={t('absences.form.type')} value={type} onChange={(e) => setType(e.target.value as AbsenceType)}>
            {types.map((k) => <option key={k} value={k}>{t(`absences.types.${k}`)}</option>)}
          </SelectField>
          <div className="grid grid-cols-2 gap-4">
            <TextField label={t('absences.form.startDate')} type="date" required value={startDate}
              min={mode === 'request' ? dayParam(0) : undefined} onChange={(e) => setStartDate(e.target.value)} />
            <TextField label={t('absences.form.endDate')} type="date" value={endDate} min={startDate || undefined}
              onChange={(e) => setEndDate(e.target.value)} />
          </div>
        </>
      )}

      <TextArea label={type === 'other' ? t('absences.form.commentRequired') : t('absences.form.comment')}
        required={type === 'other'} maxLength={1000} rows={2} value={comment} onChange={(e) => setComment(e.target.value)}
        hint={REPORTED_TYPES.includes(type) ? t('absences.form.commentHint') : undefined} />

      {p && (
        <div className="flex flex-col gap-2 rounded-lg bg-sunken/60 p-3 text-sm" aria-live="polite">
          <p className="font-semibold">{absencePeriod({ startDate, endDate: end, shiftId: shiftId || null })}</p>
          {p.shifts.length === 0 ? <p className="text-muted">{t('absences.noShiftAffected')}</p> : (
            <div>
              <p className="text-muted">{t('absences.shiftsAffected', { count: p.shifts.length })}</p>
              <ul className="list-inside list-disc">
                {p.shifts.map((s) => (
                  <li key={s.shiftId}>{formatDate(s.workDate)} — {s.shiftType}, {formatShiftTimes(s.startTime, s.endTime)}</li>
                ))}
              </ul>
            </div>
          )}
          {p.vacationDays !== null && <p>{t('absences.form.estimate', { count: p.vacationDays })}</p>}
          {p.balance && p.balance.remaining !== null && p.vacationDays !== null && (
            <p>{t('absences.form.balanceAfter', { count: Math.round((p.balance.remaining - p.balance.pending - p.vacationDays) * 10) / 10 })}</p>
          )}
          {(p.flags.shortNotice || p.flags.inBlackout || p.flags.overLimit || p.flags.overBalance) && (
            <div className="rounded-md bg-priority-soft px-3 py-2 text-priority">
              <p className="font-semibold">{t('absences.form.warnings')}</p>
              {p.flags.shortNotice && <p>{t('absences.form.warnShortNotice', { days: settings.data?.settings.vacationNoticeDays ?? 14 })}</p>}
              {p.flags.inBlackout && <p>{t('absences.form.warnBlackout')}</p>}
              {p.flags.overLimit && <p>{t('absences.form.warnOverLimit')}</p>}
              {p.flags.overBalance && <p>{t('absences.form.warnOverBalance')}</p>}
            </div>
          )}
          {p.othersAbsent.length > 0 && (
            <div>
              <p className="font-semibold">{t('absences.form.othersAbsent')}</p>
              <ul className="list-inside list-disc">
                {p.othersAbsent.map((o) => (
                  <li key={`${o.user.id}-${o.startDate}`}>
                    {fullName(o.user)} ({t(`common.roles.${o.user.role}`)}) — {absencePeriod({ ...o, shiftId: null })}
                    {o.status === 'pending' && ` · ${t('absences.statuses.pending')}`}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {mode !== 'record' && <p className="text-muted">{p.appliesImmediately ? t('absences.form.appliesNow') : t('absences.form.needsApproval')}</p>}
        </div>
      )}

      <ErrorMessage error={create.error ?? preview.error} />
      <div className="flex justify-end gap-2">
        <Button onClick={onDone}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" busy={create.isPending} disabled={!startDate || (mode === 'record' && !userId)}>
          {mode === 'request' ? t('absences.form.send') : mode === 'report' ? t('absences.form.sendReport') : t('absences.form.record')}
        </Button>
      </div>
    </form>
  );
}
