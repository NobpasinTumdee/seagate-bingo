# BINGO — New Year Party 2027 (host-only, no backend)

A bingo web app for big parties. The host runs the game from a laptop (`/control`), the room watches a TV (`/display`), and players use **paper cards** printed from the app. Everything runs in the browser and works offline once it has loaded. There is no server, no login and no external services.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit + round-trip tests (Vitest)
npm run build      # production build -> dist/
npm run preview    # serve the built dist/ locally
```

Requires Node 18+.

## Deploy to Netlify

1. `npm run build`
2. Drag the `dist/` folder onto <https://app.netlify.com/drop> (or your site's **Deploys** page).

`public/_redirects` (`/* /index.html 200`) is copied into `dist/`, so `/control`, `/display`, etc. still work after a page refresh.

## Event-day flow

1. **`/` Library**: click **New game** (or import a backup).
2. **`/setup`**: set the event name, logo, card size, symbol set, prize rounds and number of cards. Check the **suspense estimator**, then press **Generate cards**. The settings are then **locked**. To change anything, use "Create a new game from these settings".
   The cards are **frozen** at this moment and get a **set code** (`ชุดใบ XXXX-XXXX`). Export the backup when prompted, so you can reprint identical cards on any machine.
3. **`/print`**: choose **Print** (browser print, A4) or **Export PDF** (vector, split into files every N pages).
4. **`/control`** on the laptop, then click **📺 Open TV screen**. Drag that window to the TV and press **Fullscreen** (the button hides after 3 s without mouse movement). Click the TV window once so its sound is allowed to play.
   With only one screen, use **🖥 Presenter mode** and toggle the control bar with `H`.

## Card sets, set code and backups

When the host presses **Generate cards**, the app freezes the whole card set:

- **Card snapshot**: every cell of every card, stored in IndexedDB (2 bytes per cell, about 50 kB for 1000 5×5 cards). Print, PDF, winner detection, the card checker, the TV reveal and the "one away" stats all read this snapshot. Cards are never regenerated live.
- **Images**: every image the cards use (event logo, column logos, picture symbols) is copied into IndexedDB under the SHA-256 of its bytes, and the game points at that copy. Replacing a file in `public/assets/` later, or opening the game on a machine without that file, no longer changes the cards. An image that could not be loaded at that moment is recorded as missing and always shows as its text badge, exactly as it did on that machine.
- **Set code** (`ชุดใบ XXXX-XXXX`): SHA-256 over the generator version, the seed, everything printed on a card (size, mode, pool, free cell, card count and start number, event name, date and logo, column order and labels, picture labels, image hashes) and the snapshot bytes. It is shown in the Library, the locked Setup screen, the Print page, Control, the import preview, and in small text at the bottom of every printed page and PDF page. **The same set code means identical cards**, cell for cell, with identical check codes.
- **Generator versions**:
  - `1`: the original generator, used by games created before this update. It is frozen, and its check code is derived from the seed and the card number.
  - `2`: used by new games. Cells come from the same algorithm, which is integer-only and was proven deterministic. The check code is derived from the set code, the card number and the card's content.
  - Golden tests in `src/core/frozen.test.ts` pin the output of both versions. Never edit those expected values: a failure means already-printed cards would no longer match.

**Backup file (version 3)** contains the game (config, seed, attempt map, draws, winners, rounds, log, `schemaVersion`), the generator version, the set code, the card snapshot (base64), and every image (base64, keyed by its SHA-256). Version 3 adds the series (archived games with their draws, batches, winners and forfeits), forfeits, exclusions, batch ids and the new settings (`batchSize`, `drawAnim`). None of these touch the snapshot or the set code. v1 and v2 files still import: missing fields are filled in by `migrateGame` (no series, no exclusions, batch size 1, HDD animation), so they play as single games exactly as before.

**Import** (Library → นำเข้าไฟล์สำรอง) works like this:
1. A preview opens first: name, size, card count, set code, balls drawn and current round.
2. The file is checked before anything is stored. Every image must match its hash, and the set code is recomputed from the file's contents. If anything was changed (a single cell, an image, a label, the set code), the import is refused as damaged or edited.
3. The snapshot is used as-is. As a self-check, the cards are also regenerated from the seed. If that ever disagrees, the snapshot still wins and a warning goes into the action log.
4. The game keeps its id. If that id already exists on this machine, the preview shows both set codes and their progress, and you choose:
   - **แทนที่เกมเดิม**: replace the existing game.
   - **เก็บไว้ทั้งสองเกม**: keep both. The import gets a new local id with the same cards and set code, and "(นำเข้า)" is added to its Library name only (the printed name is unchanged).

**Old backup files (version 1, no snapshot)** reproduce the cells and check codes exactly, since the v1 generator is deterministic and the file has the seed and the attempt map. What a v1 file cannot guarantee is the images that came from the app's own `public/assets` folder (they were never inside the file), or a logo that was removed before printing. When a v1 file relies on either, the import shows this warning and the game is marked **ยังไม่ยืนยัน** (unverified) in the Library: "ไฟล์ backup นี้เป็นรุ่นเก่า ใบในระบบอาจไม่ตรงกับใบที่พิมพ์ไว้ — กรุณา Export backup ใหม่จากเครื่องที่ใช้พิมพ์ใบ แล้ว import ไฟล์นั้นแทน". A v1 file whose images were all uploaded (so they are inside the file) imports as **ตรวจสอบแล้ว** (verified).

**Migration of existing games.** The first time the updated app opens, every game that already has cards is frozen with the v1 generator **on that machine**, together with that machine's images. This reproduces what was printed there. The game then shows a one-time prompt to export a new (v2) backup. Do that on the machine the cards were printed from.

### Moving a game to another machine (and checking it)

1. On the machine that printed the cards, open the app. Its games are frozen automatically. Press **💾 ส่งออกไฟล์สำรองรุ่นใหม่** in the Library, or **ส่งออกไฟล์สำรอง** in Control. The file name contains the set code, e.g. `งานเลี้ยงปีใหม่_K696-ZQB2_backup_….json`.
2. On the second machine: Library → **นำเข้าไฟล์สำรอง** → pick the file. Check that the preview shows the **same set code** as the first machine (and as the footer of the printed pages), then press **นำเข้า**.
3. Open **Control → ตรวจใบ** and check `#0001`, `#0500` and `#1000` against the paper cards: every cell and the 4-character code must match.

**Play again with the same cards** (เล่นใหม่ด้วยใบชุดเดิม, in the Library and on Control after the game ends) clears the draws, winners and reveal state after a confirmation. It keeps the snapshot, the set code and the check codes, so the paper cards stay valid.

## Series mode, forfeits, exclusions and multi-draw

**Room mode** (Setup → รูปแบบห้อง): *เกมเดียว* (single game, the old behaviour) or *หลายเกม (ซีรีส์)* with a planned number of games (default 3, 1–10). You can switch until the first ball is drawn. Typical use: one printed set of 200 cards played as 3 games, where a card that has won can never win again.

- **Card status**: every card is `eligible`, `won` (in an earlier game of the series), `forfeited` or `excluded`. Winner detection, near-miss counts, the estimator and the winners panel only use cards that can still win. The card checker shows the reason, e.g. "⛔ ได้รางวัลแล้วในเกมที่ 1 (รอบที่ 2)". Control shows "ใบที่ลุ้นรางวัลได้ 180 / 200".
- **Ending a game**: a series game finishes by itself once every round's quota is filled (undoing that last batch, or a forfeit that frees a slot, reopens it), or when the host presses **จบเกมนี้**. Single games never finish by themselves (unchanged). The TV only says "game over" once every winner has been revealed.
- **เกมถัดไป (Next game)**: shows a summary and asks to confirm. It then archives the game, clears the board, and blocks that game's winners (and series-scope forfeits) from later games. The new game copies the previous game's rounds; edit them with **แก้ไขรอบของเกมนี้** before the first ball. The TV shows "เกมที่ 2 / 3" plus a transition screen with an editable message. **↶ ย้อนกลับไปเกมที่ n** is offered until the first ball of the new game. After the last planned game, **+ เพิ่มเกม** adds another (with a confirmation). Undo never crosses a game boundary. **ผู้ชนะทุกเกม** in Control lists all games; the TV hall shows only the current game. In the Library a series is one item with its progress, and finished games open read-only.
- **Forfeit (สละสิทธิ์)**: a button on every winner, before or after reveal. Pick a reason, choose whether the TV shows it (default: on if the card was already revealed), and in a series optionally exclude the card from later games too. A forfeit does not count toward the quota, so cards that already complete the round become winners at once. The card cannot win again in the same game. A hidden forfeit never reaches the TV, and if the card was already revealed it quietly disappears from the hall; a shown one gets an overlay "ใบที่ #0123 สละสิทธิ์" and a struck-through hall tag. **ยกเลิกการสละสิทธิ์** is offered until the next draw; undoing a draw also undoes forfeits caused by it.
- **Winners export** (Control end-of-game panel, toolbar, or Library): CSV (UTF-8 with BOM, opens in Excel) or JSON (same data plus set code, game id and a `sha256:` checksum). File names contain the event name, set code and game number.
- **Exclusions (ใบที่ตัดออก)**, editable before the first ball of a game:
  - **นำเข้ารายการใบที่ตัดออก**: load a winners JSON. A different set code or a bad checksum is refused, and a preview is shown first. Winners and series-scope forfeits are excluded; game-only forfeits are not. Duplicates merge.
  - Manual list such as `12, 45, 100-105` with a reason. Each one can be removed again, and every change goes into the action log.
  - **เล่นใหม่ด้วยใบชุดเดิม** has **ตัดใบที่ได้รางวัลแล้วออก** (on by default), which carries winners over as exclusions. A series restarts from game 1.
- **Multi-draw**: the **สุ่มครั้งละ [1] ลูก** stepper (1–10, saved per game). `Space` draws one batch with `crypto.getRandomValues`, clamped to the balls left. The batch is committed at once and winners are evaluated after the whole batch, so ties are simultaneous. Undo removes the whole batch, and its confirmation lists the balls. Draws stay a flat list, with a parallel `drawBatches` id per draw.
- **Draw animation** (toolbar select): **ฮาร์ดดิสก์** (default) is a cover-off 3.5" drive: spin-up, arm seeks across lit tracks, data readout, then the ball, about 3 s plus 0.8 s per extra ball (max 8 s), scaled by the speed setting. **แบบเดิม** is the original ball animation. The state is committed before any animation, so reloading the TV jumps to the final state. `prefers-reduced-motion` gets a short fade. Sound: Web Audio spin-up and seek clicks, then the usual ding. Seagate uses a steel platter; Black & Gold uses a gold one.

## Keyboard shortcuts (Control)

| Key | Action |
|---|---|
| `Space` | Draw a ball (or one batch, see *สุ่มครั้งละ*) |
| `Ctrl+Z` | Undo the last draw or batch (asks to confirm; also removes winners and forfeits caused by it) |
| `P` | Pause / resume ("พักสักครู่" on the TV) |
| `N` | Next round |
| `R` | Reveal pending winners on the TV |
| `C` | Jump to the card checker |
| `H` | Show / hide the control bar (presenter mode) |
| `M` | Sound on / off |
| `?` | Shortcut list |
| `Esc` | Close dialogs / the rules popup on the TV |

## Adding logos, symbols and the brand colour

- **Event / company logo**: put files in `public/assets/brand/`. New games use `/assets/brand/event-logo.svg` (a placeholder is included, so replace it). `company-logo.png` is optional. You can also upload a logo on the Setup page.
- **Seagate product logos**: drop `exos.png`, `ironwolf.png`, `barracuda.png`, `firecuda.png`, `skyhawk.png`, `nytro.png` into `public/assets/symbols/seagate/`. Labels, Thai pronunciations (`speech`) and file names are in `manifest.json`.
  If an image is missing, the app shows a styled text badge with the label instead, so nothing breaks.
- **New bundled set**: create `public/assets/symbols/<id>/manifest.json` (same shape as the seagate one, `mode` = `columnLogo` or `image`) and add `<id>` to `public/assets/symbols/index.json`.
- **Upload in the UI**: Setup → *Manage symbol sets*. Create a set, upload PNG/SVG/WebP files, then edit labels and pronunciations. Images are stored in IndexedDB.
- **Brand colour**: edit `brandPrimary` in `src/themes/seagate.ts` (one hex value; every green in the theme is derived from it).
- **New theme**: copy `src/themes/blackGold.ts`, change the values, and add it to `THEMES` in `src/themes/index.ts`.
- **Text / wording**: every UI string is in `src/i18n/th.ts`.
- **Print layout** (cards per page, margins): `src/print/layouts.ts`.

## Symbol modes

| Mode | Card cells | Ball shown as |
|---|---|---|
| `number` | numbers, each column has its own range | number (letters B-I-N-G-O as headers) |
| `columnLogo` | numbers; the column header is a product logo (one logo per column, drag to reorder) | logo + number |
| `image` | images placed at random (pool = number of images) | image |

## Architecture

```
src/core/      pure logic + tests: rng (cyrb128→sfc32), cards (v1 generator, frozen), frozen (snapshot, set code,
               check codes), bytes (base64, SHA-256), patterns, winners (Engine), game (reducer), estimate,
               verify (card checker), backup, symbols, eligibility (card status), host (draw/forfeit actions),
               winnersExport (CSV/JSON winners files)
src/state/     gameStore (reducer + localStorage), cardSet (frozen snapshot: generate / migrate / load),
               snapshotDb + images (IndexedDB), backupFile (export / import), symbolSets, sync, publicState, engine
src/pages/     LibraryPage, SetupPage, PrintPage, ControlPage, DisplayPage
src/components/ CardView, Ball, SymbolView, Estimator, SymbolSetEditor, stage/ (TV stage, HDD drive, draw timeline,
               audio), series/ (room mode, forfeit, restart, exports, exclusions, rounds editor, history)
src/print/     layouts, pdfExport (jsPDF vector + embedded Thai font)
src/themes/    seagate, blackGold
src/workers/   estimate.worker.ts
```

- **Cards are generated once, then frozen** (see *Card sets, set code and backups*). Card *n* is built from `(seed, n, attempt)`. The attempt map records card numbers that collided with an earlier card and were regenerated. The result is stored as a snapshot and never rebuilt live.
- **Check code**: 4 characters, using an alphabet without O/0/I/1. For v1 games it is a hash of the seed and card number; for v2 games, a hash of the set code, card number and card content. A card whose number or content has been altered will fail the check.
- **Draws** use `crypto.getRandomValues` at the moment the host presses draw. They never use the seed and are never pre-generated.
- **The TV receives only `PublicState`**: unrevealed winners and card numbers are never sent. The "one away" count is public, but which cards are one away is not. `buildPublicState` also sanitizes the live overlays itself (defense in depth), and `src/state/publicState.test.ts` plays full games, including mid-reveal and deliberately buggy overlay input, asserting that no unrevealed winner or check code ever appears.
- All state changes go through one pure reducer (`src/core/game.ts`). The game is saved to localStorage on every change, so a refresh or browser restart resumes exactly where it left off.

## Dependencies

`react`, `react-dom`, `react-router-dom`, `jspdf`, `canvas-confetti`, `idb-keyval`, and dev-only: `vite`, `typescript`, `vitest`, `@vitejs/plugin-react`, `fake-indexeddb` (tests), type packages (`@types/node` is only for `vite.config.ts`, type-checked via `tsconfig.node.json` so Node globals stay out of the browser code). No other runtime dependencies. `html2canvas` (an optional jsPDF dependency, only used by `doc.html()`, which this app never calls) is aliased to a tiny stub in `vite.config.ts`, saving about 200 kB.

Fonts are bundled from Google Fonts' OFL repository: Sarabun, Kanit and Trirong (licences in `src/assets/fonts/OFL-*.txt`).

## Known limitations

- **Thai text in PDFs**: jsPDF does not do OpenType shaping. Plain Thai is drawn as vector text with the embedded Sarabun/Kanit font. Strings with *stacked* marks (an upper vowel plus a tone mark, e.g. ที่, เลี้ยง, น้ำ) are drawn as an image rendered by the browser instead, so they look correct but aren't selectable text. The image resolution is derived from the printed size: it targets 450 DPI and is never below 300 DPI (unit-tested). The Print page reports the lowest value after each export (≥ 451 DPI on the default layouts).
- The voice call-out needs a `th-TH` voice in the OS/browser (e.g. Windows "Microsoft Pattara/Premwadee", or Chrome's Google Thai). Without one, the voice toggle is disabled.
- Browsers block sound until the TV window has been clicked once ("คลิกที่จอเพื่อเปิดเสียง").
- If the Control window is closed, the TV keeps showing the last state and shows the "รอการเชื่อมต่อกับ host" badge.
- **Reveal / "show card" overlays are deliberately not persisted.** If Control is refreshed (or closed and reopened) mid-reveal, it sends a fresh snapshot and the TV goes back to the normal board. The winners stay revealed and appear in the winners hall, so press *Reveal* again if you want to replay the sequence. Replaying a timed sequence after an accidental refresh would surprise the room, and a stale overlay must never get stuck on the TV. The copy of the public state kept in localStorage (used when the TV is opened without Control) never contains overlays.

## QA checklist (run manually before the event)

- [ ] Print **one real page** (color and ink-saver). Check that the size is A4, nothing is cut off, the card number and code are legible, and the cut lines are in the right place.
- [ ] Export a PDF and open it. Check that the Thai text is correct (vowels and tone marks), the logos look sharp and the file size is reasonable. Try 1000 cards (should take a few seconds, split into files).
- [ ] Open `/control` + `/display` in two windows. Draw a ball and check that the TV animates and the board lights up.
- [ ] Refresh the TV mid-game: it should show the current state straight away. Refresh Control mid-game: nothing should be lost.
- [ ] Close Control: the TV shows the "waiting for host" badge.
- [ ] Presenter mode on a single screen: `H` toggles the bar, and no private info shows while it is hidden.
- [ ] Switch theme mid-game: the TV, Control and card preview all change.
- [ ] Card checker: a real winning card → ✅; a wrong code → ❌; a card that won an earlier round → ⚠️.
- [ ] Undo after a winning draw: the winner disappears.
- [ ] Play a **full 3-round game** (line → X → full card) including reveals.
- [ ] Series: 3 games on 200 cards with batch size 3. One forfeit shown, one hidden. No card wins twice. "เกมที่ n / 3" and the transition appear on the TV.
- [ ] Export winners as CSV (open in Excel: Thai is readable) and JSON. Restart with the same cards (untick carry-over), import that JSON as exclusions, and check the eligible count.
- [ ] Export a backup, import it on another browser/machine: the **set code** in the preview must match the printed pages, and cards #0001, #0500 and #1000 in the card checker must match the paper cards. The game continues where it was.
- [ ] Test sound/voice on the venue's speakers, and check readability of the TV from the back of the room.
