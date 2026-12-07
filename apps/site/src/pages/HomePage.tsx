// Accueil : le moment le plus parlant d'une résidence (la relève entre deux
// quarts) en ouverture, puis les irritants, le principe, quelques aperçus,
// les rôles, la sécurité et l'invitation à la démonstration.
import { useId, useState, type KeyboardEvent } from 'react';
import { useHref, useNavigate } from 'react-router';
import { PendulumWipeHero } from '@/components/ui/pendulum-wipe-hero';
import { CardDeal, type DealCard } from '@/components/ui/card-deal';
import { Container, DemoBand, SectionHeading } from '../components/Blocks';
import { Icon, type IconName } from '../components/Icon';
import { AppFrame, Card, FakeButton, Pill } from '../components/product/AppFrame';
import { HandoverScreen, MarScreen, ResidentScreen, ScheduleScreen, type Role } from '../components/product/Screens';
import { DemoButton } from '../components/DemoButton';
import { SiteLink } from '../components/SiteLink';
import { useLang, useMessages } from '../i18n';
import { asset } from '../lib/asset';
import { pathOf } from '../lib/pages';
import { cx } from '../lib/cx';

export function HomePage() {
  return (
    <>
      <Hero />
      <Problems />
      <Domains />
      <Glimpses />
      <How />
      <Teams />
      <Security />
      <DemoBand />
    </>
  );
}

/* ------------------------------------------------------------------ Hero */

// Le pendule : une clé de chambre retourne la page entre la question (bleu
// nuit) et la réponse Havria (blanc cassé). Les liens passent par le routeur.
function Hero() {
  const m = useMessages();
  const lang = useLang();
  const navigate = useNavigate();
  const platform = pathOf('platform', lang);
  const platformHref = useHref(platform);
  const go = (to: string) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    void navigate(to, { viewTransition: true });
  };
  return (
    <section aria-label={m.common.seo.home.title} className="bg-paper pt-(--header-h)">
      <PendulumWipeHero
        height="max(560px, calc(100svh - var(--header-h)))"
        questions={[...m.home.hero.questions]}
        answers={[...m.home.hero.answers]}
        tagline={m.home.hero.tagline}
        actions={<>
          <DemoButton size="md" tone="dark" />
          <a href={platformHref} onClick={go(platform)}
            className="inline-flex h-[52px] items-center rounded-full bg-white px-7 text-[15.5px] font-semibold text-navy shadow-[0_0_0_1.5px_rgb(0_42_87/0.18),0_10px_26px_-14px_rgb(0_26_56/0.5)] transition-transform hover:-translate-y-0.5">
            {m.common.cta.discover}
          </a>
        </>}
        charm={asset('havria-charm.webp')}
        charmLabel={m.home.hero.charmLabel}
      />
    </section>
  );
}

/* -------------------------------------------------------------- Irritants */

function Problems() {
  const p = useMessages().home.problems;
  const icons: IconName[] = ['scatter', 'paper', 'messages', 'suivis', 'horaires', 'eye'];
  return (
    <section aria-labelledby="problems-title" className="bg-white py-24 sm:py-32">
      <Container className="grid gap-12 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <div className="lg:sticky lg:top-28">
            <SectionHeading id="problems-title" title={p.title} intro={p.intro} />
          </div>
        </div>
        <ul className="lg:col-span-7 lg:col-start-6 lg:pl-10">
          {p.items.map((item, i) => (
            <li key={item.title} data-reveal style={{ ['--reveal-delay' as string]: `${(i % 2) * 70}ms` }}
              className="grid grid-cols-[2.75rem_1fr] gap-x-4 border-t border-line py-7 first:border-t-0 first:pt-0 sm:py-8">
              <span className="mt-0.5 flex size-11 items-center justify-center rounded-full bg-paper text-navy">
                <Icon name={icons[i]!} className="size-5" />
              </span>
              <div>
                <h3 className="heading text-[1.35rem] text-navy sm:text-[1.5rem]">{item.title}</h3>
                <p className="mt-2 max-w-xl text-stone">{item.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

/* --------------------------------------------- Principe : noter, relayer, suivre */

function How() {
  const m = useMessages();
  const h = m.home.how;
  const mk = m.mock;
  const visuals = [
    <Card key="note" className="screen flex items-start gap-2.5">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-teal-wash text-teal-ink"><Icon name="mic" className="size-4" /></span>
      <div className="min-w-0">
        <p className="font-semibold">{mk.journal.notes[0]!.resident}</p>
        <Pill className="mt-1">{mk.journal.notes[0]!.category}</Pill>
        <p className="mt-1.5 text-ink/80">{mk.journal.notes[0]!.text}</p>
      </div>
    </Card>,
    <Card key="handover" className="screen border-l-4 border-lamp">
      <Pill tone="priority"><Icon name="bell" className="size-3" strokeWidth={2.2} />{mk.handover.priority}</Pill>
      <p className="mt-2 line-clamp-2 text-ink/85">{mk.handover.byShift.night.priority.text}</p>
      <FakeButton variant="priority" className="mt-2.5"><Icon name="check" className="size-3.5" strokeWidth={2.4} />{mk.handover.readPriority}</FakeButton>
    </Card>,
    <Card key="followup" className="screen space-y-2">
      {mk.handover.byShift.day.followUps.map((f, i) => (
        <div key={f.text} className="flex items-start gap-2">
          <span className={cx('mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full', i === 0 ? 'bg-teal text-white' : 'border-2 border-[#c4d0d6]')}>
            {i === 0 && <Icon name="check" className="size-3" strokeWidth={3} />}
          </span>
          <p className={cx('leading-snug', i === 0 && 'text-stone line-through decoration-stone/50')}>{f.text}</p>
        </div>
      ))}
    </Card>,
  ];
  return (
    <section aria-labelledby="how-title" className="relative overflow-hidden bg-navy py-24 text-white sm:py-32">
      <Container>
        <SectionHeading id="how-title" title={h.title} intro={h.intro} tone="dark" />
        <ol className="how-steps relative mt-16 grid gap-12 md:grid-cols-3 md:gap-8" data-reveal>
          <span aria-hidden="true" className="how-line absolute left-5 right-[calc((100%-4rem)/3-1.25rem)] top-5 hidden h-px bg-teal-bright/50 md:block" />
          {h.steps.map((step, i) => (
            <li key={step.title} className="relative">
              <span className="relative z-10 flex size-10 items-center justify-center rounded-full bg-teal-bright font-display text-lg font-bold text-navy-deep">{i + 1}</span>
              <h3 className="heading mt-6 text-[1.75rem]">{step.title}</h3>
              <p className="mt-3 max-w-sm text-haze">{step.body}</p>
              <div className="mt-7 max-w-sm text-ink">{visuals[i]}</div>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}


/* ------------------------------------------- Les quatre domaines, distribués */

// Couleurs de la marque (logo) : sarcelle pour la lumière, marine pour l'encre
const DEAL_TINT = '#00a391';
const DEAL_INK = '#001a38';
const AREA_ICON: Record<string, IconName> = {
  communication: 'releve',
  residents: 'residents',
  staff: 'horaires',
  compliance: 'shield',
};

function Domains() {
  const m = useMessages();
  const d = m.home.deal;
  const cards: DealCard[] = m.platform.areas.map((area) => ({
    label: `${area.name} : ${area.pitch}`,
    content: (
      // La carte est le conteneur (cqw = largeur de la carte). Couleurs par
      // --deal-* : la copie remplie de lumière passe en sarcelle et marine.
      <div className="h-full w-full bg-[var(--deal-bg,#ffffff)] text-[var(--deal-ink,#002a57)] [container-type:size]">
        <div className="flex h-full flex-col justify-between p-[6cqw]">
          <div className="flex items-start justify-between gap-[3cqw]">
            <span className="heading text-[8cqw] leading-[0.95]">{area.name}</span>
            <span className="flex size-[11cqw] shrink-0 items-center justify-center rounded-[3cqw] bg-[color-mix(in_srgb,var(--deal-ink,#002a57)_10%,transparent)]">
              <Icon name={AREA_ICON[area.id] ?? 'shield'} className="size-[6cqw]" strokeWidth={1.7} />
            </span>
          </div>
          <span className="max-w-[70%] text-[4cqw] leading-[1.3] text-[var(--deal-mute,#5a6c78)]">{area.pitch}</span>
        </div>
      </div>
    ),
  }));

  return (
    <section aria-labelledby="deal-title" className="bg-navy-deep text-white">
      <CardDeal cards={cards} tint={DEAL_TINT} tintInk={DEAL_INK} radius={22} curl={90}>
        {/* Bande de nuit : un halo sarcelle monte du bas à mesure que les cartes se posent */}
        <div className="absolute inset-0 bg-navy-deep" />
        <div className="absolute inset-x-[-20%] bottom-0 h-[110svh]"
          style={{ opacity: 'calc(0.1 + var(--form) * 0.9)', translate: '0 calc((1 - var(--form)) * 18svh)' }}>
          <div className="absolute inset-0 bg-[radial-gradient(55%_62%_at_50%_100%,#d9f7f2_0%,#7fe3d5_14%,#2fd1bc_28%,#00a391_42%,#0d3766_64%,#002a57_82%,transparent_96%)]" />
        </div>
        {/* Le pied se fond dans la section claire suivante */}
        <div className="absolute inset-x-0 bottom-0 h-[24svh] bg-[linear-gradient(180deg,rgba(243,246,247,0)_0%,rgba(243,246,247,0.15)_30%,rgba(243,246,247,0.6)_65%,#f3f6f7_100%)]"
          style={{ opacity: 'clamp(0, (var(--form) - 0.6) * 2.5, 1)' }} />
        {/* Le titre : visible à l'arrivée, il s'efface quand la première carte monte */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-5 pb-[6svh] text-center">
          <h2 id="deal-title" className="display text-[clamp(2.5rem,6.2vw,5rem)]"
            style={{
              opacity: 'clamp(0, 1 - (var(--p) - 0.01) * 11, 1)',
              translate: '0 calc(clamp(0, var(--p) - 0.01, 0.1) * -60svh)',
              filter: 'blur(calc(clamp(0, var(--p) - 0.01, 0.1) * 60px))',
            }}>
            <span className="block">{d.title[0]}</span>
            <span className="block text-teal-bright">{d.title[1]}</span>
            <span className="mt-6 block font-sans text-[clamp(1rem,1.4vw,1.2rem)] font-medium tracking-normal text-haze [font-stretch:100%]">{d.hint}</span>
          </h2>
        </div>
      </CardDeal>
      <div className="bg-paper px-5 pb-6 pt-2 text-center">
        <SiteLink page="platform" className="btn btn-navy">{m.common.cta.platformMore}</SiteLink>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- Aperçus */

type GlimpseKey = 'handover' | 'resident' | 'mar' | 'schedule';
const GLIMPSES: { key: GlimpseKey; icon: IconName }[] = [
  { key: 'handover', icon: 'releve' },
  { key: 'resident', icon: 'residents' },
  { key: 'mar', icon: 'medicaments' },
  { key: 'schedule', icon: 'horaires' },
];

function Glimpses() {
  const m = useMessages();
  const g = m.home.modules;
  const [active, setActive] = useState<GlimpseKey>('handover');
  const base = useId();
  const onKey = (e: KeyboardEvent) => {
    const keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 } as Record<string, number>;
    const step = keys[e.key];
    if (!step) return;
    e.preventDefault();
    const i = GLIMPSES.findIndex((x) => x.key === active);
    const next = GLIMPSES[(i + step + GLIMPSES.length) % GLIMPSES.length]!.key;
    setActive(next);
    document.getElementById(`${base}-tab-${next}`)?.focus();
  };
  const nav = { handover: 'handover', resident: 'residents', mar: 'mar', schedule: 'schedule' } as const;
  return (
    <section aria-labelledby="glimpse-title" className="bg-paper py-24 sm:py-32">
      <Container>
        <SectionHeading id="glimpse-title" title={g.title} intro={g.intro} />
        <div className="mt-14 grid gap-8 lg:grid-cols-12 lg:gap-12">
          <div role="tablist" aria-label={g.tabsLabel} aria-orientation="vertical" onKeyDown={onKey}
            className="-mx-5 flex snap-x gap-2 overflow-x-auto px-5 pb-1 lg:col-span-4 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0" data-reveal>
            {GLIMPSES.map(({ key, icon }) => {
              const selected = key === active;
              return (
                <button key={key} id={`${base}-tab-${key}`} type="button" role="tab" aria-selected={selected}
                  aria-controls={`${base}-panel`} tabIndex={selected ? 0 : -1} onClick={() => setActive(key)}
                  className={cx('group relative min-w-[15rem] snap-start rounded-2xl p-5 text-left transition-[background-color,box-shadow] duration-300 lg:min-w-0',
                    selected ? 'bg-white shadow-[0_16px_40px_-24px_rgb(0_26_56/0.45),0_0_0_1px_var(--color-line)]' : 'hover:bg-white/60')}>
                  <span className="flex items-center gap-3">
                    <span className={cx('flex size-10 items-center justify-center rounded-xl transition-colors',
                      selected ? 'bg-navy text-white' : 'bg-white text-navy ring-1 ring-line')}>
                      <Icon name={icon} className="size-5" />
                    </span>
                    <span className="heading text-[1.3rem] text-navy">{g.items[key].name}</span>
                  </span>
                  <span className={cx('grid transition-[grid-template-rows,opacity] duration-500 ease-out-soft',
                    selected ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 lg:grid-rows-[0fr]')}>
                    <span className="overflow-hidden">
                      <span className="block pt-3 text-[0.975rem] text-stone">{g.items[key].body}</span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <div id={`${base}-panel`} role="tabpanel" aria-labelledby={`${base}-tab-${active}`} className="relative lg:col-span-8" data-reveal="scale">
            <AppFrame active={nav[active]} label={g.items[active].name} bodyClassName="h-[30rem] overflow-hidden sm:h-[32rem]">
              <div key={active} className="screen-swap">
                {active === 'handover' && <HandoverScreen shift="evening" />}
                {active === 'resident' && <ResidentScreen role="nurse" />}
                {active === 'mar' && <MarScreen />}
                {active === 'schedule' && <ScheduleScreen />}
              </div>
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#f4f7f8] via-[#f4f7f8]/90 to-transparent" />
            </AppFrame>
            <div className="relative -mt-7 flex flex-col items-center gap-3 px-4">
              <DemoButton size="md" />
              <p className="text-center text-[0.95rem] text-stone">{g.more}</p>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}

/* ------------------------------------------------------------------ Rôles */

const ROLES: Role[] = ['prepose', 'nurse', 'manager'];

function Teams() {
  const m = useMessages();
  const t = m.home.teams;
  const [role, setRole] = useState<Role>('prepose');
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const i = ROLES.indexOf(role) + (e.key === 'ArrowRight' ? 1 : -1);
    const next = ROLES[(i + ROLES.length) % ROLES.length]!;
    setRole(next);
    (e.currentTarget.querySelector(`[data-role="${next}"]`) as HTMLElement | null)?.focus();
  };
  return (
    <section aria-labelledby="teams-title" className="bg-white py-24 sm:py-32">
      <Container className="grid items-start gap-12 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <SectionHeading id="teams-title" title={t.title} intro={t.intro} />
          <div role="radiogroup" aria-label={t.rolesLabel} onKeyDown={onKey} className="mt-10 space-y-2" data-reveal>
            {ROLES.map((r) => {
              const active = r === role;
              return (
                <button key={r} type="button" role="radio" aria-checked={active} tabIndex={active ? 0 : -1} data-role={r}
                  onClick={() => setRole(r)}
                  className={cx('block w-full rounded-2xl border p-5 text-left transition-[border-color,background-color] duration-300',
                    active ? 'border-teal bg-teal-wash/60' : 'border-line hover:border-stone/40')}>
                  <span className="flex items-center justify-between gap-3">
                    <span className="heading text-[1.3rem] text-navy">{t.roles[r].name}</span>
                    <span className={cx('flex size-5 items-center justify-center rounded-full border-2 transition-colors',
                      active ? 'border-teal bg-teal' : 'border-line')}>
                      {active && <span className="size-2 rounded-full bg-white" />}
                    </span>
                  </span>
                  <span className="mt-2 block text-[0.975rem] text-stone">{t.roles[r].body}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="lg:col-span-7 lg:pt-4" data-reveal="scale">
          <AppFrame active="residents" label={`${m.mock.resident.name} · ${t.roles[role].name}`} bodyClassName="min-h-[26rem]">
            <div key={role} className="screen-swap"><ResidentScreen role={role} /></div>
          </AppFrame>
        </div>
      </Container>
    </section>
  );
}

/* --------------------------------------------------------------- Sécurité */

function Security() {
  const m = useMessages();
  const s = m.home.security;
  const icons: IconName[] = ['shield', 'history', 'key', 'device'];
  return (
    <section aria-labelledby="security-title" className="bg-navy-deep py-24 text-white sm:py-32">
      <Container className="grid gap-14 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <SectionHeading id="security-title" title={s.title} intro={s.intro} tone="dark" />
          <SiteLink page="security" className="btn btn-ghost mt-9 text-white" data-reveal>{m.common.cta.security}</SiteLink>
        </div>
        <ul className="grid gap-px overflow-hidden rounded-3xl bg-white/10 sm:grid-cols-2 lg:col-span-7" data-reveal>
          {s.items.map((item, i) => (
            <li key={item.title} className="bg-navy-deep p-7 sm:p-8">
              <Icon name={icons[i]!} className="size-7 text-teal-bright" strokeWidth={1.6} />
              <h3 className="heading mt-5 text-[1.35rem]">{item.title}</h3>
              <p className="mt-2 text-haze">{item.body}</p>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
