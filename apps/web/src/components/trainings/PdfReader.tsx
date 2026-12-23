// Lecteur PDF des formations : pages continues, numéro de page, zoom, plein
// écran. Même rendu partout (l'aperçu PDF du navigateur ne montre rien sur
// Android et une seule page sur iPhone). Le texte reste sélectionnable et lisible
// par un lecteur d'écran. Chargé à la demande (PDF.js est lourd).
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cx } from '../../lib/cx';
import { openPdf, TextLayer, type PDFDocumentProxy, type PDFPageProxy } from '../../lib/pdf';
import { useFullscreen } from '../../lib/useFullscreen';
import { Spinner } from '../ui';
import { PlayerIcon, type PlayerIconName } from './PlayerIcon';

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];   // 1 : largeur du lecteur
const MAX_WIDTH = 900;                            // page à 100 % sur grand écran
const MAX_PIXELS = 12_000_000;                    // limite d'un canevas sur iPhone, avec marge

export default function PdfReader({ url, title, onFailed }: { url: string; title: string; onFailed: () => void }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [ratio, setRatio] = useState(1.414);       // hauteur / largeur de la première page
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(1);
  const full = useFullscreen(box);
  const failed = useRef(onFailed);
  useEffect(() => { failed.current = onFailed; });

  useEffect(() => {
    let alive = true;
    const task = openPdf(url);
    task.promise.then(async (opened) => {
      const { width: w, height: h } = (await opened.getPage(1)).getViewport({ scale: 1 });
      if (!alive) return;
      setRatio(h / w);
      setDoc(opened);
    }).catch(() => { if (alive) failed.current(); });
    return () => { alive = false; void task.destroy(); };
  }, [url]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const count = doc?.numPages ?? 0;
  const pageWidth = Math.floor(Math.min(MAX_WIDTH, Math.max(0, width - 24)) * zoom);

  // Zoom : la même page reste en haut du lecteur
  const anchor = useRef(1);
  useEffect(() => { anchor.current = page; }, [page]);
  useEffect(() => { scrollTo(anchor.current, 'instant'); }, [pageWidth]);

  function scrollTo(n: number, behavior: ScrollBehavior = 'smooth') {
    const el = scroller.current;
    const target = el?.querySelector<HTMLElement>(`[data-page="${n}"]`);
    if (el && target) el.scrollTo({ top: target.offsetTop - 12, behavior });
  }

  // Page lue : celle qui occupe le haut du tiers central ; la dernière tout en bas
  const onScroll = () => {
    const el = scroller.current;
    if (!el || !count) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 4) { setPage(count); return; }
    const line = el.scrollTop + el.clientHeight / 3;
    let current = 1;
    for (const p of el.querySelectorAll<HTMLElement>('[data-page]')) {
      if (p.offsetTop > line) break;
      current = Number(p.dataset.page);
    }
    setPage(current);
  };

  const step = ZOOMS.indexOf(zoom);
  return (
    <div ref={box} className="flex h-[75dvh] min-h-96 flex-col bg-sunken">
      <div className="flex items-center gap-1 border-b border-line bg-surface px-2 py-1 sm:px-3">
        <Tool icon="up" label={t('trainings.reader.previous')} disabled={page <= 1} onClick={() => scrollTo(page - 1)} />
        <Tool icon="down" label={t('trainings.reader.next')} disabled={page >= count} onClick={() => scrollTo(page + 1)} />
        <span aria-live="polite" className="px-1 text-sm whitespace-nowrap tabular-nums">{count > 0 && t('trainings.reader.page', { page, count })}</span>
        <span className="flex-1" />
        <Tool icon="minus" label={t('trainings.reader.zoomOut')} disabled={step <= 0} onClick={() => setZoom(ZOOMS[step - 1]!)} />
        <button type="button" onClick={() => setZoom(1)} aria-label={t('trainings.reader.zoomReset', { zoom: Math.round(zoom * 100) })}
          className="hidden min-h-11 min-w-14 rounded-full text-sm font-medium tabular-nums hover:bg-sunken sm:block">
          {Math.round(zoom * 100)} %
        </button>
        <Tool icon="plus" label={t('trainings.reader.zoomIn')} disabled={step >= ZOOMS.length - 1} onClick={() => setZoom(ZOOMS[step + 1]!)} />
        {full.supported && (
          <Tool icon={full.active ? 'reduce' : 'expand'} label={full.active ? t('trainings.player.exitFullscreen') : t('trainings.player.fullscreen')} onClick={full.toggle} />
        )}
      </div>
      <div aria-hidden className="h-1 bg-sunken">
        <div className="h-full bg-chart transition-[width] duration-300" style={{ width: `${count ? (page / count) * 100 : 0}%` }} />
      </div>
      <div ref={scroller} onScroll={onScroll} tabIndex={0} role="region" aria-label={title} className="relative min-h-0 flex-1 overflow-auto p-3 focus-visible:-outline-offset-2">
        {!doc && <p className="flex h-full items-center justify-center gap-2 text-sm text-muted"><Spinner small /> {t('trainings.view.loading')}</p>}
        {doc && pageWidth > 0 && (
          <div className="mx-auto flex w-max flex-col gap-3">
            {Array.from({ length: count }, (_, i) => <PdfPage key={i} doc={doc} number={i + 1} width={pageWidth} ratio={ratio} root={scroller} />)}
          </div>
        )}
      </div>
    </div>
  );
}

// Une page : dessinée à l'approche de l'écran, effacée loin de lui (mémoire)
function PdfPage({ doc, number, width, ratio, root }: {
  doc: PDFDocumentProxy; number: number; width: number; ratio: number; root: React.RefObject<HTMLDivElement | null>;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [page, setPage] = useState<PDFPageProxy | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setNear(entry!.isIntersecting), { root: root.current, rootMargin: '100% 0px' });
    observer.observe(holder.current!);
    return () => observer.disconnect();
  }, [root]);

  useEffect(() => {
    if (!near || page) return;
    let alive = true;
    doc.getPage(number).then((p) => { if (alive) setPage(p); }, () => undefined);
    return () => { alive = false; };
  }, [near, page, doc, number]);

  useEffect(() => {
    const el = holder.current;
    if (!near || !page || !el) return;
    const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
    const density = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS / (viewport.width * viewport.height)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width * density);
    canvas.height = Math.floor(viewport.height * density);
    canvas.setAttribute('aria-hidden', 'true');
    const text = document.createElement('div');
    text.className = 'pdf-text';
    text.style.setProperty('--total-scale-factor', String(viewport.scale));
    el.replaceChildren(canvas, text);

    const drawing = page.render({ canvas, viewport, transform: [density, 0, 0, density, 0, 0] });
    const layer = new TextLayer({ textContentSource: page.streamTextContent(), container: text, viewport });
    drawing.promise.then(() => setReady(true), () => undefined);   // annulé : zoom ou page éloignée
    layer.render().catch(() => undefined);
    return () => {
      drawing.cancel();
      layer.cancel();
      canvas.width = 0;   // libère la mémoire tout de suite (Safari)
      el.replaceChildren();
      setReady(false);
    };
  }, [near, page, width]);

  const size = page?.getViewport({ scale: 1 });
  return (
    <div data-page={number} style={{ width, height: Math.floor(width * (size ? size.height / size.width : ratio)) }}
      className={cx('pdf-page relative overflow-hidden rounded-sm bg-white shadow-card', !ready && 'animate-pulse')}>
      <div ref={holder} className="absolute inset-0" />
    </div>
  );
}

function Tool({ icon, label, disabled, onClick }: { icon: PlayerIconName; label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label}
      className="flex size-11 items-center justify-center rounded-full hover:bg-sunken disabled:opacity-35 disabled:hover:bg-transparent">
      <PlayerIcon name={icon} />
    </button>
  );
}
