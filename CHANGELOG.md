# Changelog

Nothing has been published to npm yet, so 0.1.0 is not a published release. The date is when the first version was built.

## 0.7.1 (2026-12-03)

### Changed
- The free public services are now a pool: Dogechain.com and SoChain are asked first, BlockCypher and Blockchair after. When one is at its limit or not answering, the next one answers, so the page keeps working. (backends 0.4.0)

## 0.7.0 (2026-12-02)

### Changed (tip pages /t/ and pay pages /p/)

- The grey "Not verified" label is gone. A page whose address is on the public verified list
  (https://github.com/DogeJS-Dev/verified) shows a green **Verified** badge with the website or profile that claimed
  the address. Other pages show a "Why not verified?" link that opens a short explanation: the page is safe to use,
  the money goes straight to the address shown, and verified only means the owner listed the address in public.
- The page is matched by its address, never by the name typed into the link. The whole list is fetched (from GitHub,
  with the website's copy as the fallback), so the page's address is not sent anywhere to check it.
- A receipt now says "(verified: site)" or "(name as given)" after the requester's name.

## 0.6.0 (2026-12-01)

### Added
- `shared/form-flow.ts` (in `/forms.js`): Simple | Advanced for any maker marked with `data-fx-flow`. Simple shows the
  page's own fields one question at a time (`data-fx-step`, `data-fx-ask`, `data-fx-when`, `data-fx-choice` cards,
  `select[data-fx-chips]`), with a green progress bar, Doge asking, Next/Back, Enter to go on, and a finish that
  presses the page's own main button; Advanced moves a "More options" dialog's sections into the form
  (`data-fx-inline` + `data-fx-more`) so every setting is on one page. Because both modes use the same inputs, the
  page makes the same link either way. The mode is kept in `localStorage` (`dogejs.forms.mode`), Simple by default.
- The form kit: a green check at the end of every typed field that is fine (with "Looks good" for screen readers),
  a calm hint after a pause in typing, ticks on "More settings" sections.
- `test/flow.test.ts` (17): validity states, step logic, the flow on a small page (touch-free DOM), mode storage.

### Changed
- `/link/app/` (4 steps: address, "a set amount?" cards, amount with currency chips, what it is for) and
  `/tip/app/` (4 steps: address, title, "a goal?" cards, goal); tip sign sizes are cards. "Use again" restarts the
  Simple steps with the link's answers. Link formats and saved lists are unchanged; `p.js` and `t.js` are unchanged.

## 0.5.0 (2026-12-01)

### Added
- `/forms.js` (built from `shared/form-kit.ts` as `dist/forms.js`): the maker form kit for every app page that uses the
  `fx-` form system in `apps.css`. It reads the page's own message line (`.ap-state` with `u-ok`/`u-bad`) and never
  decides validity itself: calm while typing, red with `aria-invalid` after the field is left, a tick and the short
  address when accepted, Paste (where the browser can read the clipboard) and Scan (where it has a QR reader) inside
  address fields, "{n} left" near maxlength, the gear's count of options set, the Form | Preview switch, drop-zone
  highlight, and `DogeForms.toast()`. Tests: `test/forms.test.ts`.

### Changed
- Payment link and tip jar makers rebuilt on the form system: numbered sections, icons, Paste/Scan, the amount with
  its currency joined to it (the currency moved out of Advanced into the amount field), one big main button, "More
  options" (was "Advanced") with a count, a "Your link is ready" panel (link + Copy in one box, tiles, QR card with
  Download QR, folding rows for embed and print on the tip jar), friendly empty My links / My pages, list items as cards.

### Unchanged
- Link formats, `/p/` and `/t/` (their bundles are byte-identical), saved lists (`dogejs.links.mine`), CSV export.

## 0.4.0 (2026-12-01)

### Added
- My links / My pages: a link is saved as soon as it is made (before, only after Copy or Share). Each entry shows its name, amount (or goal), invoice and when it was made; QR on demand with Download QR, Share where the device can, Open, Delete with Undo, and "Paid?" (the on-demand check) for payment links. "Download list (CSV)" exports the list (created, type, name, amount, invoice, link); cells a spreadsheet would run as a formula start with an apostrophe.
- One line under the result says how links work: a payment link can be paid as often as people like (make a new one per invoice); a tip page takes any number of tips.
- Tip jar signs: US Letter poster and a small 55 x 85 mm card, besides A6, A5 and A4. The invoice prints on Letter paper where Letter is the norm (US, Canada, Mexico and a few more), A4 elsewhere.

### Unchanged
- Link formats, the saved list format (`dogejs.links.mine`), amounts, URIs and detection. Editing the form before a fresh link is used updates that same saved entry instead of adding another.

## 0.3.3 (2026-11-30)

### Changed (pages only; link formats, storage and payment logic unchanged)
- Builder result: Preview, Email it, Text it, Download QR and Print invoice are one tidy row of small buttons with icons (they confirm with a check and "Saved"); no empty gaps under the amount or the link.
- Pay page `/p/`: no "Requested by someone who did not give a name" line when there is no name (the receipt still says "Not given"); a DOGE amount is not shown twice above the payment card (the box returns after payment).
- Tip page `/t/`: the "not verified" line is shown only with the owner's own message ("Words from the page owner"); amount chips stay on one line on phones.

## 0.3.2 (2026-11-30)

- Repository tests: the free-service fake is vendored for every test that uses it.

## 0.3.1 (2026-11-30)

### Added
- Payment link builder: when a currency amount is typed, one line says what it is in DOGE today (rate, source), from the free price service (one request, cached for a minute, only while a currency amount is being typed).
- My links: a "Check" button on each saved link reads the free public service (or the link's own server) once, on demand, and says Paid (with the amount, confirmed or seen) or Not seen yet. Never automatic; it uses the shared request budget and says when the service is paused. Currency and open-amount links accept any payment made after the link was created and say the amount was not compared.
- 6 tests (59 in all).

## 0.3.0 (2026-11-29)

### Added
- Result card of the payment link and tip jar builders: "Open the pay page" / "Open the page", "Email it" and "Text it" (plain `mailto:` and `sms:` links; nothing is sent by us), "Download QR" (a 1024 px PNG drawn on a canvas from the same QR matrix), and "Print invoice" (A4) on payment links.
- Printable sheets (`sheet.ts`): the invoice, and for tip jars a table tent (A6), a sign (A5) or a poster (A4), each with a large QR code. Shown only while printing; CSS in the site's `apps.css` (`.ap-sheet`, named `@page` sizes). The old tip poster markup is gone.
- My links: "Use again" puts a saved link's values back in the form to change and make again.
- Pay page: "Add to calendar" next to a due date (a one-day `.ics` made on the device, text escaped so it cannot add lines); "Print receipt" is now "Save receipt" (the print dialog offers PDF).
- Tip page: after a tip, a thank-you card with "Share this page" (Web Share, or copy the link).
- Shared additions in `shared/`: `qrPngBlob`, `downloadBlob`.
- Tests 47 -> 52 (calendar entry and its escaping, mail and text links, saved link round trip). Link formats and storage keys are unchanged.

## 0.2.0 (2026-11-28)

### Added
- Pay pages (`/p/`) and tip pages (`/t/`) for a main network link without its own server now check with the free public service (BlockCypher, cross-checked with Blockchair) **by default**, before trying community servers: payment detection and the goal bar are read-only and low stakes, and the link already carries the address the visitor came to see. One line says so: "Using the free public service (BlockCypher). The service sees the addresses you look up." with a one-tap "Stop checking" (remembered in this browser; "Turn it on" brings it back).
- Through the free service the pay button polls every 45 seconds and the tip page re-reads every 2 minutes (50 transactions, one request), inside its hourly allowance. When it runs out the page says "Paused to stay within the free service's limits. Resumes at ...".
- The builders say what happens without a server of your own.
- BlockCypher is mainnet only, keyless and called from the browser, so its free limits (100 requests an hour, 1000 a day) apply to the visitor's connection; the count is kept in `localStorage` and shared by every DogeJS page of the site. Every answer is checked by `@dogejs/backends` 0.3.0 (address, scripts, hash of every transaction), but confirmations are as the service reports them.
- `@dogejs/backends` pinned to 0.3.0. Tests 41 -> 45. Bundles: `p.js` 107,536 -> 144,576 bytes, `t.js` 103,804 -> 141,069 (the public-service client); `link.js` and `tip.js` unchanged in substance.

## 0.1.0 (2026-11-27)

First version: payment links and tip jars (`/link/`, `/p/`, `/tip/`, `/t/` on dogejs.com). Four browser bundles: `link.js`, `p.js`, `tip.js`, `t.js`.

### Added
- Link format: `1.<base64url(JSON array in UTF-8 plus CRC-32)>`, kept after `#` so it is never sent to a server. Checks on read: version, address and network match, amount bounds (0.01 to 1e9 DOGE, fiat above 0 up to 1e8), length limits counted in code points, canonical server URL, colour palette, a single-letter initial (no emoji). Text is stripped of control, bidirectional and zero-width characters and of `<` and `>`. The CRC catches cut or garbled links; it is not a signature, so the sender's name is shown as not verified and the address is always shown in full.
- Payment link builder (`/link/`) with a "My links" list; hosted checkout (`/p/`, not indexed) with a receipt.
- Tip jar builder (`/tip/`) with a printable poster; hosted tip page (`/t/`, not indexed) with a goal bar and recent tips when a server is available.
- Fiat amounts through CoinGecko, in `bigint` with half-up rounding, fixed when the page opens, with "Update price"; a rate failure shows a retry instead of a widget.
- Payment detection: probes the link's own server or the community server (5 seconds, network checked). Without a server the page says the sender will see the payment in their wallet and offers an unchecked "I have paid: show my receipt". Wallet events `doge-pay:sent`, `detected` and `confirmed` supply the transaction id for the receipt.
- Works from memory when browser storage is blocked, and says so. Secrets pasted into address fields are cleared.
- Demo mode with simulated data labelled "Demo".
- Tests: 41 (`test/links.test.ts`).

### Changed (polish round, same day)
- Shared helpers (`shared/`) replace per-package copies; `copyWithFlash` turns the button green only when the copy worked, otherwise it says "Press Ctrl+C to copy".
- "Name not verified" chip on the checkout page and receipt, "Not verified" on the tip page; one "Demo" pill; one set of notices (`apps.css`); the print poster rule now targets `.ap-wrap`; a stray `</details>` was removed from the tip page.
- Bundle sizes (bytes): `link.js` 115,722 to 115,811; `p.js` 106,958 to 107,536; `tip.js` 116,529 to 116,571; `t.js` 103,534 to 103,804.
- `THIRD_PARTY_LICENSES` added.

### Known limits
- Never run against a real server (community servers did not answer), and no real wallet payment was made through it.
- Printing was checked as a PDF only. Not tested in Safari or Firefox, and Web Share was not tried.
