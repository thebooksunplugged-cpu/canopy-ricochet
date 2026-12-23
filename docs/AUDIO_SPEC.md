# Canopy Ricochet — Procedural Web Audio Specification

**Theme:** *Sunlit Canopy Sanctuary* (warm rosewood marimba, carved stone chimes, antique bronze bells, ceramic orbs, gentle canopy breeze)  
**Delivery Format:** 100% procedural **Web Audio API** synthesis — **0 external audio files, 0 KiB asset payload, 0 licensing risk**  
**Browser Targets:** Chrome, Safari (iOS WebView), Android WebView, Firefox, Edge  
**GDD Alignment:** Synced with [`docs/GDD.md`](GDD.md) §3, §5.2, §5.4, §8.1, §9.2

---

## 1. Architecture & Signal Graph

```text
[SFX Voices (capped at 16)] ──► sfxBus (GainNode) ─────────┐
                                                            ├──► softLimiter (DynamicsCompressorNode) ──► masterGain (GainNode) ──► ctx.destination
[Ambient Drone + Breeze + Wind Chimes] ──► musicBus (Gain) ─┘
```

### Bus Levels & Dynamics Protection
| Node | Setting | Notes |
| --- | --- | --- |
| `sfxBus.gain` | `0.85` (or `0.0001` when `!settings.sfx`) | Short `25 ms` smooth ramp on toggle |
| `musicBus.gain` | `0.32` (or `0.0001` when `!settings.music`) | Sits comfortably beneath gameplay SFX; gentle `180 ms` duck to `0.20` during `sfx_stage_clear` / `sfx_fail_vortex` |
| `softLimiter` | `threshold: -8 dB`, `knee: 12 dB`, `ratio: 6`, `attack: 0.003 s`, `release: 0.14 s` | Prevents clipping on mobile speakers during multi-orb `BLAST` + cascade bursts |
| `masterGain.gain` | `1.0` when `ytAudioEnabled && !paused`, else `0` | Hard authority gate; ramped down in `20 ms` before `ctx.suspend()` |

### Shared Pre-Baked Noise Buffers (Created Once on First Unlock)
- `whiteNoiseBuffer`: `1.5 s`, mono, `ctx.sampleRate`, uniform `[-1, 1]` (~264 KiB RAM at 44.1 kHz). Reused for stone clacks, shell shatters, air transients, and shimmer tails.
- `breezeNoiseBuffer`: `4.0 s`, mono, loopable brown/pink-filtered noise generated via Paul Kellet's 3-pole approximation normalized to `0.5` peak with a `250 ms` circular crossfade at seam points so looping is click-free.

---

## 2. YouTube Playables Compliance & WebView Unlock

1. **Zero Overall Mute Button:** Defer master mute solely to YouTube's native mute icon. Settings expose only granular **Music (`ON/OFF`)** and **SFX (`ON/OFF`)** toggles (persisted in `SaveDataV1`).
2. **Authoritative Audio Gate:**
   - Gate formula:
     - `canPlaySfx = unlocked && !paused && ytAudioEnabled && settings.sfx`
     - `canPlayMusic = unlocked && !paused && ytAudioEnabled && settings.music`
   - Initialize `ytAudioEnabled` from `ytgame.system.isAudioEnabled()` (fallback `true` only outside YouTube harness), and subscribe to `ytgame.system.onAudioEnabledChange((enabled) => ...)`.
   - When `ytAudioEnabled === false`: short-circuit every `playSfx()` call (zero oscillators allocated), cancel ambient chime timers, and ramp `masterGain` to `0.0001` in `15 ms` regardless of local toggle states.
3. **Lifecycle Binding (NO Visibility API):**
   - Strictly **NO** `visibilitychange`, `blur`, or `focus` audio listeners.
   - Bind strictly to YouTube Playables callbacks:
     - `onPause()`: set `paused = true`, clear ambient scheduler timer, ramp `masterGain` down (`20 ms`), call `ctx.suspend?.()`.
     - `onResume()`: set `paused = false`, call `ctx.resume?.()` only if already unlocked by user gesture, ramp `masterGain` back if `ytAudioEnabled`, restart ambient scheduler only if `canPlayMusic`.
4. **Deferred Creation & iOS/Android WebView Unlock:**
   - Before `ytgame.game.gameReady()`, construct only a lightweight JS controller object (`< 0.5 ms`, **no** `AudioContext` created yet).
   - Instantiate `const AudioCtx = window.AudioContext || window.webkitAudioContext` strictly inside the **first trusted user gesture** (`pointerdown`, `touchstart`, or `keydown`).
   - Run iOS Safari unlock primer once: play a `1`-sample silent `AudioBuffer` connected to `ctx.destination` and invoke `ctx.resume()` whenever `ctx.state === 'suspended' || ctx.state === 'interrupted'`.
   - On subsequent user gestures, if `ctx.state === 'interrupted'` (e.g., iOS incoming call or route change), re-call `ctx.resume()`.
5. **Web Audio Safety & Memory Hygiene:**
   - **Never** call `exponentialRampToValueAtTime(0, ...)`; clamp floor values to `>= 0.0001` before stopping nodes or linearly ramping to `0`.
   - **Always** clamp timestamps via `const t0 = Math.max(ctx.currentTime, startTime)`.
   - **Hard cleanup:** Stop every finite `AudioScheduledSourceNode` at `tEnd + 0.02` and call `.disconnect()` inside its `onended` handler to prevent node leaks across long Endless Mode runs.
   - **Voice cap & culling:** Track active SFX voice count (`max = 16`). If saturated, drop lowest-priority transient voices (e.g., `sfx_charge_tick`, `sfx_ui_tap`, repeated `sfx_insert`) before interrupting chimes, power-ups, or victory cues.
   - **Pitch micro-variation:** Apply subtle random detune (`±6–12 cents` where noted) so rapid repetitive sounds feel organic and wooden rather than robotic.

---

## 3. Musical Palette & Harmonic Center

To unify the **Sunlit Canopy Sanctuary** aesthetic with zero dissonance across combos, powers, and ambient biomes:

- **Primary Scale (Combo Marimba & Sparse Wind Chimes):** **D minor pentatonic** (`D`, `F`, `G`, `A`, `C`) — warm, resonant, wooden, sanctuary-like, and completely free of leading-tone tension against an open-fifth `D + A` drone.
  - `C1 (x1)`: `D4` (`293.66 Hz`)
  - `C2 (x2)`: `F4` (`349.23 Hz`)
  - `C3 (x3)`: `G4` (`392.00 Hz`)
  - `C4 (x4)`: `A4` (`440.00 Hz`)
  - `C5 (x5)`: `C5` (`523.25 Hz`)
  - `C6 (x6)`: `D5` (`587.33 Hz`)
  - `C7 (x7)`: `F5` (`698.46 Hz`)
  - `C8+ (x8+)`: `A5` (`880.00 Hz`) *(ceiling — shimmer overtone doubles without rising into harsh ultrasonic territory)*
- **Victory Resolution (Picardy Third Sunlit Lift):** **D major 9th** (`D4–F#4–A4–C#5–E5–A5`) for `sfx_stage_clear` — opens the sanctuary into warm daylight.
- **Ricochet Tuning:** Consonantly tuned to `D5` (`587.33 Hz`, bounce 1) and `A5` (`880.00 Hz`, bounce 2) with optional `D6` (`1174.66 Hz`, bounce 3+) sparkle — every bank-shot literally rings in the key of the game.
- **Defeat Cadence:** Gentle descending `A3 → F3 → D3` muted stone resonator triad (`sfx_fail_vortex`) — dignified and calm, inviting instant retry without harsh buzzers.

---

## 4. Complete SFX Synthesis Table

All durations in milliseconds (`ms`), peak gains are linear on `sfxBus` (pre-limiter), cooldowns enforce minimum spacing per cue ID to prevent phasing/clipping.

### 4.1 Core Turret, Ricochet & Orb Physics

| Cue ID | Trigger | Synthesis Recipe | Envelope (A / D / Rel) | Dur | Peak Gain | Cooldown | Priority |
| --- | --- | --- | --- | :-: | :-: | :-: | :-: |
| `sfx_fire` | Orb launched from Sun-Lotus turret | **Body:** `triangle` `190 → 92 Hz` pitch drop (hollow bamboo thump). **Transient:** `whiteNoiseBuffer` through `bandpass` (`950 Hz`, `Q=2.2`). `±8¢` detune | `2 ms / 65 ms / 25 ms` | `90 ms` | `0.26` | `45 ms` | Med |
| `sfx_swap` | Swap active/reserve orb (`Space`/right-click/tap) | Two staggered `triangle` wood-clicks: `420 Hz` (`0 ms`), `540 Hz` (`+22 ms`), subtle `bandpass` click (`1400 Hz`, `Q=3`) | `1 ms / 26 ms / 12 ms` | `60 ms` | `0.18` | `60 ms` | Low |
| `sfx_ricochet_1` | 1st bronze bumper bounce | **Fundamental:** `sine` `587.33 Hz` (`D5`). **Overtone:** `sine` `1174.66 Hz` (`D6`, gain `0.22`) + inharmonic brass ping `1740 Hz` (gain `0.08`, fast `90 ms` decay) | `1 ms / 260 ms / 80 ms` | `340 ms` | `0.30` | `35 ms` | High |
| `sfx_ricochet_2` | 2nd bronze bumper bounce | Same bronze bell recipe pitched up a fifth: `880.00 Hz` (`A5`) + `1760 Hz` (`0.26`) + `2610 Hz` (`0.09`, fast decay). Slight stereo sparkle | `1 ms / 300 ms / 90 ms` | `390 ms` | `0.33` | `35 ms` | High |
| `sfx_ricochet_3` | 3rd+ bonus bounce (safety cap) | Same bronze bell at `1174.66 Hz` (`D6`) + subtle `2349 Hz` (`0.18`), softer decay to avoid ear fatigue | `1 ms / 220 ms / 70 ms` | `290 ms` | `0.24` | `40 ms` | Med |
| `sfx_insert` | Ceramic orb attaches to chain (no match) | **Clack:** `triangle` `245 → 185 Hz` (`±12¢` detune). **Ceramic tick:** `whiteNoiseBuffer` via `bandpass` (`2400 Hz`, `Q=4.5`, `18 ms`) | `1 ms / 42 ms / 18 ms` | `65 ms` | `0.20` | `40 ms` | Low |
| `sfx_ui_tap` | Menu / Stage / Settings button tap | Soft carved rosewood knock: `sine` `340 → 220 Hz` + tiny `bandpass` noise puff (`1100 Hz`, `Q=2.0`, `10 ms`) | `1 ms / 28 ms / 12 ms` | `45 ms` | `0.13` | `50 ms` | Low |

### 4.2 Matches, Cascades, Shells & Rollbacks

| Cue ID | Trigger | Synthesis Recipe | Envelope (A / D / Rel) | Dur | Peak Gain | Cooldown | Priority |
| --- | --- | --- | --- | :-: | :-: | :-: | :-: |
| `sfx_match_c1..c8` | Match-3+ pop (indexed by `clamp(chainLevel, 1, 8)`) | **Wooden Marimba Body:** `sine` fundamental `f0` + `triangle` `f0 * 4` (gain `0.14`, quick `55 ms` mallet transient) where `f0 ∈ [293.66, 349.23, 392.00, 440.00, 523.25, 587.33, 698.46, 880.00] Hz`. **Stone-Chime Halo:** adds `sine` `f0 * 2` (`0.20`) and at `chainLevel ≥ 3` adds a fifth-above sparkle (`f0 * 1.498`, delayed `+28 ms`, gain `0.16`). **Extra Orb Bloom:** for `poppedCount ≥ 4`, soft `+40 ms` harmonic echo `+1` scale step (gain `0.12`). **Bank-Shot Accent:** if `bankMult > 1`, mix subtle `D6` bronze glint (`0.12`) | `2 ms / (220 + 25*c) ms / 80 ms` | `300–520 ms` | `0.28–0.38` | `45 ms` | High |
| `sfx_armor_crack` | Obsidian shell shattered | **Slate Crunch:** `whiteNoiseBuffer` via `bandpass` (`1650 Hz`, `Q=1.6`, sweeping down to `700 Hz` over `90 ms`). **Stone Tap:** `triangle` `310 → 120 Hz` | `1 ms / 95 ms / 30 ms` | `125 ms` | `0.28` | `40 ms` | Med |
| `sfx_rollback_snap` | Magnetic gap snaps shut | Dual resonant ceramic-chime click: `sine` `523.25 Hz` (`0 ms`) + `sine` `659.25 Hz` (`+18 ms`, soft fourth/third warmth) + `15 ms` filtered noise snap (`1800 Hz`, `Q=3`) | `1 ms / 50 ms / 20 ms` | `90 ms` | `0.22` | `55 ms` | Med |

### 4.3 Sun-Lotus Charge Ring & 4 Power-Ups

| Cue ID | Trigger | Synthesis Recipe | Envelope (A / D / Rel) | Dur | Peak Gain | Cooldown | Priority |
| --- | --- | --- | --- | :-: | :-: | :-: | :-: |
| `sfx_charge_tick` | Subtle energy pulse when Sun-Lotus gains charge (optional, throttled) | Soft warm hum glint: `sine` at `D4 * (1 + chargePct * 0.5)` (`294 → 440 Hz` mapped linearly to charge `0..1`) + `triangle` sub-bloom (`-12 dB`). Keeps feedback gentle and quiet | `12 ms / 80 ms / 40 ms` | `135 ms` | `0.09` | `120 ms` | Low |
| `sfx_charge_full` | Sun-Lotus Charge Ring hits `100` | **Antique Bronze Gong:** `sine` `146.83 Hz` (`D3`) + `293.66 Hz` (`D4`, `0.30`) + slightly detuned `297.2 Hz` (`0.18` warm shimmer) + `440 Hz` (`0.15`). **Rising Arpeggio:** `D5 → A5 → D6` soft chimes at `+0 / +75 / +150 ms` | Gong `18 ms / 480 ms / 160 ms` | `660 ms` | `0.34` | `250 ms` | High |
| `sfx_power_collect` | Track power-up popped & flown to socket | Rising sunlit double-chime: `sine` `A4` (`440 Hz`, `0 ms`) → `D5` (`587.33 Hz`, `+55 ms`) with `2×` bell overtone (`0.18`) | `2 ms / 190 ms / 60 ms` | `280 ms` | `0.28` | `100 ms` | High |
| `sfx_power_arm` | Socket armed (`1`/`Q` or `2`/`E` or tap) | Crisp brass latch click: `sine` `698.46 Hz` (`F5`) → `880 Hz` (`+18 ms`) | `2 ms / 55 ms / 25 ms` | `90 ms` | `0.16` | `60 ms` | Low |
| `sfx_power_cancel` | Armed socket toggled off safely | Reverse softer click: `sine` `659.25 Hz` → `523.25 Hz` (`+16 ms`) | `2 ms / 45 ms / 20 ms` | `75 ms` | `0.12` | `60 ms` | Low |
| `sfx_power_blast` | **Solar Detonator (`BLAST`)** impact | **Deep Stone Blast Thump:** `sine` `128 → 42 Hz` exponential pitch drop over `180 ms` (warm body, gentle sub). **Stone Debris Burst:** `whiteNoiseBuffer` through `lowpass` (`1100 → 180 Hz` sweep, `240 ms`, `Q=1.2`). **Solar Shimmer Tail:** `triangle` `587.33 + 880 Hz` bell glow | Thump `3 ms / 220 ms / 100 ms` | `380 ms` | `0.44` | `120 ms` | Critical |
| `sfx_power_freeze` | **Stasis Pulse (`FREEZE 5s`)** cast | **Frost Shimmer Sweep:** `breezeNoiseBuffer` via `bandpass` (`2800 → 1600 Hz`, `Q=3.2`, `360 ms`). **Crystalline Chimes:** staggered `sine` `D6` (`1175 Hz`), `F6` (`1397 Hz`, `+45 ms`), `A6` (`1760 Hz`, `+90 ms`), `C7` (`2093 Hz`, `+130 ms`, faint `0.06` sparkle) | `15 ms / 320 ms / 140 ms` | `480 ms` | `0.26` | `150 ms` | High |
| `sfx_power_rewind` | **Tide Rewind (`REWIND`)** cast | **Water-Marimba Reverse Ripple:** 6 ascending notes (`D4 → F4 → G4 → A4 → C5 → D5`) spaced `65 ms` apart, each with a **swelled reverse-like envelope** (`48 ms` attack, `32 ms` release, gentle low-pass opening `600 → 2400 Hz`). **Whoosh Sweep:** `breezeNoiseBuffer` via `bandpass` sweeping `260 → 1450 Hz` over `600 ms` | Per-note reverse swell | `680 ms` | `0.30` | `200 ms` | High |
| `sfx_power_prism` | **Prism Core (`WILD ORB`)** match pop | **Iridescent Chord:** soft shimmer burst of `D5 + F5 + A5 + C5` (`587 / 698 / 880 / 523 Hz`) staggered `20 ms` apart with gentle `±5¢` chorus doubling | `8 ms / 340 ms / 140 ms` | `520 ms` | `0.30` | `100 ms` | High |
| `sfx_tick_warn` | Track power-up final `3 s` **or** chain ≥ `90%` to Vortex | Muted bronze metronome tap: `sine` `740 Hz` (`F#5`-ish subtle tension tick) + `bandpass` noise click (`1900 Hz`, `Q=5`, `8 ms`). Slightly softer (`0.14`) for power-up countdown vs (`0.20`) for Vortex proximity | `1 ms / 24 ms / 8 ms` | `35 ms` | `0.14–0.20` | `220 ms` | Med |

### 4.4 Stage Clear & Defeat

| Cue ID | Trigger | Synthesis Recipe | Envelope (A / D / Rel) | Dur | Peak Gain | Cooldown | Priority |
| --- | --- | --- | --- | :-: | :-: | :-: | :-: |
| `sfx_stage_clear` | Stage cleared (or Endless wave clear: play first 4 notes softly) | **Sunlit D Major 9th Arpeggio:** `D4 (293.66) → F#4 (369.99) → A4 (440.00) → C#5 (554.37) → E5 (659.25) → A5 (880.00)` spaced `95 ms` apart; each voice = warm `sine` + `2×` bell (`0.16`) + `triangle` breath (`0.08`). Add soft `D3` bronze pedal underneath (`gain 0.16`). Duck `musicBus` to `0.20` for `1.2 s` | `8 ms / 520 ms / 280 ms` | `1280 ms` | `0.34` | `500 ms` | Critical |
| `sfx_fail_vortex` | Vortex Sink breach (stage lost) | **Soft Descending Stone Triad:** `A3 (220 Hz, 0 ms) → F3 (174.61 Hz, +240 ms) → D3 (146.83 Hz, +480 ms)` using muted `triangle` through `lowpass` (`620 → 260 Hz`, `Q=1.4`). **Warm Low Hum:** `sine` `73.42 Hz` (`D2`) gliding gently down to `65 Hz` (`0.18` peak) | `25 ms / 380 ms / 240 ms` | `980 ms` | `0.30` | `500 ms` | Critical |

---

## 5. Toggleable Ambient Biome Soundscapes (`Music` Toggle)

Strictly optional and controlled by `canPlayMusic = unlocked && !paused && ytAudioEnabled && settings.music`. Crossfades smoothly over `1.2 s` when switching biomes (`Emerald → Amber → Moonlit`). Uses near-zero CPU (2 continuous oscillators + 1 looping noise source + 1 `setTimeout` chime scheduler).

### Shared Layers
1. **Canopy Breeze Layer:** Looping `breezeNoiseBuffer` through a slow LFO-modulated `bandpass` filter (`cutoff` oscillating gently `0.06–0.09 Hz`).
2. **Sanctuary Drone Layer:** Two softly detuned `sine` oscillators (`±3¢` warmth) forming an open fifth (`D2 = 73.42 Hz`, `A2 = 110.00 Hz`) through a `lowpass` (`280–360 Hz`) — zero third, so both minor pentatonic combos and the major-9th victory chord sit harmoniously on top.
3. **Sparse Wind-Chime Scheduler:** `setTimeout` (never `setInterval`, cleared immediately on `onPause()` / mute / toggle off) triggering single soft pentatonic chimes every `3.2–7.8 s` randomized, with `80 ms` swell or `3 ms` soft mallet tap and `1.4–2.2 s` decay (`gain 0.04–0.07`).

### Biome Variations
| Biome ID | Stages | Breeze Center / LFO | Drone Voicing | Wind-Chime Register & Character |
| --- | --- | --- | --- | --- |
| `bgm_emerald` | Stages `1–8` | `520 Hz ± 140 Hz` (`0.08 Hz`, `Q=0.9`, gain `0.055`) | `D2 + A2` (`lowpass 320 Hz`, gain `0.09`) | Mid-high bamboo/stone (`D5, F5, G5, A5, C6`), bright dappled sunlight feel (`3.5–7.0 s` interval) |
| `bgm_amber` | Stages `9–16` | `680 Hz ± 180 Hz` (`0.11 Hz`, `Q=0.7`, gain `0.065`) *(subtle waterfall hiss)* | `D2 + A2 + E3` (`lowpass 360 Hz`, gain `0.085`) | Warm middle wooden marimba + water droplet pings (`D4, F4, G4, A4, C5, D5`), `3.0–6.0 s` interval |
| `bgm_moonlit` | Stages `17–24` | `380 Hz ± 90 Hz` (`0.05 Hz`, `Q=1.2`, gain `0.045`) | `D2 + A2` (`lowpass 230 Hz`, gain `0.08`) | Delicate glassy high-canopy bells (`A4, C5, D5, F5, G5, A5`), longer serene gaps (`4.5–8.5 s` interval) |

---

## 6. Recommended TypeScript Interface (`src/audio/AudioEngine.ts`)

```ts
export type BiomeId = 'emerald' | 'amber' | 'moonlit';

export type SfxId =
  | 'sfx_fire'
  | 'sfx_swap'
  | 'sfx_ricochet_1'
  | 'sfx_ricochet_2'
  | 'sfx_ricochet_3'
  | 'sfx_insert'
  | 'sfx_ui_tap'
  | 'sfx_armor_crack'
  | 'sfx_rollback_snap'
  | 'sfx_charge_tick'
  | 'sfx_charge_full'
  | 'sfx_power_collect'
  | 'sfx_power_arm'
  | 'sfx_power_cancel'
  | 'sfx_power_blast'
  | 'sfx_power_freeze'
  | 'sfx_power_rewind'
  | 'sfx_power_prism'
  | 'sfx_tick_warn'
  | 'sfx_stage_clear'
  | 'sfx_fail_vortex';

export interface IAudioEngine {
  /** Safe to invoke inside pointerdown/touchstart/keydown; idempotent. */
  unlock(): void;
  /** Bound strictly to ytgame.system.isAudioEnabled() & onAudioEnabledChange. */
  setYtAudioEnabled(enabled: boolean): void;
  /** Bound strictly to ytgame.system.onPause() / onResume(). */
  setPaused(paused: boolean): void;
  /** Settings toggles (SaveDataV1). Never act as an overall mute substitute. */
  setMusicEnabled(enabled: boolean): void;
  setSfxEnabled(enabled: boolean): void;
  /** Trigger SFX cue with optional contextual parameters. */
  playSfx(id: SfxId): void;
  playMatch(chainLevel: number, poppedCount: number, isBankShot: boolean): void;
  playChargeTick(chargeRatio: number): void;
  playTickWarn(urgency: 'powerup' | 'vortex'): void;
  /** Crossfade ambient biome soundscape (no-op unless canPlayMusic). */
  setBiome(biome: BiomeId): void;
  /** Tear down timers and disconnect master graph on unmount. */
  dispose(): void;
}
```

---

## 7. Companion Visual Asset Reference (`public/assets/`)

All 3 biome backgrounds are staged as optimized opaque **864×1152** (`3:4`, `1.2×` oversample of the `720×960` logical arena) single-chunk `VP8 ` WebP assets matching `[a-z0-9_.-]+`:

| File | Load Phase | Size | Sync Note vs `GDD.md` §9.1 |
| --- | --- | :-: | --- |
| `public/assets/biome_emerald.webp` | **Initial** (before `gameReady()`) | `118,834 B` (`116.05 KiB`) | Replaces draft name `biome_bg_emerald.webp` |
| `public/assets/biome_amber.webp` | **Lazy** (after `gameReady()` / Stage 9+) | `108,278 B` (`105.74 KiB`) | Replaces draft name `biome_bg_amber.webp` |
| `public/assets/biome_moonlit.webp` | **Lazy** (after `gameReady()` / Stage 17+) | `80,070 B` (`78.19 KiB`) | Replaces draft name `biome_bg_moonlit.webp` |
| **Audio Assets** | **None (procedural Web Audio)** | **`0 B` (`0.00 KiB`)** | Zero external files |

*Rendering Tip for Wide/Square Viewports (`16:9` / `1:1`):* Instead of shipping extra blurred backdrop files, draw a softly dimmed enlarged cover-fill of the active biome image behind the crisp `720×960` arena (for reliable iOS Safari WebView performance, downscale once per biome load onto a small offscreen canvas like `108×144` and draw stretched with smoothing rather than using per-frame `ctx.filter = 'blur(...)'`).

---

## 8. QA Verification Checklist

- [ ] No `AudioContext` is instantiated before first user gesture; `gameReady()` never awaits audio.
- [ ] First tap/keystroke unlocks audio cleanly on iOS Safari WebView, Android WebView, Chrome, Firefox, and Edge.
- [ ] Setting `ytgame.system.isAudioEnabled()` to `false` silences **both** Music and SFX immediately even when both local toggles are `ON`.
- [ ] Triggering `onPause()` suspends `AudioContext` and stops wind-chime timers; `onResume()` cleanly restores playback without stacked duplicate chimes.
- [ ] Zero `visibilitychange` / `blur` / `focus` mute listeners anywhere in code.
- [ ] Zero `exponentialRampToValueAtTime(0, ...)` calls (no `RangeError` in Web Audio).
- [ ] Firing rapid chain-8 cascades + `BLAST` stays clean and distortion-free under `softLimiter` with `≤ 16` concurrent SFX voices.
- [ ] Zero audio files exist under `public/assets/` or `dist/`.
