// Formations › Catalogue (responsable) : formations de la résidence (tous
// états) et celles publiées par la plateforme, avec les chiffres de l'équipe.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { useTrainingCatalog, useTrainingMutations, type TrainingScope } from '../../api/trainings';
import type { TrainingCatalogItem, TrainingCategory } from '../../api/types';
import { TrainingMeta, TrainingTabs } from '../../components/trainings/common';
import { Badge, Button, Card, Chip, Dialog, EmptyState, ErrorMessage, Loading, PageHeader, SelectField, TextField } from '../../components/ui';
import { TRAINING_CATEGORIES } from '../../lib/trainings';

type Filter = 'all' | 'residence' | 'platform' | 'drafts';

export function TrainingCatalogPage() {
  const { t } = useTranslation();
  const query = useTrainingCatalog();
  const [filter, setFilter] = useState<Filter>('all');
  const [creating, setCreating] = useState(false);
  const list = (query.data ?? []).filter((x) => filter === 'all'
    || (filter === 'drafts' ? x.status === 'draft' : x.scope === filter));

  return (
    <div>
      <PageHeader
        title={t('trainings.title')}
        actions={<Button variant="primary" onClick={() => setCreating(true)}>{t('trainings.catalog.new')}</Button>}
      />
      <TrainingTabs />
      <div className="mb-4 flex flex-wrap gap-2">
        {(['all', 'residence', 'platform', 'drafts'] as const).map((f) => (
          <Chip key={f} active={filter === f} onClick={() => setFilter(f)}>{t(`trainings.catalog.filters.${f}`)}</Chip>
        ))}
      </div>
      {query.isPending && <Loading />}
      <ErrorMessage error={query.error} />
      {query.data && list.length === 0 && <EmptyState>{t('trainings.catalog.empty')}</EmptyState>}
      <div className="flex flex-col gap-3">
        {list.map((training) => <CatalogRow key={training.id} training={training} />)}
      </div>
      <CreateTrainingDialog scope="residence" open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

function CatalogRow({ training }: { training: TrainingCatalogItem }) {
  const { t } = useTranslation();
  const c = training.counts;
  const late = c.overdue + c.expired;
  const own = training.scope === 'residence';
  return (
    <Card className="flex flex-col gap-3 p-4 md:flex-row md:items-center">
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Link to={own ? `/formations/${training.id}/modifier` : `/formations/${training.id}`} className="font-semibold hover:underline">
            {training.title}
          </Link>
          {training.status !== 'published' && (
            <Badge tone={training.status === 'draft' ? 'priority' : 'neutral'}>{t(`trainings.trainingStatus.${training.status}`)}</Badge>
          )}
        </div>
        <TrainingMeta training={training} />
        <p className="text-xs text-muted">{t('trainings.catalog.content', { files: training.fileCount, questions: training.questionCount })}</p>
        {training.status === 'published' && (
          <p className="flex flex-wrap gap-2 text-sm">
            <span>{t('trainings.catalog.stats', { done: c.done, assigned: c.assigned })}</span>
            {late > 0 && <Badge tone="danger">{t('trainings.catalog.late', { count: late })}</Badge>}
            {c.expiring > 0 && <Badge tone="priority">{t('trainings.mine.counts.renew', { count: c.expiring })}</Badge>}
          </p>
        )}
      </div>
      <div className="flex shrink-0 gap-2">
        {own && (
          <Link to={`/formations/${training.id}/modifier`} className="inline-flex min-h-10 items-center rounded-full border border-muted/45 bg-surface px-4 text-sm font-semibold hover:border-primary hover:bg-info-soft">
            {t('trainings.catalog.edit')}
          </Link>
        )}
        {!own && (
          <Link to={`/formations/${training.id}`} className="inline-flex min-h-10 items-center rounded-full border border-muted/45 bg-surface px-4 text-sm font-semibold hover:border-primary hover:bg-info-soft">
            {t('trainings.catalog.open')}
          </Link>
        )}
        {training.status === 'published' && (
          <Link to={`/formations/${training.id}/equipe`} className="inline-flex min-h-10 items-center rounded-lg bg-primary px-3 text-sm font-medium text-on-primary hover:bg-primary/90">
            {t('trainings.catalog.team')}
          </Link>
        )}
      </div>
    </Card>
  );
}

// Nouvelle formation : titre et catégorie, puis l'éditeur (contenu, quiz)
export function CreateTrainingDialog({ scope, open, onClose }: { scope: TrainingScope; open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { create } = useTrainingMutations(scope);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<TrainingCategory>('other');
  const close = () => { setTitle(''); setCategory('other'); create.reset(); onClose(); };
  return (
    <Dialog open={open} onClose={close} title={t('trainings.catalog.createTitle')}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate({ title, category }, {
            onSuccess: (training) => {
              close();
              void navigate(scope === 'platform' ? `/plateforme/formations/${training.id}` : `/formations/${training.id}/modifier`);
            },
          });
        }}
      >
        <TextField label={t('trainings.editor.titleField')} required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        <SelectField label={t('trainings.editor.category')} value={category} onChange={(e) => setCategory(e.target.value as TrainingCategory)}>
          {TRAINING_CATEGORIES.map((c) => <option key={c} value={c}>{t(`trainings.categories.${c}`)}</option>)}
        </SelectField>
        <ErrorMessage error={create.error} />
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={close}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={create.isPending} disabled={!title.trim()}>{t('trainings.catalog.create')}</Button>
        </div>
      </form>
    </Dialog>
  );
}
