// Formations › Mes formations : à faire (le plus urgent d'abord), facultatives,
// réussies (avec l'attestation).
import { useTranslation } from 'react-i18next';
import { useMyTrainings } from '../../api/trainings';
import type { MyTraining } from '../../api/types';
import { TrainingCard, TrainingTabs } from '../../components/trainings/common';
import { Badge, EmptyState, ErrorMessage, Loading, PageHeader } from '../../components/ui';

const TO_DO = ['expired', 'overdue', 'expiring', 'in_progress', 'todo'];

export function TrainingsPage() {
  const { t } = useTranslation();
  const query = useMyTrainings();
  const list = query.data ?? [];
  const toDo = list.filter((x) => TO_DO.includes(x.state.status));
  const optional = list.filter((x) => x.state.status === 'available');
  const done = list.filter((x) => x.state.status === 'done');
  const late = list.filter((x) => x.state.status === 'overdue' || x.state.status === 'expired').length;
  const renew = list.filter((x) => x.state.status === 'expiring').length;

  return (
    <div>
      <PageHeader
        title={t('trainings.title')}
        subtitle={t('trainings.subtitle')}
        actions={query.data && (
          <div className="flex flex-wrap gap-2">
            {toDo.length > 0 && <Badge tone="info">{t('trainings.mine.counts.toDo', { count: toDo.length })}</Badge>}
            {late > 0 && <Badge tone="danger">{t('trainings.mine.counts.late', { count: late })}</Badge>}
            {renew > 0 && <Badge tone="priority">{t('trainings.mine.counts.renew', { count: renew })}</Badge>}
          </div>
        )}
      />
      <TrainingTabs />
      {query.isPending && <Loading />}
      <ErrorMessage error={query.error} />
      {query.data && list.length === 0 && <EmptyState>{t('trainings.mine.empty')}</EmptyState>}
      <Section title={t('trainings.mine.toDo')} items={toDo} />
      <Section title={t('trainings.mine.optional')} items={optional} />
      <Section title={t('trainings.mine.done')} items={done} />
    </div>
  );
}

function Section({ title, items }: { title: string; items: MyTraining[] }) {
  if (!items.length) return null;
  return (
    <section className="mb-8">
      <h2 className="mb-3 text-lg font-semibold">{title}</h2>
      <div className="flex flex-col gap-3">
        {items.map((training) => <TrainingCard key={training.id} training={training} />)}
      </div>
    </section>
  );
}
