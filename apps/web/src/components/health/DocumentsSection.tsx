// Documents joints au dossier d'un résident (fiche) : infirmière et responsable.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { downloadDocument, useArchiveDocument, useDocuments, useUploadDocument } from '../../api/hooks';
import type { DocumentCategory, ResidentDocument } from '../../api/types';
import { useAccess } from '../../lib/access';
import { cx } from '../../lib/cx';
import { formatDate, formatWhen, fullName } from '../../lib/format';
import { Button, Checkbox, Dialog, EmptyState, ErrorMessage, Loading, SelectField, TextField } from '../ui';
import { formatSize } from '../../lib/health';
import { ReasonForm } from './common';

const CATEGORIES: DocumentCategory[] = ['prescription', 'result', 'letter', 'consent', 'care_level', 'other'];
// Limite par défaut de l'API (DOCUMENT_MAX_MB) : vérifiée ici pour un message
// immédiat ; l'API reste seule juge
const MAX_MB = 10;
const TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

export function DocumentsSection({ residentId, active }: { residentId: string; active: boolean }) {
  const { t } = useTranslation();
  const { can, allowed } = useAccess();
  const [showArchived, setShowArchived] = useState(false);
  const docs = useDocuments(residentId, showArchived ? 'all' : 'false', allowed('documents'));
  const [dialog, setDialog] = useState<{ kind: 'add' } | { kind: 'archive'; doc: ResidentDocument } | null>(null);
  const close = () => setDialog(null);
  const manage = can('documents', 'full');

  return (
    <section className="mt-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{t('health.documents.title')}</h2>
        {manage && active && <Button className="min-h-9" onClick={() => setDialog({ kind: 'add' })}>{t('health.documents.add')}</Button>}
      </div>
      {docs.isPending ? <Loading /> : docs.isError ? <ErrorMessage error={docs.error} /> : !docs.data.length
        ? <EmptyState>{t('health.documents.none')}</EmptyState> : (
          <ul className="flex flex-col gap-2">
            {docs.data.map((d) => <DocumentItem key={d.id} doc={d} manage={manage} onArchive={() => setDialog({ kind: 'archive', doc: d })} />)}
          </ul>
        )}
      <div className="mt-2">
        <Checkbox label={t('health.documents.showArchived')} checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
      </div>
      <Dialog open={dialog?.kind === 'add'} onClose={close} title={t('health.documents.addTitle')}>
        <UploadForm residentId={residentId} onDone={close} />
      </Dialog>
      <Dialog open={dialog?.kind === 'archive'} onClose={close}
        title={dialog?.kind === 'archive' ? t('health.documents.archiveTitle', { title: dialog.doc.title }) : ''}>
        {dialog?.kind === 'archive' && <ArchiveForm doc={dialog.doc} onDone={close} />}
      </Dialog>
    </section>
  );
}

function DocumentItem({ doc: d, manage, onArchive }: { doc: ResidentDocument; manage: boolean; onArchive: () => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const archived = Boolean(d.archivedAt);
  async function download() {
    setError(null);
    setBusy(true);
    try {
      await downloadDocument(d);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className={cx('rounded-xl border border-line bg-surface p-4', archived && 'opacity-70')}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className={cx('font-semibold', archived && 'line-through')}>{d.title}</p>
          <p className="mt-1 text-xs text-muted">
            {t('health.documents.meta', {
              category: t(`health.documents.categories.${d.category}`), size: formatSize(d.sizeBytes),
              when: formatWhen(d.uploadedAt), name: fullName(d.uploadedBy),
            })}
            {d.documentDate && ` · ${t('health.documents.dated', { date: formatDate(d.documentDate) })}`}
          </p>
          {archived && d.archivedAt && (
            <p className="mt-1 text-sm text-muted">{t('health.documents.archived', { date: formatDate(d.archivedAt.slice(0, 10)), reason: d.archiveReason })}</p>
          )}
          <ErrorMessage error={error} />
        </div>
        <div className="flex gap-2 sm:shrink-0">
          <Button className="min-h-9" busy={busy} onClick={download}>{t('health.documents.download')}</Button>
          {manage && !archived && <Button variant="ghost" className="min-h-9" onClick={onArchive}>{t('health.documents.archive')}</Button>}
        </div>
      </div>
    </li>
  );
}

function UploadForm({ residentId, onDone }: { residentId: string; onDone: () => void }) {
  const { t } = useTranslation();
  const upload = useUploadDocument(residentId);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<DocumentCategory>('prescription');
  const [documentDate, setDocumentDate] = useState('');
  const problem = !file ? null
    : !TYPES.includes(file.type) ? t('health.documents.wrongType')
      : file.size > MAX_MB * 1024 * 1024 ? t('health.documents.tooBig', { max: MAX_MB }) : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file || problem) return;
    await upload.mutateAsync({ file, title: title.trim(), category, documentDate: documentDate || undefined });
    onDone();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <TextField label={t('health.documents.fields.file', { max: MAX_MB })} type="file" required accept={TYPES.join(',')}
        onChange={(e) => {
          const chosen = e.target.files?.[0] ?? null;
          setFile(chosen);
          if (chosen && !title) setTitle(chosen.name.replace(/\.[^.]+$/, ''));
        }} />
      {problem && <p className="text-sm text-danger" role="alert">{problem}</p>}
      <TextField label={t('health.documents.fields.title')} required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label={t('health.documents.fields.category')} value={category} onChange={(e) => setCategory(e.target.value as DocumentCategory)}>
          {CATEGORIES.map((c) => <option key={c} value={c}>{t(`health.documents.categories.${c}`)}</option>)}
        </SelectField>
        <TextField label={t('health.documents.fields.documentDate')} type="date" value={documentDate} onChange={(e) => setDocumentDate(e.target.value)} />
      </div>
      <ErrorMessage error={upload.error} />
      <div className="flex justify-end gap-2">
        <Button onClick={onDone}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" busy={upload.isPending} disabled={!file || Boolean(problem) || !title.trim()}>
          {t('health.documents.add')}
        </Button>
      </div>
    </form>
  );
}

function ArchiveForm({ doc, onDone }: { doc: ResidentDocument; onDone: () => void }) {
  const { t } = useTranslation();
  const archive = useArchiveDocument();
  return (
    <ReasonForm explain={t('health.documents.archiveExplain')} label={t('health.documents.archiveReason')}
      submitLabel={t('health.documents.confirmArchive')} busy={archive.isPending} error={archive.error} onCancel={onDone}
      onSubmit={async (reason) => { await archive.mutateAsync({ id: doc.id, reason }); onDone(); }} />
  );
}
