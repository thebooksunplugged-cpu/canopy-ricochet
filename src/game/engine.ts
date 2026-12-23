import { STAGE_COUNT } from '../sdk/save';
import { SoundEngine } from './audio';
import {
  buildBumperRuntime,
  closestPointOnSegment,
  computeAimPreview,
  getConvertTargetIndices,
  getStrikeTargetIndices,
  getZapTargetIndices,
  reflectDirection,
} from './raycast';
import type { RenderState } from './renderer';
import { SplinePath } from './spline';
import { ENDLESS_ARENAS, getEndlessWaveConfig, getStageById } from './stages';
import {
  ARENA_H,
  ARENA_W,
  BARREL_GUARD_TIME,
  BLAST_RADIUS,
  BiomeId,
  BumperRuntime,
  CHARGE_MAX,
  ChainOrb,
  ChargeWisp,
  ENDLESS_BREATHER_TIME,
  FREEZE_DURATION,
  FREEZE_EXTEND,
  FloatingPopup,
  HIT_DIST,
  HudSnapshot,
  INSERT_EASE_TIME,
  MAX_BOUNCES,
  MAX_PARTICLES,
  MAX_POPUPS,
  MAX_WISPS,
  ORB_COLORS,
  OrbColor,
  POWERUP_SPECS,
  Particle,
  PauseFlags,
  PowerBeamFx,
  PowerUpBadge,
  PowerUpType,
  Projectile,
  REWIND_DIST,
  REWIND_DURATION,
  S_ORB,
  SHOT_HIT_RADIUS,
  SHOT_SPEED,
  SHOT_SUBSTEPS,
  STAGE_CLEAR_ANIM,
  STRIKE_COUNT,
  StageResultStats,
  TOUCH_EPS,
  TRACK_PU_LIFETIME,
  TRACK_PU_WARN,
  TurretAmmo,
  Vec2,
  VORTEX_BREACH_ANIM,
} from './types';

export interface EngineCallbacks {
  onStageClear(stats: StageResultStats): void;
  onGameOver(stats: StageResultStats): void;
  onPowerUpSeen(type: PowerUpType): void;
  onBankMatch(): void;
  onMaxChain(chain: number): void;
  onHudUpdate(hud: HudSnapshot): void;
  shouldAllowHaptics(): boolean;
  isHighContrast(): boolean;
  getSeenPowerUpsMask(): number;
  getStageBestScore(stageId: number): number;
  getEndlessBestScore(): number;
}

const ALL_POWERUPS: readonly PowerUpType[] = [
  'blast',
  'freeze',
  'rewind',
  'prism',
  'pierce',
  'convert',
  'zap',
  'strike',
];
// Guarantees a gratifying match-3 on shot 1 and shot 2 during Stage 1 onboarding.
const STAGE1_OPENING_COLORS: readonly OrbColor[] = [0, 0, 1, 1, 2, 2];

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - (1 - c) * (1 - c) * (1 - c);
}

/**
 * Core deterministic 60 Hz gameplay simulation for Canopy Ricochet.
 * Zero DOM dependencies, zero browser storage, zero Page Visibility listeners.
 */
export class GameEngine {
  readonly audio: SoundEngine;
  private cb: EngineCallbacks;

  private mode: 'campaign' | 'endless' = 'campaign';
  private stageId = 1;
  private stageName = '';
  private biome: BiomeId = 'emerald';
  private endlessArenaIdx = 0;
  private wave = 1;

  private spline: SplinePath;
  private bumpers: BumperRuntime[] = [];
  private turretPos: Vec2 = { x: 360, y: 525 };

  private colorCount: 3 | 4 | 5 = 3;
  private armorRatio = 0;
  private totalOrbs = 32;
  private remainingToSpawn = 32;
  private introRatio = 0.28;
  private baseSpeed = 28;
  private target2 = 4500;
  private target3 = 7500;
  private powerUpInterval = 20;

  private orbs: ChainOrb[] = [];
  private nextUid = 1;
  private lastSpawnColor: OrbColor = 0;
  private consecutiveSpawnColor = 0;
  private spawnedCount = 0;
  private lastSpawnedArmored = false;

  private shotSlot: TurretAmmo | null = null;
  private reserveSlot: TurretAmmo | null = null;
  private sockets: [PowerUpType | null, PowerUpType | null] = [null, null];
  private armedSocket: 0 | 1 | null = null;
  private aimAngle = -Math.PI * 0.5;
  private recoilOffset = 0;
  private fireCooldown = 0;
  private barrelGuardTimer = 0;

  private charge = 0;
  private chargeFlashTimer = 0;
  private lotusPulseTimer = 0;

  private retractedOrbs: ChainOrb[] = [];
  private projectiles: Projectile[] = [];
  private particles: Particle[] = [];
  private popups: FloatingPopup[] = [];
  private wisps: ChargeWisp[] = [];
  private fxList: PowerBeamFx[] = [];

  private score = 0;
  private chainLevel = 0;
  private activeBankMult = 1.0;
  private runBanks = 0;
  private runMaxChain = 0;
  private lastClearedS = 0;

  private introDone = false;
  private freezeTimer = 0;
  private rewindTimer = 0;
  private rewindSpeedPerSec = 0;
  private powerUpSpawnTimer = 8;
  private scriptedStage1BlastDone = false;
  private stageDebutSpawned = false;

  private hitstopTimer = 0;
  private shakeTimer = 0;
  private shakeDuration = 0.16;
  private shakeMag = 0;
  private shakeX = 0;
  private shakeY = 0;

  private hintActive = false;
  private hintTimer = 0;
  private hintElapsed = 0;
  private hintAngle = -Math.PI * 0.72;
  private badge: PowerUpBadge | null = null;

  private time = 0;
  private hudThrottle = 0;
  private dangerTickTimer = 0;
  private endingState: 'none' | 'breach' | 'clear_anim' | 'cleared' | 'breather' = 'none';
  private endingTimer = 0;
  private clearPetalTimer = 0;
  private breachSpeed = 0;
  private breachAfterTimer = 0;
  private breachSwallowCount = 0;
  private breachProgressPctSnapshot = 0;
  private activeRun = false;
  private inMenuBackground = true;
  private reducedMotionQuery: MediaQueryList | null = null;

  readonly pauseFlags: PauseFlags = { user: false, system: false };

  constructor(audio: SoundEngine, callbacks: EngineCallbacks) {
    this.audio = audio;
    this.cb = callbacks;
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      try {
        this.reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      } catch {
        this.reducedMotionQuery = null;
      }
    }

    // Pre-allocate object pools to keep peak JS heap tiny and avoid GC pauses.
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false, x: 0, y: 0, vx: 0, vy: 0, size: 4, alpha: 1,
        life: 0, maxLife: 1, color: '#fff', stroke: '', kind: 'dot',
        rot: 0, vRot: 0, drag: 0.94, gravity: 0,
      });
    }
    for (let i = 0; i < MAX_POPUPS; i++) {
      this.popups.push({
        active: false, x: 0, y: 0, vy: -40, text: '', subText: '',
        color: '#fff', life: 0, maxLife: 1, scale: 1,
      });
    }
    for (let i = 0; i < MAX_WISPS; i++) {
      this.wisps.push({
        active: false, startX: 0, startY: 0, ctrlX: 0, ctrlY: 0,
        x: 0, y: 0, prevX: 0, prevY: 0, color: '#FFE48E', life: 0, maxLife: 0.48, size: 4,
      });
    }

    // Seed initial Stage 1 spline as animated menu backdrop.
    const s1 = getStageById(1);
    this.spline = new SplinePath(s1.controlPoints, 1.0);
    this.bumpers = s1.bumpers.map(buildBumperRuntime);
    this.turretPos = { ...s1.turret };
    this.setupMenuBackdrop();
  }

  private setupMenuBackdrop(): void {
    this.inMenuBackground = true;
    this.activeRun = false;
    this.endingState = 'none';
    const s1 = getStageById(1);
    this.stageId = 1;
    this.stageName = s1.name;
    this.biome = s1.biome;
    this.spline = new SplinePath(s1.controlPoints, 1.0);
    this.bumpers = s1.bumpers.map(buildBumperRuntime);
    this.turretPos = { ...s1.turret };
    this.orbs = [];
    this.projectiles = [];
    this.clearVfx();
    for (let i = 0; i < 16; i++) {
      const s = 120 + i * S_ORB;
      this.orbs.push({
        uid: this.nextUid++,
        color: (i % 4) as OrbColor,
        s,
        visS: s,
        easeFromS: s,
        easeTimer: 0,
        armor: 0,
        powerUp: null,
        powerUpTimer: 0,
        powerUpWarnedSec: 0,
        shimmerTimer: 0,
        magnetic: false,
        rollSeed: Math.random() * 0.4,
      });
    }
    this.audio.setGameplayActive(false);
  }

  enterMenu(): void {
    this.pauseFlags.user = false;
    this.audio.setPaused(this.isPaused());
    this.setupMenuBackdrop();
  }

  loadStage(stageId: number): void {
    const def = getStageById(stageId);
    this.mode = 'campaign';
    this.stageId = def.id;
    this.stageName = def.name;
    this.biome = def.biome;
    this.wave = 1;
    this.colorCount = def.colors;
    this.armorRatio = def.armorRatio;
    this.totalOrbs = def.totalOrbs;
    this.introRatio = def.introRatio;
    this.baseSpeed = def.baseSpeed;
    this.target2 = def.target2;
    this.target3 = def.target3;
    this.powerUpInterval = 20 + (def.id % 5);

    this.spline = new SplinePath(def.controlPoints, 1.0);
    this.bumpers = def.bumpers.map(buildBumperRuntime);
    this.turretPos = { ...def.turret };

    this.score = 0;
    this.sockets = [null, null];
    this.armedSocket = null;
    this.charge = 0;
    this.chargeFlashTimer = 0;
    this.runBanks = 0;
    this.runMaxChain = 0;
    this.scriptedStage1BlastDone = false;
    this.stageDebutSpawned = false;

    this.resetWaveCommon();

    // Gentle Stage 1 onboarding aim sweep hint (canceled immediately on any user input).
    if (def.id === 1) {
      this.hintActive = true;
      this.hintElapsed = 0;
      this.hintTimer = 0;
      this.hintAngle = -Math.PI * 0.72;
    } else {
      this.hintActive = false;
      this.hintTimer = 0;
    }

    this.audio.setBiome(this.biome);
    this.audio.setGameplayActive(true);
    this.emitHud();
  }

  startEndless(arenaId: 'emerald' | 'amber' | 'moonlit'): void {
    const idx = Math.max(0, ENDLESS_ARENAS.findIndex((a) => a.id === arenaId));
    this.mode = 'endless';
    this.endlessArenaIdx = idx;
    this.wave = 1;
    this.score = 0;
    this.sockets = [null, null];
    this.armedSocket = null;
    this.charge = 0;
    this.chargeFlashTimer = 0;
    this.runBanks = 0;
    this.runMaxChain = 0;
    this.hintActive = false;
    this.hintTimer = 0;
    this.scriptedStage1BlastDone = true;

    this.loadEndlessWave(1);
    this.audio.setGameplayActive(true);
    this.emitHud();
  }

  private loadEndlessWave(wave: number): void {
    const arena = ENDLESS_ARENAS[(this.endlessArenaIdx + wave - 1) % ENDLESS_ARENAS.length];
    const cfg = getEndlessWaveConfig(wave);
    this.wave = wave;
    this.stageId = arena.id === 'emerald' ? 5 : arena.id === 'amber' ? 14 : 20;
    this.stageName = arena.name;
    this.biome = arena.biome;
    this.colorCount = cfg.colors;
    this.armorRatio = cfg.armorRatio;
    this.totalOrbs = cfg.waveOrbs;
    this.introRatio = 0.25;
    this.baseSpeed = cfg.baseSpeed;
    this.target2 = 0;
    this.target3 = 0;
    this.powerUpInterval = cfg.powerUpInterval;

    this.spline = new SplinePath(arena.controlPoints, 1.0);
    this.bumpers = arena.bumpers.map(buildBumperRuntime);
    this.turretPos = { ...arena.turret };

    this.resetWaveCommon();
    this.audio.setBiome(this.biome);
  }

  private resetWaveCommon(): void {
    this.inMenuBackground = false;
    this.activeRun = true;
    this.endingState = 'none';
    this.endingTimer = 0;
    this.breachSpeed = 0;
    this.breachAfterTimer = 0;
    this.breachSwallowCount = 0;
    this.breachProgressPctSnapshot = 0;
    this.lotusPulseTimer = 0;
    this.orbs = [];
    this.retractedOrbs = [];
    this.projectiles = [];
    this.remainingToSpawn = this.totalOrbs;
    this.spawnedCount = 0;
    this.consecutiveSpawnColor = 0;
    this.lastSpawnedArmored = false;
    this.lastClearedS = 0;
    this.chainLevel = 0;
    this.activeBankMult = 1.0;
    this.introDone = false;
    this.freezeTimer = 0;
    this.rewindTimer = 0;
    const isDebutStage = this.mode === 'campaign' && (this.stageId === 1 || this.stageId === 9 || this.stageId === 11 || this.stageId === 17 || this.stageId === 19);
    this.powerUpSpawnTimer = isDebutStage ? 5.5 : 10.5;
    this.fireCooldown = 0;
    this.barrelGuardTimer = 0;
    this.recoilOffset = 0;
    this.hitstopTimer = 0;
    this.shakeTimer = 0;
    this.shakeDuration = 0.16;
    this.shakeMag = 0;
    this.shakeX = 0;
    this.shakeY = 0;
    this.badge = null;
    this.clearVfx();

    // Seed initial opening orb & turret slots cleanly from stage palette.
    this.spawnSingleOrbAtGate();
    if (this.mode === 'campaign' && this.stageId === 1) {
      this.shotSlot = { color: 0, isPrism: false, shimmerTimer: 0 };
      this.reserveSlot = { color: 1, isPrism: false, shimmerTimer: 0 };
    } else {
      this.shotSlot = { color: this.pickStageColor(), isPrism: false, shimmerTimer: 0 };
      this.reserveSlot = { color: this.pickStageColor(), isPrism: false, shimmerTimer: 0 };
    }
    this.pauseFlags.user = false;
    this.audio.setPaused(this.isPaused());
  }

  private clearVfx(): void {
    for (let i = 0; i < this.particles.length; i++) this.particles[i].active = false;
    for (let i = 0; i < this.popups.length; i++) this.popups[i].active = false;
    for (let i = 0; i < this.wisps.length; i++) this.wisps[i].active = false;
    this.fxList = [];
  }

  isPaused(): boolean {
    return this.pauseFlags.user || this.pauseFlags.system;
  }

  setPauseUser(paused: boolean): void {
    this.pauseFlags.user = paused;
    this.audio.setPaused(this.isPaused());
  }

  setPauseSystem(paused: boolean): void {
    this.pauseFlags.system = paused;
    this.audio.setPaused(this.isPaused());
  }

  getStageId(): number {
    return this.stageId;
  }

  getMode(): 'campaign' | 'endless' {
    return this.mode;
  }

  getTurretPos(): Vec2 {
    return this.turretPos;
  }

  getSockets(): readonly [PowerUpType | null, PowerUpType | null] {
    return this.sockets;
  }

  getAimAngle(): number {
    return this.aimAngle;
  }

  cancelOnboardingHint(): void {
    if (this.hintActive || this.hintTimer > 0) {
      this.hintActive = false;
      this.hintTimer = 0;
    }
  }

  setAimAngle(angle: number): void {
    this.aimAngle = angle;
    this.cancelOnboardingHint();
  }

  rotateAim(deltaRad: number): void {
    this.aimAngle += deltaRad;
    this.cancelOnboardingHint();
  }

  setAimTarget(arenaX: number, arenaY: number): void {
    const dx = arenaX - this.turretPos.x;
    const dy = arenaY - this.turretPos.y;
    if (dx * dx + dy * dy > 16) {
      this.aimAngle = Math.atan2(dy, dx);
      this.cancelOnboardingHint();
    }
  }

  swap(): boolean {
    if (!this.activeRun || this.isPaused() || this.endingState !== 'none') return false;
    if (!this.shotSlot || !this.reserveSlot) return false;
    this.cancelOnboardingHint();
    if (this.armedSocket !== null) {
      this.armedSocket = null;
    }
    const tmp = this.shotSlot;
    this.shotSlot = this.reserveSlot;
    this.reserveSlot = tmp;
    this.audio.playSwap();
    return true;
  }

  toggleSocket(idx: 0 | 1): boolean {
    if (!this.activeRun || this.isPaused() || this.endingState !== 'none') return false;
    this.cancelOnboardingHint();
    if (!this.sockets[idx]) return false;
    if (this.armedSocket === idx) {
      this.armedSocket = null;
      this.audio.playSocketToggle(false);
    } else {
      this.armedSocket = idx;
      this.audio.playSocketToggle(true);
    }
    this.emitHud();
    return true;
  }

  fire(): boolean {
    if (!this.activeRun || this.isPaused() || this.endingState !== 'none') return false;
    this.cancelOnboardingHint();

    // Accidental-fire guard after a Prism Core is auto-loaded into the barrel.
    if (this.barrelGuardTimer > 0) return false;

    const headS = this.orbs.length > 0 ? this.orbs[this.orbs.length - 1].s : 0;
    const canShoot = headS >= 0.12 * this.spline.length || this.introDone;
    if (!canShoot) return false;

    // Instant-cast non-projectile armed power-ups (Stasis Pulse, Tide Rewind, Canopy Strike, Sunbeam Piercer).
    if (this.armedSocket !== null) {
      const pu = this.sockets[this.armedSocket];
      if (pu === 'freeze') {
        this.sockets[this.armedSocket] = null;
        this.armedSocket = null;
        this.activateFreeze(FREEZE_DURATION);
        this.deliverDeferredChargeReward();
        this.emitHud();
        return true;
      }
      if (pu === 'rewind') {
        this.sockets[this.armedSocket] = null;
        this.armedSocket = null;
        this.activateRewind();
        this.deliverDeferredChargeReward();
        this.emitHud();
        return true;
      }
      if (pu === 'strike') {
        this.sockets[this.armedSocket] = null;
        this.armedSocket = null;
        this.activateCanopyStrike();
        this.deliverDeferredChargeReward();
        this.emitHud();
        return true;
      }
      if (pu === 'pierce') {
        this.sockets[this.armedSocket] = null;
        this.armedSocket = null;
        this.activateSunbeamPierce();
        this.deliverDeferredChargeReward();
        this.emitHud();
        return true;
      }
    }

    if (this.fireCooldown > 0 || this.projectiles.length >= 2 || !this.shotSlot) return false;

    let powerUp: PowerUpType | null = null;
    let isPrism = this.shotSlot.isPrism;
    const color = this.shotSlot.color;

    if (this.armedSocket !== null) {
      const pu = this.sockets[this.armedSocket];
      if (pu === 'blast' || pu === 'convert' || pu === 'zap') {
        powerUp = pu;
        this.sockets[this.armedSocket] = null;
        this.armedSocket = null;
      } else if (pu === 'prism') {
        isPrism = true;
        this.sockets[this.armedSocket] = null;
        this.armedSocket = null;
      }
    }

    const muzzleDist = 30;
    const mx = this.turretPos.x + Math.cos(this.aimAngle) * muzzleDist;
    const my = this.turretPos.y + Math.sin(this.aimAngle) * muzzleDist;

    this.projectiles.push({
      x: mx,
      y: my,
      vx: Math.cos(this.aimAngle) * SHOT_SPEED,
      vy: Math.sin(this.aimAngle) * SHOT_SPEED,
      color,
      powerUp,
      isPrism,
      bounces: 0,
      lastBumperId: -1,
      age: 0,
      trail: [{ x: mx, y: my }],
    });

    const muzzleColor = powerUp
      ? POWERUP_SPECS[powerUp].glow
      : isPrism
        ? '#FFF4B8'
        : ORB_COLORS[color].light;
    this.spawnRing(mx, my, 18, muzzleColor, 0.2);
    this.spawnBurst(mx, my, muzzleColor, 5, 'spark');

    this.recoilOffset = 8;
    this.fireCooldown = 0.14;
    this.audio.playFire();

    // Advance ammo queue only when firing a real barrel orb (not a socket-armed Blast/Convert/Zap/Prism).
    const isSocketShot = powerUp === 'blast' || powerUp === 'convert' || powerUp === 'zap' || (isPrism && !this.shotSlot.isPrism);
    if (!isSocketShot) {
      this.shotSlot = this.reserveSlot ?? { color: this.pickPlayableColor(), isPrism: false, shimmerTimer: 0 };
      this.reserveSlot = { color: this.pickPlayableColor(), isPrism: false, shimmerTimer: 0 };
    }

    this.deliverDeferredChargeReward();
    this.emitHud();
    return true;
  }

  private activateFreeze(duration: number): void {
    this.freezeTimer = Math.min(FREEZE_DURATION + 6, Math.max(this.freezeTimer, 0) + duration);
    this.audio.playFreeze();
    this.spawnRing(this.turretPos.x, this.turretPos.y, 64, '#8CF3FA', 0.48);
    this.spawnPopup(this.turretPos.x, this.turretPos.y - 68, 'FREEZE!', `+${Math.round(duration)}s`, '#9CF5FA', 1.0);
    this.haptic(18);
  }

  private activateRewind(): void {
    this.rewindTimer = REWIND_DURATION;
    this.rewindSpeedPerSec = REWIND_DIST / REWIND_DURATION;
    this.audio.playRewind();
    this.spawnRing(this.turretPos.x, this.turretPos.y, 58, '#6BF2C2', 0.42);
    if (this.orbs.length > 0) {
      const head = this.orbs[this.orbs.length - 1];
      const hp = this.spline.getPointAt(Math.max(0, head.visS));
      this.spawnRing(hp.x, hp.y, 44, '#6BF2C2', 0.45);
      this.spawnBurst(hp.x, hp.y, '#8CF3FA', 10, 'spark');
    }
    this.spawnPopup(this.turretPos.x, this.turretPos.y - 68, 'REWIND!', '', '#6BF2C2', 1.0);
    this.haptic(20);
  }

  tick(dt: number): void {
    if (this.isPaused()) return;
    this.time += dt;

    // Gentle living animation on the title menu canvas.
    if (this.inMenuBackground) {
      this.tickMenuBackdrop(dt);
      return;
    }

    // Decay transient visual timers.
    if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    if (this.barrelGuardTimer > 0) this.barrelGuardTimer = Math.max(0, this.barrelGuardTimer - dt);
    if (this.recoilOffset > 0) this.recoilOffset = Math.max(0, this.recoilOffset - dt * 52);
    if (this.chargeFlashTimer > 0) this.chargeFlashTimer = Math.max(0, this.chargeFlashTimer - dt);
    if (this.lotusPulseTimer > 0) this.lotusPulseTimer = Math.max(0, this.lotusPulseTimer - dt);
    if (this.badge) {
      this.badge.timer -= dt;
      if (this.badge.timer <= 0) this.badge = null;
    }
    if (this.shotSlot && this.shotSlot.shimmerTimer > 0) this.shotSlot.shimmerTimer = Math.max(0, this.shotSlot.shimmerTimer - dt);
    if (this.reserveSlot && this.reserveSlot.shimmerTimer > 0) this.reserveSlot.shimmerTimer = Math.max(0, this.reserveSlot.shimmerTimer - dt);

    for (let i = 0; i < this.bumpers.length; i++) {
      if (this.bumpers[i].springTimer > 0) this.bumpers[i].springTimer = Math.max(0, this.bumpers[i].springTimer - dt);
      if (this.bumpers[i].flashTimer > 0) this.bumpers[i].flashTimer = Math.max(0, this.bumpers[i].flashTimer - dt);
    }

    // Screen shake decay (normalized by actual duration so peak never overshoots).
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const frac = this.shakeTimer > 0 ? this.shakeMag * (this.shakeTimer / this.shakeDuration) : 0;
      this.shakeX = (Math.random() - 0.5) * 2 * frac;
      this.shakeY = (Math.random() - 0.5) * 2 * frac;
    } else {
      this.shakeX = 0;
      this.shakeY = 0;
      this.shakeMag = 0;
    }

    this.updateParticles(dt);
    this.updatePopups(dt);
    this.updateWisps(dt);
    for (let i = this.fxList.length - 1; i >= 0; i--) {
      this.fxList[i].life += dt;
      if (this.fxList[i].life >= this.fxList[i].maxLife) {
        this.fxList.splice(i, 1);
      }
    }

    // Handle Endless wave breather transition.
    if (this.endingState === 'breather') {
      this.endingTimer -= dt;
      if (this.endingTimer <= 0) {
        this.loadEndlessWave(this.wave + 1);
        this.emitHud();
      }
      return;
    }

    // Handle brisk Stage Clear golden wave sweep & Sun-Lotus petal celebration.
    if (this.endingState === 'clear_anim') {
      this.endingTimer += dt;
      this.clearPetalTimer -= dt;
      if (this.clearPetalTimer <= 0) {
        this.clearPetalTimer = 0.14;
        this.spawnBurst(this.turretPos.x, this.turretPos.y, '#FFE48E', 5, 'petal');
        this.spawnBurst(this.turretPos.x, this.turretPos.y, '#FFF8D6', 3, 'spark');
      }
      if (this.endingTimer >= STAGE_CLEAR_ANIM) {
        this.endingState = 'cleared';
        this.activeRun = false;
        this.audio.setGameplayActive(false);
        this.cb.onStageClear(this.buildResultStats(true));
      }
      return;
    }

    // Handle sequential track-following Vortex Breach swallow animation.
    if (this.endingState === 'breach') {
      this.endingTimer += dt;
      const L = this.spline.length;
      if (this.orbs.length > 0) {
        const tailS = this.orbs[0].s;
        const accel = this.breachSpeed + dt * 2200;
        const timeLeft = Math.max(0.28, 1.55 - this.endingTimer);
        const catchup = (L - tailS + 64) / timeLeft;
        this.breachSpeed = Math.min(3600, Math.max(accel, catchup));
        const step = this.breachSpeed * dt;
        for (let i = 0; i < this.orbs.length; i++) {
          const o = this.orbs[i];
          o.s += step;
          o.easeTimer = 0;
          o.visS = o.s;
          o.magnetic = false;
        }
        const sinkPt = this.spline.getPointAt(L);
        while (this.orbs.length > 0 && this.orbs[this.orbs.length - 1].s >= L + 4) {
          const swallowed = this.orbs.pop()!;
          this.breachSwallowCount++;
          if (this.breachSwallowCount % 2 === 1 || this.orbs.length === 0) {
            this.spawnBurst(sinkPt.x, sinkPt.y, ORB_COLORS[swallowed.color].fill, 3, 'dot');
          }
          if (this.breachSwallowCount % 5 === 1) {
            this.spawnRing(sinkPt.x, sinkPt.y, 26, '#FF6A5C', 0.28);
          }
        }
      } else {
        this.breachAfterTimer += dt;
      }

      if (
        (this.orbs.length === 0 && this.breachAfterTimer >= 0.28) ||
        this.endingTimer >= VORTEX_BREACH_ANIM
      ) {
        this.endingState = 'none';
        this.activeRun = false;
        this.audio.setGameplayActive(false);
        this.cb.onGameOver(this.buildResultStats(false));
      }
      return;
    }

    if (!this.activeRun || this.endingState === 'cleared') return;

    // Brief hitstop freezes chain & projectile motion for crisp tactile punch.
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return;
    }

    // Stage 1 gentle aim sweep hint timeline (0.9s -> 4.6s).
    if (this.hintActive) {
      this.hintElapsed += dt;
      if (this.hintElapsed >= 0.9 && this.hintElapsed <= 4.6) {
        this.hintTimer = Math.min(1.0, 4.6 - this.hintElapsed, (this.hintElapsed - 0.9) * 3.0);
        // Aim softly across Stage 1 left bumper to demonstrate ricochet deflection visually.
        const b = this.bumpers[0];
        const baseA = Math.atan2(b.cy - this.turretPos.y, b.cx - this.turretPos.x);
        this.hintAngle = baseA + Math.sin((this.hintElapsed - 0.9) * 2.1) * 0.13;
      } else if (this.hintElapsed > 4.6) {
        this.hintActive = false;
        this.hintTimer = 0;
      }
    }

    // Update orb visual insertion easing & track power-up countdown timers.
    this.updateOrbTimers(dt);

    // Move projectiles with 4x substepping (zero tunneling!).
    this.updateProjectiles(dt);

    // Chain movement: Rewind, Intro Rush, Forward Drive, Magnetic Rollback.
    this.updateChainMotion(dt);

    // Spawn new orbs cleanly behind gate whenever orb[0].s >= S_ORB.
    this.trySpawnNextOrb();

    // Embedded track power-up spawn pacing (max 1 active at once).
    this.updatePowerUpSpawning(dt);

    // Check Win / Loss conditions.
    this.checkEndConditions();

    // Throttled HUD updates (~12 Hz avoids DOM thrashing while staying crisp).
    this.hudThrottle -= dt;
    if (this.hudThrottle <= 0) {
      this.hudThrottle = 0.08;
      this.emitHud();
    }
  }

  private tickMenuBackdrop(dt: number): void {
    const speed = 26;
    const L = this.spline.length;
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i];
      o.s += speed * dt;
      if (o.s > L - 40) {
        o.s = 40;
      }
      o.visS = o.s;
    }
  }

  private updateOrbTimers(dt: number): void {
    for (let i = 0; i < this.orbs.length; i++) {
      const orb = this.orbs[i];
      if (orb.easeTimer > 0) {
        orb.easeTimer = Math.max(0, orb.easeTimer - dt);
        const t = 1 - orb.easeTimer / INSERT_EASE_TIME;
        orb.visS = orb.easeFromS + (orb.s - orb.easeFromS) * easeOutCubic(t);
      } else {
        orb.visS = orb.s;
      }
      if (orb.shimmerTimer > 0) orb.shimmerTimer = Math.max(0, orb.shimmerTimer - dt);
      if (orb.clackTimer && orb.clackTimer > 0) {
        orb.clackTimer = Math.max(0, orb.clackTimer - dt);
      }

      if (orb.powerUp) {
        orb.powerUpTimer -= dt;
        if (orb.powerUpTimer <= TRACK_PU_WARN && orb.powerUpTimer > 0) {
          const secLeft = Math.ceil(orb.powerUpTimer);
          if (secLeft !== orb.powerUpWarnedSec) {
            orb.powerUpWarnedSec = secLeft;
            this.audio.playTickWarn(false);
          }
        }
        if (orb.powerUpTimer <= 0) {
          const expired = orb.powerUp;
          const pt = this.spline.getPointAt(Math.max(0, orb.visS));
          this.spawnBurst(pt.x, pt.y, POWERUP_SPECS[expired].color, 7, 'dot');
          this.spawnRing(pt.x, pt.y, 26, POWERUP_SPECS[expired].glow, 0.28);
          orb.powerUp = null;
          orb.powerUpTimer = 0;
          orb.powerUpWarnedSec = 0;
        }
      }
    }
  }

  private updateChainMotion(dt: number): void {
    const n = this.orbs.length;
    if (n === 0) return;

    // 1. Tide Rewind smoothly pushes the entire chain backward over 0.85s.
    // Tail orbs glide smoothly into the Spawn Gate and are saved on retractedOrbs (LIFO)
    // so Rewind ALWAYS pulls the whole chain backward cleanly even while spawning!
    if (this.rewindTimer > 0) {
      this.rewindTimer = Math.max(0, this.rewindTimer - dt);
      const delta = this.rewindSpeedPerSec * dt;
      if (n === 1) {
        const shift = Math.min(delta, this.orbs[0].s);
        this.orbs[0].s -= shift;
        this.orbs[0].easeTimer = 0;
        this.orbs[0].visS = this.orbs[0].s;
      } else {
        for (let i = 0; i < n; i++) {
          this.orbs[i].s -= delta;
          this.orbs[i].easeTimer = 0;
          this.orbs[i].visS = this.orbs[i].s;
        }
        while (this.orbs.length > 1 && this.orbs[0].s <= -S_ORB) {
          const tucked = this.orbs.shift()!;
          tucked.magnetic = false;
          this.retractedOrbs.push(tucked);
        }
      }
      for (let i = 0; i < this.orbs.length; i++) this.orbs[i].magnetic = false;
      return;
    }

    // 2. Freeze countdown.
    if (this.freezeTimer > 0) {
      this.freezeTimer = Math.max(0, this.freezeTimer - dt);
    }

    // 3. Determine active forward drive speed.
    const headS = this.orbs[n - 1].s;
    const L = this.spline.length;
    if (!this.introDone && headS >= this.introRatio * L) {
      this.introDone = true;
    }

    let driveSpeed = 0;
    if (!this.introDone) {
      driveSpeed = 340; // Crisp stage intro rush.
    } else if (this.freezeTimer <= 0) {
      const ratio = headS / L;
      if (ratio >= 0.9) driveSpeed = this.baseSpeed * 0.7;
      else if (ratio >= 0.75) driveSpeed = this.baseSpeed * 0.85;
      else driveSpeed = this.baseSpeed;

      // Subtle low rhythmic warning tick when >= 90% close to Vortex Sink.
      if (ratio >= 0.9) {
        this.dangerTickTimer -= dt;
        if (this.dangerTickTimer <= 0) {
          this.dangerTickTimer = 0.65;
          this.audio.playTickWarn(true);
        }
      } else {
        this.dangerTickTimer = 0.2;
      }
    }

    // Advance ONLY the contiguous trailing segment starting at orb[0].
    if (driveSpeed > 0) {
      const pushDist = driveSpeed * dt;
      let segEnd = 0;
      while (segEnd + 1 < n && this.orbs[segEnd + 1].s - this.orbs[segEnd].s <= S_ORB + TOUCH_EPS) {
        segEnd++;
      }
      for (let i = 0; i <= segEnd; i++) {
        this.orbs[i].s += pushDist;
      }

      // Check if trailing segment caught up to a detached segment across a gap!
      if (segEnd + 1 < n) {
        const left = this.orbs[segEnd];
        const right = this.orbs[segEnd + 1];
        const gap = right.s - left.s;
        if (gap <= S_ORB) {
          const overlap = S_ORB - gap;
          // Push detached segment gently forward so invariants stay intact.
          let dEnd = segEnd + 1;
          while (dEnd + 1 < n && this.orbs[dEnd + 1].s - this.orbs[dEnd].s <= S_ORB + TOUCH_EPS) {
            dEnd++;
          }
          for (let i = segEnd + 1; i <= dEnd; i++) {
            this.orbs[i].s += overlap;
          }
          if (left.armor === 0 && right.armor === 0 && left.color === right.color) {
            this.onGapClosed(segEnd, segEnd + 1, true);
          } else {
            this.chainLevel = 0;
            this.onGapClosed(segEnd, segEnd + 1, false);
            this.audio.playInsert();
          }
        }
      }
    }

    // 4. Magnetic Rollback Snap (REMAINS ACTIVE even during Stasis Pulse FREEZE 5s!).
    for (let i = 0; i < this.orbs.length; i++) this.orbs[i].magnetic = false;
    for (let i = 1; i < this.orbs.length; i++) {
      const left = this.orbs[i - 1];
      const right = this.orbs[i];
      const gap = right.s - left.s;
      if (gap > S_ORB + TOUCH_EPS && left.armor === 0 && right.armor === 0 && left.color === right.color) {
        right.magnetic = true;
        const tGap = Math.min(1, (gap - S_ORB) / 140);
        const vRollback = Math.min(460, 140 + 620 * (1 - tGap * 0.45));
        const pull = Math.min(gap - S_ORB, vRollback * dt);

        // Move entire contiguous detached sub-train starting at right orb backward!
        let dEnd = i;
        while (dEnd + 1 < this.orbs.length && this.orbs[dEnd + 1].s - this.orbs[dEnd].s <= S_ORB + TOUCH_EPS) {
          dEnd++;
        }
        for (let k = i; k <= dEnd; k++) {
          this.orbs[k].s -= pull;
        }
        if (this.orbs[i].s - left.s <= S_ORB + 0.2) {
          this.orbs[i].s = left.s + S_ORB;
          this.onGapClosed(i - 1, i, true);
          break; // Re-evaluate cleanly next tick after array mutation.
        }
      }
    }
  }

  private onGapClosed(leftIdx: number, rightIdx: number, magnetic: boolean): void {
    if (leftIdx < 0 || rightIdx >= this.orbs.length) return;
    const left = this.orbs[leftIdx];
    const right = this.orbs[rightIdx];
    if (left && right) {
      left.clackTimer = 0.22;
      right.clackTimer = 0.22;
      const seamPt = this.spline.getPointAt(Math.max(0, (left.s + right.s) * 0.5));
      this.spawnBurst(seamPt.x, seamPt.y, '#C8C2AE', 6, 'dot');
      this.spawnRing(seamPt.x, seamPt.y, magnetic ? 32 : 22, magnetic ? '#FFE48E' : '#D9D2BC', 0.26);
      this.triggerShake(magnetic ? 1.8 : 1.1, 0.06);
    }
    if (magnetic) {
      const prevChain = this.chainLevel;
      this.chainLevel += 1;
      const matched = this.resolveMatchAt(rightIdx, this.activeBankMult, true);
      if (matched) {
        this.audio.playRollbackSnap(this.chainLevel);
      } else {
        // Two same-color orbs snapped together without forming a 3-match yet.
        this.chainLevel = prevChain;
        this.audio.playInsert();
      }
    }
  }

  private trySpawnNextOrb(): void {
    // Do not spawn or push out of Spawn Gate while actively rewinding!
    if (this.rewindTimer > 0) return;
    if (this.orbs.length > 0 && this.orbs[0].s < S_ORB) return;

    if (this.retractedOrbs.length > 0) {
      const restored = this.retractedOrbs.pop()!;
      const startS = this.orbs.length > 0 ? Math.max(0, this.orbs[0].s - S_ORB) : 0;
      restored.s = startS;
      restored.visS = startS;
      restored.easeFromS = startS;
      restored.easeTimer = 0;
      restored.magnetic = false;
      this.orbs.unshift(restored);
      return;
    }

    if (this.remainingToSpawn > 0) {
      this.spawnSingleOrbAtGate();
    }
  }

  private spawnSingleOrbAtGate(): void {
    if (this.remainingToSpawn <= 0) return;
    const color = this.pickStageColor();
    const indexFromStart = this.spawnedCount;
    const nearEnd = this.remainingToSpawn <= 3;
    let armor: 0 | 1 = 0;

    if (
      this.armorRatio > 0 &&
      !nearEnd &&
      indexFromStart >= 3 &&
      !this.lastSpawnedArmored &&
      Math.random() < this.armorRatio
    ) {
      armor = 1;
    }

    this.lastSpawnedArmored = armor === 1;
    this.spawnedCount++;
    this.remainingToSpawn--;

    const startS = this.orbs.length > 0 ? Math.max(0, this.orbs[0].s - S_ORB) : 0;
    this.orbs.unshift({
      uid: this.nextUid++,
      color,
      s: startS,
      visS: startS,
      easeFromS: startS,
      easeTimer: 0,
      armor,
      powerUp: null,
      powerUpTimer: 0,
      powerUpWarnedSec: 0,
      shimmerTimer: 0,
      magnetic: false,
      rollSeed: Math.random() * 0.6,
    });
  }

  private pickStageColor(): OrbColor {
    let color: OrbColor;
    if (
      this.mode === 'campaign' &&
      this.stageId === 1 &&
      this.spawnedCount < STAGE1_OPENING_COLORS.length
    ) {
      color = STAGE1_OPENING_COLORS[this.spawnedCount];
    } else if (this.spawnedCount > 0 && this.consecutiveSpawnColor < 2 && Math.random() < 0.35) {
      color = this.lastSpawnColor;
    } else {
      const pool: OrbColor[] = [];
      for (let c = 0; c < this.colorCount; c++) {
        if (this.consecutiveSpawnColor >= 2 && c === this.lastSpawnColor) continue;
        pool.push(c as OrbColor);
      }
      color = pool[Math.floor(Math.random() * pool.length)];
    }

    if (color === this.lastSpawnColor && this.spawnedCount > 0) {
      this.consecutiveSpawnColor++;
    } else {
      this.lastSpawnColor = color;
      this.consecutiveSpawnColor = 1;
    }
    return color;
  }

  private getActiveTrackColors(): OrbColor[] {
    const present = new Set<OrbColor>();
    for (let i = 0; i < this.orbs.length; i++) present.add(this.orbs[i].color);
    if (present.size === 0 || (this.remainingToSpawn > 0 && present.size < 2)) {
      const out: OrbColor[] = [];
      for (let c = 0; c < this.colorCount; c++) out.push(c as OrbColor);
      return out;
    }
    return Array.from(present);
  }

  private pickPlayableColor(): OrbColor {
    const active = this.getActiveTrackColors();
    return active[Math.floor(Math.random() * active.length)];
  }

  private rerollExtinctTurretAmmo(): void {
    if (this.remainingToSpawn > 0 || this.orbs.length === 0) return;
    const active = this.getActiveTrackColors();
    const activeSet = new Set(active);
    let rerolled = false;

    if (this.shotSlot && !this.shotSlot.isPrism && !activeSet.has(this.shotSlot.color)) {
      this.shotSlot.color = active[Math.floor(Math.random() * active.length)];
      this.shotSlot.shimmerTimer = 0.45;
      this.spawnRing(
        this.turretPos.x + Math.cos(this.aimAngle) * 24,
        this.turretPos.y + Math.sin(this.aimAngle) * 24,
        22,
        '#FFE8A3',
        0.34,
      );
      rerolled = true;
    }
    if (this.reserveSlot && !this.reserveSlot.isPrism && !activeSet.has(this.reserveSlot.color)) {
      this.reserveSlot.color = active[Math.floor(Math.random() * active.length)];
      this.reserveSlot.shimmerTimer = 0.45;
      this.spawnRing(
        this.turretPos.x - Math.cos(this.aimAngle) * 25,
        this.turretPos.y - Math.sin(this.aimAngle) * 25,
        16,
        '#FFE8A3',
        0.3,
      );
      rerolled = true;
    }
    if (rerolled) {
      this.audio.playReroll();
    }
  }

  private updateProjectiles(dt: number): void {
    const subDt = dt / SHOT_SUBSTEPS;
    const tmpPt: Vec2 = { x: 0, y: 0 };
    const tmpClosest: Vec2 = { x: 0, y: 0 };

    for (let pIdx = this.projectiles.length - 1; pIdx >= 0; pIdx--) {
      const p = this.projectiles[pIdx];
      p.age += dt;
      let removed = false;

      for (let step = 0; step < SHOT_SUBSTEPS; step++) {
        p.x += p.vx * subDt;
        p.y += p.vy * subDt;

        // Short history of positions for tapered comet ribbon trail (capped at 7).
        if (step === SHOT_SUBSTEPS - 1) {
          p.trail.push({ x: p.x, y: p.y });
          if (p.trail.length > 7) p.trail.shift();
        }

        // Silent despawn outside arena bounds (no wall bouncing!).
        if (p.x < -30 || p.x > ARENA_W + 30 || p.y < -30 || p.y > ARENA_H + 30) {
          this.spawnBurst(Math.max(4, Math.min(ARENA_W - 4, p.x)), Math.max(4, Math.min(ARENA_H - 4, p.y)), '#B8B8A8', 4, 'dot');
          this.projectiles.splice(pIdx, 1);
          removed = true;
          break;
        }

        // 1. Check bronze bumper capsule collisions.
        for (let bIdx = 0; bIdx < this.bumpers.length; bIdx++) {
          const b = this.bumpers[bIdx];
          if (b.id === p.lastBumperId) continue;
          closestPointOnSegment(p.x, p.y, b.x1, b.y1, b.x2, b.y2, tmpClosest);
          const dx = p.x - tmpClosest.x;
          const dy = p.y - tmpClosest.y;
          const minDist = b.halfThickness + SHOT_HIT_RADIUS;
          const distSq = dx * dx + dy * dy;
          if (distSq <= minDist * minDist) {
            if (p.powerUp === 'blast') {
              // Solar Detonator detonates on bumper hit too if desired, or bounces? GDD 3.2: "on orb/bumper-bank impact"
              // Detonating on bumper only when hitting 3rd bumper or directly near orbs makes bank-shot blasts SO awesome!
              if (p.bounces >= MAX_BOUNCES) {
                this.triggerSolarBlast(p.x, p.y, this.getBankMult(p.bounces));
                this.projectiles.splice(pIdx, 1);
                removed = true;
                break;
              }
            }
            if (p.bounces >= MAX_BOUNCES) {
              // 3rd bumper safely bursts projectile into bronze sparks.
              this.spawnBurst(p.x, p.y, '#FFE09E', 14, 'spark');
              this.audio.playInsert();
              this.projectiles.splice(pIdx, 1);
              removed = true;
              break;
            }
            const dist = Math.sqrt(distSq) || 1;
            const nx = dist > 1e-4 ? dx / dist : b.nx;
            const ny = dist > 1e-4 ? dy / dist : b.ny;
            const speed = Math.hypot(p.vx, p.vy) || SHOT_SPEED;
            const refl = reflectDirection(p.vx / speed, p.vy / speed, nx, ny);
            p.x = tmpClosest.x + nx * (minDist + 0.5);
            p.y = tmpClosest.y + ny * (minDist + 0.5);
            p.vx = refl.vx * speed;
            p.vy = refl.vy * speed;
            p.bounces += 1;
            p.lastBumperId = b.id;
            p.trail.push({ x: tmpClosest.x, y: tmpClosest.y });
            if (p.trail.length > 7) p.trail.shift();

            b.springTimer = 0.12;
            b.flashTimer = 0.22;
            this.triggerShake(p.bounces >= 2 ? 2.4 : 1.6, 0.07);
            this.audio.playRicochet(p.bounces);
            this.spawnRing(tmpClosest.x, tmpClosest.y, p.bounces >= 2 ? 32 : 24, p.bounces >= 2 ? '#FFF3BA' : '#FFE09E', 0.3);
            this.spawnBurst(tmpClosest.x, tmpClosest.y, p.bounces >= 2 ? '#FFF6CE' : '#FFE09E', 13, 'spark');
            this.haptic(12);
            break;
          }
        }
        if (removed) break;

        // 2. Check orb collisions.
        let hitIdx = -1;
        let bestDistSq = HIT_DIST * HIT_DIST;
        for (let i = 0; i < this.orbs.length; i++) {
          const orb = this.orbs[i];
          if (orb.s < -10) continue;
          this.spline.getPointAt(Math.max(0, orb.s), tmpPt);
          const dx = p.x - tmpPt.x;
          const dy = p.y - tmpPt.y;
          const d2 = dx * dx + dy * dy;
          if (d2 <= bestDistSq) {
            bestDistSq = d2;
            hitIdx = i;
          }
        }

        if (hitIdx >= 0) {
          this.onProjectileHitOrb(p, hitIdx);
          this.projectiles.splice(pIdx, 1);
          removed = true;
          break;
        }
      }
    }
  }

  private getBankMult(bounces: number): number {
    return bounces <= 0 ? 1.0 : bounces === 1 ? 2.0 : 2.5;
  }

  private onProjectileHitOrb(p: Projectile, hitIdx: number): void {
    const bankMult = this.getBankMult(p.bounces);
    const hitOrb = this.orbs[hitIdx];
    const orbPt = this.spline.getPointAt(Math.max(0, hitOrb.s));

    // Solar Detonator destroys both armor and inner gems inside 128 px!
    if (p.powerUp === 'blast') {
      this.triggerSolarBlast(p.x, p.y, bankMult);
      return;
    }

    // Color Shift converts ±3 neighboring orbs into the shot's color and triggers an immediate match check!
    if (p.powerUp === 'convert') {
      this.triggerColorShift(hitIdx, p.color, bankMult);
      return;
    }

    // Color Zap arcs jade-gold lightning to up to 8 orbs matching the hit orb's color anywhere on track!
    if (p.powerUp === 'zap') {
      this.triggerColorZap(hitIdx, hitOrb.color, bankMult);
      return;
    }

    // Direct hit against Obsidian Shell orb shatters its armor and consumes the shot!
    if (hitOrb.armor > 0) {
      hitOrb.armor = 0;
      const pts = Math.round(100 * bankMult);
      this.score += pts;
      this.addCharge(6 * (bankMult > 1 ? bankMult : 1));
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.06);
      this.triggerShake(4.5, 0.14);
      this.audio.playArmorCrack();
      this.spawnArmorShatter(orbPt.x, orbPt.y);
      this.spawnPopup(orbPt.x, orbPt.y - 12, `+${pts}`, bankMult > 1 ? `ARMOR CRACK ×${bankMult}` : 'ARMOR CRACK', '#D8E2EB', 0.95);
      this.haptic(20);
      if (bankMult > 1) {
        this.runBanks++;
        this.cb.onBankMatch();
      }
      if (p.isPrism) {
        // Earned Prism Core still triggers wildcard check on the newly cracked orb!
        this.activeBankMult = bankMult;
        this.chainLevel = 1;
        this.resolveMatchAt(hitIdx, bankMult, false);
      }
      this.rerollExtinctTurretAmmo();
      return;
    }

    // Determine insertion side via dot product against spline tangent.
    const tan = this.spline.getTangentAt(Math.max(0, hitOrb.s));
    const proj = (p.x - orbPt.x) * tan.x + (p.y - orbPt.y) * tan.y;
    const insertIdx = proj >= 0 ? hitIdx + 1 : hitIdx;
    const insertS = proj >= 0 ? hitOrb.s + S_ORB : Math.max(0, hitOrb.s);

    // Shift contiguous ahead sub-train forward by +S_ORB logically, eased smoothly over 90ms visually.
    const newOrb: ChainOrb = {
      uid: this.nextUid++,
      color: p.color,
      s: insertS,
      visS: Math.max(0, insertS - (proj >= 0 ? 12 : -12)),
      easeFromS: Math.max(0, insertS - (proj >= 0 ? 12 : -12)),
      easeTimer: INSERT_EASE_TIME,
      armor: 0,
      powerUp: null,
      powerUpTimer: 0,
      powerUpWarnedSec: 0,
      shimmerTimer: 0,
      magnetic: false,
      rollSeed: Math.random() * 0.4,
    };

    if (proj < 0) {
      // Shift hitOrb and touching ahead neighbors forward.
      this.orbs.splice(insertIdx, 0, newOrb);
      let cursor = insertIdx + 1;
      while (cursor < this.orbs.length) {
        const minS = this.orbs[cursor - 1].s + S_ORB;
        if (this.orbs[cursor].s < minS) {
          this.orbs[cursor].easeFromS = this.orbs[cursor].visS;
          this.orbs[cursor].s = minS;
          this.orbs[cursor].easeTimer = INSERT_EASE_TIME;
          cursor++;
        } else {
          break;
        }
      }
    } else {
      this.orbs.splice(insertIdx, 0, newOrb);
      let cursor = insertIdx + 1;
      while (cursor < this.orbs.length) {
        const minS = this.orbs[cursor - 1].s + S_ORB;
        if (this.orbs[cursor].s < minS) {
          this.orbs[cursor].easeFromS = this.orbs[cursor].visS;
          this.orbs[cursor].s = minS;
          this.orbs[cursor].easeTimer = INSERT_EASE_TIME;
          cursor++;
        } else {
          break;
        }
      }
    }

    this.activeBankMult = bankMult;
    this.chainLevel = 1;

    const matched = p.isPrism
      ? this.resolvePrismMatchAt(insertIdx, bankMult)
      : this.resolveMatchAt(insertIdx, bankMult, false);

    if (!matched) {
      this.chainLevel = 0;
      this.activeBankMult = 1.0;
      this.audio.playInsert();
    }
    this.rerollExtinctTurretAmmo();
  }

  private collectRun(startIdx: number, step: -1 | 1, targetColor: OrbColor): number[] {
    const out: number[] = [];
    const n = this.orbs.length;
    if (startIdx < 0 || startIdx >= n) return out;
    if (this.orbs[startIdx].armor > 0 || this.orbs[startIdx].color !== targetColor) return out;
    out.push(startIdx);
    let idx = startIdx;
    while (true) {
      const next = idx + step;
      if (next < 0 || next >= n) break;
      const a = step === -1 ? this.orbs[next] : this.orbs[idx];
      const b = step === -1 ? this.orbs[idx] : this.orbs[next];
      if (b.s - a.s > S_ORB + TOUCH_EPS) break;
      if (this.orbs[next].armor > 0 || this.orbs[next].color !== targetColor) break;
      out.push(next);
      idx = next;
    }
    return out;
  }

  private resolvePrismMatchAt(idx: number, bankMult: number): boolean {
    const n = this.orbs.length;
    const leftTouching = idx - 1 >= 0 && this.orbs[idx].s - this.orbs[idx - 1].s <= S_ORB + TOUCH_EPS && this.orbs[idx - 1].armor === 0;
    const rightTouching = idx + 1 < n && this.orbs[idx + 1].s - this.orbs[idx].s <= S_ORB + TOUCH_EPS && this.orbs[idx + 1].armor === 0;

    const leftRun = leftTouching ? this.collectRun(idx - 1, -1, this.orbs[idx - 1].color) : [];
    const rightRun = rightTouching ? this.collectRun(idx + 1, 1, this.orbs[idx + 1].color) : [];

    let removeIndices: number[];
    if (leftTouching && rightTouching && this.orbs[idx - 1].color === this.orbs[idx + 1].color) {
      removeIndices = [...leftRun.reverse(), idx, ...rightRun];
    } else if (rightRun.length >= 2 && rightRun.length >= leftRun.length) {
      removeIndices = [idx, ...rightRun];
    } else if (leftRun.length >= 2) {
      removeIndices = [...leftRun.reverse(), idx];
    } else {
      // Never waste an earned Prism Core: pop self + both immediate touching unarmored neighbors!
      removeIndices = [idx];
      if (leftTouching) removeIndices.unshift(idx - 1);
      if (rightTouching) removeIndices.push(idx + 1);
    }

    this.executeMatchPop(removeIndices, bankMult, false);
    return true;
  }

  private resolveMatchAt(idx: number, bankMult: number, isCascade: boolean): boolean {
    if (idx < 0 || idx >= this.orbs.length) return false;
    const center = this.orbs[idx];
    if (center.armor > 0) return false;

    const left = this.collectRun(idx, -1, center.color);
    const right = this.collectRun(idx, 1, center.color);
    const unique = new Set<number>([...left, ...right]);
    if (unique.size < 3) return false;

    const sorted = Array.from(unique).sort((a, b) => a - b);
    this.executeMatchPop(sorted, bankMult, isCascade);
    return true;
  }

  private executeMatchPop(sortedIndices: number[], bankMult: number, isCascade: boolean): void {
    const N = sortedIndices.length;
    if (N === 0) return;

    const firstIdx = sortedIndices[0];
    const lastIdx = sortedIndices[N - 1];
    this.lastClearedS = Math.max(this.lastClearedS, this.orbs[lastIdx].s);

    const midOrb = this.orbs[sortedIndices[Math.floor(N / 2)]];
    const midPt = this.spline.getPointAt(Math.max(0, midOrb.s));

    // Shatter adjacent armored Obsidian Shell neighbors (without destroying their inner gem!).
    const adjacentToCrack: number[] = [];
    if (firstIdx - 1 >= 0 && this.orbs[firstIdx].s - this.orbs[firstIdx - 1].s <= S_ORB + TOUCH_EPS && this.orbs[firstIdx - 1].armor > 0) {
      adjacentToCrack.push(firstIdx - 1);
    }
    if (lastIdx + 1 < this.orbs.length && this.orbs[lastIdx + 1].s - this.orbs[lastIdx].s <= S_ORB + TOUCH_EPS && this.orbs[lastIdx + 1].armor > 0) {
      adjacentToCrack.push(lastIdx + 1);
    }

    let armorBonusPts = 0;
    for (const aIdx of adjacentToCrack) {
      this.orbs[aIdx].armor = 0;
      armorBonusPts += 100;
      const pt = this.spline.getPointAt(Math.max(0, this.orbs[aIdx].s));
      this.spawnArmorShatter(pt.x, pt.y);
      this.audio.playArmorCrack();
      this.addCharge(6);
    }

    // Collect embedded track power-ups & spawn gem burst VFX.
    const collectedPowerUps: { type: PowerUpType; x: number; y: number }[] = [];
    for (let i = sortedIndices.length - 1; i >= 0; i--) {
      const o = this.orbs[sortedIndices[i]];
      const pt = this.spline.getPointAt(Math.max(0, o.s));
      const spec = ORB_COLORS[o.color];
      this.spawnBurst(pt.x, pt.y, spec.fill, 5, 'shard');
      this.spawnBurst(pt.x, pt.y, spec.light, 4, 'dot');
      this.spawnBurst(pt.x, pt.y, spec.light, 2, 'petal');
      this.spawnChargeWisp(pt.x, pt.y, bankMult > 1 ? '#FFE48E' : spec.light);
      if (o.powerUp) {
        collectedPowerUps.push({ type: o.powerUp, x: pt.x, y: pt.y });
      }
      this.orbs.splice(sortedIndices[i], 1);
    }

    // Scoring formula matching GDD Section 2.8.
    const matchBase = 100 * N + 50 * Math.max(0, N - 3);
    const chainMult = Math.min(5.0, 1.0 + 0.5 * Math.max(0, this.chainLevel - 1));
    const matchPts = Math.round(matchBase * chainMult * bankMult) + armorBonusPts;
    this.score += matchPts;

    if (bankMult > 1 && !isCascade) {
      this.runBanks++;
      this.cb.onBankMatch();
    }
    if (this.chainLevel > this.runMaxChain) {
      this.runMaxChain = this.chainLevel;
      this.cb.onMaxChain(this.runMaxChain);
    }

    // Energy charge gain matching GDD Section 3.1.
    let energyGain = (12 + 4 * Math.max(0, N - 3)) * bankMult;
    if (this.chainLevel >= 2) energyGain += 10 * this.chainLevel;
    this.addCharge(energyGain);

    // Pop feel: hitstop, micro screen shake, popup badge, sound, haptic.
    const bigHit = bankMult > 1 || this.chainLevel >= 3;
    this.hitstopTimer = Math.max(this.hitstopTimer, bigHit ? 0.065 : 0.045);
    this.triggerShake(bigHit ? 5.2 : 2.8, bigHit ? 0.16 : 0.1);
    this.spawnRing(midPt.x, midPt.y, 44, bankMult > 1 ? '#FFE09E' : ORB_COLORS[midOrb.color].light, 0.34);
    if (bankMult > 1) {
      this.spawnBurst(midPt.x, midPt.y, '#FFE48E', bankMult >= 2.5 ? 14 : 9, 'spark');
      if (bankMult >= 2.5) {
        this.spawnRing(midPt.x, midPt.y, 64, '#FFF1B8', 0.44);
      }
    }

    let sub = '';
    if (this.chainLevel >= 2 && bankMult > 1) sub = `CHAIN ×${this.chainLevel} · BANK ×${bankMult}`;
    else if (this.chainLevel >= 2) sub = `CHAIN ×${this.chainLevel}`;
    else if (bankMult > 1) sub = `BANK ×${bankMult}`;
    else if (armorBonusPts > 0) sub = 'ARMOR CRACK';

    this.spawnPopup(midPt.x, midPt.y - 8, `+${matchPts}`, sub, bankMult > 1 ? '#FFE694' : '#FFF7DC', bigHit ? 1.15 : 1.0);
    this.audio.playMatch(this.chainLevel, bankMult > 1);
    this.haptic(bigHit ? 28 : 20);

    // Dispatch collected power-ups cleanly (persistent socket or overflow instant trigger!).
    for (const pu of collectedPowerUps) {
      this.collectPowerUp(pu.type, pu.x, pu.y);
    }

    this.rerollExtinctTurretAmmo();
  }

  private triggerSolarBlast(x: number, y: number, bankMult: number): void {
    const r2 = BLAST_RADIUS * BLAST_RADIUS;
    let destroyed = 0;
    const collectedPowerUps: { type: PowerUpType; x: number; y: number }[] = [];

    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i];
      const pt = this.spline.getPointAt(Math.max(0, o.s));
      const dx = pt.x - x;
      const dy = pt.y - y;
      if (dx * dx + dy * dy <= r2) {
        this.lastClearedS = Math.max(this.lastClearedS, o.s);
        this.spawnBurst(pt.x, pt.y, o.armor > 0 ? '#6E7782' : ORB_COLORS[o.color].fill, 6, 'shard');
        this.spawnBurst(pt.x, pt.y, o.armor > 0 ? '#9AA3AE' : ORB_COLORS[o.color].light, 3, 'dot');
        if (destroyed < 5) {
          this.spawnChargeWisp(pt.x, pt.y, '#FFD27A');
        }
        if (o.powerUp) collectedPowerUps.push({ type: o.powerUp, x: pt.x, y: pt.y });
        this.orbs.splice(i, 1);
        destroyed++;
      }
    }

    const pts = Math.round(destroyed * 100 * bankMult);
    this.score += pts;
    this.hitstopTimer = Math.max(this.hitstopTimer, 0.065);
    this.triggerShake(8.5, 0.24);
    this.spawnRing(x, y, BLAST_RADIUS * 0.72, '#FFB347', 0.42);
    this.spawnBurst(x, y, '#FFE49C', 20, 'spark');
    this.spawnPopup(x, y - 16, pts > 0 ? `+${pts}` : 'BLAST!', bankMult > 1 ? `SOLAR BANK ×${bankMult}` : 'SOLAR BLAST', '#FFCC6B', 1.25);
    this.audio.playBlast();
    this.haptic(35);

    if (bankMult > 1 && destroyed > 0) {
      this.runBanks++;
      this.cb.onBankMatch();
    }
    this.addCharge(Math.min(28, destroyed * 4) * bankMult);

    for (const pu of collectedPowerUps) {
      this.collectPowerUp(pu.type, pu.x, pu.y);
    }
    this.rerollExtinctTurretAmmo();
  }

  private pushFx(fx: Omit<PowerBeamFx, 'life'>): void {
    if (this.fxList.length >= 24) this.fxList.shift();
    this.fxList.push({ ...fx, life: 0 });
  }

  private activateSunbeamPierce(): void {
    const pv = computeAimPreview(
      this.turretPos.x,
      this.turretPos.y,
      this.aimAngle,
      this.spline,
      this.orbs,
      this.bumpers,
      0,
      'pierce',
      false,
    );
    const bankMult = this.getBankMult(pv.hitBumperCount);
    for (let i = 0; i < pv.segments.length; i++) {
      const seg = pv.segments[i];
      this.pushFx({
        kind: 'beam',
        x1: seg.x1,
        y1: seg.y1,
        x2: seg.x2,
        y2: seg.y2,
        color: '#FFD152',
        glow: '#FFFCE0',
        width: 18,
        maxLife: 0.44,
        seed: i + this.time,
      });
    }
    for (const node of pv.bounceNodes) {
      const b = this.bumpers.find((x) => x.id === node.bumperId);
      if (b) {
        b.springTimer = 0.14;
        b.flashTimer = 0.28;
      }
      this.spawnRing(node.x, node.y, 28, '#FFF0A8', 0.34);
    }

    const sorted = [...pv.blastIndices].sort((a, b) => b - a);
    const collectedPowerUps: { type: PowerUpType; x: number; y: number }[] = [];
    let destroyed = 0;
    for (const idx of sorted) {
      const o = this.orbs[idx];
      if (!o) continue;
      const pt = this.spline.getPointAt(Math.max(0, o.s));
      this.lastClearedS = Math.max(this.lastClearedS, o.s);
      this.spawnBurst(pt.x, pt.y, o.armor > 0 ? '#848E99' : ORB_COLORS[o.color].fill, 5, 'shard');
      if (destroyed < 6) this.spawnChargeWisp(pt.x, pt.y, '#FFE48E');
      if (o.powerUp) collectedPowerUps.push({ type: o.powerUp, x: pt.x, y: pt.y });
      this.orbs.splice(idx, 1);
      destroyed++;
    }

    const pts = Math.round(destroyed * 110 * bankMult);
    this.score += pts;
    this.hitstopTimer = Math.max(this.hitstopTimer, 0.06);
    this.triggerShake(7.0, 0.22);
    this.recoilOffset = 10;
    this.audio.playPierce();
    this.haptic(30);
    this.spawnPopup(
      this.turretPos.x,
      this.turretPos.y - 68,
      pts > 0 ? `+${pts}` : 'PIERCE!',
      bankMult > 1 ? `SUNBEAM ×${bankMult}` : 'SUNBEAM PIERCE',
      '#FFE99E',
      1.2,
    );
    if (bankMult > 1 && destroyed > 0) {
      this.runBanks++;
      this.cb.onBankMatch();
    }
    this.addCharge(Math.min(30, destroyed * 4) * bankMult);
    for (const pu of collectedPowerUps) this.collectPowerUp(pu.type, pu.x, pu.y);
    this.rerollExtinctTurretAmmo();
  }

  private triggerColorShift(hitIdx: number, targetColor: OrbColor, bankMult: number): void {
    const indices = getConvertTargetIndices(this.orbs, hitIdx);
    const spec = ORB_COLORS[targetColor];
    let armorCracked = 0;
    for (const idx of indices) {
      const o = this.orbs[idx];
      if (!o) continue;
      if (o.armor > 0) {
        o.armor = 0;
        armorCracked++;
        const apt = this.spline.getPointAt(Math.max(0, o.s));
        this.spawnArmorShatter(apt.x, apt.y);
      }
      o.color = targetColor;
      o.shimmerTimer = 0.5;
      const pt = this.spline.getPointAt(Math.max(0, o.s));
      this.spawnRing(pt.x, pt.y, 26, spec.light, 0.34);
      this.spawnBurst(pt.x, pt.y, spec.fill, 4, 'petal');
    }
    const bonusPts = Math.round(armorCracked * 100 * bankMult);
    this.score += bonusPts;
    this.audio.playConvert();
    this.triggerShake(4.8, 0.16);
    this.haptic(22);

    const hitOrb = this.orbs[hitIdx];
    if (hitOrb) {
      const hp = this.spline.getPointAt(Math.max(0, hitOrb.s));
      this.spawnPopup(hp.x, hp.y - 26, 'CONVERT!', `${indices.length} ORBS`, spec.light, 1.05);
      this.activeBankMult = bankMult;
      this.chainLevel = 1;
      const matched = this.resolveMatchAt(hitIdx, bankMult, false);
      if (!matched) {
        this.chainLevel = 0;
      }
    }
    this.rerollExtinctTurretAmmo();
  }

  private triggerColorZap(hitIdx: number, targetColor: OrbColor, bankMult: number): void {
    const indices = getZapTargetIndices(this.orbs, targetColor);
    const originOrb = this.orbs[hitIdx];
    const originPt = originOrb ? this.spline.getPointAt(Math.max(0, originOrb.s)) : this.turretPos;
    const spec = ORB_COLORS[targetColor];

    const ptsList: { x: number; y: number }[] = [];
    for (const idx of indices) {
      const o = this.orbs[idx];
      if (o) ptsList.push(this.spline.getPointAt(Math.max(0, o.s)));
    }
    for (let i = 0; i < ptsList.length; i++) {
      const from = i === 0 ? originPt : ptsList[i - 1];
      this.pushFx({
        kind: 'arc',
        x1: from.x,
        y1: from.y,
        x2: ptsList[i].x,
        y2: ptsList[i].y,
        color: '#59E8BA',
        glow: '#F2FFF9',
        width: 8,
        maxLife: 0.48,
        seed: i + this.time * 3,
      });
    }

    const sorted = [...indices].sort((a, b) => b - a);
    const collectedPowerUps: { type: PowerUpType; x: number; y: number }[] = [];
    let destroyed = 0;
    for (const idx of sorted) {
      const o = this.orbs[idx];
      if (!o) continue;
      const pt = this.spline.getPointAt(Math.max(0, o.s));
      this.lastClearedS = Math.max(this.lastClearedS, o.s);
      this.spawnBurst(pt.x, pt.y, o.armor > 0 ? '#848E99' : spec.fill, 6, 'shard');
      if (destroyed < 5) this.spawnChargeWisp(pt.x, pt.y, '#74F5CB');
      if (o.powerUp) collectedPowerUps.push({ type: o.powerUp, x: pt.x, y: pt.y });
      this.orbs.splice(idx, 1);
      destroyed++;
    }

    const pts = Math.round(destroyed * 115 * bankMult);
    this.score += pts;
    this.hitstopTimer = Math.max(this.hitstopTimer, 0.065);
    this.triggerShake(7.5, 0.24);
    this.audio.playZap();
    this.haptic(32);
    this.spawnPopup(
      originPt.x,
      originPt.y - 16,
      pts > 0 ? `+${pts}` : 'ZAP!',
      bankMult > 1 ? `COLOR ZAP ×${bankMult}` : `${destroyed} ${spec.name.toUpperCase()}`,
      '#94FFE0',
      1.2,
    );
    if (bankMult > 1 && destroyed > 0) {
      this.runBanks++;
      this.cb.onBankMatch();
    }
    this.addCharge(Math.min(30, destroyed * 4) * bankMult);
    for (const pu of collectedPowerUps) this.collectPowerUp(pu.type, pu.x, pu.y);
    this.rerollExtinctTurretAmmo();
  }

  private activateCanopyStrike(): void {
    const indices = getStrikeTargetIndices(this.orbs, STRIKE_COUNT);
    const sorted = [...indices].sort((a, b) => b - a);
    const collectedPowerUps: { type: PowerUpType; x: number; y: number }[] = [];
    let destroyed = 0;

    for (let k = 0; k < sorted.length; k++) {
      const idx = sorted[k];
      const o = this.orbs[idx];
      if (!o) continue;
      const pt = this.spline.getPointAt(Math.max(0, o.s));
      this.pushFx({
        kind: 'bolt',
        x1: pt.x,
        y1: -20,
        x2: pt.x,
        y2: pt.y,
        color: '#FFAE52',
        glow: '#FFF7D6',
        width: 14,
        maxLife: 0.52 + k * 0.04,
        seed: k + this.time,
      });
      this.lastClearedS = Math.max(this.lastClearedS, o.s);
      this.spawnRing(pt.x, pt.y, 34, '#FFD68A', 0.36);
      this.spawnBurst(pt.x, pt.y, o.armor > 0 ? '#848E99' : ORB_COLORS[o.color].fill, 6, 'shard');
      this.spawnChargeWisp(pt.x, pt.y, '#FFD68A');
      if (o.powerUp) collectedPowerUps.push({ type: o.powerUp, x: pt.x, y: pt.y });
      this.orbs.splice(idx, 1);
      destroyed++;
    }

    const pts = destroyed * 120;
    this.score += pts;
    this.hitstopTimer = Math.max(this.hitstopTimer, 0.06);
    this.triggerShake(8.0, 0.28);
    this.audio.playStrike();
    this.haptic(35);
    this.spawnPopup(this.turretPos.x, this.turretPos.y - 68, pts > 0 ? `+${pts}` : 'STRIKE!', `BOLT ${destroyed}`, '#FFD68A', 1.2);
    this.addCharge(Math.min(25, destroyed * 5));
    for (const pu of collectedPowerUps) this.collectPowerUp(pu.type, pu.x, pu.y);
    this.rerollExtinctTurretAmmo();
  }

  private getUnlockedPowerUps(): readonly PowerUpType[] {
    if (this.mode === 'endless') return ALL_POWERUPS;
    const pool: PowerUpType[] = ['blast', 'rewind', 'freeze', 'prism'];
    if (this.stageId >= 9) pool.push('pierce');
    if (this.stageId >= 11) pool.push('convert');
    if (this.stageId >= 17) pool.push('zap');
    if (this.stageId >= 19) pool.push('strike');
    return pool;
  }

  private collectPowerUp(type: PowerUpType, x: number, y: number): void {
    this.showMicroBadgeIfNew(type);

    if (this.sockets[0] === null) {
      this.sockets[0] = type;
      this.spawnPopup(x, y - 24, POWERUP_SPECS[type].badge, 'SOCKET 1', POWERUP_SPECS[type].glow, 0.9);
      return;
    }
    if (this.sockets[1] === null) {
      this.sockets[1] = type;
      this.spawnPopup(x, y - 24, POWERUP_SPECS[type].badge, 'SOCKET 2', POWERUP_SPECS[type].glow, 0.9);
      return;
    }

    // Overflow rule (GDD 3.2): both sockets full -> trigger immediately!
    if (type === 'freeze') {
      this.activateFreeze(this.freezeTimer > 0 ? FREEZE_EXTEND : FREEZE_DURATION);
    } else if (type === 'rewind') {
      this.activateRewind();
    } else if (type === 'blast') {
      this.triggerSolarBlast(x, y, 1.0);
    } else if (type === 'pierce') {
      this.activateSunbeamPierce();
    } else if (type === 'strike') {
      this.activateCanopyStrike();
    } else if (type === 'zap') {
      const idx = Math.max(0, this.orbs.length - 1);
      if (this.orbs[idx]) this.triggerColorZap(idx, this.orbs[idx].color, 1.0);
    } else if (type === 'convert') {
      const idx = Math.floor(this.orbs.length * 0.5);
      if (this.orbs[idx] && this.shotSlot) this.triggerColorShift(idx, this.shotSlot.color, 1.0);
    } else {
      // Prism overflow: swap directly into barrel!
      if (this.shotSlot) this.reserveSlot = this.shotSlot;
      this.shotSlot = { color: 0, isPrism: true, shimmerTimer: 0.4 };
      this.barrelGuardTimer = BARREL_GUARD_TIME;
      this.spawnPopup(this.turretPos.x, this.turretPos.y - 68, 'WILD ORB', 'LOADED!', '#FFE89E', 1.0);
    }
  }

  private addCharge(amount: number): void {
    if (this.charge >= CHARGE_MAX) return;
    this.charge = Math.min(CHARGE_MAX, this.charge + amount);
    if (this.charge >= CHARGE_MAX) {
      this.chargeFlashTimer = 0.7;
      this.audio.playChargeFull();
      this.spawnRing(this.turretPos.x, this.turretPos.y, 70, '#FFE48E', 0.55);
      this.deliverDeferredChargeReward();
    }
  }

  private deliverDeferredChargeReward(): void {
    if (this.charge < CHARGE_MAX) return;
    if (this.sockets[0] === null) {
      this.sockets[0] = 'prism';
      this.charge = 0;
      this.showMicroBadgeIfNew('prism');
      this.spawnPopup(this.turretPos.x - 62, this.turretPos.y - 10, 'WILD ORB', 'LOTUS READY', '#FFE99E', 0.9);
      return;
    }
    if (this.sockets[1] === null) {
      this.sockets[1] = 'prism';
      this.charge = 0;
      this.showMicroBadgeIfNew('prism');
      this.spawnPopup(this.turretPos.x + 62, this.turretPos.y - 10, 'WILD ORB', 'LOTUS READY', '#FFE99E', 0.9);
      return;
    }
    if (this.shotSlot && !this.shotSlot.isPrism) {
      this.reserveSlot = this.shotSlot;
      this.shotSlot = { color: 0, isPrism: true, shimmerTimer: 0.45 };
      this.barrelGuardTimer = BARREL_GUARD_TIME;
      this.charge = 0;
      this.showMicroBadgeIfNew('prism');
      this.spawnPopup(this.turretPos.x, this.turretPos.y - 68, 'WILD ORB', 'LOADED!', '#FFE99E', 1.0);
    }
    // Otherwise hold glowing at 100% until player fires/frees a slot!
  }

  private showMicroBadgeIfNew(type: PowerUpType): void {
    const spec = POWERUP_SPECS[type];
    const mask = this.cb.getSeenPowerUpsMask();
    if ((mask & spec.bit) === 0) {
      this.cb.onPowerUpSeen(type);
      this.badge = { text: spec.badge, color: spec.color, timer: 1.25, maxTimer: 1.25 };
    }
  }

  private updatePowerUpSpawning(dt: number): void {
    // At most 1 embedded track power-up orb active at once.
    if (this.orbs.some((o) => o.powerUp !== null)) return;
    if (this.orbs.length < 5) return;

    this.powerUpSpawnTimer -= dt;
    if (this.powerUpSpawnTimer > 0) return;

    const candidates: ChainOrb[] = [];
    for (let i = 2; i < this.orbs.length - 2; i++) {
      if (this.orbs[i].armor === 0 && this.orbs[i].s > 40) {
        candidates.push(this.orbs[i]);
      }
    }
    if (candidates.length === 0) {
      this.powerUpSpawnTimer = 2.0;
      return;
    }

    let type: PowerUpType;
    if (this.mode === 'campaign' && this.stageId === 1 && !this.scriptedStage1BlastDone) {
      type = 'blast';
      this.scriptedStage1BlastDone = true;
    } else if (this.mode === 'campaign' && this.stageId === 2 && !this.stageDebutSpawned) {
      type = 'rewind';
      this.stageDebutSpawned = true;
    } else if (this.mode === 'campaign' && this.stageId === 3 && !this.stageDebutSpawned) {
      type = 'freeze';
      this.stageDebutSpawned = true;
    } else if (this.mode === 'campaign' && this.stageId === 9 && !this.stageDebutSpawned) {
      type = 'pierce';
      this.stageDebutSpawned = true;
    } else if (this.mode === 'campaign' && this.stageId === 11 && !this.stageDebutSpawned) {
      type = 'convert';
      this.stageDebutSpawned = true;
    } else if (this.mode === 'campaign' && this.stageId === 17 && !this.stageDebutSpawned) {
      type = 'zap';
      this.stageDebutSpawned = true;
    } else if (this.mode === 'campaign' && this.stageId === 19 && !this.stageDebutSpawned) {
      type = 'strike';
      this.stageDebutSpawned = true;
    } else {
      const pool = this.getUnlockedPowerUps();
      type = pool[Math.floor(Math.random() * pool.length)];
    }

    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    chosen.powerUp = type;
    chosen.powerUpTimer = TRACK_PU_LIFETIME;
    chosen.powerUpWarnedSec = TRACK_PU_WARN + 1;
    this.showMicroBadgeIfNew(type);
    this.powerUpSpawnTimer = this.powerUpInterval + Math.random() * 4;
  }

  private checkEndConditions(): void {
    // Win condition: queue empty, Spawn Gate retracted stack empty, & chain completely cleared.
    if (this.remainingToSpawn === 0 && this.retractedOrbs.length === 0 && this.orbs.length === 0) {
      if (this.mode === 'endless') {
        const bonus = getEndlessWaveConfig(this.wave).waveClearBonus;
        this.score += bonus;
        this.addCharge(25);
        this.endingState = 'breather';
        this.endingTimer = ENDLESS_BREATHER_TIME;
        this.audio.playStageClear();
        this.spawnRing(ARENA_W * 0.5, ARENA_H * 0.45, 76, '#FFE694', 0.65);
        this.spawnBurst(ARENA_W * 0.5, ARENA_H * 0.45, '#FFE694', 18, 'petal');
        this.spawnPopup(ARENA_W * 0.5, ARENA_H * 0.42, `WAVE ${this.wave} CLEAR`, `+${bonus} PTS`, '#FFE694', 1.35);
        this.emitHud();
        return;
      }

      this.endingState = 'clear_anim';
      this.endingTimer = 0;
      this.clearPetalTimer = 0;
      this.projectiles = [];
      this.rewindTimer = 0;
      this.freezeTimer = 0;
      this.spawnRing(this.turretPos.x, this.turretPos.y, 72, '#FFE694', 0.65);
      this.spawnBurst(this.turretPos.x, this.turretPos.y, '#FFE694', 18, 'petal');
      this.spawnBurst(this.turretPos.x, this.turretPos.y, '#FFF8D6', 12, 'spark');
      this.audio.playStageClear();
      this.emitHud();
      return;
    }

    // Loss condition: head orb breaches Vortex Sink at s >= L.
    if (this.orbs.length > 0 && this.orbs[this.orbs.length - 1].s >= this.spline.length) {
      const clearedAtBreach = this.totalOrbs - (this.remainingToSpawn + this.retractedOrbs.length + this.orbs.length);
      this.breachProgressPctSnapshot = Math.round(
        Math.max(0, Math.min(100, (clearedAtBreach / Math.max(1, this.totalOrbs)) * 100)),
      );
      this.endingState = 'breach';
      this.endingTimer = 0;
      this.breachSpeed = 560;
      this.breachAfterTimer = 0;
      this.breachSwallowCount = 0;
      this.projectiles = [];
      this.rewindTimer = 0;
      this.freezeTimer = 0;
      this.audio.playFailVortex();
      const sinkPt = this.spline.getPointAt(this.spline.length);
      this.spawnRing(sinkPt.x, sinkPt.y, 48, '#FF6A5C', 0.45);
      this.triggerShake(7.0, 0.35);
      this.haptic(35);
    }
  }

  private buildResultStats(cleared: boolean): StageResultStats {
    const unusedSockets = (this.sockets[0] ? 1 : 0) + (this.sockets[1] ? 1 : 0);
    const clearBonus = cleared
      ? Math.round(Math.max(0, Math.min(1, 1 - this.lastClearedS / this.spline.length)) * 2000)
      : 0;
    const unusedSocketBonus = cleared ? unusedSockets * 250 : 0;
    const finalScore = this.score + clearBonus + unusedSocketBonus;

    let stars = 0;
    if (this.mode === 'campaign' && cleared) {
      stars = 1;
      if (finalScore >= this.target2) stars = 2;
      if (finalScore >= this.target3) stars = 3;
    }

    const prevBest = this.mode === 'campaign'
      ? this.cb.getStageBestScore(this.stageId)
      : this.cb.getEndlessBestScore();
    const isNewBest = finalScore > prevBest;
    const clearedOrbs = this.totalOrbs - (this.remainingToSpawn + this.retractedOrbs.length + this.orbs.length);
    const progressPct = cleared
      ? 100
      : this.breachProgressPctSnapshot > 0 || this.breachSwallowCount > 0
        ? this.breachProgressPctSnapshot
        : Math.round(Math.max(0, Math.min(100, (clearedOrbs / Math.max(1, this.totalOrbs)) * 100)));

    return {
      mode: this.mode,
      stageId: this.stageId,
      wave: this.wave,
      score: finalScore,
      bestScore: Math.max(prevBest, finalScore),
      isNewBest,
      stars,
      clearBonus,
      unusedSocketBonus,
      banks: this.runBanks,
      maxChain: this.runMaxChain,
      progressPct,
      campaignCompleteNow: this.mode === 'campaign' && cleared && this.stageId === STAGE_COUNT,
    };
  }

  private emitHud(): void {
    const headS = this.orbs.length > 0 ? this.orbs[this.orbs.length - 1].s : 0;
    const left = this.remainingToSpawn + this.retractedOrbs.length + this.orbs.length;
    const best = this.mode === 'campaign'
      ? this.cb.getStageBestScore(this.stageId)
      : this.cb.getEndlessBestScore();
    this.cb.onHudUpdate({
      mode: this.mode,
      stageId: this.stageId,
      stageName: this.stageName,
      biome: this.biome,
      wave: this.wave,
      score: this.score,
      bestScore: Math.max(best, this.score),
      combo: this.chainLevel,
      orbsLeft: left,
      totalOrbs: this.totalOrbs,
      dangerRatio: headS / Math.max(1, this.spline.length),
      freezeLeft: this.freezeTimer,
      charge: this.charge,
      breatherTimer: this.endingState === 'breather' ? this.endingTimer : 0,
      sockets: [this.sockets[0], this.sockets[1]],
      armedSocket: this.armedSocket,
    });
  }

  getRenderState(): RenderState {
    const armedType = this.armedSocket !== null ? this.sockets[this.armedSocket] : null;
    const headS = this.orbs.length > 0 ? this.orbs[this.orbs.length - 1].s : 0;
    const canShoot = !this.inMenuBackground && this.activeRun && this.endingState === 'none' && (headS >= 0.12 * this.spline.length || this.introDone);

    const preview = canShoot && this.shotSlot
      ? computeAimPreview(
          this.turretPos.x,
          this.turretPos.y,
          this.aimAngle,
          this.spline,
          this.orbs,
          this.bumpers,
          this.shotSlot.color,
          armedType,
          this.shotSlot.isPrism,
        )
      : null;

    return {
      spline: this.spline,
      biome: this.biome,
      stageId: this.stageId,
      orbs: this.orbs,
      bumpers: this.bumpers,
      turretPos: this.turretPos,
      aimAngle: this.aimAngle,
      recoilOffset: this.recoilOffset,
      charge: this.charge,
      chargeFlashTimer: this.chargeFlashTimer,
      shotSlot: this.shotSlot,
      reserveSlot: this.reserveSlot,
      sockets: this.sockets,
      armedSocket: this.armedSocket,
      projectiles: this.projectiles,
      preview,
      particles: this.particles,
      popups: this.popups,
      wisps: this.wisps,
      fxList: this.fxList,
      freezeTimer: this.freezeTimer,
      rewindTimer: this.rewindTimer,
      dangerRatio: headS / Math.max(1, this.spline.length),
      time: this.time,
      shakeX: this.shakeX,
      shakeY: this.shakeY,
      highContrast: this.cb.isHighContrast(),
      canShoot,
      hintTimer: this.hintTimer,
      hintAngle: this.hintAngle,
      badge: this.badge,
      vortexBreachProgress: this.endingState === 'breach' ? Math.min(1, this.endingTimer / VORTEX_BREACH_ANIM) : 0,
      inMenuBackground: this.inMenuBackground,
      barrelGuardTimer: this.barrelGuardTimer,
      lotusPulseTimer: this.lotusPulseTimer,
      chainLevel: this.chainLevel,
      clearSweepProgress:
        this.endingState === 'clear_anim'
          ? Math.min(1, this.endingTimer / STAGE_CLEAR_ANIM)
          : 0,
      reducedMotion: this.reducedMotionQuery?.matches ?? false,
    };
  }

  // ==================== POOLED VFX HELPERS ====================

  private spawnBurst(x: number, y: number, color: string, count: number, kind: Particle['kind']): void {
    let spawned = 0;
    for (let i = 0; i < this.particles.length && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      const a = Math.random() * Math.PI * 2;
      const spd = kind === 'spark'
        ? 140 + Math.random() * 210
        : kind === 'shell'
          ? 120 + Math.random() * 130
          : 75 + Math.random() * 170;
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(a) * spd;
      p.vy = Math.sin(a) * spd;
      p.size = kind === 'petal'
        ? 6 + Math.random() * 4
        : kind === 'shell'
          ? 6 + Math.random() * 3.5
          : kind === 'shard'
            ? 5 + Math.random() * 5
            : 4 + Math.random() * 4;
      p.alpha = 1;
      p.life = 0;
      p.maxLife = kind === 'petal'
        ? 0.55 + Math.random() * 0.25
        : kind === 'shell'
          ? 0.42 + Math.random() * 0.2
          : 0.28 + Math.random() * 0.22;
      p.color = color;
      p.stroke = '';
      p.kind = kind;
      p.rot = a;
      p.vRot = (Math.random() - 0.5) * (kind === 'shell' ? 14 : 9);
      p.drag = kind === 'petal' ? 0.91 : 0.93;
      p.gravity = kind === 'shell' ? 340 : kind === 'shard' ? 260 : kind === 'petal' ? 40 : 80;
      spawned++;
    }
  }

  private spawnRing(x: number, y: number, size: number, color: string, maxLife: number): void {
    let target: Particle | null = null;
    let oldestFrac = -1;
    let oldest: Particle | null = null;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) {
        target = p;
        break;
      }
      const frac = p.life / Math.max(0.001, p.maxLife);
      if (frac > oldestFrac) {
        oldestFrac = frac;
        oldest = p;
      }
    }
    const p = target ?? oldest;
    if (!p) return;
    p.active = true;
    p.x = x;
    p.y = y;
    p.vx = 0;
    p.vy = 0;
    p.size = size;
    p.alpha = 0.95;
    p.life = 0;
    p.maxLife = maxLife;
    p.color = color;
    p.stroke = '';
    p.kind = 'ring';
    p.rot = 0;
    p.vRot = 0;
    p.drag = 1;
    p.gravity = 0;
  }

  private spawnPopup(x: number, y: number, text: string, subText: string, color: string, scale: number): void {
    let target: FloatingPopup | null = null;
    let oldestFrac = -1;
    let oldest: FloatingPopup | null = null;
    for (let i = 0; i < this.popups.length; i++) {
      const pop = this.popups[i];
      if (!pop.active) {
        target = pop;
        break;
      }
      const frac = pop.life / Math.max(0.001, pop.maxLife);
      if (frac > oldestFrac) {
        oldestFrac = frac;
        oldest = pop;
      }
    }
    const pop = target ?? oldest;
    if (!pop) return;
    pop.active = true;
    pop.x = Math.max(82, Math.min(ARENA_W - 82, x));
    pop.y = Math.max(110, Math.min(ARENA_H - 90, y));
    pop.vy = -48;
    pop.text = text;
    pop.subText = subText;
    pop.color = color;
    pop.life = 0;
    pop.maxLife = 0.95;
    pop.scale = scale;
  }

  private updateParticles(dt: number): void {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }
      if (p.kind !== 'ring') {
        p.vx *= Math.pow(p.drag, dt * 60);
        p.vy = p.vy * Math.pow(p.drag, dt * 60) + p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vRot * dt;
      }
    }
  }

  private updatePopups(dt: number): void {
    for (let i = 0; i < this.popups.length; i++) {
      const pop = this.popups[i];
      if (!pop.active) continue;
      pop.life += dt;
      if (pop.life >= pop.maxLife) {
        pop.active = false;
        continue;
      }
      pop.y += pop.vy * dt;
      pop.vy *= Math.pow(0.92, dt * 60);
    }
  }

  private spawnChargeWisp(x: number, y: number, color: string): void {
    for (let i = 0; i < this.wisps.length; i++) {
      const w = this.wisps[i];
      if (w.active) continue;
      const mx = (x + this.turretPos.x) * 0.5;
      const my = (y + this.turretPos.y) * 0.5;
      const dx = this.turretPos.x - x;
      const dy = this.turretPos.y - y;
      const len = Math.hypot(dx, dy) || 1;
      const side = Math.random() < 0.5 ? -1 : 1;
      const curve = 48 + Math.random() * 58;
      w.active = true;
      w.startX = x;
      w.startY = y;
      w.ctrlX = mx + (-dy / len) * curve * side;
      w.ctrlY = my + (dx / len) * curve * side;
      w.x = x;
      w.y = y;
      w.prevX = x;
      w.prevY = y;
      w.color = color;
      w.life = 0;
      w.maxLife = 0.42 + Math.random() * 0.14;
      w.size = 3.6 + Math.random() * 1.4;
      return;
    }
  }

  private updateWisps(dt: number): void {
    const tx = this.turretPos.x;
    const ty = this.turretPos.y;
    for (let i = 0; i < this.wisps.length; i++) {
      const w = this.wisps[i];
      if (!w.active) continue;
      w.prevX = w.x;
      w.prevY = w.y;
      w.life += dt;
      if (w.life >= w.maxLife) {
        w.active = false;
        this.lotusPulseTimer = 0.22;
        this.spawnBurst(tx, ty, w.color, 2, 'dot');
        continue;
      }
      const rawT = w.life / w.maxLife;
      const t = rawT * rawT * (3 - 2 * rawT); // smoothstep acceleration into turret
      const inv = 1 - t;
      w.x = inv * inv * w.startX + 2 * inv * t * w.ctrlX + t * t * tx;
      w.y = inv * inv * w.startY + 2 * inv * t * w.ctrlY + t * t * ty;
    }
  }

  private spawnArmorShatter(x: number, y: number): void {
    this.spawnRing(x, y, 30, '#DCE6F0', 0.28);
    this.spawnBurst(x, y, '#B8C4D4', 8, 'shell');
    this.spawnBurst(x, y, '#E4EEF7', 5, 'spark');
  }

  private triggerShake(mag: number, duration: number): void {
    const scale = this.reducedMotionQuery?.matches ? 0.3 : 1;
    const adjMag = mag * scale;
    const currentAmp = this.shakeTimer > 0 ? this.shakeMag * (this.shakeTimer / this.shakeDuration) : 0;
    if (adjMag >= currentAmp) {
      this.shakeMag = adjMag;
      this.shakeDuration = Math.max(0.01, duration);
      this.shakeTimer = this.shakeDuration;
    } else if (duration > this.shakeTimer) {
      this.shakeTimer = duration;
      this.shakeDuration = Math.max(this.shakeDuration, duration);
    }
  }

  private haptic(ms: number): void {
    if (!this.cb.shouldAllowHaptics()) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(ms);
      } catch {
        // Safely ignore unsupported WebViews.
      }
    }
  }
}
