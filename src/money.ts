/**
 * Money in integers. DOGE is bigint koinu (1 DOGE = 100,000,000 koinu), fiat is bigint cents, and a rate is
 * the fiat price of one DOGE times 1e8 (priceE8). No floating point touches money. Same approach as @dogejs/shop.
 */
import { FIAT_CURRENCIES, type FiatCurrency } from '../shared/rate.js';
export { isFiat } from '../shared/rate.js';
export const KOINU_PER_DOGE = 100_000_000n;
/** Below 0.01 DOGE is dust. */
export const MIN_KOINU = 1_000_000n;
/** 1,000,000,000 DOGE. */
export const MAX_KOINU = 1_000_000_000n * KOINU_PER_DOGE;
export const MAX_FIAT_MINOR = 10_000_000_000n; // 100,000,000.00

export const FIAT = FIAT_CURRENCIES;
export type Fiat = FiatCurrency;
export const FIAT_SYMBOL: Record<Fiat, string> = { USD: '$', CAD: 'CA$', EUR: '€', GBP: '£', AUD: 'A$' };

/** "12", "12.5", "0.05" scaled by 10^decimals; null when not exact. No sign, no exponent. */
export function parseScaled(input: string, decimals: number): bigint | null {
  if (typeof input !== 'string') return null;
  const m = /^(\d{1,15})(?:\.(\d*))?$/.exec(input.trim().replace(',', '.'));
  if (!m) return null;
  const frac = m[2] ?? '';
  if (frac.length > decimals) return null;
  return BigInt((m[1] as string) + frac.padEnd(decimals, '0'));
}

export function formatScaled(value: bigint, decimals: number, min = decimals): string {
  const base = 10n ** BigInt(decimals);
  const whole = (value / base).toString();
  let frac = (value % base).toString().padStart(decimals, '0');
  while (frac.length > min && frac.endsWith('0')) frac = frac.slice(0, -1);
  return whole + (frac ? '.' + frac : '');
}

export function group(whole: string): string {
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** DOGE text from koinu with thousands separators; trailing zeros trimmed. */
export function formatDoge(koinu: bigint): string {
  const [w, f] = formatScaled(koinu, 8, 0).split('.') as [string, string | undefined];
  return group(w) + (f ? '.' + f : '');
}

/** The exact decimal text of a koinu amount, as the pay element's `amount` attribute wants it (no separators). */
export function dogeAttr(koinu: bigint): string {
  return formatScaled(koinu, 8, 0);
}

export function formatFiat(minor: bigint, cur: Fiat): string {
  const [w, f] = formatScaled(minor, 2).split('.') as [string, string];
  return FIAT_SYMBOL[cur] + group(w) + '.' + f;
}

/** DOGE amount typed by a person: positive, at most 8 decimals, between the dust level and the maximum. */
export type AmountCheck = { ok: true; koinu: bigint } | { ok: false; reason: string };
export function parseDogeAmount(text: string): AmountCheck {
  const v = parseScaled(text, 8);
  if (v === null) return { ok: false, reason: 'Use a number like 20 or 5.5 (at most 8 decimals).' };
  if (v < MIN_KOINU) return { ok: false, reason: 'The smallest amount is 0.01 DOGE.' };
  if (v > MAX_KOINU) return { ok: false, reason: 'That amount is too large.' };
  return { ok: true, koinu: v };
}
export type FiatCheck = { ok: true; minor: bigint } | { ok: false; reason: string };
export function parseFiatAmount(text: string): FiatCheck {
  const v = parseScaled(text, 2);
  if (v === null) return { ok: false, reason: 'Use a number like 25 or 12.50.' };
  if (v < 1n) return { ok: false, reason: 'The amount must be above zero.' };
  if (v > MAX_FIAT_MINOR) return { ok: false, reason: 'That amount is too large.' };
  return { ok: true, minor: v };
}

/** Cents to koinu at a rate, half up. */
export function fiatToKoinu(minor: bigint, priceE8: bigint): bigint {
  if (priceE8 <= 0n) throw new RangeError('rate must be positive');
  return (minor * 100_000_000_000_000n * 2n + priceE8) / (priceE8 * 2n);
}

/** Whole percent 0..100 of a goal reached (floored, never above 100; 0 when there is no goal). */
export function goalPercent(received: bigint, goal: bigint): number {
  if (goal <= 0n || received <= 0n) return 0;
  if (received >= goal) return 100;
  return Number((received * 100n) / goal);
}
