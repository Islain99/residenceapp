// Sécurité et confidentialité : les mécanismes réellement en place, groupés
// par question (qui voit quoi, ce qui reste tracé, qui se connecte, Loi 25).
import { Container, DemoBand } from '../components/Blocks';
import { LampContainer } from '../components/ui/lamp';
import { Icon, type IconName } from '../components/Icon';
import { useMessages } from '../i18n';

const ICONS: IconName[][] = [
  ['globe', 'lock', 'document'],
  ['shield', 'lock', 'bell'],
  ['history', 'eye'],
  ['key', 'device'],
  ['download'],
];

export function SecurityPage() {
  const m = useMessages();
  const s = m.security;
  return (
    <>
      {/* En-tête : la lampe éclaire le titre */}
      <header className="bg-navy-deep pt-(--header-h)">
        <LampContainer>
          <div className="max-w-3xl pb-20 pt-[8.5rem] text-center sm:pb-28 sm:pt-[9.5rem]">
            <h1 className="display page-in bg-gradient-to-b from-white to-haze bg-clip-text pb-1 text-[clamp(2.4rem,5.4vw,4.6rem)] text-transparent">
              {s.title}
            </h1>
            <p className="lede page-in mx-auto mt-6 max-w-2xl text-haze [animation-delay:90ms]">{s.intro}</p>
          </div>
        </LampContainer>
      </header>

      <section aria-label={s.title} className="bg-white py-16 sm:py-24">
        <Container className="space-y-20 sm:space-y-24">
          {s.groups.map((group, gi) => (
            <div key={group.name} className="grid gap-10 lg:grid-cols-12">
              <div className="lg:col-span-4" data-reveal>
                <div className="lg:sticky lg:top-28">
                  <h2 className="heading text-[clamp(1.8rem,2.8vw,2.4rem)] text-navy">{group.name}</h2>
                </div>
              </div>
              <ul className="grid gap-4 sm:grid-cols-2 lg:col-span-8">
                {group.items.map((item, i) => (
                  <li key={item.title} data-reveal style={{ ['--reveal-delay' as string]: `${i * 70}ms` }}
                    className="rounded-3xl bg-paper p-7 ring-1 ring-line/60">
                    <span className="flex size-12 items-center justify-center rounded-2xl bg-navy text-teal-bright">
                      <Icon name={ICONS[gi]![i]!} className="size-6" strokeWidth={1.7} />
                    </span>
                    <h3 className="heading mt-5 text-[1.4rem] text-navy">
                      {item.title}
                      {'status' in item && item.status && (
                        <span className="ml-2 inline-block translate-y-[-0.15em] rounded-full bg-lamp-wash px-2.5 py-0.5 align-middle font-sans text-[0.8rem] font-semibold text-[#a65600] ring-1 ring-lamp/30">
                          {item.status}
                        </span>
                      )}
                    </h3>
                    <p className="mt-2 text-stone">{item.body}</p>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </Container>
      </section>

      <aside className="bg-white pb-8">
        <Container>
          <p className="flex max-w-4xl gap-3 rounded-2xl border border-line p-5 text-[0.95rem] text-stone">
            <Icon name="aide" className="mt-0.5 size-5 shrink-0 text-navy" />
            {s.disclaimer}
          </p>
        </Container>
      </aside>

      <DemoBand title={s.demoHook.title} body={s.demoHook.body} />
    </>
  );
}
