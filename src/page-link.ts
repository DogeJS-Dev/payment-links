// /link/ : the payment link and invoice builder.
import { type Network } from './address.js';
import { bindAddress, bindOutput, bindAdvanced, serverNote, setState, SITE } from './common.js';
import { cleanLinkText, decodePayLink, encodePayLink, MAX_FRAGMENT, type Amount, type PayLink } from './codec.js';
import { byId, clear, copyWithFlash, el, wireDialog } from './dom.js';
import { printSheet } from './sheet.js';
import { paidCheck, rateExplain } from './check.js';
import { fetchQuote, type Quote } from './rate.js';
import { findServer, FREE_TX_LIMIT } from './source.js';
import { freeAllowed } from './store.js';
import { FIAT, dogeAttr, formatDoge, formatScaled, formatFiat, isFiat, parseDogeAmount, parseFiatAmount } from './money.js';
import { validateServerUrl } from './server.js';
import { browserStorage, LinkStore, newId, type SavedLink } from './store.js';

import { formatDate, isIsoDate, LIMITS } from './text.js';

const store = new LinkStore(browserStorage(), 'dogejs.links.mine');

const f = {
  addr: byId<HTMLInputElement>('addr'),
  addrState: byId('addr-state'),
  amount: byId<HTMLInputElement>('amount'),
  currency: byId<HTMLSelectElement>('currency'),
  amountState: byId('amount-state'),
  note: byId<HTMLInputElement>('note'),
  invoice: byId<HTMLInputElement>('invoice'),
  name: byId<HTMLInputElement>('name'),
  due: byId<HTMLInputElement>('due'),
  dueState: byId('due-state'),
  server: byId<HTMLInputElement>('server'),
  serverState: byId('server-state'),
};
const result = byId('result');
const createBtn = byId<HTMLButtonElement>('create');
const adv = bindAdvanced();
const mine = wireDialog(byId<HTMLDialogElement>('mine-modal'), [byId('mine-open')]);
let shown = false;

let address = '';
let network: Network | null = null;
let touched = false;
let used = false;
let current: { link: PayLink; fragment: string; url: string } | null = null;

/* One line that explains the currency amount in DOGE, from the free price service (cached a minute, never on a timer). */
const rateLine = byId('rate-line');
const quotes = new Map<string, { q: Quote | null; at: number }>();
let rateTimer = 0;
async function showRate(minor: bigint, cur: Parameters<typeof rateExplain>[1]): Promise<void> {
  clearTimeout(rateTimer);
  rateLine.textContent = '';
  rateTimer = window.setTimeout(async () => {
    let c = quotes.get(cur);
    if (!c || Date.now() - c.at > 60_000) {
      rateLine.textContent = 'Getting the DOGE price...';
      const q = await fetchQuote((u, i) => fetch(u, { ...i, cache: 'no-store', credentials: 'omit' }), cur);
      c = { q, at: Date.now() };
      quotes.set(cur, c);
    }
    // the person may have changed the amount while we waited
    if (f.currency.value !== cur) return;
    rateLine.textContent = c.q ? rateExplain(minor, cur, BigInt(c.q.priceE8), c.q.source) : 'The DOGE price is not available right now. The payer\'s page will fetch it.';
  }, 600);
}

function readAmount(): { amount: Amount } | { error: string } {
  const text = f.amount.value.trim();
  const cur = f.currency.value;
  if (cur === 'DOGE' || !text) {
    clearTimeout(rateTimer);
    rateLine.textContent = '';
  }
  if (!text) {
    setState(f.amountState, cur === 'DOGE' ? 'Leave blank to let the payer choose.' : 'Leave blank to let the payer choose. A currency needs an amount.');
    return { amount: { kind: 'none' } };
  }
  if (cur === 'DOGE') {
    const r = parseDogeAmount(text);
    if (!r.ok) {
      setState(f.amountState, r.reason, 'bad');
      return { error: r.reason };
    }
    setState(f.amountState, `The payer sends ${formatDoge(r.koinu)} DOGE.`, 'ok');
    return { amount: { kind: 'doge', koinu: r.koinu } };
  }
  if (!isFiat(cur)) return { error: 'Choose a currency.' };
  const r = parseFiatAmount(text);
  if (!r.ok) {
    setState(f.amountState, r.reason, 'bad');
    return { error: r.reason };
  }
  setState(f.amountState, `${formatFiat(r.minor, cur)}, turned into DOGE at the day's price when the payer opens the link.`, 'ok');
  void showRate(r.minor, cur);
  return { amount: { kind: 'fiat', currency: cur, minor: r.minor } };
}

const out = bindOutput({ url: 'out-url', copy: 'copy', share: 'share', preview: 'preview', qr: 'qr', note: 'copied' }, () => keep());

function summary(l: PayLink): string {
  const a = l.amount;
  const amt = a.kind === 'doge' ? `${formatDoge(a.koinu)} DOGE` : a.kind === 'fiat' ? formatFiat(a.minor, a.currency) : 'any amount';
  return [l.note || 'Payment', amt, l.invoice].filter(Boolean).join(' · ');
}

function rebuild(): void {
  const ok = !!address && network !== null;
  const a = ok ? readAmount() : { amount: { kind: 'none' } as Amount };
  let due = f.due.value.trim();
  if (due && !isIsoDate(due)) {
    setState(f.dueState, 'Choose a date from the calendar.', 'bad');
    due = '';
  } else setState(f.dueState, due ? `Shown to the payer as ${formatDate(due)}.` : 'Leave blank for no due date.');
  let server = '';
  const sv = f.server.value.trim();
  if (sv) {
    const c = validateServerUrl(sv);
    if (c.ok) {
      server = c.url;
      setState(f.serverState, 'The payer\'s page will check for payments here.', 'ok');
    } else setState(f.serverState, c.reason, 'bad');
  } else setState(f.serverState, network === 'testnet' ? 'Live checking on the test network needs your own server. Without one, the payer sees the payment in their wallet.' : 'Optional. Without one, a free public service checks for the payment.');
  if (!ok || 'error' in a) {
    current = null;
    out.set(null, '', '', '');
    createBtn.disabled = true;
    result.hidden = true;
    shown = false;
    return;
  }
  const link: PayLink = {
    network: network as Network,
    address,
    amount: a.amount,
    note: cleanLinkText(f.note.value, LIMITS.note),
    invoice: cleanLinkText(f.invoice.value, LIMITS.invoice),
    name: cleanLinkText(f.name.value, LIMITS.name),
    due,
    server,
  };
  const fragment = encodePayLink(link);
  if (fragment.length > MAX_FRAGMENT) {
    current = null;
    out.set(null, '', '', '');
    setState(f.amountState, 'This link would be too long. Shorten the text.', 'bad');
    return;
  }
  const url = `${SITE}/p/#${fragment}`;
  current = { link, fragment, url };
  out.set(url, `../../p/#${fragment}`, 'Payment request', link.note ? `Payment request: ${link.note}` : 'Payment request');
  createBtn.disabled = false;
  result.hidden = !shown;
  serverNote(network as Network, !!server, adv.open);
}

function keep(): void {
  if (!current) return;
  used = true;
  const item: SavedLink = { id: newId(), kind: 'p', title: summary(current.link), fragment: current.fragment, created: Date.now() };
  const kept = store.add(item);
  renderMine();
  byId('keep-note').textContent = kept ? 'Saved in My links, on this device only.' : 'This browser would not keep it, so the list lasts until you close the page. Your link still works.';
}

function renderMine(): void {
  const host = byId('mine-list');
  const items = store.list().filter((x) => x.kind === 'p');
  clear(host);
  byId('mine-empty').hidden = items.length > 0;
  byId('mine-warn').hidden = store.ok;
  for (const it of items) {
    const url = `${SITE}/p/#${it.fragment}`;
    const copy = el('button', { type: 'button', class: 'u-btn alt sm' }, 'Copy');
    copy.addEventListener('click', async () => copyWithFlash(copy, url));
    const del = el('button', { type: 'button', class: 'u-btn alt sm', 'aria-label': `Delete ${it.title}` }, 'Delete');
    del.addEventListener('click', () => {
      store.remove(it.id);
      renderMine();
    });
    const check = el('button', { type: 'button', class: 'u-btn alt sm', 'aria-label': `Check if ${it.title} was paid` }, 'Check');
    const checkNote = el('span', { class: 'u-help lk-check', 'aria-live': 'polite' });
    check.addEventListener('click', () => void checkPaid(it, check, checkNote));
    const again = el('button', { type: 'button', class: 'u-btn alt sm', 'aria-label': `Use ${it.title} as a starting point` }, 'Use again');
    again.addEventListener('click', () => {
      if (!loadFragment(it.fragment)) return;
      byId<HTMLDialogElement>('mine-modal').close();
      f.amount.focus();
    });
    host.append(
      el('li', { class: 'lk-mine-item' },
        el('div', { class: 'lk-mine-t' }, el('strong', {}, it.title), el('span', { class: 'u-help' }, new Date(it.created).toLocaleDateString()), checkNote),
        el('div', { class: 'u-row' }, copy, check, again, el('a', { class: 'u-btn alt sm', href: `../../p/#${it.fragment}`, target: '_blank', rel: 'noopener' }, 'Open'), del),
      ),
    );
  }
}

/** On demand only: one read through the free public service (or the link's own server) for payments after the link was made. */
async function checkPaid(it: SavedLink, btn: HTMLButtonElement, note: HTMLElement): Promise<void> {
  const r = decodePayLink(it.fragment);
  if (!r.ok) {
    note.textContent = 'This saved link cannot be read.';
    return;
  }
  const l = r.link;
  if (l.network === 'testnet' && !l.server) {
    note.textContent = 'Checking test network links needs your own server.';
    return;
  }
  if (!l.server && !freeAllowed()) {
    note.textContent = 'The free public service is turned off. Turn it on from a pay page, or add your own server to the link.';
    return;
  }
  btn.disabled = true;
  note.textContent = 'Checking...';
  const probe = await findServer(l.network, l.server, undefined, freeAllowed());
  if (!probe.ok) {
    note.textContent = probe.reason === 'paused' ? 'Paused to stay within the free allowance. Try again in a few minutes.' : 'Could not reach a server just now. Try again later.';
    btn.disabled = false;
    return;
  }
  try {
    const txs = await probe.source.getAddressTransactions(l.address, { limit: FREE_TX_LIMIT });
    const p = paidCheck(l.address, txs, it.created, l.amount);
    note.textContent =
      p.state === 'paid'
        ? `Paid: ${formatDoge(p.koinu)} DOGE ${p.confirmed ? 'confirmed' : 'seen, waiting to confirm'}${p.amountChecked ? '' : ' (the amount was not compared)'}. Checked just now through ${probe.host}.`
        : `Not seen yet. Checked just now through ${probe.host}. Payments take a few minutes to show.`;
  } catch {
    note.textContent = 'Could not read payments just now. Try again later.';
  }
  btn.disabled = false;
}

/** Puts a saved link's values back in the form so it can be changed and made again. Returns false when it cannot be read. */
function loadFragment(fragment: string): boolean {
  const r = decodePayLink(fragment);
  if (!r.ok) return false;
  const l = r.link;
  f.addr.value = l.address;
  f.addr.dispatchEvent(new Event('input'));
  const a = l.amount;
  f.currency.value = a.kind === 'fiat' ? a.currency : 'DOGE';
  f.amount.value = a.kind === 'doge' ? dogeAttr(a.koinu) : a.kind === 'fiat' ? formatScaled(a.minor, 2) : '';
  f.note.value = l.note;
  f.invoice.value = l.invoice;
  f.name.value = l.name;
  f.due.value = l.due;
  f.server.value = l.server;
  shown = false;
  rebuild();
  byId('keep-note').textContent = '';
  return true;
}

function sheetFor(c: { link: PayLink; url: string }): Parameters<typeof printSheet>[0] {
  const l = c.link;
  const a = l.amount;
  const lines = [l.name ? `From ${l.name}` : '', l.due ? `Please pay by ${formatDate(l.due)}` : ''].filter(Boolean);
  return {
    kicker: l.invoice ? `Invoice ${l.invoice}` : 'Payment request',
    title: l.note || 'Payment request',
    lines,
    amount: a.kind === 'doge' ? `${formatDoge(a.koinu)} DOGE` : a.kind === 'fiat' ? formatFiat(a.minor, a.currency) : undefined,
    amountNote: a.kind === 'fiat' ? "Paid in DOGE, at the day's price shown on the payment page." : a.kind === 'none' ? 'Pay any amount in DOGE.' : undefined,
    url: c.url,
    how: 'Scan to pay with a Dogecoin wallet, or open the link',
    host: 'dogejs.com/p/',
    address: l.address,
    foot: l.name ? 'Made with DogeJS. The sender name is as given and is not verified.' : 'Made with DogeJS',
  };
}
byId('print-invoice').addEventListener('click', () => {
  if (!current) return;
  used = true;
  printSheet(sheetFor(current), 'a4');
});

/* Fields */
bindAddress(f.addr, f.addrState, (a, n) => {
  address = a;
  network = n;
  rebuild();
});
for (const e of [f.amount, f.note, f.invoice, f.name, f.due, f.server]) e.addEventListener('input', () => ((touched = true), rebuild()));
f.currency.addEventListener('change', () => ((touched = true), rebuild()));
f.due.addEventListener('change', () => ((touched = true), rebuild()));
createBtn.addEventListener('click', () => {
  if (!current) return;
  shown = true;
  result.hidden = false;
  result.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
});
void mine;
for (const c of FIAT) f.currency.append(el('option', { value: c }, c));

renderMine();
rebuild();
void touched;
void used;
