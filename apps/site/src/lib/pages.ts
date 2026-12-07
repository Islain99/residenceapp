// Pages du site et leurs adresses dans chaque langue. Le français est servi à
// la racine (langue par défaut, Charte de la langue française), l'anglais sous
// /en. Une seule source pour le routeur, les liens, le changement de langue,
// le pré-rendu et le plan du site (sitemap.xml).
export type Lang = 'fr' | 'en';
export const LANGS: Lang[] = ['fr', 'en'];

export type PageId = 'home' | 'platform' | 'residences' | 'security' | 'contact';

export const PAGES: Record<PageId, Record<Lang, string>> = {
  home: { fr: '/', en: '/en' },
  platform: { fr: '/plateforme', en: '/en/platform' },
  residences: { fr: '/residences', en: '/en/residences' },
  security: { fr: '/securite', en: '/en/security' },
  contact: { fr: '/demonstration', en: '/en/demo' },
};

export const PAGE_IDS = Object.keys(PAGES) as PageId[];

export const pathOf = (page: PageId, lang: Lang) => PAGES[page][lang];

export const langOfPath = (pathname: string): Lang =>
  pathname === '/en' || pathname.startsWith('/en/') ? 'en' : 'fr';

// Page correspondant à une adresse (sans la barre finale), ou null (404)
export function pageOfPath(pathname: string): PageId | null {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return PAGE_IDS.find((id) => PAGES[id].fr === clean || PAGES[id].en === clean) ?? null;
}

// Segment de route relatif à la racine de la langue ('' pour l'accueil)
export const segmentOf = (page: PageId, lang: Lang) =>
  PAGES[page][lang].replace(lang === 'en' ? /^\/en\/?/ : /^\//, '');
