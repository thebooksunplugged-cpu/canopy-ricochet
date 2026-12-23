import { playables } from '../sdk/playables';
import type { BiomeId } from './types';

// Pentatonic marimba match scale rooted on D4 (warm sanctuary voicing).
const MATCH_SCALE_HZ = [293.66, 349.23, 392.0, 440.0, 523.25, 587.33, 698.46, 783.99];

const BIOME_CHIMES: Record<BiomeId, readonly number[]> = {
  emerald: [293.66, 329.63, 392.0, 440.0, 587.33],
  amber: [261.63, 293.66, 392.0, 440.0, 523.25],
  moonlit: [246.94, 293.66, 369.99, 440.0, 587.33],
};

/**
 * Procedural Web Audio sanctuary sound bank.
 * Strictly honors YouTube Playables master mute state (`playables.getAudioEnabled()`)
 * and pauses/suspends cleanly via the Playables pause lifecycle.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private musicEnabled = true;
  private sfxEnabled = true;
  private paused = false;
  private systemEnabled = true;
  private biome: BiomeId = 'emerald';

  private droneOsc1: OscillatorNode | null = null;
  private droneOsc2: OscillatorNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private droneGain: GainNode | null = null;
  private chimeTimer: ReturnType<typeof setInterval> | null = null;
  private inGameplay = false;

  constructor() {
    this.systemEnabled = playables.getAudioEnabled();
  }

  /** Unlocks/resumes AudioContext on first user gesture. Safe to call repeatedly. */
  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      try {
        const ctx = new AudioCtx();
        const master = ctx.createGain();
        const sfx = ctx.createGain();
        const music = ctx.createGain();

        master.gain.value = 0;
        sfx.gain.value = this.sfxEnabled ? 0.72 : 0;
        music.gain.value = this.musicEnabled ? 0.28 : 0;

        sfx.connect(master);
        music.connect(master);
        master.connect(ctx.destination);

        this.ctx = ctx;
        this.masterGain = master;
        this.sfxGain = sfx;
        this.musicGain = music;
        this.noiseBuffer = this.buildNoiseBuffer(ctx);
      } catch {
        return;
      }
    }

    this.systemEnabled = playables.getAudioEnabled();
    this.applyGains();

    if (this.ctx && this.ctx.state === 'suspended' && !this.paused && this.systemEnabled) {
      void this.ctx.resume().catch(() => {});
    }

    if (this.inGameplay && this.isMusicActive()) {
      this.startAmbient();
    }
  }

  setPreferences(music: boolean, sfx: boolean): void {
    this.musicEnabled = music;
    this.sfxEnabled = sfx;
    this.applyGains();
    if (this.inGameplay && this.isMusicActive()) {
      this.startAmbient();
    } else {
      this.stopAmbient();
    }
  }

  setBiome(biome: BiomeId): void {
    this.biome = biome;
    if (this.droneOsc1 && this.droneOsc2 && this.ctx) {
      const root = biome === 'emerald' ? 146.83 : biome === 'amber' ? 130.81 : 123.47;
      const now = this.ctx.currentTime;
      this.droneOsc1.frequency.setTargetAtTime(root, now, 0.35);
      this.droneOsc2.frequency.setTargetAtTime(root * 1.5, now, 0.35);
    }
  }

  setGameplayActive(active: boolean): void {
    this.inGameplay = active;
    if (active && this.isMusicActive()) {
      this.startAmbient();
    } else {
      this.stopAmbient();
    }
  }

  /** Called strictly from playables `onAudioEnabledChange`. */
  syncSystemAudio(enabled: boolean): void {
    this.systemEnabled = enabled;
    this.applyGains();
    if (!enabled) {
      this.stopAmbient();
      if (this.ctx && this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      }
    } else if (!this.paused) {
      this.resumeAndMaybeStartAmbient();
    }
  }

  /** Called strictly from game pause state (`user` or `system`). */
  setPaused(paused: boolean): void {
    this.paused = paused;
    this.applyGains();
    if (paused) {
      this.stopAmbient();
      if (this.ctx && this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      }
    } else if (this.systemEnabled && playables.getAudioEnabled()) {
      this.resumeAndMaybeStartAmbient();
    }
  }

  private resumeAndMaybeStartAmbient(): void {
    if (!this.ctx) return;
    const maybeStart = () => {
      if (this.inGameplay && this.isMusicActive()) {
        this.startAmbient();
      }
    };
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().then(maybeStart).catch(() => {});
    } else {
      maybeStart();
    }
  }

  private isMasterAllowed(): boolean {
    return !this.paused && this.systemEnabled && playables.getAudioEnabled() && Boolean(this.ctx);
  }

  private isSfxActive(): boolean {
    return this.isMasterAllowed() && this.sfxEnabled && this.ctx?.state === 'running';
  }

  private isMusicActive(): boolean {
    return this.isMasterAllowed() && this.musicEnabled;
  }

  private applyGains(): void {
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const allowed = !this.paused && this.systemEnabled && playables.getAudioEnabled();
    this.masterGain.gain.setTargetAtTime(allowed ? 0.9 : 0, now, allowed ? 0.02 : 0.005);
    this.sfxGain.gain.setTargetAtTime(this.sfxEnabled ? 0.72 : 0, now, 0.015);
    this.musicGain.gain.setTargetAtTime(this.musicEnabled ? 0.25 : 0, now, 0.04);
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * 0.35);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private startAmbient(): void {
    if (!this.ctx || !this.musicGain || !this.isMusicActive()) return;
    if (this.ctx.state !== 'running') return;

    if (!this.droneOsc1) {
      const root = this.biome === 'emerald' ? 146.83 : this.biome === 'amber' ? 130.81 : 123.47;
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      osc1.type = 'sine';
      osc2.type = 'triangle';
      osc1.frequency.value = root;
      osc2.frequency.value = root * 1.5;

      filter.type = 'lowpass';
      filter.frequency.value = 360;
      filter.Q.value = 0.8;

      gain.gain.value = 0;

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(this.musicGain);

      osc1.start();
      osc2.start();

      this.droneOsc1 = osc1;
      this.droneOsc2 = osc2;
      this.droneFilter = filter;
      this.droneGain = gain;
    }

    if (this.droneGain) {
      this.droneGain.gain.setTargetAtTime(0.11, this.ctx.currentTime, 0.8);
    }

    if (this.chimeTimer === null) {
      this.chimeTimer = setInterval(() => {
        this.playAmbientChime();
      }, 3400);
    }
  }

  private stopAmbient(): void {
    if (this.chimeTimer !== null) {
      clearInterval(this.chimeTimer);
      this.chimeTimer = null;
    }
    if (this.droneGain && this.ctx) {
      try {
        this.droneGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12);
      } catch {
        // Ignore stopped context errors.
      }
    }
  }

  private playAmbientChime(): void {
    if (!this.ctx || !this.musicGain || !this.isMusicActive() || this.ctx.state !== 'running') return;
    if (Math.random() > 0.72) return;
    const scale = BIOME_CHIMES[this.biome];
    const freq = scale[Math.floor(Math.random() * scale.length)];
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.11, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.9);

    osc.connect(gain);
    gain.connect(this.musicGain);
    osc.start(now);
    osc.stop(now + 2.0);
  }

  dispose(): void {
    this.stopAmbient();
    if (this.droneOsc1) {
      try { this.droneOsc1.stop(); } catch { /* noop */ }
      this.droneOsc1 = null;
    }
    if (this.droneOsc2) {
      try { this.droneOsc2.stop(); } catch { /* noop */ }
      this.droneOsc2 = null;
    }
    if (this.droneFilter) {
      this.droneFilter.disconnect();
      this.droneFilter = null;
    }
    this.droneGain = null;
  }

  // ==================== SFX BANK (GDD 9.2) ====================

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    volume: number,
    type: OscillatorType = 'sine',
    delay = 0,
  ): void {
    if (!this.ctx || !this.sfxGain || !this.isSfxActive()) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (Math.abs(freqEnd - freqStart) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.012, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private playNoise(duration: number, freq: number, q: number, volume: number, delay = 0): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || !this.isSfxActive()) return;
    const now = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.setValueAtTime(q, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  playFire(): void {
    // Hollow bamboo thump + brief filtered air transient (90 ms).
    this.playTone(260, 128, 0.09, 0.28, 'triangle');
    this.playNoise(0.055, 1150, 1.4, 0.11);
  }

  playSwap(): void {
    // Crisp dual-wood click (420 -> 540 Hz, 45 ms).
    this.playTone(420, 480, 0.032, 0.18, 'triangle');
    this.playTone(540, 620, 0.035, 0.16, 'sine', 0.028);
  }

  playRicochet(bounceIndex: number): void {
    // Warm brass tuning-fork bell: D5 (587 Hz) bounce 1, A5 (880 Hz) bounce 2.
    const f = bounceIndex <= 1 ? 587.33 : 880.0;
    this.playTone(f, f * 0.996, 0.28, 0.26, 'sine');
    this.playTone(f * 2.01, f * 2.0, 0.14, 0.09, 'triangle');
    this.playNoise(0.03, 2400, 3.0, 0.05);
  }

  playInsert(): void {
    // Muted stone-clack (220 Hz triangle + short noise).
    this.playTone(220, 145, 0.065, 0.2, 'triangle');
    this.playNoise(0.04, 650, 1.8, 0.1);
  }

  playMatch(chainLevel: number, isBank: boolean): void {
    const idx = Math.min(MATCH_SCALE_HZ.length - 2, Math.max(0, chainLevel - 1));
    const root = MATCH_SCALE_HZ[idx];
    const fifth = root * 1.498;
    const octave = root * 2;
    this.playTone(root, root * 1.004, 0.26, 0.26, 'triangle');
    this.playTone(fifth, fifth, 0.22, 0.18, 'sine', 0.028);
    if (isBank || chainLevel >= 2) {
      this.playTone(octave, octave, 0.34, 0.16, 'sine', 0.05);
    }
    this.playTone(root * 3.0, root * 3.0, 0.12, 0.05, 'sine', 0.04);
  }

  playArmorCrack(): void {
    this.playNoise(0.11, 950, 1.1, 0.28);
    this.playTone(340, 110, 0.095, 0.24, 'sawtooth');
  }

  playRollbackSnap(chainLevel: number): void {
    const base = MATCH_SCALE_HZ[Math.min(5, Math.max(0, chainLevel - 1))];
    this.playTone(base * 0.75, base, 0.07, 0.2, 'triangle');
    this.playTone(base * 1.25, base * 1.25, 0.09, 0.18, 'sine', 0.03);
  }

  playChargeFull(): void {
    // Antique-bronze gong bloom + rising arpeggio (500 ms).
    const notes = [293.66, 369.99, 440.0, 587.33];
    this.playTone(146.83, 145.5, 0.55, 0.26, 'sine');
    notes.forEach((f, i) => {
      this.playTone(f, f, 0.36, 0.15, 'triangle', i * 0.055);
    });
  }

  playBlast(): void {
    // Deep warm sub-punch + glowing shimmer tail (320 ms).
    this.playTone(165, 42, 0.32, 0.42, 'sine');
    this.playNoise(0.26, 480, 0.7, 0.26);
    this.playTone(587.33, 880, 0.28, 0.14, 'triangle', 0.03);
  }

  playFreeze(): void {
    // Filtered crystalline wind-chime wash (400 ms).
    const chimes = [1174.66, 1396.91, 1567.98, 1760.0];
    chimes.forEach((f, i) => {
      this.playTone(f, f * 0.992, 0.38, 0.1, 'sine', i * 0.045);
    });
    this.playNoise(0.32, 3200, 3.2, 0.07);
  }

  playRewind(): void {
    // Rapid ascending water-marimba reverse ripple (650 ms).
    const notes = [293.66, 349.23, 392.0, 440.0, 523.25, 587.33, 698.46, 880.0];
    notes.forEach((f, i) => {
      this.playTone(f, f * 1.03, 0.14, 0.13, 'sine', i * 0.058);
    });
  }

  playPierce(): void {
    // Searing golden sunbeam sweep + resonant bell tail.
    this.playTone(1174.66, 392.0, 0.34, 0.24, 'sawtooth');
    this.playTone(587.33, 1760.0, 0.28, 0.16, 'sine', 0.02);
    this.playNoise(0.24, 2800, 2.2, 0.12);
  }

  playConvert(): void {
    // Warm shimmering alchemy chord bloom.
    const chord = [392.0, 493.88, 587.33, 783.99];
    chord.forEach((f, i) => {
      this.playTone(f, f * 1.02, 0.3, 0.14, 'triangle', i * 0.04);
    });
  }

  playZap(): void {
    // Crackling jade-gold chain-lightning burst.
    this.playNoise(0.22, 3400, 1.3, 0.2);
    this.playTone(880, 220, 0.2, 0.22, 'square');
    this.playTone(1318.5, 659.25, 0.18, 0.12, 'triangle', 0.04);
  }

  playStrike(): void {
    // Heavy descending sky-bolt thunder thumps (5 staggered echoes).
    for (let i = 0; i < 5; i++) {
      this.playTone(210 - i * 14, 58, 0.2, 0.2, 'triangle', i * 0.055);
      this.playNoise(0.11, 1400 - i * 120, 1.0, 0.11, i * 0.055);
    }
  }

  playTickWarn(urgent = false): void {
    this.playTone(urgent ? 780 : 620, urgent ? 700 : 560, 0.032, urgent ? 0.14 : 0.1, 'triangle');
  }

  playReroll(): void {
    this.playTone(523.25, 698.46, 0.14, 0.14, 'sine');
  }

  playSocketToggle(armed: boolean): void {
    this.playTone(armed ? 520 : 380, armed ? 660 : 310, 0.06, 0.14, 'triangle');
  }

  playUiClick(): void {
    this.playTone(480, 540, 0.035, 0.12, 'triangle');
  }

  playStageClear(): void {
    // Sunlit emerald major-9th arpeggio (1.1 s).
    const notes = [293.66, 369.99, 440.0, 587.33, 659.25, 739.99, 880.0];
    notes.forEach((f, i) => {
      this.playTone(f, f, 0.52, 0.16, i % 2 === 0 ? 'triangle' : 'sine', i * 0.085);
    });
  }

  playFailVortex(): void {
    // Soft descending stone-resonator glide (0.9 s).
    this.playTone(293.66, 110, 0.9, 0.28, 'triangle');
    this.playTone(146.83, 65, 0.9, 0.22, 'sine');
    this.playNoise(0.7, 260, 1.2, 0.12);
  }
}
