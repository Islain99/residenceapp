// Pied de page : toutes les pages du site, le compte, la langue, puis le nom
// Havria en trame de points (HalftoneWordmarkFooter) coupé par le bas de page.
import { useMessages } from '../i18n';
import { CONTACT_EMAIL, LOGIN_URL } from '../lib/config';
import { DemoButton } from './DemoButton';
import { Icon } from './Icon';
import { LanguageSwitch } from './LanguageSwitch';
import { Logo } from './Logo';
import { SiteLink } from './SiteLink';
import HalftoneWordmarkFooter from './ui/halftone-wordmark-footer';

// Année affichée : celle de la génération du site
const YEAR = new Date().getFullYear();

const toTop = () => {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
};

export function Footer() {
  const m = useMessages().common;
  const linkClass = 'text-haze transition-colors hover:text-white';
  return (
    <HalftoneWordmarkFooter wordmark="Havria" className="text-white">
      <div className="mx-auto grid max-w-[84rem] gap-12 px-5 pb-10 pt-16 sm:px-8 md:grid-cols-12">
        <div className="md:col-span-5">
          <SiteLink page="home" aria-label={m.nav.homeLink} className="inline-block rounded-lg">
            <Logo tone="dark" />
          </SiteLink>
          <p className="mt-5 max-w-sm text-[0.975rem] text-haze">{m.footer.tagline}</p>
          <div className="mt-7"><DemoButton size="md" tone="dark" /></div>
        </div>

        <nav aria-label={m.footer.product} className="md:col-span-3 md:col-start-7">
          <h2 className="text-sm font-semibold text-white">{m.footer.product}</h2>
          <ul className="mt-4 space-y-3 text-[0.975rem]">
            <li><SiteLink page="platform" className={linkClass}>{m.nav.platform}</SiteLink></li>
            <li><SiteLink page="residences" className={linkClass}>{m.nav.residences}</SiteLink></li>
            <li><SiteLink page="security" className={linkClass}>{m.nav.security}</SiteLink></li>
          </ul>
        </nav>

        <nav aria-label={m.footer.company} className="md:col-span-3">
          <h2 className="text-sm font-semibold text-white">{m.footer.company}</h2>
          <ul className="mt-4 space-y-3 text-[0.975rem]">
            <li><SiteLink page="contact" className={linkClass}>{m.cta.demo}</SiteLink></li>
            <li><SiteLink page="contact" hash="formulaire" className={linkClass}>{m.cta.contact}</SiteLink></li>
            <li><a href={LOGIN_URL} className={linkClass}>{m.cta.account}</a></li>
            {CONTACT_EMAIL && <li><a href={`mailto:${CONTACT_EMAIL}`} className={linkClass}>{m.footer.email}</a></li>}
          </ul>
        </nav>
      </div>

      <div className="mx-auto max-w-[84rem] px-5 sm:px-8">
        <div className="flex flex-col gap-4 border-t border-white/10 pb-2 pt-6 text-sm text-haze md:flex-row md:items-center md:justify-between">
          <p className="flex items-center gap-2">
            <Icon name="device" className="size-4 shrink-0" />
            {m.footer.pwa}
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <LanguageSwitch tone="dark" className="-mx-3" />
            <p suppressHydrationWarning>© {YEAR} {m.footer.rights}</p>
            <button type="button" onClick={toTop}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-haze transition-colors hover:bg-white/5 hover:text-white">
              {m.footer.backToTop}
              <Icon name="chevron" className="size-4 -rotate-90" />
            </button>
          </div>
        </div>
      </div>
    </HalftoneWordmarkFooter>
  );
}
