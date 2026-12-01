// Horaires › Quarts offerts : quarts à combler offerts à mon rôle.
// « Je suis disponible » ; la responsable choisit (ou, sans choix une heure
// avant le quart, le premier disponible est confirmé automatiquement).
import { useTranslation } from 'react-i18next';
import { useReplacementAction, useShiftOffers } from '../api/hooks';
import type { ShiftOffer } from '../api/types';
import { ScheduleTabs } from '../components/absences/ScheduleTabs';
import { Badge, Button, Card, EmptyState, ErrorMessage, Loading, PageHeader } from '../components/ui';
import { useAccess } from '../lib/access';
import { formatDate } from '../lib/format';
import { formatShiftTimes } from '../lib/schedule';

export function ShiftOffersPage() {
  const { t } = useTranslation();
  const offers = useShiftOffers();
  return (
    <>
      <PageHeader title={t('schedule.title')} />
      <ScheduleTabs />
      <p className="mb-4 text-sm text-muted">{t('absences.offers.subtitle')}</p>
      {offers.isPending ? <Loading /> : offers.isError ? <ErrorMessage error={offers.error} />
        : offers.data.length === 0 ? <EmptyState>{t('absences.offers.none')}</EmptyState>
          : <ul className="flex flex-col gap-3">{offers.data.map((o) => <li key={o.id}><OfferItem offer={o} /></li>)}</ul>}
    </>
  );
}

function OfferItem({ offer: o }: { offer: ShiftOffer }) {
  const { t } = useTranslation();
  const { can } = useAccess();
  const respond = useReplacementAction();
  return (
    <Card className="flex flex-col gap-2 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="first-letter:uppercase">
          {t('absences.offers.when', { date: formatDate(o.workDate), times: formatShiftTimes(o.startTime, o.endTime) })}
        </strong>
        <Badge tone="info">{o.shiftType}</Badge>
        {o.myResponse && <Badge tone="positive">{t('absences.offers.youAreAvailable')}</Badge>}
      </div>
      {o.message && <p className="text-sm">{t('absences.offers.message', { text: o.message })}</p>}
      <ErrorMessage error={respond.error} />
      {can('absences', 'full') && (
        <div>
          {o.myResponse
            ? <Button busy={respond.isPending} onClick={() => respond.mutate({ respond: o.id, available: false })}>{t('absences.offers.notAvailable')}</Button>
            : <Button variant="primary" busy={respond.isPending} onClick={() => respond.mutate({ respond: o.id, available: true })}>{t('absences.offers.available')}</Button>}
        </div>
      )}
    </Card>
  );
}
