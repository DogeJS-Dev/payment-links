// /link/ : the payment link and invoice builder.
import { type Network } from './address.js';
import { bindAddress, bindOutput, bindAdvanced, isoInDays, serverNote, setState, SITE } from './common.js';
import { cleanLinkText, encodePayLink, MAX_FRAGMENT, type Amount, type PayLink } from './codec.js';
import { byId, clear, copyWithFlash, el, wireDialog } from './dom.js';
import { FIAT, formatDoge, formatFiat, isFiat, parseDogeAmount, parseFiatAmount } from './money.js';
import { validateServerUrl } from './server.js';
import { DEMO_ADDRESS } from './source.js';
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

function readAmount(): { amount: Amount } | { error: string } {
  const text = f.amount.value.trim();
  const cur = f.currency.value;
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
  out.set(url, `../p/#${fragment}`, 'Payment request', link.note ? `Payment request: ${link.note}` : 'Payment request');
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
    host.append(
      el('li', { class: 'lk-mine-item' },
        el('div', { class: 'lk-mine-t' }, el('strong', {}, it.title), el('span', { class: 'u-help' }, new Date(it.created).toLocaleDateString())),
        el('div', { class: 'u-row' }, copy, el('a', { class: 'u-btn alt sm', href: `../p/#${it.fragment}`, target: '_blank', rel: 'noopener' }, 'Open'), del),
      ),
    );
  }
}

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

/* Demo: a testnet example */
byId('demo').addEventListener('click', () => {
  f.addr.value = DEMO_ADDRESS;
  f.amount.value = '20';
  f.currency.value = 'DOGE';
  f.note.value = 'Logo design (demo)';
  f.invoice.value = 'INV-001';
  f.name.value = "Sam's Bakery";
  f.due.value = isoInDays(14);
  shown = false;
  f.addr.dispatchEvent(new Event('input'));
  touched = true;
  rebuild();
  shown = true;
  rebuild();
  result.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
});

renderMine();
rebuild();
void touched;
void used;
