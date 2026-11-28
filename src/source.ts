import { assertNetwork, EsploraLiteBackend, isBackendError } from '@dogejs/backends/lite';
import type { Network } from './address.js';
import { communityFor } from './server.js';
import { isPublicService, makePublicService, PUBLIC_SERVICE_URL } from '../shared/public-service.js';
import { browserStorage } from '../shared/storage.js';

/** What we need from a transaction (a subset of the backends' Transaction). */
export interface SeenTx {
  txid: string;
  outputs: ReadonlyArray<{ address?: string; valueKoinu: bigint }>;
  status: { confirmed: boolean; blockHeight?: number; blockTime?: number };
}

export interface Source {
  readonly name: string;
  getAddressTransactions(address: string, opts?: { limit?: number; signal?: AbortSignal }): Promise<SeenTx[]>;
  getTipHeight(opts?: { signal?: AbortSignal }): Promise<number>;
  getNetwork?(opts?: { signal?: AbortSignal }): Promise<string>;
}

export interface Tip {
  txid: string;
  koinu: bigint;
  /** Unix seconds; undefined while unconfirmed. */
  time: number | undefined;
  confirmed: boolean;
}

/** Payments TO `address` in these transactions, newest first as given, counted from `since` (unix seconds, 0 = all). Unconfirmed always count. */
export function tipsTo(address: string, txs: readonly SeenTx[], since: number): Tip[] {
  const out: Tip[] = [];
  for (const tx of txs) {
    if (tx.status.confirmed && since > 0 && tx.status.blockTime !== undefined && tx.status.blockTime < since) continue;
    let k = 0n;
    for (const o of tx.outputs) if (o.address === address) k += o.valueKoinu;
    if (k > 0n) out.push({ txid: tx.txid, koinu: k, time: tx.status.confirmed ? tx.status.blockTime : undefined, confirmed: tx.status.confirmed });
  }
  return out;
}

export function sumTips(tips: readonly Tip[]): bigint {
  let t = 0n;
  for (const x of tips) t += x.koinu;
  return t;
}

/** How many transactions are read for the total. */
export const TX_LIMIT = 200;

export type Probe =
  | { ok: true; source: Source; url: string; host: string; /** The free public service (BlockCypher): say so on the page. */ free: boolean }
  | { ok: false; reason: 'none' | 'wrong-network' | 'unreachable' | 'paused'; retryAt?: number };

let publicSingleton: ReturnType<typeof makePublicService> | undefined;
/** The page's one free-service backend (its budget is shared with every DogeJS page through localStorage). */
export function publicSource(): ReturnType<typeof makePublicService> {
  publicSingleton ??= makePublicService(browserStorage('dogejs.links.probe'));
  return publicSingleton;
}
/** For tests: start again with another free-service backend (or none). */
export function setPublicSource(p: ReturnType<typeof makePublicService> | undefined): void {
  publicSingleton = p;
}

/** How often a page re-reads through the free service: slower than with your own server. */
export const FREE_POLL_SECONDS = 45;
export const FREE_REFRESH_MS = 120_000;
/** One request to the free service reads 50 transactions. */
export const FREE_TX_LIMIT = 50;

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

const defaultMake = (u: string): Source => (isPublicService(u) ? (publicSource() as unknown as Source) : (new EsploraLiteBackend({ baseUrl: u, timeoutMs: 5000 }) as unknown as Source));

/**
 * Finds a server that answers and serves `network`: the link's own server when it names one; else, on the
 * main network, the free public service (BlockCypher) first, then each community server. Resolves quickly
 * (5 seconds per server) and never throws. `free: false` skips the free service (the visitor turned it off).
 */
export async function findServer(network: Network, own: string, make: (url: string) => Source = defaultMake, free = true): Promise<Probe> {
  const urls = own ? [own] : [...(network === 'mainnet' && free ? [PUBLIC_SERVICE_URL] : []), ...communityFor(network).map((s) => s.url)];
  let wrong = false;
  let paused: number | undefined;
  for (const url of urls) {
    try {
      const s = make(url);
      await assertNetwork(s as never, network);
      await s.getTipHeight();
      return { ok: true, source: s, url, host: isPublicService(url) ? 'the free public service (BlockCypher)' : hostOf(url), free: isPublicService(url) };
    } catch (e) {
      if (isBackendError(e) && e.code === 'WRONG_NETWORK') wrong = true;
      if (isBackendError(e) && e.code === 'RATE_LIMITED') paused = e.retryAt ?? Date.now() + 60_000;
    }
  }
  if (paused !== undefined) return { ok: false, reason: 'paused', retryAt: paused };
  return { ok: false, reason: wrong ? 'wrong-network' : urls.length ? 'unreachable' : 'none' };
}

/* ---------- Demo source ---------- */
export const DEMO_ADDRESS = 'nUCAGGgZEPN1QyknmQe1oAku817bQAFKFt';

/** A simulated server for demos. It never touches the network. */
export class DemoSource implements Source {
  readonly name = 'demo';
  private txs: SeenTx[] = [];
  private n = 0;
  constructor(private readonly now: () => number = Date.now) {}
  async getTipHeight(): Promise<number> {
    return 4_000_000;
  }
  async getNetwork(): Promise<string> {
    return 'testnet';
  }
  async getAddressTransactions(address: string): Promise<SeenTx[]> {
    return this.txs.filter((t) => t.outputs.some((o) => o.address === address));
  }
  pay(address: string, koinu: bigint, atMs: number = this.now()): string {
    this.n += 1;
    const txid = (`de${this.n}`.padEnd(8, '0') + Math.floor(atMs).toString(16)).padEnd(64, 'd').slice(0, 64);
    this.txs.unshift({ txid, outputs: [{ address, valueKoinu: koinu }], status: { confirmed: true, blockHeight: 4_000_000, blockTime: Math.floor(atMs / 1000) } });
    return txid;
  }
}
