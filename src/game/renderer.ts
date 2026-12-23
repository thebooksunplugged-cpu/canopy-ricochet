import { SplinePath } from './spline';
import {
  ARENA_H,
  ARENA_W,
  BIOME_PALETTES,
  BLAST_RADIUS,
  BiomeId,
  BumperRuntime,
  CHARGE_MAX,
  ChainOrb,
  ChargeWisp,
  FloatingPopup,
  HitPreview,
  ORB_COLORS,
  ORB_RADIUS,
  POWERUP_SPECS,
  Particle,
  PowerBeamFx,
  PowerUpBadge,
  PowerUpType,
  Projectile,
  S_ORB,
  SOCKET_OFFSET_X,
  SOCKET_OFFSET_Y,
  SOCKET_RADIUS,
  TRACK_PU_LIFETIME,
  TRACK_PU_WARN,
  TurretAmmo,
  Vec2,
} from './types';

export interface RenderState {
  spline: SplinePath;
  biome: BiomeId;
  stageId: number;
  orbs: readonly ChainOrb[];
  bumpers: readonly BumperRuntime[];
  turretPos: Vec2;
  aimAngle: number;
  recoilOffset: number;
  charge: number;
  chargeFlashTimer: number;
  shotSlot: TurretAmmo | null;
  reserveSlot: TurretAmmo | null;
  sockets: readonly [PowerUpType | null, PowerUpType | null];
  armedSocket: 0 | 1 | null;
  projectiles: readonly Projectile[];
  preview: HitPreview | null;
  particles: readonly Particle[];
  popups: readonly FloatingPopup[];
  wisps: readonly ChargeWisp[];
  fxList: readonly PowerBeamFx[];
  freezeTimer: number;
  rewindTimer: number;
  dangerRatio: number;
  time: number;
  shakeX: number;
  shakeY: number;
  highContrast: boolean;
  canShoot: boolean;
  hintTimer: number;
  hintAngle: number;
  badge: PowerUpBadge | null;
  vortexBreachProgress: number; // 0..1 during loss animation
  inMenuBackground: boolean;
  barrelGuardTimer: number;
  lotusPulseTimer: number;
  chainLevel: number;
  clearSweepProgress: number; // 0 = inactive, >0..1 during victory golden wave sweep
  reducedMotion: boolean;
}

export interface ViewportTransform {
  vw: number;
  vh: number;
  dpr: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  safeTop: number;
  safeBottom: number;
  sideWings: boolean;
}

interface AmbientMote {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  phase: number;
  alpha: number;
}

/**
 * Ultra-crisp 2D Canvas renderer for Canopy Ricochet.
 * Uses offscreen-cached 2x gem orb sprites and pre-rendered carved slate track buffers
 * to maintain rock-solid 60 FPS on mid-range mobile WebViews.
 */
export class GameRenderer {
  private orbSpritesStd: HTMLCanvasElement[] = [];
  private orbSpritesHigh: HTMLCanvasElement[] = [];
  private prismSprite: HTMLCanvasElement | null = null;
  private blastSprite: HTMLCanvasElement | null = null;
  private obsidianOverlay: HTMLCanvasElement | null = null;
  private courtyardShadow: HTMLCanvasElement | null = null;

  private biomeImages: Partial<Record<BiomeId, HTMLImageElement>> = {};
  private biomeLoading: Partial<Record<BiomeId, boolean>> = {};

  private trackCacheCanvas: HTMLCanvasElement | null = null;
  private trackCacheKey = '';
  private trackCacheDpr = 1;

  private ambientMotes: AmbientMote[] = [];
  private readonly spriteSize = 96; // > 2x oversampled for 44px orbs.
  private readonly tmpPt: Vec2 = { x: 0, y: 0 };
  private readonly tmpTan: Vec2 = { x: 0, y: 0 };
  private readonly matchSet = new Set<number>();
  private readonly blastSet = new Set<number>();

  constructor() {
    this.bakeSprites();
    this.initAmbientMotes();
    // Load emerald biome immediately; amber/moonlit lazy-load on demand.
    this.ensureBiomeLoaded('emerald');
  }

  ensureBiomeLoaded(biome: BiomeId): void {
    if (this.biomeImages[biome] || this.biomeLoading[biome]) return;
    this.biomeLoading[biome] = true;
    const img = new Image();
    img.decoding = 'async';
    img.src = BIOME_PALETTES[biome].assetPath;
    img.onload = () => {
      this.biomeImages[biome] = img;
      this.biomeLoading[biome] = false;
    };
    img.onerror = () => {
      this.biomeLoading[biome] = false;
    };
  }

  private initAmbientMotes(): void {
    this.ambientMotes = [];
    for (let i = 0; i < 34; i++) {
      this.ambientMotes.push({
        x: Math.random(),
        y: Math.random(),
        r: 1.4 + Math.random() * 2.4,
        vx: (Math.random() - 0.5) * 0.012,
        vy: -0.008 - Math.random() * 0.014,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.2 + Math.random() * 0.45,
      });
    }
  }

  private bakeSprites(): void {
    this.orbSpritesStd = ORB_COLORS.map((spec) => this.bakeGemOrb(spec, false));
    this.orbSpritesHigh = ORB_COLORS.map((spec) => this.bakeGemOrb(spec, true));
    this.prismSprite = this.bakePrismBase();
    this.blastSprite = this.bakeBlastOrb();
    this.obsidianOverlay = this.bakeObsidianShell();
    this.courtyardShadow = this.bakeCourtyardShadow();
  }

  private bakeGemOrb(spec: (typeof ORB_COLORS)[number], highContrast: boolean): HTMLCanvasElement {
    const size = this.spriteSize;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const cx = size * 0.5;
    const cy = size * 0.5;
    const r = size * 0.44; // Leave room for crisp rim stroke.

    // Subtle dark outer contact bezel for high contrast against stone tracks.
    ctx.beginPath();
    ctx.arc(cx, cy, r + 1.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(7, 13, 11, 0.72)';
    ctx.fill();

    // Base rich radial gem body.
    const grad = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.32, r * 0.1, cx, cy, r);
    grad.addColorStop(0, spec.light);
    grad.addColorStop(0.45, spec.fill);
    grad.addColorStop(1, spec.rim);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    // Faceted inner ring bevel for prestige gemstone polish.
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.82, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Lower warm bounce rim light.
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.91, Math.PI * 0.22, Math.PI * 0.78);
    ctx.strokeStyle = 'rgba(255, 244, 210, 0.28)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Outer engraved rim.
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = highContrast ? '#0B0F0D' : spec.rim;
    ctx.lineWidth = highContrast ? 4.5 : 2.6;
    ctx.stroke();

    // Etched colorblind-safe geometric glyph.
    this.drawGlyph(ctx, cx, cy, r * (highContrast ? 0.56 : 0.48), spec.glyphType, spec.glyphHex, highContrast);

    // Glossy top-left specular crescent.
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.32, cy - r * 0.38, r * 0.28, r * 0.14, -Math.PI * 0.24, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx - r * 0.46, cy - r * 0.18, r * 0.065, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.fill();
    ctx.restore();

    return canvas;
  }

  private drawGlyph(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    type: 'diamond' | 'triangle' | 'hex' | 'ring' | 'star',
    color: string,
    highContrast: boolean,
  ): void {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = color;
    ctx.strokeStyle = highContrast ? 'rgba(0,0,0,0.82)' : 'rgba(0,0,0,0.42)';
    ctx.lineWidth = highContrast ? 4.2 : 2.2;
    ctx.lineJoin = 'round';

    ctx.beginPath();
    if (type === 'diamond') {
      ctx.moveTo(0, -r * 1.05);
      ctx.lineTo(r * 0.88, 0);
      ctx.lineTo(0, r * 1.05);
      ctx.lineTo(-r * 0.88, 0);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
    } else if (type === 'triangle') {
      ctx.moveTo(0, -r * 0.96);
      ctx.lineTo(r * 0.96, r * 0.72);
      ctx.lineTo(-r * 0.96, r * 0.72);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
    } else if (type === 'hex') {
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 2;
        const x = Math.cos(a) * r * 0.95;
        const y = Math.sin(a) * r * 0.95;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
    } else if (type === 'ring') {
      ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
      ctx.lineWidth = highContrast ? 7.5 : 5.5;
      ctx.strokeStyle = highContrast ? 'rgba(0,0,0,0.75)' : 'rgba(0,0,0,0.38)';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
      ctx.lineWidth = highContrast ? 5.0 : 3.4;
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // 4-point Moonstone star
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 - Math.PI / 2;
        const rad = i % 2 === 0 ? r * 1.12 : r * 0.4;
        const x = Math.cos(a) * rad;
        const y = Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
    }
    ctx.restore();
  }

  private bakePrismBase(): HTMLCanvasElement {
    const size = this.spriteSize;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const cx = size * 0.5;
    const cy = size * 0.5;
    const r = size * 0.44;

    let grad: CanvasGradient;
    if (typeof ctx.createConicGradient === 'function') {
      grad = ctx.createConicGradient(0, cx, cy);
      grad.addColorStop(0, '#F7D97E');
      grad.addColorStop(0.25, '#7AE7C7');
      grad.addColorStop(0.5, '#7CB7FF');
      grad.addColorStop(0.75, '#FFE8A3');
      grad.addColorStop(1, '#F7D97E');
    } else {
      // Safe fallback for older iOS WKWebViews without createConicGradient.
      grad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
      grad.addColorStop(0, '#F7D97E');
      grad.addColorStop(0.35, '#7AE7C7');
      grad.addColorStop(0.7, '#7CB7FF');
      grad.addColorStop(1, '#FFE8A3');
    }

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    // Inner bright core.
    const core = ctx.createRadialGradient(cx, cy, 2, cx, cy, r * 0.72);
    core.addColorStop(0, '#FFFFFF');
    core.addColorStop(0.55, 'rgba(255, 255, 255, 0.25)');
    core.addColorStop(1, 'rgba(130, 94, 40, 0.3)');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = core;
    ctx.fill();

    // Bronze meridian ring.
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = '#FFE09E';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r + 1.5, 0, Math.PI * 2);
    ctx.strokeStyle = '#4A3415';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 8-ray starburst glyph.
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = 'rgba(74, 52, 21, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      const rad = i % 2 === 0 ? r * 0.68 : r * 0.24;
      if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();

    return canvas;
  }

  private bakeBlastOrb(): HTMLCanvasElement {
    const size = this.spriteSize;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const cx = size * 0.5;
    const cy = size * 0.5;
    const r = size * 0.44;

    ctx.beginPath();
    ctx.arc(cx, cy, r + 1.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(42, 10, 4, 0.72)';
    ctx.fill();

    const grad = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.25, r * 0.12, cx, cy, r);
    grad.addColorStop(0, '#FFF8CC');
    grad.addColorStop(0.48, '#FF9A3C');
    grad.addColorStop(1, '#9E2A0B');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = '#FFD170';
    ctx.lineWidth = 3;
    ctx.stroke();

    this.drawPowerUpIcon(ctx, 'blast', cx, cy, r * 0.56, '#FFF9D8');
    return canvas;
  }

  private bakeCourtyardShadow(): HTMLCanvasElement {
    // 1/4-resolution baked courtyard shadow avoids a costly per-frame shadowBlur on iOS WebViews.
    const pad = 16;
    const w = Math.round(ARENA_W * 0.25) + pad * 2;
    const h = Math.round(ARENA_H * 0.25) + pad * 2;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.64)';
    ctx.shadowBlur = 9;
    ctx.fillStyle = '#070C0A';
    this.roundRect(ctx, pad, pad, w - pad * 2, h - pad * 2, 4);
    ctx.fill();
    return canvas;
  }

  private bakeObsidianShell(): HTMLCanvasElement {
    const size = this.spriteSize;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const cx = size * 0.5;
    const cy = size * 0.5;
    const outerR = size * 0.46;
    const innerR = size * 0.28;

    // Thick cracked slate collar with transparent center window revealing inner gem & glyph.
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2, true);
    const stoneGrad = ctx.createRadialGradient(cx - 10, cy - 12, innerR * 0.8, cx, cy, outerR);
    stoneGrad.addColorStop(0, '#59616B');
    stoneGrad.addColorStop(0.55, '#2A2D32');
    stoneGrad.addColorStop(1, '#14161A');
    ctx.fillStyle = stoneGrad;
    ctx.fill('evenodd');

    // Outer rough stone rim.
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.strokeStyle = '#0D0E12';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Inner beveled window edge.
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(215, 224, 232, 0.42)';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Crisp crack fissures radiating across collar.
    ctx.strokeStyle = '#0F1115';
    ctx.lineWidth = 2.8;
    const cracks = [
      [-0.85, -0.35],
      [0.15, -0.95],
      [0.82, -0.25],
      [0.52, 0.78],
      [-0.55, 0.76],
    ];
    for (const [dx, dy] of cracks) {
      const m = Math.hypot(dx, dy);
      const ux = dx / m;
      const uy = dy / m;
      ctx.beginPath();
      ctx.moveTo(cx + ux * innerR, cy + uy * innerR);
      const midR = (innerR + outerR) * 0.52;
      ctx.lineTo(cx + ux * midR - uy * 4, cy + uy * midR + ux * 4);
      ctx.lineTo(cx + ux * outerR, cy + uy * outerR);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(130, 145, 160, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.strokeStyle = '#0F1115';
      ctx.lineWidth = 2.8;
    }

    // Small raised stone rivets.
    ctx.fillStyle = '#737D8A';
    for (let i = 0; i < 4; i++) {
      const a = i * (Math.PI / 2) + Math.PI / 4;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * (outerR - 6), cy + Math.sin(a) * (outerR - 6), 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    return canvas;
  }

  /**
   * Paints Frame 0 immediately on BOOT so `firstFrameReady()` fires within <150ms
   * with a rich, composed emerald sanctuary crest and subtle bronze loading bar.
   */
  drawBootFrame(ctx: CanvasRenderingContext2D, vp: ViewportTransform, progress: number): void {
    ctx.save();
    ctx.setTransform(vp.dpr, 0, 0, vp.dpr, 0, 0);
    this.drawFullBleedBackdrop(ctx, vp, 'emerald', 0);

    // Centered gilded crest & minimal bronze loading bar.
    const cx = vp.vw * 0.5;
    const cy = vp.vh * 0.46;
    const scale = Math.min(vp.vw / 520, vp.vh / 640, 1.15);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    // Radial halo glow.
    const glow = ctx.createRadialGradient(0, 0, 12, 0, 0, 190);
    glow.addColorStop(0, 'rgba(232, 197, 110, 0.22)');
    glow.addColorStop(1, 'rgba(14, 27, 22, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 190, 0, Math.PI * 2);
    ctx.fill();

    // Decorative bronze lotus emblem.
    ctx.save();
    ctx.translate(0, -64);
    for (let i = 0; i < 8; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 4);
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.quadraticCurveTo(10, -24, 0, -34);
      ctx.quadraticCurveTo(-10, -24, 0, -10);
      ctx.fillStyle = i % 2 === 0 ? '#D9AE5B' : '#966F30';
      ctx.fill();
      ctx.strokeStyle = '#FFE09E';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, Math.PI * 2);
    ctx.fillStyle = '#FFE09E';
    ctx.fill();
    ctx.restore();

    // Carved gold title typography.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 42px "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillText('CANOPY', 0, 6);
    ctx.fillText('RICOCHET', 0, 52);

    const goldGrad = ctx.createLinearGradient(0, -16, 0, 74);
    goldGrad.addColorStop(0, '#FFF1C6');
    goldGrad.addColorStop(0.5, '#D8A651');
    goldGrad.addColorStop(1, '#9A6D27');
    ctx.fillStyle = goldGrad;
    ctx.fillText('CANOPY', 0, 4);
    ctx.fillText('RICOCHET', 0, 50);

    // Minimal bronze loading track.
    const barW = 220;
    const barH = 8;
    const bx = -barW * 0.5;
    const by = 104;
    ctx.fillStyle = 'rgba(12, 24, 19, 0.9)';
    ctx.strokeStyle = '#825E28';
    ctx.lineWidth = 1.5;
    this.roundRect(ctx, bx, by, barW, barH, 4);
    ctx.fill();
    ctx.stroke();

    const p = Math.max(0.08, Math.min(1, progress));
    const fillGrad = ctx.createLinearGradient(bx, 0, bx + barW, 0);
    fillGrad.addColorStop(0, '#825E28');
    fillGrad.addColorStop(0.6, '#E8BE67');
    fillGrad.addColorStop(1, '#FFF1C6');
    ctx.fillStyle = fillGrad;
    this.roundRect(ctx, bx + 1.5, by + 1.5, (barW - 3) * p, barH - 3, 3);
    ctx.fill();

    ctx.restore();
    ctx.restore();
  }

  /**
   * Main per-frame canvas draw call.
   */
  render(ctx: CanvasRenderingContext2D, vp: ViewportTransform, st: RenderState): void {
    this.ensureBiomeLoaded(st.biome);

    ctx.save();
    ctx.setTransform(vp.dpr, 0, 0, vp.dpr, 0, 0);

    // 1. Full-bleed atmospheric backdrop (zero pillarboxes across 9:16, 1:1, 16:9).
    this.drawFullBleedBackdrop(ctx, vp, st.biome, st.time);

    // 2. Transform into 720 x 960 logical arena courtyard with micro screen shake.
    ctx.save();
    ctx.translate(vp.offsetX + st.shakeX * vp.scale, vp.offsetY + st.shakeY * vp.scale);
    ctx.scale(vp.scale, vp.scale);

    // Crisp courtyard stone floor + bronze frame.
    this.drawArenaCourtyard(ctx, st.biome, st.time);

    // Cached carved slate track groove & spawn stone arch.
    this.ensureTrackCache(st.stageId, st.biome, st.spline, Math.min(vp.dpr, 2));
    if (this.trackCacheCanvas) {
      ctx.drawImage(this.trackCacheCanvas, 0, 0, ARENA_W, ARENA_H);
    }

    // Danger final-10% pulsing rim along track near Vortex Sink.
    if (st.dangerRatio >= 0.75) {
      this.drawDangerTrackRim(ctx, st.spline, st.dangerRatio, st.time);
    }

    // Frost sheen along track during Stasis Pulse (FREEZE 5s).
    if (st.freezeTimer > 0) {
      this.drawFreezeTrackOverlay(ctx, st.spline, st.freezeTimer, st.time);
    }

    // Rewind animated aqua chevrons (active rewind OR armed rewind preview!).
    if (st.rewindTimer > 0 || (st.armedSocket !== null && st.sockets[st.armedSocket] === 'rewind')) {
      this.drawRewindChevrons(ctx, st.spline, st.time, st.rewindTimer > 0 ? 1.0 : 0.72);
    }

    // Rotating concentric Vortex Sink at s = L.
    const sinkPt = st.spline.getPointAt(st.spline.length);
    this.drawVortexSink(ctx, sinkPt.x, sinkPt.y, st.biome, st.dangerRatio, st.time, st.vortexBreachProgress > 0);

    // Victory Golden Wave sweeping along track from Spawn Gate to Vortex Sink.
    if (st.clearSweepProgress > 0) {
      this.drawGoldenClearSweep(ctx, st.spline, st.clearSweepProgress);
    }

    // Magnetic rollback golden tether arcs behind seam orbs.
    this.drawMagneticTethers(ctx, st.spline, st.orbs, st.time);

    // Live dotted aim & ricochet bounce preview ray (under orbs / over track).
    if (st.preview && !st.inMenuBackground) {
      this.drawAimPreview(ctx, st);
    }

    // Stage 1 onboarding gentle aim-sweep hint (cancelled immediately on input).
    if (st.hintTimer > 0 && !st.inMenuBackground) {
      this.drawOnboardingHint(ctx, st);
    }

    // Antique bronze deflector bumpers.
    for (let i = 0; i < st.bumpers.length; i++) {
      this.drawBumper(ctx, st.bumpers[i]);
    }

    // Chain orbs (with drop shadows first for layered depth).
    this.drawChainOrbs(ctx, st);

    // Active projectiles in flight.
    for (let i = 0; i < st.projectiles.length; i++) {
      this.drawProjectile(ctx, st.projectiles[i], st.highContrast, st.time);
    }

    // Bronze Sun-Lotus Turret + Diegetic Charge Ring + 2 Flanking Sockets.
    if (!st.inMenuBackground) {
      this.drawTurretAndSockets(ctx, st);
    }

    // Curved energy wisps flying from popped gems into Sun-Lotus Charge Ring.
    this.drawChargeWisps(ctx, st.wisps);

    // Blazing beams, chain-lightning arcs, and sky bolts from v1.2.0 power-ups.
    this.drawPowerFx(ctx, st.fxList);

    // Pooled VFX particles.
    this.drawParticles(ctx, st.particles);

    // Floating score / combo popups.
    this.drawPopups(ctx, st.popups);

    // Ambient sunlit rays / waterfall mist / fireflies + combo/danger vignettes.
    this.drawAtmosphericOverlay(
      ctx,
      st.biome,
      st.time,
      st.freezeTimer > 0,
      st.dangerRatio,
      st.chainLevel,
      st.vortexBreachProgress > 0,
      st.reducedMotion,
    );

    // Non-blocking 1.2s power-up micro-badge pill (2 words max).
    if (st.badge && st.badge.timer > 0) {
      this.drawPowerUpBadge(ctx, st.turretPos, st.badge);
    }

    // Subtle Spawn Gate overhang arch cap drawn last so orbs roll cleanly out from underneath it.
    const startPt = st.spline.getPointAt(0);
    const startTan = st.spline.getTangentAt(0);
    this.drawSpawnGateCap(ctx, startPt.x, startPt.y, startTan.x, startTan.y, st.biome);

    ctx.restore();
    ctx.restore();
  }

  private drawFullBleedBackdrop(
    ctx: CanvasRenderingContext2D,
    vp: ViewportTransform,
    biome: BiomeId,
    time: number,
  ): void {
    const pal = BIOME_PALETTES[biome];
    const bgGrad = ctx.createRadialGradient(
      vp.vw * 0.5,
      vp.vh * 0.45,
      Math.min(vp.vw, vp.vh) * 0.1,
      vp.vw * 0.5,
      vp.vh * 0.5,
      Math.max(vp.vw, vp.vh) * 0.85,
    );
    bgGrad.addColorStop(0, pal.bgMid);
    bgGrad.addColorStop(1, pal.bgDark);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, vp.vw, vp.vh);

    const img = this.biomeImages[biome];
    if (img) {
      // Soft atmospheric cover image behind arena so side wings/margins stay rich and unified.
      const imgAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
      const vpAspect = vp.vw / Math.max(1, vp.vh);
      let dw = vp.vw;
      let dh = vp.vh;
      if (vpAspect > imgAspect) {
        dh = vp.vw / imgAspect;
      } else {
        dw = vp.vh * imgAspect;
      }
      ctx.save();
      ctx.globalAlpha = 0.38;
      ctx.drawImage(img, (vp.vw - dw) * 0.5, (vp.vh - dh) * 0.5, dw, dh);
      ctx.restore();
    }

    // Subtle dark vignette framing the courtyard centerpiece.
    const vig = ctx.createRadialGradient(
      vp.vw * 0.5,
      vp.vh * 0.5,
      Math.min(vp.vw, vp.vh) * 0.25,
      vp.vw * 0.5,
      vp.vh * 0.5,
      Math.max(vp.vw, vp.vh) * 0.78,
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, pal.vignetteEdge);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, vp.vw, vp.vh);

    // Gentle drifting fireflies / sunlit motes across the full-bleed viewport.
    for (let i = 0; i < this.ambientMotes.length; i++) {
      const m = this.ambientMotes[i];
      const px = ((m.x + m.vx * time) % 1 + 1) % 1;
      const py = ((m.y + m.vy * time) % 1 + 1) % 1;
      const pulse = 0.55 + 0.45 * Math.sin(time * 1.9 + m.phase);
      ctx.globalAlpha = m.alpha * pulse * 0.6;
      ctx.fillStyle = pal.particleColor;
      ctx.beginPath();
      ctx.arc(px * vp.vw, py * vp.vh, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private drawArenaCourtyard(ctx: CanvasRenderingContext2D, biome: BiomeId, time: number): void {
    const pal = BIOME_PALETTES[biome];

    // Pre-baked soft courtyard drop shadow (zero per-frame shadowBlur for smooth iOS WebViews).
    if (this.courtyardShadow) {
      const padArena = 64;
      ctx.drawImage(
        this.courtyardShadow,
        -padArena,
        -padArena,
        ARENA_W + padArena * 2,
        ARENA_H + padArena * 2,
      );
    } else {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      this.roundRect(ctx, -6, -4, ARENA_W + 12, ARENA_H + 14, 22);
      ctx.fill();
    }
    this.roundRect(ctx, 0, 0, ARENA_W, ARENA_H, 16);
    ctx.fillStyle = pal.bgDark;
    ctx.fill();

    ctx.save();
    this.roundRect(ctx, 0, 0, ARENA_W, ARENA_H, 16);
    ctx.clip();

    const img = this.biomeImages[biome];
    if (img) {
      ctx.drawImage(img, 0, 0, ARENA_W, ARENA_H);
      // Very subtle dim veil to push the bright gem orbs into commanding figure-ground separation.
      ctx.fillStyle = biome === 'moonlit' ? 'rgba(6, 17, 21, 0.22)' : 'rgba(10, 18, 14, 0.16)';
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);
    } else {
      // Seamless procedural mossy slate flagstone fallback.
      const g = ctx.createLinearGradient(0, 0, ARENA_W, ARENA_H);
      g.addColorStop(0, pal.bgMid);
      g.addColorStop(1, pal.bgDark);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);
      ctx.strokeStyle = 'rgba(255,255,255,0.035)';
      ctx.lineWidth = 2;
      for (let x = 0; x < ARENA_W; x += 90) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, ARENA_H);
        ctx.stroke();
      }
      for (let y = 0; y < ARENA_H; y += 90) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(ARENA_W, y);
        ctx.stroke();
      }
    }

    // Subtle animated sun/moon diagonal rays behind orbs.
    ctx.save();
    ctx.fillStyle = pal.rayColor;
    const shift = Math.sin(time * 0.28) * 18;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      const bx = 60 + i * 210 + shift;
      ctx.moveTo(bx, 0);
      ctx.lineTo(bx + 92, 0);
      ctx.lineTo(bx - 120, ARENA_H);
      ctx.lineTo(bx - 210, ARENA_H);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    ctx.restore();

    // Carved antique bronze rim frame.
    ctx.save();
    this.roundRect(ctx, 1, 1, ARENA_W - 2, ARENA_H - 2, 16);
    ctx.strokeStyle = '#6E4E20';
    ctx.lineWidth = 3;
    ctx.stroke();
    this.roundRect(ctx, 3.5, 3.5, ARENA_W - 7, ARENA_H - 7, 13.5);
    ctx.strokeStyle = 'rgba(255, 224, 158, 0.28)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  private ensureTrackCache(stageId: number, biome: BiomeId, spline: SplinePath, dpr: number): void {
    const key = `${stageId}_${biome}_${Math.round(spline.length)}_${dpr.toFixed(1)}`;
    if (this.trackCacheCanvas && this.trackCacheKey === key) return;

    this.trackCacheKey = key;
    this.trackCacheDpr = Math.min(2, dpr);
    const targetW = Math.round(ARENA_W * this.trackCacheDpr);
    const targetH = Math.round(ARENA_H * this.trackCacheDpr);
    const canvas = this.trackCacheCanvas ?? document.createElement('canvas');
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.setTransform(this.trackCacheDpr, 0, 0, this.trackCacheDpr, 0, 0);

    const pal = BIOME_PALETTES[biome];
    const pts = spline.toPolyline(6);
    const strokeSpline = () => {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) ctx.moveTo(pts[i].x, pts[i].y);
        else ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.stroke();
    };

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Outer recessed carved lip shadow.
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.56)';
    ctx.lineWidth = 64;
    strokeSpline();

    // Raised stone channel bevel.
    ctx.strokeStyle = pal.trackBevel;
    ctx.lineWidth = 57;
    strokeSpline();

    // Dark recessed outer rim.
    ctx.strokeStyle = pal.trackOuter;
    ctx.lineWidth = 52;
    strokeSpline();

    // Recessed slate floor interior.
    ctx.strokeStyle = pal.trackInner;
    ctx.lineWidth = 44;
    strokeSpline();

    // Subtle dark center groove rail.
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.lineWidth = 10;
    strokeSpline();

    // Directional chevron inlays pointing toward Vortex Sink.
    ctx.strokeStyle = pal.chevronHex;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    for (let s = 54; s < spline.length - 54; s += 78) {
      const p = spline.getPointAt(s);
      const t = spline.getTangentAt(s);
      const ang = Math.atan2(t.y, t.x);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(-6, -9);
      ctx.lineTo(6, 0);
      ctx.lineTo(-6, 9);
      ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    // Subtle antique bronze inlay trim markers along final 10% zone.
    const warnStart = spline.length * 0.9;
    const warnPts: Vec2[] = [];
    for (let s = warnStart; s <= spline.length; s += 6) {
      warnPts.push(spline.getPointAt(s));
    }
    if (warnPts.length > 1) {
      ctx.beginPath();
      for (let i = 0; i < warnPts.length; i++) {
        if (i === 0) ctx.moveTo(warnPts[i].x, warnPts[i].y);
        else ctx.lineTo(warnPts[i].x, warnPts[i].y);
      }
      ctx.strokeStyle = 'rgba(220, 92, 68, 0.22)';
      ctx.lineWidth = 50;
      ctx.stroke();
    }

    this.trackCacheCanvas = canvas;
  }

  private drawSpawnGateCap(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    tx: number,
    ty: number,
    biome: BiomeId,
  ): void {
    const pal = BIOME_PALETTES[biome];
    const ang = Math.atan2(ty, tx);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);

    // Shadow cast beneath stone archway.
    ctx.fillStyle = 'rgba(0,0,0,0.48)';
    this.roundRect(ctx, -26, -34, 34, 68, 10);
    ctx.fill();

    // Carved stone arch block.
    const grad = ctx.createLinearGradient(-22, -32, 6, 32);
    grad.addColorStop(0, pal.trackBevel);
    grad.addColorStop(1, '#1A2420');
    ctx.fillStyle = grad;
    ctx.strokeStyle = '#B88A44';
    ctx.lineWidth = 2.4;
    this.roundRect(ctx, -26, -32, 30, 64, 9);
    ctx.fill();
    ctx.stroke();

    // Dark tunnel recess lip.
    ctx.fillStyle = '#09100D';
    this.roundRect(ctx, -18, -23, 18, 46, 5);
    ctx.fill();

    // Glowing bronze keystone ornament.
    ctx.beginPath();
    ctx.arc(-8, 0, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#FFE09E';
    ctx.fill();
    ctx.restore();
  }

  private drawVortexSink(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    biome: BiomeId,
    dangerRatio: number,
    time: number,
    breaching = false,
  ): void {
    const pal = BIOME_PALETTES[biome];
    const isCritical = breaching || dangerRatio >= 0.9;
    const isWarn = isCritical || dangerRatio >= 0.75;
    const pulse = 0.5 + 0.5 * Math.sin(time * (breaching ? 12 : isCritical ? 9.5 : isWarn ? 5.2 : 2.1));

    ctx.save();
    ctx.translate(x, y);

    // Outer ambient glow.
    const glowR = (breaching ? 68 : 52) + pulse * (isCritical ? 14 : 6);
    const glow = ctx.createRadialGradient(0, 0, 12, 0, 0, glowR);
    if (isCritical) {
      glow.addColorStop(0, breaching ? 'rgba(255, 86, 68, 0.88)' : 'rgba(235, 72, 62, 0.78)');
      glow.addColorStop(1, 'rgba(235, 72, 62, 0)');
    } else if (isWarn) {
      glow.addColorStop(0, 'rgba(244, 162, 38, 0.6)');
      glow.addColorStop(1, 'rgba(244, 162, 38, 0)');
    } else {
      glow.addColorStop(0, pal.vortexGlow + '66');
      glow.addColorStop(1, pal.vortexGlow + '00');
    }
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, glowR, 0, Math.PI * 2);
    ctx.fill();

    // Subtle suction energy arcs curving into the hole during danger/breach.
    if (isWarn) {
      const count = breaching ? 6 : 4;
      const spin = time * (breaching ? 3.8 : isCritical ? 2.4 : 1.3);
      ctx.save();
      ctx.lineWidth = breaching ? 2.4 : 1.8;
      ctx.lineCap = 'round';
      for (let i = 0; i < count; i++) {
        const phase = (time * (breaching ? 1.8 : 0.9) + i / count) % 1;
        const rStart = 58 - phase * 38;
        const a0 = spin + (i * Math.PI * 2) / count + phase * 0.9;
        ctx.strokeStyle = isCritical
          ? `rgba(255, 136, 108, ${(1 - phase) * 0.65})`
          : `rgba(244, 198, 96, ${(1 - phase) * 0.45})`;
        ctx.beginPath();
        ctx.arc(0, 0, rStart, a0, a0 + 0.55);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Carved bronze outer ring.
    ctx.beginPath();
    ctx.arc(0, 0, 34, 0, Math.PI * 2);
    ctx.fillStyle = '#0D1412';
    ctx.fill();
    ctx.strokeStyle = isCritical ? '#FF6A5C' : isWarn ? '#F4B642' : '#B88A44';
    ctx.lineWidth = isCritical ? 4.2 : 3.2;
    ctx.stroke();

    // Rotating concentric carved stone spiral notches.
    const speedMult = breaching ? 3.4 : isCritical ? 2.1 : 1;
    for (let ring = 0; ring < 2; ring++) {
      ctx.save();
      ctx.rotate(time * (ring === 0 ? 1.1 : -1.9) * speedMult);
      const rr = ring === 0 ? 27 : 18;
      ctx.strokeStyle = isCritical
        ? 'rgba(255, 118, 96, 0.75)'
        : isWarn
          ? 'rgba(244, 182, 66, 0.65)'
          : pal.vortexGlow;
      ctx.globalAlpha = ring === 0 ? 0.55 : 0.75;
      ctx.lineWidth = ring === 0 ? 3 : 2.2;
      for (let i = 0; i < 4; i++) {
        const a0 = i * (Math.PI * 0.5);
        ctx.beginPath();
        ctx.arc(0, 0, rr, a0, a0 + 0.95);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Deep swirling void core.
    const core = ctx.createRadialGradient(0, 0, 2, 0, 0, 15);
    core.addColorStop(0, '#020403');
    core.addColorStop(0.75, '#070E0C');
    core.addColorStop(1, isCritical ? '#9E2A22' : pal.vortexGlow);
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawDangerTrackRim(
    ctx: CanvasRenderingContext2D,
    spline: SplinePath,
    dangerRatio: number,
    time: number,
  ): void {
    const startFrac = dangerRatio >= 0.9 ? 0.86 : 0.9;
    const startS = spline.length * startFrac;
    const pulse = 0.45 + 0.55 * Math.sin(time * (dangerRatio >= 0.9 ? 9.0 : 5.0));
    const lastIdx = spline.count - 1;
    const startIdx = Math.max(0, Math.min(lastIdx, Math.floor(startS)));
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(spline.xs[startIdx], spline.ys[startIdx]);
    for (let i = startIdx + 8; i < lastIdx; i += 8) {
      ctx.lineTo(spline.xs[i], spline.ys[i]);
    }
    ctx.lineTo(spline.xs[lastIdx], spline.ys[lastIdx]);
    ctx.lineCap = 'round';
    ctx.strokeStyle = dangerRatio >= 0.9 ? `rgba(240, 80, 62, ${0.22 + pulse * 0.3})` : `rgba(244, 162, 38, ${0.14 + pulse * 0.16})`;
    ctx.lineWidth = 54;
    ctx.stroke();
    ctx.restore();
  }

  private drawFreezeTrackOverlay(
    ctx: CanvasRenderingContext2D,
    spline: SplinePath,
    freezeTimer: number,
    time: number,
  ): void {
    const fade = Math.min(1, freezeTimer / 0.8);
    const lastIdx = spline.count - 1;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(spline.xs[0], spline.ys[0]);
    for (let i = 10; i < lastIdx; i += 10) {
      ctx.lineTo(spline.xs[i], spline.ys[i]);
    }
    ctx.lineTo(spline.xs[lastIdx], spline.ys[lastIdx]);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = `rgba(110, 232, 245, ${(0.18 + 0.08 * Math.sin(time * 5)) * fade})`;
    ctx.lineWidth = 48;
    ctx.stroke();
    ctx.restore();
  }

  private drawRewindChevrons(
    ctx: CanvasRenderingContext2D,
    spline: SplinePath,
    time: number,
    intensity: number,
  ): void {
    const spacing = 54;
    const scroll = (time * 165) % spacing;
    ctx.save();
    ctx.strokeStyle = `rgba(76, 232, 178, ${0.65 * intensity})`;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let s = spline.length - 36 - scroll; s > 36; s -= spacing) {
      spline.getPointAt(s, this.tmpPt);
      spline.getTangentAt(s, this.tmpTan);
      const ang = Math.atan2(-this.tmpTan.y, -this.tmpTan.x); // Backward toward Spawn Gate!
      ctx.save();
      ctx.translate(this.tmpPt.x, this.tmpPt.y);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(-6, -10);
      ctx.lineTo(6, 0);
      ctx.lineTo(-6, 10);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  private drawGoldenClearSweep(
    ctx: CanvasRenderingContext2D,
    spline: SplinePath,
    progress: number,
  ): void {
    const L = spline.length;
    const headS = Math.min(L, progress * L * 1.15);
    const tailS = Math.max(0, headS - 260);
    const step = 10;
    const pt = this.tmpPt;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Trailing golden radiance wash along cleared track.
    ctx.beginPath();
    let started = false;
    for (let s = 0; s <= headS; s += 16) {
      spline.getPointAt(s, pt);
      if (!started) {
        ctx.moveTo(pt.x, pt.y);
        started = true;
      } else {
        ctx.lineTo(pt.x, pt.y);
      }
    }
    if (started) {
      const fade = Math.max(0, 1 - progress * 0.45);
      ctx.strokeStyle = `rgba(255, 220, 118, ${0.28 * fade})`;
      ctx.lineWidth = 34;
      ctx.stroke();
    }

    // Bright traveling golden wave crest.
    ctx.beginPath();
    started = false;
    for (let s = tailS; s <= headS; s += step) {
      spline.getPointAt(s, pt);
      if (!started) {
        ctx.moveTo(pt.x, pt.y);
        started = true;
      } else {
        ctx.lineTo(pt.x, pt.y);
      }
    }
    if (started) {
      ctx.strokeStyle = 'rgba(255, 232, 148, 0.85)';
      ctx.lineWidth = 18;
      ctx.stroke();
      ctx.strokeStyle = '#FFF9DF';
      ctx.lineWidth = 6.5;
      ctx.stroke();
    }

    // Glowing spearhead orb at the leading edge of the wave.
    spline.getPointAt(headS, pt);
    const g = ctx.createRadialGradient(pt.x, pt.y, 2, pt.x, pt.y, 38);
    g.addColorStop(0, 'rgba(255, 250, 224, 0.98)');
    g.addColorStop(0.45, 'rgba(255, 206, 92, 0.65)');
    g.addColorStop(1, 'rgba(255, 206, 92, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 38, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawMagneticTethers(
    ctx: CanvasRenderingContext2D,
    spline: SplinePath,
    orbs: readonly ChainOrb[],
    time: number,
  ): void {
    let any = false;
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 1; i < orbs.length; i++) {
      const a = orbs[i - 1];
      const b = orbs[i];
      if (!b.magnetic) continue;
      if (b.visS - a.visS <= S_ORB + 1) continue;
      any = true;
      const s0 = Math.max(0, a.visS);
      const s1 = Math.min(spline.length, b.visS);
      ctx.beginPath();
      spline.getPointAt(s0, this.tmpPt);
      ctx.moveTo(this.tmpPt.x, this.tmpPt.y);
      for (let s = s0 + 12; s < s1; s += 12) {
        spline.getPointAt(s, this.tmpPt);
        ctx.lineTo(this.tmpPt.x, this.tmpPt.y);
      }
      spline.getPointAt(s1, this.tmpPt);
      ctx.lineTo(this.tmpPt.x, this.tmpPt.y);

      ctx.strokeStyle = 'rgba(255, 224, 130, 0.78)';
      ctx.lineWidth = 4.2 + Math.sin(time * 24) * 1.4;
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = time * 64;
      ctx.stroke();

      // Subtle bright core glint along the magnetic rollback arc.
      ctx.strokeStyle = 'rgba(255, 250, 220, 0.42)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    if (any) ctx.setLineDash([]);
    ctx.restore();
  }

  private drawBumper(ctx: CanvasRenderingContext2D, b: BumperRuntime): void {
    const springScale = b.springTimer > 0 ? 1 + 0.12 * Math.sin((b.springTimer / 0.12) * Math.PI) : 1;
    const flash = b.flashTimer > 0 ? b.flashTimer / 0.22 : 0;
    const ang = Math.atan2(b.y2 - b.y1, b.x2 - b.x1);
    const halfLen = b.length * 0.5;
    const r = b.halfThickness + 2;

    ctx.save();
    ctx.translate(b.cx, b.cy);
    ctx.rotate(ang);
    ctx.scale(springScale, springScale);

    // Stone pedestal shadow.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    this.roundRect(ctx, -halfLen - r - 2, -r + 5, (halfLen + r) * 2 + 4, r * 2 + 2, r + 2);
    ctx.fill();

    // Recessed dark bezel base.
    ctx.fillStyle = '#4A3415';
    this.roundRect(ctx, -halfLen - r, -r - 1, (halfLen + r) * 2, r * 2 + 2, r + 1);
    ctx.fill();

    // Brushed antique bronze body gradient.
    const grad = ctx.createLinearGradient(0, -r, 0, r);
    grad.addColorStop(0, flash > 0 ? '#FFF6D1' : '#FFE09E');
    grad.addColorStop(0.32, flash > 0 ? '#FFD170' : '#D4A557');
    grad.addColorStop(0.68, '#825E28');
    grad.addColorStop(1, '#4A3415');
    ctx.fillStyle = grad;
    this.roundRect(ctx, -halfLen - r + 1.5, -r + 1, (halfLen + r) * 2 - 3, r * 2 - 2, r - 1);
    ctx.fill();

    // Specular edge gleam strip.
    ctx.fillStyle = flash > 0 ? 'rgba(255,255,255,0.85)' : 'rgba(255, 240, 200, 0.45)';
    this.roundRect(ctx, -halfLen + 4, -r + 2.5, b.length - 8, 2.8, 1.4);
    ctx.fill();

    // Center diamond chevron gleam.
    ctx.fillStyle = flash > 0 ? '#FFFFFF' : '#FFE09E';
    ctx.beginPath();
    ctx.moveTo(0, -4);
    ctx.lineTo(7, 0);
    ctx.lineTo(0, 4);
    ctx.lineTo(-7, 0);
    ctx.closePath();
    ctx.fill();

    // Endcap bronze rivets.
    for (const sx of [-halfLen, halfLen]) {
      ctx.beginPath();
      ctx.arc(sx, 0, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = '#FFE09E';
      ctx.fill();
      ctx.strokeStyle = '#4A3415';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Impact glow flash aura.
    if (flash > 0) {
      ctx.strokeStyle = `rgba(255, 224, 130, ${flash * 0.9})`;
      ctx.lineWidth = 4 + flash * 5;
      this.roundRect(ctx, -halfLen - r - 2, -r - 3, (halfLen + r) * 2 + 4, r * 2 + 6, r + 3);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawAimPreview(ctx: CanvasRenderingContext2D, st: RenderState): void {
    const pv = st.preview;
    if (!pv) return;
    const armedType = st.armedSocket !== null ? st.sockets[st.armedSocket] : null;

    // Stasis Pulse live frost wave preview around turret when FREEZE is armed.
    if (armedType === 'freeze') {
      const pulse = (st.time * 0.9) % 1;
      ctx.save();
      ctx.beginPath();
      ctx.arc(st.turretPos.x, st.turretPos.y, 70 + pulse * 170, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(92, 225, 230, ${0.65 * (1 - pulse)})`;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (armedType === 'rewind') {
      return; // Rewind animated chevrons already pulse along the entire spline!
    }

    // Canopy Strike shows crisp target crosshairs on the frontmost 5 danger orbs (no ray needed).
    if (armedType === 'strike') {
      const pulse = 0.5 + 0.5 * Math.sin(st.time * 8);
      ctx.save();
      for (let i = 0; i < pv.blastIndices.length; i++) {
        const orb = st.orbs[pv.blastIndices[i]];
        if (!orb) continue;
        st.spline.getPointAt(Math.max(0, orb.visS), this.tmpPt);
        ctx.translate(this.tmpPt.x, this.tmpPt.y);
        ctx.strokeStyle = `rgba(255, 198, 96, ${0.7 + pulse * 0.3})`;
        ctx.lineWidth = 2.6;
        const rr = ORB_RADIUS + 5 + pulse * 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, rr, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, -rr - 7);
        ctx.lineTo(0, -rr + 5);
        ctx.moveTo(0, rr - 5);
        ctx.lineTo(0, rr + 7);
        ctx.stroke();
        ctx.translate(-this.tmpPt.x, -this.tmpPt.y);
      }
      ctx.restore();
      return;
    }

    // Dotted bounce preview segments (OR blazing golden bouncing laser for Sunbeam Piercer!).
    ctx.save();
    ctx.beginPath();
    ctx.rect(4, 4, ARENA_W - 8, ARENA_H - 8);
    ctx.clip();
    if (armedType === 'pierce') {
      const pulse = 0.5 + 0.5 * Math.sin(st.time * 7);
      ctx.lineCap = 'round';
      for (let sIdx = 0; sIdx < pv.segments.length; sIdx++) {
        const seg = pv.segments[sIdx];
        ctx.strokeStyle = `rgba(255, 209, 82, ${0.32 + pulse * 0.14})`;
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.moveTo(seg.x1, seg.y1);
        ctx.lineTo(seg.x2, seg.y2);
        ctx.stroke();
        ctx.strokeStyle = '#FFF6C8';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(seg.x1, seg.y1);
        ctx.lineTo(seg.x2, seg.y2);
        ctx.stroke();
      }
    } else {
      const dotSpacing = 20;
      let carry = 0;
      for (let sIdx = 0; sIdx < pv.segments.length; sIdx++) {
        const seg = pv.segments[sIdx];
        const dx = seg.x2 - seg.x1;
        const dy = seg.y2 - seg.y1;
        const len = Math.hypot(dx, dy);
        if (len < 4) continue;
        const ux = dx / len;
        const uy = dy / len;
        const postBounce = seg.bounceIndex > 0;
        const dotColor = armedType === 'blast'
          ? 'rgba(255, 178, 86, 0.88)'
          : armedType === 'zap'
            ? 'rgba(89, 232, 186, 0.9)'
            : armedType === 'convert'
              ? 'rgba(240, 140, 75, 0.9)'
              : armedType === 'prism' || st.shotSlot?.isPrism
                ? 'rgba(255, 240, 195, 0.9)'
                : postBounce
                  ? 'rgba(255, 200, 92, 0.88)'
                  : 'rgba(246, 232, 186, 0.54)';

        ctx.fillStyle = dotColor;
        const startD = sIdx === 0 ? 52 : Math.max(8, carry);
        let d = startD;
        while (d < len - 6) {
          const px = seg.x1 + ux * d;
          const py = seg.y1 + uy * d;
          ctx.beginPath();
          ctx.arc(px, py, postBounce ? 3.8 : 2.9, 0, Math.PI * 2);
          ctx.fill();
          d += dotSpacing;
        }
        carry = d - len;
      }
    }
    ctx.restore();

    // Bumper bounce nodes + crisp 2x / 2.5x bank tag pills.
    for (let i = 0; i < pv.bounceNodes.length; i++) {
      const node = pv.bounceNodes[i];
      ctx.save();
      ctx.translate(node.x, node.y);
      ctx.beginPath();
      ctx.arc(0, 0, 11 + Math.sin(st.time * 8) * 1.5, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 214, 102, 0.85)';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      const tag = node.bounceIndex >= 2 ? '2.5×' : '2×';
      const tx = Math.max(30, Math.min(ARENA_W - 30, node.x + node.nx * 24));
      const ty = Math.max(24, Math.min(ARENA_H - 24, node.y + node.ny * 24));
      ctx.translate(tx - node.x, ty - node.y);
      this.roundRect(ctx, -18, -10, 36, 20, 6);
      ctx.fillStyle = 'rgba(24, 18, 8, 0.9)';
      ctx.fill();
      ctx.strokeStyle = '#FFE09E';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = '#FFE6A8';
      ctx.font = '700 12px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, 0, 0.5);
      ctx.restore();
    }

    // Blast circle preview (128px radius).
    if (armedType === 'blast' && pv.hitPoint) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(pv.hitPoint.x, pv.hitPoint.y, BLAST_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 140, 52, 0.14)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 206, 102, 0.85)';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([10, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    } else if (pv.blockedByLimit && pv.hitPoint) {
      // Visual fizzle indicator when a shot would hit a 3rd bumper and burst.
      ctx.save();
      ctx.translate(pv.hitPoint.x, pv.hitPoint.y);
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(34, 16, 12, 0.72)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 130, 102, 0.85)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-4, -4);
      ctx.lineTo(4, 4);
      ctx.moveTo(4, -4);
      ctx.lineTo(-4, 4);
      ctx.stroke();
      ctx.restore();
    } else if (pv.hitOrbIndex >= 0 && st.orbs[pv.hitOrbIndex]?.armor > 0) {
      // Target reticle on armored Obsidian Shell orbs (shot cracks armor instead of inserting).
      const armored = st.orbs[pv.hitOrbIndex];
      st.spline.getPointAt(Math.max(0, armored.visS), this.tmpPt);
      ctx.save();
      ctx.translate(this.tmpPt.x, this.tmpPt.y);
      ctx.beginPath();
      ctx.arc(0, 0, ORB_RADIUS + 4 + Math.sin(st.time * 10) * 1.2, 0, Math.PI * 2);
      ctx.strokeStyle = pv.hitBumperCount >= 1 ? '#FFE09E' : '#DCE6F0';
      ctx.lineWidth = 2.8;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    } else if (pv.ghostPos && st.shotSlot) {
      // Ghost target insertion orb halo (+ compact bank-shot multiplier payoff pill!).
      const isBankMatch = pv.hitBumperCount >= 1 && pv.matchIndices.length > 0;
      ctx.save();
      ctx.beginPath();
      ctx.arc(pv.ghostPos.x, pv.ghostPos.y, ORB_RADIUS - 1, 0, Math.PI * 2);
      ctx.strokeStyle = isBankMatch ? '#FFF0A8' : pv.matchIndices.length > 0 ? '#FFE08A' : 'rgba(255, 240, 200, 0.52)';
      ctx.lineWidth = pv.matchIndices.length > 0 ? 3.2 : 1.8;
      ctx.setLineDash([5, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (isBankMatch) {
        const payTag = pv.hitBumperCount >= 2 ? '2.5×!' : '2×!';
        const px = Math.max(28, Math.min(ARENA_W - 28, pv.ghostPos.x));
        const py = Math.max(22, pv.ghostPos.y - ORB_RADIUS - 16);
        this.roundRect(ctx, px - 21, py - 10, 42, 20, 10);
        ctx.fillStyle = 'rgba(26, 18, 6, 0.92)';
        ctx.fill();
        ctx.strokeStyle = '#FFE08A';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.fillStyle = '#FFF2BE';
        ctx.font = '800 11.5px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(payTag, px, py + 0.5);
      }
      ctx.restore();
    }
  }

  private drawOnboardingHint(ctx: CanvasRenderingContext2D, st: RenderState): void {
    // Stage 1 gentle animated ricochet arc bouncing cleanly off the left bumper (zero text!).
    const alpha = Math.min(1, st.hintTimer / 0.8) * 0.78;
    const dx = Math.cos(st.hintAngle);
    const dy = Math.sin(st.hintAngle);
    const b = st.bumpers[0];

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#FFE09E';

    let hitDist = 175;
    let bounceX = 0;
    let bounceY = 0;
    let reflX = 0;
    let reflY = 0;
    let bounced = false;
    if (b) {
      const denom = dx * b.nx + dy * b.ny;
      if (Math.abs(denom) > 1e-4) {
        const sn = denom < 0 ? 1 : -1;
        const rnx = b.nx * sn;
        const rny = b.ny * sn;
        const t = ((b.x1 - st.turretPos.x) * rnx + (b.y1 - st.turretPos.y) * rny) / (dx * rnx + dy * rny);
        if (t > 40 && t < 320) {
          const hx = st.turretPos.x + dx * t;
          const hy = st.turretPos.y + dy * t;
          const ux = (b.x2 - b.x1) / b.length;
          const uy = (b.y2 - b.y1) / b.length;
          const proj = (hx - b.x1) * ux + (hy - b.y1) * uy;
          if (proj >= -16 && proj <= b.length + 16) {
            hitDist = t;
            bounceX = hx;
            bounceY = hy;
            const dot = dx * rnx + dy * rny;
            reflX = dx - 2 * dot * rnx;
            reflY = dy - 2 * dot * rny;
            bounced = true;
          }
        }
      }
    }

    for (let d = 62; d < hitDist - 12; d += 22) {
      ctx.beginPath();
      ctx.arc(st.turretPos.x + dx * d, st.turretPos.y + dy * d, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    if (bounced) {
      ctx.beginPath();
      ctx.arc(bounceX, bounceY, 10 + Math.sin(st.time * 8) * 2, 0, Math.PI * 2);
      ctx.strokeStyle = '#FFE09E';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      for (let d = 22; d <= 118; d += 24) {
        ctx.beginPath();
        ctx.arc(bounceX + reflX * d, bounceY + reflY * d, 3.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private drawChainOrbs(ctx: CanvasRenderingContext2D, st: RenderState): void {
    const { orbs, spline, preview, time, highContrast } = st;
    this.matchSet.clear();
    this.blastSet.clear();
    if (preview) {
      for (let i = 0; i < preview.matchIndices.length; i++) this.matchSet.add(preview.matchIndices[i]);
      for (let i = 0; i < preview.blastIndices.length; i++) this.blastSet.add(preview.blastIndices[i]);
    }
    const hasMatches = this.matchSet.size > 0;
    const hasBlasts = this.blastSet.size > 0;
    const sprites = highContrast ? this.orbSpritesHigh : this.orbSpritesStd;
    const drawSize = ORB_RADIUS * 2 * (this.spriteSize / (this.spriteSize * 0.88)); // Exact 44px diameter orb body!
    const half = drawSize * 0.5;
    const tmpPt = this.tmpPt;
    const sinkPt = spline.getPointAt(spline.length, this.tmpTan);

    const L = spline.length;
    const lipStart = L - 38;

    // First pass: soft grounded drop shadows on recessed track.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.44)';
    for (let i = 0; i < orbs.length; i++) {
      const orb = orbs[i];
      if (orb.visS < -18 || orb.visS > L + 8) continue;
      const clampedS = Math.max(0, Math.min(L, orb.visS));
      spline.getPointAt(clampedS, tmpPt);
      let x = tmpPt.x;
      let y = tmpPt.y;
      let sScale = 1;
      if (st.vortexBreachProgress > 0 && orb.visS > lipStart) {
        const u = Math.min(1, (orb.visS - lipStart) / 38);
        x = x + (sinkPt.x - x) * (u * u);
        y = y + (sinkPt.y - y) * (u * u);
        sScale = Math.max(0.06, 1 - u * 0.88);
      }
      ctx.beginPath();
      ctx.arc(x + 2, y + 5, (ORB_RADIUS - 1) * sScale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Second pass: crisp faceted gem orbs, roll rotation, armor collar, power-up countdown pie!
    for (let i = 0; i < orbs.length; i++) {
      const orb = orbs[i];
      if (orb.visS < -18 || orb.visS > L + 8) continue;
      const clampedS = Math.max(0, Math.min(L, orb.visS));
      spline.getPointAt(clampedS, tmpPt);
      let x = tmpPt.x;
      let y = tmpPt.y;
      let sScale = 1;
      let extraRot = 0;
      if (st.vortexBreachProgress > 0 && orb.visS > lipStart) {
        const u = Math.min(1, (orb.visS - lipStart) / 38);
        const dist0 = Math.hypot(x - sinkPt.x, y - sinkPt.y);
        const r = dist0 * (1 - u * 0.94);
        const a0 = Math.atan2(y - sinkPt.y, x - sinkPt.x);
        extraRot = u * 2.4;
        x = sinkPt.x + Math.cos(a0 + u * 1.45) * r;
        y = sinkPt.y + Math.sin(a0 + u * 1.45) * r;
        sScale = Math.max(0.06, 1 - u * 0.9);
      }

      const highlightMatch = hasMatches && this.matchSet.has(i);
      const highlightBlast = hasBlasts && this.blastSet.has(i);

      // Subtle danger shiver on frontmost 4 orbs when approaching vortex sink.
      let shiverX = 0;
      let shiverY = 0;
      if (
        !st.reducedMotion &&
        st.freezeTimer <= 0 &&
        st.vortexBreachProgress <= 0 &&
        st.dangerRatio >= 0.78 &&
        i >= orbs.length - 4
      ) {
        const intensity = Math.min(1, (st.dangerRatio - 0.78) / 0.18) * 1.9;
        shiverX = Math.sin(time * 42 + orb.uid * 1.7) * intensity;
        shiverY = Math.cos(time * 38 + orb.uid * 2.3) * intensity * 0.75;
      }

      if (highlightMatch || highlightBlast) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(x + shiverX, y + shiverY, ORB_RADIUS + 4.5 + Math.sin(time * 12) * 1.2, 0, Math.PI * 2);
        ctx.strokeStyle = highlightBlast ? '#FF8B3E' : '#FFE48E';
        ctx.lineWidth = 3.2;
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.translate(x + shiverX, y + shiverY);
      ctx.scale(sScale, sScale);

      // Elastic marble-clack squash-stretch along track tangent when gaps collide.
      if (orb.clackTimer && orb.clackTimer > 0) {
        const ct = orb.clackTimer / 0.22;
        const wave = Math.sin(ct * Math.PI * 2.2) * ct;
        const tan = spline.getTangentAt(clampedS, this.tmpTan);
        const tang = Math.atan2(tan.y, tan.x);
        ctx.rotate(tang);
        ctx.scale(1 - 0.12 * wave, 1 + 0.15 * wave);
        ctx.rotate(-tang);
      }

      // Gentle rolling glyph angle proportional to distance rolled.
      const sprite = sprites[orb.color];
      ctx.save();
      ctx.rotate(orb.visS * 0.018 + orb.rollSeed + extraRot);
      ctx.drawImage(sprite, -half, -half, drawSize, drawSize);
      ctx.restore();

      // Cracked Obsidian Shell collar (open center window clearly displays inner color + glyph!).
      if (orb.armor > 0 && this.obsidianOverlay) {
        ctx.drawImage(this.obsidianOverlay, -half, -half, drawSize, drawSize);
      }

      // Embedded track power-up orb: bold icon + radial 12s pie-countdown ring + diagonal shine sweep!
      if (orb.powerUp) {
        this.drawTrackPowerUpOverlay(ctx, orb.powerUp, orb.powerUpTimer, time);
        if (!st.reducedMotion) {
          const cycle = (time + orb.uid * 0.73) % 2.4;
          if (cycle < 0.55) {
            const p = cycle / 0.55;
            ctx.save();
            ctx.beginPath();
            ctx.arc(0, 0, ORB_RADIUS - 2, 0, Math.PI * 2);
            ctx.clip();
            const sx = -32 + p * 64;
            ctx.rotate(-Math.PI * 0.25);
            ctx.fillStyle = 'rgba(255, 250, 224, 0.34)';
            ctx.fillRect(sx - 5, -30, 10, 60);
            ctx.restore();
          }
        }
      }

      // Spawn/reroll shimmer halo.
      if (orb.shimmerTimer > 0) {
        const a = Math.min(1, orb.shimmerTimer / 0.35);
        ctx.beginPath();
        ctx.arc(0, 0, ORB_RADIUS + 3 * (1 - a), 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 245, 200, ${a * 0.9})`;
        ctx.lineWidth = 3;
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  private drawTrackPowerUpOverlay(
    ctx: CanvasRenderingContext2D,
    type: PowerUpType,
    timer: number,
    time: number,
  ): void {
    const spec = POWERUP_SPECS[type];
    const frac = Math.max(0, Math.min(1, timer / TRACK_PU_LIFETIME));
    const urgent = timer <= TRACK_PU_WARN;
    const pulse = urgent ? 0.5 + 0.5 * Math.sin(time * 16) : 0;

    // Dark backing disc for clear icon readability.
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10, 16, 14, 0.72)';
    ctx.fill();

    // Pulsing warning halo during final 3 seconds.
    if (urgent) {
      ctx.beginPath();
      ctx.arc(0, 0, ORB_RADIUS + 3 + pulse * 5, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 114, 86, ${0.45 + pulse * 0.5})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // Radial pie-countdown ring (gold -> coral).
    ctx.beginPath();
    ctx.arc(0, 0, ORB_RADIUS - 1, -Math.PI * 0.5, -Math.PI * 0.5 + frac * Math.PI * 2);
    ctx.strokeStyle = urgent ? '#FF6B57' : '#FFE07D';
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Crisp power-up emblem icon.
    this.drawPowerUpIcon(ctx, type, 0, 0, 11, spec.glow);
  }

  private drawPowerUpIcon(
    ctx: CanvasRenderingContext2D,
    type: PowerUpType,
    cx: number,
    cy: number,
    r: number,
    color: string,
  ): void {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (type === 'blast') {
      // Solar starburst flame emblem.
      ctx.beginPath();
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        const rad = i % 2 === 0 ? r * 1.1 : r * 0.52;
        if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.fill();
    } else if (type === 'freeze') {
      // Crisp 6-arm crystal snowflake.
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * -r, Math.sin(a) * -r);
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'rewind') {
      // Double reverse chevron arrows.
      for (const ox of [-r * 0.32, r * 0.36]) {
        ctx.beginPath();
        ctx.moveTo(ox + r * 0.35, -r * 0.62);
        ctx.lineTo(ox - r * 0.35, 0);
        ctx.lineTo(ox + r * 0.35, r * 0.62);
        ctx.stroke();
      }
    } else if (type === 'pierce') {
      // Bouncing golden sunbeam spear/diamond bolt.
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.15);
      ctx.lineTo(r * 0.42, 0);
      ctx.lineTo(0, r * 1.15);
      ctx.lineTo(-r * 0.42, 0);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-r * 0.85, 0);
      ctx.lineTo(r * 0.85, 0);
      ctx.stroke();
    } else if (type === 'convert') {
      // Swapping twin color droplets / cyclic arrows.
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.72, -Math.PI * 0.85, Math.PI * 0.05);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.72, Math.PI * 0.15, Math.PI * 1.05);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-r * 0.35, -r * 0.18, r * 0.25, 0, Math.PI * 2);
      ctx.arc(r * 0.35, r * 0.18, r * 0.25, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'zap') {
      // Sharp branching lightning bolt.
      ctx.beginPath();
      ctx.moveTo(r * 0.18, -r * 1.1);
      ctx.lineTo(-r * 0.52, r * 0.05);
      ctx.lineTo(r * 0.05, r * 0.05);
      ctx.lineTo(-r * 0.22, r * 1.1);
      ctx.lineTo(r * 0.55, -r * 0.18);
      ctx.lineTo(-r * 0.04, -r * 0.18);
      ctx.closePath();
      ctx.fill();
    } else if (type === 'strike') {
      // Triple descending sky bolts onto target bar.
      for (const ox of [-r * 0.58, 0, r * 0.58]) {
        ctx.beginPath();
        ctx.moveTo(ox, -r * 0.92);
        ctx.lineTo(ox, r * 0.42);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(-r * 0.78, r * 0.78);
      ctx.lineTo(r * 0.78, r * 0.78);
      ctx.stroke();
    } else {
      // Prism Core 8-ray sparkle.
      ctx.beginPath();
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8;
        const rad = i % 2 === 0 ? r * 1.15 : r * 0.32;
        if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  private drawProjectile(
    ctx: CanvasRenderingContext2D,
    p: Projectile,
    highContrast: boolean,
    time: number,
  ): void {
    const drawSize = ORB_RADIUS * 2 * (this.spriteSize / (this.spriteSize * 0.88));
    const half = drawSize * 0.5;
    ctx.save();
    ctx.translate(p.x, p.y);

    // Tapered glowing comet ribbon trail using recent positions (gold-charged after bank ricochets!).
    const isGoldBank = p.bounces >= 1;
    const baseRgb = p.powerUp === 'blast'
      ? '255, 168, 62'
      : p.powerUp === 'zap'
        ? '89, 232, 186'
        : p.powerUp === 'convert'
          ? '240, 140, 75'
          : p.isPrism
            ? '255, 244, 184'
            : p.bounces >= 2
              ? '255, 238, 128'
              : isGoldBank
                ? '255, 212, 102'
                : '255, 224, 158';
    const maxW = p.powerUp ? 28 : p.bounces >= 2 ? 26 : isGoldBank ? 22 : 18;
    const trailPts = p.trail;
    if (trailPts.length >= 2) {
      ctx.lineCap = 'round';
      for (let i = 1; i < trailPts.length; i++) {
        const frac = i / trailPts.length;
        const p0 = trailPts[i - 1];
        const p1 = trailPts[i];
        ctx.strokeStyle = `rgba(${baseRgb}, ${(0.08 + frac * (isGoldBank ? 0.62 : 0.42)).toFixed(3)})`;
        ctx.lineWidth = Math.max(2, maxW * frac);
        ctx.beginPath();
        ctx.moveTo(p0.x - p.x, p0.y - p.y);
        ctx.lineTo(p1.x - p.x, p1.y - p.y);
        ctx.stroke();
      }
    } else {
      const speed = Math.hypot(p.vx, p.vy) || 1;
      const ux = -p.vx / speed;
      const uy = -p.vy / speed;
      const trailGrad = ctx.createLinearGradient(0, 0, ux * 42, uy * 42);
      trailGrad.addColorStop(0, `rgba(${baseRgb}, 0.56)`);
      trailGrad.addColorStop(1, `rgba(${baseRgb}, 0)`);
      ctx.strokeStyle = trailGrad;
      ctx.lineWidth = maxW;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(ux * 42, uy * 42);
      ctx.stroke();
    }

    // Double-bank corona glow around ricocheted orb.
    if (isGoldBank) {
      ctx.beginPath();
      ctx.arc(0, 0, ORB_RADIUS + (p.bounces >= 2 ? 7 : 4.5), 0, Math.PI * 2);
      ctx.strokeStyle = p.bounces >= 2 ? 'rgba(255, 246, 178, 0.9)' : 'rgba(255, 214, 108, 0.65)';
      ctx.lineWidth = p.bounces >= 2 ? 3.5 : 2.2;
      ctx.stroke();
    }

    if (p.powerUp === 'blast') {
      if (this.blastSprite) {
        ctx.drawImage(this.blastSprite, -half, -half, drawSize, drawSize);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, ORB_RADIUS, 0, Math.PI * 2);
        ctx.fillStyle = '#FF9A3C';
        ctx.fill();
        this.drawPowerUpIcon(ctx, 'blast', 0, 0, 12, '#FFF9D8');
      }
    } else if (p.powerUp === 'convert' || p.powerUp === 'zap') {
      const spec = POWERUP_SPECS[p.powerUp];
      ctx.beginPath();
      ctx.arc(0, 0, ORB_RADIUS - 1, 0, Math.PI * 2);
      ctx.fillStyle = p.powerUp === 'convert' ? ORB_COLORS[p.color].fill : spec.accent;
      ctx.fill();
      ctx.strokeStyle = spec.glow;
      ctx.lineWidth = 3;
      ctx.stroke();
      this.drawPowerUpIcon(ctx, p.powerUp, 0, 0, 11.5, spec.glow);
    } else if (p.isPrism && this.prismSprite) {
      ctx.rotate(time * 4.5);
      ctx.drawImage(this.prismSprite, -half, -half, drawSize, drawSize);
    } else {
      const sprite = (highContrast ? this.orbSpritesHigh : this.orbSpritesStd)[p.color];
      ctx.drawImage(sprite, -half, -half, drawSize, drawSize);
    }

    ctx.restore();
  }

  private drawTurretAndSockets(ctx: CanvasRenderingContext2D, st: RenderState): void {
    const { turretPos, aimAngle, charge, chargeFlashTimer, shotSlot, reserveSlot, sockets, armedSocket, highContrast, time } = st;
    const tx = turretPos.x;
    const ty = turretPos.y;

    // 1. Flanking Antique Bronze Power-Up Sockets (left = 1/Q, right = 2/E).
    const socketPositions: Vec2[] = [
      { x: tx - SOCKET_OFFSET_X, y: ty + SOCKET_OFFSET_Y },
      { x: tx + SOCKET_OFFSET_X, y: ty + SOCKET_OFFSET_Y },
    ];

    for (let i = 0; i < 2; i++) {
      const sp = socketPositions[i];
      const item = sockets[i];
      const armed = armedSocket === i;

      // Connecting bronze strut bar to turret pedestal.
      ctx.strokeStyle = '#6E4E20';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(tx + (i === 0 ? -36 : 36), ty + 14);
      ctx.lineTo(sp.x, sp.y);
      ctx.stroke();
      ctx.strokeStyle = '#B88A44';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      ctx.save();
      ctx.translate(sp.x, sp.y);

      // Shadow.
      ctx.beginPath();
      ctx.arc(0, 4, SOCKET_RADIUS + 2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
      ctx.fill();

      // Armed glowing halo ring (or gentle breathing cue when occupied so touch players spot charges).
      if (armed) {
        ctx.beginPath();
        ctx.arc(0, 0, SOCKET_RADIUS + 6 + Math.sin(time * 10) * 1.8, 0, Math.PI * 2);
        ctx.strokeStyle = item ? POWERUP_SPECS[item].glow : '#FFE09E';
        ctx.lineWidth = 3.5;
        ctx.stroke();
      } else if (item) {
        const breath = 0.5 + 0.5 * Math.sin(time * 3.8 + i * 1.2);
        ctx.beginPath();
        ctx.arc(0, 0, SOCKET_RADIUS + 3.5 + breath * 2.5, 0, Math.PI * 2);
        ctx.strokeStyle = POWERUP_SPECS[item].glow;
        ctx.globalAlpha = 0.28 + breath * 0.26;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Outer bronze socket bezel.
      const rim = ctx.createLinearGradient(0, -SOCKET_RADIUS, 0, SOCKET_RADIUS);
      rim.addColorStop(0, '#FFE09E');
      rim.addColorStop(0.5, '#B88A44');
      rim.addColorStop(1, '#4A3415');
      ctx.beginPath();
      ctx.arc(0, 0, SOCKET_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = rim;
      ctx.fill();

      // Dark socket well.
      ctx.beginPath();
      ctx.arc(0, 0, SOCKET_RADIUS - 5, 0, Math.PI * 2);
      ctx.fillStyle = item ? POWERUP_SPECS[item].accent : '#141E1A';
      ctx.fill();

      if (item) {
        const spec = POWERUP_SPECS[item];
        const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, SOCKET_RADIUS - 5);
        glow.addColorStop(0, spec.color + 'AA');
        glow.addColorStop(1, spec.accent + '00');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 0, SOCKET_RADIUS - 5, 0, Math.PI * 2);
        ctx.fill();

        this.drawPowerUpIcon(ctx, item, 0, 0, 12.5, spec.glow);
      } else {
        // Subtle empty socket lotus mark.
        ctx.strokeStyle = 'rgba(255, 224, 158, 0.16)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, 9, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Engraved key cap hint (1 / 2) at bottom edge.
      ctx.fillStyle = 'rgba(18, 28, 23, 0.92)';
      ctx.strokeStyle = '#825E28';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, SOCKET_RADIUS - 2, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = armed ? '#FFFFFF' : '#E8C882';
      ctx.font = '700 10.5px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), 0, SOCKET_RADIUS - 1.5);

      ctx.restore();
    }

    // 2. Main Sun-Lotus Turret Base & Diegetic Charge Ring (outerRadius = 52 px).
    ctx.save();
    ctx.translate(tx, ty);

    // Pre-compute charge & armed power-up for ground aura + lotus halo.
    const chargeFrac = Math.max(0, Math.min(1, charge / CHARGE_MAX));
    const isFull = charge >= CHARGE_MAX || chargeFlashTimer > 0;
    const isHigh = chargeFrac >= 0.75;
    const armedTypeAura = armedSocket !== null ? sockets[armedSocket] : null;

    // Element-themed armed ground aura beneath turret pedestal.
    if (armedTypeAura) {
      const spec = POWERUP_SPECS[armedTypeAura];
      const pulse = st.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(time * 7.2);
      const auraR = 68 + pulse * 6;
      const ag = ctx.createRadialGradient(0, 0, 42, 0, 0, auraR + 10);
      ag.addColorStop(0, spec.color + '00');
      ag.addColorStop(0.55, spec.color + '44');
      ag.addColorStop(1, spec.glow + '00');
      ctx.fillStyle = ag;
      ctx.beginPath();
      ctx.arc(0, 0, auraR + 10, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      if (!st.reducedMotion) ctx.rotate(time * (armedTypeAura === 'rewind' ? -1.4 : 1.1));
      ctx.strokeStyle = spec.glow;
      ctx.globalAlpha = 0.55 + pulse * 0.35;
      ctx.lineWidth = 2.6;
      ctx.setLineDash(armedTypeAura === 'pierce' ? [18, 12] : [9, 9]);
      ctx.beginPath();
      ctx.arc(0, 0, 64 + pulse * 2.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Slow-rotating 8-point golden lotus halo when Prism Core Charge is full.
    if (isFull) {
      ctx.save();
      if (!st.reducedMotion) ctx.rotate(time * 0.55);
      ctx.strokeStyle = 'rgba(255, 232, 148, 0.45)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 58, Math.sin(a) * 58);
        ctx.lineTo(Math.cos(a) * 69, Math.sin(a) * 69);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Dais shadow.
    ctx.beginPath();
    ctx.arc(0, 5, 58, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.56)';
    ctx.fill();

    // Outer stone pedestal ring.
    ctx.beginPath();
    ctx.arc(0, 0, 56, 0, Math.PI * 2);
    ctx.fillStyle = '#1D2C26';
    ctx.fill();
    ctx.strokeStyle = '#4E6B5D';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 12 carved bronze lotus petal notches surrounding Charge Ring.
    const wispHit = st.lotusPulseTimer > 0 ? st.lotusPulseTimer / 0.22 : 0;
    const petalBloom = (isFull ? 3.2 + 1.8 * Math.sin(time * 6.0) : isHigh ? 1.0 + 1.0 * Math.sin(time * 4.2) : 0) + wispHit * 3.0;
    const petalPulse = isFull ? 0.65 + 0.35 * Math.sin(time * 6.2) : isHigh ? 0.35 + 0.25 * Math.sin(time * 4.2) : 0;

    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6 - Math.PI * 0.5;
      const lit = i / 12 < chargeFrac || isFull;
      ctx.save();
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(42, -4);
      ctx.quadraticCurveTo(51 + petalBloom * 0.5, 0, 56 + (lit ? petalBloom : 0), 0);
      ctx.quadraticCurveTo(51 + petalBloom * 0.5, 0, 42, 4);
      ctx.closePath();
      ctx.fillStyle = lit
        ? isFull
          ? `rgba(255, 232, 148, ${0.72 + petalPulse * 0.28})`
          : wispHit > 0.05
            ? '#FFE9A8'
            : '#D9AE5B'
        : '#38463E';
      ctx.fill();
      ctx.restore();
    }

    // Diegetic Charge Ring track & arc fill.
    ctx.beginPath();
    ctx.arc(0, 0, 48, 0, Math.PI * 2);
    ctx.strokeStyle = '#141B17';
    ctx.lineWidth = 7.5;
    ctx.stroke();

    if (chargeFrac > 0.005) {
      ctx.beginPath();
      ctx.arc(0, 0, 48, -Math.PI * 0.5, -Math.PI * 0.5 + chargeFrac * Math.PI * 2);
      ctx.strokeStyle = isFull || wispHit > 0.2 ? '#FFF0A8' : '#E8BA61';
      ctx.lineWidth = 6.2 + wispHit * 2.2;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // 3. Rotating launcher carriage, tailpiece (with visible reserveSlot orb), and barrel!
    ctx.rotate(aimAngle);
    ctx.translate(-st.recoilOffset, 0);

    // Antique bronze turret chassis.
    const bodyGrad = ctx.createLinearGradient(0, -34, 0, 34);
    bodyGrad.addColorStop(0, '#FFE09E');
    bodyGrad.addColorStop(0.38, '#B88A44');
    bodyGrad.addColorStop(0.75, '#7A5622');
    bodyGrad.addColorStop(1, '#4A3415');

    // Barrel nozzle prongs pointing forward (+X).
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = '#33220B';
    ctx.lineWidth = 2;
    this.roundRect(ctx, 10, -24, 34, 12, 4);
    ctx.fill();
    ctx.stroke();
    this.roundRect(ctx, 10, 12, 34, 12, 4);
    ctx.fill();
    ctx.stroke();

    // Central carved circular shield & tailpiece tray.
    ctx.beginPath();
    ctx.arc(0, 0, 31, 0, Math.PI * 2);
    ctx.fillStyle = bodyGrad;
    ctx.fill();
    ctx.strokeStyle = '#FFE09E';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Dark recessed center nest.
    ctx.beginPath();
    ctx.arc(0, 0, 21, 0, Math.PI * 2);
    ctx.fillStyle = '#121E19';
    ctx.fill();

    // Tailpiece bezel housing the reserve (Next) orb behind turret center.
    ctx.beginPath();
    ctx.arc(-25, 0, 14.5, 0, Math.PI * 2);
    ctx.fillStyle = '#4A3415';
    ctx.fill();
    ctx.strokeStyle = '#D9AE5B';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    const sprites = highContrast ? this.orbSpritesHigh : this.orbSpritesStd;
    const armedType = armedSocket !== null ? sockets[armedSocket] : null;

    // Reserve orb visibly nestled on tailpiece.
    if (reserveSlot) {
      const rSize = 24;
      if (reserveSlot.isPrism && this.prismSprite) {
        ctx.drawImage(this.prismSprite, -25 - rSize * 0.5, -rSize * 0.5, rSize, rSize);
      } else {
        ctx.drawImage(sprites[reserveSlot.color], -25 - rSize * 0.5, -rSize * 0.5, rSize, rSize);
      }
    }

    // Active loaded barrel orb (morphs cleanly when BLAST / PRISM / FREEZE / REWIND is armed!).
    const muzzleX = 24;
    const drawSize = ORB_RADIUS * 1.92 * (this.spriteSize / (this.spriteSize * 0.88));
    const half = drawSize * 0.5;
    if (armedType === 'blast') {
      if (this.blastSprite) {
        ctx.drawImage(this.blastSprite, muzzleX - half, -half, drawSize, drawSize);
      } else {
        ctx.beginPath();
        ctx.arc(muzzleX, 0, 21, 0, Math.PI * 2);
        ctx.fillStyle = '#FF9A3C';
        ctx.fill();
        this.drawPowerUpIcon(ctx, 'blast', muzzleX, 0, 11.5, '#FFFFFF');
      }
    } else if (armedType === 'freeze' || armedType === 'rewind' || armedType === 'pierce' || armedType === 'zap' || armedType === 'strike' || armedType === 'convert') {
      const spec = POWERUP_SPECS[armedType];
      ctx.beginPath();
      ctx.arc(muzzleX, 0, 20, 0, Math.PI * 2);
      ctx.fillStyle = armedType === 'convert' && shotSlot ? ORB_COLORS[shotSlot.color].fill : spec.accent;
      ctx.fill();
      ctx.strokeStyle = spec.glow;
      ctx.lineWidth = 2.6;
      ctx.stroke();
      this.drawPowerUpIcon(ctx, armedType, muzzleX, 0, 11.5, spec.glow);
    } else if (shotSlot) {
      if ((shotSlot.isPrism || armedType === 'prism') && this.prismSprite) {
        ctx.save();
        ctx.translate(muzzleX, 0);
        ctx.rotate(time * 2.2);
        ctx.drawImage(this.prismSprite, -half, -half, drawSize, drawSize);
        ctx.restore();
      } else {
        ctx.drawImage(sprites[shotSlot.color], muzzleX - half, -half, drawSize, drawSize);
      }

      if (shotSlot.shimmerTimer > 0 || st.barrelGuardTimer > 0) {
        const a = Math.max(shotSlot.shimmerTimer, st.barrelGuardTimer) / 0.35;
        ctx.beginPath();
        ctx.arc(muzzleX, 0, 22, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 240, 180, ${Math.min(1, a)})`;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    }

    // Center swap icon dot cue (very subtle).
    ctx.fillStyle = 'rgba(255, 224, 158, 0.52)';
    ctx.beginPath();
    ctx.arc(-2, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, particles: readonly Particle[]): void {
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (!p.active) continue;
      const t = Math.max(0, Math.min(1, p.life / p.maxLife));
      const alpha = p.alpha * Math.max(0, 1 - t * t);
      if (alpha <= 0.01) continue;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);

      if (p.kind === 'ring') {
        const rad = p.size * (0.35 + t * 2.2);
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1, 5 * (1 - t));
        ctx.stroke();
      } else if (p.kind === 'shard') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(0, -p.size);
        ctx.lineTo(p.size * 0.75, 0);
        ctx.lineTo(-p.size * 0.35, p.size * 0.85);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === 'spark') {
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size * 1.4, -p.size * 0.35, p.size * 2.8, p.size * 0.7);
      } else if (p.kind === 'petal') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size * 1.15, p.size * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'shell') {
        // Curved dark metallic Obsidian Shell arc fragment with silver specular rim.
        ctx.strokeStyle = '#38404B';
        ctx.lineWidth = Math.max(2.2, p.size * 0.62);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 1.15, -0.75, 0.75);
        ctx.stroke();
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.2, p.size * 0.24);
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 1.24, -0.65, 0.65);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, p.size * (1 - t * 0.4), 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  private drawPopups(ctx: CanvasRenderingContext2D, popups: readonly FloatingPopup[]): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < popups.length; i++) {
      const pop = popups[i];
      if (!pop.active) continue;
      const frac = Math.max(0, Math.min(1, pop.life / pop.maxLife));
      const alpha = frac < 0.7 ? 1 : (1 - frac) / 0.3;
      const popScale = frac < 0.14 ? 0.65 + (frac / 0.14) * 0.45 : 1.05 - frac * 0.12;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(pop.x, pop.y);
      ctx.scale(popScale * pop.scale, popScale * pop.scale);
      ctx.font = '800 22px ui-sans-serif, system-ui, sans-serif';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(10, 16, 13, 0.85)';
      ctx.strokeText(pop.text, 0, 0);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, 0, 0);
      if (pop.subText) {
        ctx.font = '700 13px ui-sans-serif, system-ui, sans-serif';
        ctx.lineWidth = 3.5;
        ctx.strokeText(pop.subText, 0, 20);
        ctx.fillStyle = '#FFE6A8';
        ctx.fillText(pop.subText, 0, 20);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  private drawPowerFx(ctx: CanvasRenderingContext2D, fxList: readonly PowerBeamFx[]): void {
    if (fxList.length === 0) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < fxList.length; i++) {
      const fx = fxList[i];
      const t = Math.max(0, Math.min(1, fx.life / Math.max(0.001, fx.maxLife)));
      const alpha = Math.max(0, 1 - t * t);
      ctx.globalAlpha = alpha;

      if (fx.kind === 'beam') {
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = fx.width * (1.15 - t * 0.65);
        ctx.beginPath();
        ctx.moveTo(fx.x1, fx.y1);
        ctx.lineTo(fx.x2, fx.y2);
        ctx.stroke();

        ctx.strokeStyle = fx.glow;
        ctx.lineWidth = Math.max(2, fx.width * 0.34 * (1 - t * 0.45));
        ctx.beginPath();
        ctx.moveTo(fx.x1, fx.y1);
        ctx.lineTo(fx.x2, fx.y2);
        ctx.stroke();
      } else if (fx.kind === 'bolt') {
        // Descending sky pillar bolt from canopy ceiling down onto target orb.
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = fx.width * (1.2 - t * 0.7);
        ctx.beginPath();
        ctx.moveTo(fx.x1, fx.y1);
        ctx.lineTo(fx.x2, fx.y2);
        ctx.stroke();

        ctx.strokeStyle = fx.glow;
        ctx.lineWidth = Math.max(2, fx.width * 0.36 * (1 - t * 0.5));
        ctx.beginPath();
        ctx.moveTo(fx.x1, fx.y1);
        ctx.lineTo(fx.x2, fx.y2);
        ctx.stroke();

        ctx.fillStyle = fx.glow;
        ctx.beginPath();
        ctx.arc(fx.x2, fx.y2, (16 + (1 - t) * 14), 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Jagged chain-lightning arc between target orbs.
        const dx = fx.x2 - fx.x1;
        const dy = fx.y2 - fx.y1;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const segs = 5;
        ctx.beginPath();
        ctx.moveTo(fx.x1, fx.y1);
        for (let s = 1; s < segs; s++) {
          const f = s / segs;
          const jitter = Math.sin(fx.seed * 17.3 + s * 6.1 + t * 14) * 16;
          ctx.lineTo(fx.x1 + dx * f + nx * jitter, fx.y1 + dy * f + ny * jitter);
        }
        ctx.lineTo(fx.x2, fx.y2);
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = fx.width * (1.1 - t * 0.6);
        ctx.stroke();
        ctx.strokeStyle = fx.glow;
        ctx.lineWidth = Math.max(1.5, fx.width * 0.35);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawChargeWisps(ctx: CanvasRenderingContext2D, wisps: readonly ChargeWisp[]): void {
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < wisps.length; i++) {
      const w = wisps[i];
      if (!w.active) continue;
      const t = Math.max(0, Math.min(1, w.life / w.maxLife));
      const fade = t < 0.15 ? t / 0.15 : t > 0.85 ? (1 - t) / 0.15 : 1;
      ctx.globalAlpha = Math.max(0, fade * 0.9);
      ctx.strokeStyle = w.color;
      ctx.lineWidth = w.size * 1.1;
      ctx.beginPath();
      ctx.moveTo(w.prevX, w.prevY);
      ctx.lineTo(w.x, w.y);
      ctx.stroke();

      ctx.fillStyle = '#FFF9DF';
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.size * 0.72, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawAtmosphericOverlay(
    ctx: CanvasRenderingContext2D,
    biome: BiomeId,
    time: number,
    frozen: boolean,
    dangerRatio: number,
    chainLevel: number,
    breaching: boolean,
    reducedMotion: boolean,
  ): void {
    ctx.save();
    if (biome === 'emerald') {
      // Slow sunlit drifting pollen & tiny canopy leaf specks.
      for (let i = 0; i < 6; i++) {
        const px = ((i * 139 + time * (14 + (i % 3) * 4)) % (ARENA_W + 60)) - 30;
        const py = ((i * 173 + time * (22 + (i % 2) * 8) + Math.sin(time * 0.9 + i) * 26) % (ARENA_H + 60)) - 30;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(time * (0.45 + (i % 3) * 0.12) + i);
        ctx.globalAlpha = 0.28;
        ctx.fillStyle = i % 2 === 0 ? '#97E59D' : '#F4DC8B';
        ctx.beginPath();
        ctx.ellipse(0, 0, i % 2 === 0 ? 5.2 : 2.6, i % 2 === 0 ? 2.4 : 2.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else if (biome === 'amber') {
      // Soft translucent waterfall mist drift at corners matching corner cascades.
      const mist = 0.08 + 0.03 * Math.sin(time * 0.9);
      const gradTL = ctx.createRadialGradient(85, 85, 10, 85, 85, 185);
      gradTL.addColorStop(0, `rgba(216, 236, 228, ${mist})`);
      gradTL.addColorStop(1, 'rgba(216, 236, 228, 0)');
      ctx.fillStyle = gradTL;
      ctx.fillRect(0, 0, 270, 270);

      const mistBR = 0.065 + 0.025 * Math.sin(time * 0.75 + 1.8);
      const gradBR = ctx.createRadialGradient(ARENA_W - 80, ARENA_H - 80, 10, ARENA_W - 80, ARENA_H - 80, 175);
      gradBR.addColorStop(0, `rgba(244, 220, 178, ${mistBR})`);
      gradBR.addColorStop(1, 'rgba(244, 220, 178, 0)');
      ctx.fillStyle = gradBR;
      ctx.fillRect(ARENA_W - 260, ARENA_H - 260, 260, 260);
    } else if (biome === 'moonlit') {
      // Soft breathing warm amber fireflies near outer canopy (< 1 Hz calm glow).
      for (let i = 0; i < 8; i++) {
        const edgeX = i % 2 === 0 ? 48 + ((i * 29) % 120) : ARENA_W - 48 - ((i * 31) % 120);
        const edgeY = 90 + ((i * 119) % (ARENA_H - 180));
        const fx = edgeX + Math.sin(time * 0.65 + i * 1.4) * 20;
        const fy = edgeY + Math.cos(time * 0.52 + i * 1.9) * 16;
        const glow = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(time * 2.1 + i * 2.3));
        ctx.globalAlpha = glow * 0.45;
        ctx.fillStyle = '#F5C76B';
        ctx.beginPath();
        ctx.arc(fx, fy, 7.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = glow * 0.9;
        ctx.fillStyle = '#FFF3C4';
        ctx.beginPath();
        ctx.arc(fx, fy, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (frozen) {
      const fGrad = ctx.createRadialGradient(ARENA_W * 0.5, ARENA_H * 0.5, 220, ARENA_W * 0.5, ARENA_H * 0.5, 580);
      fGrad.addColorStop(0, 'rgba(92, 225, 230, 0)');
      fGrad.addColorStop(1, 'rgba(92, 225, 230, 0.22)');
      ctx.globalAlpha = 1;
      ctx.fillStyle = fGrad;
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);
    }

    // Subtle combo escalation warm gold rim glow (chainLevel >= 2).
    if (chainLevel >= 2) {
      const comboStrength = Math.min(1, (chainLevel - 1) / 3);
      const pulse = reducedMotion ? 0.6 : 0.6 + 0.4 * Math.sin(time * 6.5);
      const cGrad = ctx.createRadialGradient(ARENA_W * 0.5, ARENA_H * 0.5, 260, ARENA_W * 0.5, ARENA_H * 0.5, 585);
      cGrad.addColorStop(0, 'rgba(255, 220, 120, 0)');
      cGrad.addColorStop(1, `rgba(255, 214, 96, ${(0.12 + 0.14 * comboStrength) * pulse})`);
      ctx.globalAlpha = 1;
      ctx.fillStyle = cGrad;
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);
    }

    // Subtle calm coral heartbeat vignette when track approaches Vortex Sink (>= 72% danger).
    if (!frozen && (dangerRatio >= 0.72 || breaching)) {
      const sev = breaching ? 1 : Math.min(1, (dangerRatio - 0.72) / 0.25);
      const hz = 2.6 + sev * 3.8;
      const beat = reducedMotion ? 0.65 : 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(time * hz));
      const dGrad = ctx.createRadialGradient(ARENA_W * 0.5, ARENA_H * 0.5, 250, ARENA_W * 0.5, ARENA_H * 0.5, 590);
      dGrad.addColorStop(0, 'rgba(235, 76, 62, 0)');
      dGrad.addColorStop(1, `rgba(235, 76, 62, ${(0.08 + 0.2 * sev) * beat})`);
      ctx.globalAlpha = 1;
      ctx.fillStyle = dGrad;
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);
    }
    ctx.restore();
  }

  private drawPowerUpBadge(ctx: CanvasRenderingContext2D, turretPos: Vec2, badge: PowerUpBadge): void {
    const frac = badge.timer / badge.maxTimer;
    const alpha = Math.min(1, frac * 4, (1 - frac) * 6 + 0.25);
    const y = turretPos.y - 84 - (1 - frac) * 14;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(turretPos.x, y);
    this.roundRect(ctx, -64, -17, 128, 34, 17);
    ctx.fillStyle = 'rgba(14, 24, 20, 0.92)';
    ctx.fill();
    ctx.strokeStyle = badge.color;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.fillStyle = '#FFF8E1';
    ctx.font = '800 14px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badge.text, 0, 1);
    ctx.restore();
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ): void {
    const rr = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
}
