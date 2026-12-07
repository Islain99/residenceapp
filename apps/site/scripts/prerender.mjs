// Pré-rendu : écrit le HTML complet de chaque page, dans chaque langue
// (dist/index.html, dist/plateforme/index.html, dist/en/platform/index.html…),
// une page 404 par langue, sitemap.xml et robots.txt. Les moteurs de recherche
// lisent tout le contenu sans exécuter de JavaScript ; React reprend ensuite
// la page dans le navigateur.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const ssr = await import(pathToFileURL(join(root, 'dist-ssr', 'entry-server.js')).href);
const template = readFileSync(join(dist, 'index.html'), 'utf8');

// Polices du texte et des titres : chargées avant le premier affichage
const fonts = readdirSync(join(dist, 'assets'))
  .filter((f) => /^(bricolage-grotesque-latin-wdth|instrument-sans-latin-wght)-normal.*\.woff2$/.test(f))
  .map((f) => `<link rel="preload" href="/assets/${f}" as="font" type="font/woff2" crossorigin />`);
// Les éléments à faire apparaître au défilement restent visibles sans JavaScript
const jsFlag = `<script>document.documentElement.classList.add('js')</script>`;

async function write(path, file) {
  const { html, head, lang } = await ssr.render(path);
  const page = template
    .replace('<html lang="fr-CA">', `<html lang="${lang === 'en' ? 'en-CA' : 'fr-CA'}">`)
    .replace('<!--app-head-->', [jsFlag, ...fonts, head].join('\n    '))
    .replace('<!--app-html-->', html);
  const out = join(dist, file);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, page);
  console.log(`  ${path.padEnd(22)} → ${file}`);
}

for (const path of ssr.paths) {
  await write(path, path === '/' ? 'index.html' : join(path.slice(1), 'index.html'));
}
await write('/404', '404.html');
await write('/en/404', join('en', '404.html'));

// Plan du site et robots : seulement si l'adresse publique est connue
const site = ssr.siteUrl;
if (site) {
  const urls = ssr.paths.map((p) => `  <url><loc>${site}${p}</loc></url>`).join('\n');
  writeFileSync(join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
  writeFileSync(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${site}/sitemap.xml\n`);
} else {
  writeFileSync(join(dist, 'robots.txt'), 'User-agent: *\nAllow: /\n');
  console.warn('  VITE_SITE_URL absent : ni sitemap.xml ni adresses canoniques (voir README).');
}

rmSync(join(root, 'dist-ssr'), { recursive: true, force: true });
console.log('Pré-rendu terminé.');
