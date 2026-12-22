// Attestation de réussite d'une formation (PDF, une page, format Lettre).
// Polices standard du PDF (Helvetica, encodage WinAnsi : accents français
// compris) : aucun fichier de police à embarquer.
import { PDFDocument, rgb, StandardFonts, type PDFFont } from 'pdf-lib';

export interface CertificateData {
  locale: 'fr' | 'en';
  person: string;
  training: string;
  residence: string;
  completedAt: Date;
  expiresAt: Date | null;
  score: number | null;
  external: boolean;
  code: string;
  timezone: string;
}

const TEXT = {
  fr: {
    title: 'Attestation de formation',
    certify: 'Nous attestons que',
    completed: 'a réussi la formation',
    externalCompleted: 'a suivi la formation',
    on: (d: string) => `le ${d}`,
    score: (n: number) => `Résultat au questionnaire : ${n} %`,
    valid: (d: string) => `Valable jusqu’au ${d}`,
    noExpiry: 'Sans date d’expiration',
    external: 'Formation suivie à l’extérieur, inscrite par la direction de la résidence.',
    code: (c: string) => `Code de vérification : ${c}`,
  },
  en: {
    title: 'Training certificate',
    certify: 'This certifies that',
    completed: 'has successfully completed',
    externalCompleted: 'has completed',
    on: (d: string) => `on ${d}`,
    score: (n: number) => `Quiz result: ${n}%`,
    valid: (d: string) => `Valid until ${d}`,
    noExpiry: 'No expiry date',
    external: 'Training taken outside the residence, recorded by its management.',
    code: (c: string) => `Verification code: ${c}`,
  },
};

// Caractères hors WinAnsi (emoji, guillemets rares) : remplacés
const safe = (text: string) => text.replace(/[’‘]/g, '\'').replace(/[“”]/g, '"').replace(/[–—]/g, '-')
  .replace(/[^\x20-\x7e -ÿŒœŸ€]/g, '?');

export async function certificatePdf(d: CertificateData): Promise<Uint8Array> {
  const t = TEXT[d.locale];
  const date = (value: Date) => value.toLocaleDateString(d.locale === 'fr' ? 'fr-CA' : 'en-CA',
    { year: 'numeric', month: 'long', day: 'numeric', timeZone: d.timezone });
  const pdf = await PDFDocument.create();
  pdf.setTitle(safe(`${t.title} - ${d.training}`));
  pdf.setAuthor(safe(d.residence));
  pdf.setProducer('Havria');
  const page = pdf.addPage([792, 612]);            // Lettre, paysage
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const teal = rgb(0.05, 0.47, 0.43);
  const ink = rgb(0.12, 0.14, 0.16);
  const muted = rgb(0.42, 0.45, 0.48);
  const { width } = page.getSize();

  page.drawRectangle({ x: 24, y: 24, width: width - 48, height: 564, borderColor: teal, borderWidth: 2 });
  page.drawRectangle({ x: 32, y: 32, width: width - 64, height: 548, borderColor: teal, borderWidth: 0.5 });

  const center = (text: string, y: number, font: PDFFont, size: number, color = ink) => {
    let s = size;
    const value = safe(text);
    while (font.widthOfTextAtSize(value, s) > width - 140 && s > 9) s -= 1;
    page.drawText(value, { x: (width - font.widthOfTextAtSize(value, s)) / 2, y, size: s, font, color });
  };

  center(d.residence, 520, bold, 14, teal);
  center(t.title, 462, bold, 30);
  center(t.certify, 410, regular, 14, muted);
  center(d.person, 372, bold, 26);
  center(d.external ? t.externalCompleted : t.completed, 336, regular, 14, muted);
  center(d.training, 300, bold, 20, teal);
  center(t.on(date(d.completedAt)), 266, regular, 14);
  let y = 222;
  if (d.score !== null) {
    center(t.score(d.score), y, regular, 12, muted);
    y -= 20;
  }
  center(d.expiresAt ? t.valid(date(d.expiresAt)) : t.noExpiry, y, bold, 12);
  if (d.external) center(t.external, y - 26, regular, 10, muted);
  center(t.code(d.code), 60, regular, 9, muted);
  return pdf.save();
}
