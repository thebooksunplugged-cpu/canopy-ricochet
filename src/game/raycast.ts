import { SplinePath } from './spline';
import {
  ARENA_H,
  ARENA_W,
  BLAST_RADIUS,
  BumperDef,
  BumperRuntime,
  BounceNode,
  CONVERT_RADIUS_ORBS,
  ChainOrb,
  HIT_DIST,
  HitPreview,
  MAX_BOUNCES,
  PowerUpType,
  RaySegment,
  S_ORB,
  SHOT_HIT_RADIUS,
  STRIKE_COUNT,
  TOUCH_EPS,
  Vec2,
  ZAP_MAX_TARGETS,
} from './types';

export function buildBumperRuntime(def: BumperDef): BumperRuntime {
  const dx = def.x2 - def.x1;
  const dy = def.y2 - def.y1;
  const length = Math.hypot(dx, dy) || 1;
  return {
    ...def,
    nx: -dy / length,
    ny: dx / length,
    length,
    cx: (def.x1 + def.x2) * 0.5,
    cy: (def.y1 + def.y2) * 0.5,
    springTimer: 0,
    flashTimer: 0,
  };
}

/**
 * Closest point on segment AB to point P.
 */
export function closestPointOnSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  out: Vec2,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq < 1e-6) {
    out.x = ax;
    out.y = ay;
    return 0;
  }
  let t = ((px - ax) * abx + (py - ay) * aby) / abLenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  out.x = ax + abx * t;
  out.y = ay + aby * t;
  return t;
}

/**
 * Analytical reflection helper matching GDD 2.5:
 * clamps minimum grazing angle |d · n| >= 0.08 to prevent infinite edge-skimming.
 */
export function reflectDirection(
  dx: number,
  dy: number,
  nx: number,
  ny: number,
): { vx: number; vy: number } {
  let dot = dx * nx + dy * ny;
  let rnx = nx;
  let rny = ny;
  if (dot > 0) {
    rnx = -nx;
    rny = -ny;
    dot = -dot;
  }
  // Enforce minimum grazing component away from the wall.
  if (Math.abs(dot) < 0.08) {
    const tx = -rny;
    const ty = rnx;
    const tSign = dx * tx + dy * ty >= 0 ? 1 : -1;
    const s = Math.sqrt(1 - 0.08 * 0.08);
    const outX = tx * tSign * s + rnx * 0.08;
    const outY = ty * tSign * s + rny * 0.08;
    const mag = Math.hypot(outX, outY) || 1;
    return { vx: outX / mag, vy: outY / mag };
  }
  const rx = dx - 2 * dot * rnx;
  const ry = dy - 2 * dot * rny;
  const mag = Math.hypot(rx, ry) || 1;
  return { vx: rx / mag, vy: ry / mag };
}

/**
 * Exact ray-circle hit distance (returns smallest positive t, or Infinity).
 */
function intersectRayCircle(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  cx: number,
  cy: number,
  r: number,
): number {
  const fx = ox - cx;
  const fy = oy - cy;
  const b = fx * dx + fy * dy;
  const c = fx * fx + fy * fy - r * r;
  if (c <= 0) {
    // Already overlapping circle; treat as immediate hit if moving toward it.
    return b < 0 ? 0 : Infinity;
  }
  if (b > 0) return Infinity;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : Infinity;
}

/**
 * Exact ray-capsule hit (returns smallest positive t, outward normal, and contact point).
 */
function intersectRayCapsule(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  b: BumperRuntime,
  expandRadius: number,
): { t: number; nx: number; ny: number; hx: number; hy: number } | null {
  const R = b.halfThickness + expandRadius;
  let bestT = Infinity;
  let bestNx = 0;
  let bestNy = 0;

  // Test the two parallel side slabs along segment AB.
  const ux = (b.x2 - b.x1) / b.length;
  const uy = (b.y2 - b.y1) / b.length;

  for (let side = -1; side <= 1; side += 2) {
    const snx = b.nx * side;
    const sny = b.ny * side;
    const denom = dx * snx + dy * sny;
    if (denom >= -1e-6) continue; // Moving away or parallel.
    const ax = b.x1 + snx * R;
    const ay = b.y1 + sny * R;
    const t = ((ax - ox) * snx + (ay - oy) * sny) / denom;
    if (t < 0 || t >= bestT) continue;
    const hx = ox + dx * t;
    const hy = oy + dy * t;
    const proj = (hx - ax) * ux + (hy - ay) * uy;
    if (proj >= 0 && proj <= b.length) {
      bestT = t;
      bestNx = snx;
      bestNy = sny;
    }
  }

  // Test the two rounded endcaps.
  for (let end = 0; end < 2; end++) {
    const cx = end === 0 ? b.x1 : b.x2;
    const cy = end === 0 ? b.y1 : b.y2;
    const t = intersectRayCircle(ox, oy, dx, dy, cx, cy, R);
    if (t < bestT && t >= 0) {
      const hx = ox + dx * t;
      const hy = oy + dy * t;
      let nx = hx - cx;
      let ny = hy - cy;
      const m = Math.hypot(nx, ny);
      if (m > 1e-6) {
        nx /= m;
        ny /= m;
      } else {
        nx = -dx;
        ny = -dy;
      }
      if (dx * nx + dy * ny < 0) {
        bestT = t;
        bestNx = nx;
        bestNy = ny;
      }
    }
  }

  if (!Number.isFinite(bestT)) return null;
  return {
    t: bestT,
    nx: bestNx,
    ny: bestNy,
    hx: ox + dx * bestT,
    hy: oy + dy * bestT,
  };
}

function intersectRayArenaExit(ox: number, oy: number, dx: number, dy: number): number {
  const minX = -30;
  const maxX = ARENA_W + 30;
  const minY = -30;
  const maxY = ARENA_H + 30;
  let best = 1600;
  if (dx > 1e-5) best = Math.min(best, (maxX - ox) / dx);
  else if (dx < -1e-5) best = Math.min(best, (minX - ox) / dx);
  if (dy > 1e-5) best = Math.min(best, (maxY - oy) / dy);
  else if (dy < -1e-5) best = Math.min(best, (minY - oy) / dy);
  return Math.max(0, best);
}

/**
 * Predicts match-3+ indices if an orb (or Prism Core) were inserted at insertIndex.
 */
function previewMatchesForInsert(
  orbs: readonly ChainOrb[],
  insertIndex: number,
  insertSide: 'ahead' | 'behind',
  hitOrbArmored: boolean,
  shotColor: number,
  isPrism: boolean,
): number[] {
  const n = orbs.length;
  if (n === 0 || hitOrbArmored) return [];

  const leftIdx = insertIndex - 1;
  const rightIdx = insertIndex;

  // Determine whether inserted orb touches left / right neighbors.
  const leftTouching = leftIdx >= 0 && orbs[leftIdx].armor === 0;
  const rightTouching = rightIdx < n && orbs[rightIdx].armor === 0;
  const gapClosedBetween =
    leftIdx >= 0 && rightIdx < n ? orbs[rightIdx].s - orbs[leftIdx].s <= S_ORB + TOUCH_EPS : true;

  // Insertion always touches the orb we collided with even when approaching across a gap.
  const canTouchLeft = leftTouching && (insertSide === 'ahead' || gapClosedBetween);
  const canTouchRight = rightTouching && (insertSide === 'behind' || gapClosedBetween);

  const collectRun = (startIdx: number, step: -1 | 1, color: number): number[] => {
    const out: number[] = [];
    let idx = startIdx;
    if (idx < 0 || idx >= n) return out;
    if (orbs[idx].armor > 0 || orbs[idx].color !== color) return out;
    out.push(idx);
    while (true) {
      const next = idx + step;
      if (next < 0 || next >= n) break;
      const a = step === -1 ? orbs[next] : orbs[idx];
      const b = step === -1 ? orbs[idx] : orbs[next];
      if (b.s - a.s > S_ORB + TOUCH_EPS) break;
      if (orbs[next].armor > 0 || orbs[next].color !== color) break;
      out.push(next);
      idx = next;
    }
    return out;
  };

  if (isPrism) {
    const leftRun = canTouchLeft ? collectRun(leftIdx, -1, orbs[leftIdx].color) : [];
    const rightRun = canTouchRight ? collectRun(rightIdx, 1, orbs[rightIdx].color) : [];
    if (canTouchLeft && canTouchRight && orbs[leftIdx].color === orbs[rightIdx].color) {
      return [...leftRun, ...rightRun];
    }
    if (rightRun.length >= 2 && rightRun.length >= leftRun.length) return rightRun;
    if (leftRun.length >= 2) return leftRun;
    // Wildcard fallback: highlights both immediate touching unarmored neighbors!
    const fallback: number[] = [];
    if (canTouchLeft) fallback.push(leftIdx);
    if (canTouchRight) fallback.push(rightIdx);
    return fallback;
  }

  const leftRun = canTouchLeft ? collectRun(leftIdx, -1, shotColor) : [];
  const rightRun = canTouchRight ? collectRun(rightIdx, 1, shotColor) : [];
  if (leftRun.length + rightRun.length + 1 >= 3) {
    return [...leftRun, ...rightRun];
  }
  return [];
}

/** Indices of up to `count` frontmost visible orbs closest to the Vortex Sink. */
export function getStrikeTargetIndices(orbs: readonly ChainOrb[], count = STRIKE_COUNT): number[] {
  const out: number[] = [];
  for (let i = orbs.length - 1; i >= 0 && out.length < count; i--) {
    if (orbs[i].s >= -10) out.push(i);
  }
  return out;
}

/** Indices around `hitIdx` (±CONVERT_RADIUS_ORBS) converted by Color Shift. */
export function getConvertTargetIndices(orbs: readonly ChainOrb[], hitIdx: number): number[] {
  const out: number[] = [];
  if (hitIdx < 0 || hitIdx >= orbs.length) return out;
  const lo = Math.max(0, hitIdx - CONVERT_RADIUS_ORBS);
  const hi = Math.min(orbs.length - 1, hitIdx + CONVERT_RADIUS_ORBS);
  for (let i = lo; i <= hi; i++) {
    if (orbs[i].s >= -10) out.push(i);
  }
  return out;
}

/** Up to `ZAP_MAX_TARGETS` visible orbs sharing `targetColor`, prioritizing closest to Vortex Sink. */
export function getZapTargetIndices(orbs: readonly ChainOrb[], targetColor: number): number[] {
  const out: number[] = [];
  for (let i = orbs.length - 1; i >= 0 && out.length < ZAP_MAX_TARGETS; i--) {
    if (orbs[i].s >= -10 && orbs[i].color === targetColor) {
      out.push(i);
    }
  }
  return out;
}

/**
 * Full analytical raycast preview matching projectile physics & bumper bounce rules.
 */
export function computeAimPreview(
  originX: number,
  originY: number,
  aimAngle: number,
  spline: SplinePath,
  orbs: readonly ChainOrb[],
  bumpers: readonly BumperRuntime[],
  shotColor: number,
  activePowerUp: PowerUpType | null,
  shotIsPrism: boolean,
): HitPreview {
  const segments: RaySegment[] = [];
  const bounceNodes: BounceNode[] = [];
  const tmpPt: Vec2 = { x: 0, y: 0 };
  const tmpTan: Vec2 = { x: 0, y: 0 };

  let ox = originX;
  let oy = originY;
  let dx = Math.cos(aimAngle);
  let dy = Math.sin(aimAngle);
  let bounceCount = 0;
  let lastBumperId = -1;
  let blockedByLimit = false;

  let hitOrbIndex = -1;
  let hitPoint: Vec2 | null = null;
  let insertIndex = -1;
  let insertSide: 'ahead' | 'behind' = 'ahead';
  let ghostPos: Vec2 | null = null;
  let matchIndices: number[] = [];
  let blastIndices: number[] = [];

  if (activePowerUp === 'strike') {
    return {
      segments,
      bounceNodes,
      hitOrbIndex: -1,
      hitBumperCount: 0,
      hitPoint: null,
      insertIndex: -1,
      insertSide: 'ahead',
      ghostPos: null,
      matchIndices,
      blastIndices: getStrikeTargetIndices(orbs, STRIKE_COUNT),
      blockedByLimit: false,
    };
  }

  const isPierce = activePowerUp === 'pierce';
  const pierceHitSet = isPierce ? new Set<number>() : null;

  for (let iter = 0; iter <= MAX_BOUNCES; iter++) {
    let bestT = intersectRayArenaExit(ox, oy, dx, dy);
    let hitType: 'none' | 'orb' | 'bumper' = 'none';
    let bestOrbIdx = -1;
    let bestBumper: BumperRuntime | null = null;
    let bestBounce: { t: number; nx: number; ny: number; hx: number; hy: number } | null = null;

    // For normal/targeted projectiles, stop at first orb; Sunbeam Piercer cuts right through orbs!
    if (!isPierce) {
      for (let i = 0; i < orbs.length; i++) {
        const orb = orbs[i];
        if (orb.s < -10) continue;
        spline.getPointAt(Math.max(0, orb.s), tmpPt);
        const t = intersectRayCircle(ox, oy, dx, dy, tmpPt.x, tmpPt.y, HIT_DIST);
        if (t < bestT) {
          bestT = t;
          hitType = 'orb';
          bestOrbIdx = i;
        }
      }
    }

    // Check bumpers.
    for (let i = 0; i < bumpers.length; i++) {
      const b = bumpers[i];
      if (b.id === lastBumperId) continue;
      const res = intersectRayCapsule(ox, oy, dx, dy, b, SHOT_HIT_RADIUS);
      if (res && res.t < bestT) {
        bestT = res.t;
        hitType = 'bumper';
        bestBumper = b;
        bestBounce = res;
      }
    }

    // Collect every orb intersected by this Sunbeam Piercer segment.
    if (isPierce && pierceHitSet) {
      for (let i = 0; i < orbs.length; i++) {
        const orb = orbs[i];
        if (orb.s < -10) continue;
        spline.getPointAt(Math.max(0, orb.s), tmpPt);
        const t = intersectRayCircle(ox, oy, dx, dy, tmpPt.x, tmpPt.y, HIT_DIST + 4);
        if (t < bestT) {
          pierceHitSet.add(i);
        }
      }
    }

    const ex = ox + dx * bestT;
    const ey = oy + dy * bestT;
    segments.push({ x1: ox, y1: oy, x2: ex, y2: ey, bounceIndex: bounceCount });

    if (hitType === 'orb' && bestOrbIdx >= 0) {
      hitOrbIndex = bestOrbIdx;
      hitPoint = { x: ex, y: ey };
      const orb = orbs[bestOrbIdx];
      spline.getPointAt(Math.max(0, orb.s), tmpPt);
      spline.getTangentAt(Math.max(0, orb.s), tmpTan);
      const proj = (ex - tmpPt.x) * tmpTan.x + (ey - tmpPt.y) * tmpTan.y;
      if (proj >= 0) {
        insertSide = 'ahead';
        insertIndex = bestOrbIdx + 1;
        ghostPos = spline.getPointAt(Math.min(spline.length, orb.s + S_ORB));
      } else {
        insertSide = 'behind';
        insertIndex = bestOrbIdx;
        ghostPos = spline.getPointAt(Math.max(0, orb.s - S_ORB));
      }

      if (activePowerUp === 'blast') {
        const r2 = BLAST_RADIUS * BLAST_RADIUS;
        for (let i = 0; i < orbs.length; i++) {
          spline.getPointAt(Math.max(0, orbs[i].s), tmpPt);
          const ddx = tmpPt.x - ex;
          const ddy = tmpPt.y - ey;
          if (ddx * ddx + ddy * ddy <= r2) {
            blastIndices.push(i);
          }
        }
      } else if (activePowerUp === 'convert') {
        blastIndices = getConvertTargetIndices(orbs, bestOrbIdx);
      } else if (activePowerUp === 'zap') {
        blastIndices = getZapTargetIndices(orbs, orb.color);
      } else if (activePowerUp !== 'freeze' && activePowerUp !== 'rewind') {
        const isPrism = shotIsPrism || activePowerUp === 'prism';
        matchIndices = previewMatchesForInsert(orbs, insertIndex, insertSide, orb.armor > 0, shotColor, isPrism);
      }
      break;
    }

    if (hitType === 'bumper' && bestBumper && bestBounce) {
      if (bounceCount >= MAX_BOUNCES) {
        blockedByLimit = !isPierce;
        hitPoint = { x: ex, y: ey };
        if (activePowerUp === 'blast') {
          const r2 = BLAST_RADIUS * BLAST_RADIUS;
          for (let i = 0; i < orbs.length; i++) {
            spline.getPointAt(Math.max(0, orbs[i].s), tmpPt);
            const ddx = tmpPt.x - ex;
            const ddy = tmpPt.y - ey;
            if (ddx * ddx + ddy * ddy <= r2) blastIndices.push(i);
          }
        }
        break;
      }
      bounceCount++;
      bounceNodes.push({
        x: bestBounce.hx,
        y: bestBounce.hy,
        nx: bestBounce.nx,
        ny: bestBounce.ny,
        bumperId: bestBumper.id,
        bounceIndex: bounceCount,
      });
      const refl = reflectDirection(dx, dy, bestBounce.nx, bestBounce.ny);
      ox = bestBounce.hx + bestBounce.nx * 0.6;
      oy = bestBounce.hy + bestBounce.ny * 0.6;
      dx = refl.vx;
      dy = refl.vy;
      lastBumperId = bestBumper.id;
      continue;
    }

    break;
  }

  if (isPierce && pierceHitSet) {
    blastIndices = Array.from(pierceHitSet);
  }

  return {
    segments,
    bounceNodes,
    hitOrbIndex,
    hitBumperCount: bounceCount,
    hitPoint,
    insertIndex,
    insertSide,
    ghostPos,
    matchIndices,
    blastIndices,
    blockedByLimit,
  };
}
