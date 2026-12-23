// Choix de la période d'une page de statistiques : mois ou année (dans
// l'adresse : ?periode=annee&date=AAAA-MM-JJ, donc partageable), période
// précédente ou suivante, retour à la période en cours.
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { StatsPeriod } from '../../api/types';
import { periodLabel, shiftPeriod } from '../../lib/stats';
import type { usePeriodParams } from '../../lib/usePeriodParams';
import { NavIcon } from '../NavIcon';
import { Button, Chip, Segmented } from '../ui';

export function PeriodUnitChips({ unit, date, go }: ReturnType<typeof usePeriodParams>) {
  const { t } = useTranslation();
  return (
    <Segmented label={t('residents.stats.period')}>
      <Chip active={unit === 'month'} onClick={() => go({ periode: null, date })}>{t('residents.stats.month')}</Chip>
      <Chip active={unit === 'year'} onClick={() => go({ periode: 'annee', date })}>{t('residents.stats.year')}</Chip>
    </Segmented>
  );
}

export function PeriodNav({ unit, start, go, fetching, extra }: {
  unit: StatsPeriod; start: string; go: ReturnType<typeof usePeriodParams>['go']; fetching?: boolean; extra?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="mb-6 flex flex-wrap items-center gap-2">
      <Button className="w-11 px-0" aria-label={t('residents.stats.previousPeriod')} onClick={() => go({ date: shiftPeriod(unit, start, -1) })}><NavIcon name="gauche" className="size-5" /></Button>
      <Button className="w-11 px-0" aria-label={t('residents.stats.nextPeriod')} onClick={() => go({ date: shiftPeriod(unit, start, 1) })}><NavIcon name="droite" className="size-5" /></Button>
      <h2 className="ml-1 text-xl font-bold first-letter:uppercase">
        {periodLabel(unit, start)}
        {fetching && <span className="ml-2 text-sm font-normal text-muted">{t('residents.stats.updating')}</span>}
      </h2>
      <Button variant="ghost" onClick={() => go({ date: null })}>{unit === 'month' ? t('residents.stats.thisMonth') : t('residents.stats.thisYear')}</Button>
      {extra}
    </div>
  );
}
