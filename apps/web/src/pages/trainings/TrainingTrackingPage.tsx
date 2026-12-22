// Formations › Suivi de l'équipe (responsable) : chiffres de la résidence et
// tableau personnes × formations assignées. Un nom ouvre ses formations.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { downloadCertificate, usePersonTrainings, useTrainingTracking } from '../../api/trainings';
import type { TrainingPerson, TrainingStatus, TrainingTracking } from '../../api/types';
import { DueLine, StatusBadge, TrainingTabs } from '../../components/trainings/common';
import { longDate } from '../../lib/trainings';
import { StatTile } from '../../components/charts';
import { Button, Dialog, EmptyState, ErrorMessage, Loading, PageHeader } from '../../components/ui';
import { cx } from '../../lib/cx';
import { formatWith, fullName } from '../../lib/format';

const CELL: Record<TrainingStatus, string> = {
  done: 'bg-positive-soft text-positive', expiring: 'bg-priority-soft text-priority', expired: 'bg-danger-soft text-danger',
  overdue: 'bg-danger-soft text-danger', in_progress: 'bg-info-soft text-primary', todo: 'bg-sunken text-muted', available: 'text-muted',
};

export function TrainingTrackingPage() {
  const { t } = useTranslation();
  const query = useTrainingTracking();
  const [person, setPerson] = useState<TrainingPerson | null>(null);
  const data = query.data;

  return (
    <div>
      <PageHeader title={t('trainings.title')} />
      <TrainingTabs />
      {query.isPending && <Loading />}
      <ErrorMessage error={query.error} />
      {data && (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {(['done', 'inProgress', 'todo', 'overdue', 'expiring', 'expired'] as const).map((k) => (
              <StatTile key={k} label={t(`trainings.tracking.tiles.${k}`)} value={data.totals[k]} />
            ))}
          </div>
          {data.trainings.length === 0 ? <EmptyState>{t('trainings.tracking.empty')}</EmptyState> : <Matrix data={data} onPerson={setPerson} />}
        </>
      )}
      {person && <PersonDialog person={person} onClose={() => setPerson(null)} />}
    </div>
  );
}

function Matrix({ data, onPerson }: { data: TrainingTracking; onPerson: (p: TrainingPerson) => void }) {
  const { t } = useTranslation();
  const people = data.people.filter((p) => p.items.length > 0);
  const short = (iso: string | null) => (iso ? formatWith(new Date(iso), { day: 'numeric', month: 'short' }) : '');
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-surface">
      <table className="w-full min-w-max border-collapse text-sm">
        <thead>
          <tr className="border-b border-line text-left">
            <th scope="col" className="sticky left-0 z-10 bg-surface px-3 py-2 font-medium">{t('trainings.tracking.person')}</th>
            {data.trainings.map((tr) => (
              <th key={tr.id} scope="col" className="max-w-40 px-3 py-2 align-bottom font-medium">
                <Link to={`/formations/${tr.id}/equipe`} className="line-clamp-2 hover:underline">{tr.title}</Link>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {people.map(({ person, items }) => (
            <tr key={person.id} className="border-b border-line last:border-0">
              <th scope="row" className="sticky left-0 z-10 bg-surface px-3 py-2 text-left font-normal">
                <button type="button" onClick={() => onPerson(person)} className="font-medium text-primary hover:underline">{fullName(person)}</button>
                <span className="block text-xs text-muted">{t(`common.roles.${person.role}`)}</span>
              </th>
              {data.trainings.map((tr) => {
                const item = items.find((i) => i.trainingId === tr.id);
                if (!item) return <td key={tr.id} className="px-3 py-2 text-center text-muted">{t('trainings.tracking.notAssigned')}</td>;
                const date = item.status === 'done' ? (item.expiresAt ?? item.completedAt)
                  : item.status === 'expiring' || item.status === 'expired' ? item.expiresAt : item.dueAt;
                return (
                  <td key={tr.id} className="px-2 py-1.5">
                    <span className={cx('inline-flex flex-col rounded-md px-2 py-1 text-xs font-medium', CELL[item.status])}>
                      {t(`trainings.status.${item.status}`)}
                      {date && <span className="font-normal">{short(date)}</span>}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PersonDialog({ person, onClose }: { person: TrainingPerson; onClose: () => void }) {
  const { t } = useTranslation();
  const query = usePersonTrainings(person.id);
  const [error, setError] = useState<unknown>(null);
  return (
    <Dialog open onClose={onClose} title={t('trainings.tracking.personTitle', { name: fullName(person) })}>
      {query.isPending && <Loading />}
      <ErrorMessage error={query.error ?? error} />
      {query.data?.trainings.length === 0 && <p className="text-sm text-muted">{t('trainings.tracking.personEmpty')}</p>}
      <ul className="flex flex-col divide-y divide-line">
        {query.data?.trainings.map((tr) => (
          <li key={tr.id} className="flex flex-wrap items-center gap-2 py-3">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Link to={`/formations/${tr.id}/equipe`} className="font-medium hover:underline">{tr.title}</Link>
                <StatusBadge status={tr.state.status} />
              </div>
              <DueLine state={tr.state} />
              {tr.state.completion?.score !== null && tr.state.completion?.score !== undefined && (
                <p className="text-xs text-muted">{t('trainings.team.score', { score: tr.state.completion.score })} · {longDate(tr.state.completion.completedAt)}</p>
              )}
            </div>
            {tr.state.completion && (
              <Button className="min-h-10 text-xs" onClick={() => { setError(null); downloadCertificate(tr.state.completion!.id, tr.title).catch(setError); }}>
                {t('trainings.team.certificate')}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
