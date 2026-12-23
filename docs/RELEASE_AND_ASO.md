# CANOPY RICOCHET — Release Manifest, Save Migration & ASO Launch Kit (`v1.0.0`)

**Release Version:** `1.0.0` (GO-approved production build)  
**Target Platform:** YouTube Playables (HTML5 Canvas 2D — Mobile WebView & Desktop Web)  
**Audience Rating:** `13+ General Audience` (*Prestige Casual* — **NOT Made for Kids**)  
**Build Tooling:** TypeScript `5.7.2` + Vite `6.0.3` (`esbuild` minify, `target: es2020`, `base: './'`, `sourcemap: false`, `assetsInlineLimit: 0`)  
**Release Artifact:** `/home/antigravity/canopy-ricochet/release/canopy-ricochet-v1.0.0.zip`  
**Build Timestamp:** `2026-12-23T03:41:34Z` (freshly built after final `src/` edits at `03:41:15Z`)

---

## 1. Release Manifest & Bundle Verification

### 1.1 Archive Summary

| Metric | Value | Limit / Budget | Status |
| --- | --- | --- | --- |
| **ZIP Archive Path** | `release/canopy-ricochet-v1.0.0.zip` | — | Packaged |
| **ZIP Layout** | Contents of `dist/` at archive root (`index.html` at `/`) | No wrapper folder | PASS |
| **ZIP Compressed Size** | `352,230` bytes (`343.97 KiB`) | Standard uncompressed web assets inside ZIP | PASS |
| **ZIP SHA-256** | `77ae37dbd21375ef78022b4c332ad391fc32d0d17f5e1e3ba12d46da918fa68e` | Checksum recorded | PASS |
| **Total Uncompressed Size** | `465,346` bytes (`454.44 KiB`) | `<< 3 MiB` initial budget | PASS |
| **Initial Load (Uncompressed)** | `276,998` bytes (`270.51 KiB`) | `index.html` + JS + CSS + `biome_emerald.webp` | PASS |
| **Initial Load (Est. Transfer)** | `163,084` bytes (`159.26 KiB`) | Sum of compressed entry sizes for initial 4 files | PASS |
| **Lazy-Loaded Assets** | `188,348` bytes (`183.93 KiB`) | `biome_amber.webp` + `biome_moonlit.webp` (`ensureBiomeLoaded`) | PASS |
| **File Count** | `6` files | `<= 8,000` | PASS |
| **Largest File** | `assets/app-wwjjk0pp.js` (`143,383` bytes / `140.02 KiB`) | `< 512 KiB` per file target | PASS |
| **Audio Asset Payload** | `0` bytes | Procedural Web Audio synthesis (`src/game/audio.ts`) | PASS |

### 1.2 Exact File Manifest (`dist/` & ZIP Parity Verified)

Every path segment strictly matches `^[A-Za-z0-9_.-]+$`.

| Archive Path | Load Phase | Uncompressed (Bytes) | ZIP Compressed (Bytes) | SHA-256 |
| --- | --- | ---: | ---: | --- |
| `index.html` | Initial | `1,302` | `664` | `5ec5b7cc6410f02d6a1eac1d17e1525ba630df06242337f11ab6c5b1730347c7` |
| `assets/app-wwjjk0pp.js` | Initial | `143,383` | `40,058` | `aae5b65cbf645202ac4678bc4eabce5ed1d45b7ddd67b518c34599af3cee556b` |
| `assets/index-THM67DTn.css` | Initial | `13,479` | `3,488` | `a7c07f36a62510ac0e098345c0e47c366d6f0ef60ac1547b366eeb5311285290` |
| `assets/biome_emerald.webp` | Initial (`864×1152` WebP) | `118,834` | `118,874` | `a165df5f6e3e7b74df74edef80bab209859a0cea8f58f59a133ecd5f020bd0a2` |
| `assets/biome_amber.webp` | Lazy (`864×1152` WebP) | `108,278` | `108,313` | `cc31015487b60cbcd454dd3b5d8761cb02cc6562c958fef41c3d53652b6d72b3` |
| `assets/biome_moonlit.webp` | Lazy (`864×1152` WebP) | `80,070` | `80,095` | `6b445256e78653fe975bc546d051ce17a81ed692f9de392bb9a4dd04c9bf924c` |
| **Total (6 files)** | — | **`465,346`** | **`351,492`** *(entries)* / **`352,230`** *(ZIP file)* | ZIP: `77ae37dbd2...918fa68e` |

*Note: Already-compressed WebP images expand by 25–40 bytes inside deflate streams; no `.gz`/`.br` precompressed files are shipped inside the ZIP, keeping standard web assets ready for YouTube Playables ingestion.*

### 1.3 Production Build Hygiene Audit

| Check | Result |
| --- | --- |
| Root `index.html` present, zero wrapper folder (`unzip -l` verified) | PASS |
| ZIP CRC integrity test (`zipfile.testzip()`) | PASS |
| `dist/` strictly newer than all files in `src/`, `public/`, `index.html`, `vite.config.ts`, `tsconfig.json` | PASS |
| All asset paths strictly relative (`base: './'`, `./assets/...`) | PASS |
| Zero dotfiles, `.map`, `.md`, `.ts`, `.json`, `.gz`, `.br`, `raw-assets/`, `docs/`, `qa/`, `src/`, `node_modules/`, `.git/` | PASS |
| Zero `sourceMappingURL`, `console.log`/`debug`/`trace`/`warn`/`error`, or `debugger` in `dist/` | PASS |
| Zero `localStorage`, `sessionStorage`, `indexedDB`, or `document.cookie` calls | PASS |
| Zero Page Visibility (`visibilitychange`) pause hacks | PASS |
| External URLs in `dist/` | Only `https://www.youtube.com/game_api/v1` (synchronous `<head>` SDK) + inline SVG `xmlns` (`http://www.w3.org/2000/svg`) |
| Path segment regex `^[A-Za-z0-9_.-]+$` on all 6 archive entries | PASS |

*Note on `qa/e2e_report.json`:* The archived Playwright report (`qa/e2e_report.json`) was captured prior to the `03:41:34Z` rebuild (referencing `app-B5ypJQBI.js`). The packaged `v1.0.0` bundle (`app-wwjjk0pp.js`) includes the subsequent pause-loop (`enterSystemPause()` → `stopLoop()`) and system audio-gate (`audio.ts` enforcing `!this.paused && this.systemEnabled && playables.getAudioEnabled()` with `masterGain` zeroing + `AudioContext.suspend()`) updates. Confirm end-to-end inside the official YouTube Playables Test Suite (Section 4).

---

## 2. Changelog (`v1.0.0`) & Cloud Save Migration Policy

### 2.1 Changelog — `v1.0.0` (Initial Launch Release)

- **Core Ricochet Match-3 Engine:** Fixed-timestep (`1/60s`) arc-length Catmull-Rom spline simulation (`720×960` logical arena) with sub-stepped shot physics (`4×` per tick), angled capsule **Bronze Ricochet Bumpers** (`2×` single-bank, `2.5×` double-bank score and charge multipliers), live dotted bounce raycast preview with target halo, magnetic rollback chains, and extinct-color auto-reroll.
- **24 Handcrafted Stages & 3 Biomes:** *Emerald Sanctuary* (`1–8`), *Amber Cascade* (`9–16`), and *Moonlit Canopy* (`17–24`), introducing Sapphire at Stage 2, Moonstone at Stage 9, **Armored Obsidian Shells** starting Stage 11 (*Obsidian Basin*), up to `72` stars, and the *Sanctuary Mastered (`24/24`)* finale screen.
- **Diegetic Turret & Dual-State Power-Ups:** Sun-Lotus radial charge ring (`0–100`) forging wildcard **Prism Cores**, 2 persistent flanking bronze sockets (`1`/`Q`, `2`/`E`), on-track radial pie-countdown rings (`12s` lifetime, `3s` pulse warning), armed live canvas previews, and 4 power-ups (`BLAST`, `FREEZE 5s`, `REWIND`, `WILD ORB`).
- **Endless Score-Attack Mode:** Unlocks after clearing Stage 3 across 3 signature biome arenas with escalating orb count, speed, armor ratio, and wave bonuses.
- **Procedural Audio & Accessibility:** Zero-byte synthesized Web Audio SFX & ambient biome music; permanently etched geometric glyphs on all 5 gem colors plus **High-Contrast Glyph** toggle, optional Haptics toggle, and full Touch / Mouse / Keyboard parity (`Arrow`/`WASD`, `Shift` precision aim, `Enter` fire, `Space` swap, `1`/`Q` & `2`/`E` sockets, `Esc` pause/back).
- **YouTube Playables SDK v1 Integration:** Synchronous `game_api/v1` bootstrap, `firstFrameReady()` on Frame 0, `await loadData()` guard (`saveInitialized`) before any `saveData()`, single-dimension `sendScore({ value: bestTotalScore })`, strict `onPause()` / `onResume()` loop + timer + audio halt (calling `stopLoop()` on system pause), and zero global in-game mute toggle (strictly honoring `isAudioEnabled()` / `onAudioEnabledChange()`).
- **Responsive Full-Bleed Layout:** Seamless `9:16` portrait, `1:1` square, and `16:9` landscape side-wing layouts respecting YouTube native top chrome safe-area insets with zero pillarboxes and state-preserving live resize.

### 2.2 Save Schema (`SaveDataV1`) Specification

Defined in `src/sdk/save.ts`. Serialized payload is compact JSON (`< 1 KiB` typical), well below YouTube Playables budgets:
- `SAVE_RECOMMENDED_MAX_BYTES`: `500 KiB` (`512,000` bytes)
- `SAVE_EXIT_FLUSH_MAX_BYTES`: `64 KiB` (`65,536` bytes — default cap in `serializeSave()`)
- `SAVE_HARD_MAX_BYTES`: `3 MiB` (`3,145,728` bytes)

| Key | Type | Default | Constraint / Purpose |
| --- | --- | --- | --- |
| `v` | `1` | `1` | Schema version integer for forward migrations |
| `u` | `number` | `1` | Highest unlocked stage (`1..24`) |
| `sb` | `number[24]` | `[0, ...]` | Best integer score per stage (index `0` = Stage 1) |
| `st` | `number[24]` | `[0, ...]` | Stars earned per stage (`0..3`) |
| `eb` | `number` | `0` | Best single-run Endless Score-Attack score |
| `ew` | `number` | `0` | Highest Endless wave reached |
| `cc` | `boolean` | `false` | `true` once Stage 24 has been cleared |
| `sp` | `number` | `0` | Seen power-up micro-badge bitmask (`1=BLAST`, `2=FREEZE 5s`, `4=REWIND`, `8=WILD ORB`) |
| `cfg` | `object` | `{ music:true, sfx:true, haptics:true, highContrast:false }` | Granular user settings (no master mute toggle) |
| `stats` | `object` | `{ banks:0, maxChain:0 }` | Lifetime bank-shot matches & highest rollback cascade |

**Leaderboard Score Derivation:** `computeBestTotalScore(s)` computes `sum(s.sb[0..23]) + s.eb`, clamped to `[0, Number.MAX_SAFE_INTEGER]`, and `sendScore` is only called when the computed integer strictly increases.

### 2.3 Forward-Compatible `v1 → v2` (and Future) Migration Rules

To guarantee updates **never** wipe, reset, or crash existing players' YouTube cloud saves:

1. **Sequential Pure Migration Chain:** Implement `migrateSave(raw: unknown): SaveDataLatest` with explicit step functions (`migrateV1ToV2(v1)`, `migrateV2ToV3(v2)`, ...) before calling `sanitizeSaveData()`. Never throw on missing, `null`, truncated, or malformed fields.
2. **Never Write Before `loadData()` Resolves:** Retain the `saveInitialized` guard in `src/sdk/playables.ts`. If `loadData()` rejects twice, play cleanly in memory without overwriting remote cloud data.
3. **Preserve Existing `v1` Meaning (Additive-First Changes):**
   - Keep `v`, `u`, `sb`, `st`, `eb`, `ew`, `cc`, `sp`, `cfg`, and `stats` semantically intact in `v2` whenever possible so existing best scores and `sendScore` monotonicity stay untouched.
   - If adding new stages (e.g., `24 → 32` in a future pack), pad `sb` and `st` with `0` for new indices while keeping indices `0..23` identical. Never reorder existing stage indices.
   - If adding new power-up badges, **append** unused higher bits to `sp` (`16`, `32`, ...) — never reassign bits `1`, `2`, `4`, or `8`.
   - If adding new settings under `cfg` or cosmetics (e.g., `v1.1` alternate turret rings), supply safe defaults (`defaultValue`) when missing in `v1` payloads.
   - Never rename a key in-place without reading the legacy key during `migrateV1ToV2()`.
4. **Backward/Rollback Resilience:** Older clients reading a newer `v: 2` payload already pass safely through `sanitizeSaveData()` (non-throwing, preserving compatible fields). Any future migration must preserve `v2+` unknown keys only if harmless, or avoid destructive schema downgrades until staged rollout succeeds.
5. **Never Inflate or Break `computeBestTotalScore()`:** If `v2` introduces bonus modes, decide explicitly whether they contribute to `bestTotalScore`; never silently lower existing players' total score relative to their previously submitted `sendScore` high water mark.
6. **Payload & Encoding Safety:** Run `serializeSave()` after migration to verify well-formed UTF-16 JSON and enforce `<= 64 KiB` exit-flush size (`onPause()` writes synchronously within YouTube limits).
7. **Pre-Release Migration Test Gate:** Before shipping `v2`, add unit tests validating: (a) empty `""` save, (b) fresh default `v1`, (c) mid-campaign `v1` with `u=12`, (d) `24/24` completed `v1` with Endless high score, (e) corrupt JSON/NaN/negative/oversized arrays, and (f) future `v: 99` payload containing unknown keys.

---

## 3. YouTube Playables Store Metadata & ASO Launch Kit

> **Compliance & Accuracy Policy:** All copy below strictly describes real, shipped `v1.0.0` gameplay. Zero misleading claims, zero fabricated modes, zero unreleased `v1.1` features, zero third-party IP references, and zero prohibited promotional/clickbait language.

### 3.1 Core Store Listing Fields

| Field | Value | Length / Policy Note |
| --- | --- | --- |
| **Title** | `Canopy Ricochet` | `15` chars — concise, brand-original, matches in-game crest |
| **Short Description (`<= 80` chars)** | `Bank carved gem orbs off bronze bumpers in a 24-stage match-3 shooter.` | `70` chars — front-loads core hook & scope |
| **Short Description (`<= 160` chars)** | `Ricochet colorblind-safe gem orbs off angled bronze bumpers for 2x & 2.5x bank shots across 24 handcrafted stages, 3 biomes, and Endless Mode.` | `142` chars — highlights real differentiators cleanly |
| **Primary Genre / Category** | `Puzzle` / `Arcade` *(sub-type: Action Puzzle / Match-3 Shooter)* | Accurate gameplay genre |
| **Audience Rating** | `13+ General Audience — NOT Made for Kids` | Tactile stone-and-bronze *prestige casual* presentation; zero preschool/child-directed framing, zero gore/horror/gambling |
| **Controls / Input Tags** | `Touch`, `Mouse`, `Keyboard` | Full parity across Mobile WebView & Desktop Web |
| **Orientation** | `Responsive (Portrait 9:16, Square 1:1, Landscape 16:9)` | Full-bleed edge-to-edge on all aspect ratios |
| **Suggested Search Tags / Keywords** | `match 3`, `orb shooter`, `ricochet`, `bank shot`, `puzzle arcade`, `bronze bumpers`, `colorblind friendly`, `endless mode`, `stone ruins`, `chain combo` | High-intent, strictly factual, zero third-party brand names |

### 3.2 Full Description (`1,524` chars)

```text
Aim, bank, and clear rolling chains of carved gem orbs inside sunlit stone ruins. Canopy Ricochet pairs tactile match-3 shooting with precision bronze bumper physics—every angled deflection displays a live dotted raycast preview and boosts both your score and turret charge.

FEATURES
• 24 Handcrafted Stages Across 3 Biomes — Journey through Emerald Sanctuary (1–8), Amber Cascade (9–16), and Moonlit Canopy (17–24) with up to 72 stars to earn and a Sanctuary Mastered finale.
• Bronze Ricochet Bumpers (2× / 2.5×) — Bounce shots off brushed-bronze deflectors for 2× single-bank and 2.5× double-bank score and charge multipliers, complete with magnetic rollback chains.
• Diegetic Sun-Lotus Charge Ring — Build energy around the turret through matches, chains, and bank shots to forge a wildcard Prism Core.
• Dual-State Power-Ups — Track orbs display clear radial countdown rings, while collected power-ups persist in 2 flanking bronze sockets with live armed aim previews: Solar Detonator (BLAST), Stasis Pulse (FREEZE 5s), Tide Rewind (REWIND), and Prism Core (WILD ORB).
• Armored Obsidian Shells — Stages 11+ introduce cracked stone collars that shatter on direct hits, adjacent matches, or blasts before revealing the gem beneath.
• Endless Score-Attack Mode — Clear Stage 3 to unlock endless escalating waves across 3 signature biome arenas.
• Colorblind-Safe & Accessible — Every gem color carries a permanently etched geometric glyph, plus a High-Contrast Glyph option and full touch, mouse, and keyboard controls.
```

### 3.3 Thumbnail & Preview Video Creative Briefs (Real Gameplay Only)

*Reference captures in repo (`qa/screenshots/`): capture fresh final frames directly from the packaged `v1.0.0` ZIP during Portal testing if visual styling differs, preserving these exact verified compositions.*

#### A. Landscape Thumbnail (`16:9`, e.g., `1280×720` / `1920×1080`)
- **Base Composition Reference:** `qa/screenshots/playing_landscape.png` (`1280×720`) — Stage 1 (*Sunlit Arch*), Emerald Sanctuary.
- **Focal Elements (Real In-Game Frame):** Angled brushed-bronze ricochet bumper deflecting a **live dotted `2×` bank-shot raycast**, colorblind-safe carved gem orbs (`Ruby ◆`, `Citrine ▲`, `Jade ⬡`) rolling along the recessed slate channel toward the glowing emerald Vortex Sink, concentric Sun-Lotus turret ring flanked by sockets `1` & `2`.
- **Treatment:** Tight crop/zoom slightly inward on the central arena (`~1.15×`) so orbs, bronze bumpers, and the `2×` badge remain unmistakably legible even at small mobile feed sizes. Optionally pair with the real in-game gilded `CANOPY RICOCHET` wordmark/crest from `qa/screenshots/menu_landscape.png` (`1280×720`) in clean negative space — **no** arrows/circles, **no** fake explosions, **no** exaggerated score numbers, **no** clutter over the aim preview.

#### B. Portrait / Vertical Cover (`9:16`, e.g., `720×1280` / `1080×1920`) & Square Tile (`1:1`, e.g., `720×720` / `1080×1080`)
- **Portrait Reference:** `qa/screenshots/playing_portrait.png` (`780×1688`) — full-width arena framed by sunlit emerald stone and fern canopy margins, keeping the top chrome safe area free of busy text.
- **Square Reference:** `qa/screenshots/playing_square.png` (`720×720`) — centered turret, bronze bumpers, `2×` bank ray, and etched orb chain.
- **Logo Safe Zone:** Keep key emblem/bumper/raycast action inside the central 70% frame so platform rounded corners and badges never clip the `2×` callout or turret ring.

#### C. Preview Video Brief (`15–30 s`, Silent-First Readable, Real Gameplay Capture)
Record strictly **unedited real gameplay** from the packaged `v1.0.0` build at `60 fps` (no pre-rendered CGI, no misleading UI, no text walls):

| Timestamp | Real Gameplay Beat | On-Screen Hook |
| --- | --- | --- |
| `0.0–4.0s` | Stage 1 (*Sunlit Arch*): Player sweeps the aim ray onto a **Bronze Ricochet Bumper**, fires a `2×` bank shot, and pops a Ruby/Citrine cluster | Real `2×` raycast tag + floating bank score popup |
| `4.0–9.0s` | Chain triggers a **magnetic rollback snap** (`CHAIN ×2`), filling the **Sun-Lotus Charge Ring** around the turret | Golden tether arc + bronze petal ring lighting up |
| `9.0–15.0s` | Player collects an on-track **Solar Detonator (`BLAST`)** with radial countdown ring, arms it from Socket `1`, shows the live `128 px` blast circle preview, and detonates | Real dual-state socket persistence + live preview |
| `15.0–20.0s` | Quick cut to Stage 11 (*Obsidian Basin*, **Amber Cascade**): cracking an **Armored Obsidian Shell** with a shot or adjacent pop | Visual biome variety + armor mechanic clarity |
| `20.0–25.0s` | Quick cut to **Moonlit Canopy** (Stage 20 *Echo Chamber* pentagonal 5-bumper setup): double-bank `2.5×` ricochet bounce + **Prism Core** match | Peak showcase + clean end-frame showing `CANOPY RICOCHET` title crest |

---

## 4. YouTube Playables Developer Portal — Human Submission Checklist

Complete every manual verification step inside the **YouTube Playables Developer Portal** before submitting `v1.0.0` for review:

1. **Upload & Official Bundle Analyzer**
   - Upload `/home/antigravity/canopy-ricochet/release/canopy-ricochet-v1.0.0.zip` (`352,230` bytes; SHA-256 `77ae37dbd21375ef78022b4c332ad391fc32d0d17f5e1e3ba12d46da918fa68e`).
   - Run the **official Bundle Analyzer** and confirm zero blockers/warnings (root `index.html`, file count `6 <= 8,000`, initial load `~270.5 KiB` uncompressed / `~159.3 KiB` transfer, largest file `140.0 KiB`, relative `./assets/` paths, allowed filename charset).
2. **Official YouTube Playables Test Suite**
   - Run the **official Test Suite** against the uploaded build and verify all checks PASS:
     - `firstFrameReady()` fires promptly on painted Frame 0; `gameReady()` fires only after `loadData()` resolves and menu input is live.
     - `loadData()` / `saveData()` round-trip succeeds cleanly, persists progress across reloads, and handles empty/error paths without blank overwrites.
     - `sendScore({ value })` emits integer `bestTotalScore` only on strict increases (Stage Clear, Stage 24 Complete, Endless Run End).
     - `isAudioEnabled()` / `onAudioEnabledChange(false)` completely silences both Music and SFX even if granular toggles in Settings are `ON`.
     - `onPause()` strictly halts simulation, `requestAnimationFrame` loop, timers, and Web Audio (and flushes dirty save); `onResume()` cleanly resumes only if the user isn't also manually paused.
     - Zero console errors, zero uncaught exceptions, zero unauthorized external network requests.
3. **Real-Device YouTube App Checks**
   - **Android YouTube App** (portrait + rotation/landscape + compact screen): Verify top safe-area clearance below native YouTube chrome, touch drag/cancel/tap accuracy, `>= 48px` socket & pause hitboxes, optional haptics, native mute button override, backgrounding/app-switch pause & resume, and cloud save persistence after closing/reopening the game.
   - **iOS YouTube App** (Safari/WKWebView): Verify Web Audio unlock on first gesture, smooth silence after mute toggle or Control Center/call interruption (`onPause`/`onResume`), safe-area notch/home-indicator insets, crisp Canvas `devicePixelRatio` rendering, and zero pinch-zoom/overscroll artifacts.
   - **Desktop YouTube Web:** Verify `16:9` side-wing HUD, mouse hover + right-click swap + scroll wheel, keyboard parity (`Arrows`/`WASD`, `Shift`, `Enter`, `Space`, `1`/`Q`, `2`/`E`, `Esc`), and live window resizing with zero state loss.
4. **Confidentiality & Pre-Launch Security**
   - Keep all **dev, staging, preview, and unlisted test links strictly private** to authorized reviewers — **never** post or share them on public Discord/social/forum channels or external trackers.
5. **Final Store Listing & Policy Sign-Off**
   - Enter Title (`Canopy Ricochet`), Short & Full Descriptions, Tags, Genre (`Puzzle` / `Arcade`), and explicit audience declaration (`13+ General Audience — NOT Made for Kids`).
   - Upload verified real-gameplay Thumbnail(s) and Preview Video (matching `v1.0.0` visuals with zero misleading overlays).
   - Confirm no external links, ads, IAP, share buttons, or privacy popups exist anywhere inside the build or listing.
