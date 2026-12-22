// Éditeur d'une formation : informations, contenu (envoi de fichiers avec
// progression, ordre, renommer, retirer, aperçu), questionnaire, publication.
// Le même pour la résidence (responsable) et le catalogue de la plateforme.
import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import {
  trainingFileUrl, uploadTrainingFile, useTrainingEdit, useTrainingMutations, type TrainingScope,
} from '../../api/trainings';
import type { TrainingCategory, TrainingEdit, TrainingFile, TrainingQuestionInput } from '../../api/types';
import { cx } from '../../lib/cx';
import { formatWhen, fullName } from '../../lib/format';
import { ACCEPT, formatSize, mimeFor, TRAINING_CATEGORIES } from '../../lib/trainings';
import { Badge, Button, Card, Dialog, ErrorMessage, Loading, SelectField, TextArea, TextField } from '../ui';
import { NavIcon } from '../NavIcon';
import { KindIcon } from './common';

// Taille maximale d'un fichier : TRAINING_FILE_MAX_MB de l'API (300 Mo par
// défaut). L'API refuse de toute façon un fichier plus gros (413).
const MAX_MB = 300;

export function TrainingEditor({ scope, id }: { scope: TrainingScope; id: string }) {
  const { t } = useTranslation();
  const query = useTrainingEdit(scope, id);
  const m = useTrainingMutations(scope, id);
  const [confirmArchive, setConfirmArchive] = useState(false);
  if (query.isPending) return <Loading />;
  const training = query.data;
  if (!training) return <ErrorMessage error={query.error} />;
  const platform = scope === 'platform';
  const hint = training.status === 'draft' ? (platform ? 'platformDraftHint' : 'draftHint')
    : training.status === 'archived' ? 'archivedHint' : (platform ? 'platformPublishedHint' : 'publishedHint');

  return (
    <div>
      <Link to={platform ? '/plateforme/formations' : '/formations/catalogue'} className="mb-3 inline-block text-sm text-primary hover:underline">
        {platform ? t('trainings.editor.backPlatform') : t('trainings.editor.back')}
      </Link>
      <div className="mb-2 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">{training.title}</h1>
            <Badge tone={training.status === 'published' ? 'positive' : training.status === 'draft' ? 'priority' : 'neutral'}>
              {t(`trainings.trainingStatus.${training.status}`)}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-muted">
            {t(`trainings.editor.${hint}`)}
            {' · '}{t('trainings.editor.updated', { name: fullName(training.updatedBy), when: formatWhen(training.updatedAt) })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!platform && (
            <Link to={`/formations/${id}`} className="inline-flex min-h-10 items-center rounded-full border border-muted/45 bg-surface px-4 text-sm font-semibold hover:border-primary hover:bg-info-soft">
              {t('trainings.editor.preview')}
            </Link>
          )}
          {!platform && training.status === 'published' && (
            <Link to={`/formations/${id}/equipe`} className="inline-flex min-h-10 items-center rounded-full border border-muted/45 bg-surface px-4 text-sm font-semibold hover:border-primary hover:bg-info-soft">
              {t('trainings.editor.team')}
            </Link>
          )}
          {training.status !== 'published' && (
            <Button variant="primary" busy={m.publish.isPending} onClick={() => m.publish.mutate()}>
              {training.status === 'archived' ? t('trainings.editor.republish') : t('trainings.editor.publish')}
            </Button>
          )}
          {training.status === 'published' && (
            <Button onClick={() => setConfirmArchive(true)}>{t('trainings.editor.archive')}</Button>
          )}
        </div>
      </div>
      <ErrorMessage error={m.publish.error ?? m.archive.error} />

      <div className="mt-6 flex flex-col gap-6">
        <Details scope={scope} training={training} />
        <Files scope={scope} training={training} />
        <Questions scope={scope} training={training} />
      </div>

      <Dialog open={confirmArchive} onClose={() => setConfirmArchive(false)} title={t('trainings.editor.archive')}>
        <p className="mb-4 text-sm">{t('trainings.editor.archiveConfirm')}</p>
        <div className="flex justify-end gap-2">
          <Button onClick={() => setConfirmArchive(false)}>{t('common.cancel')}</Button>
          <Button variant="primary" busy={m.archive.isPending}
            onClick={() => m.archive.mutate(undefined, { onSuccess: () => setConfirmArchive(false) })}>
            {t('trainings.editor.archive')}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

// --- Informations ------------------------------------------------------
function Details({ scope, training }: { scope: TrainingScope; training: TrainingEdit }) {
  const { t } = useTranslation();
  const { update } = useTrainingMutations(scope, training.id);
  const [v, setV] = useState({
    title: training.title, description: training.description, category: training.category,
    validityMonths: training.validityMonths?.toString() ?? '', passingScore: String(training.passingScore),
    estimatedMinutes: training.estimatedMinutes?.toString() ?? '',
  });
  const set = (key: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [key]: e.target.value }));
  const num = (s: string) => (s.trim() === '' ? null : Number(s));
  return (
    <Card className="p-4">
      <h2 className="mb-3 text-xl font-bold">{t('trainings.editor.details')}</h2>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          update.mutate({
            title: v.title, description: v.description, category: v.category as TrainingCategory,
            validityMonths: num(v.validityMonths), passingScore: Number(v.passingScore), estimatedMinutes: num(v.estimatedMinutes),
          });
        }}
      >
        <TextField label={t('trainings.editor.titleField')} required maxLength={200} value={v.title} onChange={set('title')} />
        <TextArea label={t('trainings.editor.description')} hint={t('trainings.editor.descriptionHint')} rows={3} maxLength={5000}
          value={v.description} onChange={set('description')} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <SelectField label={t('trainings.editor.category')} value={v.category} onChange={set('category')}>
            {TRAINING_CATEGORIES.map((c) => <option key={c} value={c}>{t(`trainings.categories.${c}`)}</option>)}
          </SelectField>
          <TextField label={t('trainings.editor.validity')} hint={t('trainings.editor.validityHint')} type="number" min={1} max={120}
            value={v.validityMonths} onChange={set('validityMonths')} />
          <TextField label={t('trainings.editor.passingScore')} hint={t('trainings.editor.passingScoreHint')} type="number" min={1} max={100} required
            value={v.passingScore} onChange={set('passingScore')} />
          <TextField label={t('trainings.editor.estimated')} type="number" min={1} max={1440}
            value={v.estimatedMinutes} onChange={set('estimatedMinutes')} />
        </div>
        <ErrorMessage error={update.error} />
        <div className="flex items-center gap-3">
          <Button type="submit" variant="primary" busy={update.isPending}>{t('trainings.editor.save')}</Button>
          {update.isSuccess && <span role="status" className="text-sm text-positive">{t('trainings.editor.saved')}</span>}
        </div>
      </form>
    </Card>
  );
}

// --- Contenu -----------------------------------------------------------
interface Upload { key: string; name: string; size: number; progress: number; error: string | null; checking: boolean; abort: AbortController }

function Files({ scope, training }: { scope: TrainingScope; training: TrainingEdit }) {
  const { t, i18n } = useTranslation();
  const m = useTrainingMutations(scope, training.id);
  const maxMb = MAX_MB;
  const edit = useTrainingEdit(scope, training.id);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [dragging, setDragging] = useState(false);
  const [renaming, setRenaming] = useState<TrainingFile | null>(null);
  const [removing, setRemoving] = useState<TrainingFile | null>(null);
  const [previewError, setPreviewError] = useState<unknown>(null);
  const input = useRef<HTMLInputElement>(null);
  const patch = (key: string, change: Partial<Upload>) => setUploads((list) => list.map((u) => (u.key === key ? { ...u, ...change } : u)));

  // Plusieurs fichiers : un à la fois (réseau des résidences souvent modeste)
  const queue = useRef(Promise.resolve());
  const add = (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      const key = `${file.name}-${file.size}-${Math.random()}`;
      const mime = mimeFor(file.name);
      const error = !mime ? t('trainings.files.typeRefused') : file.size > maxMb * 1024 * 1024 ? t('trainings.files.tooLarge', { max: maxMb }) : null;
      const abort = new AbortController();
      setUploads((list) => [...list, { key, name: file.name, size: file.size, progress: 0, error, checking: false, abort }]);
      if (error || !mime) continue;
      queue.current = queue.current.then(async () => {
        if (abort.signal.aborted) return;
        try {
          await uploadTrainingFile(scope, training.id, file, mime, (p) => patch(key, { progress: p, checking: p >= 1 }), abort.signal);
          setUploads((list) => list.filter((u) => u.key !== key));
          await edit.refetch();
        } catch (e) {
          patch(key, { error: e instanceof Error ? e.message : String(e), checking: false });
        }
      });
    }
  };

  const move = (index: number, delta: number) => {
    const ids = training.files.map((f) => f.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + delta, 0, moved!);
    m.order.mutate(ids);
  };
  const open = async (file: TrainingFile) => {
    setPreviewError(null);
    const tab = window.open('', '_blank');
    try {
      const { url } = await trainingFileUrl(scope, file.id);
      if (tab) tab.location.replace(url); else window.location.assign(url);
    } catch (e) {
      tab?.close();
      setPreviewError(e);
    }
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length) add(e.dataTransfer.files);
  };

  return (
    <Card className="p-4">
      <h2 className="text-xl font-bold">{t('trainings.files.title')}</h2>
      <p className="mb-3 text-sm text-muted">{t('trainings.files.hint', { max: maxMb })}</p>
      {training.files.length === 0 && <p className="mb-3 text-sm text-muted">{t('trainings.files.empty')}</p>}
      <ol className="mb-3 flex flex-col divide-y divide-line rounded-lg border border-line empty:hidden">
        {training.files.map((f, i) => (
          <li key={f.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
            <span className="w-5 text-xs text-muted">{i + 1}.</span>
            <KindIcon kind={f.kind} className="text-muted" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{f.title}</p>
              <p className="truncate text-xs text-muted">{f.fileName} · {formatSize(f.sizeBytes, i18n.language)}</p>
            </div>
            <div className="flex flex-wrap gap-1">
              <IconButton label={t('trainings.files.up')} disabled={i === 0 || m.order.isPending} onClick={() => move(i, -1)}>↑</IconButton>
              <IconButton label={t('trainings.files.down')} disabled={i === training.files.length - 1 || m.order.isPending} onClick={() => move(i, 1)}>↓</IconButton>
              <Button className="min-h-10 px-2 text-xs" onClick={() => void open(f)}>{t('trainings.files.open')}</Button>
              <Button className="min-h-10 px-2 text-xs" onClick={() => setRenaming(f)}>{t('trainings.files.rename')}</Button>
              <Button className="min-h-10 px-2 text-xs" onClick={() => setRemoving(f)}>{t('trainings.files.remove')}</Button>
            </div>
          </li>
        ))}
      </ol>
      <ErrorMessage error={previewError ?? m.order.error} />

      {uploads.length > 0 && (
        <ul className="mb-3 flex flex-col gap-2">
          {uploads.map((u) => (
            <li key={u.key} className={cx('rounded-lg border px-3 py-2 text-sm', u.error ? 'border-danger bg-danger-soft' : 'border-line')}>
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">{u.name} · {formatSize(u.size, i18n.language)}</span>
                {u.error
                  ? <Button className="min-h-8 px-2 text-xs" onClick={() => setUploads((l) => l.filter((x) => x.key !== u.key))}>{t('trainings.files.dismiss')}</Button>
                  : !u.checking && <Button className="min-h-8 px-2 text-xs" onClick={() => { u.abort.abort(); setUploads((l) => l.filter((x) => x.key !== u.key)); }}>{t('trainings.files.cancel')}</Button>}
              </div>
              {u.error
                ? <p role="alert" className="mt-1 text-danger">{u.error}</p>
                : (
                  <div className="mt-2 flex items-center gap-2">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-label={u.name}
                      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(u.progress * 100)}>
                      <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${u.progress * 100}%` }} />
                    </div>
                    <span className="w-24 text-right text-xs text-muted">
                      {u.checking ? t('trainings.files.checking') : u.progress > 0 ? `${Math.round(u.progress * 100)} %` : t('trainings.files.uploading')}
                    </span>
                  </div>
                )}
            </li>
          ))}
        </ul>
      )}

      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cx('flex flex-wrap items-center gap-3 rounded-lg border-2 border-dashed px-4 py-4', dragging ? 'border-primary bg-info-soft' : 'border-line')}
      >
        <input ref={input} type="file" multiple accept={ACCEPT} className="sr-only" aria-label={t('trainings.files.add')}
          onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = ''; }} />
        <Button variant="primary" onClick={() => input.current?.click()}>{t('trainings.files.add')}</Button>
        <span className="text-sm text-muted">{t('trainings.files.drop')}</span>
      </div>

      {renaming && <RenameDialog scope={scope} trainingId={training.id} file={renaming} onClose={() => setRenaming(null)} />}
      <Dialog open={removing !== null} onClose={() => setRemoving(null)} title={t('trainings.files.remove')}>
        <p className="mb-4 text-sm">{t('trainings.files.removeConfirm', { title: removing?.title ?? '' })}</p>
        <ErrorMessage error={m.removeFile.error} />
        <div className="flex justify-end gap-2">
          <Button onClick={() => setRemoving(null)}>{t('common.cancel')}</Button>
          <Button variant="primary" busy={m.removeFile.isPending}
            onClick={() => removing && m.removeFile.mutate(removing.id, { onSuccess: () => setRemoving(null) })}>
            {t('trainings.files.remove')}
          </Button>
        </div>
      </Dialog>
    </Card>
  );
}

function IconButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick}
      className="flex h-9 w-9 items-center justify-center rounded-lg border border-line text-sm hover:bg-sunken disabled:opacity-40">
      {children}
    </button>
  );
}

function RenameDialog({ scope, trainingId, file, onClose }: { scope: TrainingScope; trainingId: string; file: TrainingFile; onClose: () => void }) {
  const { t } = useTranslation();
  const { renameFile } = useTrainingMutations(scope, trainingId);
  const [title, setTitle] = useState(file.title);
  return (
    <Dialog open onClose={onClose} title={t('trainings.files.renameTitle')}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); renameFile.mutate({ fileId: file.id, title }, { onSuccess: onClose }); }}>
        <TextField label={t('trainings.editor.titleField')} required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        <ErrorMessage error={renameFile.error} />
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={renameFile.isPending} disabled={!title.trim()}>{t('trainings.editor.save')}</Button>
        </div>
      </form>
    </Dialog>
  );
}

// --- Questionnaire -----------------------------------------------------
function Questions({ scope, training }: { scope: TrainingScope; training: TrainingEdit }) {
  const { t } = useTranslation();
  const { questions: save } = useTrainingMutations(scope, training.id);
  const initial = (): TrainingQuestionInput[] => training.questions.map((q) => ({
    prompt: q.prompt, options: [...q.options], correctOption: q.correctOption ?? 0, explanation: q.explanation ?? '',
  }));
  const [list, setList] = useState<TrainingQuestionInput[]>(initial);
  const [dirty, setDirty] = useState(false);
  const change = (fn: (l: TrainingQuestionInput[]) => TrainingQuestionInput[]) => { setList(fn); setDirty(true); };
  const edit = (qi: number, patch: Partial<TrainingQuestionInput>) => change((l) => l.map((q, i) => (i === qi ? { ...q, ...patch } : q)));

  return (
    <Card className="p-4">
      <h2 className="text-xl font-bold">{t('trainings.questions.title')}</h2>
      <p className="mb-3 text-sm text-muted">{t('trainings.questions.hint')}</p>
      {list.length === 0 && <p className="mb-3 text-sm text-muted">{t('trainings.questions.empty')}</p>}
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => { e.preventDefault(); save.mutate(list, { onSuccess: () => setDirty(false) }); }}
      >
        {list.map((q, qi) => (
          <fieldset key={qi} className="rounded-lg border border-line p-3">
            <legend className="sr-only">{t('trainings.questions.prompt', { n: qi + 1 })}</legend>
            <TextArea label={t('trainings.questions.prompt', { n: qi + 1 })} rows={2} required maxLength={1000}
              value={q.prompt} onChange={(e) => edit(qi, { prompt: e.target.value })} />
            <div className="mt-3 flex flex-col gap-2">
              {q.options.map((o, oi) => (
                <div key={oi} className="flex items-center gap-2">
                  <label className="flex items-center gap-1 text-xs text-muted" title={t('trainings.questions.correct')}>
                    <input type="radio" name={`correct-${qi}`} checked={q.correctOption === oi} onChange={() => edit(qi, { correctOption: oi })}
                      aria-label={`${t('trainings.questions.correct')} : ${t('trainings.questions.option', { n: oi + 1 })}`} className="h-4 w-4 accent-primary" />
                  </label>
                  <input
                    value={o} required maxLength={300} aria-label={t('trainings.questions.option', { n: oi + 1 })}
                    placeholder={t('trainings.questions.option', { n: oi + 1 })}
                    onChange={(e) => edit(qi, { options: q.options.map((x, i) => (i === oi ? e.target.value : x)) })}
                    className={cx('min-h-10 flex-1 rounded-lg border bg-surface px-3 text-sm', q.correctOption === oi ? 'border-positive' : 'border-muted/45')}
                  />
                  {q.options.length > 2 && (
                    <IconButton label={t('trainings.questions.removeOption')} disabled={false}
                      onClick={() => edit(qi, {
                        options: q.options.filter((_, i) => i !== oi),
                        correctOption: q.correctOption === oi ? 0 : q.correctOption > oi ? q.correctOption - 1 : q.correctOption,
                      })}><NavIcon name="fermer" className="size-4" /></IconButton>
                  )}
                </div>
              ))}
              <p className="text-xs text-muted">{t('trainings.questions.correct')} : {t('trainings.questions.option', { n: q.correctOption + 1 })}</p>
            </div>
            <div className="mt-3 grid gap-2">
              <TextField label={t('trainings.questions.explanation')} maxLength={1000} value={q.explanation ?? ''}
                onChange={(e) => edit(qi, { explanation: e.target.value })} />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {q.options.length < 6 && (
                <Button className="min-h-10 text-xs" onClick={() => edit(qi, { options: [...q.options, ''] })}>{t('trainings.questions.addOption')}</Button>
              )}
              <Button className="min-h-10 text-xs" onClick={() => change((l) => l.filter((_, i) => i !== qi))}>{t('trainings.questions.remove')}</Button>
            </div>
          </fieldset>
        ))}
        <div className="flex flex-wrap items-center gap-3">
          {list.length < 50 && (
            <Button onClick={() => change((l) => [...l, { prompt: '', options: ['', ''], correctOption: 0, explanation: '' }])}>
              {t('trainings.questions.add')}
            </Button>
          )}
          <Button type="submit" variant="primary" busy={save.isPending} disabled={!dirty}>{t('trainings.questions.save')}</Button>
          {dirty && <span className="text-sm text-priority">{t('trainings.questions.unsaved')}</span>}
          {!dirty && save.isSuccess && <span role="status" className="text-sm text-positive">{t('trainings.questions.saved')}</span>}
        </div>
        <ErrorMessage error={save.error} />
      </form>
    </Card>
  );
}
