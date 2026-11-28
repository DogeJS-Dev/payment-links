import { describe, expect, it } from 'vitest';
import { findServer, freeAllowed, setFreeAllowed, setPublicSource, tipsTo, FREE_TX_LIMIT, FREE_KEY, type Source, type StorageLike } from '../src/index.js';
import { makePublicService, PUBLIC_SERVICE_URL } from '../shared/public-service.js';
// @ts-expect-error plain JavaScript test helper without types
import { createFakePublic, fakePubkey, p2pkhAddressOfPubkey } from './vendor/fake-public.mjs';

const D = 100_000_000n;
const mem = (): StorageLike => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};

describe('links pages and the free public service', () => {
  it('a main network link without its own server uses the free service first', async () => {
    const fake = createFakePublic();
    const pub = makePublicService(null, { fetch: fake.fetch() });
    setPublicSource(pub);
    try {
      const r = await findServer('mainnet', '');
      expect(r).toMatchObject({ ok: true, url: PUBLIC_SERVICE_URL, free: true, host: 'the free public service (BlockCypher)' });
      // Probe: GET / (network and tip) and Blockchair's /stats for the cross-check.
      expect(fake.state.counts).toEqual({ blockcypher: 1, blockchair: 1 });
      const addr = p2pkhAddressOfPubkey(fakePubkey('tipjar'));
      fake.fund(addr, 25n * D);
      const txs = await (r as { source: Source }).source.getAddressTransactions(addr, { limit: FREE_TX_LIMIT });
      expect(tipsTo(addr, txs, 0).map((t) => t.koinu)).toEqual([25n * D]);
      expect(fake.state.counts.blockcypher).toBe(2);
    } finally {
      setPublicSource(undefined);
    }
  });

  it('never uses it for the test network, for a link with its own server, or when the visitor turned it off', async () => {
    const used: string[] = [];
    const make = (u: string): Source => {
      used.push(u);
      return { name: u, getTipHeight: async () => 1, getAddressTransactions: async () => [], getNetwork: async () => 'testnet' };
    };
    await findServer('testnet', '', make);
    await findServer('mainnet', 'https://own.example.org', make);
    await findServer('mainnet', '', make, false);
    expect(used).not.toContain(PUBLIC_SERVICE_URL);
  });

  it('reports a used-up budget as paused, with the retry time', async () => {
    const fake = createFakePublic();
    fake.state.bc429 = true;
    setPublicSource(makePublicService(null, { fetch: fake.fetch() }));
    try {
      const r = await findServer('mainnet', '', (u) => (u === PUBLIC_SERVICE_URL ? (makePublicService(null, { fetch: fake.fetch() }) as unknown as Source) : { name: u, getTipHeight: async () => { throw new Error('down'); }, getAddressTransactions: async () => [] }));
      expect(r.ok).toBe(false);
      expect(r).toMatchObject({ reason: 'paused' });
      expect((r as { retryAt: number }).retryAt).toBeGreaterThan(Date.now());
    } finally {
      setPublicSource(undefined);
    }
  });

  it('remembers the visitor turning it off', () => {
    const s = mem();
    expect(freeAllowed(s)).toBe(true);
    setFreeAllowed(false, s);
    expect(s.getItem(FREE_KEY)).toBe('off');
    expect(freeAllowed(s)).toBe(false);
    setFreeAllowed(true, s);
    expect(s.getItem(FREE_KEY)).toBeNull();
  });
});
