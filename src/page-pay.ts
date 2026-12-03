// /p/ : the hosted checkout page a payment link opens. Everything from the link is shown as text, never as markup.
import { clock, netTags } from './common.js';
import { trustBadge } from '../shared/verified-ui.js';
import { ownerLabel, type VerifiedEntry } from '../shared/verified.js';
import { decodePayLink, type PayLink } from './codec.js';
import { byId, clear, copyWithFlash, downloadText, el } from './dom.js';
import { dueIcs } from './ics.js';
import { dogeAttr, fiatToKoinu, formatDoge, formatFiat, MIN_KOINU } from './money.js';
import { fetchQuote, type Quote } from './rate.js';
import { DEMO_ADDRESS, DemoSource, findServer, FREE_POLL_SECONDS, publicSource } from './source.js';
import { isPublicService, pausedText } from '../shared/public-service.js';
import { publicServiceNotice } from '../shared/server-ui.js';
import { freeAllowed, setFreeAllowed } from './store.js';
import { daysUntil, formatDate, formatDateTime } from './text.js';

const root = byId('lk-view');
const SERVER_NOTE = 'After you pay, you will see it in your wallet.';
const NO_SERVER_TEST = 'Live payment checking needs your own server, so this page cannot confirm the payment.';

type Paid = { status: 'sent' | 'seen' | 'confirmed' | 'reported' | 'demo'; txid: string; koinu: bigint; at: number };

function invalid(empty: boolean): void {
  clear(root);
  root.append(
    el('div', { class: 'u-card lk-invalid', role: 'alert' },
      el('h1', {}, empty ? 'Open a payment link' : 'This payment link is not valid'),
      el('p', { class: 'u-lead' }, empty
        ? 'This page shows a payment request. Open it from the link you were sent.'
        : 'It may have been cut short when it was copied. Nothing from it was used. Ask the sender for a new link.'),
      el('p', { class: 'u-row lk-pad' }, el('a', { class: 'u-btn alt', href: '../link/app/' }, 'Make your own payment link')),
    ),
  );
}

function row(label: string, value: Node | string, cls = ''): HTMLElement {
  return el('div', { class: 'lk-dl-row ' + cls }, el('dt', {}, label), el('dd', {}, value));
}

function render(link: PayLink): void {
  clear(root);
  const demo = false; // no simulated payments on the live page (links made by the old demo button open as ordinary test links)
  const fiat = link.amount.kind === 'fiat' ? link.amount : null;
  let koinu: bigint | null = link.amount.kind === 'doge' ? link.amount.koinu : null;
  let quote: Quote | null = null;
  let paid: Paid | null = null;
  let detecting = false;
  let widget: HTMLElement | null = null;
  let apiUrl = '';
  let usingFree = false;
  const freeNote = el('div', { class: 'lk-free' });

  // No name given: say nothing here (the receipt still lists "Requested by: Not given").
  // Who is asking: the name from the link, with a green Verified badge when the address is on the public list.
  let listed: VerifiedEntry | null = null;
  const who = el('p', { class: 'lk-by ap-trust-line' }, link.name ? 'Requested by ' : null, link.name ? el('strong', {}, link.name) : null, link.name ? ' ' : null,
    trustBadge(link.address, link.network === 'mainnet', { act: 'payment', howUrl: '../verified/', listUrl: '../verified/list.json' }, (e) => {
      listed = e;
      who.hidden = !e && !link.name;
    }));
  who.hidden = !link.name;
  const head = el('div', { class: 'lk-inv-head' },
    netTags(link.network, demo),
    el('h1', {}, link.note || 'Payment request'),
    who,
  );

  const amountText = el('div', { class: 'lk-amount' });
  const rateLine = el('p', { class: 'u-help lk-rate', 'aria-live': 'polite' });
  const rateBtn = el('button', { type: 'button', class: 'ap-textbtn' }, 'Update price');
  // A DOGE amount is also the headline of the payment card below, so the box is hidden while that card is shown (CSS, p.css).
  const amountBox = el('div', { class: 'lk-amountbox' + (link.amount.kind === 'doge' ? ' is-doge' : '') }, amountText, rateLine);

  const details = el('dl', { class: 'lk-dl' });
  if (link.invoice) details.append(row('Invoice', link.invoice));
  if (link.due) {
    const d = daysUntil(link.due, new Date());
    const rel = d < 0 ? ' (past due)' : d === 0 ? ' (today)' : d === 1 ? ' (tomorrow)' : '';
    const ics = dueIcs(link.due, link.note ? `Pay: ${link.note}` : 'Pay a Dogecoin request', `${link.invoice ? 'Invoice ' + link.invoice + '. ' : ''}${location.href}`);
    const cal = el('button', { type: 'button', class: 'ap-textbtn lk-cal' }, 'Add to calendar');
    cal.addEventListener('click', () => {
      if (ics) downloadText('payment-due.ics', ics, 'text/calendar;charset=utf-8');
    });
    details.append(row('Due', el('span', {}, formatDate(link.due) + rel + ' ', cal)));
  }

  const copyAddr = el('button', { type: 'button', class: 'u-btn alt sm' }, 'Copy address');
  copyAddr.addEventListener('click', async () => copyWithFlash(copyAddr, link.address));
  const addrBox = el('div', { class: 'lk-addrbox' },
    el('p', { class: 'lk-label' }, 'Paying to this address'),
    el('p', { class: 'lk-addr', id: 'lk-addr' }, link.address),
    el('div', { class: 'u-row' }, copyAddr),
    el('p', { class: 'u-help' }, 'Check that it matches the address you were given. It is only ever shown, never changed.'),
  );

  const payHost = el('div', { class: 'lk-payhost' });
  const detect = el('p', { class: 'u-help lk-detect', role: 'status', 'aria-live': 'polite' });
  const reported = el('button', { type: 'button', class: 'u-btn alt' }, 'I have paid: show my receipt');
  const demoBtn = el('button', { type: 'button', class: 'u-btn alt' }, 'Demo: simulate a payment');
  const actions = el('div', { class: 'u-row lk-pad' });
  const receipt = el('section', { class: 'u-card lk-receipt', id: 'lk-receipt', hidden: true, 'aria-labelledby': 'rc-h' });

  const more = el('details', { class: 'ap-where lk-details' }, el('summary', {}, 'Payment details'), details, addrBox, freeNote, el('div', { class: 'u-row lk-pad' }, reported));
  const card = el('section', { class: 'u-card lk-invoice', 'aria-label': 'Payment request' }, head, amountBox, el('div', { class: 'lk-paywrap' }, payHost, detect, actions), more);
  root.append(card, receipt);

  function showAmount(): void {
    clear(amountText);
    if (link.amount.kind === 'none') {
      amountText.append(el('span', { class: 'lk-big' }, 'You choose the amount'));
      return;
    }
    if (fiat) {
      amountText.append(el('span', { class: 'lk-big' }, formatFiat(fiat.minor, fiat.currency)));
      if (koinu !== null) amountText.append(el('span', { class: 'lk-eq' }, `about ${formatDoge(koinu)} DOGE`));
    } else if (koinu !== null) {
      amountText.append(el('span', { class: 'lk-big' }, formatDoge(koinu)), el('span', { class: 'lk-unit' }, ' DOGE'));
    }
  }

  function mountWidget(): void {
    clear(payHost);
    widget = null;
    if (paid) return;
    if (fiat && koinu === null) return;
    const w = document.createElement('doge-pay');
    w.setAttribute('address', link.address);
    w.setAttribute('network', link.network);
    if (koinu !== null) w.setAttribute('amount', dogeAttr(koinu));
    if (link.note) w.setAttribute('label', link.note);
    if (link.invoice) w.setAttribute('message', `Invoice ${link.invoice}`);
    if (apiUrl) {
      prepWidget(w);
      w.setAttribute('api', apiUrl);
    }
    w.addEventListener('doge-pay:sent', (e) => markPaid('sent', (e as CustomEvent).detail));
    w.addEventListener('doge-pay:detected', (e) => markPaid('seen', (e as CustomEvent).detail));
    w.addEventListener('doge-pay:confirmed', (e) => markPaid('confirmed', (e as CustomEvent).detail));
    payHost.append(w);
    widget = w;
  }

  /** The free service is read through the page's own backend (with its request budget), more slowly. */
  function prepWidget(w: HTMLElement): void {
    if (!usingFree) return;
    const pw = w as HTMLElement & { backendFactory?: (api: string) => unknown };
    const def = pw.backendFactory;
    pw.backendFactory = (api: string) => (isPublicService(api) || !def ? publicSource() : def.call(pw, api));
    w.setAttribute('poll', String(FREE_POLL_SECONDS));
  }

  function drawFreeNote(): void {
    clear(freeNote);
    if (paid) return;
    if (usingFree && detecting) {
      freeNote.append(publicServiceNotice('lk-free-note', 'Stop checking', () => {
        setFreeAllowed(false);
        usingFree = false;
        detecting = false;
        apiUrl = '';
        mountWidget();
        setDetectNote();
      }));
    } else if (!link.server && link.network === 'mainnet' && !freeAllowed()) {
      freeNote.append(el('p', { class: 'u-help', id: 'lk-free-off' }, 'Payment checking with the free public service is off. ', el('button', { type: 'button', class: 'u-btn alt sm', id: 'lk-free-on', onclick: () => {
        setFreeAllowed(true);
        void startDetection();
      } }, 'Turn it on')));
    }
  }

  function setDetectNote(): void {
    drawFreeNote();
    if (paid) {
      detect.textContent = '';
      return;
    }
    if (demo && !link.server) return;
    detect.textContent = detecting ? 'This page is watching for your payment.' : link.network === 'testnet' && !link.server ? NO_SERVER_TEST : SERVER_NOTE;
  }

  function markPaid(status: Paid['status'], d: unknown): void {
    const det = (d ?? {}) as { txid?: unknown; amountKoinu?: unknown };
    let k = koinu ?? 0n;
    try {
      if (typeof det.amountKoinu === 'string' || typeof det.amountKoinu === 'bigint' || typeof det.amountKoinu === 'number') k = BigInt(det.amountKoinu);
    } catch {
      /* keep the requested amount */
    }
    const txid = typeof det.txid === 'string' && /^[0-9a-fA-F]{64}$/.test(det.txid) ? det.txid : paid?.txid ?? '';
    if (paid && status === 'sent' && paid.status !== 'sent') return;
    const rank = { reported: 0, demo: 0, sent: 1, seen: 2, confirmed: 3 } as const;
    if (paid && rank[status] < rank[paid.status]) return;
    paid = { status, txid, koinu: k > 0n ? k : koinu ?? 0n, at: paid?.at ?? Date.now() };
    showPaid();
  }

  function showPaid(): void {
    if (!paid) return;
    const p = paid;
    reported.hidden = true;
    if (p.status === 'reported' || p.status === 'demo') payHost.hidden = true;
    demoBtn.hidden = true;
    rateBtn.hidden = true;
    setDetectNote();
    const statusText =
      p.status === 'confirmed' ? 'Paid. Confirmed on the network.'
      : p.status === 'seen' ? 'Payment seen on the network. Waiting for it to confirm.'
      : p.status === 'sent' ? 'Payment sent from your wallet.'
      : p.status === 'demo' ? 'Demo: simulated payment on the test network.'
      : 'Marked as paid by the person paying. Not checked on the network.';
    clear(receipt);
    receipt.hidden = false;
    const dl = el('dl', { class: 'lk-dl' });
    dl.append(row('Status', statusText));
    if (p.koinu > 0n) dl.append(row('Amount', `${formatDoge(p.koinu)} DOGE` + (fiat ? ` (${formatFiat(fiat.minor, fiat.currency)}${quote ? ` at 1 DOGE = ${formatFiat(BigInt(quote.priceE8) / 1_000_000n, fiat.currency)}` : ''})` : '')));
    else dl.append(row('Amount', 'Not recorded'));
    dl.append(row('Paid to', el('span', { class: 'lk-mono' }, link.address)));
    if (link.note) dl.append(row('For', link.note));
    if (link.invoice) dl.append(row('Invoice', link.invoice));
    const owner = listed as VerifiedEntry | null;
    dl.append(row('Requested by', owner ? `${link.name || owner.name} (verified: ${ownerLabel(owner.url)})` : link.name ? `${link.name} (name as given)` : 'Not given'));
    dl.append(row('Date', formatDateTime(p.at)));
    dl.append(row('Transaction', p.txid ? el('span', { class: 'lk-mono' }, p.txid) : 'Not available on this page'));
    const print = el('button', { type: 'button', class: 'u-btn' }, 'Save receipt');
    print.addEventListener('click', () => {
      document.body.classList.add('lk-print-receipt');
      window.print();
    });
    window.addEventListener('afterprint', () => document.body.classList.remove('lk-print-receipt'));
    receipt.append(
      el('div', { class: 'lk-check', role: 'img', 'aria-label': 'Done' }),
      el('h2', { id: 'rc-h' }, p.status === 'confirmed' ? 'Payment received' : p.status === 'reported' || p.status === 'demo' ? 'Receipt' : 'Payment sent'),
      dl,
      el('div', { class: 'u-row lk-pad lk-noprint' }, print),
      el('p', { class: 'lk-printonly' }, 'Made with DogeJS. This receipt was made on the payer\'s device.'),
    );
    receipt.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function applyRate(q: Quote | null): void {
    quote = q;
    if (!fiat) return;
    if (!q) {
      koinu = null;
      rateLine.textContent = 'We could not get the DOGE price just now.';
      rateBtn.textContent = 'Try again';
      showAmount();
      mountWidget();
      return;
    }
    let k = fiatToKoinu(fiat.minor, BigInt(q.priceE8));
    if (k < MIN_KOINU) k = MIN_KOINU;
    koinu = k;
    rateLine.textContent = `1 DOGE = ${formatFiat(BigInt(q.priceE8) / 1_000_000n, fiat.currency)} (${q.source}, ${clock(q.fetchedAt)}). The DOGE amount is fixed while you pay.`;
    rateBtn.textContent = 'Update price';
    showAmount();
    mountWidget();
  }

  async function loadRate(): Promise<void> {
    if (!fiat) return;
    rateBtn.disabled = true;
    rateLine.textContent = 'Getting the DOGE price...';
    const q = await fetchQuote((u, i) => fetch(u, { ...i, cache: 'no-store', credentials: 'omit' }), fiat.currency);
    rateBtn.disabled = false;
    applyRate(q);
  }

  showAmount();
  if (fiat) {
    amountBox.append(el('div', { class: 'u-row' }, rateBtn));
    rateBtn.addEventListener('click', () => void loadRate());
    void loadRate();
  } else mountWidget();

  reported.addEventListener('click', () => markPaid('reported', {}));
  if (demo) {
    const sim = new DemoSource();
    demoBtn.addEventListener('click', () => {
      const k = koinu ?? 2_000_000_000n;
      markPaid('demo', { txid: sim.pay(DEMO_ADDRESS, k), amountKoinu: k.toString() });
    });
    actions.append(demoBtn);
  }
  setDetectNote();

  // Payment detection needs a server that answers and serves this network. Without one, say so plainly.
  if (demo && !link.server) {
    detect.textContent = 'Demo: use the button below to simulate a payment. Nothing is sent.';
    return;
  }
  async function startDetection(): Promise<void> {
    const r = await findServer(link.network, link.server, undefined, freeAllowed());
    if (!r.ok) {
      if (r.reason === 'paused') detect.textContent = `${pausedText(r.retryAt)} ${SERVER_NOTE}`;
      drawFreeNote();
      return;
    }
    detecting = true;
    apiUrl = r.url;
    usingFree = r.free;
    if (widget && !paid) {
      prepWidget(widget);
      widget.setAttribute('api', r.url);
    }
    setDetectNote();
  }
  void startDetection();
}

function boot(): void {
  const hash = location.hash;
  if (!hash || hash === '#') return invalid(true);
  const r = decodePayLink(hash);
  if (!r.ok) return invalid(false);
  render(r.link);
}
window.addEventListener('hashchange', () => location.reload());
boot();
