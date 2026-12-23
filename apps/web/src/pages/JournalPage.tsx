// Journal de bord : toutes les notes, filtres dans l'adresse (partageables, conservés au retour).
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useAccess } from '../lib/access';
import { useNavigate, useSearchParams } from 'react-router';
import { useCategories, useCreateNote, useNotes, useResidents, type NoteFilters } from '../api/hooks';
import { NoteCard } from '../components/NoteCard';
import { NoteForm } from '../components/NoteForm';
import { Button, Chip, Dialog, EmptyState, ErrorMessage, Loading, PageHeader, SearchField } from '../components/ui';
import type { Note } from '../api/types';
import { formatDayHeading, fullName, toDateParam } from '../lib/format';

// Notes déjà triées de la plus récente à la plus ancienne : une section par jour
function byDay(notes: Note[]) {
  const days: { key: string; title: string; notes: Note[] }[] = [];
  for (const note of notes) {
    const date = new Date(note.occurredAt);
    const key = toDateParam(date);
    const last = days.at(-1);
    if (last?.key === key) last.notes.push(note);
    else days.push({ key, title: formatDayHeading(date), notes: [note] });
  }
  return days;
}

// Liste déroulante sans titre au-dessus : son premier choix dit ce qu'elle filtre
function Filter({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string | null) => void; children: ReactNode }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value || null)}
      className="min-h-10 min-w-0 cursor-pointer rounded-full border border-muted/45 bg-surface px-4 text-base text-ink hover:border-ink/60 sm:max-w-56 sm:text-sm">
      {children}
    </select>
  );
}

export function JournalPage() {
  const { t } = useTranslation();
  const { can } = useAccess();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState(params.get('q') ?? '');
  const navigate = useNavigate();
  const createNote = useCreateNote();
  const categories = useCategories();
  const residents = useResidents('all');

  const filters: NoteFilters = {
    q: params.get('q') ?? undefined,
    residentId: params.get('residentId') ?? undefined,
    categoryId: params.get('categoryId') ?? undefined,
    priority: params.get('priority') === 'true' ? true : undefined,
    unread: params.get('unread') === 'true' ? true : undefined,
    status: (params.get('status') as NoteFilters['status']) ?? undefined,
  };
  const notes = useNotes(filters);

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };

  // Recherche lancée d'ailleurs (barre du haut, avis) : le champ suit l'adresse
  const q = params.get('q') ?? '';
  const [appliedQ, setAppliedQ] = useState(q);
  if (q !== appliedQ) {
    setAppliedQ(q);
    if (q !== search.trim()) setSearch(q);
  }

  // Recherche : appliquée 300 ms après la dernière frappe
  useEffect(() => {
    const timer = setTimeout(() => {
      if ((params.get('q') ?? '') !== search.trim()) setParam('q', search.trim() || null);
    }, 300);
    return () => clearTimeout(timer);
  });

  const items = notes.data?.pages.flatMap((p) => p.items) ?? [];
  const filtered = [...params.keys()].length > 0;

  return (
    <>
      <PageHeader
        title={t('journal.journal.title')}
        actions={can('journal', 'full') && <Button data-tour="journal-new" variant="primary" onClick={() => setCreating(true)}>{t('journal.journal.newNote')}</Button>}
      />

      <div className="mb-8 flex flex-col gap-3">
        <SearchField value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder={t('journal.journal.search')} aria-label={t('journal.journal.searchLabel')} />
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <Filter label={t('journal.journal.resident')} value={filters.residentId ?? ''} onChange={(v) => setParam('residentId', v)}>
            <option value="">{t('journal.journal.anyResident')}</option>
            {residents.data?.map((r) => (
              <option key={r.id} value={r.id}>{fullName(r)}{r.status === 'parti' ? t('journal.journal.left') : ''}</option>
            ))}
          </Filter>
          <Filter label={t('journal.journal.category')} value={filters.categoryId ?? ''} onChange={(v) => setParam('categoryId', v)}>
            <option value="">{t('journal.journal.anyCategory')}</option>
            {categories.data?.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </Filter>
          <Filter label={t('journal.journal.status')} value={filters.status ?? 'active'} onChange={(v) => setParam('status', v === 'active' ? null : v)}>
            <option value="active">{t('journal.journal.activeNotes')}</option>
            <option value="annulee">{t('journal.journal.cancelledNotes')}</option>
            <option value="all">{t('journal.journal.allNotes')}</option>
          </Filter>
          <div className="col-span-2 flex flex-wrap items-center gap-2">
            <Chip active={!!filters.priority} onClick={() => setParam('priority', filters.priority ? null : 'true')}>{t('journal.journal.priority')}</Chip>
            <Chip active={!!filters.unread} onClick={() => setParam('unread', filters.unread ? null : 'true')}>{t('journal.journal.unread')}</Chip>
            {filtered && (
              <Button variant="ghost" className="min-h-10 px-3" onClick={() => { setSearch(''); setParams({}, { replace: true }); }}>
                {t('journal.journal.clear')}
              </Button>
            )}
          </div>
        </div>
      </div>

      {notes.isPending ? <Loading /> : notes.isError ? <ErrorMessage error={notes.error} /> : items.length === 0 ? (
        <EmptyState>{filtered ? t('journal.journal.noMatch') : t('journal.journal.empty')}</EmptyState>
      ) : (
        <div className="enter flex flex-col gap-7">
          {byDay(items).map((day) => (
            <section key={day.key} aria-label={day.title}>
              <h2 className="mb-3 pl-1 text-xl font-bold tracking-tight first-letter:uppercase">{day.title}</h2>
              <div>{day.notes.map((note) => <NoteCard key={note.id} note={note} showDay={false} />)}</div>
            </section>
          ))}
          {notes.hasNextPage && (
            <Button className="self-center" busy={notes.isFetchingNextPage} onClick={() => notes.fetchNextPage()}>
              {t('journal.journal.more')}
            </Button>
          )}
        </div>
      )}

      <Dialog open={creating} onClose={() => setCreating(false)} title={t('journal.form.newNote')}>
        <NoteForm
          defaultResidentId={filters.residentId}
          submitLabel={t('journal.form.saveNote')}
          onCancel={() => setCreating(false)}
          onSubmit={async (input) => {
            const note = await createNote.mutateAsync(input);
            setCreating(false);
            navigate(`/notes/${note.id}`);
          }}
        />
      </Dialog>
    </>
  );
}
