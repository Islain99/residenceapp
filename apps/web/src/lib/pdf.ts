// PDF.js, chargé seulement à l'ouverture d'un document (components/trainings/
// PdfReader.tsx). Version « legacy » : aussi pour les tablettes moins récentes.
// Tout est servi par l'application ; aucun document n'est envoyé à un tiers.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

// Décodeurs d'images (pages numérisées) et polices de base des PDF qui ne les
// contiennent pas : fichiers versionnés par Vite, téléchargés au besoin.
const RESOURCES = Object.fromEntries(
  Object.entries({
    ...import.meta.glob<string>('/node_modules/pdfjs-dist/wasm/{jbig2,openjpeg,qcms_bg}.wasm', { query: '?url', import: 'default', eager: true }),
    ...import.meta.glob<string>('/node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}', { query: '?url', import: 'default', eager: true }),
  }).map(([path, url]) => [path.split('/').pop()!, url]),
);

class ResourceFactory {
  async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
    const url = RESOURCES[filename];
    const response = url ? await fetch(url) : null;
    if (!response?.ok) throw new Error(`PDF.js : ${filename} introuvable`);
    return new Uint8Array(await response.arrayBuffer());
  }
}

export const openPdf = (url: string) => pdfjs.getDocument({
  url,
  BinaryDataFactory: ResourceFactory,
  useWorkerFetch: false,
  // Adresses non utilisées (voir ResourceFactory), mais PDF.js exige qu'elles existent
  wasmUrl: '/', standardFontDataUrl: '/',
});

export const { TextLayer } = pdfjs;
export type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
