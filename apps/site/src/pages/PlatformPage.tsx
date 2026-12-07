// Plateforme : les quatre grands domaines de Havria, chacun avec un aperçu.
// Pas de catalogue complet : le détail se découvre en démonstration.
import { Container, DemoBand, PageIntro } from '../components/Blocks';
import { Icon, type IconName } from '../components/Icon';
import { AppFrame, type ScreenNav } from '../components/product/AppFrame';
import { MessagesScreen, PushCard, ResidentScreen, ScheduleScreen, StatsScreen } from '../components/product/Screens';
import { useMessages } from '../i18n';
import { asset } from '../lib/asset';
import { cx } from '../lib/cx';

const AREA: Record<string, { icon: IconName; nav: ScreenNav; screen: React.ReactNode }> = {
  communication: { icon: 'messages', nav: 'messages', screen: <MessagesScreen /> },
  residents: { icon: 'residents', nav: 'residents', screen: <ResidentScreen role="nurse" /> },
  staff: { icon: 'horaires', nav: 'schedule', screen: <ScheduleScreen /> },
  compliance: { icon: 'statistiques', nav: 'statistics', screen: <StatsScreen /> },
};

export function PlatformPage() {
  const m = useMessages();
  const p = m.platform;
  return (
    <>
      <PageIntro title={p.title} intro={p.intro}>
        <nav aria-label={p.areasLabel}>
          <ul className="flex flex-wrap gap-2">
            {p.areas.map((a) => (
              <li key={a.id}>
                <a href={`#${a.id}`}
                  className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2.5 text-[0.95rem] font-medium text-navy ring-1 ring-line transition-[box-shadow,background-color] hover:ring-navy/40">
                  <Icon name={AREA[a.id]!.icon} className="size-[1.1rem] text-teal-ink" />
                  {a.name}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </PageIntro>

      {p.areas.map((area, i) => {
        const conf = AREA[area.id]!;
        const flip = i % 2 === 1;
        return (
          <section key={area.id} id={area.id} aria-labelledby={`${area.id}-title`}
            className={cx('py-20 sm:py-28', i % 2 === 0 ? 'bg-white' : 'bg-paper')}>
            <Container className="grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
              <div className={cx('lg:col-span-5', flip && 'lg:order-2 lg:col-start-8')} data-reveal>
                <span className="flex size-12 items-center justify-center rounded-2xl bg-navy text-white">
                  <Icon name={conf.icon} className="size-6" />
                </span>
                <h2 id={`${area.id}-title`} className="heading mt-6 text-[clamp(2rem,3.4vw,2.9rem)] text-navy">{area.name}</h2>
                <p className="lede mt-4 text-stone">{area.pitch}</p>
                <ul className="mt-8 space-y-4">
                  {area.points.map((point) => (
                    <li key={point} className="flex gap-3">
                      <span className="mt-1 flex size-5 shrink-0 items-center justify-center rounded-full bg-teal-wash text-teal-ink">
                        <Icon name="check" className="size-3.5" strokeWidth={2.6} />
                      </span>
                      <span className="text-ink/90">{point}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className={cx('lg:col-span-7', flip && 'lg:order-1 lg:col-start-1')} data-reveal="scale">
                <AppFrame active={conf.nav} label={area.name} bodyClassName="h-[25rem] overflow-hidden sm:h-[27rem]">
                  {conf.screen}
                  <div className={cx('pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t to-transparent', 'from-[#f4f7f8]')} />
                </AppFrame>
              </div>
            </Container>
          </section>
        );
      })}

      <section aria-labelledby="everywhere-title" className="overflow-hidden bg-navy py-20 text-white sm:py-28">
        <Container className="grid items-center gap-14 lg:grid-cols-12">
          <div className="lg:col-span-6" data-reveal>
            <h2 id="everywhere-title" className="heading text-[clamp(2rem,3.4vw,2.9rem)]">{p.everywhere.title}</h2>
            <p className="lede mt-5 text-haze">{p.everywhere.body}</p>
            <ul className="mt-8 flex flex-wrap gap-2">
              {p.everywhere.points.map((point) => (
                <li key={point} className="rounded-full bg-white/8 px-4 py-2 text-[0.95rem] ring-1 ring-white/15">{point}</li>
              ))}
            </ul>
          </div>
          <div className="relative flex justify-center lg:col-span-6" data-reveal="scale">
            <Phone />
          </div>
        </Container>
      </section>

      <DemoBand title={p.demoHook.title} body={p.demoHook.body} />
    </>
  );
}

// Téléphone stylisé : écran verrouillé avec une notification Havria
function Phone() {
  const m = useMessages();
  return (
    <div className="relative">
      <div aria-hidden="true" className="relative h-[30rem] w-[15.5rem] rounded-[2.6rem] bg-[#061325] p-2.5 shadow-[0_40px_80px_-30px_rgb(0_0_0/0.7),0_0_0_1px_rgb(255_255_255/0.08)]">
        <div className="relative h-full overflow-hidden rounded-[2.1rem] bg-[radial-gradient(120%_80%_at_30%_10%,#14507f,#0a2547_55%,#061a33)]">
          <div className="absolute left-1/2 top-2.5 h-5 w-20 -translate-x-1/2 rounded-full bg-black/80" />
          <p className="pt-16 text-center font-display text-[3.4rem] font-semibold leading-none text-white/90 [font-stretch:80%]">22:41</p>
          <img src={asset('logo-dark.png')} alt="" width={56} height={56} className="mx-auto mt-6 size-14 opacity-25" />
        </div>
      </div>
      <PushCard className="absolute left-1/2 top-[13.5rem] w-[17.5rem] -translate-x-1/2" />
      <span className="sr-only">{m.mock.push.caption}</span>
    </div>
  );
}
