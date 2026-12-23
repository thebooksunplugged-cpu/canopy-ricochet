export const ARENA_W = 720;
export const ARENA_H = 960;

export const ORB_RADIUS = 22;
export const S_ORB = 44.0;
export const TOUCH_EPS = 0.5;
export const SHOT_HIT_RADIUS = 18;
export const HIT_DIST = ORB_RADIUS + SHOT_HIT_RADIUS; // 40px
export const SHOT_SPEED = 1080; // px/s
export const SHOT_SUBSTEPS = 4;
export const MAX_BOUNCES = 2;
export const BUMPER_HALF_THICK = 8;

export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DELTA = 0.05;

export const BLAST_RADIUS = 128;
export const FREEZE_DURATION = 5.0;
export const FREEZE_EXTEND = 3.0;
export const REWIND_DIST = 380;
export const REWIND_DURATION = 0.85;
export const TRACK_PU_LIFETIME = 12.0;
export const TRACK_PU_WARN = 3.0;

export const INSERT_EASE_TIME = 0.09; // 90 ms
export const BARREL_GUARD_TIME = 0.25; // 250 ms accidental fire guard on Prism award
export const VORTEX_BREACH_ANIM = 2.2; // Max cap for sequential track-following swallow climax
export const STAGE_CLEAR_ANIM = 1.15; // Golden wave sweep & lotus petal victory celebration
export const ENDLESS_BREATHER_TIME = 1.8;
export const MAX_PARTICLES = 240;
export const MAX_POPUPS = 28;
export const MAX_WISPS = 24;

export const SOCKET_OFFSET_X = 82;
export const SOCKET_OFFSET_Y = 30;
export const SOCKET_RADIUS = 28;
export const TURRET_SWAP_RADIUS = 44;
export const TOUCH_CANCEL_RADIUS = 36;
export const CHARGE_MAX = 100;

export type BiomeId = 'emerald' | 'amber' | 'moonlit';

export type OrbColor = 0 | 1 | 2 | 3 | 4;
export type PowerUpType =
  | 'blast'
  | 'freeze'
  | 'rewind'
  | 'prism'
  | 'pierce'
  | 'convert'
  | 'zap'
  | 'strike';

export const CONVERT_RADIUS_ORBS = 3;
export const ZAP_MAX_TARGETS = 8;
export const STRIKE_COUNT = 5;

export interface PowerBeamFx {
  kind: 'beam' | 'arc' | 'bolt';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  glow: string;
  width: number;
  life: number;
  maxLife: number;
  seed: number;
}

export type ScreenId =
  | 'BOOT'
  | 'LOADING'
  | 'MENU'
  | 'STAGE_SELECT'
  | 'ENDLESS_PICKER'
  | 'SETTINGS'
  | 'PLAYING'
  | 'PAUSE'
  | 'STAGE_CLEAR'
  | 'CAMPAIGN_COMPLETE'
  | 'GAME_OVER';

export interface Vec2 {
  x: number;
  y: number;
}

export interface OrbColorSpec {
  id: OrbColor;
  name: string;
  fill: string;
  light: string;
  rim: string;
  glyphHex: string;
  glyphType: 'diamond' | 'triangle' | 'hex' | 'ring' | 'star';
}

export const ORB_COLORS: readonly OrbColorSpec[] = [
  {
    id: 0,
    name: 'Ruby',
    fill: '#E63946',
    light: '#FF8590',
    rim: '#7D141D',
    glyphHex: '#FFD6DA',
    glyphType: 'diamond',
  },
  {
    id: 1,
    name: 'Citrine',
    fill: '#F4A226',
    light: '#FFD68A',
    rim: '#855008',
    glyphHex: '#3A2100',
    glyphType: 'triangle',
  },
  {
    id: 2,
    name: 'Jade',
    fill: '#19A974',
    light: '#74E5B8',
    rim: '#0B4D35',
    glyphHex: '#D8FFF0',
    glyphType: 'hex',
  },
  {
    id: 3,
    name: 'Sapphire',
    fill: '#2B7DE9',
    light: '#8AC0FF',
    rim: '#123C7A',
    glyphHex: '#DDEEFF',
    glyphType: 'ring',
  },
  {
    id: 4,
    name: 'Moonstone',
    fill: '#E8EFF5',
    light: '#FFFFFF',
    rim: '#6E8191',
    glyphHex: '#233544',
    glyphType: 'star',
  },
] as const;

export interface PowerUpSpec {
  id: PowerUpType;
  badge: string;
  bit: number;
  color: string;
  glow: string;
  accent: string;
}

export const POWERUP_SPECS: Record<PowerUpType, PowerUpSpec> = {
  blast: {
    id: 'blast',
    badge: 'BLAST',
    bit: 1,
    color: '#FF9A3C',
    glow: '#FFE07D',
    accent: '#9E2A0B',
  },
  freeze: {
    id: 'freeze',
    badge: 'FREEZE 5s',
    bit: 2,
    color: '#5CE1E6',
    glow: '#D2FCFF',
    accent: '#0E5866',
  },
  rewind: {
    id: 'rewind',
    badge: 'REWIND',
    bit: 4,
    color: '#4CE0A8',
    glow: '#C5FFE9',
    accent: '#0B5D43',
  },
  prism: {
    id: 'prism',
    badge: 'WILD ORB',
    bit: 8,
    color: '#F7D97E',
    glow: '#FFFFFF',
    accent: '#7CB7FF',
  },
  pierce: {
    id: 'pierce',
    badge: 'PIERCE',
    bit: 16,
    color: '#FFD152',
    glow: '#FFF7C2',
    accent: '#8C5B00',
  },
  convert: {
    id: 'convert',
    badge: 'CONVERT',
    bit: 32,
    color: '#F08C4B',
    glow: '#FFE3BF',
    accent: '#6E3210',
  },
  zap: {
    id: 'zap',
    badge: 'COLOR ZAP',
    bit: 64,
    color: '#59E8BA',
    glow: '#E4FFF5',
    accent: '#0B5B4A',
  },
  strike: {
    id: 'strike',
    badge: 'BOLT 5',
    bit: 128,
    color: '#FFAE52',
    glow: '#FFF0BA',
    accent: '#6B2A0C',
  },
};

export interface BiomePalette {
  id: BiomeId;
  name: string;
  assetPath: string;
  bgDark: string;
  bgMid: string;
  borderTint: string;
  trackOuter: string;
  trackInner: string;
  trackBevel: string;
  chevronHex: string;
  vortexGlow: string;
  rayColor: string;
  particleColor: string;
  vignetteEdge: string;
}

export const BIOME_PALETTES: Record<BiomeId, BiomePalette> = {
  emerald: {
    id: 'emerald',
    name: 'Emerald Sanctuary',
    assetPath: './assets/biome_emerald.webp',
    bgDark: '#0E1B16',
    bgMid: '#182D24',
    borderTint: '#254235',
    trackOuter: '#0D1713',
    trackInner: '#1B2F27',
    trackBevel: '#4E6B5D',
    chevronHex: '#84B59B',
    vortexGlow: '#32D196',
    rayColor: 'rgba(232, 197, 110, 0.11)',
    particleColor: '#F3D98C',
    vignetteEdge: 'rgba(7, 16, 12, 0.72)',
  },
  amber: {
    id: 'amber',
    name: 'Amber Cascade',
    assetPath: './assets/biome_amber.webp',
    bgDark: '#19140E',
    bgMid: '#2E2519',
    borderTint: '#4B3A26',
    trackOuter: '#14100B',
    trackInner: '#2B2218',
    trackBevel: '#826948',
    chevronHex: '#D9A760',
    vortexGlow: '#F0A443',
    rayColor: 'rgba(217, 148, 67, 0.12)',
    particleColor: '#D8E8E2',
    vignetteEdge: 'rgba(18, 12, 6, 0.74)',
  },
  moonlit: {
    id: 'moonlit',
    name: 'Moonlit Canopy',
    assetPath: './assets/biome_moonlit.webp',
    bgDark: '#081417',
    bgMid: '#11282E',
    borderTint: '#1F444D',
    trackOuter: '#061013',
    trackInner: '#132A30',
    trackBevel: '#49737D',
    chevronHex: '#89BDC8',
    vortexGlow: '#6CD7E8',
    rayColor: 'rgba(168, 201, 209, 0.10)',
    particleColor: '#F5C76B',
    vignetteEdge: 'rgba(4, 11, 14, 0.76)',
  },
};

export interface BumperDef {
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  halfThickness: number;
}

export interface BumperRuntime extends BumperDef {
  nx: number;
  ny: number;
  length: number;
  cx: number;
  cy: number;
  springTimer: number; // 0..0.12
  flashTimer: number; // 0..0.22
}

export interface StageDef {
  id: number; // 1..40
  name: string;
  biome: BiomeId;
  controlPoints: Vec2[];
  bumpers: BumperDef[];
  turret: Vec2;
  colors: 3 | 4 | 5;
  armorRatio: number;
  totalOrbs: number;
  initialOrbs: number;
  introRatio: number;
  baseSpeed: number;
  target2: number;
  target3: number;
  hook: string;
}

export interface EndlessArenaDef {
  id: 'emerald' | 'amber' | 'moonlit';
  name: string;
  biome: BiomeId;
  controlPoints: Vec2[];
  bumpers: BumperDef[];
  turret: Vec2;
}

export interface EndlessWaveConfig {
  wave: number;
  colors: 4 | 5;
  waveOrbs: number;
  baseSpeed: number;
  armorRatio: number;
  powerUpInterval: number;
  waveClearBonus: number;
}

export interface ChainOrb {
  uid: number;
  color: OrbColor;
  s: number;
  /** Visual arc-length for smooth 90 ms insertion easing. */
  visS: number;
  easeFromS: number;
  easeTimer: number;
  /** 0 = normal, 1 = Obsidian Shell collar. */
  armor: 0 | 1;
  powerUp: PowerUpType | null;
  powerUpTimer: number;
  powerUpWarnedSec: number;
  /** Pop-in animation on spawn or reroll shimmer timer. */
  shimmerTimer: number;
  /** Rollback tether visual flag. */
  magnetic: boolean;
  /** Roll angle for glyph rotation feedback. */
  rollSeed: number;
  /** Elastic marble-clack squash-stretch timer on gap close. */
  clackTimer?: number;
}

export interface TurretAmmo {
  color: OrbColor;
  isPrism: boolean;
  shimmerTimer: number;
}

export interface Projectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: OrbColor;
  powerUp: PowerUpType | null;
  isPrism: boolean;
  bounces: number;
  lastBumperId: number;
  age: number;
  /** Short history of positions for tapered glowing comet ribbon trail. */
  trail: Vec2[];
}

export interface RaySegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  bounceIndex: number; // 0 = direct, 1 = 1st bank, 2 = 2nd bank
}

export interface BounceNode {
  x: number;
  y: number;
  nx: number;
  ny: number;
  bumperId: number;
  bounceIndex: number; // 1 or 2
}

export interface HitPreview {
  segments: RaySegment[];
  bounceNodes: BounceNode[];
  hitOrbIndex: number;
  hitBumperCount: number;
  hitPoint: Vec2 | null;
  insertIndex: number;
  insertSide: 'ahead' | 'behind';
  ghostPos: Vec2 | null;
  matchIndices: number[];
  blastIndices: number[];
  blockedByLimit: boolean;
}

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
  color: string;
  stroke: string;
  kind: 'dot' | 'shard' | 'ring' | 'spark' | 'petal' | 'shell';
  rot: number;
  vRot: number;
  drag: number;
  gravity: number;
}

export interface FloatingPopup {
  active: boolean;
  x: number;
  y: number;
  vy: number;
  text: string;
  subText: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export interface ChargeWisp {
  active: boolean;
  startX: number;
  startY: number;
  ctrlX: number;
  ctrlY: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  color: string;
  life: number;
  maxLife: number;
  size: number;
}

export interface PowerUpBadge {
  text: string;
  color: string;
  timer: number;
  maxTimer: number;
}

export interface StageResultStats {
  mode: 'campaign' | 'endless';
  stageId: number;
  wave: number;
  score: number;
  bestScore: number;
  isNewBest: boolean;
  stars: number;
  clearBonus: number;
  unusedSocketBonus: number;
  banks: number;
  maxChain: number;
  progressPct: number;
  campaignCompleteNow: boolean;
}

export interface HudSnapshot {
  mode: 'campaign' | 'endless';
  stageId: number;
  stageName: string;
  biome: BiomeId;
  wave: number;
  score: number;
  bestScore: number;
  combo: number;
  orbsLeft: number;
  totalOrbs: number;
  dangerRatio: number;
  freezeLeft: number;
  charge: number;
  breatherTimer: number;
  sockets: [PowerUpType | null, PowerUpType | null];
  armedSocket: 0 | 1 | null;
}

export interface PauseFlags {
  user: boolean;
  system: boolean;
}

export interface GameConfig {
  music: boolean;
  sfx: boolean;
  haptics: boolean;
  highContrast: boolean;
}
