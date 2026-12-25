// Mise en page des PDF de l'export : titres, champs, paragraphes, pages
// numérotées. Format Lettre ; polices standard du PDF (aucun fichier de
// police à embarquer), donc encodage Windows-1252 : un caractère qui n'y est
// pas perd son accent ou devient « ? » (le texte exact est dans les JSON).
import { setImmediate } from 'node:timers/promises';
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';

const WIDTH = 612;
const HEIGHT = 792;
const MARGIN = 50;
const BOTTOM = 56;
const INK = rgb(0.12, 0.14, 0.16);
const MUTED = rgb(0.4, 0.43, 0.46);
const TEAL = rgb(0.05, 0.47, 0.43);

const EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const encodable = (c: string) => (c >= ' ' && c <= '~') || (c >= '\u00a1' && c <= '\u00ff') || EXTRA.includes(c);

export function pdfText(text: string): string {
  let out = '';
  for (const c of text.normalize('NFC').replace(/[\u00a0\u202f\u2009\t]/g, ' ')) {
    if (encodable(c) || c === '\n') out += c;
    else if (!/[\p{Cc}\p{Cf}\p{M}]/u.test(c)) {
      const base = c.normalize('NFD')[0]!;
      out += encodable(base) ? base : '?';
    }
  }
  return out;
}

export class Report {
  private page!: PDFPage;
  private y = 0;
  private lines = 0;

  private constructor(private pdf: PDFDocument, private regular: PDFFont, private bold: PDFFont, private footer: string) {
    this.newPage();
  }

  static async create(title: string, footer: string): Promise<Report> {
    const pdf = await PDFDocument.create();
    pdf.setTitle(pdfText(title));
    pdf.setProducer('Havria');
    pdf.setLanguage('fr-CA');
    const report = new Report(pdf, await pdf.embedFont(StandardFonts.Helvetica),
      await pdf.embedFont(StandardFonts.HelveticaBold), pdfText(footer));
    return report;
  }

  private newPage() {
    this.page = this.pdf.addPage([WIDTH, HEIGHT]);
    this.y = HEIGHT - MARGIN;
  }

  private space(height: number) {
    if (this.y - height < BOTTOM) this.newPage();
  }

  // Coupe aux espaces ; un mot plus large que la ligne est coupé
  private wrap(text: string, font: PDFFont, size: number, width: number): string[] {
    const out: string[] = [];
    const fits = (value: string) => font.widthOfTextAtSize(value, size) <= width;
    for (const paragraph of pdfText(text).split('\n')) {
      let line = '';
      for (let word of paragraph.split(/ +/)) {
        if (fits(line ? `${line} ${word}` : word)) {
          line = line ? `${line} ${word}` : word;
          continue;
        }
        if (line) out.push(line);
        while (!fits(word)) {
          let n = word.length - 1;
          while (n > 1 && !fits(word.slice(0, n))) n--;
          out.push(word.slice(0, n));
          word = word.slice(n);
        }
        line = word;
      }
      out.push(line);
    }
    return out;
  }

  // Le dessin est synchrone : un très long dossier rend la main régulièrement,
  // pour que l'API continue de répondre pendant la préparation
  private async draw(text: string, o: { size?: number; bold?: boolean; color?: typeof INK; indent?: number } = {}) {
    const size = o.size ?? 9.5;
    const font = o.bold ? this.bold : this.regular;
    const x = MARGIN + (o.indent ?? 0);
    for (const line of this.wrap(text, font, size, WIDTH - MARGIN - x)) {
      this.space(size * 1.35);
      this.y -= size * 1.35;
      if (line) this.page.drawText(line, { x, y: this.y, size, font, color: o.color ?? INK });
      if (++this.lines % 100 === 0) await setImmediate();
    }
  }

  async title(text: string, subtitle?: string) {
    await this.draw(text, { size: 18, bold: true });
    if (subtitle) await this.draw(subtitle, { size: 10, color: MUTED });
    this.y -= 6;
  }

  async heading(text: string) {
    this.space(60);   // jamais un titre seul en bas de page
    this.y -= 12;
    await this.draw(text, { size: 13, bold: true, color: TEAL });
    this.page.drawLine({ start: { x: MARGIN, y: this.y - 4 }, end: { x: WIDTH - MARGIN, y: this.y - 4 }, thickness: 0.6, color: TEAL });
    this.y -= 8;
  }

  // « Libellé : valeur » ; un champ vide n'est pas imprimé
  async field(label: string, value: string | null | undefined, indent = 0) {
    if (value === null || value === undefined || value === '') return;
    await this.draw(`${label} : ${value}`, { indent });
  }

  // Élément d'une liste : une ligne en gras, puis ses champs en retrait
  async item(head: string, fields: [string, string | null | undefined][] = []) {
    this.space(28);
    await this.draw(head, { bold: true });
    for (const [label, value] of fields) {
      if (label) await this.field(label, value, 12);
      else if (value) await this.draw(value, { indent: 12 });
    }
    this.y -= 5;
  }

  async text(text: string) {
    await this.draw(text, { color: MUTED });
  }

  async save(): Promise<Uint8Array> {
    const pages = this.pdf.getPages();
    pages.forEach((page, i) => {
      page.drawText(this.footer.slice(0, 95), { x: MARGIN, y: 30, size: 8, font: this.regular, color: MUTED });
      const n = `${i + 1} / ${pages.length}`;
      page.drawText(n, { x: WIDTH - MARGIN - this.regular.widthOfTextAtSize(n, 8), y: 30, size: 8, font: this.regular, color: MUTED });
    });
    return this.pdf.save({ objectsPerTick: 50 });
  }
}
