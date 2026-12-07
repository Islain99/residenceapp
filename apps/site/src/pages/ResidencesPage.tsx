// Pour les résidences : RPA et RI, réglages par rôle, bénéfices par profil
import { useId, useState, type KeyboardEvent } from 'react';
import { Container, DemoBand, PageIntro, SectionHeading } from '../components/Blocks';
import { Icon } from '../components/Icon';
import { AppFrame } from '../components/product/AppFrame';
import { useMessages } from '../i18n';
import { cx } from '../lib/cx';

type Kind = 'rpa' | 'ri';
const KINDS: Kind[] = ['rpa', 'ri'];

export function ResidencesPage() {
  const m = useMessages();
  const r = m.residences;
  const [kind, setKind] = useState<Kind>('rpa');
  const base = useId();
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next = kind === 'rpa' ? 'ri' : 'rpa';
    setKind(next);
    document.getElementById(`${base}-${next}`)?.focus();
  };
  const t = r.types[kind];
  return (
    <>
      <PageIntro title={r.title} intro={r.intro} />

      <section aria-label={r.typesLabel} className="bg-white py-20 sm:py-28">
        <Container>
          <div role="tablist" aria-label={r.typesLabel} onKeyDown={onKey}
            className="inline-grid grid-cols-2 gap-1 rounded-full bg-paper p-1.5 ring-1 ring-line" data-reveal>
            {KINDS.map((k) => (
              <button key={k} id={`${base}-${k}`} type="button" role="tab" aria-selected={k === kind}
                aria-controls={`${base}-panel`} tabIndex={k === kind ? 0 : -1} onClick={() => setKind(k)}
                className={cx('rounded-full px-5 py-2.5 text-[0.95rem] font-semibold transition-colors duration-300 sm:px-7',
                  k === kind ? 'bg-navy text-white shadow' : 'text-stone hover:text-ink')}>
                <span className="sm:hidden">{r.types[k].short}</span>
                <span className="hidden sm:inline">{r.types[k].name}</span>
              </button>
            ))}
          </div>

          <div id={`${base}-panel`} role="tabpanel" aria-labelledby={`${base}-${kind}`}
            className="mt-12 grid gap-10 lg:grid-cols-12">
            <div key={kind} className="screen-swap lg:col-span-5">
              <p className="font-display text-[5.5rem] font-bold leading-none text-teal [font-stretch:78%] sm:text-[7rem]" aria-hidden="true">{t.short}</p>
              <h2 className="heading mt-4 text-[clamp(1.9rem,3vw,2.6rem)] text-navy">{t.name}</h2>
              <p className="lede mt-4 text-stone">{t.body}</p>
            </div>
            <ul key={`${kind}-points`} className="screen-swap grid content-start gap-4 lg:col-span-6 lg:col-start-7 lg:pt-6">
              {t.points.map((point, i) => (
                <li key={point} className="flex items-start gap-4 rounded-2xl bg-paper p-5" style={{ animationDelay: `${80 + i * 70}ms` }}>
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white text-teal-ink ring-1 ring-line">
                    <Icon name="check" className="size-4" strokeWidth={2.4} />
                  </span>
                  <span className="pt-1.5 text-[1.05rem] text-ink">{point}</span>
                </li>
              ))}
            </ul>
          </div>
        </Container>
      </section>

      <section aria-labelledby="adapt-title" className="bg-paper py-20 sm:py-28">
        <Container className="grid items-center gap-12 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <SectionHeading id="adapt-title" title={r.adapt.title} intro={r.adapt.body} />
          </div>
          <div className="lg:col-span-7" data-reveal="scale">
            <SettingsScreen />
          </div>
        </Container>
      </section>

      <section aria-labelledby="profiles-title" className="bg-white py-20 sm:py-28">
        <Container>
          <SectionHeading id="profiles-title" title={r.profilesTitle} />
          <ul className="mt-12">
            {r.profiles.map((p) => (
              <li key={p.role} data-reveal
                className="grid gap-3 border-t border-line py-9 md:grid-cols-12 md:gap-8">
                <p className="font-display text-[1.05rem] font-semibold text-teal-ink md:col-span-3 md:pt-2">{p.role}</p>
                <h3 className="heading text-[clamp(1.6rem,2.6vw,2.2rem)] text-navy md:col-span-5">{p.gain}</h3>
                <p className="text-stone md:col-span-4 md:pt-2">{p.body}</p>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      <section aria-labelledby="multi-title" className="bg-navy py-16 text-white sm:py-20">
        <Container className="grid items-center gap-6 md:grid-cols-12">
          <span className="flex size-14 items-center justify-center rounded-2xl bg-white/10 md:col-span-1">
            <Icon name="residents" className="size-7 text-teal-bright" />
          </span>
          <div className="md:col-span-10" data-reveal>
            <h2 id="multi-title" className="heading text-[1.9rem]">{r.multi.title}</h2>
            <p className="mt-2 max-w-3xl text-haze">{r.multi.body}</p>
          </div>
        </Container>
      </section>

      <DemoBand />
    </>
  );
}

// Écran des fonctionnalités de la résidence : un niveau par module et par rôle
const LEVELS: ('hidden' | 'read' | 'full')[][] = [
  ['full', 'full', 'full'],
  ['full', 'full', 'full'],
  ['hidden', 'full', 'full'],
  ['read', 'full', 'full'],
  ['read', 'read', 'full'],
  ['full', 'full', 'full'],
];

function SettingsScreen() {
  const f = useMessages().mock.features;
  const roles = ['prepose', 'nurse', 'manager'] as const;
  const style = {
    hidden: 'bg-[#eef2f4] text-stone',
    read: 'bg-[#e5eef6] text-navy',
    full: 'bg-teal-wash text-teal-ink',
  };
  return (
    <AppFrame active="admin" label={f.title}>
      <div className="p-4 md:p-5">
        <p className="font-display text-[19px] font-bold leading-tight [font-stretch:88%]">{f.title}</p>
        <div className="mt-4 overflow-x-auto rounded-xl bg-white ring-1 ring-[#e3eaed]">
          <table className="w-full min-w-[26rem] text-[12px]">
            <thead>
              <tr className="text-stone">
                <th className="p-3 text-left font-semibold" />
                {roles.map((r) => <th key={r} className="p-3 text-left font-semibold">{f.roles[r]}</th>)}
              </tr>
            </thead>
            <tbody>
              {f.modules.map((mod, i) => (
                <tr key={mod} className="border-t border-[#eef2f4]">
                  <th className="p-3 text-left font-semibold text-ink">{mod}</th>
                  {LEVELS[i]!.map((lvl, j) => (
                    <td key={j} className="p-2">
                      <span className={cx('inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold', style[lvl])}>{f.levels[lvl]}</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppFrame>
  );
}
