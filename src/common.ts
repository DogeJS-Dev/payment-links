import { addressHint, addressNetwork, type Network } from './address.js';
import { byId, copyWithFlash, downloadBlob, el, flashButton, setSvg, wireDialog } from './dom.js';
import { qrPngBlob, qrSvg } from './qr.js';
import { looksSecret } from './secrets.js';

/** Where made links point. Always the real site, so a link made anywhere works for the person who gets it. */
export const SITE = 'https://dogejs.com';

export function setState(node: HTMLElement, text: string, kind?: 'ok' | 'bad'): void {
  node.textContent = text;
  node.className = 'u-help ap-state' + (kind ? ' u-' + kind : '');
}

export const NET_NAME: Record<Network, string> = { mainnet: 'main network', testnet: 'test network' };

/**
 * Wires the address field of a builder: green check and network when valid, plain hints when not,
 * and quiet refusal (the field is cleared) when a private key or recovery phrase is pasted.
 */
export function bindAddress(input: HTMLInputElement, state: HTMLElement, onChange: (address: string, network: Network | null) => void): { check(): void } {
  const check = (): void => {
    let v = input.value.trim();
    if (looksSecret(v)) {
      input.value = '';
      v = '';
      setState(state, 'That looks like a private key or recovery phrase, so we cleared it. Paste your receiving address instead. It starts with D.', 'bad');
      return onChange('', null);
    }
    if (!v) {
      setState(state, 'Payments will arrive at this address.');
      return onChange('', null);
    }
    const net = addressNetwork(v);
    if (!net) {
      setState(state, addressHint(v), 'bad');
      return onChange('', null);
    }
    setState(state, 'Looks good.', 'ok');
    onChange(v, net);
  };
  input.addEventListener('input', check);
  input.addEventListener('paste', () => setTimeout(check, 0));
  return { check };
}

/** Today plus `days`, as YYYY-MM-DD in the local calendar. */
export function isoInDays(days: number, from: Date = new Date()): string {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + days);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export interface OutputHandle {
  set(url: string | null, previewHref: string, shareTitle: string, shareText: string): void;
}

/**
 * The shared "link output": a read-only field, Copy link (green Copied), Share (Web Share API when the browser has it),
 * Preview and a QR code of the link. `onUse` runs when the person copies or shares (so the builder can keep it in My links).
 */
export function bindOutput(ids: { url: string; copy: string; share: string; preview: string; qr: string; note: string }, onUse: () => void): OutputHandle {
  const url = byId<HTMLInputElement>(ids.url);
  const copy = byId<HTMLButtonElement>(ids.copy);
  const share = byId<HTMLButtonElement>(ids.share);
  const preview = byId<HTMLAnchorElement>(ids.preview);
  const qr = byId(ids.qr);
  const note = byId(ids.note);
  let shareData: { title: string; text: string } = { title: '', text: '' };
  const email = document.getElementById('send-email') as HTMLAnchorElement | null;
  const sms = document.getElementById('send-sms') as HTMLAnchorElement | null;
  const png = document.getElementById('qr-png');
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  share.hidden = !canShare;
  url.addEventListener('focus', () => url.select());
  copy.addEventListener('click', async () => {
    if (!url.value) return;
    const ok = await copyWithFlash(copy, url.value);
    if (!ok) url.select();
    note.textContent = ok ? 'Link copied. Paste it into a message or an email.' : '';
    if (ok) onUse();
  });
  share.addEventListener('click', async () => {
    if (!url.value) return;
    try {
      await navigator.share({ title: shareData.title, text: shareData.text, url: url.value });
      onUse();
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) flashButton(share, 'Could not share', false);
    }
  });
  png?.addEventListener('click', async () => {
    if (!url.value) return;
    const blob = await qrPngBlob(url.value, 1024);
    if (!blob) return flashButton(png, 'Could not save', false);
    downloadBlob('dogejs-qr.png', blob);
    flashButton(png, 'Saved', true);
    onUse();
  });
  return {
    set(u, previewHref, title, text) {
      url.value = u ?? '';
      shareData = { title, text };
      for (const a of [email, sms]) if (a) (u ? a.removeAttribute('aria-disabled') : a.setAttribute('aria-disabled', 'true'));
      if (email) email.href = u ? mailtoLink(title, text, u) : '#';
      if (sms) sms.href = u ? smsLink(text, u) : '#';
      if (u) {
        preview.href = previewHref;
        preview.removeAttribute('aria-disabled');
        setSvg(qr, qrSvg(u, 'QR code of the link'));
      } else {
        preview.removeAttribute('href');
        preview.setAttribute('aria-disabled', 'true');
        qr.replaceChildren();
      }
      note.textContent = '';
    },
  };
}

/** mailto: link with the message prefilled. Nothing is sent by us: the person's own mail app opens. */
export function mailtoLink(subject: string, text: string, url: string): string {
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`${text}\n\n${url}`)}`;
}

/** sms: link with the message prefilled (the "?&body=" form works on both iPhone and Android). */
export function smsLink(text: string, url: string): string {
  return `sms:?&body=${encodeURIComponent(`${text} ${url}`)}`;
}

/** The "Advanced" dialog of a builder: opened by #adv-open, and by any "Change" link (#server-change). */
export function bindAdvanced(): { open(): void } {
  const d = wireDialog(byId<HTMLDialogElement>('adv-modal'), [byId('adv-open')]);
  byId('server-change').addEventListener('click', (e) => d.open(e.currentTarget as Element));
  return { open: () => d.open() };
}

/** Words under the result about live payment checking: one calm sentence and a "Change" link. */
export function serverNote(network: Network, ownServer: boolean, _open: () => void): void {
  byId('server-note-t').textContent = serverNoteText(network, ownServer);
}

export function serverNoteText(network: Network, ownServer: boolean): string {
  if (ownServer) return 'Payments are checked with your server.';
  if (network === 'testnet') return 'Live payment checking needs your own server. The link works without it.';
  return 'Payments are checked with a free public service.';
}

/** Marks steps 2 and 3 usable or not (dimmed and inert) and updates the 1-2-3 progress row. */
export function setSteps(progress: HTMLElement, steps: HTMLElement[], unlocked: boolean, done: boolean[]): void {
  for (const s of steps) {
    s.classList.toggle('is-dim', !unlocked);
    s.toggleAttribute('inert', !unlocked);
    s.setAttribute('aria-disabled', String(!unlocked));
  }
  const cur = done.indexOf(false);
  progress.querySelectorAll('li').forEach((li, i) => {
    li.classList.toggle('is-done', !!done[i]);
    li.classList.toggle('is-current', i === cur || (cur === -1 && i === 2));
    if (done[i]) li.setAttribute('aria-label', `Step ${i + 1} done`);
    else li.removeAttribute('aria-label');
  });
}

export function formatAgo(thenMs: number, nowMs: number): string {
  const s = Math.max(0, Math.round((nowMs - thenMs) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = new Date(thenMs);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function clock(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** The test-network labels at the top of a hosted page: the Demo pill (demo pages only) and a plain "not real money" tag. */
export function netTags(network: Network, demo: boolean): HTMLElement | null {
  if (network !== 'testnet') return null;
  return el('div', { class: 'ap-tags' }, demo ? el('span', { class: 'ap-demo' }, 'Demo') : null, el('span', { class: 'u-tag plain' }, 'Test payment: not real money'));
}

/** Text that came from whoever made the link, with the small "not verified" chip next to it. */
export function unverified(label: string): HTMLElement {
  return el('span', { class: 'ap-unverified' }, label);
}
