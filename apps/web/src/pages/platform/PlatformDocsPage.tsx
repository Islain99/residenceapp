// Plateforme › Documentation : le développement de la plateforme étape par
// étape (docs/development.ts). Vue d'ensemble, table des matières, recherche,
// filtre par domaine, lien direct vers une étape (#etape-…). Chargée à part
// (lazy) : son contenu ne pèse pas sur le reste de l'application.
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Card, Chip, EmptyState, PageHeader, TextField } from '../../components/ui';
import { AREAS, OVERVIEW, STEPS, type DevStep } from '../../docs/development';
import { currentLocale } from '../../i18n';
import { cx } from '../../lib/cx';
import { formatDate } from '../../lib/format';

const REPO = 'https://github.com/Islain99/residenceapp';
const anchor = (s: DevStep) => `etape-${s.id}`;
const normalize = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const searchable = (s: DevStep) => normalize([
  s.title, s.goal, ...s.branches, ...(s.migrations ?? []), ...s.commits, ...s.prs.map((n) => `#${n}`),
  ...s.sections.flatMap((x) => [x.title, ...x.items]),
].join(' '));

// « 2026-10-11 → 2026-10-12 » → « 11 oct. 2026 → 12 oct. 2026 »
const formatDates = (dates: string) => dates.split(' → ').map((d) => formatDate(d)).join(' → ');

export default function PlatformDocsPage() {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [area, setArea] = useState<DevStep['area'] | null>(null);
  const index = useMemo(() => STEPS.map((s) => ({ step: s, text: searchable(s) })), []);
  const words = normalize(query).split(/\s+/).filter(Boolean);
  const shown = index.filter(({ step, text }) => (!area || step.area === area) && words.every((w) => text.includes(w))).map((x) => x.step);
  const filtering = words.length > 0 || area !== null;

  // Lien direct (#etape-…) : défiler jusqu'à l'étape une fois la page affichée
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);

  const migrations = STEPS.flatMap((s) => s.migrations ?? []).length;
  const prs = new Set(STEPS.flatMap((s) => s.prs)).size;

  return (
    <>
      <PageHeader title={t('platform.docs.title')} subtitle={t('platform.docs.subtitle')} />
      {!currentLocale().startsWith('fr') && (
        <p className="mb-4 rounded-lg bg-info-soft px-4 py-3 text-sm text-primary">{t('platform.docs.frenchOnly')}</p>
      )}

      <section aria-label={t('platform.docs.figures')} className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: t('platform.docs.steps'), value: STEPS.length },
          { label: t('platform.docs.pullRequests'), value: prs },
          { label: t('platform.docs.migrations'), value: migrations },
          { label: t('platform.docs.tests'), value: [...STEPS].reverse().find((s) => s.tests)?.tests?.replace(/\D+/g, '') ?? '—' },
        ].map((f) => (
          <div key={f.label} className="rounded-xl border border-line bg-surface p-4">
            <p className="text-sm text-muted">{f.label}</p>
            <p className="mt-1 text-3xl font-bold tabular-nums">{f.value}</p>
          </div>
        ))}
      </section>

      <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
        <aside className="lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:self-start lg:overflow-y-auto">
          <nav aria-label={t('platform.docs.contents')} className="rounded-xl border border-line bg-surface p-3 text-sm">
            <p className="mb-2 px-2 text-xs font-semibold uppercase tracking-wide text-muted">{t('platform.docs.contents')}</p>
            {!filtering && <a href="#vue-ensemble" className="block rounded-lg px-2 py-1.5 font-medium hover:bg-sunken">{t('platform.docs.overview')}</a>}
            <ol className="mt-1 flex flex-col">
              {shown.map((s) => (
                <li key={s.id}>
                  <a href={`#${anchor(s)}`} className="flex gap-2 rounded-lg px-2 py-1.5 hover:bg-sunken">
                    <span className="w-5 shrink-0 text-right tabular-nums text-muted">{s.number}</span>
                    <span>{s.title}</span>
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </aside>

        <div className="flex min-w-0 flex-col gap-6">
          <div className="flex flex-col gap-3">
            <TextField label={t('platform.docs.search')} type="search" value={query} placeholder={t('platform.docs.searchPlaceholder')}
              onChange={(e) => setQuery(e.target.value)} />
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('platform.docs.areas')}>
              <Chip active={area === null} onClick={() => setArea(null)}>{t('platform.docs.allAreas')}</Chip>
              {(Object.keys(AREAS) as DevStep['area'][]).map((a) => (
                <Chip key={a} active={area === a} onClick={() => setArea(area === a ? null : a)}>{AREAS[a]}</Chip>
              ))}
            </div>
            {filtering && <p className="text-sm text-muted" aria-live="polite">{t('platform.docs.results', { count: shown.length })}</p>}
          </div>

          {!filtering && <Overview />}

          {shown.length === 0 ? <EmptyState>{t('platform.docs.noResult')}</EmptyState>
            : shown.map((s) => <Step key={s.id} step={s} />)}
        </div>
      </div>
    </>
  );
}

function Overview() {
  const { t } = useTranslation();
  const lists = [
    { title: t('platform.docs.stack'), items: OVERVIEW.stack },
    { title: t('platform.docs.principles'), items: OVERVIEW.principles },
    { title: t('platform.docs.roles'), items: OVERVIEW.roles },
  ];
  return (
    <Card className="p-5">
      <section id="vue-ensemble" className="scroll-mt-20">
        <h2 className="mb-2 text-xl font-semibold">{t('platform.docs.overview')}</h2>
        <p className="mb-4">{OVERVIEW.intro}</p>
        <div className="flex flex-col gap-4">
          {lists.map((l) => (
            <div key={l.title}>
              <h3 className="mb-1 font-semibold">{l.title}</h3>
              <ul className="list-disc space-y-1 pl-5 text-sm">{l.items.map((i) => <li key={i}>{i}</li>)}</ul>
            </div>
          ))}
        </div>
      </section>
    </Card>
  );
}

function Step({ step: s }: { step: DevStep }) {
  const { t } = useTranslation();
  const [commitsOpen, setCommitsOpen] = useState(false);
  return (
    <article id={anchor(s)} className="scroll-mt-20 rounded-xl border border-line bg-surface p-5" aria-labelledby={`${anchor(s)}-titre`}>
      <header className="mb-3 flex flex-wrap items-start gap-x-3 gap-y-2">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-info-soft font-semibold text-primary tabular-nums">{s.number}</span>
        <div className="min-w-0 flex-1">
          <h2 id={`${anchor(s)}-titre`} className="text-lg font-semibold">
            <a href={`#${anchor(s)}`} className="hover:underline">{s.title}</a>
          </h2>
          <p className="text-sm text-muted">{formatDates(s.dates)} · {AREAS[s.area]}</p>
        </div>
        <Badge tone={s.status === 'merged' ? 'positive' : 'priority'}>{t(`platform.docs.status.${s.status}`)}</Badge>
      </header>

      <p className="mb-4 rounded-lg bg-sunken/60 px-3 py-2 text-sm">
        <span className="font-semibold">{t('platform.docs.goal')} </span>{s.goal}
      </p>

      <div className="flex flex-col gap-3">
        {s.sections.map((x) => (
          <div key={x.title}>
            <h3 className="mb-1 text-sm font-semibold">{x.title}</h3>
            <ul className="list-disc space-y-1 pl-5 text-sm">{x.items.map((i) => <li key={i}>{i}</li>)}</ul>
          </div>
        ))}
      </div>

      <dl className="mt-4 grid gap-x-6 gap-y-2 border-t border-line pt-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted">{t('platform.docs.prs')}</dt>
          <dd>
            {s.prs.length === 0 ? <span className="text-muted">{s.status === 'merged' ? t('platform.docs.directCommit') : t('platform.docs.noPr')}</span>
              : s.prs.map((n, i) => (
                <span key={n}>{i > 0 && ', '}<a href={`${REPO}/pull/${n}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">#{n}</a></span>
              ))}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t('platform.docs.branches')}</dt>
          <dd className="font-mono text-xs leading-5">{s.branches.join(', ')}</dd>
        </div>
        {s.migrations && (
          <div>
            <dt className="text-xs text-muted">{t('platform.docs.migrationsLabel')}</dt>
            <dd className="font-mono text-xs leading-5">{s.migrations.join(', ')}</dd>
          </div>
        )}
        {s.tests && (
          <div>
            <dt className="text-xs text-muted">{t('platform.docs.testsLabel')}</dt>
            <dd>{s.tests}</dd>
          </div>
        )}
      </dl>

      {s.commits.length > 0 && (
        <div className="mt-3 text-sm">
          <button type="button" aria-expanded={commitsOpen} onClick={() => setCommitsOpen(!commitsOpen)}
            className="font-medium text-primary hover:underline">
            {commitsOpen ? t('platform.docs.hideCommits') : t('platform.docs.showCommits', { count: s.commits.length })}
          </button>
          {commitsOpen && (
            <ul className={cx('mt-2 flex flex-wrap gap-2')}>
              {s.commits.map((c) => (
                <li key={c}>
                  <a href={`${REPO}/commit/${c}`} target="_blank" rel="noreferrer"
                    className="rounded-md bg-sunken px-2 py-1 font-mono text-xs hover:underline">{c}</a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </article>
  );
}
