// Plateforme — fiche d'une résidence › Utilisation : activité de l'équipe,
// adoption par rôle, usage de chaque module comparé à la période précédente.
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { usePlatformResidence } from '../../api/hooks';
import { ResidenceTabs } from '../../components/platform';
import { UsageView } from '../../components/stats/Usage';
import { ErrorMessage, Loading, PageHeader } from '../../components/ui';

export function PlatformResidenceUsagePage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const detail = usePlatformResidence(id);
  if (detail.isPending) return <Loading />;
  if (detail.isError) return <ErrorMessage error={detail.error} />;
  return (
    <>
      <Link to="/plateforme" className="mb-3 inline-block text-sm text-primary hover:underline">{t('platform.residence.back')}</Link>
      <PageHeader title={detail.data.residence.name} subtitle={t('stats.usage.residenceSubtitle')} />
      <ResidenceTabs id={id} />
      <UsageView residenceId={id} />
    </>
  );
}
