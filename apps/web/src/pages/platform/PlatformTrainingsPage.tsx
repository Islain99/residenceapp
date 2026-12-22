// Plateforme › Formations : catalogue commun à toutes les résidences.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { usePlatformTrainings } from '../../api/trainings';
import { TrainingMeta } from '../../components/trainings/common';
import { TrainingEditor } from '../../components/trainings/TrainingEditor';
import { Badge, Button, Card, EmptyState, ErrorMessage, Loading, PageHeader } from '../../components/ui';
import { CreateTrainingDialog } from '../trainings/TrainingCatalogPage';

export function PlatformTrainingsPage() {
  const { t } = useTranslation();
  const query = usePlatformTrainings();
  const [creating, setCreating] = useState(false);
  return (
    <div>
      <PageHeader
        title={t('trainings.platform.title')}
        subtitle={t('trainings.platform.subtitle')}
        actions={<Button variant="primary" onClick={() => setCreating(true)}>{t('trainings.catalog.new')}</Button>}
      />
      {query.isPending && <Loading />}
      <ErrorMessage error={query.error} />
      {query.data?.length === 0 && <EmptyState>{t('trainings.platform.empty')}</EmptyState>}
      <div className="flex flex-col gap-3">
        {query.data?.map((training) => (
          <Card key={training.id} className="flex flex-col gap-3 p-4 md:flex-row md:items-center">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Link to={`/plateforme/formations/${training.id}`} className="font-semibold hover:underline">{training.title}</Link>
                <Badge tone={training.status === 'published' ? 'positive' : training.status === 'draft' ? 'priority' : 'neutral'}>
                  {t(`trainings.trainingStatus.${training.status}`)}
                </Badge>
              </div>
              <TrainingMeta training={{ ...training, scope: 'residence' }} />
              <p className="text-xs text-muted">
                {t('trainings.catalog.content', { files: training.fileCount, questions: training.questionCount })}
                {' · '}{t('trainings.platform.usage', training.usage)}
              </p>
            </div>
            <Link to={`/plateforme/formations/${training.id}`} className="inline-flex min-h-10 shrink-0 items-center rounded-full border border-muted/45 bg-surface px-4 text-sm font-semibold hover:border-primary hover:bg-info-soft">
              {t('trainings.catalog.edit')}
            </Link>
          </Card>
        ))}
      </div>
      <CreateTrainingDialog scope="platform" open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

export function PlatformTrainingPage() {
  const { id = '' } = useParams();
  return <TrainingEditor key={id} scope="platform" id={id} />;
}
