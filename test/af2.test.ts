// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { csvCell, madeWhen, savedCsv, savedView } from '../src/mine.js';
import { buildSheet, defaultPaper, isSheetSize, SHEET_SIZES } from '../src/sheet.js';
import { encodePayLink, encodeTipPage, type PayLink } from '../src/index.js';
import { LinkStore, type SavedLink } from '../src/store.js';

const ADDR = 'DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L';
const SITE = 'https://dogejs.com';
const pay = (over: Partial<PayLink> = {}): PayLink => ({ network: 'mainnet', address: ADDR, amount: { kind: 'doge', koinu: 2_500_000_000n }, note: 'Logo design, June', invoice: 'INV-7', name: '', due: '', server: '', ...over });

describe('My links (round AF2)', () => {
  it('shows name, amount and invoice read back from the link itself', () => {
    const it1: SavedLink = { id: 'a', kind: 'p', title: 'old title', fragment: encodePayLink(pay()), created: 0 };
    expect(savedView(it1, SITE)).toMatchObject({ name: 'Logo design, June', amount: '25 DOGE', extra: 'Invoice INV-7', ok: true });
    const it2: SavedLink = { id: 'b', kind: 'p', title: 't', fragment: encodePayLink(pay({ amount: { kind: 'fiat', currency: 'USD', minor: 1800n }, invoice: '' })), created: 0 };
    expect(savedView(it2, SITE).amount).toBe('$18.00');
    const it3: SavedLink = { id: 'c', kind: 'p', title: 't', fragment: encodePayLink(pay({ amount: { kind: 'none' }, note: '' })), created: 0 };
    expect(savedView(it3, SITE)).toMatchObject({ name: 'Payment', amount: 'Any amount' });
    const tip = encodeTipPage({ network: 'mainnet', address: ADDR, title: 'Coffee fund', message: '', goal: 50_000_000_000n, chips: [500_000_000n, 1_000_000_000n, 5_000_000_000n], color: 'gold', initial: 'C', since: 0, server: '' } as never);
    expect(savedView({ id: 'd', kind: 't', title: 'x', fragment: tip, created: 0 }, SITE)).toMatchObject({ name: 'Coffee fund', amount: 'Goal 500 DOGE', url: `${SITE}/t/#${tip}` });
    // a damaged entry still shows its saved title
    expect(savedView({ id: 'e', kind: 'p', title: 'kept title', fragment: '1.AAAA', created: 0 }, SITE)).toMatchObject({ name: 'kept title', ok: false });
  });

  it('exports a CSV that a spreadsheet cannot run as a formula', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('a,b')).toBe('"a,b"');
    const items: SavedLink[] = [{ id: 'a', kind: 'p', title: 't', fragment: encodePayLink(pay({ note: '=cmd' })), created: Date.UTC(2026, 10, 30, 12) }];
    const csv = savedCsv(items, SITE);
    expect(csv.split('\r\n')[0]).toBe('created,type,name,amount,invoice,link');
    expect(csv.split('\r\n')[1]).toMatch(/^2026-11-30T12:00:00.000Z,payment link,'=cmd,25 DOGE,INV-7,https:\/\/dogejs.com\/p\/#1\./);
  });

  it('says when a link was made in plain words', () => {
    const now = new Date(2026, 10, 30, 15, 0).getTime();
    expect(madeWhen(new Date(2026, 10, 30, 9, 5).getTime(), now)).toMatch(/^Today, /);
    expect(madeWhen(new Date(2026, 10, 29, 9, 5).getTime(), now)).toMatch(/^Yesterday, /);
    expect(madeWhen(new Date(2026, 9, 2).getTime(), now)).not.toMatch(/Today|Yesterday/);
  });

  it('keeps the same entry while a draft is edited (same id replaces, created kept by the caller)', () => {
    const m = new Map<string, string>();
    const st = new LinkStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }, 'k');
    st.add({ id: 'x', kind: 'p', title: 'a', fragment: encodePayLink(pay()), created: 1 });
    st.add({ id: 'x', kind: 'p', title: 'b', fragment: encodePayLink(pay({ note: 'other' })), created: 1 });
    expect(st.list().map((i) => i.title)).toEqual(['b']);
  });
});

describe('print sizes (round AF2)', () => {
  it('offers US Letter and a small card, and picks Letter paper for US and Canada', () => {
    expect(SHEET_SIZES.map((s) => s.id)).toEqual(['a6', 'a5', 'a4', 'letter', 'card']);
    expect(isSheetSize('card')).toBe(true);
    expect(isSheetSize('a3')).toBe(false);
    expect(defaultPaper('en-US')).toBe('letter');
    expect(defaultPaper('fr-CA')).toBe('letter');
    expect(defaultPaper('en-GB')).toBe('a4');
    expect(defaultPaper('de')).toBe('a4');
    const s = buildSheet({ kicker: 'Tip in DOGE', title: 'Corner Coffee', url: 'https://dogejs.com/t/#1.x', how: 'Scan', address: ADDR, host: 'dogejs.com/t/' }, 'card');
    expect(s.className).toBe('ap-sheet sz-card');
    expect(s.querySelector('.ap-sheet-qr svg')).not.toBeNull();
  });
});
