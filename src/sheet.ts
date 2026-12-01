// Printable sheets (invoice, table tent, poster). The sheet is built in the page, shown only while printing, and removed afterwards.
import { el, setSvg } from './dom.js';
import { qrSvg } from './qr.js';

export type SheetSize = 'a4' | 'a5' | 'a6' | 'letter' | 'card';
export const SHEET_SIZES: { id: SheetSize; label: string }[] = [
  { id: 'a6', label: 'A6 table tent' },
  { id: 'a5', label: 'A5 sign' },
  { id: 'a4', label: 'A4 poster' },
  { id: 'letter', label: 'US Letter poster' },
  { id: 'card', label: 'Small card (55 x 85 mm)' },
];
export const isSheetSize = (v: string): v is SheetSize => SHEET_SIZES.some((s) => s.id === v);

/** A4 for most of the world, US Letter where Letter paper is the norm (US, Canada, Mexico, Philippines and a few more). */
export function defaultPaper(lang: string = typeof navigator !== 'undefined' ? navigator.language : ''): 'a4' | 'letter' {
  return /-(US|CA|MX|PH|CL|CO|VE|PR|GT|CR|PA|DO|SV|NI|BZ)$/i.test(lang) ? 'letter' : 'a4';
}

export interface SheetContent {
  /** Small line above the title ("Invoice", "Tip in DOGE"). */
  kicker: string;
  title: string;
  /** Lines under the title (who asked, what for, due date). */
  lines?: string[];
  /** The big figure, if any ("56.25 DOGE"). */
  amount?: string;
  amountNote?: string;
  /** What the QR code opens. */
  url: string;
  how: string;
  address: string;
  /** Short host shown under the QR, e.g. dogejs.com/p/ */
  host: string;
  foot?: string;
}

/** Builds the sheet element (also used by tests). */
export function buildSheet(c: SheetContent, size: SheetSize): HTMLElement {
  const qr = el('div', { class: 'ap-sheet-qr' });
  setSvg(qr, qrSvg(c.url, 'QR code'));
  return el('div', { class: `ap-sheet sz-${size}`, 'aria-hidden': 'true' },
    el('p', { class: 'ap-sheet-kicker' }, c.kicker),
    el('h2', {}, c.title),
    ...(c.lines ?? []).map((l) => el('p', { class: 'ap-sheet-line' }, l)),
    c.amount ? el('p', { class: 'ap-sheet-amount' }, c.amount) : null,
    c.amountNote ? el('p', { class: 'ap-sheet-note' }, c.amountNote) : null,
    qr,
    el('p', { class: 'ap-sheet-how' }, c.how),
    el('p', { class: 'ap-sheet-mono' }, c.host),
    el('p', { class: 'ap-sheet-mono' }, c.address),
    el('p', { class: 'ap-sheet-foot' }, c.foot ?? 'Made with DogeJS'),
  );
}

/** Shows the sheet for printing at the chosen paper size, then removes it. */
export function printSheet(c: SheetContent, size: SheetSize): void {
  const old = document.querySelector('.ap-sheet');
  if (old) old.remove();
  const sheet = buildSheet(c, size);
  document.body.append(sheet);
  document.body.classList.add('ap-printing');
  const done = (): void => {
    document.body.classList.remove('ap-printing');
    sheet.remove();
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
  // Browsers that never fire afterprint (or block print) must not leave the page hidden.
  if (typeof window.matchMedia !== 'function') done();
}

