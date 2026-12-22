import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAccess } from '../lib/access';
import { Link, useNavigate } from 'react-router';
import { useResidents, useSaveResident } from '../api/hooks';
import { isSupervisor, useUser } from '../auth/session';
import { ResidentForm } from '../components/ResidentForm';
import { NavIcon } from '../components/NavIcon';
import { DoorPlate } from '../components/DoorPlate';
import { Button, Chip, Dialog, EmptyState, ErrorMessage, Loading, PageHeader, SearchField, Segmented } from '../components/ui';
import { fullName } from '../lib/format';

export function ResidentsPage() {
  const { t } = useTranslation();
  const { can } = useAccess();
  const user = useUser();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'actif' | 'parti'>('actif');
  const [creating, setCreating] = useState(false);
  const residents = useResidents(status, q.trim());
  const [sort, setSort] = useState<'name' | 'room'>('name');   // par chambre : l'ordre de la tournée
  const list = sort === 'name' ? residents.data ?? []
    : [...residents.data ?? []].sort((a, b) => (a.room ?? '\uffff').localeCompare(b.room ?? '\uffff', undefined, { numeric: true }));
  const save = useSaveResident();

  return (
    <>
      <PageHeader
        title={t('residents.list.title')}
        actions={isSupervisor(user.role) && can('residents', 'full') && <Button data-tour="residents-add" variant="primary" onClick={() => setCreating(true)}>{t('residents.list.add')}</Button>}
      />
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <SearchField className="w-full sm:max-w-xs" value={q} onChange={(e) => setQ(e.target.value)}
          placeholder={t('residents.list.search')} aria-label={t('residents.list.searchLabel')} />
        <div className="flex flex-wrap gap-3">
          <Segmented label={t('residents.list.statusLabel')}>
            <Chip active={status === 'actif'} onClick={() => setStatus('actif')}>{t('residents.list.present')}</Chip>
            <Chip active={status === 'parti'} onClick={() => setStatus('parti')}>{t('residents.list.left')}</Chip>
          </Segmented>
          <Segmented label={t('residents.list.sortLabel')}>
            <Chip active={sort === 'name'} onClick={() => setSort('name')}>{t('residents.list.byName')}</Chip>
            <Chip active={sort === 'room'} onClick={() => setSort('room')}>{t('residents.list.byRoom')}</Chip>
          </Segmented>
        </div>
      </div>

      {residents.isPending ? <Loading /> : residents.isError ? <ErrorMessage error={residents.error} /> :
        list.length === 0 ? <EmptyState>{t('residents.list.empty')}</EmptyState> : (
          <ul className="enter grid gap-3 sm:grid-cols-2 sm:gap-4 2xl:grid-cols-3">
            {list.map((r) => (
              <li key={r.id}>
                <Link to={`/residents/${r.id}`} className="card card-lift group flex h-full min-h-24 items-center gap-4 p-4">
                  <DoorPlate room={r.room} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-lg leading-snug font-semibold group-hover:underline group-hover:underline-offset-4">{fullName(r)}</span>
                    {r.specialInstructions && <span className="mt-0.5 line-clamp-2 text-sm text-priority">{r.specialInstructions}</span>}
                  </span>
                  <NavIcon name="coin" className="size-5 shrink-0 text-muted transition-transform duration-300 group-hover:rotate-45 group-hover:text-primary" />
                </Link>
              </li>
            ))}
          </ul>
        )}

      <Dialog open={creating} onClose={() => setCreating(false)} title={t('residents.list.addTitle')}>
        <ResidentForm
          onCancel={() => setCreating(false)}
          onSubmit={async (input) => {
            const created = await save.mutateAsync(input);
            setCreating(false);
            navigate(`/residents/${created.id}`);
          }}
        />
      </Dialog>
    </>
  );
}
