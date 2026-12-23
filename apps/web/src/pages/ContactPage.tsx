// Écrire aux administrateurs de la plateforme (tous les rôles d'une résidence) :
// signaler un problème, faire une proposition, suivre les réponses.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import { useCreateSupportRequest } from '../api/support';
import type { SupportKind } from '../api/types';
import { SupportList, SupportThread } from '../components/support';
import { Button, Chip, Dialog, ErrorMessage, PageHeader, TextArea, TextField } from '../components/ui';

export function ContactPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const [writing, setWriting] = useState(false);
  if (id) return <SupportThread side="residence" id={id} />;
  return (
    <>
      <PageHeader title={t('support.title')} subtitle={t('support.subtitle')}
        actions={<Button variant="primary" onClick={() => setWriting(true)}>{t('support.new')}</Button>} />
      <SupportList side="residence" empty={t('support.empty')} />
      <Dialog open={writing} onClose={() => setWriting(false)} title={t('support.new')}>
        <NewRequestForm onCancel={() => setWriting(false)} />
      </Dialog>
    </>
  );
}

function NewRequestForm({ onCancel }: { onCancel: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const create = useCreateSupportRequest();
  const [kind, setKind] = useState<SupportKind>('problem');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const problem = kind === 'problem';

  function submit(event: FormEvent) {
    event.preventDefault();
    create.mutate({ kind, subject, body }, { onSuccess: (created) => void navigate(`/contact/${created.id}`) });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">{t('support.form.kind')}</legend>
        <div className="flex flex-wrap gap-2">
          {(['problem', 'suggestion'] as const).map((k) => (
            <Chip key={k} active={kind === k} onClick={() => setKind(k)}>{t(`support.form.${k}`)}</Chip>
          ))}
        </div>
      </fieldset>
      <TextField label={t('support.form.subject')} required maxLength={150} value={subject} onChange={(e) => setSubject(e.target.value)}
        placeholder={t(problem ? 'support.form.subjectProblem' : 'support.form.subjectSuggestion')} />
      <TextArea label={t('support.form.body')} required maxLength={4000} rows={6} value={body} onChange={(e) => setBody(e.target.value)}
        placeholder={t(problem ? 'support.form.bodyProblem' : 'support.form.bodySuggestion')} />
      <p className="rounded-lg bg-priority-soft px-3 py-2 text-sm text-priority">{t('support.form.privacy')}</p>
      <p className="text-sm text-muted">{t('support.form.visibility')}</p>
      <ErrorMessage error={create.error} />
      <div className="flex justify-end gap-2">
        <Button onClick={onCancel}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" busy={create.isPending} disabled={!subject.trim() || !body.trim()}>{t('support.form.send')}</Button>
      </div>
    </form>
  );
}
