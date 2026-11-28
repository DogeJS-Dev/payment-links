/**
 * Text that comes from a link is shown as plain text only. These helpers remove everything that could
 * disguise or reorder it (control, bidirectional and invisible characters) and the angle brackets of markup.
 */

// C0 and C1 controls, DEL, bidi marks and overrides (LRM RLM ALM, LRE..RLO, LRI..PDI), zero-width and joiner
// characters, word joiner, BOM, line and paragraph separators, interlinear annotation and object replacement.
const STRIP = /[\u0000-\u001F\u007F-\u009F\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFC]/g;
// Unpaired surrogates would break encoding.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** Number of Unicode code points (not UTF-16 units). */
export function codePoints(s: string): number {
  let n = 0;
  for (const _ of s) n++;
  return n;
}

/** Cuts to at most `max` code points. */
export function clip(s: string, max: number): string {
  const out: string[] = [];
  for (const ch of s) {
    if (out.length >= max) break;
    out.push(ch);
  }
  return out.join('');
}

/** Single-line text: control and bidi characters removed, markup brackets removed, whitespace collapsed, trimmed. */
export function cleanText(input: unknown): string {
  if (typeof input !== 'string') return '';
  let s = input.replace(/[\t\n\r\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]+/g, ' ');
  s = s.replace(STRIP, '').replace(LONE_SURROGATE, '').replace(/[<>]/g, '');
  try {
    s = s.normalize('NFC');
  } catch {
    /* keep as is */
  }
  return s.replace(/ {2,}/g, ' ').trim();
}

export const LIMITS = {
  title: 60,
  note: 120, // what it is for
  invoice: 24,
  name: 60,
  message: 200,
  server: 200,
} as const;

/** True when the input has characters cleanText would remove (other than plain whitespace changes). */
export function hadHiddenCharacters(input: string): boolean {
  return /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFC<>]/.test(input);
}

/** A real calendar date written YYYY-MM-DD. */
export function isIsoDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 2000 || y > 2200) return false;
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "5 Dec 2026" (locale independent, so tests are stable). */
export function formatDate(iso: string): string {
  if (!isIsoDate(iso)) return '';
  const [y, m, d] = iso.split('-') as [string, string, string];
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
}

/** Days from `today` (a Date) to the due date, in whole days; negative when past. Uses the local calendar day. */
export function daysUntil(iso: string, today: Date): number {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const a = Date.UTC(y, m - 1, d);
  const b = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((a - b) / 86_400_000);
}

export function formatDateTime(ms: number): string {
  const t = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${t.getDate()} ${MONTHS[t.getMonth()]} ${t.getFullYear()}, ${p(t.getHours())}:${p(t.getMinutes())}`;
}
