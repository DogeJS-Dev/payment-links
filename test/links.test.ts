import { describe, expect, it } from 'vitest';
import {
  cleanText, codePoints, decodePayLink, decodeTipPage, encodePayLink, encodeTipPage, fromBase64Url, toBase64Url, crc32,
  fiatToKoinu, formatDoge, dogeAttr, parseDogeAmount, parseFiatAmount, parsePriceE8, goalPercent, formatFiat,
  isIsoDate, formatDate, daysUntil, parseQuotes, LinkStore, tipsTo, sumTips, validateServerUrl, looksSecret, addressNetwork,
  MAX_FRAGMENT, isInitial, DemoSource, DEMO_ADDRESS, findServer, type PayLink, type TipPage, type SeenTx, type StorageLike, type Source,
} from '../src/index.js';

const TEST = 'nUCAGGgZEPN1QyknmQe1oAku817bQAFKFt';
const MAIN = 'DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L';

const pay = (o: Partial<PayLink> = {}): PayLink => ({
  network: 'testnet', address: TEST, amount: { kind: 'doge', koinu: 2_050_000_000n }, note: 'Logo design', invoice: 'INV-7', name: "Sam's Bakery", due: '2026-12-31', server: '', ...o,
});
const tip = (o: Partial<TipPage> = {}): TipPage => ({
  network: 'testnet', address: TEST, title: 'Coffee fund', message: 'Thanks!', goal: 100_000_000_000n, chips: [500_000_000n, 1_000_000_000n, 5_000_000_000n], color: 'green', initial: 'C', since: 1_790_000_000, server: '', ...o,
});

function fragOf(arr: unknown[], version = 1): string {
  const body = new TextEncoder().encode(JSON.stringify(arr));
  const sum = crc32(body);
  const all = new Uint8Array(body.length + 4);
  all.set(body);
  all.set([(sum >>> 24) & 255, (sum >>> 16) & 255, (sum >>> 8) & 255, sum & 255], body.length);
  return `${version}.${toBase64Url(all)}`;
}
const valid = ['t', TEST, 'd', '20.5', '', 'x', '', '', '', ''];

describe('base64url and crc', () => {
  it('round trips bytes of every length', () => {
    for (let n = 0; n < 20; n++) {
      const b = Uint8Array.from({ length: n }, (_, i) => (i * 37 + 11) & 255);
      expect(Array.from(fromBase64Url(toBase64Url(b)) ?? [])).toEqual(Array.from(b));
    }
  });
  it('is url safe and rejects bad input and non-canonical tails', () => {
    expect(toBase64Url(Uint8Array.from([251, 255, 254]))).toBe('-__-');
    expect(fromBase64Url('ab+/')).toBeNull();
    expect(fromBase64Url('abcde')).toBeNull();
    expect(fromBase64Url('AB')).toBeNull(); // leftover bits not zero
    expect(fromBase64Url('AA')).not.toBeNull();
  });
  it('crc32 known value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
});

describe('payment link codec', () => {
  it('round trips every amount kind', () => {
    for (const amount of [{ kind: 'none' }, { kind: 'doge', koinu: 1_000_000n }, { kind: 'doge', koinu: 123_456_789n }, { kind: 'fiat', currency: 'CAD', minor: 12_550n }] as PayLink['amount'][]) {
      const l = pay({ amount });
      const r = decodePayLink(encodePayLink(l));
      expect(r.ok && r.link).toEqual(l);
    }
  });
  it('round trips mainnet, empty optional fields and a server', () => {
    const l = pay({ network: 'mainnet', address: MAIN, note: '', invoice: '', name: '', due: '', server: 'https://es.example.org' });
    const r = decodePayLink('#' + encodePayLink(l));
    expect(r.ok && r.link).toEqual(l);
  });
  it('is versioned, URL safe and compact', () => {
    const f = encodePayLink(pay());
    expect(f.startsWith('1.')).toBe(true);
    expect(f).toMatch(/^1\.[A-Za-z0-9_-]+$/);
    expect(f.length).toBeLessThan(340);
  });
  it('unicode text survives', () => {
    const l = pay({ note: 'Café ☕ 日本語 Ωmega', name: 'Zoë' });
    const r = decodePayLink(encodePayLink(l));
    expect(r.ok && r.link.note).toBe('Café ☕ 日本語 Ωmega');
    expect(r.ok && r.link.name).toBe('Zoë');
  });
  it('refuses empty, unknown version and malformed', () => {
    expect(decodePayLink('')).toMatchObject({ ok: false });
    expect(decodePayLink('#')).toMatchObject({ ok: false });
    expect(decodePayLink(fragOf(valid, 2))).toMatchObject({ ok: false, reason: 'unknown version' });
    expect(decodePayLink(fragOf(valid, 0))).toMatchObject({ ok: false });
    expect(decodePayLink('abc')).toMatchObject({ ok: false });
    expect(decodePayLink('1.')).toMatchObject({ ok: false });
    expect(decodePayLink('1.!!!')).toMatchObject({ ok: false });
    expect(decodePayLink('1.AAAA')).toMatchObject({ ok: false });
    expect(decodePayLink('x'.repeat(MAX_FRAGMENT + 1))).toMatchObject({ ok: false, reason: 'too long' });
  });
  it('detects damaged or truncated links', () => {
    const f = encodePayLink(pay());
    expect(decodePayLink(f.slice(0, -3))).toMatchObject({ ok: false });
    expect(decodePayLink(f.slice(0, 40))).toMatchObject({ ok: false });
    for (const i of [5, 20, 60, f.length - 2]) {
      const c = f[i] === 'A' ? 'B' : 'A';
      expect(decodePayLink(f.slice(0, i) + c + f.slice(i + 1)).ok).toBe(false);
    }
  });
  it('refuses non-JSON, non-array and wrong shapes (with a good checksum)', () => {
    const bytes = (t: string) => {
      const b = new TextEncoder().encode(t);
      const s = crc32(b);
      const all = new Uint8Array(b.length + 4);
      all.set(b);
      all.set([(s >>> 24) & 255, (s >>> 16) & 255, (s >>> 8) & 255, s & 255], b.length);
      return '1.' + toBase64Url(all);
    };
    expect(decodePayLink(bytes('not json'))).toMatchObject({ ok: false });
    expect(decodePayLink(bytes('{"a":1}'))).toMatchObject({ ok: false });
    expect(decodePayLink(bytes('[]'))).toMatchObject({ ok: false, reason: 'wrong shape' });
    expect(decodePayLink(fragOf(valid.slice(0, 9)))).toMatchObject({ ok: false });
    expect(decodePayLink(fragOf([...valid, 'extra']))).toMatchObject({ ok: false });
  });
  it('refuses bad network and address', () => {
    expect(decodePayLink(fragOf(['x', ...valid.slice(1)]))).toMatchObject({ ok: false, reason: 'network' });
    expect(decodePayLink(fragOf(['m', TEST, ...valid.slice(2)]))).toMatchObject({ ok: false, reason: 'address' });
    expect(decodePayLink(fragOf(['t', MAIN, ...valid.slice(2)]))).toMatchObject({ ok: false, reason: 'address' });
    expect(decodePayLink(fragOf(['t', TEST.slice(0, -1) + 'x', ...valid.slice(2)]))).toMatchObject({ ok: false, reason: 'address' });
    expect(decodePayLink(fragOf(['t', 5, ...valid.slice(2)]))).toMatchObject({ ok: false });
    expect(decodePayLink(fragOf(['t', 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq', ...valid.slice(2)]))).toMatchObject({ ok: false });
  });
  it('enforces amount bounds', () => {
    const f = (kind: string, text: unknown, cur = '') => decodePayLink(fragOf(['t', TEST, kind, text, cur, '', '', '', '', '']));
    expect(f('d', '0.01').ok).toBe(true);
    expect(f('d', '0.00999999').ok).toBe(false);
    expect(f('d', '0').ok).toBe(false);
    expect(f('d', '1000000000').ok).toBe(true);
    expect(f('d', '1000000000.00000001').ok).toBe(false);
    expect(f('d', '1.123456789').ok).toBe(false);
    expect(f('d', '-5').ok).toBe(false);
    expect(f('d', '1e3').ok).toBe(false);
    expect(f('d', 5).ok).toBe(false);
    expect(f('d', '5', 'USD').ok).toBe(false);
    expect(f('f', '0.01', 'USD').ok).toBe(true);
    expect(f('f', '0', 'USD').ok).toBe(false);
    expect(f('f', '100000000', 'EUR').ok).toBe(true);
    expect(f('f', '100000000.01', 'EUR').ok).toBe(false);
    expect(f('f', '5', 'XYZ').ok).toBe(false);
    expect(f('f', '5.123', 'USD').ok).toBe(false);
    expect(f('z', '5').ok).toBe(false);
    expect(f('', '5').ok).toBe(false);
    expect(f('', '').ok).toBe(true);
  });
  it('enforces field lengths in code points', () => {
    const f = (note: string, invoice = '', name = '') => decodePayLink(fragOf(['t', TEST, '', '', '', note, invoice, name, '', '']));
    expect(f('a'.repeat(120)).ok).toBe(true);
    expect(f('a'.repeat(121)).ok).toBe(false);
    expect(f('😀'.repeat(120)).ok).toBe(true);
    expect(f('😀'.repeat(121)).ok).toBe(false);
    expect(f('', 'a'.repeat(24)).ok).toBe(true);
    expect(f('', 'a'.repeat(25)).ok).toBe(false);
    expect(f('', '', 'a'.repeat(60)).ok).toBe(true);
    expect(f('', '', 'a'.repeat(61)).ok).toBe(false);
    expect(f(5 as unknown as string).ok).toBe(false);
    expect(f('a'.repeat(5000)).ok).toBe(false);
  });
  it('strips bidi and control characters and markup brackets', () => {
    const r = decodePayLink(fragOf(['t', TEST, '', '', '', 'Pay‮evil‬ <b>now</b>\u0000​', 'I⁦N⁩V', 'A\u0007B', '', '']));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.link.note).toBe('Payevil bnow/b');
      expect(r.link.invoice).toBe('INV');
      expect(r.link.name).toBe('AB');
    }
  });
  it('checks the due date and server', () => {
    const f = (due: unknown, server: unknown = '') => decodePayLink(fragOf(['t', TEST, '', '', '', '', '', '', due, server]));
    expect(f('2026-02-29').ok).toBe(false);
    expect(f('2028-02-29').ok).toBe(true);
    expect(f('26-1-1').ok).toBe(false);
    expect(f('2026-13-01').ok).toBe(false);
    expect(f(20261231).ok).toBe(false);
    expect(f('', 'https://es.example.org').ok).toBe(true);
    expect(f('', 'javascript:alert(1)').ok).toBe(false);
    expect(f('', 'http://evil.example').ok).toBe(false);
    expect(f('', 'https://user:pw@es.example.org').ok).toBe(false);
    expect(f('', 'https://es.example.org/?x=1').ok).toBe(false);
    expect(f('', 'https://es.example.org/').ok).toBe(false); // not canonical
    expect(f('', 5).ok).toBe(false);
  });
});

describe('tip page codec', () => {
  it('round trips', () => {
    for (const t of [tip(), tip({ goal: null, initial: '', since: 0, server: 'https://es.example.org' }), tip({ network: 'mainnet', address: MAIN, color: 'violet', initial: 'Ж', title: 'Фонд' })]) {
      const r = decodeTipPage(encodeTipPage(t));
      expect(r.ok && r.page).toEqual(t);
    }
  });
  it('rejects every invalid field', () => {
    const base = ['t', TEST, 'Title', 'msg', '100', '5', '10', '50', 'gold', 'A', 0, ''];
    const f = (i: number, v: unknown) => decodeTipPage(fragOf(base.map((x, k) => (k === i ? v : x))));
    expect(f(0, 'q').ok).toBe(false);
    expect(f(1, MAIN).ok).toBe(false);
    expect(f(2, '').ok).toBe(false);
    expect(f(2, 'x'.repeat(61)).ok).toBe(false);
    expect(f(3, 'x'.repeat(201)).ok).toBe(false);
    expect(f(3, '').ok).toBe(true);
    expect(f(4, '0.001').ok).toBe(false);
    expect(f(4, '').ok).toBe(true);
    expect(f(4, 100).ok).toBe(false);
    expect(f(5, '').ok).toBe(false);
    expect(f(6, '0').ok).toBe(false);
    expect(f(7, '2000000000').ok).toBe(false);
    expect(f(8, 'pink').ok).toBe(false);
    expect(f(8, '__proto__').ok).toBe(false);
    expect(f(9, 'AB').ok).toBe(false);
    expect(f(9, '😀').ok).toBe(false);
    expect(f(9, '$').ok).toBe(false);
    expect(f(9, '').ok).toBe(true);
    expect(f(10, -1).ok).toBe(false);
    expect(f(10, 1.5).ok).toBe(false);
    expect(f(10, 5).ok).toBe(false);
    expect(f(10, 1_790_000_000).ok).toBe(true);
    expect(f(10, '1').ok).toBe(false);
    expect(f(11, 'ftp://x.org').ok).toBe(false);
    expect(decodeTipPage(fragOf(base.slice(0, 11))).ok).toBe(false);
    expect(decodePayLink(encodeTipPage(tip())).ok).toBe(false);
    expect(decodeTipPage(encodePayLink(pay())).ok).toBe(false);
  });
  it('initial accepts letters and digits only', () => {
    expect(['A', 'z', '7', 'Ω', '日'].every(isInitial)).toBe(true);
    expect(['', 'AB', '😀', '!', ' ', '☕'].some(isInitial)).toBe(false);
  });
  it('detects damage', () => {
    const f = encodeTipPage(tip());
    const i = 30;
    expect(decodeTipPage(f.slice(0, i) + (f[i] === 'A' ? 'B' : 'A') + f.slice(i + 1)).ok).toBe(false);
  });
});

describe('text cleaning', () => {
  it('removes controls, bidi, zero width, markup, and collapses whitespace', () => {
    expect(cleanText('  a\tb\n\nc  ')).toBe('a b c');
    expect(cleanText('‮abc‬')).toBe('abc');
    expect(cleanText('a​b﻿c⁠')).toBe('abc');
    expect(cleanText('<img src=x onerror=1>')).toBe('img src=x onerror=1');
    expect(cleanText('\u0000\u001F\u007F\u0085')).toBe('');
    expect(cleanText(5)).toBe('');
    expect(cleanText('ab\uD800cd')).toBe('abcd');
    expect(cleanText('é')).toBe('é');
  });
  it('counts code points', () => {
    expect(codePoints('a😀b')).toBe(3);
  });
});

describe('dates', () => {
  it('validates and formats', () => {
    expect(isIsoDate('2026-12-31')).toBe(true);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('1999-01-01')).toBe(false);
    expect(formatDate('2026-12-05')).toBe('5 Dec 2026');
    expect(formatDate('nope')).toBe('');
    expect(daysUntil('2026-12-05', new Date(2026, 11, 1, 23, 0))).toBe(4);
    expect(daysUntil('2026-11-30', new Date(2026, 11, 1))).toBe(-1);
  });
});

describe('amount math', () => {
  it('parses DOGE amounts exactly', () => {
    expect(parseDogeAmount('20')).toEqual({ ok: true, koinu: 2_000_000_000n });
    expect(parseDogeAmount('0.1')).toEqual({ ok: true, koinu: 10_000_000n });
    expect(parseDogeAmount('0,5')).toEqual({ ok: true, koinu: 50_000_000n });
    expect(parseDogeAmount('1.12345678')).toEqual({ ok: true, koinu: 112_345_678n });
    expect(parseDogeAmount('0.00999999').ok).toBe(false);
    expect(parseDogeAmount('1.123456789').ok).toBe(false);
    expect(parseDogeAmount('abc').ok).toBe(false);
    expect(parseDogeAmount('-1').ok).toBe(false);
    expect(parseDogeAmount('1e5').ok).toBe(false);
    expect(parseDogeAmount('1000000001').ok).toBe(false);
    expect(parseDogeAmount('').ok).toBe(false);
  });
  it('parses fiat amounts in cents', () => {
    expect(parseFiatAmount('12.5')).toEqual({ ok: true, minor: 1250n });
    expect(parseFiatAmount('0.01')).toEqual({ ok: true, minor: 1n });
    expect(parseFiatAmount('0').ok).toBe(false);
    expect(parseFiatAmount('1.234').ok).toBe(false);
    expect(parseFiatAmount('100000000.01').ok).toBe(false);
  });
  it('formats', () => {
    expect(formatDoge(2_050_000_000n)).toBe('20.5');
    expect(formatDoge(100_000_000_000n)).toBe('1,000');
    expect(formatDoge(123_456_789n)).toBe('1.23456789');
    expect(dogeAttr(2_000_000_000n)).toBe('20');
    expect(dogeAttr(150_000_000n)).toBe('1.5');
    expect(formatFiat(123_456n, 'USD')).toBe('$1,234.56');
    expect(formatFiat(5n, 'GBP')).toBe('£0.05');
  });
  it('converts fiat to koinu at a rate, half up, with no floats', () => {
    const rate = parsePriceE8('0.08') as bigint;
    expect(rate).toBe(8_000_000n);
    expect(fiatToKoinu(1000n, rate)).toBe(12_500_000_000n); // $10 at $0.08 = 125 DOGE
    expect(fiatToKoinu(1n, rate)).toBe(12_500_000n); // 1 cent = 0.125 DOGE
    expect(fiatToKoinu(1n, 3n)).toBe(33_333_333_333_333n);
    expect(fiatToKoinu(10_000_000_000n, 1n)).toBe(10_000_000_000n * 100_000_000_000_000n);
    expect(() => fiatToKoinu(1n, 0n)).toThrow();
  });
  it('parses price tokens', () => {
    expect(parsePriceE8('0.057616')).toBe(5_761_600n);
    expect(parsePriceE8('5.7e-2')).toBe(5_700_000n);
    expect(parsePriceE8('1234')).toBe(123_400_000_000n);
    expect(parsePriceE8('0.123456785')).toBe(12_345_679n);
    expect(parsePriceE8('0')).toBeNull();
    expect(parsePriceE8('-1')).toBeNull();
    expect(parsePriceE8('abc')).toBeNull();
    expect(parsePriceE8('1e99')).toBeNull();
  });
  it('reads rate quotes from text', () => {
    const q = parseQuotes('{"dogecoin":{"usd":0.081234,"cad":0.11,"eur":0.07,"gbp":0.06,"aud":0.12,"last_updated_at":1790000000}}', 5);
    expect(q.USD?.priceE8).toBe('8123400');
    expect(q.AUD?.priceE8).toBe('12000000');
    expect(parseQuotes('{}', 1)).toEqual({});
    expect(parseQuotes('{"dogecoin":{"usd":"x"}}', 1)).toEqual({});
  });
});

describe('goal progress', () => {
  it('floors and caps', () => {
    expect(goalPercent(0n, 100n)).toBe(0);
    expect(goalPercent(1n, 100n)).toBe(1);
    expect(goalPercent(199n, 200n)).toBe(99);
    expect(goalPercent(200n, 200n)).toBe(100);
    expect(goalPercent(500n, 200n)).toBe(100);
    expect(goalPercent(50n, 0n)).toBe(0);
    expect(goalPercent(-5n, 10n)).toBe(0);
    expect(goalPercent(123_456_789_000_000n, 1_000_000_000_000_000n)).toBe(12);
  });
  const tx = (txid: string, to: string, k: bigint, confirmed: boolean, time?: number): SeenTx => ({ txid, outputs: [{ address: to, valueKoinu: k }, { address: 'other', valueKoinu: 7n }], status: time === undefined ? { confirmed } : { confirmed, blockTime: time } });
  it('sums only payments to the address, from the start time', () => {
    const txs = [tx('a', TEST, 500n, false), tx('b', TEST, 300n, true, 2000), tx('c', TEST, 900n, true, 900), tx('d', 'zzz', 4n, true, 3000)];
    const tips = tipsTo(TEST, txs, 1000);
    expect(tips.map((t) => t.txid)).toEqual(['a', 'b']);
    expect(sumTips(tips)).toBe(800n);
    expect(sumTips(tipsTo(TEST, txs, 0))).toBe(1700n);
    expect(tips[0]?.time).toBeUndefined();
    expect(tips[1]?.time).toBe(2000);
  });
  it('adds several outputs in one transaction', () => {
    const t: SeenTx = { txid: 'x', outputs: [{ address: TEST, valueKoinu: 5n }, { address: TEST, valueKoinu: 6n }], status: { confirmed: false } };
    expect(sumTips(tipsTo(TEST, [t], 0))).toBe(11n);
  });
});

describe('storage', () => {
  const saved = (n: number) => ({ id: 'id' + n, kind: 'p' as const, title: 'T' + n, fragment: encodePayLink(pay({ invoice: 'N' + n })), created: n });
  const mem = (): StorageLike & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
  };
  it('adds, lists newest first, removes', () => {
    const st = new LinkStore(mem(), 'k');
    expect(st.add(saved(1))).toBe(true);
    st.add(saved(2));
    expect(st.list().map((x) => x.id)).toEqual(['id2', 'id1']);
    st.remove('id2');
    expect(st.list().map((x) => x.id)).toEqual(['id1']);
    expect(st.ok).toBe(true);
  });
  it('keeps working from memory when storage is missing', () => {
    const st = new LinkStore(null, 'k');
    expect(st.ok).toBe(false);
    expect(st.add(saved(1))).toBe(false);
    expect(st.list()).toHaveLength(1);
  });
  it('survives storage that throws on read and write', () => {
    const bad: StorageLike = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); }, removeItem: () => { throw new Error('x'); } };
    const st = new LinkStore(bad, 'k');
    expect(st.list()).toEqual([]);
    expect(st.ok).toBe(false);
    expect(st.add(saved(1))).toBe(false);
    expect(st.list()).toHaveLength(1);
    expect(st.remove('id1')).toBe(false);
    expect(st.list()).toHaveLength(0);
  });
  it('survives a full quota only on write', () => {
    const s = mem();
    s.setItem = () => { throw new DOMException('quota', 'QuotaExceededError'); };
    const st = new LinkStore(s, 'k');
    expect(st.add(saved(1))).toBe(false);
    expect(st.ok).toBe(false);
    expect(st.list()).toHaveLength(1);
  });
  it('ignores corrupt and hostile stored data', () => {
    const s = mem();
    s.setItem('k', '{not json');
    expect(new LinkStore(s, 'k').list()).toEqual([]);
    s.setItem('k', JSON.stringify([saved(1), { id: 5 }, { ...saved(2), fragment: '<script>' }, { ...saved(3), kind: 'x' }, null, 'str']));
    expect(new LinkStore(s, 'k').list().map((x) => x.id)).toEqual(['id1']);
    s.setItem('k', '{"a":1}');
    expect(new LinkStore(s, 'k').list()).toEqual([]);
  });
  it('replaces a duplicate and caps the list', () => {
    const st = new LinkStore(mem(), 'k');
    st.add(saved(1));
    st.add({ ...saved(1), id: 'other' });
    expect(st.list()).toHaveLength(1);
    for (let i = 0; i < 130; i++) st.add(saved(100 + i));
    expect(st.list().length).toBe(100);
  });
});

describe('misc', () => {
  it('detects secrets and addresses', () => {
    expect(looksSecret('abandon '.repeat(11) + 'about')).toBe(true);
    expect(looksSecret('a'.repeat(64))).toBe(true);
    expect(looksSecret(TEST)).toBe(false);
    expect(addressNetwork(TEST)).toBe('testnet');
    expect(addressNetwork(MAIN)).toBe('mainnet');
    expect(addressNetwork('hello')).toBeNull();
    expect(addressNetwork('')).toBeNull();
  });
  it('validates server urls', () => {
    expect(validateServerUrl('https://a.example.org/').ok).toBe(true);
    expect(validateServerUrl('http://localhost:3000').ok).toBe(true);
    expect(validateServerUrl('http://a.example.org').ok).toBe(false);
    expect(validateServerUrl('').ok).toBe(false);
  });
  it('the demo source reports payments to the demo address only', async () => {
    const d = new DemoSource(() => 1_790_000_000_000);
    d.pay(DEMO_ADDRESS, 500n);
    d.pay('other', 9n);
    const txs = await d.getAddressTransactions(DEMO_ADDRESS);
    expect(sumTips(tipsTo(DEMO_ADDRESS, txs, 0))).toBe(500n);
  });
  it('findServer reports unreachable and wrong network without throwing', async () => {
    const dead: Source = { name: 'x', getAddressTransactions: async () => [], getTipHeight: async () => { throw new Error('down'); }, getNetwork: async () => 'testnet' };
    expect(await findServer('testnet', 'https://a.example.org', () => dead)).toEqual({ ok: false, reason: 'unreachable' });
    const good: Source = { name: 'x', getAddressTransactions: async () => [], getTipHeight: async () => 5, getNetwork: async () => 'testnet' };
    const r = await findServer('testnet', 'https://a.example.org', () => good);
    expect(r.ok).toBe(true);
    const main: Source = { ...good, getNetwork: async () => 'mainnet' };
    expect(await findServer('testnet', 'https://a.example.org', () => main)).toEqual({ ok: false, reason: 'wrong-network' });
  });
});

import { serverNoteText } from '../src/common.js';
describe('serverNoteText', () => {
  it('says one calm sentence about live checking on the test network', () => {
    expect(serverNoteText('testnet', false)).toBe('Live payment checking needs your own server. The link works without it.');
  });
  it('names the free service on the main network and your server when set', () => {
    expect(serverNoteText('mainnet', false)).toContain('free public service');
    expect(serverNoteText('mainnet', true)).toContain('your server');
  });
});
