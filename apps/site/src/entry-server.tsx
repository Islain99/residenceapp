// Pré-rendu (scripts/prerender.mjs) : HTML de chaque page, dans chaque langue.
import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from 'react-router';
import { routes } from './routes';
import { LANGS, PAGES, PAGE_IDS, langOfPath, pageOfPath } from './lib/pages';
import { headFor, headHtml, SITE_URL } from './lib/seo';

const handler = createStaticHandler(routes);

export async function render(path: string) {
  const context = await handler.query(new Request(`http://localhost${path}`));
  if (context instanceof Response) throw new Error(`Redirection inattendue pour ${path}`);
  const router = createStaticRouter(handler.dataRoutes, context);
  const html = renderToString(
    <StrictMode>
      <StaticRouterProvider router={router} context={context} hydrate={false} />
    </StrictMode>,
  );
  const page = pageOfPath(path);
  const lang = langOfPath(path);
  return { html, head: headHtml(headFor(page, lang), page), lang };
}

export const paths = PAGE_IDS.flatMap((id) => LANGS.map((l) => PAGES[id][l]));
export const notFoundPaths = { fr: '/404', en: '/en/404' };
export const siteUrl = SITE_URL;
