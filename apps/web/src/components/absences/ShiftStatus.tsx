// Ligne d'état d'un quart dans l'horaire : absent·e (à combler, offert,
// remplacé par…) ou remplacement (remplace…, confirmé automatiquement).
import { useTranslation } from 'react-i18next';
import type { Shift } from '../../api/types';
import { cx } from '../../lib/cx';

export function ShiftStatus({ shift: s, compact }: { shift: Shift; compact?: boolean }) {
  const { t } = useTranslation();
  const line = cx('block font-semibold', compact ? 'text-[10px] sm:text-xs' : 'text-xs');
  if (s.absent) {
    return (
      <>
        <span className={line}>{t('absences.schedule.absent')}</span>
        {s.coverage === 'uncovered' && <span className={cx(line, 'text-danger')}>{t('absences.schedule.toFill')}</span>}
        {s.coverage === 'offered' && <span className={cx(line, 'text-priority')}>{t('absences.schedule.offered')}</span>}
        {s.replacedBy && <span className={cx(line, 'font-normal')}>{t('absences.schedule.replacedBy', { name: s.replacedBy.firstName })}</span>}
      </>
    );
  }
  if (s.replaces) {
    return (
      <>
        <span className={cx(line, 'font-normal')}>{t('absences.schedule.replaces', { name: `${s.replaces.user.firstName} ${s.replaces.user.lastName}` })}</span>
        {s.autoConfirmed && <span className={line}>{t('absences.schedule.autoConfirmed')}</span>}
      </>
    );
  }
  return null;
}
