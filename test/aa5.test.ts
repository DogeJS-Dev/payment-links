import { describe, expect, it } from 'vitest';
import { dueIcs } from '../src/ics.js';
import { mailtoLink, smsLink } from '../src/common.js';
import { decodePayLink, encodePayLink, type PayLink } from '../src/index.js';

describe('calendar entry', () => {
  it('makes a one-day all-day event and ends it the next day, even across a month and a year', () => {
    const s = dueIcs('2026-12-31', 'Pay: Logo, June; part 2', 'Invoice INV-7', new Date(Date.UTC(2026, 10, 29, 10, 5, 9)))!;
    expect(s).toContain('DTSTART;VALUE=DATE:20261231');
    expect(s).toContain('DTEND;VALUE=DATE:20270101');
    expect(s).toContain('SUMMARY:Pay: Logo\\, June\; part 2');
    expect(s).toContain('DTSTAMP:20261129T100509Z');
    expect(s.split('\r\n')[0]).toBe('BEGIN:VCALENDAR');
    expect(s.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
  it('refuses anything that is not a plain date', () => {
    expect(dueIcs('31/12/2026', 'x', 'y')).toBeNull();
    expect(dueIcs('', 'x', 'y')).toBeNull();
  });
  it('cannot be tricked into an extra line by the text', () => {
    const s = dueIcs('2026-01-02', 'a\r\nATTENDEE:evil', 'b\nc')!;
    expect(s).not.toContain('\r\nATTENDEE');
    expect(s).toContain('SUMMARY:a\\nATTENDEE:evil');
  });
});

describe('email and text links', () => {
  it('only mailto: and sms:, with the text encoded', () => {
    const u = 'https://dogejs.com/p/#1.abc_-';
    const m = mailtoLink('Payment request', 'Pay me & "co"', u);
    expect(m.startsWith('mailto:?subject=')).toBe(true);
    expect(decodeURIComponent(m.split('&body=')[1] as string)).toBe(`Pay me & "co"\n\n${u}`);
    const t = smsLink('Pay me', u);
    expect(t.startsWith('sms:?&body=')).toBe(true);
    expect(decodeURIComponent(t.slice('sms:?&body='.length))).toBe(`Pay me ${u}`);
  });
});

describe('use again', () => {
  it('a saved link decodes back to the same values (amount, currency, names, date)', () => {
    const l: PayLink = { network: 'mainnet', address: 'DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L', amount: { kind: 'fiat', currency: 'USD', minor: 7500n }, note: 'Catering', invoice: 'INV-1', name: 'Café Ünï 咖啡', due: '2026-12-01', server: '' };
    const r = decodePayLink(encodePayLink(l));
    expect(r.ok && r.link).toEqual(l);
  });
});
