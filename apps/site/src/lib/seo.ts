// Balises de référencement d'une page : titre, description, adresse
// canonique, versions dans l'autre langue (hreflang), Open Graph et données
// structurées. Utilisé au pré-rendu (HTML statique) et dans le navigateur
// quand on change de page.
import { messagesOf } from '../i18n';
import { LANGS, pathOf, type Lang, type PageId } from './pages';

export const SITE_URL = (import.meta.env.VITE_SITE_URL ?? '').replace(/\/+$/, '');

export interface HeadData {
  lang: Lang;
  title: string;
  description: string;
  canonical: string | null;
  alternates: { hreflang: string; href: string }[];
}

const abs = (path: string) => (SITE_URL ? SITE_URL + path : null);

export function headFor(page: PageId | null, lang: Lang): HeadData {
  const seo = messagesOf(lang).common.seo;
  const entry = page ? seo[page] : seo.notFound;
  const alternates: HeadData['alternates'] = [];
  if (page && SITE_URL) {
    for (const l of LANGS) alternates.push({ hreflang: l === 'fr' ? 'fr-CA' : 'en-CA', href: SITE_URL + pathOf(page, l) });
    alternates.push({ hreflang: 'x-default', href: SITE_URL + pathOf(page, 'fr') });
  }
  return {
    lang,
    title: entry.title,
    description: entry.description,
    canonical: page ? abs(pathOf(page, lang)) : null,
    alternates,
  };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Balises HTML pour le pré-rendu
export function headHtml(head: HeadData, page: PageId | null): string {
  const tags = [
    `<title>${esc(head.title)}</title>`,
    `<meta name="description" content="${esc(head.description)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Havria" />`,
    `<meta property="og:title" content="${esc(head.title)}" />`,
    `<meta property="og:description" content="${esc(head.description)}" />`,
    `<meta property="og:locale" content="${head.lang === 'en' ? 'en_CA' : 'fr_CA'}" />`,
    `<meta name="twitter:card" content="summary" />`,
  ];
  if (!page) tags.push('<meta name="robots" content="noindex" />');
  if (head.canonical) {
    tags.push(`<link rel="canonical" href="${esc(head.canonical)}" />`, `<meta property="og:url" content="${esc(head.canonical)}" />`);
    tags.push(`<meta property="og:image" content="${esc(SITE_URL)}/havria-og.png" />`);
  }
  for (const a of head.alternates) tags.push(`<link rel="alternate" hreflang="${a.hreflang}" href="${esc(a.href)}" />`);
  if (page === 'home') tags.push(`<script type="application/ld+json">${JSON.stringify(structuredData(head.lang)).replace(/</g, '\\u003c')}</script>`);
  return tags.join('\n    ');
}

// Données structurées (schema.org) de l'accueil : l'organisation et le logiciel.
// Ni prix ni avis : rien qui ne soit vérifiable.
function structuredData(lang: Lang) {
  const m = messagesOf(lang).common;
  const url = SITE_URL ? SITE_URL + pathOf('home', lang) : undefined;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Organization', name: 'Havria', ...(url && { url, logo: `${SITE_URL}/havria-mark.webp` }) },
      {
        '@type': 'SoftwareApplication',
        name: 'Havria',
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        inLanguage: ['fr-CA', 'en-CA'],
        description: m.seo.home.description,
        ...(url && { url }),
      },
    ],
  };
}

// Navigateur : met à jour la tête du document après un changement de page
export function applyHead(head: HeadData) {
  document.title = head.title;
  document.documentElement.lang = head.lang === 'en' ? 'en-CA' : 'fr-CA';
  const set = (selector: string, attr: string, value: string) => {
    const el = document.head.querySelector(selector);
    if (el) el.setAttribute(attr, value);
  };
  set('meta[name="description"]', 'content', head.description);
  set('meta[property="og:title"]', 'content', head.title);
  set('meta[property="og:description"]', 'content', head.description);
  if (head.canonical) set('link[rel="canonical"]', 'href', head.canonical);
}
