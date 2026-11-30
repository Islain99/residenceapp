// Décision sur une absence : approuver (jours déduits de la banque), refuser
// (raison obligatoire), garder malgré une demande d'annulation, annuler.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAbsenceAction } from '../../api/hooks';
import type { Absence } from '../../api/types';
import { Button, Dialog, ErrorMessage, TextArea, TextField } from '../ui';

export type DecisionKind = 'approve' | 'refuse' | 'keep' | 'cancel' | 'askCancel';

function DecisionForm({ absence, kind, onDone }: { absence: Absence; kind: DecisionKind; onDone: () => void }) {
  const { t } = useTranslation();
  const action = useAbsenceAction();
  const [text, setText] = useState('');
  const [days, setDays] = useState(absence.vacationDays?.toString() ?? '');
  const vacation = kind === 'approve' && absence.type === 'vacation';
  const required = kind === 'refuse';
  const label = kind === 'refuse' ? t('absences.manage.refuseComment')
    : kind === 'cancel' ? t('absences.manage.cancelReason')
      : kind === 'askCancel' ? t('absences.mine.reason')
        : t('absences.manage.answer');

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = text.trim() || null;
    const body = kind === 'approve' ? { comment: value, ...(vacation && days !== '' ? { vacationDays: Number(days) } : {}) }
      : kind === 'refuse' ? { comment: value ?? '' }
        : kind === 'keep' ? { comment: value }
          : { reason: value };
    await action.mutateAsync({ id: absence.id, action: kind === 'askCancel' ? 'cancel' : kind, body });
    onDone();
  }

  const submitLabel = {
    approve: t('absences.manage.approve'), refuse: t('absences.manage.refuse'), keep: t('absences.manage.keep'),
    cancel: t('absences.manage.cancelAbsence'), askCancel: t('absences.mine.askCancel'),
  }[kind];

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {kind === 'askCancel' && <p className="text-sm text-muted">{t('absences.mine.askCancelExplain')}</p>}
      {vacation && (
        <TextField label={t('absences.manage.vacationDays')} type="number" min={0} max={366} step={0.5} value={days}
          hint={t('absences.manage.vacationDaysHint')} onChange={(e) => setDays(e.target.value)} />
      )}
      <TextArea label={label} rows={2} maxLength={required ? 1000 : 500} required={required} value={text} onChange={(e) => setText(e.target.value)} />
      <ErrorMessage error={action.error} />
      <div className="flex justify-end gap-2">
        <Button onClick={onDone}>{t('common.cancel')}</Button>
        <Button type="submit" variant={kind === 'refuse' || kind === 'cancel' ? 'danger' : 'primary'} busy={action.isPending}>{submitLabel}</Button>
      </div>
    </form>
  );
}

// Fenêtre de décision : kind null = fermée
export function DecisionDialog({ absence, kind, onClose }: { absence: Absence | null; kind: DecisionKind | null; onClose: () => void }) {
  const { t } = useTranslation();
  const title = kind ? {
    approve: t('absences.manage.approveTitle'), refuse: t('absences.manage.refuseTitle'), keep: t('absences.manage.keepTitle'),
    cancel: t('absences.manage.cancelTitle'), askCancel: t('absences.mine.askCancelTitle'),
  }[kind] : '';
  return (
    <Dialog open={Boolean(absence && kind)} onClose={onClose} title={title}>
      {absence && kind && <DecisionForm absence={absence} kind={kind} onDone={onClose} />}
    </Dialog>
  );
}
