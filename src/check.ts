/** Pure helpers for the builder's live rate line and My links' on-demand "Check". */
import type { Amount } from './codec.js';
import { FIAT_SYMBOL, fiatToKoinu, formatDoge, formatFiat, formatScaled, type Fiat } from './money.js';
import { tipsTo, type SeenTx } from './source.js';

/** "$18 is about 225 DOGE today (1 DOGE = $0.0800, CoinGecko). The payer's page uses the price at that moment." */
export function rateExplain(minor: bigint, currency: Fiat, priceE8: bigint, source: string): string {
  if (priceE8 <= 0n) return '';
  const koinu = fiatToKoinu(minor, priceE8);
  return `${formatFiat(minor, currency)} is about ${formatDoge(koinu)} DOGE today (1 DOGE = ${FIAT_SYMBOL[currency]}${formatScaled((priceE8 + 5_000n) / 10_000n, 4, 4)}, ${source}). The payer's page uses the price at the moment they open it.`;
}

export type PaidCheck =
  | { state: 'paid'; koinu: bigint; confirmed: boolean; amountChecked: boolean }
  | { state: 'none' };

/**
 * Looks for a payment to `address` made after the link was created (`createdMs`). A link with a DOGE amount counts when
 * one payment reaches that amount; a link in a currency or with no amount counts any payment, and says the amount was not checked.
 */
export function paidCheck(address: string, txs: readonly SeenTx[], createdMs: number, amount: Amount): PaidCheck {
  const since = Math.floor(createdMs / 1000) - 60;
  const tips = tipsTo(address, txs, since);
  const want = amount.kind === 'doge' ? amount.koinu : 0n;
  const hit = tips.find((t) => t.koinu >= want && t.koinu > 0n);
  if (!hit) return { state: 'none' };
  return { state: 'paid', koinu: hit.koinu, confirmed: hit.confirmed, amountChecked: amount.kind === 'doge' };
}
