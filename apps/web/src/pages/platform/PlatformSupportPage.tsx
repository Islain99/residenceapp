// Plateforme — demandes des résidences : problèmes et propositions, réponses,
// fermeture. Accessible à tous les administrateurs.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { usePlatformResidences } from '../../api/hooks';
import { useSetSupportStatus, type SupportFilters } from '../../api/support';
import type { SupportKind, SupportRequest } from '../../api/types';
import { SupportList, SupportThread } from '../../components/support';
import { Button, Chip, ErrorMessage, PageHeader, Segmented, SelectField } from '../../components/ui';

export function PlatformSupportPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const residences = usePlatformResidences();
  const [filters, setFilters] = useState<SupportFilters>({ status: 'active' });
  if (id) return <SupportThread side="platform" id={id} actions={(request) => <StatusAction request={request} />} />;
  return (
    <>
      <PageHeader title={t('support.platform.title')} subtitle={t('support.platform.subtitle')} />
      <div className="mb-5 flex flex-wrap items-end gap-4">
        <Segmented label={t('support.platform.status')}>
          {(['active', 'closed', 'all'] as const).map((status) => (
            <Chip key={status} active={filters.status === status} onClick={() => setFilters({ ...filters, status })}>{t(`support.platform.${status}`)}</Chip>
          ))}
        </Segmented>
        <div className="w-full sm:w-52">
          <SelectField label={t('support.platform.kind')} value={filters.kind ?? ''}
            onChange={(e) => setFilters({ ...filters, kind: (e.target.value || undefined) as SupportKind | undefined })}>
            <option value="">{t('support.platform.allKinds')}</option>
            {(['problem', 'suggestion'] as const).map((k) => <option key={k} value={k}>{t(`support.kinds.${k}`)}</option>)}
          </SelectField>
        </div>
        <div className="w-full sm:w-72">
          <SelectField label={t('support.platform.residence')} value={filters.residenceId ?? ''}
            onChange={(e) => setFilters({ ...filters, residenceId: e.target.value || undefined })}>
            <option value="">{t('support.platform.allResidences')}</option>
            {residences.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </SelectField>
        </div>
      </div>
      <SupportList side="platform" filters={filters} empty={t('support.platform.empty')} />
    </>
  );
}

function StatusAction({ request }: { request: SupportRequest }) {
  const { t } = useTranslation();
  const change = useSetSupportStatus(request.id);
  const closed = request.status === 'closed';
  return (
    <>
      <Button busy={change.isPending} onClick={() => change.mutate(closed ? 'in_progress' : 'closed')}>
        {t(closed ? 'support.platform.reopen' : 'support.platform.close')}
      </Button>
      <ErrorMessage error={change.error} />
    </>
  );
}
