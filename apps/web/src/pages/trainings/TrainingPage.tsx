// Suivre une formation : le contenu (lecteur PDF, audio, vidéo ; documents
// Office à télécharger), le questionnaire, l'attestation.
//
// Un contenu compte comme consulté : à la fin d'une vidéo ou d'un audio (ou
// 90 % de la durée), ou quand la personne confirme avoir lu un document.
// La formation est réussie dès que tout est consulté et le questionnaire
// réussi (l'API le décide).
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import {
  downloadCertificate, trainingFileUrl, useMarkViewed, useSubmitAttempt, useTraining,
} from '../../api/trainings';
import type { TrainingAttemptResult, TrainingFile, TrainingView } from '../../api/types';
import { DueLine, KindIcon, Progress, StatusBadge, TrainingMeta } from '../../components/trainings/common';
import { Badge, Button, Card, ErrorMessage, Loading, Spinner } from '../../components/ui';
import { cx } from '../../lib/cx';
import { formatSize } from '../../lib/trainings';

export function TrainingPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const query = useTraining(id);
  const [selected, setSelected] = useState<string | null>(null);
  const training = query.data;

  if (query.isPending) return <Loading />;
  if (!training) return <ErrorMessage error={query.error} />;
  // Sans choix : le premier contenu non consulté
  const current = selected ?? (training.files.find((f) => !f.viewed) ?? training.files[0])?.id ?? null;
  const file = training.files.find((f) => f.id === current) ?? null;
  const counted = training.status === 'published';
  const allViewed = training.files.every((f) => f.viewed) || training.state.status === 'done';

  return (
    <div>
      <Link to="/formations" className="mb-3 inline-block text-sm text-primary hover:underline">{t('trainings.view.back')}</Link>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">{training.title}</h1>
            {counted && <StatusBadge status={training.state.status} />}
          </div>
          <TrainingMeta training={training} />
        </div>
        {training.canManage && (
          <div className="flex gap-2">
            <Link to={`/formations/${training.id}/modifier`} className="inline-flex min-h-10 items-center rounded-full border border-muted/45 bg-surface px-4 text-sm font-semibold hover:border-primary hover:bg-info-soft">
              {t('trainings.view.manage')}
            </Link>
            {training.status === 'published' && (
              <Link to={`/formations/${training.id}/equipe`} className="inline-flex min-h-10 items-center rounded-full border border-muted/45 bg-surface px-4 text-sm font-semibold hover:border-primary hover:bg-info-soft">
                {t('trainings.view.team')}
              </Link>
            )}
          </div>
        )}
      </div>

      {training.status === 'draft' && <p role="status" className="mb-4 rounded-lg bg-priority-soft px-3 py-2 text-sm text-priority">{t('trainings.view.preview')}</p>}
      {training.status === 'archived' && <p role="status" className="mb-4 rounded-lg bg-sunken px-3 py-2 text-sm text-muted">{t('trainings.view.archived')}</p>}
      {training.description && <p className="mb-4 max-w-3xl whitespace-pre-line text-sm">{training.description}</p>}

      {counted && <StatusCard training={training} allViewed={allViewed} />}

      <div className="mt-6 grid gap-6 lg:grid-cols-[18rem_1fr]">
        <section aria-labelledby="content-title">
          <h2 id="content-title" className="mb-2 text-xl font-bold">{t('trainings.view.content')}</h2>
          {training.files.length === 0 && <p className="text-sm text-muted">{t('trainings.view.noContent')}</p>}
          <ol className="flex flex-col gap-1">
            {training.files.map((f, i) => (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => setSelected(f.id)}
                  aria-current={f.id === current ? 'true' : undefined}
                  className={cx('flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm',
                    f.id === current ? 'bg-info-soft text-primary' : 'hover:bg-sunken')}
                >
                  <span className="w-5 text-xs text-muted">{i + 1}.</span>
                  <KindIcon kind={f.kind} />
                  <span className="min-w-0 flex-1 truncate">{f.title}</span>
                  {f.viewed && counted && <span className="text-positive" aria-label={t('trainings.view.viewed')}>✓</span>}
                </button>
              </li>
            ))}
          </ol>
        </section>
        <div>
          {file && <Viewer key={file.id} file={file} viewed={training.files.find((f) => f.id === file.id)?.viewed ?? false} counted={counted} />}
        </div>
      </div>

      {training.questions.length > 0 && <Quiz training={training} unlocked={allViewed || !counted} counted={counted} />}
    </div>
  );
}

function StatusCard({ training, allViewed }: { training: TrainingView; allViewed: boolean }) {
  const { t } = useTranslation();
  const s = training.state;
  const [error, setError] = useState<unknown>(null);
  const done = s.status === 'done';
  return (
    <Card className={cx('flex flex-wrap items-center justify-between gap-3 p-4', done && 'border-positive')}>
      <div className="space-y-1">
        <p className="font-semibold">
          {done ? t('trainings.view.completedTitle') : t('trainings.view.nextStep')}
        </p>
        <DueLine state={s} />
        {!done && <p className="text-sm text-muted">{allViewed && s.hasQuiz ? t('trainings.view.allViewedQuiz') : t('trainings.view.viewAll')}</p>}
        <Progress state={s} />
        <ErrorMessage error={error} />
      </div>
      {s.completion && (
        <Button onClick={() => { setError(null); downloadCertificate(s.completion!.id, training.title).catch(setError); }}>
          {t('trainings.certificate.download')}
        </Button>
      )}
    </Card>
  );
}

// Lecteur d'un contenu : l'adresse signée est demandée à l'ouverture
function Viewer({ file, viewed, counted }: { file: TrainingFile; viewed: boolean; counted: boolean }) {
  const { t, i18n } = useTranslation();
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const mark = useMarkViewed();
  const marked = useRef(viewed);

  useEffect(() => {
    let alive = true;
    trainingFileUrl('residence', file.id).then((r) => { if (alive) setUrl(r.url); }, (e: unknown) => { if (alive) setError(e); });
    return () => { alive = false; };
  }, [file.id]);

  const markViewed = () => {
    if (marked.current || !counted) return;
    marked.current = true;
    mark.mutate(file.id, { onError: () => { marked.current = false; } });
  };
  // Audio, vidéo : 90 % de la durée suffit (générique de fin, etc.)
  const onTime = (e: React.SyntheticEvent<HTMLMediaElement>) => {
    const media = e.currentTarget;
    if (media.duration && media.currentTime / media.duration >= 0.9) markViewed();
  };

  const isViewed = viewed || mark.isSuccess;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <KindIcon kind={file.kind} className="h-5 w-5 text-muted" />
          <h3 className="truncate font-semibold">{file.title}</h3>
          <span className="text-xs text-muted">{formatSize(file.sizeBytes, i18n.language)}</span>
        </div>
        {isViewed && counted && <Badge tone="positive">{t('trainings.view.viewed')}</Badge>}
      </div>
      <div className="p-4">
        {!url && !error && <p className="flex items-center gap-2 text-sm text-muted"><Spinner small /> {t('trainings.view.loading')}</p>}
        <ErrorMessage error={error ?? mark.error} />
        {url && file.kind === 'video' && (
          <video src={url} controls preload="metadata" playsInline onTimeUpdate={onTime} onEnded={markViewed}
            className="aspect-video w-full rounded-lg bg-black" />
        )}
        {url && file.kind === 'audio' && (
          <audio src={url} controls preload="metadata" onTimeUpdate={onTime} onEnded={markViewed} className="w-full" />
        )}
        {url && file.kind === 'document' && file.inline && (
          <iframe src={url} title={file.title} className="h-[70dvh] w-full rounded-lg border border-line bg-white" />
        )}
        {url && file.kind === 'document' && !file.inline && <p className="text-sm text-muted">{t('trainings.view.officeHint')}</p>}

        {url && (file.kind === 'document' || (counted && !isViewed)) && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {file.kind === 'document' && (
              <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center rounded-full border border-muted/45 bg-surface px-4 text-sm font-semibold hover:border-primary hover:bg-info-soft">
                {file.inline ? t('trainings.view.openNewTab') : t('trainings.view.download')}
              </a>
            )}
            {counted && !isViewed && file.kind === 'document' && (
              <Button variant="primary" busy={mark.isPending} onClick={markViewed}>{t('trainings.view.markRead')}</Button>
            )}
            {counted && !isViewed && file.kind !== 'document' && <span className="text-xs text-muted">{t('trainings.view.autoMark')}</span>}
          </div>
        )}
      </div>
    </Card>
  );
}

function Quiz({ training, unlocked, counted }: { training: TrainingView; unlocked: boolean; counted: boolean }) {
  const { t } = useTranslation();
  const submit = useSubmitAttempt(training.id);
  const [answers, setAnswers] = useState<(number | null)[]>(() => training.questions.map(() => null));
  const [result, setResult] = useState<TrainingAttemptResult | null>(null);
  const done = training.state.status === 'done' && !result;
  const complete = answers.every((a) => a !== null);

  const send = () => {
    if (!complete) return;
    submit.mutate(answers as number[], {
      onSuccess: (r) => { setResult(r); window.scrollTo({ top: document.getElementById('quiz')?.offsetTop ?? 0, behavior: 'smooth' }); },
    });
  };
  const retry = () => {
    setResult(null);
    setAnswers(training.questions.map(() => null));
    submit.reset();
  };

  return (
    <section id="quiz" aria-labelledby="quiz-title" className="mt-8">
      <h2 id="quiz-title" className="text-xl font-bold">{t('trainings.quiz.title')}</h2>
      <p className="mb-3 text-sm text-muted">
        {t('trainings.quiz.intro', { count: training.questions.length, score: training.passingScore })}
        {training.lastAttempt && !result && ` · ${t('trainings.quiz.lastAttempt', { score: training.lastAttempt.score })}`}
      </p>
      {done && <p className="rounded-lg bg-positive-soft px-3 py-2 text-sm text-positive">{t('trainings.quizPassed')}</p>}
      {!done && !unlocked && <p className="rounded-lg bg-sunken px-3 py-2 text-sm text-muted">{t('trainings.quiz.locked')}</p>}
      {result && (
        <div role="status" className={cx('mb-4 rounded-lg px-3 py-2 text-sm', result.passed ? 'bg-positive-soft text-positive' : 'bg-danger-soft text-danger')}>
          <p className="font-semibold">
            {result.passed ? t('trainings.quiz.passed', { score: result.score }) : t('trainings.quiz.failed', { score: result.score, passing: result.passingScore })}
          </p>
          {!result.passed && <p>{t('trainings.quiz.failedHint')}</p>}
        </div>
      )}
      {!done && unlocked && (
        <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex flex-col gap-4">
          {training.questions.map((q, qi) => {
            const r = result?.results[qi];
            return (
              <Card key={q.id} className={cx('p-4', r && (r.correct ? 'border-positive' : 'border-danger'))}>
                <fieldset disabled={Boolean(result)}>
                  <legend className="mb-2 font-medium">{qi + 1}. {q.prompt}</legend>
                  <div className="flex flex-col gap-1">
                    {q.options.map((o, oi) => (
                      <label key={oi} className={cx('flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 hover:bg-sunken',
                        r?.correctOption === oi && 'bg-positive-soft')}>
                        <input type="radio" name={`q-${q.id}`} checked={answers[qi] === oi}
                          onChange={() => setAnswers((a) => a.map((x, i) => (i === qi ? oi : x)))} className="h-4 w-4 accent-primary" />
                        <span className="text-sm">{o}</span>
                      </label>
                    ))}
                  </div>
                  {r && (
                    <p className={cx('mt-2 text-sm font-medium', r.correct ? 'text-positive' : 'text-danger')}>
                      {r.correct ? t('trainings.quiz.correct') : t('trainings.quiz.incorrect')}
                      {r.explanation && <span className="ml-1 font-normal text-ink">— {r.explanation}</span>}
                    </p>
                  )}
                </fieldset>
              </Card>
            );
          })}
          <ErrorMessage error={submit.error} />
          <div className="flex items-center gap-3">
            {!result && (
              <Button type="submit" variant="primary" busy={submit.isPending} disabled={!complete || !counted}>
                {t('trainings.quiz.submit')}
              </Button>
            )}
            {!result && !complete && <span className="text-sm text-muted">{t('trainings.quiz.answerAll')}</span>}
            {result && !result.passed && <Button variant="primary" onClick={retry}>{t('trainings.quiz.retry')}</Button>}
          </div>
        </form>
      )}
    </section>
  );
}
