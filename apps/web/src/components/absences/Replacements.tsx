// Quarts à combler (responsable) : offrir à l'équipe, choisir un remplaçant
// parmi les employés du même rôle (disponibles d'abord, heures de la semaine),
// retirer l'offre.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAbsenceSettings, useCandidates, useReplacementAction } from '../../api/hooks';
import type { Candidate, UncoveredShift } from '../../api/types';
import { formatDate, fullName } from '../../lib/format';
import { formatShiftTimes } from '../../lib/schedule';
import { Badge, Button, Card, Dialog, EmptyState, ErrorMessage, Loading, TextArea } from '../ui';

export function UncoveredItem({ shift: s, manage }: { shift: UncoveredShift; manage: boolean }) {
  const { t } = useTranslation();
  const action = useReplacementAction();
  const [dialog, setDialog] = useState<'offer' | 'choose' | null>(null);
  const when = t('absences.offers.when', { date: formatDate(s.workDate), times: formatShiftTimes(s.startTime, s.endTime) });

  async function withdraw() {
    if (!s.offer) return;
    await action.mutateAsync({ withdraw: s.offer.id });
  }

  return (
    <Card className="flex flex-col gap-2 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="first-letter:uppercase">{when}</strong>
        <Badge tone="info">{s.shiftType}</Badge>
        <Badge>{t(`common.roles.${s.role}`)}</Badge>
        {s.offer
          ? <Badge tone="priority">{t('absences.manage.offered', { count: s.offer.available })}</Badge>
          : <Badge tone="danger">{t('absences.schedule.toFill')}</Badge>}
      </div>
      <p className="text-sm text-muted">{t('absences.manage.absent', { name: fullName(s.absentUser) })}</p>
      <ErrorMessage error={action.error} />
      {manage && (
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => setDialog('choose')}>{t('absences.manage.choose')}</Button>
          {s.offer
            ? <Button variant="ghost" busy={action.isPending} onClick={() => void withdraw()}>{t('absences.manage.withdraw')}</Button>
            : <Button onClick={() => setDialog('offer')}>{t('absences.manage.offer')}</Button>}
        </div>
      )}
      <Dialog open={dialog === 'offer'} onClose={() => setDialog(null)} title={t('absences.manage.offerTitle')}>
        {dialog === 'offer' && <OfferForm shift={s} onDone={() => setDialog(null)} />}
      </Dialog>
      <Dialog open={dialog === 'choose'} onClose={() => setDialog(null)} title={t('absences.manage.chooseTitle', { date: formatDate(s.workDate), times: formatShiftTimes(s.startTime, s.endTime) })}>
        {dialog === 'choose' && <CandidateList shift={s} onDone={() => setDialog(null)} />}
      </Dialog>
    </Card>
  );
}

function OfferForm({ shift, onDone }: { shift: UncoveredShift; onDone: () => void }) {
  const { t } = useTranslation();
  const action = useReplacementAction();
  const [message, setMessage] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    await action.mutateAsync({ offer: shift.shiftId, message: message.trim() || null });
    onDone();
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <p className="text-sm text-muted">{t('absences.manage.offerExplain')}</p>
      <TextArea label={t('absences.manage.offerMessage')} rows={2} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} />
      <ErrorMessage error={action.error} />
      <div className="flex justify-end gap-2">
        <Button onClick={onDone}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" busy={action.isPending}>{t('absences.manage.offerSend')}</Button>
      </div>
    </form>
  );
}

// Candidats : admissibles d'abord (disponibles en tête), puis les autres, grisés
export function CandidateList({ shift, onDone }: { shift: UncoveredShift; onDone: () => void }) {
  const { t } = useTranslation();
  const candidates = useCandidates(shift.shiftId);
  const settings = useAbsenceSettings();
  const action = useReplacementAction();
  const [busyId, setBusyId] = useState<string | null>(null);

  async function pick(c: Candidate) {
    setBusyId(c.id);
    try {
      await action.mutateAsync(shift.offer && c.available ? { confirm: shift.offer.id, userId: c.id } : { assign: shift.shiftId, userId: c.id });
      onDone();
    } finally {
      setBusyId(null);
    }
  }

  if (candidates.isPending) return <Loading />;
  if (candidates.isError) return <ErrorMessage error={candidates.error} />;
  const { threshold, candidates: list } = candidates.data;
  const minutes = settings.data?.settings.autoConfirmMinutes ?? 0;

  return (
    <div className="flex flex-col gap-3">
      {shift.offer && minutes > 0 && <p className="text-sm text-muted">{t('absences.manage.autoConfirmNote', { minutes })}</p>}
      {list.length === 0 && <EmptyState>{t('absences.manage.noCandidate')}</EmptyState>}
      <ul className="flex flex-col gap-2">
        {list.map((c) => (
          <li key={c.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line px-3 py-2 ${c.eligible ? '' : 'opacity-60'}`}>
            <span className="flex flex-col">
              <span className="font-medium">
                {fullName(c)}{' '}
                {c.available && <Badge tone="positive">{t('absences.manage.candidateAvailable')}</Badge>}
              </span>
              <span className="text-xs text-muted">
                {c.reason === 'busy' ? t('absences.manage.candidateBusy')
                  : c.reason === 'absent' ? t('absences.manage.candidateAbsent')
                    : t('absences.manage.hours', { now: c.weeklyHours, with: c.weeklyHoursWith })}
              </span>
              {c.eligible && c.overThreshold && <span className="text-xs font-semibold text-priority">{t('absences.manage.overThreshold', { threshold })}</span>}
            </span>
            {c.eligible && (
              <Button variant={c.available ? 'primary' : 'secondary'} busy={busyId === c.id} disabled={busyId !== null} onClick={() => void pick(c)}>
                {shift.offer && c.available ? t('absences.manage.confirm') : t('absences.manage.assign')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <ErrorMessage error={action.error} />
    </div>
  );
}
