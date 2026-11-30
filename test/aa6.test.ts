import { describe, expect, it } from 'vitest';
import { paidCheck, rateExplain } from '../src/check.js';
import type { SeenTx } from '../src/source.js';

const ADDR = 'DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L';
const tx = (k: bigint, confirmed: boolean, blockTime?: number, to = ADDR): SeenTx => ({ txid: 'a'.repeat(64), outputs: [{ address: to, valueKoinu: k }], status: { confirmed, blockTime } });

describe('rateExplain', () => {
  it('explains a currency amount in DOGE with the rate and source', () => {
    expect(rateExplain(1800n, 'USD', 8_000_000n, 'CoinGecko')).toBe('$18.00 is about 225 DOGE today (1 DOGE = $0.0800, CoinGecko). The payer\'s page uses the price at the moment they open it.');
  });
  it('says nothing for a bad rate', () => {
    expect(rateExplain(1800n, 'USD', 0n, 'CoinGecko')).toBe('');
  });
});

describe('paidCheck', () => {
  const created = Date.UTC(2026, 10, 29, 12, 0, 0);
  const t = Math.floor(created / 1000);
  it('doge amount: pays when one payment reaches it after the link was made', () => {
    expect(paidCheck(ADDR, [tx(2_500_000_000n, true, t + 600)], created, { kind: 'doge', koinu: 2_500_000_000n })).toEqual({ state: 'paid', koinu: 2_500_000_000n, confirmed: true, amountChecked: true });
  });
  it('doge amount: too small or too early is not paid', () => {
    expect(paidCheck(ADDR, [tx(100n, true, t + 600)], created, { kind: 'doge', koinu: 2_500_000_000n }).state).toBe('none');
    expect(paidCheck(ADDR, [tx(2_500_000_000n, true, t - 86_400)], created, { kind: 'doge', koinu: 2_500_000_000n }).state).toBe('none');
  });
  it('unconfirmed counts as seen; a payment to another address does not count', () => {
    expect(paidCheck(ADDR, [tx(1_000_000_000n, false)], created, { kind: 'doge', koinu: 1_000_000_000n })).toMatchObject({ state: 'paid', confirmed: false });
    expect(paidCheck(ADDR, [tx(1_000_000_000n, false, undefined, 'D5gQXhFzicJixd4GXiiJLuZkvq8b4FUwER')], created, { kind: 'none' }).state).toBe('none');
  });
  it('currency and open amounts accept any payment and say the amount was not compared', () => {
    expect(paidCheck(ADDR, [tx(5_000_000n, true, t + 5)], created, { kind: 'fiat', currency: 'USD', minor: 500n })).toMatchObject({ state: 'paid', amountChecked: false });
    expect(paidCheck(ADDR, [], created, { kind: 'none' }).state).toBe('none');
  });
});

import { findServer, setPublicSource, FREE_TX_LIMIT, type Source } from '../src/index.js';
import { makePublicService } from '../shared/public-service.js';
// @ts-expect-error plain JavaScript test helper without types
import { createFakePublic, fakePubkey, p2pkhAddressOfPubkey } from '../../backends/test/fake-public.mjs';

describe('My links "Check" through the free service (on demand, within the budget)', () => {
  it('one probe and one read; Paid for a funded address, Not seen for an empty one', async () => {
    const fake = createFakePublic();
    setPublicSource(makePublicService(null, { fetch: fake.fetch() }));
    try {
      const paidAddr = p2pkhAddressOfPubkey(fakePubkey('aa6-paid'));
      const emptyAddr = p2pkhAddressOfPubkey(fakePubkey('aa6-empty'));
      fake.fund(paidAddr, 30n * 100_000_000n);
      const r = await findServer('mainnet', '', undefined, true);
      expect(r.ok).toBe(true);
      const src = (r as { source: Source }).source;
      const before = fake.state.counts.blockcypher;
      const txs = await src.getAddressTransactions(paidAddr, { limit: FREE_TX_LIMIT });
      expect(fake.state.counts.blockcypher).toBe(before + 1);
      expect(paidCheck(paidAddr, txs, 0, { kind: 'doge', koinu: 25n * 100_000_000n })).toMatchObject({ state: 'paid', koinu: 30n * 100_000_000n });
      expect(paidCheck(paidAddr, txs, 0, { kind: 'doge', koinu: 50n * 100_000_000n }).state).toBe('none');
      const none = await src.getAddressTransactions(emptyAddr, { limit: FREE_TX_LIMIT });
      expect(paidCheck(emptyAddr, none, Date.now(), { kind: 'none' }).state).toBe('none');
    } finally {
      setPublicSource(undefined);
    }
  });
});
