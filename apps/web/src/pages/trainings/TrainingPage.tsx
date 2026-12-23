// Suivre une formation : le contenu (lecteurs vidéo, audio et PDF ;
// documents Office à télécharger), le programme, le questionnaire, l'attestation.
//
// Un contenu compte comme consulté : à la fin d'une vidéo ou d'un audio (ou
// 90 % de la durée), ou quand la personne confirme avoir lu un document.
// La formation est réussie dès que tout est consulté et le questionnaire
// réussi (l'API le décide).
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import {
  downloadCertificate, trainingFileUrl, useMarkViewed, useSubmitAttempt, useTraining,
} from '../../api/trainings';
import type { TrainingAttemptResult, TrainingFile, TrainingView } from '../../api/types';
import { DueLine, FileTile, ProgressRing, StatusBadge, TrainingMeta } from '../../components/trainings/common';
import { MediaPlayer } from '../../components/trainings/MediaPlayer';
import { PlayerIcon } from '../../components/trainings/PlayerIcon';
import { Badge, Button, Card, ErrorMessage, Loading, Spinner } from '../../components/ui';
import { cx } from '../../lib/cx';
import { formatSize } from '../../lib/trainings';

// PDF.js est lourd : chargé seulement à l'ouverture d'un document
const PdfReader = lazy(() => import('../../components/trainings/PdfReader'));

const PILL = 'inline-flex min-h-11 items-center gap-2 rounded-full border border-muted/45 bg-surface px-5 text-sm font-semibold hover:border-primary hover:bg-info-soft';
const NIGHT_PILL = 'inline-flex min-h-10 items-center rounded-full bg-white/15 px-4 text-sm font-semibold hover:bg-white/25';

export function TrainingPage() {
  const { id = '' } = useParams();
  const query = useTraining(id);
  if (query.isPending) return <Loading />;
  if (!query.data) return <ErrorMessage error={query.error} />;
  return <Training key={id} training={query.data} />;
}

function Training({ training }: { training: TrainingView }) {
  const { t } = useTranslation();
  const { files } = training;
  // Au départ, le premier contenu non consulté. Choix gardé ensuite : une vidéo
  // comptée comme consultée à 90 % ne doit pas céder sa place avant la fin.
  const [selected, setSelected] = useState(() => (files.find((f) => !f.viewed) ?? files[0])?.id);
  const stage = useRef<HTMLDivElement>(null);
  const file = files.find((f) => f.id === selected) ?? files[0];
  const next = file && files[files.indexOf(file) + 1];
  const counted = training.status === 'published';
  const allViewed = files.every((f) => f.viewed) || training.state.status === 'done';
  const hasQuiz = training.questions.length > 0;
  const quizDone = training.state.passed || training.state.status === 'done';

  const open = (id: string) => {
    setSelected(id);
    // Téléphone : la liste est sous le lecteur, on y remonte
    stage.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  return (
    <div>
      <Link to="/formations" className="mb-3 inline-block text-sm text-primary hover:underline">{t('trainings.view.back')}</Link>
      <Hero training={training} counted={counted} allViewed={allViewed} />

      {training.status === 'draft' && <p role="status" className="mt-4 rounded-lg bg-priority-soft px-3 py-2 text-sm text-priority">{t('trainings.view.preview')}</p>}
      {training.status === 'archived' && <p role="status" className="mt-4 rounded-lg bg-sunken px-3 py-2 text-sm text-muted">{t('trainings.view.archived')}</p>}

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div ref={stage} className="min-w-0 scroll-mt-24">
          {file
            ? (
              <Viewer key={file.id} file={file} viewed={file.viewed} counted={counted}
                next={next && <NextContent file={next} onOpen={() => open(next.id)} />}
                nextAction={next
                  ? <Button onClick={() => open(next.id)}>{t('trainings.view.upNext')} <PlayerIcon name="next" className="size-4" /></Button>
                  : hasQuiz && !quizDone && allViewed && <a href="#quiz" className={PILL}>{t('trainings.view.toQuiz')} <PlayerIcon name="down" className="size-4" /></a>} />
            )
            : <p className="card px-5 py-6 text-muted">{t('trainings.view.noContent')}</p>}
        </div>

        {files.length > 0 && (
          <Card className="p-3 lg:sticky lg:top-24">
            <h2 className="px-2 pt-1 pb-2 text-lg font-semibold tracking-tight">{t('trainings.view.program')}</h2>
            <ol className="enter flex flex-col gap-1">
              {files.map((f) => {
                const current = f.id === file?.id;
                return (
                  <li key={f.id}>
                    <button type="button" onClick={() => open(f.id)} aria-current={current ? 'true' : undefined}
                      className={cx('flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors', current ? 'bg-info-soft' : 'hover:bg-sunken')}>
                      <FileTile file={f} />
                      <span className="min-w-0 flex-1">
                        <span className={cx('line-clamp-2 text-sm leading-snug', current ? 'font-semibold text-primary' : 'font-medium')}>{f.title}</span>
                        <FileSize file={f} />
                      </span>
                      {counted && f.viewed && <Done label={t('trainings.view.viewed')} />}
                    </button>
                  </li>
                );
              })}
              {hasQuiz && (
                <li>
                  <a href="#quiz" className="flex items-center gap-3 rounded-xl p-2 transition-colors hover:bg-sunken">
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-sunken text-muted">
                      <PlayerIcon name={allViewed || !counted ? 'quiz' : 'lock'} />
                    </span>
                    <span className="flex-1 text-sm font-medium">{t('trainings.quiz.title')}</span>
                    {counted && quizDone && <Done label={t('trainings.quizPassed')} />}
                  </a>
                </li>
              )}
            </ol>
          </Card>
        )}
      </div>

      {hasQuiz && <Quiz training={training} unlocked={allViewed || !counted} counted={counted} />}
    </div>
  );
}

function Done({ label }: { label: string }) {
  return (
    <span role="img" aria-label={label} title={label} className="flex size-6 shrink-0 items-center justify-center rounded-full bg-positive-soft text-positive">
      <PlayerIcon name="check" className="size-4" />
    </span>
  );
}

function FileSize({ file }: { file: TrainingFile }) {
  const { i18n } = useTranslation();
  return <span className="block text-xs text-muted">{formatSize(file.sizeBytes, i18n.language)}</span>;
}

function Hero({ training, counted, allViewed }: { training: TrainingView; counted: boolean; allViewed: boolean }) {
  const { t } = useTranslation();
  const s = training.state;
  const [error, setError] = useState<unknown>(null);
  const done = s.status === 'done';
  return (
    <header className="night flex flex-col gap-6 rounded-3xl p-6 shadow-card sm:flex-row sm:items-center sm:p-8">
      <div className="min-w-0 flex-1 space-y-3">
        {counted && <StatusBadge status={s.status} />}
        <h1 className="text-3xl leading-tight font-bold tracking-[-0.02em] sm:text-4xl">{training.title}</h1>
        {training.description && <p className="max-w-prose whitespace-pre-line text-side-text">{training.description}</p>}
        <TrainingMeta training={training} night />
        {counted && (
          <div>
            <DueLine state={s} night />
            <p className="font-medium">
              {done ? t('trainings.view.completedTitle') : allViewed && s.hasQuiz ? t('trainings.view.allViewedQuiz') : t('trainings.view.viewAll')}
            </p>
          </div>
        )}
        {(s.completion || training.canManage) && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {s.completion && (
              <button type="button" onClick={() => { setError(null); downloadCertificate(s.completion!.id, training.title).catch(setError); }}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-side transition hover:bg-white/90 active:scale-[0.98]">
                <PlayerIcon name="download" /> {t('trainings.certificate.download')}
              </button>
            )}
            {training.canManage && <Link to={`/formations/${training.id}/modifier`} className={NIGHT_PILL}>{t('trainings.view.manage')}</Link>}
            {training.canManage && counted && <Link to={`/formations/${training.id}/equipe`} className={NIGHT_PILL}>{t('trainings.view.team')}</Link>}
          </div>
        )}
        <ErrorMessage error={error} />
      </div>
      {counted && <ProgressRing state={s} />}
    </header>
  );
}

// Proposé à la fin d'une vidéo ou d'un audio
function NextContent({ file, onOpen }: { file: TrainingFile; onOpen: () => void }) {
  const { t } = useTranslation();
  return (
    <button type="button" onClick={onOpen} className="flex w-full max-w-md items-center gap-4 rounded-2xl bg-white p-3 text-left text-side shadow-2xl transition hover:scale-[1.02] active:scale-[0.99]">
      <FileTile file={file} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm opacity-75">{t('trainings.view.upNext')}</span>
        <span className="line-clamp-2 leading-snug font-semibold">{file.title}</span>
      </span>
      <PlayerIcon name="next" />
    </button>
  );
}

// Lecteur d'un contenu : l'adresse signée est demandée à l'ouverture
function Viewer({ file, viewed, counted, next, nextAction }: {
  file: TrainingFile; viewed: boolean; counted: boolean; next?: ReactNode; nextAction?: ReactNode;
}) {
  const { t } = useTranslation();
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [failed, setFailed] = useState(false);   // lecteur de l'application inutilisable pour ce fichier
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

  const isDocument = file.kind === 'document';
  const isViewed = viewed || mark.isSuccess;
  const loading = <div className="flex aspect-video items-center justify-center gap-2 bg-sunken text-sm text-muted"><Spinner small /> {t('trainings.view.loading')}</div>;
  return (
    <Card className="overflow-hidden">
      {!url && !error && loading}
      {url && file.kind !== 'document' && !failed && (
        <MediaPlayer kind={file.kind} src={url} title={file.title} onSeen={markViewed} onUnplayable={() => setFailed(true)} ended={next} />
      )}
      {url && isDocument && file.inline && !failed && (
        <Suspense fallback={loading}><PdfReader url={url} title={file.title} onFailed={() => setFailed(true)} /></Suspense>
      )}
      {/* Repli : l'aperçu PDF du navigateur */}
      {url && isDocument && file.inline && failed && <iframe src={url} title={file.title} className="h-[75dvh] w-full bg-white" />}
      {url && !file.inline && <FileSheet file={file} hint={t('trainings.view.officeHint')} />}
      {url && !isDocument && failed && <FileSheet file={file} hint={t('trainings.view.unplayable')} />}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 sm:p-5">
        <div className="min-w-48 flex-1">
          <h2 className="text-xl leading-snug font-bold tracking-tight">{file.title}</h2>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            <FileSize file={file} />
            {isViewed && counted && <Badge tone="positive">{t('trainings.view.viewed')}</Badge>}
            {counted && !isViewed && !isDocument && !failed && <span className="text-xs text-muted">{t('trainings.view.autoMark')}</span>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {url && (isDocument || failed) && (
            <a href={url} target="_blank" rel="noreferrer" className={PILL}>
              <PlayerIcon name={isDocument && file.inline ? 'external' : 'download'} className="size-4" />
              {isDocument && file.inline ? t('trainings.view.openNewTab') : t('trainings.view.download')}
            </a>
          )}
          {url && counted && !isViewed && isDocument && (
            <Button variant="primary" busy={mark.isPending} onClick={markViewed}><PlayerIcon name="check" className="size-4" /> {t('trainings.view.markRead')}</Button>
          )}
          {(isViewed || !counted) && nextAction}
        </div>
        {Boolean(error ?? mark.error) && <div className="w-full"><ErrorMessage error={error ?? mark.error} /></div>}
      </div>
    </Card>
  );
}

// Fichier à ouvrir ailleurs (Word, PowerPoint, Excel, format non lu)
function FileSheet({ file, hint }: { file: TrainingFile; hint: string }) {
  return (
    <div className="flex min-h-72 flex-col items-center justify-center gap-4 bg-sunken p-8 text-center">
      <FileTile file={file} large />
      <p className="font-medium break-all">{file.fileName}</p>
      <p className="max-w-md text-sm text-muted">{hint}</p>
    </div>
  );
}

function Quiz({ training, unlocked, counted }: { training: TrainingView; unlocked: boolean; counted: boolean }) {
  const { t } = useTranslation();
  const submit = useSubmitAttempt(training.id);
  const [answers, setAnswers] = useState<(number | null)[]>(() => training.questions.map(() => null));
  const [result, setResult] = useState<TrainingAttemptResult | null>(null);
  const done = training.state.status === 'done' && !result;
  const answered = answers.filter((a) => a !== null).length;
  const complete = answered === answers.length;

  const send = () => {
    if (!complete) return;
    submit.mutate(answers as number[], {
      onSuccess: (r) => { setResult(r); document.getElementById('quiz')?.scrollIntoView({ behavior: 'smooth' }); },
    });
  };
  const retry = () => {
    setResult(null);
    setAnswers(training.questions.map(() => null));
    submit.reset();
  };

  return (
    <section id="quiz" aria-labelledby="quiz-title" className="mt-10 scroll-mt-24">
      <h2 id="quiz-title" className="text-2xl font-bold tracking-tight">{t('trainings.quiz.title')}</h2>
      <p className="mb-3 text-sm text-muted">
        {t('trainings.quiz.intro', { count: training.questions.length, score: training.passingScore })}
        {training.lastAttempt && !result && ` · ${t('trainings.quiz.lastAttempt', { score: training.lastAttempt.score })}`}
      </p>
      {done && <p className="rounded-lg bg-positive-soft px-3 py-2 text-sm text-positive">{t('trainings.quizPassed')}</p>}
      {!done && !unlocked && <p className="card flex items-center gap-3 px-5 py-6 text-muted"><PlayerIcon name="lock" /> {t('trainings.quiz.locked')}</p>}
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
              <Card key={q.id} className={cx('p-5 sm:p-6', r && (r.correct ? 'ring-2 ring-positive' : 'ring-2 ring-danger'))}>
                <fieldset disabled={Boolean(result)}>
                  <legend className="mb-3 text-lg leading-snug font-semibold">{qi + 1}. {q.prompt}</legend>
                  <div className="flex flex-col gap-2">
                    {q.options.map((o, oi) => (
                      <label key={oi} className={cx('flex min-h-12 items-center gap-3 rounded-xl border px-4 py-2.5 transition-colors',
                        !result && 'cursor-pointer hover:border-primary',
                        r?.correctOption === oi ? 'border-positive bg-positive-soft' : answers[qi] === oi ? 'border-primary bg-info-soft' : 'border-line')}>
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
            {!result && !complete && <span className="text-sm text-muted">{t('trainings.quiz.answerAll')} {t('trainings.quiz.answered', { done: answered, total: answers.length })}</span>}
            {result && !result.passed && <Button variant="primary" onClick={retry}>{t('trainings.quiz.retry')}</Button>}
          </div>
        </form>
      )}
    </section>
  );
}
