import type { Vec2 } from './types';

function dist(a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.hypot(dx, dy);
}

/**
 * Evaluate centripetal Catmull-Rom point for P0..P3 at normalized t in [0, 1].
 * Using alpha = 0.5 eliminates overshoots and local cusps on uneven control spans.
 */
function catmullRomPoint(
  p0: Vec2,
  p1: Vec2,
  p2: Vec2,
  p3: Vec2,
  t: number,
  out: Vec2,
): void {
  const alpha = 0.5;
  const d01 = Math.max(1e-4, Math.pow(dist(p0, p1), alpha));
  const d12 = Math.max(1e-4, Math.pow(dist(p1, p2), alpha));
  const d23 = Math.max(1e-4, Math.pow(dist(p2, p3), alpha));

  const t0 = 0;
  const t1 = t0 + d01;
  const t2 = t1 + d12;
  const t3 = t2 + d23;

  const u = t1 + t * (t2 - t1);

  const a1x = ((t1 - u) / (t1 - t0)) * p0.x + ((u - t0) / (t1 - t0)) * p1.x;
  const a1y = ((t1 - u) / (t1 - t0)) * p0.y + ((u - t0) / (t1 - t0)) * p1.y;

  const a2x = ((t2 - u) / (t2 - t1)) * p1.x + ((u - t1) / (t2 - t1)) * p2.x;
  const a2y = ((t2 - u) / (t2 - t1)) * p1.y + ((u - t1) / (t2 - t1)) * p2.y;

  const a3x = ((t3 - u) / (t3 - t2)) * p2.x + ((u - t2) / (t3 - t2)) * p3.x;
  const a3y = ((t3 - u) / (t3 - t2)) * p2.y + ((u - t2) / (t3 - t2)) * p3.y;

  const b1x = ((t2 - u) / (t2 - t0)) * a1x + ((u - t0) / (t2 - t0)) * a2x;
  const b1y = ((t2 - u) / (t2 - t0)) * a1y + ((u - t0) / (t2 - t0)) * a2y;

  const b2x = ((t3 - u) / (t3 - t1)) * a2x + ((u - t1) / (t3 - t1)) * a3x;
  const b2y = ((t3 - u) / (t3 - t1)) * a2y + ((u - t1) / (t3 - t1)) * a3y;

  out.x = ((t2 - u) / (t2 - t1)) * b1x + ((u - t1) / (t2 - t1)) * b2x;
  out.y = ((t2 - u) / (t2 - t1)) * b1y + ((u - t1) / (t2 - t1)) * b2y;
}

/**
 * Uniform arc-length parameterized Catmull-Rom spline with Δs = 1.0 px lookup table.
 */
export class SplinePath {
  readonly length: number;
  readonly count: number;
  readonly xs: Float32Array;
  readonly ys: Float32Array;
  readonly txs: Float32Array;
  readonly tys: Float32Array;

  constructor(controlPoints: readonly Vec2[], stepPx = 1.0) {
    if (controlPoints.length < 2) {
      throw new Error('SplinePath requires at least 2 control points');
    }

    // Extrapolate phantom end points so the curve begins & ends smoothly at the first/last control point.
    const pts: Vec2[] = [];
    const first = controlPoints[0];
    const second = controlPoints[1];
    pts.push({ x: first.x * 2 - second.x, y: first.y * 2 - second.y });
    for (let i = 0; i < controlPoints.length; i++) {
      pts.push(controlPoints[i]);
    }
    const last = controlPoints[controlPoints.length - 1];
    const prev = controlPoints[controlPoints.length - 2];
    pts.push({ x: last.x * 2 - prev.x, y: last.y * 2 - prev.y });

    // Oversample densely for accurate arc-length reparameterization.
    const rawX: number[] = [];
    const rawY: number[] = [];
    const rawS: number[] = [0];
    const tmp: Vec2 = { x: 0, y: 0 };
    const segCount = controlPoints.length - 1;
    let totalLen = 0;

    for (let i = 0; i < segCount; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const p2 = pts[i + 2];
      const p3 = pts[i + 3];
      const estLen = Math.max(8, dist(p1, p2));
      const samples = Math.max(16, Math.ceil(estLen / 2));

      for (let j = i === 0 ? 0 : 1; j <= samples; j++) {
        catmullRomPoint(p0, p1, p2, p3, j / samples, tmp);
        if (rawX.length > 0) {
          const d = Math.hypot(tmp.x - rawX[rawX.length - 1], tmp.y - rawY[rawY.length - 1]);
          if (d < 1e-4) continue;
          totalLen += d;
          rawS.push(totalLen);
        }
        rawX.push(tmp.x);
        rawY.push(tmp.y);
      }
    }

    const n = Math.max(2, Math.floor(totalLen / stepPx) + 1);
    this.count = n;
    this.length = (n - 1) * stepPx;
    this.xs = new Float32Array(n);
    this.ys = new Float32Array(n);
    this.txs = new Float32Array(n);
    this.tys = new Float32Array(n);

    let rIdx = 0;
    for (let i = 0; i < n; i++) {
      const targetS = Math.min(totalLen, i * stepPx);
      while (rIdx < rawS.length - 2 && rawS[rIdx + 1] < targetS) {
        rIdx++;
      }
      const s0 = rawS[rIdx];
      const s1 = rawS[rIdx + 1];
      const frac = s1 > s0 ? (targetS - s0) / (s1 - s0) : 0;
      this.xs[i] = rawX[rIdx] + (rawX[rIdx + 1] - rawX[rIdx]) * frac;
      this.ys[i] = rawY[rIdx] + (rawY[rIdx + 1] - rawY[rIdx]) * frac;
    }

    // Smooth central-difference unit tangents.
    for (let i = 0; i < n; i++) {
      const i0 = Math.max(0, i - 2);
      const i1 = Math.min(n - 1, i + 2);
      const dx = this.xs[i1] - this.xs[i0];
      const dy = this.ys[i1] - this.ys[i0];
      const mag = Math.hypot(dx, dy) || 1;
      this.txs[i] = dx / mag;
      this.tys[i] = dy / mag;
    }
  }

  /** Fast O(1) interpolated position along the track at arc-length s in [0, length]. */
  getPointAt(s: number, out?: Vec2): Vec2 {
    const target = out ?? { x: 0, y: 0 };
    if (s <= 0) {
      target.x = this.xs[0];
      target.y = this.ys[0];
      return target;
    }
    if (s >= this.length) {
      const last = this.count - 1;
      target.x = this.xs[last];
      target.y = this.ys[last];
      return target;
    }
    const idx = s | 0;
    const f = s - idx;
    const idx1 = idx + 1;
    target.x = this.xs[idx] + (this.xs[idx1] - this.xs[idx]) * f;
    target.y = this.ys[idx] + (this.ys[idx1] - this.ys[idx]) * f;
    return target;
  }

  /** Fast O(1) unit tangent vector at arc-length s. */
  getTangentAt(s: number, out?: Vec2): Vec2 {
    const target = out ?? { x: 1, y: 0 };
    const idx = s <= 0 ? 0 : s >= this.length ? this.count - 1 : Math.round(s);
    target.x = this.txs[idx];
    target.y = this.tys[idx];
    return target;
  }

  /** Returns the nearest arc-length s to (x, y) via coarse stride + fine local search. */
  getNearestS(x: number, y: number): { s: number; distSq: number } {
    const stride = 12;
    let bestI = 0;
    let bestDistSq = Infinity;

    for (let i = 0; i < this.count; i += stride) {
      const dx = this.xs[i] - x;
      const dy = this.ys[i] - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestI = i;
      }
    }

    const start = Math.max(0, bestI - stride);
    const end = Math.min(this.count - 1, bestI + stride);
    for (let i = start; i <= end; i++) {
      const dx = this.xs[i] - x;
      const dy = this.ys[i] - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestI = i;
      }
    }
    return { s: bestI, distSq: bestDistSq };
  }

  /** Samples simplified polyline points for crisp canvas rendering. */
  toPolyline(step = 6): Vec2[] {
    const out: Vec2[] = [];
    for (let i = 0; i < this.count; i += step) {
      out.push({ x: this.xs[i], y: this.ys[i] });
    }
    const last = this.count - 1;
    if (out.length === 0 || out[out.length - 1].x !== this.xs[last] || out[out.length - 1].y !== this.ys[last]) {
      out.push({ x: this.xs[last], y: this.ys[last] });
    }
    return out;
  }
}
