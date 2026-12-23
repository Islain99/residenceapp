// Export complet de la résidence (responsable) : toutes les données dans un
// fichier ZIP chiffré, préparé par l'API en arrière-plan. Le mot de passe du
// fichier n'est montré qu'une fois ; il n'est enregistré nulle part.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  useCreateResidenceExport, useDeleteResidenceExport, useDownloadResidenceExport, useResidenceExports, type ResidenceExport,
} from '../api/residence-exports';
import { Badge, Button, Card, Checkbox, Dialog, EmptyState, ErrorMessage, Loading, PageHeader, Spinner, TextArea, TextField } from '../components/ui';
import { formatWhen, fullName } from '../lib/format';
import { formatSize } from '../lib/health';

const STATUS_TONE = { running: 'priority', ready: 'positive', failed: 'danger', expired: 'neutral', deleted: 'neutral' } as const;

export function ResidenceExportPage() {
  const { t } = useTranslation();
  const exports = useResidenceExports();
  const [password, setPassword] = useState<string | null>(null);
  const running = exports.data?.some((e) => e.status === 'running');

  return (
    <>
      <PageHeader title={t('exports.title')} subtitle={t('exports.subtitle')} />
      <Card className="mb-6 p-5 text-sm">
        <ul className="flex list-disc flex-col gap-1 pl-5 text-muted">
          <li>{t('exports.rule1')}</li>
          <li>{t('exports.rule2')}</li>
          <li>{t('exports.rule3')}</li>
          <li>{t('exports.rule4')}</li>
        </ul>
      </Card>

      {password && <ArchivePassword value={password} onDone={() => setPassword(null)} />}
      {exports.isPending ? <Loading /> : exports.isError ? <ErrorMessage error={exports.error} /> : (
        <>
          {!password && !running && <ExportForm onCreated={setPassword} />}
          <h2 className="mb-3 mt-8 text-xl font-bold">{t('exports.history')}</h2>
          {exports.data.length === 0 ? <EmptyState>{t('exports.noHistory')}</EmptyState> : (
            <ul className="card divide-y divide-line px-5 py-1">
              {exports.data.map((e) => <ExportRow key={e.id} item={e} />)}
            </ul>
          )}
        </>
      )}
    </>
  );
}

function ArchivePassword({ value, onDone }: { value: string; onDone: () => void }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <Card className="mb-6 bg-priority-soft! p-5">
      <h2 className="font-semibold">{t('exports.password.title')}</h2>
      <p className="mt-1 text-sm">{t('exports.password.explain')}</p>
      <p className="my-4 select-all break-all rounded-lg bg-surface px-4 py-3 font-mono text-lg font-semibold">{value}</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => navigator.clipboard.writeText(value).then(() => setCopied(true), () => setCopied(false))}>
          {t(copied ? 'exports.password.copied' : 'exports.password.copy')}
        </Button>
        <Button variant="primary" onClick={onDone}>{t('exports.password.done')}</Button>
      </div>
    </Card>
  );
}

function ExportForm({ onCreated }: { onCreated: (password: string) => void }) {
  const { t } = useTranslation();
  const create = useCreateResidenceExport();
  const [password, setPassword] = useState('');
  const [messaging, setMessaging] = useState(false);
  const [reason, setReason] = useState('');
  const [trainingFiles, setTrainingFiles] = useState(true);

  function submit(event: FormEvent) {
    event.preventDefault();
    create.mutate({
      password, includeMessaging: messaging, includeTrainingFiles: trainingFiles, ...(messaging ? { messagingReason: reason } : {}),
    }, { onSuccess: (result) => onCreated(result.archivePassword), onError: () => setPassword('') });
  }

  return (
    <Card className="p-5">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <h2 className="font-semibold">{t('exports.form.title')}</h2>
        <Checkbox label={t('exports.form.trainingFiles')} checked={trainingFiles} onChange={(e) => setTrainingFiles(e.target.checked)} />
        <Checkbox label={t('exports.form.messaging')} checked={messaging} onChange={(e) => setMessaging(e.target.checked)} />
        {messaging && (
          <TextArea label={t('exports.form.reason')} hint={t('exports.form.reasonHint')} rows={2} maxLength={500} required
            value={reason} onChange={(e) => setReason(e.target.value)} />
        )}
        <div className="max-w-sm">
          <TextField label={t('exports.form.password')} hint={t('exports.form.passwordHint')} type="password" autoComplete="current-password" required
            maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <ErrorMessage error={create.error} />
        <div><Button type="submit" variant="primary" busy={create.isPending}>{t('exports.form.submit')}</Button></div>
      </form>
    </Card>
  );
}

function ExportRow({ item: e }: { item: ResidenceExport }) {
  const { t } = useTranslation();
  const download = useDownloadResidenceExport();
  const remove = useDeleteResidenceExport();
  const [confirming, setConfirming] = useState(false);
  return (
    <li className="flex flex-col gap-2 py-4 text-sm sm:flex-row sm:items-center sm:gap-4">
      <div className="flex-1">
        <p className="flex flex-wrap items-center gap-2 font-semibold">
          {formatWhen(e.requestedAt)}
          <Badge tone={STATUS_TONE[e.status]}>{t(`exports.status.${e.status}`)}</Badge>
          {e.status === 'running' && <Spinner small />}
        </p>
        <p className="text-muted">
          {t('exports.requestedBy', { name: fullName(e.requestedBy) })}
          {e.sizeBytes !== null && ` · ${t('exports.residents', { count: e.residentCount ?? 0 })} · ${formatSize(e.sizeBytes)}`}
          {e.includeMessaging && ` · ${t('exports.withMessaging')}`}
          {!e.includeTrainingFiles && ` · ${t('exports.withoutTrainingFiles')}`}
        </p>
        {e.status === 'running' && <p className="text-muted">{t('exports.runningHint')}</p>}
        {e.status === 'ready' && e.expiresAt && <p className="text-muted">{t('exports.until', { when: formatWhen(e.expiresAt) })}</p>}
        {!!e.missingFiles && <p className="text-priority">{t('exports.missingFiles', { count: e.missingFiles })}</p>}
        {e.error && <p className="text-danger">{t(`exports.errors.${e.error}`)}</p>}
        <ErrorMessage error={download.error ?? remove.error} />
      </div>
      {e.status === 'ready' && (
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" busy={download.isPending} onClick={() => download.mutate(e.id)}>{t('exports.download')}</Button>
          <Button variant="ghost" className="text-danger!" onClick={() => setConfirming(true)}>{t('exports.delete')}</Button>
        </div>
      )}
      <Dialog open={confirming} onClose={() => setConfirming(false)} title={t('exports.deleteTitle')}>
        <p className="mb-5">{t('exports.deleteExplain')}</p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirming(false)}>{t('common.cancel')}</Button>
          <Button variant="danger" busy={remove.isPending} onClick={() => remove.mutate(e.id, { onSettled: () => setConfirming(false) })}>
            {t('exports.delete')}
          </Button>
        </div>
      </Dialog>
    </li>
  );
}
