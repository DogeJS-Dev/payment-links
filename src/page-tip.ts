// /tip/ : the tip jar and donation page builder.
import { type Network } from './address.js';
import { bindAddress, bindOutput, bindAdvanced, serverNote, setState, SITE } from './common.js';
import { cleanLinkText, encodeTipPage, isInitial, MAX_FRAGMENT, MAX_GOAL_KOINU, TIP_COLORS, type TipColor, type TipPage } from './codec.js';
import { byId, clear, copyWithFlash, el, setSvg, wireDialog } from './dom.js';
import { formatDoge, parseDogeAmount } from './money.js';
import { qrSvg } from './qr.js';
import { validateServerUrl } from './server.js';
import { DEMO_ADDRESS } from './source.js';
import { browserStorage, LinkStore, newId, type SavedLink } from './store.js';
import { LIMITS } from './text.js';

const store = new LinkStore(browserStorage(), 'dogejs.links.mine');
const f = {
  addr: byId<HTMLInputElement>('addr'),
  addrState: byId('addr-state'),
  title: byId<HTMLInputElement>('title'),
  message: byId<HTMLInputElement>('message'),
  goal: byId<HTMLInputElement>('goal'),
  goalState: byId('goal-state'),
  early: byId<HTMLInputElement>('early'),
  chips: [byId<HTMLInputElement>('chip1'), byId<HTMLInputElement>('chip2'), byId<HTMLInputElement>('chip3')] as const,
  chipState: byId('chip-state'),
  initial: byId<HTMLInputElement>('initial'),
  server: byId<HTMLInputElement>('server'),
  serverState: byId('server-state'),
};
const result = byId('result');
const createBtn = byId<HTMLButtonElement>('create');
const adv = bindAdvanced();
wireDialog(byId<HTMLDialogElement>('mine-modal'), [byId('mine-open')]);
let shown = false;
const COLOR_NAMES: Record<TipColor, string> = { gold: 'Gold', ink: 'Ink', green: 'Green', blue: 'Blue', rose: 'Rose', violet: 'Violet' };

let address = '';
let network: Network | null = null;
let color: TipColor = 'gold';
let touched = false;
let used = false;
let initialEdited = false;
let sinceDay = 0;
let current: { page: TipPage; fragment: string; url: string } | null = null;

const out = bindOutput({ url: 'out-url', copy: 'copy', share: 'share', preview: 'preview', qr: 'qr', note: 'copied' }, () => keep());

/* Colour palette: radio buttons */
const palette = byId('palette');
for (const c of TIP_COLORS) {
  const b = el('button', { type: 'button', role: 'radio', class: 'lk-sw', 'data-color': c, 'aria-checked': String(c === color), 'aria-label': COLOR_NAMES[c], title: COLOR_NAMES[c] });
  b.addEventListener('click', () => pickColor(c, true));
  palette.append(b);
}
function pickColor(c: TipColor, focus: boolean): void {
  color = c;
  touched = true;
  for (const b of Array.from(palette.children) as HTMLElement[]) {
    const on = b.dataset['color'] === c;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus();
  }
  rebuild();
}
palette.addEventListener('keydown', (e) => {
  const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!d) return;
  e.preventDefault();
  pickColor(TIP_COLORS[(TIP_COLORS.indexOf(color) + d + TIP_COLORS.length) % TIP_COLORS.length] as TipColor, true);
});
pickColor('gold', false);
touched = false;

function firstInitial(title: string): string {
  for (const ch of title) if (isInitial(ch)) return ch.toUpperCase();
  return '';
}

function readChips(): [bigint, bigint, bigint] | null {
  const vals: bigint[] = [];
  let bad = '';
  for (const c of f.chips) {
    const r = parseDogeAmount(c.value);
    if (r.ok) vals.push(r.koinu);
    else bad = r.reason;
  }
  if (bad) {
    setState(f.chipState, 'Each suggested amount needs a number like 5 or 10.5. ' + bad, 'bad');
    return null;
  }
  setState(f.chipState, 'Shown as three buttons on your page.');
  return vals as [bigint, bigint, bigint];
}

function rebuild(): void {
  const ok = !!address && network !== null;
  if (!ok) {
    current = null;
    out.set(null, '', '', '');
    createBtn.disabled = true;
    result.hidden = true;
    shown = false;
    return;
  }
  const chips = readChips();
  let goal: bigint | null = null;
  const g = f.goal.value.trim();
  let goalBad = false;
  if (g) {
    const r = parseDogeAmount(g);
    if (r.ok && r.koinu <= MAX_GOAL_KOINU) {
      goal = r.koinu;
      setState(f.goalState, `Goal: ${formatDoge(goal)} DOGE.`, 'ok');
    } else {
      goalBad = true;
      setState(f.goalState, r.ok ? 'That amount is too large.' : r.reason, 'bad');
    }
  } else setState(f.goalState, 'Optional. Leave blank for a page with no progress bar.');
  let server = '';
  const sv = f.server.value.trim();
  if (sv) {
    const c = validateServerUrl(sv);
    if (c.ok) {
      server = c.url;
      setState(f.serverState, 'Your page will read the amount raised from this server.', 'ok');
    } else setState(f.serverState, c.reason, 'bad');
  } else setState(f.serverState, network === 'testnet' ? 'Live checking on the test network needs your own server. Without one, the progress bar stays hidden.' : 'Optional. Without one, a free public service reads the progress bar.');
  const title = cleanLinkText(f.title.value, LIMITS.title);
  if (!initialEdited) f.initial.value = firstInitial(title);
  const ini = f.initial.value.trim();
  const initial = ini && isInitial(ini) ? ini : '';
  byId('title-state').textContent = title ? '' : 'A title is needed.';
  byId('title-state').className = 'u-help ap-state' + (title ? '' : ' u-bad');
  if (!chips || goalBad || !title) {
    current = null;
    out.set(null, '', '', '');
    createBtn.disabled = true;
    result.hidden = true;
    return;
  }
  if (!sinceDay) sinceDay = Math.floor(Date.now() / 86_400_000) * 86_400;
  const page: TipPage = {
    network: network as Network,
    address,
    title,
    message: cleanLinkText(f.message.value, LIMITS.message),
    goal,
    chips,
    color,
    initial,
    since: goal !== null && !f.early.checked ? sinceDay : 0,
    server,
  };
  const fragment = encodeTipPage(page);
  if (fragment.length > MAX_FRAGMENT) {
    current = null;
    out.set(null, '', '', '');
    return;
  }
  const url = `${SITE}/t/#${fragment}`;
  current = { page, fragment, url };
  out.set(url, `../t/#${fragment}`, title, `Tip ${title} in DOGE`);
  renderEmbed();
  renderPoster();
  createBtn.disabled = false;
  result.hidden = !shown;
  serverNote(network as Network, !!server, adv.open);
}

function esc(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function snippet(p: TipPage): string {
  const a = ['mode="button"', 'button-label="Tip in DOGE"', `address="${p.address}"`];
  if (p.network === 'testnet') a.push('network="testnet"');
  a.push(`label="${esc(p.title)}"`);
  return `<script src="https://dogejs.com/pay.js" defer></script>\n<doge-pay ${a.join(' ')}></doge-pay>`;
}

function renderEmbed(): void {
  if (!current) return;
  byId('embed-code').textContent = snippet(current.page);
}

function renderPoster(): void {
  if (!current) return;
  const p = current.page;
  const host = byId('poster');
  clear(host);
  const qr = el('div', { class: 'lk-poster-qr' });
  setSvg(qr, qrSvg(current.url, 'QR code to open the tip page'));
  host.append(
    el('p', { class: 'lk-poster-kicker' }, 'Tip in DOGE'),
    el('h2', {}, p.title),
    el('p', { class: 'lk-poster-msg' }, p.message),
    qr,
    el('p', { class: 'lk-poster-how' }, 'Scan with your phone camera to tip'),
    el('p', { class: 'lk-poster-url' }, 'dogejs.com/t/'),
    el('p', { class: 'lk-poster-addr' }, p.address),
    el('p', { class: 'lk-poster-made' }, 'Made with DogeJS'),
  );
}

function keep(): void {
  if (!current) return;
  used = true;
  const item: SavedLink = { id: newId(), kind: 't', title: current.page.title, fragment: current.fragment, created: Date.now() };
  const kept = store.add(item);
  renderMine();
  byId('keep-note').textContent = kept ? 'Saved in My pages, on this device only.' : 'This browser would not keep it, so the list lasts until you close the page. Your link still works.';
}

function renderMine(): void {
  const host = byId('mine-list');
  const items = store.list().filter((x) => x.kind === 't');
  clear(host);
  byId('mine-empty').hidden = items.length > 0;
  byId('mine-warn').hidden = store.ok;
  for (const it of items) {
    const url = `${SITE}/t/#${it.fragment}`;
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
        el('div', { class: 'u-row' }, copy, el('a', { class: 'u-btn alt sm', href: `../t/#${it.fragment}`, target: '_blank', rel: 'noopener' }, 'Open'), del),
      ),
    );
  }
}

bindAddress(f.addr, f.addrState, (a, n) => {
  address = a;
  network = n;
  rebuild();
});
for (const e of [f.title, f.message, f.goal, f.early, f.server, ...f.chips]) e.addEventListener('input', () => ((touched = true), rebuild()));
f.early.addEventListener('change', () => ((touched = true), rebuild()));
f.initial.addEventListener('input', () => {
  initialEdited = f.initial.value !== '';
  touched = true;
  rebuild();
});

byId('copy-embed').addEventListener('click', async (e) => {
  const btn = e.currentTarget as HTMLElement;
  copyWithFlash(btn, byId('embed-code').textContent ?? '');
  used = true;
});
byId('print-poster').addEventListener('click', () => {
  if (!current) return;
  document.body.classList.add('lk-print-poster');
  used = true;
  window.print();
});
window.addEventListener('afterprint', () => document.body.classList.remove('lk-print-poster'));

byId('demo').addEventListener('click', () => {
  f.addr.value = DEMO_ADDRESS;
  f.title.value = 'Coffee fund (demo)';
  f.message.value = 'Thank you for keeping the lights on and the coffee hot.';
  f.goal.value = '1000';
  f.chips[0].value = '5';
  f.chips[1].value = '10';
  f.chips[2].value = '50';
  initialEdited = false;
  f.addr.dispatchEvent(new Event('input'));
  pickColor('green', false);
  shown = true;
  rebuild();
  result.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
});

createBtn.addEventListener('click', () => {
  if (!current) return;
  shown = true;
  result.hidden = false;
  result.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
});

renderMine();
rebuild();
void touched;
void used;
