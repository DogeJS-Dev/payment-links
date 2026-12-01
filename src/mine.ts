// "My links" / "My pages": the list of links made on this device (link maker and tip jar maker share it).
// Pure helpers first (tested without a DOM), then the list renderer.
import { decodePayLink, decodeTipPage } from './codec.js';
import { clear, copyWithFlash, downloadText, el, flashButton, setSvg } from './dom.js';
import { formatDoge, formatFiat } from './money.js';
import { qrPngBlob, qrSvg } from './qr.js';
import { downloadBlob } from './dom.js';
import type { LinkStore, SavedLink } from './store.js';

export interface SavedView {
  /** What it is for (the note or the tip page title). */
  name: string;
  /** "25 DOGE", "$18.00", "Any amount", "Tips" */
  amount: string;
  /** The extra line (invoice number), may be empty. */
  extra: string;
  url: string;
  ok: boolean;
}

/** Reads a saved entry back into what the list shows. A damaged entry still shows its saved title. */
export function savedView(it: SavedLink, site: string): SavedView {
  const url = `${site}/${it.kind}/#${it.fragment}`;
  if (it.kind === 'p') {
    const r = decodePayLink(it.fragment);
    if (!r.ok) return { name: it.title, amount: '', extra: '', url, ok: false };
    const a = r.link.amount;
    const amount = a.kind === 'doge' ? `${formatDoge(a.koinu)} DOGE` : a.kind === 'fiat' ? formatFiat(a.minor, a.currency) : 'Any amount';
    return { name: r.link.note || 'Payment', amount, extra: r.link.invoice ? `Invoice ${r.link.invoice}` : '', url, ok: true };
  }
  const r = decodeTipPage(it.fragment);
  if (!r.ok) return { name: it.title, amount: '', extra: '', url, ok: false };
  return { name: r.page.title, amount: r.page.goal ? `Goal ${formatDoge(r.page.goal)} DOGE` : 'Tips, any amount', extra: '', url, ok: true };
}

/** One CSV cell: quoted when needed; text that a spreadsheet would run as a formula gets a leading apostrophe. */
export function csvCell(v: string): string {
  let t = String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
  return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
}

/** The list as a CSV file: one row per saved link, newest first. Dates are the visitor's local date and time (ISO kept too). */
export function savedCsv(items: readonly SavedLink[], site: string): string {
  const rows = [['created', 'type', 'name', 'amount', 'invoice', 'link']];
  for (const it of items) {
    const v = savedView(it, site);
    rows.push([new Date(it.created).toISOString(), it.kind === 'p' ? 'payment link' : 'tip page', v.name, v.amount, v.extra.replace(/^Invoice /, ''), v.url]);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** "Today, 14:05", "Yesterday", "28 Nov 2026": how long ago a link was made, in the visitor's language. */
export function madeWhen(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const day = (x: Date): number => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date(now)) - day(d)) / 86_400_000);
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (diff === 0) return `Today, ${time}`;
  if (diff === 1) return `Yesterday, ${time}`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export interface MineOptions {
  store: LinkStore;
  kind: 'p' | 't';
  site: string;
  /** Relative path from the maker to the hosted page ("../../p/"). */
  rel: string;
  /** Extra buttons for one entry (Check, Use again). */
  extra?: (it: SavedLink, note: HTMLElement) => HTMLElement[];
  /** What the list is called in messages ("link", "page"). */
  noun: string;
}

/** Draws the list into #mine-list and wires #mine-export. Returns a redraw function. */
export function mineList(o: MineOptions): () => void {
  const host = document.getElementById('mine-list') as HTMLElement;
  const exp = document.getElementById('mine-export') as HTMLButtonElement | null;
  const undo = document.getElementById('mine-undo') as HTMLElement | null;
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  let removed: SavedLink | null = null;
  const items = (): SavedLink[] => o.store.list().filter((x) => x.kind === o.kind);
  exp?.addEventListener('click', () => {
    const list = items();
    if (!list.length) return;
    downloadText(`dogejs-my-${o.noun}s.csv`, savedCsv(list, o.site));
    flashButton(exp, 'Saved', true);
  });
  const draw = (): void => {
    const list = items();
    clear(host);
    (document.getElementById('mine-empty') as HTMLElement).hidden = list.length > 0;
    (document.getElementById('mine-warn') as HTMLElement).hidden = o.store.ok;
    if (exp) exp.hidden = list.length === 0;
    for (const it of list) {
      const v = savedView(it, o.site);
      const note = el('span', { class: 'u-help lk-check', 'aria-live': 'polite' });
      const copy = el('button', { type: 'button', class: 'u-btn alt sm', 'aria-label': `Copy link: ${v.name}` }, 'Copy');
      copy.addEventListener('click', async () => copyWithFlash(copy, v.url));
      const qrBox = el('div', { class: 'lk-mine-qr', hidden: true });
      const qr = el('button', { type: 'button', class: 'u-btn alt sm', 'aria-expanded': 'false', 'aria-label': `QR code: ${v.name}` }, 'QR');
      qr.addEventListener('click', () => {
        const open = qrBox.hidden;
        if (open && !qrBox.firstChild) {
          const pic = el('div', { class: 'ap-qr', role: 'img', 'aria-label': `QR code of ${v.name}` });
          setSvg(pic, qrSvg(v.url, `QR code of ${v.name}`));
          const dl = el('button', { type: 'button', class: 'ap-textbtn' }, 'Download QR');
          dl.addEventListener('click', async () => {
            const blob = await qrPngBlob(v.url, 1024);
            if (!blob) return flashButton(dl, 'Could not save', false);
            downloadBlob('dogejs-qr.png', blob);
            flashButton(dl, 'Saved', true);
          });
          qrBox.append(pic, dl);
        }
        qrBox.hidden = !open;
        qr.setAttribute('aria-expanded', String(open));
      });
      const more: HTMLElement[] = [];
      if (canShare) {
        const share = el('button', { type: 'button', class: 'u-btn alt sm', 'aria-label': `Share: ${v.name}` }, 'Share');
        share.addEventListener('click', async () => {
          try {
            await navigator.share({ title: v.name, url: v.url });
          } catch (e) {
            if (!(e instanceof DOMException && e.name === 'AbortError')) flashButton(share, 'Could not share', false);
          }
        });
        more.push(share);
      }
      more.push(el('a', { class: 'u-btn alt sm', href: `${o.rel}#${it.fragment}`, target: '_blank', rel: 'noopener', 'aria-label': `Open: ${v.name}` }, 'Open'));
      const del = el('button', { type: 'button', class: 'u-btn alt sm lk-del', 'aria-label': `Delete ${v.name}` }, 'Delete');
      del.addEventListener('click', () => {
        removed = it;
        o.store.remove(it.id);
        draw();
        if (undo) {
          clear(undo);
          const b = el('button', { type: 'button', class: 'ap-textbtn' }, 'Undo');
          b.addEventListener('click', () => {
            if (removed) o.store.add(removed);
            removed = null;
            clear(undo);
            draw();
          });
          undo.append(`Deleted "${v.name}". `, b);
        }
      });
      host.append(
        el('li', { class: 'lk-mine-item' },
          el('div', { class: 'lk-mine-t' },
            el('strong', {}, v.name),
            el('span', { class: 'lk-mine-meta' }, [v.amount, v.extra, madeWhen(it.created)].filter(Boolean).join(' · ')),
            note),
          el('div', { class: 'u-row lk-mine-acts' }, copy, qr, ...(o.extra ? o.extra(it, note) : []), ...more, del),
          qrBox,
        ),
      );
    }
  };
  return draw;
}
