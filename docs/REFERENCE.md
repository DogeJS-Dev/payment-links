# @dogejs/links

> The full reference. The short overview, screenshots and status are in the [README](../README.md).

Payment links, pay pages, tip pages and tip jars for Dogecoin where the whole request lives in the link: the address, amount, note and settings are packed into the part of the URL after `#`, so there is no server, no account and nothing to store. The live pages are at <https://dogejs.com/link/> and <https://dogejs.com/tip/> (the builders), and `/p/` and `/t/` (the pages the links open).

This package holds the source of those four pages and the helper library behind them (link encoding and decoding, money maths, address checks, rates, payment detection).

## Install

Not published to npm yet. Build it from this repository:

```sh
npm install
npm run build
```

When it is published: `npm install @dogejs/links`. The pages are `dist/link.js`, `dist/p.js`, `dist/tip.js` and `dist/t.js`: self-contained scripts that you serve from your own static host together with their HTML and CSS (the DogeJS site holds copies).

## Quick example

```js
import { generatePrivateKey, getPublicKey, p2pkhAddress, testnet } from '@dogejs/core';
import { encodePayLink, decodePayLink } from '@dogejs/links';

const address = p2pkhAddress(getPublicKey(generatePrivateKey()), testnet);
const fragment = encodePayLink({
  network: 'testnet', address,
  amount: { kind: 'doge', koinu: 2_000_000_000n }, // 20 DOGE, as integer koinu
  note: 'Coffee', invoice: '', name: '', due: '', server: '',
});
const back = decodePayLink(fragment);
console.log(back.ok, back.ok && back.link.amount.koinu, back.ok && back.link.note); // true 2000000000n Coffee
```

Money is always integer koinu (`bigint`); fiat amounts are integer minor units (cents).

## API overview

Named exports of `@dogejs/links` (no DOM is touched on import):

- `codec`: `encodePayLink` / `decodePayLink` and `encodeTipPage` / `decodeTipPage`. The fragment is versioned and carries a checksum; malformed input comes back as `{ ok: false, reason }`.
- `money`, `address`, `text`: amount parsing and formatting, address checks per network, and cleaning of the free text that a link carries (a name or note in a link is not verified, and the pages say so).
- `rate`, `server`, `source`: the optional fiat rate, the optional payment-detection server, and tip totals. 0.2.0: without a server of its own, a main network link is checked with the free public service (BlockCypher) by default, with a one-tap "Stop checking".
- 0.3.1: the payment link builder explains a currency amount in DOGE with the live rate (one line), and My links has an on-demand "Check" (Paid or Not seen) through the free public service within its request budget.
- 0.4.0: My links / My pages keep every link you make (name, amount, date; QR, Share, Paid?, Use again, Delete with Undo; CSV export); a line says links can be paid more than once; tip signs also print on US Letter and as a small card.
- 0.3.3: the result actions are one row of small icon buttons (Preview, Email it, Text it, Download QR, Print invoice); the pay page drops the empty "no name" line and the repeated DOGE amount; the tip page's chips stay on one line.
- 0.3.0: the builders' result card has Open, Email it, Text it, Download QR (PNG) and, for payment links, Print invoice (A4); tip jars print an A6 table tent, A5 sign or A4 poster; My links has "Use again"; the pay page has "Add to calendar" and "Save receipt"; the tip page has a thank-you card with Share.
- 0.6.0: Simple | Advanced on every maker: `/forms.js` adds a guided flow (one question per screen, green progress, Doge) declared with `data-fx-*` attributes on the page's own fields, and shows "More options" inline in Advanced (see `shared/form-flow.ts`).
- 0.5.0: the makers use the shared form system (numbered sections, icons, Paste/Scan in the address field, the currency joined to the amount, a "Your link is ready" panel). `dist/forms.js` is the site's `/forms.js`: a small kit, driven by `fx-` classes and `data-fx-*` attributes, that any app page can load (see `shared/form-kit.ts` for the attribute list).
- `secrets`, `store`, `qr`: a guard that refuses private keys and recovery phrases, browser storage and QR drawing.

## Status

Version 0.6.0, not published to npm. Not audited. Tested with unit tests and in a headless browser against fake servers. Payment and tip detection has not been run against a real Esplora or electrs-doge server (the community servers were unreachable during development), and nothing has been run against the real Dogecoin network. Anyone who can edit a link can change its address: share links over a channel you trust and check the address on the page. The pages can fetch a fiat exchange rate from CoinGecko, use the free public service (BlockCypher, main network, built from its captured responses and never used with a real payment) and offer a short list of community servers; all are visible on the pages.

## Licence

MIT, see [LICENSE](../LICENSE). DogeJS is an independent community project and is not affiliated with the Dogecoin Foundation.
