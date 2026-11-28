/**
 * The link fragment. Everything after `#` stays in the browser and never reaches a server.
 *
 *   <version>.<base64url of: JSON array as UTF-8, then a 4-byte CRC-32 of those bytes>
 *
 * The check bytes catch links that were cut short or garbled in a chat app. They are not a signature:
 * anyone can make a link, so the page always shows the full address and who asked is shown as unverified.
 */
import { addressOnNetwork, type Network } from './address.js';
import { cleanText, codePoints, isIsoDate, LIMITS } from './text.js';
import { MAX_FIAT_MINOR, MAX_KOINU, MIN_KOINU, isFiat, parseScaled, formatScaled, type Fiat } from './money.js';
import { validateServerUrl } from './server.js';

export const VERSION = 1;
/** Longest fragment we make or accept. */
export const MAX_FRAGMENT = 1800;

export const TIP_COLORS = ['gold', 'ink', 'green', 'blue', 'rose', 'violet'] as const;
export type TipColor = (typeof TIP_COLORS)[number];
export const MAX_GOAL_KOINU = MAX_KOINU;

/* ---------- bytes ---------- */
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
export function toBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] as number;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += B64[a >> 2];
    out += B64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    if (b !== undefined) out += B64[((b & 15) << 2) | ((c ?? 0) >> 6)];
    if (c !== undefined) out += B64[c & 63];
  }
  return out;
}
export function fromBase64Url(s: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) return null;
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const ch of s) {
    acc = (acc << 6) | B64.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 255);
      acc &= (1 << bits) - 1;
    }
  }
  // Leftover bits must be zero (canonical encoding), so one value has one spelling.
  if (acc !== 0) return null;
  return Uint8Array.from(out);
}
let CRC_TABLE: Uint32Array | undefined;
export function crc32(bytes: Uint8Array): number {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (const b of bytes) c = (CRC_TABLE[(c ^ b) & 255] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pack(version: number, value: unknown[]): string {
  const body = new TextEncoder().encode(JSON.stringify(value));
  const sum = crc32(body);
  const all = new Uint8Array(body.length + 4);
  all.set(body);
  all.set([(sum >>> 24) & 255, (sum >>> 16) & 255, (sum >>> 8) & 255, sum & 255], body.length);
  return `${version}.${toBase64Url(all)}`;
}

export type Fail = { ok: false; reason: string };
function unpack(fragment: string): { ok: true; version: number; value: unknown[] } | Fail {
  if (typeof fragment !== 'string') return { ok: false, reason: 'empty' };
  const f = fragment.startsWith('#') ? fragment.slice(1) : fragment;
  if (!f) return { ok: false, reason: 'empty' };
  if (f.length > MAX_FRAGMENT) return { ok: false, reason: 'too long' };
  const m = /^(\d{1,3})\.([A-Za-z0-9_-]+)$/.exec(f);
  if (!m) return { ok: false, reason: 'malformed' };
  const version = Number(m[1]);
  if (version !== VERSION) return { ok: false, reason: 'unknown version' };
  const bytes = fromBase64Url(m[2] as string);
  if (!bytes || bytes.length < 6) return { ok: false, reason: 'malformed' };
  const body = bytes.subarray(0, bytes.length - 4);
  const want = (((bytes[bytes.length - 4] as number) << 24) | ((bytes[bytes.length - 3] as number) << 16) | ((bytes[bytes.length - 2] as number) << 8) | (bytes[bytes.length - 1] as number)) >>> 0;
  if (crc32(body) !== want) return { ok: false, reason: 'damaged' };
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(body);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (!Array.isArray(value)) return { ok: false, reason: 'malformed' };
  return { ok: true, version, value };
}

/* ---------- field checks ---------- */
function str(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  if (codePoints(v) > max * 4) return null; // absurd input is refused, not clipped
  const c = cleanText(v);
  if (codePoints(c) > max) return null;
  return c;
}

/** A DOGE amount as text, "" for none. Canonical: no leading zeros, no trailing zeros. */
function dogeField(v: unknown, min: bigint, max: bigint): bigint | null | undefined {
  if (v === '') return null;
  if (typeof v !== 'string') return undefined;
  const k = parseScaled(v, 8);
  if (k === null || k < min || k > max) return undefined;
  return k;
}
const dogeText = (k: bigint): string => formatScaled(k, 8, 0);

/* ---------- payment links ---------- */
export type Amount =
  | { kind: 'none' }
  | { kind: 'doge'; koinu: bigint }
  | { kind: 'fiat'; currency: Fiat; minor: bigint };

export interface PayLink {
  network: Network;
  address: string;
  amount: Amount;
  /** What it is for. */
  note: string;
  invoice: string;
  /** Name given by the link's creator. Not verified. */
  name: string;
  /** YYYY-MM-DD or "". */
  due: string;
  /** Optional Esplora server for payment detection. */
  server: string;
}

const NET_CODE: Record<Network, string> = { mainnet: 'm', testnet: 't' };

/** Fields: [network, address, amountKind, amountText, currency, note, invoice, name, due, server] */
export function encodePayLink(link: PayLink): string {
  const a = link.amount;
  const kind = a.kind === 'none' ? '' : a.kind === 'doge' ? 'd' : 'f';
  const text = a.kind === 'doge' ? dogeText(a.koinu) : a.kind === 'fiat' ? formatScaled(a.minor, 2, 0) : '';
  const cur = a.kind === 'fiat' ? a.currency : '';
  const out = pack(VERSION, [NET_CODE[link.network], link.address, kind, text, cur, link.note, link.invoice, link.name, link.due, link.server]);
  return out;
}

export type PayResult = { ok: true; link: PayLink } | Fail;

export function decodePayLink(fragment: string): PayResult {
  const u = unpack(fragment);
  if (!u.ok) return u;
  const v = u.value;
  if (v.length !== 10) return { ok: false, reason: 'wrong shape' };
  const [net, address, kind, text, cur, note, invoice, name, due, server] = v;
  const network: Network | null = net === 'm' ? 'mainnet' : net === 't' ? 'testnet' : null;
  if (!network) return { ok: false, reason: 'network' };
  if (typeof address !== 'string' || !addressOnNetwork(address, network)) return { ok: false, reason: 'address' };
  let amount: Amount;
  if (kind === '') {
    if (text !== '' || cur !== '') return { ok: false, reason: 'amount' };
    amount = { kind: 'none' };
  } else if (kind === 'd') {
    if (cur !== '') return { ok: false, reason: 'amount' };
    const k = dogeField(text, MIN_KOINU, MAX_KOINU);
    if (k === null || k === undefined) return { ok: false, reason: 'amount' };
    amount = { kind: 'doge', koinu: k };
  } else if (kind === 'f') {
    if (!isFiat(cur) || typeof text !== 'string') return { ok: false, reason: 'amount' };
    const m = parseScaled(text, 2);
    if (m === null || m < 1n || m > MAX_FIAT_MINOR) return { ok: false, reason: 'amount' };
    amount = { kind: 'fiat', currency: cur, minor: m };
  } else return { ok: false, reason: 'amount' };
  const n = str(note, LIMITS.note);
  const inv = str(invoice, LIMITS.invoice);
  const nm = str(name, LIMITS.name);
  if (n === null || inv === null || nm === null) return { ok: false, reason: 'text' };
  if (typeof due !== 'string' || (due !== '' && !isIsoDate(due))) return { ok: false, reason: 'due' };
  const srv = checkServerField(server);
  if (srv === null) return { ok: false, reason: 'server' };
  return { ok: true, link: { network, address, amount, note: n, invoice: inv, name: nm, due, server: srv } };
}

function checkServerField(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  if (v === '') return '';
  const c = validateServerUrl(v);
  return c.ok && c.url === v ? v : null;
}

/* ---------- tip and donation pages ---------- */
export interface TipPage {
  network: Network;
  address: string;
  title: string;
  message: string;
  /** Goal in koinu, or null. */
  goal: bigint | null;
  /** Three suggested amounts, koinu. */
  chips: [bigint, bigint, bigint];
  color: TipColor;
  /** One letter or digit, "" for none. */
  initial: string;
  /** Count received from this time (unix seconds), 0 for all history. */
  since: number;
  server: string;
}

export const MIN_SINCE = 1_356_998_400; // 2013-01-01
export const MAX_SINCE = 4_102_444_800; // 2100-01-01

/** One letter or digit (any script), nothing else: no emoji, no symbols. */
export function isInitial(s: string): boolean {
  return /^[\p{L}\p{N}]$/u.test(s) && !/\p{Extended_Pictographic}/u.test(s);
}

/** Fields: [network, address, title, message, goal, chip1, chip2, chip3, color, initial, since, server] */
export function encodeTipPage(t: TipPage): string {
  return pack(VERSION, [
    NET_CODE[t.network],
    t.address,
    t.title,
    t.message,
    t.goal === null ? '' : dogeText(t.goal),
    dogeText(t.chips[0]),
    dogeText(t.chips[1]),
    dogeText(t.chips[2]),
    t.color,
    t.initial,
    t.since,
    t.server,
  ]);
}

export type TipResult = { ok: true; page: TipPage } | Fail;

export function decodeTipPage(fragment: string): TipResult {
  const u = unpack(fragment);
  if (!u.ok) return u;
  const v = u.value;
  if (v.length !== 12) return { ok: false, reason: 'wrong shape' };
  const [net, address, title, message, goal, c1, c2, c3, color, initial, since, server] = v;
  const network: Network | null = net === 'm' ? 'mainnet' : net === 't' ? 'testnet' : null;
  if (!network) return { ok: false, reason: 'network' };
  if (typeof address !== 'string' || !addressOnNetwork(address, network)) return { ok: false, reason: 'address' };
  const ti = str(title, LIMITS.title);
  const me = str(message, LIMITS.message);
  if (ti === null || me === null || ti === '') return { ok: false, reason: 'text' };
  const g = dogeField(goal, MIN_KOINU, MAX_GOAL_KOINU);
  if (g === undefined) return { ok: false, reason: 'goal' };
  const chips: bigint[] = [];
  for (const c of [c1, c2, c3]) {
    const k = dogeField(c, MIN_KOINU, MAX_KOINU);
    if (k === null || k === undefined) return { ok: false, reason: 'chips' };
    chips.push(k);
  }
  if (typeof color !== 'string' || !(TIP_COLORS as readonly string[]).includes(color)) return { ok: false, reason: 'color' };
  if (typeof initial !== 'string' || (initial !== '' && !isInitial(initial))) return { ok: false, reason: 'initial' };
  if (typeof since !== 'number' || !Number.isInteger(since) || (since !== 0 && (since < MIN_SINCE || since > MAX_SINCE))) return { ok: false, reason: 'since' };
  const srv = checkServerField(server);
  if (srv === null) return { ok: false, reason: 'server' };
  return {
    ok: true,
    page: { network, address, title: ti, message: me, goal: g, chips: chips as [bigint, bigint, bigint], color: color as TipColor, initial, since, server: srv },
  };
}

/** Cleans the creator's text the way decoding will, so what they preview is what the page shows. */
export function cleanLinkText(s: string, max: number): string {
  const c = cleanText(s);
  let out = '';
  let n = 0;
  for (const ch of c) {
    if (n >= max) break;
    out += ch;
    n++;
  }
  return out.trim();
}
