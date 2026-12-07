// Routes du site : les mêmes pages en français (racine) et en anglais (/en).
import type { RouteObject } from 'react-router';
import { Layout } from './components/Layout';
import { NotFound } from './pages/NotFound';
import { ContactPage } from './pages/ContactPage';
import { HomePage } from './pages/HomePage';
import { PlatformPage } from './pages/PlatformPage';
import { ResidencesPage } from './pages/ResidencesPage';
import { SecurityPage } from './pages/SecurityPage';
import { segmentOf, type Lang, type PageId } from './lib/pages';

const ELEMENTS: Record<PageId, React.ReactNode> = {
  home: <HomePage />,
  platform: <PlatformPage />,
  residences: <ResidencesPage />,
  security: <SecurityPage />,
  contact: <ContactPage />,
};

function children(lang: Lang): RouteObject[] {
  return [
    ...(Object.keys(ELEMENTS) as PageId[]).map((page): RouteObject =>
      page === 'home' ? { index: true, element: ELEMENTS.home } : { path: segmentOf(page, lang), element: ELEMENTS[page] }),
    { path: '*', element: <NotFound /> },
  ];
}

export const routes: RouteObject[] = [
  { path: '/en', element: <Layout lang="en" />, children: children('en') },
  { path: '/', element: <Layout lang="fr" />, children: children('fr') },
];
