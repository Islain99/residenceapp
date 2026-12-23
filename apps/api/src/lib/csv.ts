// CSV : séparateur « ; » (Excel en français), guillemets doublés, BOM UTF-8
export const CSV_BOM = '\ufeff';

export const csvCell = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // Une cellule qui commence par = + - @ serait exécutée comme une formule
  if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+([.,]\d+)?$/.test(text)) text = `'${text}`;
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const csvLine = (cells: unknown[]): string => `${cells.map(csvCell).join(';')}\r\n`;
