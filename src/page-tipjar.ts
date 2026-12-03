// /t/ : the hosted tip jar and donation page. Everything from the link is shown as text, never as markup.
import { clock, formatAgo, netTags } from './common.js';
import { decodeTipPage, type TipPage } from './codec.js';
import { byId, clear, copyWithFlash, el, flashButton } from './dom.js';
import { dogeAttr, formatDoge, goalPercent, parseDogeAmount } from './money.js';
import { DEMO_ADDRESS, DemoSource, findServer, FREE_POLL_SECONDS, FREE_REFRESH_MS, FREE_TX_LIMIT, publicSource, sumTips, tipsTo, TX_LIMIT, type Source, type Tip } from './source.js';
import { isPublicService, pausedText, rateLimited } from '../shared/public-service.js';
import { publicServiceNotice } from '../shared/server-ui.js';
import { trustBadge } from '../shared/verified-ui.js';
import { freeAllowed, setFreeAllowed } from './store.js';

const root = byId('lk-view');

function invalid(empty: boolean): void {
  clear(root);
  root.append(
    el('div', { class: 'u-card lk-invalid', role: 'alert' },
      el('h1', {}, empty ? 'Open a tip page link' : 'This page link is not valid'),
      el('p', { class: 'u-lead' }, empty ? 'This page shows a tip jar. Open it from the link you were sent.' : 'It may have been cut short when it was copied. Nothing from it was used. Ask the sender for a new link.'),
      el('p', { class: 'u-row lk-pad' }, el('a', { class: 'u-btn alt', href: '../tip/app/' }, 'Make your own tip page')),
    ),
  );
}

function render(page: TipPage): void {
  clear(root);
  const demo = false; // no simulated tips on the live page (pages made by the old demo button open as ordinary test pages)
  let koinu: bigint | null = page.chips[1];
  let custom = false;
  let apiUrl = '';
  let source: Source | null = null;
  let sourceLabel = '';
  let timer: ReturnType<typeof setInterval> | undefined;
  let usingFree = false;
  const freeNote = el('div', { class: 'lk-free' });
  const sim = demo ? new DemoSource() : null;
  if (sim) {
    const now = Date.now();
    const seed = [
      [3_000_000_000n, 50 * 60_000],
      [1_000_000_000n, 3 * 3_600_000],
      [5_000_000_000n, 26 * 3_600_000],
    ] as const;
    for (const [k, ago] of seed.slice().reverse()) sim.pay(DEMO_ADDRESS, k, now - ago);
  }

  // Who is behind the page: a green Verified badge when the address is on the public list, else "Why not verified?".
  const byText = el('span', { class: 'lk-by-t' }, page.message ? 'Words from the page owner' : 'Made by the page owner');
  const by = el('p', { class: 'lk-by ap-trust-line' }, byText, trustBadge(page.address, page.network === 'mainnet', { act: 'tip', howUrl: '../verified/', listUrl: '../verified/list.json' }, (e) => {
    if (e) byText.remove();
  }));
  if (page.network !== 'mainnet') by.hidden = true;
  const badge = el('span', { class: 'lk-badge', 'aria-hidden': 'true' }, page.initial || '');
  const head = el('div', { class: 'lk-tip-head' },
    page.initial ? badge : null,
    el('div', {}, el('h1', {}, page.title), page.message ? el('p', { class: 'lk-tip-msg' }, page.message) : null, by),
  );
  const net = netTags(page.network, demo);

  // Goal and recent tips: only when a server answers (or in the demo).
  const goalBox = el('div', { class: 'lk-goal', hidden: true });
  const recentBox = el('div', { class: 'lk-recent', hidden: true });

  // Amount
  const chipRow = el('div', { class: 'lk-chips', role: 'radiogroup', 'aria-label': 'Suggested amounts' });
  const chipBtns = page.chips.map((c, i) => {
    const b = el('button', { type: 'button', role: 'radio', class: 'lk-chip', 'aria-checked': String(i === 1), tabindex: i === 1 ? '0' : '-1' }, formatDoge(c), el('span', { class: 'lk-chip-u' }, ' DOGE'));
    b.addEventListener('click', () => {
      custom = false;
      other.value = '';
      koinu = c;
      sync();
    });
    return b;
  });
  chipRow.append(...chipBtns);
  chipRow.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    const cur = Math.max(0, chipBtns.findIndex((b) => b.getAttribute('aria-checked') === 'true'));
    const next = chipBtns[(cur + d + chipBtns.length) % chipBtns.length] as HTMLElement;
    next.focus();
    next.click();
  });
  const other = el('input', { type: 'text', id: 'lk-other', inputmode: 'decimal', autocomplete: 'off', placeholder: 'Other amount in DOGE', 'aria-describedby': 'lk-other-state' });
  const otherState = el('p', { class: 'u-help', id: 'lk-other-state', 'aria-live': 'polite' });
  other.addEventListener('input', () => {
    const t = other.value.trim();
    if (!t) {
      custom = false;
      koinu = null;
      otherState.textContent = '';
      sync();
      return;
    }
    custom = true;
    const r = parseDogeAmount(t);
    if (r.ok) {
      koinu = r.koinu;
      otherState.textContent = '';
    } else {
      koinu = null;
      otherState.textContent = r.reason;
    }
    sync();
  });
  const payHost = el('div', { class: 'lk-tip-pay' });
  const shareBtn = el('button', { type: 'button', class: 'u-btn alt sm' }, typeof navigator.share === 'function' ? 'Share this page' : 'Copy page link');
  shareBtn.addEventListener('click', async () => {
    const url = location.href;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: page.title, text: `Tip ${page.title} in DOGE`, url });
      } catch (e) {
        if (!(e instanceof DOMException && e.name === 'AbortError')) flashButton(shareBtn, 'Could not share', false);
      }
    } else await copyWithFlash(shareBtn, url);
  });
  const thanks = el('div', { class: 'u-ok lk-thanks', role: 'status', 'aria-live': 'polite', hidden: true },
    el('p', { class: 'lk-thanks-t' }, 'Thank you! Your tip is on its way.'),
    el('p', { class: 'u-help' }, 'Know someone who would like to chip in too?'), shareBtn);
  const demoBtn = demo ? el('button', { type: 'button', class: 'u-btn alt' }, 'Demo: simulate a tip') : null;

  const card = el('section', { class: 'u-card lk-tipcard', 'data-color': page.color },
    net, head, goalBox,
    chipRow,
    el('div', { class: 'lk-other' }, el('label', { for: 'lk-other', class: 'ap-sr' }, 'Other amount in DOGE'), other, otherState),
    payHost, freeNote, thanks, demoBtn ? el('div', { class: 'u-row lk-pad' }, demoBtn) : null,
  );
  root.append(card, recentBox);
  root.setAttribute('data-color', page.color);

  function sync(): void {
    chipBtns.forEach((b, i) => {
      const on = !custom && koinu === page.chips[i];
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on || (custom && i === 1) ? 0 : -1;
    });
    clear(payHost);
    if (koinu === null) {
      payHost.append(el('p', { class: 'u-help' }, 'Choose or type an amount to continue.'));
      return;
    }
    const w = document.createElement('doge-pay');
    w.setAttribute('mode', 'button');
    w.setAttribute('button-block', '');
    w.setAttribute('button-size', 'lg');
    w.setAttribute('button-label', `Tip ${formatDoge(koinu)} DOGE`);
    w.setAttribute('address', page.address);
    w.setAttribute('network', page.network);
    w.setAttribute('amount', dogeAttr(koinu));
    w.setAttribute('label', page.title);
    if (apiUrl) {
      prepWidget(w);
      w.setAttribute('api', apiUrl);
    }
    const done = (): void => {
      thanks.hidden = false;
      setTimeout(() => void refresh(), 4000);
    };
    w.addEventListener('doge-pay:sent', done);
    w.addEventListener('doge-pay:confirmed', done);
    payHost.append(w);
  }

  function showData(tips: Tip[], capped: boolean, label: string, at: number): void {
    const raised = sumTips(tips);
    clear(goalBox);
    if (page.goal !== null) {
      const pct = goalPercent(raised, page.goal);
      const bar = el('div', { class: 'lk-bar', role: 'progressbar', 'aria-label': 'Raised so far', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct) }, el('span', { class: 'lk-bar-fill', 'data-pct': String(pct) }));
      (bar.firstChild as HTMLElement).style.width = pct + '%';
      goalBox.append(
        el('p', { class: 'lk-goal-t' }, el('strong', {}, `${capped ? 'At least ' : ''}${formatDoge(raised)} DOGE`), ` raised so far of ${formatDoge(page.goal)} DOGE`),
        bar,
        el('p', { class: 'u-help' }, `${pct}% of the goal · ${label}, ${clock(at)}`),
      );
      goalBox.hidden = false;
    } else goalBox.hidden = true;
    clear(recentBox);
    const recent = tips.slice(0, 5);
    if (recent.length) {
      const list = el('ul', { class: 'lk-recent-list' });
      for (const t of recent) {
        list.append(el('li', {}, el('strong', {}, `${formatDoge(t.koinu)} DOGE`), el('span', { class: 'u-help' }, t.time === undefined ? 'just now (not confirmed yet)' : formatAgo(t.time * 1000, Date.now()))));
      }
      recentBox.append(el('h2', { class: 'lk-h2' }, 'Recent tips'), list, el('p', { class: 'u-help' }, `${label}, ${clock(at)}`));
      recentBox.hidden = false;
    } else recentBox.hidden = true;
  }

  async function refresh(): Promise<void> {
    const src = source;
    if (!src) return;
    const limit = usingFree ? FREE_TX_LIMIT : TX_LIMIT;
    try {
      const txs = await src.getAddressTransactions(page.address, { limit });
      const tips = tipsTo(page.address, txs, page.since);
      tips.sort((a, b) => (b.time ?? Number.MAX_SAFE_INTEGER) - (a.time ?? Number.MAX_SAFE_INTEGER));
      showData(tips, txs.length >= limit, sourceLabel, Date.now());
      drawFreeNote();
    } catch (e) {
      const limited = rateLimited(e);
      if (limited) drawFreeNote(pausedText(limited.retryAt));
      // Keep what is shown when the free service is only paused; hide figures that could not be read.
      if (!limited) {
        goalBox.hidden = true;
        recentBox.hidden = true;
      }
    }
  }

  function drawFreeNote(extra = ''): void {
    clear(freeNote);
    if (usingFree) {
      freeNote.append(publicServiceNotice('lk-free-note', 'Stop checking', () => {
        setFreeAllowed(false);
        usingFree = false;
        source = null;
        apiUrl = '';
        if (timer) clearInterval(timer);
        goalBox.hidden = true;
        recentBox.hidden = true;
        const w = payHost.querySelector('doge-pay');
        if (w) w.removeAttribute('api');
        drawFreeNote();
      }, extra));
    } else if (!page.server && page.network === 'testnet' && !demo) {
      freeNote.append(el('p', { class: 'u-help', id: 'lk-no-server' }, 'Live tip counting needs your own server, so this page shows no progress.'));
    } else if (!page.server && page.network === 'mainnet' && !freeAllowed()) {
      freeNote.append(el('p', { class: 'u-help', id: 'lk-free-off' }, 'The goal and recent tips need the free public service, which is off. ', el('button', { type: 'button', class: 'u-btn alt sm', id: 'lk-free-on', onclick: () => {
        setFreeAllowed(true);
        void connect();
      } }, 'Turn it on')));
    }
  }

  /** The free service is read through the page's own backend (with its request budget), more slowly. */
  function prepWidget(w: Element): void {
    if (!usingFree) return;
    const pw = w as Element & { backendFactory?: (api: string) => unknown };
    const def = pw.backendFactory;
    pw.backendFactory = (api: string) => (isPublicService(api) || !def ? publicSource() : def.call(pw, api));
    w.setAttribute('poll', String(FREE_POLL_SECONDS));
  }

  sync();
  if (demoBtn && sim) {
    source = sim;
    sourceLabel = 'Demo (simulated data)';
    void refresh();
    demoBtn.addEventListener('click', () => {
      sim.pay(DEMO_ADDRESS, koinu ?? page.chips[1]);
      thanks.hidden = false;
      void refresh();
    });
    return;
  }
  async function connect(): Promise<void> {
    const r = await findServer(page.network, page.server, undefined, freeAllowed());
    if (!r.ok) {
      drawFreeNote();
      return;
    }
    source = r.source;
    sourceLabel = r.host;
    apiUrl = r.url;
    usingFree = r.free;
    // Re-draw the button with detection on, unless the payment window is open.
    const w = payHost.querySelector('doge-pay');
    if (w) {
      prepWidget(w);
      w.setAttribute('api', r.url);
    }
    void refresh();
    if (timer) clearInterval(timer);
    timer = setInterval(() => void refresh(), usingFree ? FREE_REFRESH_MS : 60_000);
  }
  void connect();
  window.addEventListener('pagehide', () => timer && clearInterval(timer));
}

function boot(): void {
  const hash = location.hash;
  if (!hash || hash === '#') return invalid(true);
  const r = decodeTipPage(hash);
  if (!r.ok) return invalid(false);
  document.body.setAttribute('data-has-page', '1');
  render(r.page);
}
window.addEventListener('hashchange', () => location.reload());
boot();
