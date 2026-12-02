// Plateforme — réglages des absences d'une résidence (maladie appliquée
// d'office ou non, préavis, maximum d'absents, seuil d'heures, rappels,
// confirmation automatique, périodes bloquées).
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { usePlatformResidence } from '../../api/hooks';
import { AbsenceSettingsPanel } from '../../components/absences/AbsenceSettings';
import { ResidenceTabs } from '../../components/platform';
import { ErrorMessage, Loading, PageHeader } from '../../components/ui';

export function PlatformAbsencesPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const detail = usePlatformResidence(id);
  if (detail.isPending) return <Loading />;
  if (detail.isError) return <ErrorMessage error={detail.error} />;
  return (
    <>
      <Link to="/plateforme" className="mb-3 inline-block text-sm text-primary hover:underline">{t('platform.residence.back')}</Link>
      <PageHeader title={detail.data.residence.name} subtitle={t('absences.settings.platformSubtitle')} />
      <ResidenceTabs id={id} />
      <AbsenceSettingsPanel residenceId={id} />
    </>
  );
}
