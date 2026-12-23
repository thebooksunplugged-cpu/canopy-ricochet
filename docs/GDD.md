# CANOPY RICOCHET — Game Design Document & UX Specification

**Version:** `1.0.0` (Build-Ready Baseline)  
**Platform:** YouTube Playables (HTML5 Canvas 2D / WebView + Desktop Browser)  
**Audience:** General Audience `13+` (*Prestige Casual* — NOT "Made for Kids")  
**Logical Arena:** `720 × 960` (`3:4`, portrait-first full-bleed responsive across `9:16`, `1:1`, `16:9`)  
**SDK Requirement:** `<script src="https://www.youtube.com/game_api/v1"></script>` (loaded synchronously in `<head>` before any game script)

---

## 1. Product Vision, Differentiation & Art Direction

### 1.1 Elevator Pitch
**Canopy Ricochet** is a fast, tactile rolling-chain match-3 orb shooter set inside sunlit overgrown emerald ruins. Players fire colorblind-safe carved gem orbs off **angled antique-bronze ricochet bumpers**, charge a **diegetic Sun-Lotus Turret Ring** into wildcard **Prism Cores**, and deploy transparent **dual-state power-ups** to dismantle encroaching chains before they breach the **Vortex Sink**.

### 1.2 IP Safety & Differentiation
Strictly original botanical-architectural world — **zero** frog/scarab launchers, **zero** tiki masks, **zero** skulls/curses/horror gore, and zero visual/naming overlap with *Totemia: Cursed Marbles*, *Zuma*, or *Jungle Marble Blast*.

| Differentiator | Specification |
| --- | --- |
| **Bronze Ricochet Bumpers** | Angled brushed-bronze deflectors anchor to stone pedestals. Bank shots display a live dotted post-bounce raycast + contact halo, pay **2×** score (**2.5×** double-bank), and grant **2×** turret charge energy. |
| **Diegetic Sun-Lotus Charge Ring** | A segmented radial bronze meter rings the turret launcher directly (no cluttered HUD bar). Fills on matches, chains, and bank shots; awards a wildcard **Prism Core** at `100` energy. |
| **Dual-State Transparent Power-Ups** | Fixes classic track-power-up confusion: embedded chain orbs show a bold **radial pie-countdown ring + 3s pulsing tick**; collected power-ups persist indefinitely in **2 bronze sockets** flanking the turret and never silently vanish. Selecting arms a live canvas effect preview. |
| **Armored Obsidian Shell Orbs** | Introduced Stage 11+: cracked dark stone collars requiring a direct hit, adjacent match-3 pop, or Solar Detonator blast to shatter before matching. Inner color & glyph stay clearly visible. |
| **Single-Track Determinism (v1.0)** | Stages 1–24 use handcrafted, single-track arc-length splines for rock-solid QA and first-try YouTube certification. Dual-track Diverter Switches are documented for `v1.1` (Section 10). |

### 1.3 Visual Direction & 3 Biomes (24 Stages)
All palettes maintain strong foreground-to-track contrast (WCAG-friendly figure-ground separation). **Zero purple-on-dark palettes.**

| Biome | Stages | Backdrop & Surfaces | Accent & Atmosphere |
| --- | --- | --- | --- |
| **1. Emerald Sanctuary** | `1–8` | Mossy carved dark slate (`#13221C` / `#1D352B`), deep fern canopy borders (`#0E1B16`) | Diagonal golden sun-shafts (`#E8C56E`, `8–14%` alpha), drifting sunlit dust motes |
| **2. Amber Cascade** | `9–16` | Golden-hour sandstone & oxidized jade stone (`#231F18` / `#332B1E`), canyon walls | Warm copper-amber highlights (`#D99443`), translucent waterfall mist ribbons (`#D8E8E2`) |
| **3. Moonlit Canopy** | `17–24` | Cool twilight emerald-teal slate (`#0D1E22` / `#163036`), deep teal fern silhouette (`#081417`) | Cool silver-cyan moonlight beams (`#A8C9D1`), warm drifting amber fireflies (`#F5C76B`) |

- **Bronze Material System (Bumpers, Turret, Sockets, Trim):** Top highlight `#FFE09E`, primary brushed metal `#B88A44`, mid shadow `#825E28`, recessed bezel `#4A3415`.
- **Track Channel:** Carved recessed slate groove (`52 px` width) with soft inner bevel shadows, subtle directional chevron inlays pointing toward the Vortex Sink, and a dark-emerald/amber/cyan glowing **Vortex Sink** at `s = L` (with concentric rotating carved stone rings).

### 1.4 Colorblind-Safe Gem Orbs (5 Colors + Specials)
Every orb shares logical radius `R = 22 px` (`44 px` diameter), dark inner rim shadow for contrast on stone tracks, top-left specular crescent, and a crisp **permanently etched geometric glyph** (intensified when the `HIGH CONTRAST` glyph setting is enabled).

| Orb ID | Name | Fill Hex | Rim Hex | Etched Glyph | Glyph Hex | Availability |
| --- | --- | --- | --- | --- | --- | --- |
| `0` | **Ruby** | `#E63946` | `#7D141D` | Solid Diamond (`◆`) | `#FFD6DA` | Stage 1+ |
| `1` | **Citrine** | `#F4A226` | `#855008` | Solid Triangle (`▲`) | `#3A2100` | Stage 1+ |
| `2` | **Jade** | `#19A974` | `#0B4D35` | Hexagon (`⬡`) | `#D8FFF0` | Stage 1+ |
| `3` | **Sapphire** | `#2B7DE9` | `#123C7A` | Concentric Ring (`○`) | `#DDEEFF` | Stage 2+ |
| `4` | **Moonstone** | `#E8EFF5` | `#6E8191` | 4-Point Star (`✦`) | `#233544` | Stage 9+ |
| `W` | **Prism Core** | Iridescent sweep (`#F7D97E` / `#7AE7C7` / `#7CB7FF`) | `#B88A44` meridian | Starburst (`✳`) | `#FFFFFF` | Charge Ring / Power-Up |
| `A` | **Obsidian Shell** | Cracked slate collar (`#2A2D32` / `#59616B` cracks) | `#14161A` | Open central window reveals underlying gem hue + glyph | — | Stage 11+ (`armor: 1`) |

---

## 2. Core Loop, Physics & Mathematical Rules

### 2.1 First 10-Second Onboarding Hook (Icon-First, Zero Text Walls)
1. **0.0–1.5s:** Stage 1 loads straight into *Sunlit Arch*. Orbs rush smoothly down the sunlit mossy channel while the turret gleams at center. No modal popup.
2. **1.5–4.0s:** Subtle animated dotted aim arc sweeps gently across a **bronze bumper** once (canceled immediately upon any user pointer/key input), displaying a crisp floating `2×` badge on bumper bounce.
3. **4.0–10.0s:** An early **Solar Detonator** power-up orb spawns on the track with its visible radial pie-countdown ring. First match awards/highlights it with a `1.2s` non-blocking micro-badge (`BLAST` — 2 words max).

### 2.2 Fixed-Timestep Simulation & Spline Parameterization
- **Fixed timestep:** `dt = 1 / 60` (`16.667 ms`), accumulator clamped to `maxFrameDelta = 0.05 s` to avoid spiral-of-death after stalls.
- **Spline LUT:** Each stage defines cubic Catmull-Rom control points sampled into an arc-length lookup table (`Δs = 1.0 px`) exposing `getPointAt(s)`, `getTangentAt(s)`, and total track length `L`. Minimum bend radius `≥ 54 px` so `44 px` orbs never self-intersect.
- **Track Bounds:** All spline points remain inside `x ∈ [56, 664]`, `y ∈ [140, 850]` within the `720 × 960` logical arena.
- **Ordered Chain Array:** Orbs are stored sequentially from **tail** (`index 0`, near Spawn Gate `s = 0`) to **head** (`index n - 1`, near Vortex Sink `s = L`).
  - Nominal center-to-center spacing: `S_ORB = 44.0 px`.
  - Two adjacent orbs `i` and `i+1` are **touching** iff `orb[i+1].s - orb[i].s ≤ S_ORB + 0.5`.

### 2.3 Chain Motion, Spawning & Tension Curve
- **Stage Intro Rush:** Orbs enter rapidly from `s = 0` at `v_intro = 340 px/s` until `head.s ≥ introRatio * L` (`introRatio = 0.24–0.32`). Turret aiming is active immediately; shooting unlocks as soon as `head.s ≥ 0.12 * L` (`~0.4s`) so players never waste shots on an empty track.
- **Forward Drive:**
  - The contiguous segment touching the Spawn Gate (`orb[0]` forward through any touching neighbors) advances at `v_track` unless Stasis Pulse (`FREEZE`) is active (`v_track = 0`).
  - Detached leading segments ahead of a gap do **not** advance on their own (they only move if pushed forward by a catching trailing segment, inserted ahead of, rewound, or pulled backward by magnetic rollback).
- **Clutch Tension Pacing (Near Vortex Sink):**
  - `head.s / L < 0.75`: `v_track = v_base`
  - `0.75 ≤ head.s / L < 0.90`: `v_track = 0.85 × v_base` (soft amber vortex pulse + low rhythmic drum thump)
  - `head.s / L ≥ 0.90`: `v_track = 0.70 × v_base` (crimson-bronze pulsing danger rim on final 10% + faster heartbeat tick)
- **Spawn Queue & Fairness Generator:**
  - Tracks `remainingToSpawn`. Whenever `remainingToSpawn > 0` and `(orbs.length === 0 || orbs[0].s >= S_ORB)`, spawn a new orb at `s = 0` and decrement `remainingToSpawn`.
  - Spawn color picks from the stage palette with **anti-frustration smoothing**: `35%` chance to repeat the previous orb's color (creates natural readable pairs), **hard cap of 2 consecutive identical colors** (prevents cheap auto-triples at the gate).
  - Armored shell spawn (`Stages 11+`): rolled per spawned orb at stage `armorRatio`, never spawning two armored orbs consecutively, never placed on the first `3` or last `3` orbs of a stage.

### 2.4 Turret Color Bag Fairness
- Turret holds **Current Orb** (`shotSlot`) and **Next Orb** (`reserveSlot`, visibly nestled on the bronze tailpiece behind the launcher).
- Color sampler **only** draws from colors currently active on the track (`countOnTrack > 0`, or stage palette while `remainingToSpawn > 0` and `< 2` orbs exist).
- **Extinct-Color Auto-Reroll:** When `remainingToSpawn === 0` and a color's on-track count hits `0`, if `shotSlot` or `reserveSlot` holds that extinct color, it seamlessly morphs (shimmer + soft chime) into an active color still on the track. Players never get stuck with unplayable ammo.

### 2.5 Projectile Physics, Ricochet Bumpers & Live Raycast Preview
- **Turret Projectile:** Logical speed `v_shot = 1080 px/s`, sub-stepped `4×` per fixed tick (`~4.5 px` per substep — zero tunneling). Visual radius `22 px`, orb collision radius `R_hit = 40 px` center-to-center (`R_orb 22 + R_shot_hitbox 18`, giving crisp `4 px` forgiveness margin when threading narrow gaps).
- **Bronze Ricochet Bumpers:**
  - Represented as oriented capsules `(x1, y1, x2, y2, halfThickness = 8 px)`.
  - Outer viewport/arena edges do **not** bounce; shots leaving `[ -30, 750 ] × [ -30, 990 ]` despawn silently with subtle fading dust. Only bronze bumpers reflect shots!
  - **Reflection formula:** `v' = v - 2 (v · n) n` (with unit face normal `n`). Push position clear to `surface + halfThickness + 18 + 0.5`. Clamp minimum grazing angle (`|d · n| ≥ 0.08`) to prevent infinite edge-skimming.
  - **Max bounces:** `maxBounces = 2` (`bounces = 1`: **2× Bank-Shot**; `bounces = 2`: **2.5× Double-Bank**). Hitting a 3rd bumper bursts the orb safely into bronze sparks.
  - **Impact feedback:** `120 ms` bumper scale spring (`1.0 → 1.12 → 1.0`), amber arc flash along bumper face, harmonic brass chime (`D5` bounce 1, `A5` bounce 2).
- **Live Dotted Bounce Preview Ray:**
  - Swept raycast (`radius = 18 px`) computed every frame from turret muzzle along aim vector, terminating at first orb collision (or screen edge after `maxBounces`).
  - Pre-bounce segment: ivory-gold dots (`alpha 0.50`, spacing `20 px`).
  - Post-bounce segment: brighter amber-gold dots (`alpha 0.85`), chevron pulse at bumper contact node, tiny crisp `2×` (or `2.5×`) tag near bounce node.
  - **Impact Target Halo:** Renders a subtle ghost orb outline at insertion side; if firing there would immediately create a `≥ 3` match, pulse warm gold rims around the matching cluster.

### 2.6 Orb Insertion, Armor Shatter & Shift Resolution
- **Insertion Side:** On hitting `hitOrb` at spline tangent `t̂ = getTangentAt(hitOrb.s)`:
  - `proj = (shotPos - hitOrb.pos) · t̂`
  - If `proj ≥ 0`: insert **ahead** (`index = hitIndex + 1`).
  - If `proj < 0`: insert **behind** (`index = hitIndex`).
  - Logically advance the contiguous ahead sub-train immediately by `+S_ORB` to keep single-source-of-truth spacing invariant; interpolate rendered visual position smoothly over `90 ms` (`easeOutCubic`).
- **Armored Obsidian Shell Rules (`armor === 1`):**
  - Armored orbs **cannot** join a color match run while `armor > 0`.
  - **Direct shot hit** (any standard orb) → shatters armor (`armor: 1 → 0`), awards `+100 × bankMult`, `60 ms` hitstop + stone-shard burst + rock-crack SFX; shot is consumed.
  - **Adjacent Match-3 pop** (immediately left or right neighbor at `≤ S_ORB + 0.5`) → shatters armor (`armor: 1 → 0`, `+100`) instead of destroying the inner gem.
  - **Solar Detonator (`BLAST`)** → destroys **both** armor and inner gem within `128 px` blast radius.

### 2.7 Match-3 Evaluation, Magnetic Rollback & Chain Cascades
- **Match Check** (triggered after shot insertion OR magnetic gap snap):
  - Collect contiguous **touching** unarmored orbs (`armor === 0`) matching color left & right of insertion/seam index.
  - **Prism Core (`WILD`) Insertion Rule:** Inspect touching left and right unarmored orbs. Match the **longer** contiguous color run (tie-breaker: side closer to Vortex Sink). If touching the same color on both sides, bridge the entire combined run. If neither neighbor yields a run `≥ 3` (e.g., `1 Ruby | WILD | 1 Citrine`), destroy the Prism Core plus both immediate touching unarmored neighbors so the earned wildcard never feels wasted.
  - **Match Threshold:** `runLength ≥ 3`.
  - **Pop Resolution:** `hitstop = 45 ms` (`65 ms` for bank-shot or `chainLevel ≥ 3`). Remove matched orbs, check immediate outer left/right neighbors for `armor > 0` shatter, collect any embedded track power-up orb, emit particles + floating score popup + Charge Ring energy.
- **Magnetic Rollback Snap:**
  - Whenever a gap exists (`rightOrb.s - leftOrb.s > S_ORB + 0.5`) and both seam orbs are unarmored and share the **same color**:
    - Entire contiguous detached sub-train starting at `rightOrb` reverses **backward** toward `leftOrb` with accelerating speed `v_rollback = min(460, 140 + 620 * t_gap)` px/s, drawing a subtle glowing golden magnetic tether arc across the shrinking gap.
    - Magnetic rollback **remains active** even during Stasis Pulse (`FREEZE 5s`)!
    - When `rightOrb.s - leftOrb.s ≤ S_ORB`: snap shut (`35 ms` micro-hitstop + harmonic wood-bronze chime), increment `chainLevel += 1`, and immediately re-run Match-3 Evaluation at the seam.
  - If a gap closes only because trailing orbs push forward into a mismatched color, dock silently (soft wooden click, `chainLevel` resets to `0`).

### 2.8 Scoring Formula & Multipliers
```text
matchBase      = 100 * N + 50 * max(0, N - 3)      // 3=300, 4=450, 5=600, 6=750
chainMult      = min(5.0, 1.0 + 0.5 * max(0, chainLevel - 1))  // 1x, 1.5x, 2x, 2.5x...
bankMult       = bounces === 0 ? 1.0 : (bounces === 1 ? 2.0 : 2.5)
matchScore     = round(matchBase * chainMult * bankMult)
armorBreakPts  = round(100 * bankMult)             // 100 direct / 200 bank / 250 dbl-bank
blastOrbPts    = round(100 * bankMult)             // per orb/shell cleared by BLAST
endClearBonus  = round(clamp(1 - (lastClearedS / L), 0, 1) * 2000)
unusedSockPts  = socketedPowerUps.length * 250
```
- **Stage Star Thresholds:** `1★` = Stage Cleared; `2★` = Score ≥ `target2`; `3★` = Score ≥ `target3`.
- **Note on Cascades:** `bankMult` earned by the triggering shot propagates to all magnetic rollback chain steps sparked by that same shot.

### 2.9 Win, Fail & Completion Conditions
- **Win (Stage Clear):** `remainingToSpawn === 0 && orbs.length === 0`.
  - Play emerald-gold pollen flourish + ascending marimba chime, award `endClearBonus + unusedSockPts`, update best score & stars, flush cloud save, send updated `sendScore` if `bestTotalScore` strictly increased.
  - If clearing **Stage 24**: show the dedicated **Sanctuary Mastered (`24 / 24`)** completion screen (Section 5.3) celebrating full campaign completion alongside **Endless Mode**, **Stage Select**, and **Replay Stage 24**.
- **Loss (Vortex Breach):** Head orb reaches `head.s ≥ L`.
  - Lock controls immediately, perform subtle `1.2 s` climax spiral-suck of remaining orbs into the Vortex Sink with descending stone-hum SFX, show clean **Results / Retry** card showing stage progress `%` and instant `RETRY` (`Enter` / Tap).

---

## 3. Core Differentiators — Detailed Specs

### 3.1 Diegetic Bronze Sun-Lotus Turret Charge Ring
- Mounted concentrically around the turret body (`outerRadius = 52 px`, carved bronze petal arc).
- **Capacity:** `100` energy units.
- **Gain Table:**
  - Standard match-3 pop: `+12` (`+4` per extra orb beyond 3)
  - Bank-shot match: **`×2.0`** energy (`+24` min, **`×2.5`** double-bank!)
  - Chain cascade step (`chainLevel ≥ 2`): `+10 × chainLevel`
  - Armor shatter: `+6`
- **Reward Dispatch (Zero Lost Rewards):**
  - On hitting `100`: lotus petals flash gold with resonant chord.
  - If either of the **2 Bronze Sockets** is empty → fly the earned **Prism Core (`WILD ORB`)** into the open socket.
  - If both sockets are occupied AND current turret shot is not already a Prism Core → load **Prism Core** straight into the turret barrel (pushing the previous current orb safely into `reserveSlot`) with a `0.25 s` accidental-fire guard.
  - If both sockets are occupied AND barrel already holds a Prism Core → hold meter glowing at `100%` until discharged, then instantly deliver.

### 3.2 Dual-State Transparent Power-Ups (4 Total)
Maximum `1` track power-up orb active on the spline at once. Spawns on an existing unarmored orb (outside the first/last 2 orbs) every `18–24 s` starting Stage 1 (Stage 1 triggers an early scripted Solar Detonator at `8 s`!).

- **State A — On-Track (Embedded in Chain):**
  - Bold icon overlay + **high-contrast radial pie-countdown ring** (`12.0 s` lifetime) sweeping gold → coral.
  - Final `3.0 s`: rhythmic pulsing halo tick + subtle soft wooden/brass tick SFX each second.
  - **Collected** when popped inside a Match-3 (or destroyed by Solar Detonator blast).
- **State B — Persistent Bronze Turret Sockets (Left `1/Q`, Right `2/E`):**
  - **Never expire or silently disappear.** Unused sockets pay `+250` pts at stage clear.
  - Overflow rule: Collecting a 3rd power-up while both sockets are full **immediately triggers** the newly collected power-up centered at that track orb (or extends active `FREEZE` by `+3 s`).
  - **First-appearance micro-badge:** The first time each power-up type appears (`seenPowerUps` bitmask in `SaveDataV1`), show a non-blocking `1.2 s` floating pill (**2 words max**, zero modal pause!).
  - **Armed Preview Rule:** Selecting a socket toggles it **ARMED** (tapping/pressing again cancels safely back to normal gem orb). While armed, the aiming raycast renders a live canvas preview before firing.

| Power-Up | Micro-Badge | Armed Live Canvas Preview | Effect on Fire |
| --- | --- | --- | --- |
| **Solar Detonator** | `BLAST` | Turret orb morphs to glowing solar sphere; raycast impact draws translucent `128 px` (`~3` orb widths) blast circle highlighting all orbs & shells inside | Destroys all orbs and armored shells inside `128 px` radius on orb/bumper-bank impact (creates gaps for rollback chains!). |
| **Stasis Pulse** | `FREEZE 5s` | Radial frost-teal wave ring pulses outward around turret with faint `5.0s` arc gauge | Freezes forward chain drive (`v_track = 0`) for `5.0 s`; turret firing, bank-shots, and magnetic rollbacks remain active! Visual frost sheen edges track. |
| **Tide Rewind** | `REWIND` | Animated emerald-aqua chevron arrows pulse backward along the entire spline toward Spawn Gate | Smoothly pushes entire chain backward `300 px` (`~6.8` orb widths) over `0.8 s` (clamped at `s ≥ 0`) with rushing water-chime SFX. |
| **Prism Core** | `WILD ORB` | Turret orb morphs into iridescent Prism Core; raycast impact highlights matching neighbor run(s) in multi-color glow | Wildcard orb matching longest adjacent unarmored color run (or bridging both sides / popping neighbors if mixed). Bank-shot capable! |

---

## 4. Controls, Input Parity & Accessibility

### 4.1 Complete Control Map

| Action | Touch (Mobile WebView) | Mouse (Desktop) | Keyboard (Desktop) |
| --- | --- | --- | --- |
| **Aim** | Drag anywhere in arena (cancel zone: `dist < 36 px` over turret center) | Continuous pointer hover | `ArrowLeft`/`ArrowRight` or `A`/`D` (rotate smoothly `2.6 rad/s`, accel `4.2 rad/s`); `ArrowUp`/`ArrowDown` or `W`/`S` bias aim vertically / navigate menus |
| **Precision Slow Aim** | Drag farther from turret for fine angular resolution | Move cursor farther from turret | Hold `Shift` (`1.1 rad/s` fine rotation) |
| **Fire Shot / Cast Armed Power-Up** | Release drag outside cancel zone, **OR** quick tap (`drag < 12 px`) outside HUD/turret/sockets | Left-Click in arena | **`Enter`** (primary confirm/fire) |
| **Swap Current / Next Orb** | Tap turret center hub (`dist ≤ 44 px`) or swap tail-node | Right-Click (canvas `contextmenu` suppressed), Scroll Wheel, or click turret hub | **`Space`** |
| **Toggle Socket 1 (Left)** | Tap left bronze socket | Click left bronze socket | **`1`** (or `Q`) |
| **Toggle Socket 2 (Right)** | Tap right bronze socket | Click right bronze socket | **`2`** (or `E`) |
| **Pause / Resume / Close Modal** | Tap Pause icon button | Click Pause icon button | **`Esc`** (closes topmost modal or toggles Pause!) |

- **Modal Focus & Keyboard Flow:** Every modal/menu supports `Arrow`/`WASD` focus movement, `Enter` activation, and **`Esc`** close/back. Visible crisp bronze focus ring renders exclusively during keyboard navigation.
- **Touch Target Minimum:** All interactive buttons & bronze sockets maintain `≥ 48 × 48 px` CSS hitboxes across all supported resolutions.
- **Haptics:** Optional subtle `navigator.vibrate?.()` pulses (`12 ms` bumper ricochet, `20 ms` match-3, `35 ms` Solar blast/Vortex breach), controlled by an explicit **Haptics** toggle in Settings (no-op safely on desktop/unsupported WebViews).

---

## 5. Screen / State Flow & YouTube Playables Lifecycle

### 5.1 Screen & State Diagram
```mermaid
stateDiagram-v2
    [*] --> BOOT
    BOOT --> LOADING: Mount canvas, draw Frame 0, call firstFrameReady()
    LOADING --> MENU: loadData() + assets ready -> call gameReady()

    MENU --> STAGE_SELECT: Stages btn
    MENU --> ENDLESS_PICKER: Endless btn (unlocked after Stage 3)
    MENU --> SETTINGS: Gear btn
    MENU --> PLAYING: Play btn (loads highest unlocked incomplete stage)

    STAGE_SELECT --> MENU: Esc / Back
    STAGE_SELECT --> PLAYING: Select unlocked stage

    ENDLESS_PICKER --> MENU: Esc / Back
    ENDLESS_PICKER --> PLAYING: Select biome arena & Start

    SETTINGS --> MENU: Esc / Close (from Menu)
    SETTINGS --> PAUSE: Esc / Close (from Pause)

    PLAYING --> PAUSE: Esc / Pause btn / ytgame.onPause()
    PAUSE --> PLAYING: Esc / Resume btn / ytgame.onResume() (if system-only pause)
    PAUSE --> SETTINGS: Gear btn
    PAUSE --> PLAYING: Restart Stage
    PAUSE --> STAGE_SELECT: Stages btn
    PAUSE --> MENU: Menu btn

    PLAYING --> STAGE_CLEAR: Chain cleared (Stages 1-23)
    PLAYING --> CAMPAIGN_COMPLETE: Chain cleared (Stage 24!)
    PLAYING --> GAME_OVER: Vortex Breach (Stage or Endless)

    STAGE_CLEAR --> PLAYING: Next Stage / Replay (Enter)
    STAGE_CLEAR --> STAGE_SELECT: Stages / Esc
    STAGE_CLEAR --> MENU: Menu

    CAMPAIGN_COMPLETE --> ENDLESS_PICKER: Endless Mode
    CAMPAIGN_COMPLETE --> STAGE_SELECT: Stage Select / Esc
    CAMPAIGN_COMPLETE --> PLAYING: Replay Stage 24

    GAME_OVER --> PLAYING: Retry (Enter)
    GAME_OVER --> STAGE_SELECT: Stages (Stage mode) / Esc
    GAME_OVER --> MENU: Menu
```

### 5.2 Exact YouTube Playables SDK Triggers
1. **`<script src="https://www.youtube.com/game_api/v1"></script>`** placed synchronously in `<head>` prior to all bundled JS.
2. **`firstFrameReady()`**
   - Called **exactly once** right after the initial `requestAnimationFrame` draws Frame 0 onto the `<canvas>`: stylized mossy emerald sanctuary backdrop, carved gold **CANOPY RICOCHET** crest, and minimal bronze loading bar. Target: `< 300 ms` from document load (never a blank/spinner frame).
3. **`loadData()` & System Listeners (During `LOADING`)**
   - Immediately call `await ytgame.game.loadData()`. Set internal guard `saveInitialized = true` **only** once `loadData()` resolves (empty string `""` = clean default `SaveDataV1`; if `loadData()` throws/rejects, keep `saveInitialized = false` to prevent overwriting existing cloud data with blanks, retry once silently, and proceed playable).
   - Read `ytgame.system.isAudioEnabled()` and subscribe to `ytgame.system.onAudioEnabledChange(enabled)`.
   - Subscribe to `ytgame.system.onPause(() => enterPause('system'))` and `ytgame.system.onResume(() => exitSystemPause())`.
   - **Strictly NO Page Visibility API (`visibilitychange`, `blur`/`focus` mute hacks)** — YouTube Playables governs lifecycle solely via `onPause`/`onResume`!
   - Maintain a `pauseFlags = { user: false, system: false }`. While either flag is `true`: stop `rAF` simulation stepping, stop all timers (power-up countdowns, freeze duration, intro rush), suspend `AudioContext`, halt active particle animations, and immediately flush cloud save if dirty. On `onResume()`, clear `pauseFlags.system`; resume loop only if `pauseFlags.user` is also `false`.
4. **`gameReady()`**
   - Called **exactly once** after: (a) `loadData()` finished/fallback resolved, (b) all sprite/asset canvases & audio engine initialized, (c) `MENU` screen rendered its first interactive frame, AND (d) click/touch/keyboard input handlers are attached and responding immediately.

### 5.3 Completion State (Stage 24 Cleared)
When Stage 24 is beaten, display the **Sanctuary Mastered** prestige screen:
- Carved gilded lotus crest + clear badge: **`24 / 24 STAGES CLEARED`**
- Displays total stars **`X / 72`**, **`Best Total Score`**, and unlocked status of **Endless Score-Attack**
- Primary CTA: **`ENDLESS MODE`** | Secondary: **`STAGE SELECT`**, **`REPLAY STAGE 24`**
- Re-sets cleanly on `Esc` → Stage Select.

### 5.4 Forbidden UI & Compliance Checklist
- **NO** overall in-game Mute/Sound button (strictly defer to YouTube's native mute control).
  - Settings modal provides only granular **Music (`ON/OFF`)**, **SFX (`ON/OFF`)**, **Haptics (`ON/OFF`)**, and **Glyph Contrast (`STD/HIGH`)**. When `ytgame.system.isAudioEnabled() === false`, both Music and SFX emit **zero** audio regardless of local toggle values.
- **NO** share buttons, **NO** external URLs/links, **NO** ads/IAP/store buttons, **NO** extra privacy/terms/cookie popups, **NO** UI resembling YouTube native buttons/overlays.
- **NO** `localStorage`, `sessionStorage`, `IndexedDB`, or cookies in production.

---

## 6. Responsive Cross-Device Layout Spec (`9:16`, `1:1`, `16:9`)

### 6.1 Viewport Scaling & State Preservation
- Root `<canvas>` matches `window.innerWidth × window.innerHeight` × `min(window.devicePixelRatio || 1, 2)`.
- **Full-Bleed Zero-Pillarbox Rule:** Biome background (layered distant stone cliffs, fern canopy border vignettes, golden/moonlit rays, ambient mist/fireflies) fills `100%` of the viewport edge-to-edge on every aspect ratio.
- **Core Logical Arena (`720 × 960`) Transform:**
  - `safeTop = max(envSafeTop, isPortrait ? 64 : 52)` CSS px (keeps all clickable UI clear of YouTube Playables' native top-left Back/Title and top-right Mute/Overflow overlays!).
  - `safeBottom = max(envSafeBottom, 16)` CSS px.
  - `scale = min((vw - sidePadding) / 720, (vh - safeTop - safeBottom - hudTop) / 960)`.
  - Screen-to-arena inverse pointer mapping updates live inside `ResizeObserver`.
- **Resize Invariant:** Resizing the window or rotating portrait ↔ landscape **only** updates canvas pixel size, transform matrix, and HUD anchor coordinates. Zero reset of chain orbs, projectiles, timers, sockets, charge ring, or modal state.

### 6.2 Layout Blueprints

```text
=== PORTRAIT 9:16 (e.g. 390 x 844 CSS) ===       === SQUARE 1:1 (e.g. 720 x 720 CSS) ===
+----------------------------------------+       +--------------------------------------+
|  [YT Chrome Reserved: top 64px]        |       | [YT Chrome Reserved: top 52px]       |
+----------------------------------------+       +--------------------------------------+
| [II]   STAGE 12  [====>  ]  14,250     |       |  [II]  STAGE 12  [====> ]   14,250   |
+----------------------------------------+       +-------+----------------------+-------+
|                                        |       |       |                      |       |
|         720 x 960 Logical Arena        |       | Fern  |   720 x 960 Arena    | Fern  |
|       (scaled full width, centered)    |       | Canopy|  (scaled to fit vh)  | Canopy|
|         Turret + 2 Bronze Sockets      |       | Flank |  Turret + 2 Sockets  | Flank |
|                                        |       |       |                      |       |
+----------------------------------------+       +-------+----------------------+-------+
|       Ambient Fern Canopy Margin       |       |       [Bottom Safe: 16px]            |
+----------------------------------------+       +--------------------------------------+

=== LANDSCAPE 16:9 (e.g. 1280 x 720 CSS) ===
+------------------------------------------------------------------------------+
|                        [YT Chrome Reserved: top 52px]                        |
+-------------------+--------------------------------------+-------------------+
|  Biome Wing Left  |                                      |  Biome Wing Right |
|                   |                                      |                   |
|  [STAGE 12]       |         720 x 960 Logical Arena      |  SCORE            |
|  AMBER CASCADE    |      (scaled to vh - 68px, centered) |   14,250          |
|                   |                                      |                   |
|  ORBS LEFT        |   Turret + Lotus Ring + 2 Sockets    |  COMBO: x3        |
|  [========>   ]   |                                      |                   |
|  BEST: 19,400     |                                      |  [ II PAUSE ]     |
+-------------------+--------------------------------------+-------------------+
```

- **Pause Button Placement:** Strictly placed at least `safeTop` down from the top edge (`>= 64 px` portrait, `>= 52 px` desktop/square) and clear of the rightmost `130 px` on narrow screens when sharing the top edge with YouTube's native mute/menu icons.
- **Mobile Viewport Note:** On compact `360 × 640` portrait, the HUD strip condenses height to `44 px` CSS using tabular lining numerals so the `720 × 960` arena still renders clearly at `~0.5×` CSS scale (`44 px` orbs ≈ `22 px` CSS; touch raycast forgiveness handles fingers effortlessly).

---

## 7. Complete 24-Stage Spline & Difficulty Table + Endless Mode

Every stage stays inside `x ∈ [56, 664], y ∈ [140, 850]` with turn radius `≥ 54 px`. All `L` lengths are approximate uniform arc lengths computed after spline sampling.

- **Palette sizes:** Stage `1` = `3` colors (Ruby, Citrine, Jade); Stages `2–8` = `4` colors (+Sapphire); Stages `9–24` = `5` colors (+Moonstone).
- **2★ / 3★ Targets** reflect achievable play with bronze ricochet bank-shots and moderate chains.

| # | Stage Name | Biome | Spline Archetype & Control Guide (`720×960`) | Turret `(tx,ty)` | `L` (px) | Bumpers | Colors | Armor % | Orbs (Init) | `v_base` (px/s) | `2★ / 3★` | New Mechanic / Hook |
| - | --- | --- | --- | --- | --- | :-: | :-: | :-: | --- | :-: | --- | --- |
| 1 | **Sunlit Arch** | Emerald | Wide sweeping C-arc `(90,200)→(620,220)→(610,720)→(140,730)→(160,340)` | `(360,525)` | `1820` | `2` | `3` | `0%` | `32 (14)` | `28` | `4,500 / 7,500` | Ricochet preview + early `BLAST` orb |
| 2 | **Mossy S-Bend** | Emerald | Smooth S-ribbon top-left → mid-right → bottom-left → mid-lower sink | `(360,515)` | `1960` | `2` | `4` | `0%` | `38 (15)` | `30` | `5,800 / 9,500` | **Sapphire** (4th color) + `REWIND` |
| 3 | **Fern Courtyard** | Emerald | Rounded outer rectangle wrapping 3.5 sides clockwise into inner right pocket | `(360,520)` | `2080` | `2` | `4` | `0%` | `42 (16)` | `32` | `6,800 / 11,000` | `FREEZE 5s` — **Unlocks Endless Mode!** |
| 4 | **Twin Pillars** | Emerald | Inverted U-wave with wide central saddle framed by 2 stone bumper pillars | `(360,620)` | `2040` | `3` | `4` | `0%` | `46 (16)` | `33` | `7,600 / 12,400` | 3-bumper cross-arena angles |
| 5 | **Emerald Spiral** | Emerald | Classic forgiving `1.75`-turn oval spiral entering top-left, sink upper-center | `(360,515)` | `2240` | `2` | `4` | `0%` | `50 (18)` | `34` | `8,500 / 13,800` | Full wrap + Sun-Lotus Prism Core pacing |
| 6 | **Lotus Cradle** | Emerald | Symmetric chalice wrapping high around turret, curling inward at base | `(360,495)` | `2150` | `3` | `4` | `0%` | `52 (18)` | `36` | `9,200 / 15,000` | Apex bank-shots over turret arch |
| 7 | **Canopy Serpentine** | Emerald | 4-row horizontal zig-zag cascade (`116 px` gap spacing) top → bottom-center | `(360,745)` | `2320` | `3` | `4` | `0%` | `56 (18)` | `37` | `10,000 / 16,200` | Long diagonal bank lanes behind bends |
| 8 | **Sanctuary Gate** | Emerald | Outer elliptical ring descending into inner sweeping figure-C exit | `(360,520)` | `2420` | `3` | `4` | `0%` | `60 (20)` | `39` | `11,000 / 18,000` | Biome 1 capstone pace check |
| 9 | **Amber Spillway** | Amber | Diagonal waterfall ribbon sweeping right-to-left across sunlit sandstone | `(360,525)` | `2260` | `3` | `5` | `0%` | `56 (18)` | `36` | `11,200 / 18,200` | Introduces **Moonstone** (5th color) |
| 10 | **Sun-Dial Loop** | Amber | Offset golden outer circle narrowing into tighter southern crescent sink | `(340,535)` | `2340` | `4` | `5` | `0%` | `58 (18)` | `38` | `12,000 / 19,500` | 4-bumper perimeter deflection ring |
| 11 | **Obsidian Basin** | Amber | Broad U-cradle dipping under two overhead angled bronze mirrors | `(360,445)` | `2280` | `3` | `5` | `8%` | `58 (18)` | `37` | `12,600 / 20,500` | Introduces **Armored Obsidian Shells** |
| 12 | **Terrace Switchback** | Amber | Stepped cliff terraces wrapping right & bottom toward upper-left vortex | `(220,520)` | `2460` | `4` | `5` | `10%` | `62 (20)` | `39` | `13,600 / 22,000` | Asymmetric left turret placement |
| 13 | **Golden Braid** | Amber | Rounded vertical pinched hourglass loop (strictly non-crossing) | `(360,520)` | `2420` | `4` | `5` | `12%` | `64 (20)` | `40` | `14,400 / 23,200` | Cross-waist armor cracking chains |
| 14 | **Cascade Prism** | Amber | Chamfered diamond perimeter ringed by 4 angled flat mirrors | `(360,530)` | `2520` | `4` | `5` | `12%` | `66 (20)` | `41` | `15,200 / 24,600` | Built for `2.5×` double-bank combos |
| 15 | **Canyon Drift** | Amber | Dual-tier waterfall bend wrapping lower half then climbing to top-right | `(360,610)` | `2560` | `3` | `5` | `14%` | `68 (22)` | `42` | `16,000 / 26,000` | Deep rollback opportunities |
| 16 | **Amber Spire** | Amber | Tight `2.0`-turn rounded amber spiral into sunken upper-center sink | `(360,525)` | `2680` | `4` | `5` | `16%` | `72 (22)` | `43` | `17,200 / 27,800` | Biome 2 capstone mastery test |
| 17 | **Silver Fern** | Moonlit | Graceful sweeping crescent-wave winding around firefly stone glade | `(360,495)` | `2540` | `3` | `5` | `14%` | `70 (22)` | `44` | `17,500 / 28,200` | Moonlit biome speed step-up |
| 18 | **Twin Lanterns** | Moonlit | Tall rounded M-arch framing two interior bronze lantern-bumpers | `(360,665)` | `2620` | `4` | `5` | `16%` | `72 (22)` | `45` | `18,400 / 29,600` | Blind-pocket ricochets behind arches |
| 19 | **Nightfall Coil** | Moonlit | Counter-clockwise `2.25`-turn rounded rectangular temple coil | `(360,525)` | `2720` | `4` | `5` | `16%` | `74 (22)` | `46` | `19,200 / 31,000` | High corner precision + `REWIND` timing |
| 20 | **Echo Chamber** | Moonlit | High-angle pentagonal sanctuary with 5 perimeter bronze bumpers | `(360,525)` | `2640` | `5` | `5` | `18%` | `76 (22)` | `47` | `20,000 / 32,400` | Peak double-bank ricochet showcase |
| 21 | **Tidepool Knot** | Moonlit | 3-petal non-crossing clover lobes converging toward bottom-center sink | `(360,535)` | `2760` | `4` | `5` | `18%` | `78 (24)` | `48` | `21,000 / 34,000` | Multi-lobe sniping & shell clusters |
| 22 | **Vigil Terrace** | Moonlit | Asymmetric diagonal ramparts sweeping from right-mounted turret | `(500,520)` | `2700` | `5` | `5` | `20%` | `80 (24)` | `49` | `22,000 / 35,600` | Asymmetric right turret test |
| 23 | **Moonstone Halo** | Moonlit | Concentric offset double ring bridged across lower-left gate | `(360,520)` | `2800` | `4` | `5` | `20%` | `84 (24)` | `50` | `23,200 / 37,500` | Heavy armor-cracking endurance test |
| 24 | **Sanctuary Crown** | Moonlit | Grand Finale: Sculpted crown arch leading into `2.0`-turn royal spiral | `(360,530)` | `2860` | `5` | `5` | `22%` | `90 (26)` | `52` | `25,000 / 40,000` | Finale → **Sanctuary Mastered (`24/24`)** |

### 7.1 Endless Score-Attack Mode (Unlocks After Stage 3)
Uses **3 curated signature arenas** cycling smoothly after each wave (or locked to player's pick at start):
- *Emerald Ring* (Biome 1 — Stage 5 spline + 3 bumpers)
- *Amber Switchback* (Biome 2 — Stage 14 diamond spline + 4 bumpers)
- *Moonlit Helix* (Biome 3 — Stage 20 pentagonal spline + 5 bumpers)

For wave `w = 1, 2, 3, ...`:
```ts
colors(w)          = w < 2 ? 4 : 5;
waveOrbs(w)        = Math.min(120, 40 + 8 * (w - 1));
baseSpeed(w)       = Math.min(82, 34 + 3.2 * (w - 1));      // px/s
armorRatio(w)      = w < 3 ? 0 : Math.min(0.24, 0.06 + 0.025 * (w - 3));
powerUpInterval(w) = Math.max(14, 22 - 0.8 * (w - 1));      // seconds
waveClearBonus(w)  = 500 * w;
```
Between waves: `1.8 s` glowing breather transition; **keeps** score, combo record, and unused socketed power-ups, and awards `+25` Charge Ring energy.

---

## 8. Cloud Save Schema (`SaveDataV1`) & `sendScore` Architecture

### 8.1 TypeScript Schema (`< 1.5 KiB` Serialized JSON)
Well below YouTube Playables' `500 KiB` recommended budget (`3 MiB` hard limit; `64 KiB` exit flush limit).

```ts
export interface SaveDataV1 {
  /** Schema version integer for forward migrations. */
  v: 1;
  /** Highest stage number unlocked (1..24). Starts at 1. */
  u: number;
  /** 24-element array of integer best scores for Stages 1..24 (index 0 = Stage 1). */
  sb: number[];
  /** 24-element array of stars earned (0..3) for Stages 1..24. */
  st: number[];
  /** Best single-run Endless Score-Attack integer score (0 if unplayed). */
  eb: number;
  /** Highest Endless wave reached (0 if unplayed). */
  ew: number;
  /** True once Stage 24 has been cleared at least once. */
  cc: boolean;
  /**
   * Bitmask of seen power-up micro-badges (prevents re-showing 2-word toast):
   * 1 = BLAST, 2 = FREEZE 5s, 4 = REWIND, 8 = WILD ORB
   */
  sp: number;
  /** Granular preferences (NO overall mute toggle — YT native handles master mute). */
  cfg: {
    music: boolean;        // default true
    sfx: boolean;          // default true
    haptics: boolean;      // default true (no-op if unsupported)
    highContrast: boolean; // default false (glyphs always visible; true thickens strokes)
  };
  /** Lifetime stats for completion badge flavor. */
  stats: {
    banks: number;         // total bank-shot matches
    maxChain: number;      // highest rollback cascade achieved
  };
}

export function createDefaultSave(): SaveDataV1 {
  return {
    v: 1,
    u: 1,
    sb: new Array(24).fill(0),
    st: new Array(24).fill(0),
    eb: 0,
    ew: 0,
    cc: false,
    sp: 0,
    cfg: { music: true, sfx: true, haptics: true, highContrast: false },
    stats: { banks: 0, maxChain: 0 },
  };
}
```

### 8.2 Validation, Save Safety & Single-Dimension `sendScore`
- **Corruption Safety:** On `loadData()`, wrap `JSON.parse` in `try/catch`; clamp `v === 1`, verify array lengths `=== 24`, sanitize every numeric entry via `Math.max(0, Math.floor(Number(x) || 0))`, clamp `st[i] ∈ [0, 3]`, `u ∈ [1, 24]`.
- **Single-Dimension Leaderboard Score (`bestTotalScore`):**
  ```ts
  export function computeBestTotalScore(s: SaveDataV1): number {
    const campaignSum = s.sb.reduce((acc, v) => acc + (Number.isFinite(v) ? Math.floor(v) : 0), 0);
    return Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, campaignSum + Math.floor(s.eb || 0)));
  }
  ```
  - **Why `bestTotalScore`?** Immediately rewards players from **Stage 1** upward in their very first session (matching the exact sum stored in `SaveDataV1`), rewards mastery replays only when beating a personal best, and grants Endless players an unlimited ceiling!
  - **Exact `sendScore` Rule:** Call `ytgame.engagement.sendScore({ value: total })` **only** when `total > lastSentBestScore`, specifically on: Stage Clear, Stage 24 Campaign Complete, and Endless Run End. Never call per orb or per frame.
- **Save Cadence:** Save strictly after `saveInitialized === true` (i.e., after `loadData()` resolved):
  - Immediately on Stage Clear, Campaign Complete, and Game Over (if dirty).
  - Debounced `500 ms` on Settings toggle change.
  - Immediate flush inside `ytgame.system.onPause()` if dirty (`payload ≈ 300–700 bytes`, `≪ 64 KiB`).
- **Storage Ban:** Zero calls to `localStorage`, `sessionStorage`, `IndexedDB`, or `document.cookie` anywhere in production code.

---

## 9. Asset, Rendering & Audio Checklist (`< 3 MiB` Total Bundle)

**Strictly 2D — zero 3D assets, zero external CDN requests, zero remote fonts.**  
All asset filenames strictly match lowercase alphanumeric `[a-z0-9_.-]+`.  
*(Strategy: Offscreen procedural canvas atlas baking at boot + compact pure-code Web Audio synthesis yields crisp `2×` Retina quality with `< 450 KiB` total bundle size — nearly `7×` smaller than the `3 MiB` initial cap and `< 512 KiB` per file!)*

### 9.1 Code & Static File Inventory

| Asset / File | Type | Method | Target Size | Notes |
| --- | --- | --- | :-: | --- |
| `index.html` | HTML | Static shell | `< 4 KiB` | Synchronous `game_api/v1` script in `<head>` |
| `styles.css` | CSS | Full-bleed responsive | `< 8 KiB` | Safe-area insets, tabular numerals, zero scroll |
| `game.js` (bundled) | JS/TS | Vite/esbuild minified | `~110–180 KiB` | Engine, splines, 24 stages, UI, YT SDK adapter |
| `atlas_orbs.png` *(optional baked at build or runtime)* | 2D Sprite | Procedural offscreen canvas (`512×512`) | `0–85 KiB` | 5 gem orbs, glyphs, high-contrast layer, Prism Core, Obsidian Shell, 4 power-up icons |
| `biome_bg_emerald.webp` *(optional; else layered procedural canvas)* | 2D BG | Procedural layered canvas or WebP | `0–160 KiB` | `< 512 KiB` cap; mossy slate cliffs + fern silhouettes |
| `biome_bg_amber.webp` *(optional)* | 2D BG | Procedural layered canvas or WebP | `0–160 KiB` | Waterfall mist cliffs + sandstone |
| `biome_bg_moonlit.webp` *(optional)* | 2D BG | Procedural layered canvas or WebP | `0–160 KiB` | Cool emerald-teal twilight canopy |
| `title_font.woff2` *(optional)* | Font | Self-hosted subset (`A-Z0-9 :/-`) or system serif stack | `0–35 KiB` | Zero remote Google Fonts calls! |
| **Total Initial Bundle** | — | — | **`~160–650 KiB`** | Comfortably `< 3 MiB` (`< 512 KiB` max per file) |

### 9.2 Procedural Web Audio Sound Bank (`0 KiB` Asset Payload)
Synthesized via `AudioContext` (unlocked on first user gesture; cleanly suspended on `onPause()` and muted when `!ytgame.system.isAudioEnabled()`):

| Cue ID | Trigger | Synthesis Design |
| --- | --- | --- |
| `sfx_fire` | Shot fired | Soft hollow bamboo-thump + brief filtered air transient (`90 ms`) |
| `sfx_swap` | Orb swapped | Crisp dual-wood click (`420 Hz → 540 Hz`, `45 ms`) |
| `sfx_ricochet_1` / `_2` | Bumper bounce 1 / 2 | Warm brass tuning-fork bell (`D5 = 587 Hz` / `A5 = 880 Hz`) with shimmering overtone |
| `sfx_insert` | Orb attaches without match | Tactile muted stone-clack (`220 Hz` triangle + short noise) |
| `sfx_match_c1..c5` | Match-3 pop (scales with `chainLevel`) | Harmonic pentatonic marimba chord ascending (`D4 → F4 → G4 → A4 → C5 → D5`) + subtle glass chime |
| `sfx_armor_crack` | Obsidian shell shattered | Bandpassed noise crunch + sharp slate tap (`110 ms`) |
| `sfx_rollback_snap` | Magnetic gap docks | Resonant double-chime snap (`60 ms`) |
| `sfx_charge_full` | Sun-Lotus hits `100` | Warm antique-bronze gong bloom + rising arpeggio (`500 ms`) |
| `sfx_power_blast` | Solar Detonator boom | Deep warm sub-punch + glowing shimmer tail (`320 ms`) |
| `sfx_power_freeze` | Stasis Pulse cast | Filtered crystalline wind-chime wash (`400 ms`) |
| `sfx_power_rewind` | Tide Rewind cast | Rapid ascending water-marimba reverse ripple (`650 ms`) |
| `sfx_tick_warn` | Track power-up final `3s` / Vortex `≥ 90%` | Gentle muted bronze metronome tick (`30 ms`) |
| `sfx_stage_clear` | Win celebration | Lush sunlit emerald major-9th arpeggio (`1.1 s`) |
| `sfx_fail_vortex` | Loss spiral breach | Soft descending stone-resonator glide (`0.9 s`) |
| `bgm_emerald` / `amber` / `moonlit` | Looping biome ambience | Gentle procedural ambient drone + sparse soft pentatonic wooden chimes (`Music` toggle) |

---

## 10. Post-Launch Roadmap (`v1.1` Deferred)
- **Dual-Track & Bronze Diverter Switch:** Rotating stone/bronze switch toggling incoming chain flow across two intertwined spline branches (held out of `v1.0` to guarantee deterministic collision clarity and clean first-try YouTube certification).
- **Alternate Carved Turret Rings:** Cosmetic bronze/jade/silver rings unlocked purely via mastery milestones (`48★`, `72★`, Endless Wave `10`).
- **Offline Daily Sanctuary Seed:** Deterministic daily Endless arena seed derived purely from local UTC date (zero network calls).

---

## 11. Build Verification & Certification Gate Checklist
- [ ] `<script src="https://www.youtube.com/game_api/v1"></script>` loads synchronously before game code.
- [ ] `firstFrameReady()` fires once on painted loading Frame 0; `gameReady()` fires once when menu buttons are clickable.
- [ ] `await loadData()` finishes before any `saveData()` call; zero `localStorage`/`IndexedDB`/cookies used.
- [ ] `sendScore({ value: bestTotalScore })` sends exact integer matching `SaveDataV1` total.
- [ ] Zero overall mute button; audio honors `isAudioEnabled` / `onAudioEnabledChange`; Music/SFX toggles produce silence if YT muted.
- [ ] `onPause()` / `onResume()` strictly halt/resume loop, timers, audio, and save on pause (zero `visibilitychange` listeners).
- [ ] Resize across `9:16`, `1:1`, `16:9` keeps zero pillarboxes, zero clipped UI, zero state loss.
- [ ] Touch (tap + drag/release), Mouse (hover + click + right-click), and Keyboard (`WASD`/`Arrows`, `Space` swap, `Enter` fire, `1`/`2` sockets, `Esc` closes every modal) all verified.
- [ ] All 24 stages + Endless Mode + Stage 24 **Sanctuary Mastered** completion screen verified end-to-end.
- [ ] Zero external URLs, ads, sharing buttons, extra privacy popups, copyrighted motifs, or filenames outside `[a-z0-9_.-]`.
- [ ] Total initial bundle `< 3 MiB` and every single file `< 512 KiB`.
