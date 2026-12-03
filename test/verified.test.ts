// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { findVerified, loadVerified, ownerLabel, parseVerifiedList, VERIFIED_LIVE } from '../shared/verified.js';
import { trustBadge, unverifiedBadge, verifiedBadge } from '../shared/verified-ui.js';

const A = 'DJKZYfqwvE3dsZiYUpXU1KSy49mNhbPSPL';
const B = 'DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L';
const entry = (over: Record<string, unknown> = {}) => ({ address: A, name: 'DogeJS', url: 'https://dogejs.com/', proof: 'https://dogejs.com/verified/', added: '2026-12-02', ...over });
const list = (...entries: unknown[]) => ({ version: 1, entries });
const answer = (value: unknown) => ({ ok: true, json: async () => value });
const text = { act: 'tip', howUrl: '../verified/' };

describe('the verified list', () => {
  it('reads good entries and finds by address only', () => {
    const l = parseVerifiedList(list(entry()))!;
    expect(l).toHaveLength(1);
    expect(findVerified(l, A)?.name).toBe('DogeJS');
    expect(findVerified(l, B)).toBeNull();
  });

  it('drops anything that is not exactly an entry', () => {
    const bad = [
      entry({ address: A.slice(0, -1) + 'M' }), // checksum
      entry({ address: 'nfLXEYAdhLbU4dvE8tEzTqkAZKPnpxZrGU' }), // not main network
      entry({ url: 'http://dogejs.com/' }),
      entry({ proof: 'javascript:alert(1)' }),
      entry({ url: 'https://user:pw@dogejs.com/' }),
      entry({ name: '<img src=x>' }),
      entry({ name: '' }),
      entry({ added: 'yesterday' }),
      null,
      'x',
    ];
    expect(parseVerifiedList(list(...bad))).toEqual([]);
    expect(parseVerifiedList(list(entry(), entry({ name: 'Copy' })))!.map((e) => e.name)).toEqual(['DogeJS']); // first one wins
    expect(parseVerifiedList({ version: 2, entries: [entry()] })).toBeNull();
    expect(parseVerifiedList(null)).toBeNull();
    expect(parseVerifiedList([entry()])).toBeNull();
  });

  it('labels the owner by site, and by page on a shared site', () => {
    expect(ownerLabel('https://www.dogejs.com/about')).toBe('dogejs.com');
    expect(ownerLabel('https://x.com/_dogejs/status/1')).toBe('x.com/_dogejs');
    expect(ownerLabel('https://github.com/DogeJS-Dev')).toBe('github.com/DogeJS-Dev');
    expect(ownerLabel('nonsense')).toBe('');
  });

  it('uses GitHub when it answers, else the site copy, else nothing', async () => {
    const live = list(entry());
    const site = list(entry({ address: B, name: 'Old' }));
    const seen: string[] = [];
    const both = async (u: string) => (seen.push(u), answer(u === VERIFIED_LIVE ? live : site));
    expect((await loadVerified('../verified/list.json', both)).map((e) => e.name)).toEqual(['DogeJS']);
    expect(seen.sort()).toEqual(['../verified/list.json', VERIFIED_LIVE].sort());
    expect(seen.join(' ')).not.toContain(A); // the page's address is never part of a request

    const liveDown = async (u: string) => {
      if (u === VERIFIED_LIVE) throw new Error('offline');
      return answer(site);
    };
    expect((await loadVerified('s', liveDown)).map((e) => e.name)).toEqual(['Old']);
    const live404 = async (u: string) => (u === VERIFIED_LIVE ? { ok: false, json: async () => ({}) } : answer(site));
    expect((await loadVerified('s', live404)).map((e) => e.name)).toEqual(['Old']);
    const liveBroken = async (u: string) => answer(u === VERIFIED_LIVE ? { nope: 1 } : site);
    expect((await loadVerified('s', liveBroken)).map((e) => e.name)).toEqual(['Old']);
    const nothing = async () => {
      throw new Error('offline');
    };
    expect(await loadVerified('s', nothing)).toEqual([]);
    // an empty live list is an answer: it is not replaced by the site copy (an address taken off the list stays off)
    const emptied = async (u: string) => answer(u === VERIFIED_LIVE ? list() : site);
    expect(await loadVerified('s', emptied)).toEqual([]);
  });

  it('gives up on a slow GitHub and uses the site copy', async () => {
    const slow = (u: string, init?: { signal?: AbortSignal }) =>
      u === VERIFIED_LIVE ? new Promise<never>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))) : Promise.resolve(answer(list(entry())));
    expect(await loadVerified('s', slow, 20)).toHaveLength(1);
  });
});

describe('the badge', () => {
  it('unverified: a "Why not verified?" button that opens a calm explanation', () => {
    const b = unverifiedBadge(text);
    document.body.append(b);
    const btn = b.querySelector('button')!;
    expect(btn.textContent).toBe('Why not verified?');
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    btn.click();
    expect(b.classList.contains('is-open')).toBe(true);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(b.textContent).toContain('safe to use');
    expect(b.textContent).toContain('Your tip goes straight to the Dogecoin address');
    expect(b.querySelector('a.ap-pop-a')!.getAttribute('href')).toBe('../verified/');
    b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(b.classList.contains('is-open')).toBe(false);
    btn.click();
    document.body.click(); // a tap elsewhere closes it
    expect(b.classList.contains('is-open')).toBe(false);
    b.remove();
  });

  it('verified: shows who claimed the address, with links from the list only', () => {
    const e = parseVerifiedList(list(entry()))![0]!;
    const b = verifiedBadge(e, text);
    expect(b.querySelector('button')!.textContent).toBe('Verified');
    expect(b.querySelector('a.ap-verified-who')!.textContent).toBe('dogejs.com');
    expect(b.querySelector('a.ap-verified-who')!.getAttribute('href')).toBe('https://dogejs.com/');
    expect(b.textContent).toContain('Checked on 2026-12-02');
    for (const a of b.querySelectorAll('a')) expect(a.getAttribute('href')).toMatch(/^https:\/\//);
    for (const a of b.querySelectorAll('a[target="_blank"]')) expect(a.getAttribute('rel')).toContain('noopener');
    expect(b.querySelector('img, script')).toBeNull();
  });

  it('a test-network page gets no badge and asks for nothing', () => {
    const slot = trustBadge(A, false, { ...text, listUrl: 'x' });
    expect(slot.childNodes.length).toBe(0);
  });
});
