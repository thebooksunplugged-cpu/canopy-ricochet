import './styles.css';

import { SoundEngine } from './game/audio';
import { GameEngine } from './game/engine';
import { GameRenderer, type ViewportTransform } from './game/renderer';
import { ENDLESS_ARENAS, STAGES, getStageById } from './game/stages';
import {
  ARENA_H,
  ARENA_W,
  BIOME_PALETTES,
  FIXED_DT,
  type HudSnapshot,
  MAX_FRAME_DELTA,
  POWERUP_SPECS,
  type PowerUpType,
  SOCKET_OFFSET_X,
  SOCKET_OFFSET_Y,
  SOCKET_RADIUS,
  type ScreenId,
  type StageResultStats,
  TOUCH_CANCEL_RADIUS,
  TURRET_SWAP_RADIUS,
} from './game/types';
import { playables } from './sdk/playables';
import { type SaveDataV1, STAGE_COUNT, computeBestTotalScore, createDefaultSave } from './sdk/save';

const MAX_STARS = STAGE_COUNT * 3;

const LOTUS_SVG = `
<svg class="lotus-crest" viewBox="0 0 64 64" aria-hidden="true">
  <defs>
    <linearGradient id="goldL" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#FFF2C9"/>
      <stop offset="55%" stop-color="#D7A44E"/>
      <stop offset="100%" stop-color="#8A6020"/>
    </linearGradient>
  </defs>
  <circle cx="32" cy="32" r="29" fill="rgba(14,27,22,0.8)" stroke="url(#goldL)" stroke-width="2.5"/>
  <path d="M32 10 C39 20 39 28 32 34 C25 28 25 20 32 10Z" fill="url(#goldL)"/>
  <path d="M32 54 C39 44 39 36 32 30 C25 36 25 44 32 54Z" fill="#9E732F"/>
  <path d="M10 32 C20 25 28 25 34 32 C28 39 20 39 10 32Z" fill="#B88A44"/>
  <path d="M54 32 C44 25 36 25 30 32 C36 39 44 39 54 32Z" fill="#B88A44"/>
  <path d="M16 16 C26 18 32 24 33 32 C25 31 19 25 16 16Z" fill="#E6BE6C"/>
  <path d="M48 16 C38 18 32 24 31 32 C39 31 45 25 48 16Z" fill="#E6BE6C"/>
  <path d="M16 48 C26 46 32 40 33 32 C25 33 19 39 16 48Z" fill="#825E28"/>
  <path d="M48 48 C38 46 32 40 31 32 C39 33 45 39 48 48Z" fill="#825E28"/>
  <circle cx="32" cy="32" r="6" fill="#FFF3CF" stroke="#4A3415" stroke-width="1.5"/>
</svg>`;

const PAUSE_ICON = `
<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
  <rect x="2.5" y="2" width="4" height="12" rx="1.2" fill="currentColor"/>
  <rect x="9.5" y="2" width="4" height="12" rx="1.2" fill="currentColor"/>
</svg>`;

function formatNum(n: number): string {
  return Math.max(0, Math.floor(n)).toLocaleString('en-US');
}

function totalStars(s: SaveDataV1): number {
  let sum = 0;
  for (let i = 0; i < s.st.length; i++) sum += s.st[i] || 0;
  return sum;
}

class CanopyApp {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private hudLayer: HTMLElement;
  private overlayLayer: HTMLElement;

  private audio: SoundEngine;
  private renderer: GameRenderer;
  private engine: GameEngine;

  private save: SaveDataV1 = createDefaultSave();
  private screen: ScreenId = 'BOOT';
  private settingsReturnTo: 'MENU' | 'PAUSE' = 'MENU';
  private endlessStartArena: 'emerald' | 'amber' | 'moonlit' = 'emerald';
  private lastResult: StageResultStats | null = null;
  private lastHud: HudSnapshot | null = null;
  private hudLayoutMode: 'none' | 'wing' | 'bar' = 'none';
  private hudEls: {
    stageLabel?: HTMLElement | null;
    stageName?: HTMLElement | null;
    biomeName?: HTMLElement | null;
    score?: HTMLElement | null;
    best?: HTMLElement | null;
    orbsLeft?: HTMLElement | null;
    progress?: HTMLElement | null;
    combo?: HTMLElement | null;
    freeze?: HTMLElement | null;
    freezeCard?: HTMLElement | null;
  } = {};

  private vp: ViewportTransform = {
    vw: 720,
    vh: 960,
    dpr: 1,
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    safeTop: 64,
    safeBottom: 16,
    sideWings: false,
  };

  private rafId = 0;
  private lastFrameMs = 0;
  private accumulator = 0;
  private loopRunning = false;

  // Input state
  private keysDown = new Set<string>();
  private keyAimVel = 0;
  private activePointerId: number | null = null;
  private pointerStartX = 0;
  private pointerStartY = 0;
  private pointerStartArenaX = 0;
  private pointerStartArenaY = 0;
  private pointerDragged = false;
  private pointerType: 'mouse' | 'touch' | 'pen' = 'mouse';
  private focusIndex = 0;
  private kbNavActive = false;

  constructor() {
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
    const hud = document.getElementById('hud-layer');
    const overlay = document.getElementById('overlay-layer');
    if (!canvas || !hud || !overlay) {
      throw new Error('Missing required app shell elements.');
    }
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Unable to acquire 2D canvas context.');
    }
    this.ctx = ctx;
    this.hudLayer = hud;
    this.overlayLayer = overlay;

    this.audio = new SoundEngine();
    this.renderer = new GameRenderer();
    this.engine = new GameEngine(this.audio, {
      onStageClear: (stats) => this.handleStageClear(stats),
      onGameOver: (stats) => this.handleGameOver(stats),
      onPowerUpSeen: (type) => this.handlePowerUpSeen(type),
      onBankMatch: () => this.handleBankMatch(),
      onMaxChain: (chain) => this.handleMaxChain(chain),
      onHudUpdate: (hudSnap) => this.handleHudUpdate(hudSnap),
      shouldAllowHaptics: () => this.save.cfg.haptics,
      isHighContrast: () => this.save.cfg.highContrast,
      getSeenPowerUpsMask: () => this.save.sp,
      getStageBestScore: (id) => this.save.sb[Math.max(0, Math.min(STAGE_COUNT - 1, id - 1))] || 0,
      getEndlessBestScore: () => this.save.eb || 0,
    });

    this.updateViewport();
    this.setupResizeObserver();
    this.bindInputs();

    // Register YouTube Playables system hooks (strictly NO Page Visibility API!).
    playables.init({
      onSystemPause: () => this.enterSystemPause(),
      onSystemResume: () => this.exitSystemPause(),
      onAudioEnabledChange: (enabled) => {
        this.audio.syncSystemAudio(enabled);
        if (this.screen === 'SETTINGS') {
          this.updateSettingsAudioNote(enabled);
        }
      },
    });

    void this.boot();
  }

  private async boot(): Promise<void> {
    // 1. Paint composed Frame 0 immediately on canvas and signal firstFrameReady().
    this.screen = 'BOOT';
    this.renderer.drawBootFrame(this.ctx, this.vp, 0.25);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    playables.firstFrameReady();

    // 2. Load cloud save (single source of truth; guards against overwrite on failure).
    this.screen = 'LOADING';
    this.renderer.drawBootFrame(this.ctx, this.vp, 0.6);
    const loaded = await playables.loadSave();
    this.save = loaded;
    this.audio.setPreferences(this.save.cfg.music, this.save.cfg.sfx);
    this.audio.syncSystemAudio(playables.getAudioEnabled());

    // 3. Draw one polished transition frame before unveiling interactive Menu.
    this.renderer.drawBootFrame(this.ctx, this.vp, 1.0);
    this.setScreen('MENU');
    this.startLoop();

    // Wait one painted menu frame so gameReady() fires strictly once Menu is clickable & responsive.
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    playables.gameReady();
  }

  // ==================== VIEWPORT & STATE-SAFE RESIZE ====================

  private setupResizeObserver(): void {
    const ro = new ResizeObserver(() => {
      this.updateViewport();
      if (this.screen === 'BOOT' || this.screen === 'LOADING') {
        this.renderer.drawBootFrame(this.ctx, this.vp, this.screen === 'BOOT' ? 0.25 : 0.75);
      } else if (!this.loopRunning || this.engine.isPaused()) {
        this.renderOnce();
      }
      if (this.screen === 'PLAYING' && this.lastHud) {
        this.renderHud(this.lastHud);
      }
    });
    ro.observe(document.documentElement);
    window.addEventListener('orientationchange', () => {
      this.updateViewport();
      if (this.screen === 'PLAYING' && this.lastHud) {
        this.renderHud(this.lastHud);
      }
    });
  }

  private updateViewport(): void {
    const vw = Math.max(240, window.innerWidth || document.documentElement.clientWidth || 720);
    const vh = Math.max(320, window.innerHeight || document.documentElement.clientHeight || 960);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const isPortrait = vh > vw;
    const safeTop = isPortrait ? 64 : 52;
    const safeBottom = 16;

    // Landscape wing mode activates when extra horizontal room permits clean side cards.
    const tentativeScale = (vh - safeTop - safeBottom - 16) / ARENA_H;
    const freeSide = (vw - ARENA_W * tentativeScale) * 0.5;
    const sideWings = !isPortrait && freeSide >= 164;

    let scale: number;
    let offsetX: number;
    let offsetY: number;

    if (sideWings) {
      scale = Math.max(0.25, Math.min(tentativeScale, (vw - 340) / ARENA_W));
      offsetX = (vw - ARENA_W * scale) * 0.5;
      offsetY = safeTop + (vh - safeTop - safeBottom - ARENA_H * scale) * 0.5;
    } else {
      const hudTop = 58;
      scale = Math.max(
        0.25,
        Math.min((vw - 16) / ARENA_W, (vh - safeTop - safeBottom - hudTop) / ARENA_H),
      );
      offsetX = (vw - ARENA_W * scale) * 0.5;
      offsetY = safeTop + hudTop + (vh - safeTop - safeBottom - hudTop - ARENA_H * scale) * 0.5;
    }

    this.vp = { vw, vh, dpr, scale, offsetX, offsetY, safeTop, safeBottom, sideWings };

    const targetW = Math.round(vw * dpr);
    const targetH = Math.round(vh * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--safe-top', `max(env(safe-area-inset-top, 0px), ${safeTop}px)`);
    rootStyle.setProperty('--safe-bottom', `max(env(safe-area-inset-bottom, 0px), ${safeBottom}px)`);
    if (sideWings) {
      const wingW = Math.max(150, Math.min(248, Math.floor(offsetX - 24)));
      rootStyle.setProperty('--wing-width', `${wingW}px`);
    }
  }

  private clientToArena(clientX: number, clientY: number): { x: number; y: number } {
    return {
      x: (clientX - this.vp.offsetX) / this.vp.scale,
      y: (clientY - this.vp.offsetY) / this.vp.scale,
    };
  }

  // ==================== LOOP & PAUSE DECOUPLING ====================

  private startLoop(): void {
    if (this.loopRunning) return;
    this.loopRunning = true;
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame((now) => this.frame(now));
  }

  private stopLoop(): void {
    this.loopRunning = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private frame(now: number): void {
    if (!this.loopRunning) return;
    const rawDelta = Math.max(0, (now - this.lastFrameMs) / 1000);
    this.lastFrameMs = now;
    const clampedDelta = Math.min(MAX_FRAME_DELTA, rawDelta);

    if (!this.engine.isPaused()) {
      this.applyKeyboardAim(clampedDelta);
      this.accumulator += clampedDelta;
      while (this.accumulator >= FIXED_DT) {
        this.engine.tick(FIXED_DT);
        this.accumulator -= FIXED_DT;
      }
    }

    this.renderOnce();
    this.rafId = requestAnimationFrame((t) => this.frame(t));
  }

  private renderOnce(): void {
    this.renderer.render(this.ctx, this.vp, this.engine.getRenderState());
  }

  private enterSystemPause(): void {
    this.engine.setPauseSystem(true);
    this.keysDown.clear();
    this.keyAimVel = 0;
    this.stopLoop();
    if (this.screen === 'PLAYING') {
      this.setScreen('PAUSE');
    }
    if (this.screen !== 'BOOT' && this.screen !== 'LOADING') {
      this.renderOnce();
    }
  }

  private exitSystemPause(): void {
    this.engine.setPauseSystem(false);
    if (!this.engine.pauseFlags.user) {
      if (this.screen === 'PAUSE') {
        this.setScreen('PLAYING');
      }
      if (this.screen !== 'BOOT' && this.screen !== 'LOADING') {
        this.lastFrameMs = performance.now();
        this.accumulator = 0;
        this.startLoop();
      }
    }
  }

  private enterUserPause(): void {
    if (this.screen !== 'PLAYING') return;
    this.engine.setPauseUser(true);
    this.keysDown.clear();
    this.keyAimVel = 0;
    this.setScreen('PAUSE');
    void playables.flushIfDirty();
  }

  private resumeFromUserPause(): void {
    this.engine.setPauseUser(false);
    if (!this.engine.pauseFlags.system) {
      this.setScreen('PLAYING');
      this.lastFrameMs = performance.now();
      this.accumulator = 0;
      this.startLoop();
    }
  }

  // ==================== ENGINE CALLBACKS & PERSISTENCE ====================

  private async persistAndSendScore(totalScore: number): Promise<void> {
    await playables.saveNow(this.save);
    await playables.sendScoreIfBest(totalScore);
  }

  private updateSettingsAudioNote(enabled: boolean): void {
    const note = document.getElementById('yt-audio-note');
    if (note) {
      note.textContent = enabled
        ? "Master audio is controlled by YouTube's native mute button."
        : 'YouTube audio is currently muted — game emits zero sound until unmuted.';
    }
  }

  private handleStageClear(stats: StageResultStats): void {
    this.lastResult = stats;
    const idx = Math.max(0, Math.min(STAGE_COUNT - 1, stats.stageId - 1));
    if (stats.score > (this.save.sb[idx] || 0)) {
      this.save.sb[idx] = Math.floor(stats.score);
    }
    if (stats.stars > (this.save.st[idx] || 0)) {
      this.save.st[idx] = stats.stars;
    }
    if (stats.stageId < STAGE_COUNT && this.save.u < stats.stageId + 1) {
      this.save.u = stats.stageId + 1;
    }
    if (stats.stageId === STAGE_COUNT) {
      this.save.cc = true;
    }

    const total = computeBestTotalScore(this.save);
    void this.persistAndSendScore(total);

    this.setScreen(stats.campaignCompleteNow ? 'CAMPAIGN_COMPLETE' : 'STAGE_CLEAR');
  }

  private handleGameOver(stats: StageResultStats): void {
    this.lastResult = stats;
    if (stats.mode === 'endless') {
      let changed = false;
      if (stats.score > (this.save.eb || 0)) {
        this.save.eb = Math.floor(stats.score);
        changed = true;
      }
      if (stats.wave > (this.save.ew || 0)) {
        this.save.ew = Math.floor(stats.wave);
        changed = true;
      }
      if (changed) {
        void this.persistAndSendScore(computeBestTotalScore(this.save));
      } else {
        void playables.flushIfDirty();
      }
    } else {
      void playables.flushIfDirty();
    }
    this.setScreen('GAME_OVER');
  }

  private handlePowerUpSeen(type: PowerUpType): void {
    const bit = POWERUP_SPECS[type].bit;
    if ((this.save.sp & bit) === 0) {
      this.save.sp |= bit;
      playables.markDirty(this.save);
    }
  }

  private handleBankMatch(): void {
    this.save.stats.banks += 1;
    playables.markDirty(this.save);
  }

  private handleMaxChain(chain: number): void {
    if (chain > this.save.stats.maxChain) {
      this.save.stats.maxChain = chain;
      playables.markDirty(this.save);
    }
  }

  private handleHudUpdate(hud: HudSnapshot): void {
    this.lastHud = hud;
    if (this.screen === 'PLAYING') {
      this.renderHud(hud);
    }
  }

  // ==================== INPUT HANDLING (Touch + Mouse + Keyboard) ====================

  private bindInputs(): void {
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.screen !== 'PLAYING') return;
        e.preventDefault();
        this.audio.unlock();
        this.engine.swap();
      },
      { passive: false },
    );

    this.overlayLayer.addEventListener('pointerdown', () => {
      this.kbNavActive = false;
      this.clearKbFocus();
    });

    this.canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    window.addEventListener('pointermove', (e) => this.onPointerMove(e));
    window.addEventListener('pointerup', (e) => this.onPointerUp(e));
    window.addEventListener('pointercancel', (e) => this.onPointerUp(e));

    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => this.onKeyUp(e));
  }

  private hitTestSocket(ax: number, ay: number): 0 | 1 | null {
    const t = this.engine.getTurretPos();
    const s0x = t.x - SOCKET_OFFSET_X;
    const s0y = t.y + SOCKET_OFFSET_Y;
    const s1x = t.x + SOCKET_OFFSET_X;
    const s1y = t.y + SOCKET_OFFSET_Y;
    const hitR = Math.max(SOCKET_RADIUS + 8, 24 / this.vp.scale);
    if (Math.hypot(ax - s0x, ay - s0y) <= hitR) return 0;
    if (Math.hypot(ax - s1x, ay - s1y) <= hitR) return 1;
    return null;
  }

  private onPointerDown(e: PointerEvent): void {
    this.kbNavActive = false;
    this.audio.unlock();
    if (this.screen !== 'PLAYING' || this.engine.isPaused()) return;
    if (this.activePointerId !== null) return;

    this.pointerType = (e.pointerType as 'mouse' | 'touch' | 'pen') || 'mouse';
    const pt = this.clientToArena(e.clientX, e.clientY);

    // Right-click swaps current & next orbs on desktop.
    if (this.pointerType === 'mouse' && e.button === 2) {
      e.preventDefault();
      this.engine.swap();
      return;
    }

    if (this.pointerType === 'mouse' && e.button !== 0) return;

    this.activePointerId = e.pointerId;
    this.pointerStartX = e.clientX;
    this.pointerStartY = e.clientY;
    this.pointerStartArenaX = pt.x;
    this.pointerStartArenaY = pt.y;
    this.pointerDragged = false;

    const sock = this.hitTestSocket(pt.x, pt.y);
    if (sock !== null) return;

    const t = this.engine.getTurretPos();
    if (Math.hypot(pt.x - t.x, pt.y - t.y) > TURRET_SWAP_RADIUS) {
      this.engine.setAimTarget(pt.x, pt.y);
    }
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.screen !== 'PLAYING' || this.engine.isPaused()) return;
    const pt = this.clientToArena(e.clientX, e.clientY);

    if (this.activePointerId === e.pointerId) {
      if (Math.hypot(e.clientX - this.pointerStartX, e.clientY - this.pointerStartY) >= 12) {
        this.pointerDragged = true;
      }
      const t = this.engine.getTurretPos();
      if (Math.hypot(pt.x - t.x, pt.y - t.y) >= 18) {
        this.engine.setAimTarget(pt.x, pt.y);
      }
    } else if (e.pointerType === 'mouse' && this.activePointerId === null) {
      this.engine.setAimTarget(pt.x, pt.y);
    }
  }

  private onPointerUp(e: PointerEvent): void {
    if (this.activePointerId !== e.pointerId) return;
    this.activePointerId = null;

    if (this.screen !== 'PLAYING' || this.engine.isPaused()) return;
    const pt = this.clientToArena(e.clientX, e.clientY);
    const t = this.engine.getTurretPos();
    const startDist = Math.hypot(this.pointerStartArenaX - t.x, this.pointerStartArenaY - t.y);
    const endDist = Math.hypot(pt.x - t.x, pt.y - t.y);

    // Quick tap on left/right bronze socket toggles power-up armed preview.
    if (!this.pointerDragged) {
      const sock = this.hitTestSocket(this.pointerStartArenaX, this.pointerStartArenaY);
      if (sock !== null) {
        this.engine.toggleSocket(sock);
        return;
      }
      // Quick tap on turret center hub swaps orbs.
      if (startDist <= TURRET_SWAP_RADIUS) {
        this.engine.swap();
        return;
      }
    }

    // Touch cancel zone: dragging back inside turret center cancels firing safely.
    if (this.pointerType === 'touch' && this.pointerDragged && endDist < TOUCH_CANCEL_RADIUS) {
      return;
    }

    if (this.pointerDragged) {
      this.engine.setAimTarget(pt.x, pt.y);
    }
    this.engine.fire();
  }

  private applyKeyboardAim(dt: number): void {
    if (this.screen !== 'PLAYING' || this.engine.isPaused()) return;
    const left = this.keysDown.has('ArrowLeft') || this.keysDown.has('KeyA');
    const right = this.keysDown.has('ArrowRight') || this.keysDown.has('KeyD');
    const up = this.keysDown.has('ArrowUp') || this.keysDown.has('KeyW');
    const down = this.keysDown.has('ArrowDown') || this.keysDown.has('KeyS');
    const slow = this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight');

    let dir = 0;
    if (left) dir -= 1;
    if (right) dir += 1;

    if (dir !== 0) {
      const maxRate = slow ? 1.1 : 2.6;
      const accel = slow ? 3.5 : 4.2;
      this.keyAimVel += dir * accel * dt;
      if (Math.abs(this.keyAimVel) > maxRate) this.keyAimVel = dir * maxRate;
      this.engine.rotateAim(this.keyAimVel * dt);
    } else {
      this.keyAimVel = 0;
    }

    // Gentle vertical aim bias with Up/Down or W/S.
    if (up || down) {
      const cur = this.engine.getAimAngle();
      const targetY = up ? -1 : 1;
      const curX = Math.cos(cur);
      const curY = Math.sin(cur);
      const blendedY = curY + (targetY - curY) * dt * (slow ? 1.2 : 2.4);
      this.engine.setAimAngle(Math.atan2(blendedY, curX));
    }
  }

  private onKeyDown(e: KeyboardEvent): void {
    this.audio.unlock();
    const code = e.code;

    // Prevent browser scrolling on game/menu control keys without breaking Space click on buttons.
    const activeIsButton = document.activeElement?.tagName === 'BUTTON';
    if (
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code) ||
      (code === 'Space' && (this.screen === 'PLAYING' ? document.activeElement?.id !== 'btn-hud-pause' : !activeIsButton))
    ) {
      e.preventDefault();
    }

    // Universal Esc handler: closes topmost modal or toggles Pause cleanly!
    if (code === 'Escape') {
      e.preventDefault();
      this.handleEscape();
      return;
    }

    if (this.screen === 'PLAYING') {
      if (code === 'Tab') {
        this.kbNavActive = false;
        this.clearKbFocus();
        return;
      }
      this.keysDown.add(code);
      if (e.repeat) return;
      if (document.activeElement?.id === 'btn-hud-pause' && (code === 'Enter' || code === 'Space')) {
        return;
      }
      if (code === 'Enter') {
        e.preventDefault();
        this.engine.fire();
      } else if (code === 'Space') {
        this.engine.swap();
      } else if (code === 'Digit1' || code === 'KeyQ') {
        this.engine.toggleSocket(0);
      } else if (code === 'Digit2' || code === 'KeyE') {
        this.engine.toggleSocket(1);
      }
      return;
    }

    if (code === 'Tab') {
      this.kbNavActive = false;
      this.clearKbFocus();
      return;
    }

    // Modal / Menu keyboard focus navigation (Arrow / WASD + Enter).
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(code)) {
      const delta = code === 'ArrowDown' || code === 'ArrowRight' || code === 'KeyS' || code === 'KeyD' ? 1 : -1;
      this.moveFocus(delta);
    } else if (code === 'Enter') {
      const buttons = this.getFocusableButtons();
      const target = buttons[this.focusIndex] ?? buttons[0];
      if (target && !target.disabled && !activeIsButton) {
        e.preventDefault();
        target.click();
      }
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    this.keysDown.delete(e.code);
  }

  private handleEscape(): void {
    switch (this.screen) {
      case 'PLAYING':
        this.enterUserPause();
        break;
      case 'PAUSE':
        this.resumeFromUserPause();
        break;
      case 'SETTINGS':
        this.audio.playUiClick();
        this.setScreen(this.settingsReturnTo);
        break;
      case 'STAGE_SELECT':
      case 'ENDLESS_PICKER':
        this.audio.playUiClick();
        this.setScreen('MENU');
        break;
      case 'STAGE_CLEAR':
      case 'CAMPAIGN_COMPLETE':
        this.audio.playUiClick();
        this.engine.enterMenu();
        this.setScreen('STAGE_SELECT');
        break;
      case 'GAME_OVER':
        this.audio.playUiClick();
        this.engine.enterMenu();
        this.setScreen(this.lastResult?.mode === 'campaign' ? 'STAGE_SELECT' : 'MENU');
        break;
      default:
        break;
    }
  }

  private getFocusableButtons(): HTMLButtonElement[] {
    return Array.from(
      this.overlayLayer.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
    );
  }

  private clearKbFocus(): void {
    this.overlayLayer.querySelectorAll('.kb-focus').forEach((el) => el.classList.remove('kb-focus'));
  }

  private moveFocus(delta: number): void {
    const buttons = this.getFocusableButtons();
    if (buttons.length === 0) return;
    const activeIdx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (activeIdx >= 0) {
      this.focusIndex = (activeIdx + delta + buttons.length) % buttons.length;
    } else if (!this.kbNavActive) {
      this.focusIndex = delta > 0 ? 0 : buttons.length - 1;
    } else {
      this.focusIndex = (this.focusIndex + delta + buttons.length) % buttons.length;
    }
    this.kbNavActive = true;
    this.applyFocusRing(buttons);
  }

  private applyFocusRing(buttons: HTMLButtonElement[]): void {
    for (let i = 0; i < buttons.length; i++) {
      buttons[i].classList.toggle('kb-focus', this.kbNavActive && i === this.focusIndex);
    }
    const target = buttons[this.focusIndex];
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest' });
    }
  }

  // ==================== SCREEN ROUTING & DOM RENDERING ====================

  private setScreen(screen: ScreenId): void {
    this.screen = screen;
    this.focusIndex = 0;

    if (screen === 'PLAYING') {
      this.overlayLayer.innerHTML = '';
      this.canvas.style.cursor = 'crosshair';
      if (this.lastHud) this.renderHud(this.lastHud);
      if (!this.engine.isPaused()) this.startLoop();
      return;
    }

    this.hudLayer.innerHTML = '';
    this.hudLayoutMode = 'none';
    this.hudEls = {};
    this.canvas.style.cursor = 'default';

    if (screen === 'PAUSE' || screen === 'SETTINGS') {
      this.renderOnce();
    }

    this.renderOverlay(screen);
    const buttons = this.getFocusableButtons();
    if (this.kbNavActive && buttons.length > 0) {
      this.applyFocusRing(buttons);
    }
  }

  private startCampaignStage(id: number): void {
    this.audio.unlock();
    this.audio.playUiClick();
    this.engine.loadStage(id);
    this.setScreen('PLAYING');
  }

  private startEndlessArena(id: 'emerald' | 'amber' | 'moonlit'): void {
    this.endlessStartArena = id;
    this.audio.unlock();
    this.audio.playUiClick();
    this.engine.startEndless(id);
    this.setScreen('PLAYING');
  }

  private highestIncompleteStage(): number {
    for (let i = 0; i < this.save.u; i++) {
      if ((this.save.st[i] || 0) === 0) return i + 1;
    }
    return this.save.u;
  }

  private mountHudShell(mode: 'wing' | 'bar'): void {
    this.hudLayoutMode = mode;
    if (mode === 'wing') {
      this.hudLayer.innerHTML = `
        <aside class="hud-wing hud-wing-left">
          <div class="hud-wing-card">
            <div class="hud-wing-eyebrow" id="hud-biome"></div>
            <div class="hud-wing-title" id="hud-stage-name"></div>
            <div class="hud-wing-sub tabular" id="hud-stage-tag"></div>
          </div>
          <div class="hud-wing-card">
            <div class="hud-wing-eyebrow">ORBS LEFT</div>
            <div class="hud-wing-stat tabular" id="hud-orbs-left"></div>
            <div class="hud-progress-track" style="margin-top:8px">
              <div class="hud-progress-fill" id="hud-progress"></div>
            </div>
            <div class="hud-wing-meta tabular" id="hud-best"></div>
          </div>
          <div class="hud-wing-card" id="hud-freeze-card" style="text-align:center;display:none">
            <span class="hud-freeze-pill tabular" id="hud-freeze"></span>
          </div>
        </aside>
        <aside class="hud-wing hud-wing-right">
          <div class="hud-wing-card">
            <div class="hud-wing-eyebrow">SCORE</div>
            <div class="hud-wing-stat tabular" id="hud-score"></div>
            <div style="margin-top:6px;display:flex;justify-content:flex-end;gap:6px">
              <span class="hud-combo-chip tabular" id="hud-combo" style="display:none"></span>
            </div>
          </div>
          <button class="hud-pause-btn" id="btn-hud-pause" type="button" aria-label="Pause game">
            ${PAUSE_ICON} <span>PAUSE</span>
          </button>
          <div class="hud-wing-card hud-wing-hints">
            <div><kbd>Enter</kbd> / Click — Fire</div>
            <div><kbd>Space</kbd> / R-Click — Swap</div>
            <div><kbd>1</kbd> <kbd>2</kbd> — Power-Ups</div>
            <div><kbd>Esc</kbd> — Pause</div>
          </div>
        </aside>
      `;
    } else {
      this.hudLayer.innerHTML = `
        <div class="hud-bar">
          <button class="hud-pause-btn" id="btn-hud-pause" type="button" aria-label="Pause game">
            ${PAUSE_ICON}
          </button>
          <div class="hud-strip-center">
            <div class="hud-stage-row">
              <span class="hud-stage-label tabular" id="hud-stage-tag"></span>
              <span class="hud-status-group">
                <span class="hud-freeze-pill tabular" id="hud-freeze" style="display:none"></span>
                <span class="hud-combo-chip tabular" id="hud-combo" style="display:none"></span>
                <span class="hud-score-inline tabular" id="hud-score"></span>
              </span>
            </div>
            <div class="hud-progress-track">
              <div class="hud-progress-fill" id="hud-progress"></div>
            </div>
          </div>
        </div>
      `;
    }

    this.hudEls = {
      biomeName: document.getElementById('hud-biome'),
      stageName: document.getElementById('hud-stage-name'),
      stageLabel: document.getElementById('hud-stage-tag'),
      orbsLeft: document.getElementById('hud-orbs-left'),
      progress: document.getElementById('hud-progress'),
      best: document.getElementById('hud-best'),
      score: document.getElementById('hud-score'),
      combo: document.getElementById('hud-combo'),
      freeze: document.getElementById('hud-freeze'),
      freezeCard: document.getElementById('hud-freeze-card'),
    };

    document.getElementById('btn-hud-pause')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlock();
      this.audio.playUiClick();
      this.enterUserPause();
    });
  }

  private renderHud(h: HudSnapshot): void {
    const desiredMode: 'wing' | 'bar' = this.vp.sideWings ? 'wing' : 'bar';
    if (this.hudLayoutMode !== desiredMode) {
      this.mountHudShell(desiredMode);
    }

    const pct = Math.max(0, Math.min(100, Math.round(((h.totalOrbs - h.orbsLeft) / Math.max(1, h.totalOrbs)) * 100)));
    const stageTag = h.mode === 'endless' ? `WAVE ${h.wave}` : `STAGE ${h.stageId}`;

    if (this.hudEls.biomeName) this.hudEls.biomeName.textContent = BIOME_PALETTES[h.biome].name;
    if (this.hudEls.stageName) this.hudEls.stageName.textContent = h.stageName;
    if (this.hudEls.stageLabel) {
      this.hudEls.stageLabel.textContent = desiredMode === 'wing' ? stageTag : `${stageTag} · ${h.stageName}`;
    }
    if (this.hudEls.orbsLeft) this.hudEls.orbsLeft.textContent = String(h.orbsLeft);
    if (this.hudEls.progress) this.hudEls.progress.style.width = `${pct}%`;
    if (this.hudEls.best) this.hudEls.best.textContent = `BEST: ${formatNum(h.bestScore)}`;
    if (this.hudEls.score) this.hudEls.score.textContent = formatNum(h.score);

    if (this.hudEls.combo) {
      if (h.combo >= 2) {
        this.hudEls.combo.style.display = 'inline-block';
        this.hudEls.combo.textContent = `×${h.combo}`;
      } else {
        this.hudEls.combo.style.display = 'none';
      }
    }

    if (this.hudEls.freeze) {
      if (h.freezeLeft > 0) {
        this.hudEls.freeze.style.display = 'inline-block';
        this.hudEls.freeze.textContent = `❄ ${h.freezeLeft.toFixed(1)}s`;
        if (this.hudEls.freezeCard) this.hudEls.freezeCard.style.display = 'block';
      } else {
        this.hudEls.freeze.style.display = 'none';
        if (this.hudEls.freezeCard) this.hudEls.freezeCard.style.display = 'none';
      }
    }
  }

  private renderOverlay(screen: ScreenId): void {
    const endlessUnlocked = this.save.u >= 4 || (this.save.st[2] || 0) > 0 || this.save.cc;

    if (screen === 'MENU') {
      const nextStage = this.highestIncompleteStage();
      const stars = totalStars(this.save);
      const totalScore = computeBestTotalScore(this.save);
      this.overlayLayer.innerHTML = `
        <div class="modal-backdrop menu-backdrop">
          <div class="menu-hero">
            ${LOTUS_SVG}
            <h1 class="game-title">CANOPY<br/>RICOCHET</h1>
            <p class="menu-subtitle tabular">
              ${stars > 0 ? `${stars} / ${MAX_STARS} ★ · ${formatNum(totalScore)} PTS` : 'Sunlit Stone · Bronze Ricochet'}
            </p>
            <div class="menu-actions">
              <button class="btn btn-primary" id="btn-play" type="button">
                ${nextStage === 1 && stars === 0 ? 'PLAY' : `PLAY · STAGE ${nextStage}`}
              </button>
              <div class="menu-row">
                <button class="btn btn-secondary" id="btn-stages" type="button">STAGES</button>
                <button
                  class="btn btn-secondary"
                  id="btn-endless"
                  type="button"
                  ${endlessUnlocked ? '' : 'disabled aria-label="Endless mode, unlock by clearing Stage 3"'}
                >
                  ${endlessUnlocked ? 'ENDLESS' : '<span class="btn-lock-stack"><span aria-hidden="true">🔒</span> ENDLESS<small>Clear Stage 3</small></span>'}
                </button>
              </div>
              <button class="btn btn-secondary" id="btn-settings" type="button">SETTINGS</button>
            </div>
          </div>
        </div>
      `;
      document.getElementById('btn-play')?.addEventListener('click', () => this.startCampaignStage(nextStage));
      document.getElementById('btn-stages')?.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playUiClick();
        this.setScreen('STAGE_SELECT');
      });
      document.getElementById('btn-endless')?.addEventListener('click', () => {
        if (!endlessUnlocked) return;
        this.audio.unlock();
        this.audio.playUiClick();
        this.setScreen('ENDLESS_PICKER');
      });
      document.getElementById('btn-settings')?.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playUiClick();
        this.settingsReturnTo = 'MENU';
        this.setScreen('SETTINGS');
      });
      return;
    }

    if (screen === 'STAGE_SELECT') {
      const bands: Array<{ id: string; label: string; from: number; to: number }> = [
        { id: 'emerald', label: 'Emerald Sanctuary (1–8)', from: 1, to: 8 },
        { id: 'amber', label: 'Amber Cascade (9–16)', from: 9, to: 16 },
        { id: 'moonlit', label: 'Moonlit Canopy (17–24)', from: 17, to: 24 },
        { id: 'mastery', label: 'Emerald Mastery (25–32)', from: 25, to: 32 },
        { id: 'sovereign', label: 'Sovereign Crown (33–40)', from: 33, to: 40 },
      ];

      const groupsHtml = bands
        .map((b) => {
          const tiles = STAGES.filter((s) => s.id >= b.from && s.id <= b.to)
            .map((s) => {
              const unlocked = s.id <= this.save.u;
              const st = this.save.st[s.id - 1] || 0;
              const starsStr = unlocked
                ? `${'★'.repeat(st)}<span class="dim">${'★'.repeat(3 - st)}</span>`
                : '🔒';
              return `
                <button
                  class="stage-tile ${st > 0 ? 'cleared' : ''}"
                  data-stage="${s.id}"
                  type="button"
                  ${unlocked ? '' : 'disabled'}
                  aria-label="Stage ${s.id} ${s.name}${unlocked ? `, ${st} of 3 stars` : ' locked'}"
                >
                  <span class="stage-num tabular">${s.id}</span>
                  <span class="stage-stars" aria-hidden="true">${starsStr}</span>
                </button>
              `;
            })
            .join('');
          const biomeStars = STAGES.filter((s) => s.id >= b.from && s.id <= b.to).reduce(
            (acc, s) => acc + (this.save.st[s.id - 1] || 0),
            0,
          );
          const bandMaxStars = (b.to - b.from + 1) * 3;
          return `
            <section class="biome-group">
              <div class="biome-band-title">
                <span>${b.label}</span>
                <span class="tabular">${biomeStars} / ${bandMaxStars} ★</span>
              </div>
              <div class="stage-grid">${tiles}</div>
            </section>
          `;
        })
        .join('');

      this.overlayLayer.innerHTML = `
        <div class="modal-backdrop">
          <div class="panel wide" role="dialog" aria-modal="true" aria-labelledby="dlg-stage-select">
            <div class="panel-header">
              <div>
                <div class="panel-eyebrow tabular">${totalStars(this.save)} / ${MAX_STARS} STARS</div>
                <h2 class="panel-title" id="dlg-stage-select">Stage Select</h2>
              </div>
              <button class="btn btn-icon" id="btn-back" type="button" aria-label="Back to menu">BACK</button>
            </div>
            <div class="panel-scroll">${groupsHtml}</div>
          </div>
        </div>
      `;

      document.getElementById('btn-back')?.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playUiClick();
        this.setScreen('MENU');
      });
      this.overlayLayer.querySelectorAll<HTMLButtonElement>('[data-stage]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = Number(btn.dataset.stage || '1');
          this.startCampaignStage(id);
        });
      });
      return;
    }

    if (screen === 'ENDLESS_PICKER') {
      const swatches: Record<'emerald' | 'amber' | 'moonlit', string> = {
        emerald: 'linear-gradient(180deg,#32d196,#124933)',
        amber: 'linear-gradient(180deg,#f0a443,#5b3a16)',
        moonlit: 'linear-gradient(180deg,#6cd7e8,#123a44)',
      };
      const cards = ENDLESS_ARENAS.map(
        (a) => `
          <button class="arena-card" data-arena="${a.id}" type="button">
            <div class="arena-card-main">
              <div class="arena-swatch" style="background:${swatches[a.id]}" aria-hidden="true"></div>
              <div class="arena-card-copy">
                <div class="arena-card-title">${a.name}</div>
                <div class="arena-card-sub tabular">${BIOME_PALETTES[a.biome].name} · ${a.bumpers.length} Bumpers</div>
              </div>
            </div>
            <span class="arena-card-cta">PLAY <span aria-hidden="true">→</span></span>
          </button>
        `,
      ).join('');

      this.overlayLayer.innerHTML = `
        <div class="modal-backdrop">
          <div class="panel" role="dialog" aria-modal="true" aria-labelledby="dlg-endless-picker">
            <div class="panel-header">
              <div>
                <div class="panel-eyebrow tabular">BEST: ${formatNum(this.save.eb)} · WAVE ${this.save.ew}</div>
                <h2 class="panel-title" id="dlg-endless-picker">Endless Mode</h2>
              </div>
              <button class="btn btn-icon" id="btn-back" type="button" aria-label="Back to menu">BACK</button>
            </div>
            <p class="panel-sub">Select a starting sanctuary arena. Waves cycle biomes with escalating speed and Obsidian Shells.</p>
            <div class="panel-scroll">${cards}</div>
          </div>
        </div>
      `;

      document.getElementById('btn-back')?.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playUiClick();
        this.setScreen('MENU');
      });
      this.overlayLayer.querySelectorAll<HTMLButtonElement>('[data-arena]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const arenaId = (btn.dataset.arena || 'emerald') as 'emerald' | 'amber' | 'moonlit';
          this.startEndlessArena(arenaId);
        });
      });
      return;
    }

    if (screen === 'SETTINGS') {
      const { music, sfx, haptics, highContrast } = this.save.cfg;
      const ytAudio = playables.getAudioEnabled();
      this.overlayLayer.innerHTML = `
        <div class="modal-backdrop">
          <div class="panel" role="dialog" aria-modal="true" aria-labelledby="dlg-settings">
            <div class="panel-header">
              <h2 class="panel-title" id="dlg-settings">Settings</h2>
              <button class="btn btn-icon" id="btn-close-settings" type="button" aria-label="Close settings">DONE</button>
            </div>
            <div class="setting-row">
              <div class="setting-label">
                <span class="setting-name" id="lbl-music">Ambient Music</span>
                <span class="setting-desc" id="desc-music">Soft canopy drone &amp; chimes</span>
              </div>
              <button class="toggle-btn ${music ? 'on' : ''}" id="tog-music" type="button" aria-pressed="${music}" aria-labelledby="lbl-music tog-music" aria-describedby="desc-music">${music ? 'ON' : 'OFF'}</button>
            </div>
            <div class="setting-row">
              <div class="setting-label">
                <span class="setting-name" id="lbl-sfx">Sound Effects</span>
                <span class="setting-desc" id="desc-sfx">Ricochet brass &amp; marimba matches</span>
              </div>
              <button class="toggle-btn ${sfx ? 'on' : ''}" id="tog-sfx" type="button" aria-pressed="${sfx}" aria-labelledby="lbl-sfx tog-sfx" aria-describedby="desc-sfx">${sfx ? 'ON' : 'OFF'}</button>
            </div>
            <div class="setting-row">
              <div class="setting-label">
                <span class="setting-name" id="lbl-haptics">Haptics</span>
                <span class="setting-desc" id="desc-haptics">Subtle touch vibration pulses</span>
              </div>
              <button class="toggle-btn ${haptics ? 'on' : ''}" id="tog-haptics" type="button" aria-pressed="${haptics}" aria-labelledby="lbl-haptics tog-haptics" aria-describedby="desc-haptics">${haptics ? 'ON' : 'OFF'}</button>
            </div>
            <div class="setting-row">
              <div class="setting-label">
                <span class="setting-name" id="lbl-contrast">Glyph Contrast</span>
                <span class="setting-desc" id="desc-contrast">Thicken etched colorblind-safe glyphs</span>
              </div>
              <button class="toggle-btn ${highContrast ? 'on' : ''}" id="tog-contrast" type="button" aria-pressed="${highContrast}" aria-labelledby="lbl-contrast tog-contrast" aria-describedby="desc-contrast">${highContrast ? 'HIGH' : 'STD'}</button>
            </div>
            <div class="yt-audio-note" id="yt-audio-note">${
              ytAudio
                ? 'Master audio is controlled by YouTube&rsquo;s native mute button.'
                : 'YouTube audio is currently muted &mdash; game emits zero sound until unmuted.'
            }</div>
          </div>
        </div>
      `;

      const applyCfg = (focusId: string) => {
        this.audio.setPreferences(this.save.cfg.music, this.save.cfg.sfx);
        playables.scheduleSave(this.save, 500);
        this.renderOverlay('SETTINGS');
        const nextBtn = document.getElementById(focusId) as HTMLButtonElement | null;
        if (nextBtn) {
          const all = this.getFocusableButtons();
          const idx = all.indexOf(nextBtn);
          if (idx >= 0) this.focusIndex = idx;
          if (this.kbNavActive) this.applyFocusRing(all);
          else nextBtn.focus({ preventScroll: true });
        }
      };

      document.getElementById('tog-music')?.addEventListener('click', () => {
        this.audio.unlock();
        this.save.cfg.music = !this.save.cfg.music;
        applyCfg('tog-music');
      });
      document.getElementById('tog-sfx')?.addEventListener('click', () => {
        this.audio.unlock();
        this.save.cfg.sfx = !this.save.cfg.sfx;
        applyCfg('tog-sfx');
      });
      document.getElementById('tog-haptics')?.addEventListener('click', () => {
        this.audio.unlock();
        this.save.cfg.haptics = !this.save.cfg.haptics;
        applyCfg('tog-haptics');
      });
      document.getElementById('tog-contrast')?.addEventListener('click', () => {
        this.audio.unlock();
        this.save.cfg.highContrast = !this.save.cfg.highContrast;
        this.renderOnce();
        applyCfg('tog-contrast');
      });
      document.getElementById('btn-close-settings')?.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playUiClick();
        this.setScreen(this.settingsReturnTo);
      });
      return;
    }

    if (screen === 'PAUSE') {
      const mode = this.engine.getMode();
      const stageId = this.engine.getStageId();
      const stageName = mode === 'endless' ? 'Endless Mode' : `Stage ${stageId} · ${getStageById(stageId).name}`;
      this.overlayLayer.innerHTML = `
        <div class="modal-backdrop">
          <div class="panel" role="dialog" aria-modal="true" aria-labelledby="dlg-pause">
            <div class="panel-header">
              <div>
                <div class="panel-eyebrow">PAUSED</div>
                <h2 class="panel-title tabular" id="dlg-pause">${stageName}</h2>
              </div>
            </div>
            <button class="btn btn-primary" id="btn-resume" type="button">RESUME</button>
            <div class="btn-grid-2">
              <button class="btn btn-secondary" id="btn-restart" type="button">RESTART</button>
              <button class="btn btn-secondary" id="btn-pause-settings" type="button">SETTINGS</button>
            </div>
            <div class="btn-grid-2">
              <button class="btn btn-secondary" id="btn-pause-stages" type="button">STAGES</button>
              <button class="btn btn-secondary" id="btn-pause-menu" type="button">MENU</button>
            </div>
          </div>
        </div>
      `;

      document.getElementById('btn-resume')?.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playUiClick();
        this.resumeFromUserPause();
      });
      document.getElementById('btn-restart')?.addEventListener('click', () => {
        if (this.engine.getMode() === 'endless') {
          this.startEndlessArena(this.endlessStartArena);
        } else {
          this.startCampaignStage(this.engine.getStageId());
        }
      });
      document.getElementById('btn-pause-settings')?.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playUiClick();
        this.settingsReturnTo = 'PAUSE';
        this.setScreen('SETTINGS');
      });
      document.getElementById('btn-pause-stages')?.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playUiClick();
        this.engine.enterMenu();
        this.setScreen('STAGE_SELECT');
      });
      document.getElementById('btn-pause-menu')?.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playUiClick();
        this.engine.enterMenu();
        this.setScreen('MENU');
      });
      return;
    }

    if (screen === 'STAGE_CLEAR' && this.lastResult) {
      const r = this.lastResult;
      const stage = getStageById(r.stageId);
      const starIcons = [1, 2, 3]
        .map((n) => `<span class="${n <= r.stars ? 'star-on' : 'star-off'}" aria-hidden="true">★</span>`)
        .join('');
      this.overlayLayer.innerHTML = `
        <div class="modal-backdrop">
          <div class="panel" role="dialog" aria-modal="true" aria-labelledby="dlg-stage-clear" style="text-align:center">
            <div class="panel-eyebrow tabular">STAGE ${r.stageId} CLEARED</div>
            <h2 class="panel-title" id="dlg-stage-clear">${stage.name}</h2>
            <div class="stars-row" role="img" aria-label="${r.stars} of 3 stars">${starIcons}</div>
            ${r.isNewBest ? '<span class="new-best-badge">New Best Score</span>' : ''}
            <div class="stats-grid">
              <div class="stat-box">
                <span class="stat-label">Score</span>
                <span class="stat-val tabular">${formatNum(r.score)}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">Clear Bonus</span>
                <span class="stat-val tabular">+${formatNum(r.clearBonus + r.unusedSocketBonus)}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">Bank Shots</span>
                <span class="stat-val tabular">${r.banks}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">Max Chain</span>
                <span class="stat-val tabular">×${Math.max(1, r.maxChain)}</span>
              </div>
            </div>
            <button class="btn btn-primary" id="btn-next" type="button">NEXT STAGE</button>
            <div class="btn-grid-2">
              <button class="btn btn-secondary" id="btn-replay" type="button">REPLAY</button>
              <button class="btn btn-secondary" id="btn-stages" type="button">STAGES</button>
            </div>
            <button class="btn btn-secondary" id="btn-menu" type="button">MENU</button>
          </div>
        </div>
      `;

      document.getElementById('btn-next')?.addEventListener('click', () => this.startCampaignStage(Math.min(STAGE_COUNT, r.stageId + 1)));
      document.getElementById('btn-replay')?.addEventListener('click', () => this.startCampaignStage(r.stageId));
      document.getElementById('btn-stages')?.addEventListener('click', () => {
        this.engine.enterMenu();
        this.setScreen('STAGE_SELECT');
      });
      document.getElementById('btn-menu')?.addEventListener('click', () => {
        this.engine.enterMenu();
        this.setScreen('MENU');
      });
      return;
    }

    if (screen === 'CAMPAIGN_COMPLETE' && this.lastResult) {
      const r = this.lastResult;
      const total = computeBestTotalScore(this.save);
      this.overlayLayer.innerHTML = `
        <div class="modal-backdrop">
          <div class="panel" role="dialog" aria-modal="true" aria-labelledby="dlg-campaign-complete" style="text-align:center">
            <div style="display:flex;justify-content:center">${LOTUS_SVG}</div>
            <span class="mastery-badge tabular">${STAGE_COUNT} / ${STAGE_COUNT} STAGES CLEARED</span>
            <h2 class="panel-title" id="dlg-campaign-complete">Sanctuary Mastered</h2>
            <p class="panel-sub">Every mossy arch, golden cascade, moonlit coil, and sovereign crown has been conquered.</p>
            <div class="stats-grid">
              <div class="stat-box">
                <span class="stat-label">Total Stars</span>
                <span class="stat-val tabular">${totalStars(this.save)} / ${MAX_STARS}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">Best Total Score</span>
                <span class="stat-val tabular">${formatNum(total)}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">Stage ${STAGE_COUNT}</span>
                <span class="stat-val tabular">${formatNum(r.score)}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">Lifetime Banks</span>
                <span class="stat-val tabular">${formatNum(this.save.stats.banks)}</span>
              </div>
            </div>
            <button class="btn btn-primary" id="btn-endless" type="button">ENDLESS MODE</button>
            <div class="btn-grid-2">
              <button class="btn btn-secondary" id="btn-stages" type="button">STAGE SELECT</button>
              <button class="btn btn-secondary" id="btn-replay" type="button">REPLAY ${STAGE_COUNT}</button>
            </div>
          </div>
        </div>
      `;

      document.getElementById('btn-endless')?.addEventListener('click', () => {
        this.engine.enterMenu();
        this.setScreen('ENDLESS_PICKER');
      });
      document.getElementById('btn-stages')?.addEventListener('click', () => {
        this.engine.enterMenu();
        this.setScreen('STAGE_SELECT');
      });
      document.getElementById('btn-replay')?.addEventListener('click', () => this.startCampaignStage(STAGE_COUNT));
      return;
    }

    if (screen === 'GAME_OVER' && this.lastResult) {
      const r = this.lastResult;
      const isEndless = r.mode === 'endless';
      this.overlayLayer.innerHTML = `
        <div class="modal-backdrop">
          <div class="panel" role="dialog" aria-modal="true" aria-labelledby="dlg-game-over" style="text-align:center">
            <div class="panel-eyebrow" style="color:var(--coral-warn)">VORTEX BREACHED</div>
            <h2 class="panel-title tabular" id="dlg-game-over">${isEndless ? `Wave ${r.wave}` : `Stage ${r.stageId}`}</h2>
            ${r.isNewBest && isEndless ? '<span class="new-best-badge">New Endless Record</span>' : ''}
            <div class="stats-grid">
              <div class="stat-box">
                <span class="stat-label">Score</span>
                <span class="stat-val tabular">${formatNum(r.score)}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">${isEndless ? 'Best Endless' : 'Progress'}</span>
                <span class="stat-val tabular">${isEndless ? formatNum(r.bestScore) : `${r.progressPct}%`}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">Bank Shots</span>
                <span class="stat-val tabular">${r.banks}</span>
              </div>
              <div class="stat-box">
                <span class="stat-label">Max Chain</span>
                <span class="stat-val tabular">×${Math.max(1, r.maxChain)}</span>
              </div>
            </div>
            <button class="btn btn-primary" id="btn-retry" type="button">RETRY</button>
            <div class="btn-grid-2">
              <button class="btn btn-secondary" id="btn-alt" type="button">${isEndless ? 'ARENAS' : 'STAGES'}</button>
              <button class="btn btn-secondary" id="btn-menu" type="button">MENU</button>
            </div>
          </div>
        </div>
      `;

      document.getElementById('btn-retry')?.addEventListener('click', () => {
        if (isEndless) {
          this.startEndlessArena(this.endlessStartArena);
        } else {
          this.startCampaignStage(r.stageId);
        }
      });
      document.getElementById('btn-alt')?.addEventListener('click', () => {
        this.engine.enterMenu();
        this.setScreen(isEndless ? 'ENDLESS_PICKER' : 'STAGE_SELECT');
      });
      document.getElementById('btn-menu')?.addEventListener('click', () => {
        this.engine.enterMenu();
        this.setScreen('MENU');
      });
    }
  }
}

new CanopyApp();
