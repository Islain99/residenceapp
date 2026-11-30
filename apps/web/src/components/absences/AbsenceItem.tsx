// Une absence : qui, type, période, état, signaux pour la responsable,
// réponse et annulation. Les actions (boutons) sont fournies par l'écran.
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Absence, AbsenceFlags } from '../../api/types';
import { absencePeriod, STATUS_TONE } from '../../lib/absences';
import { formatWhen, fullName } from '../../lib/format';
import { Badge, Card } from '../ui';

const FLAGS: (keyof AbsenceFlags)[] = ['shortNotice', 'inBlackout', 'overLimit', 'overBalance'];

export function FlagBadges({ flags }: { flags: AbsenceFlags }) {
  const { t } = useTranslation();
  return <>{FLAGS.filter((f) => flags[f]).map((f) => <Badge key={f} tone="danger">{t(`absences.flags.${f}`)}</Badge>)}</>;
}

export function AbsenceItem({ absence: a, showUser, showFlags, actions, children }: {
  absence: Absence; showUser?: boolean; showFlags?: boolean; actions?: ReactNode; children?: ReactNode;
}) {
  const { t } = useTranslation();
  const status = t(`absences.statuses.${a.status}`);
  return (
    <Card className="flex flex-col gap-2 p-4">
      <div className="flex flex-wrap items-center gap-2">
        {showUser && <strong>{fullName(a.user)}</strong>}
        {a.type && <Badge tone="info">{t(`absences.types.${a.type}`)}</Badge>}
        <Badge tone={STATUS_TONE[a.status]}>{status}</Badge>
        {a.cancelRequestedAt && a.status === 'approved' && <Badge tone="priority">{t('absences.cancelRequested')}</Badge>}
        {showFlags && a.status === 'pending' && <FlagBadges flags={a.flags} />}
      </div>
      <p className="font-medium first-letter:uppercase">
        {absencePeriod(a)}
        {a.vacationDays !== null && a.status !== 'cancelled' && a.status !== 'refused' && (
          <span className="font-normal text-muted"> · {t('absences.days', { count: a.vacationDays })}</span>
        )}
      </p>
      {a.comment && <p className="text-sm text-muted">{t('absences.comment', { text: a.comment })}</p>}
      <p className="text-xs text-muted">
        {a.autoApplied
          ? t('absences.autoApplied')
          : a.decidedBy && a.decidedAt && t('absences.decidedBy', { status, name: fullName(a.decidedBy), when: formatWhen(a.decidedAt) })}
        {a.cancelledBy && <> {t('absences.cancelledBy', { name: fullName(a.cancelledBy) })}</>}
      </p>
      {a.decisionComment && <p className="text-sm">{t('absences.decisionComment', { text: a.decisionComment })}</p>}
      {a.cancelReason && <p className="text-sm text-muted">{t('absences.comment', { text: a.cancelReason })}</p>}
      {children}
      {actions && <div className="flex flex-wrap gap-2 pt-1">{actions}</div>}
    </Card>
  );
}
