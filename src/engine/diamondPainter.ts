/**
 * Pure TypeScript 1:1 browser port of the diamondart.dev rendering pipeline:
 *  - Deterministic RNG (Mulberry32 + Box-Muller normal)
 *  - Separable prefix-sum box_blur / soft_blur / wide_blur
 *  - Parts + Sprite supersampled Z-buffer rasterizer with dual-radius _shade_folds AO
 *    and soft blurred contact drop shadow
 *  - Painter: bold monospace glyph atlas, 3×5 sub-cell luminance template matching
 *    across all 44 EDGE_CHARS, directional paper strokes, unsharp mask, _expose tone curve,
 *    3-radius tinted bloom, and BLEND_RGB_MAX compositing
 *  - Colab-style live Python constant parser so pasted/edited scripts drive rendering directly
 */

export type RGB = [number, number, number];
export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

export const TAU = Math.PI * 2;
export const EDGE_CHARS = "/\\|_-=()[]<>^v~'`\",.:;+*LJTYV7rjilcoxzbdpq";
export const PAPER_STROKES = "\\|/";
const LUMA_R = 0.3;
const LUMA_G = 0.59;
const LUMA_B = 0.11;

/* ─────────────────────────── RNG ─────────────────────────── */
export class DiamondRng {
  private state: number;
  private spare: number | null = null;

  constructor(...seeds: number[]) {
    let h = 0x811c9dc5;
    for (const s of seeds) {
      const n = Math.floor(s) | 0;
      h ^= n;
      h = Math.imul(h, 0x01000193);
      h ^= h >>> 13;
      h = Math.imul(h, 0x85ebca6b);
    }
    this.state = (h >>> 0) || 1;
  }

  random(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  uniform(low = 0, high = 1): number {
    return low + (high - low) * this.random();
  }

  integers(low: number, high: number): number {
    return low + Math.floor(this.random() * (high - low));
  }

  normal(mean = 0, std = 1): number {
    if (this.spare !== null) {
      const v = this.spare;
      this.spare = null;
      return mean + std * v;
    }
    let u = 0;
    let v = 0;
    while (u === 0) u = this.random();
    while (v === 0) v = this.random();
    const mag = Math.sqrt(-2.0 * Math.log(u));
    this.spare = mag * Math.sin(TAU * v);
    return mean + std * mag * Math.cos(TAU * v);
  }
}

/* ─────────────────────────── Math Helpers ─────────────────────────── */
export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function smoothstep(low: number, high: number, value: number): number {
  const d = high - low;
  if (Math.abs(d) < 1e-8) return value >= high ? 1 : 0;
  const t = clamp((value - low) / d, 0, 1);
  return t * t * (3 - 2 * t);
}

export function tone(rgb: RGB): Vec3 {
  return [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255];
}

export function unit3(v: Vec3): Vec3 {
  const n = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / n, v[1] / n, v[2] / n];
}

export function unit2(v: Vec2): Vec2 {
  const n = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / n, v[1] / n];
}

export function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function mix3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Row-major 3×3 facing matrix identical to diamondart.dev Python facing(x, y, spin) */
export function facingMatrix(tx: number, ty: number, spin: number): Float32Array {
  const n = unit3([tx, ty, 1]);
  const side = unit3(cross3([0, 1, 0], n));
  const up = cross3(n, side);
  const c = Math.cos(spin);
  const s = Math.sin(spin);
  // turn @ [side; up; normal]
  return new Float32Array([
    c * side[0] + s * up[0], c * side[1] + s * up[1], c * side[2] + s * up[2],
    -s * side[0] + c * up[0], -s * side[1] + c * up[1], -s * side[2] + c * up[2],
    n[0], n[1], n[2],
  ]);
}

/** Multiply row vector (x,y,z) @ mat (row-major 3×3) */
export function mulRowMat3(x: number, y: number, z: number, m: Float32Array): Vec3 {
  return [
    x * m[0] + y * m[3] + z * m[6],
    x * m[1] + y * m[4] + z * m[7],
    x * m[2] + y * m[5] + z * m[8],
  ];
}

/** Catmull-Rom curve over 2D points */
export function evalCurve2D(pts: readonly Vec2[], t: number): Vec2 {
  const n = pts.length;
  if (n < 2) return pts[0] ?? [0, 0];
  const place = clamp(t, 0, 1) * (n - 1);
  const idx = Math.min(Math.floor(place), n - 2);
  const f = place - idx;
  const f2 = f * f;
  const f3 = f2 * f;

  const p0 = idx === 0 ? [2 * pts[0][0] - pts[1][0], 2 * pts[0][1] - pts[1][1]] : pts[idx - 1];
  const p1 = pts[idx];
  const p2 = pts[idx + 1];
  const p3 =
    idx + 2 >= n
      ? [2 * pts[n - 1][0] - pts[n - 2][0], 2 * pts[n - 1][1] - pts[n - 2][1]]
      : pts[idx + 2];

  return [
    0.5 * (2 * p1[0] + (p2[0] - p0[0]) * f + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * f2 + (3 * p1[0] - p0[0] - 3 * p2[0] + p3[0]) * f3),
    0.5 * (2 * p1[1] + (p2[1] - p0[1]) * f + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * f2 + (3 * p1[1] - p0[1] - 3 * p2[1] + p3[1]) * f3),
  ];
}

export function evalCurve3D(pts: readonly Vec3[], t: number): Vec3 {
  const n = pts.length;
  if (n < 2) return pts[0] ?? [0, 0, 0];
  const place = clamp(t, 0, 1) * (n - 1);
  const idx = Math.min(Math.floor(place), n - 2);
  const f = place - idx;
  const f2 = f * f;
  const f3 = f2 * f;

  const p0: Vec3 =
    idx === 0
      ? [2 * pts[0][0] - pts[1][0], 2 * pts[0][1] - pts[1][1], 2 * pts[0][2] - pts[1][2]]
      : pts[idx - 1];
  const p1 = pts[idx];
  const p2 = pts[idx + 1];
  const p3: Vec3 =
    idx + 2 >= n
      ? [
          2 * pts[n - 1][0] - pts[n - 2][0],
          2 * pts[n - 1][1] - pts[n - 2][1],
          2 * pts[n - 1][2] - pts[n - 2][2],
        ]
      : pts[idx + 2];

  return [
    0.5 * (2 * p1[0] + (p2[0] - p0[0]) * f + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * f2 + (3 * p1[0] - p0[0] - 3 * p2[0] + p3[0]) * f3),
    0.5 * (2 * p1[1] + (p2[1] - p0[1]) * f + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * f2 + (3 * p1[1] - p0[1] - 3 * p2[1] + p3[1]) * f3),
    0.5 * (2 * p1[2] + (p2[2] - p0[2]) * f + (2 * p0[2] - 5 * p1[2] + 4 * p2[2] - p3[2]) * f2 + (3 * p1[2] - p0[2] - 3 * p2[2] + p3[2]) * f3),
  ];
}

export function evalBezier2D(p0: Vec2, p1: Vec2, p2: Vec2, t: number): Vec2 {
  const u = 1 - t;
  return [
    u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
    u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
  ];
}

export function sideways2D(line: readonly Vec2[]): Vec2[] {
  const n = line.length;
  const out: Vec2[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const prev = i === 0 ? line[0] : line[i - 1];
    const next = i === n - 1 ? line[n - 1] : line[i + 1];
    const dx = next[0] - prev[0];
    const dy = next[1] - prev[1];
    const len = Math.hypot(dx, dy) || 1e-6;
    out[i] = [-dy / len, dx / len];
  }
  return out;
}

export function polylineMeta(points: readonly Vec2[]): { corners: Float32Array; span: number } {
  const n = points.length;
  const corners = new Float32Array(n);
  let total = 0;
  for (let i = 1; i < n; i++) {
    total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    corners[i] = total;
  }
  const span = Math.max(total, 1e-5);
  for (let i = 0; i < n; i++) corners[i] /= span;
  return { corners, span };
}

export function samplePolyline(
  points: readonly Vec2[],
  corners: Float32Array,
  a: number
): [number, number, number] {
  const n = points.length;
  if (a <= 0) return [points[0][0], points[0][1], 0];
  if (a >= 1) return [points[n - 1][0], points[n - 1][1], Math.max(0, n - 2)];
  let lo = 0;
  while (lo < n - 2 && corners[lo + 1] < a) lo++;
  const denom = Math.max(corners[lo + 1] - corners[lo], 1e-6);
  const f = (a - corners[lo]) / denom;
  return [
    points[lo][0] + (points[lo + 1][0] - points[lo][0]) * f,
    points[lo][1] + (points[lo + 1][1] - points[lo][1]) * f,
    lo,
  ];
}

export function interp1D(xs: Float32Array, ys: Float32Array, x: number): number {
  const n = xs.length;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  const frac = (x - xs[0]) / Math.max(xs[n - 1] - xs[0], 1e-8);
  const idx = Math.min(Math.floor(frac * (n - 1)), n - 2);
  const f = clamp((x - xs[idx]) / Math.max(xs[idx + 1] - xs[idx], 1e-8), 0, 1);
  return ys[idx] + (ys[idx + 1] - ys[idx]) * f;
}

export function surfaceNormalsGrid(pos: Float32Array, rows: number, cols: number): Float32Array {
  const out = new Float32Array(rows * cols * 3);
  for (let r = 0; r < rows; r++) {
    const r0 = r > 0 ? r - 1 : 0;
    const r1 = r < rows - 1 ? r + 1 : rows - 1;
    for (let c = 0; c < cols; c++) {
      const c0 = c > 0 ? c - 1 : 0;
      const c1 = c < cols - 1 ? c + 1 : cols - 1;
      const ir0 = (r0 * cols + c) * 3;
      const ir1 = (r1 * cols + c) * 3;
      const ic0 = (r * cols + c0) * 3;
      const ic1 = (r * cols + c1) * 3;

      const ax = pos[ir1] - pos[ir0];
      const ay = pos[ir1 + 1] - pos[ir0 + 1];
      const az = pos[ir1 + 2] - pos[ir0 + 2];
      const bx = pos[ic1] - pos[ic0];
      const by = pos[ic1 + 1] - pos[ic0 + 1];
      const bz = pos[ic1 + 2] - pos[ic0 + 2];

      let nx = ay * bz - az * by;
      let ny = az * bx - ax * bz;
      let nz = ax * by - ay * bx;
      const len = Math.hypot(nx, ny, nz) || 1e-9;
      nx /= len;
      ny /= len;
      nz /= len;
      if (nz < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const o = (r * cols + c) * 3;
      out[o] = nx;
      out[o + 1] = ny;
      out[o + 2] = nz;
    }
  }
  return out;
}

/* ─────────────────────────── Fast Separable Box Blur ─────────────────────────── */
export function boxBlurMulti(
  src: Float32Array,
  w: number,
  h: number,
  ch: number,
  radius: number
): Float32Array {
  const r = Math.max(1, radius | 0);
  const inv = 1 / (2 * r + 1);
  const tmp = new Float32Array(w * h * ch);
  const dst = new Float32Array(w * h * ch);

  // Horizontal pass (zero-padded matching np.pad(image, pad))
  for (let y = 0; y < h; y++) {
    const rowOff = y * w * ch;
    for (let c = 0; c < ch; c++) {
      let sum = 0;
      for (let x = 0; x <= r && x < w; x++) {
        sum += src[rowOff + x * ch + c];
      }
      for (let x = 0; x < w; x++) {
        tmp[rowOff + x * ch + c] = sum * inv;
        const addX = x + r + 1;
        if (addX < w) sum += src[rowOff + addX * ch + c];
        const remX = x - r;
        if (remX >= 0) sum -= src[rowOff + remX * ch + c];
      }
    }
  }

  // Vertical pass
  const stride = w * ch;
  for (let x = 0; x < w; x++) {
    for (let c = 0; c < ch; c++) {
      const colOff = x * ch + c;
      let sum = 0;
      for (let y = 0; y <= r && y < h; y++) {
        sum += tmp[y * stride + colOff];
      }
      for (let y = 0; y < h; y++) {
        dst[y * stride + colOff] = sum * inv;
        const addY = y + r + 1;
        if (addY < h) sum += tmp[addY * stride + colOff];
        const remY = y - r;
        if (remY >= 0) sum -= tmp[remY * stride + colOff];
      }
    }
  }

  return dst;
}

export function softBlur(
  src: Float32Array,
  w: number,
  h: number,
  ch: number,
  radius: number,
  passes = 3
): Float32Array {
  let cur = src;
  const r = Math.max(1, Math.round(radius));
  for (let i = 0; i < passes; i++) {
    cur = boxBlurMulti(cur, w, h, ch, r);
  }
  return cur;
}

/* ─────────────────────────── Sprite & Parts (Exact diamondart.dev) ─────────────────────────── */
export class DiamondSprite {
  width: number;
  height: number;
  image: Float32Array; // [height * width * 7]: r, g, b, shineR, shineG, shineB, alpha
  kind: Uint8Array;
  seen: Uint8Array;
  lowX: number;
  lowY: number;
  highX: number;
  highY: number;
  detail: number;

  constructor(
    image: Float32Array,
    kind: Uint8Array,
    width: number,
    height: number,
    lowX: number,
    lowY: number,
    detail: number
  ) {
    this.width = width;
    this.height = height;
    this.image = image;
    this.kind = kind;
    this.lowX = lowX;
    this.lowY = lowY;
    this.highX = lowX + width / detail;
    this.highY = lowY + height / detail;
    this.detail = detail;

    const total = width * height;
    const seen = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      if (image[i * 7 + 6] > 0.001) {
        seen[i] = 1;
        if (i >= width + 1) seen[i - width - 1] = 1;
      }
    }
    this.seen = seen;
  }
}

interface PartBuffer {
  pos: Float32Array; // N * 3
  layer: Float32Array; // N * 7
  kind: number;
  count: number;
}

export class PartsBuilder {
  private items: PartBuffer[] = [];

  addRaw(pos: Float32Array, layer: Float32Array, kind: number, count: number): void {
    if (count > 0) this.items.push({ pos, layer, kind, count });
  }

  sprite(detail: number, shadow = 0, fold = 0, supersample = 2): DiamondSprite {
    if (this.items.length === 0) {
      return new DiamondSprite(new Float32Array(7), new Uint8Array(1), 1, 1, 0, 0, detail);
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const item of this.items) {
      const p = item.pos;
      for (let i = 0; i < item.count; i++) {
        const x = p[i * 3];
        const y = p[i * 3 + 1];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }

    const pad = 4 + (shadow > 0 ? 12 : 0);
    const lowX = Math.floor(minX - pad);
    const lowY = Math.floor(minY - pad);
    const w = Math.max(2, Math.ceil((maxX + pad - lowX) * detail));
    const h = Math.max(2, Math.ceil((maxY + pad - lowY) * detail));
    const fw = w * supersample;
    const fh = h * supersample;
    const fineTotal = fw * fh;

    const fineImg = new Float32Array(fineTotal * 7);
    const fineKind = new Uint8Array(fineTotal);
    const fineZ = new Float32Array(fineTotal);
    fineZ.fill(-1e30);

    const scale = detail * supersample;
    for (const item of this.items) {
      const p = item.pos;
      const l = item.layer;
      const k = item.kind;
      for (let i = 0; i < item.count; i++) {
        const cx = Math.floor((p[i * 3] - lowX) * scale);
        const cy = Math.floor((p[i * 3 + 1] - lowY) * scale);
        if (cx < 0 || cy < 0 || cx >= fw || cy >= fh) continue;
        const flat = cy * fw + cx;
        const z = p[i * 3 + 2];
        if (z >= fineZ[flat]) {
          fineZ[flat] = z;
          fineKind[flat] = k;
          const dst = flat * 7;
          const src = i * 7;
          fineImg[dst] = l[src];
          fineImg[dst + 1] = l[src + 1];
          fineImg[dst + 2] = l[src + 2];
          fineImg[dst + 3] = l[src + 3];
          fineImg[dst + 4] = l[src + 4];
          fineImg[dst + 5] = l[src + 5];
          fineImg[dst + 6] = l[src + 6];
        }
      }
    }

    // Exact dual-radius crevice occlusion (_shade_folds) from peony_bouquet.py / starlit_roses.py
    if (fold > 0) {
      let baseZ = Infinity;
      let filledCount = 0;
      for (let i = 0; i < fineTotal; i++) {
        if (fineZ[i] > -1e29) {
          filledCount++;
          if (fineZ[i] < baseZ) baseZ = fineZ[i];
        }
      }
      if (filledCount > 0) {
        const depthBuf = new Float32Array(fineTotal * 2);
        for (let i = 0; i < fineTotal; i++) {
          if (fineZ[i] > -1e29) {
            depthBuf[i * 2] = fineZ[i] - baseZ;
            depthBuf[i * 2 + 1] = 1;
          }
        }
        const darkAccum = new Float32Array(fineTotal);
        const rings: ReadonlyArray<[number, number, number]> = [
          [0.9, 5.0, 0.6],
          [3.2, 12.0, 0.65],
        ];
        for (const [radius, reach, weight] of rings) {
          const soft = softBlur(depthBuf, fw, fh, 2, radius * scale, 2);
          for (let i = 0; i < fineTotal; i++) {
            if (fineZ[i] > -1e29) {
              const sw = Math.max(soft[i * 2 + 1], 1e-3);
              const above = soft[i * 2] / sw - (fineZ[i] - baseZ);
              darkAccum[i] += weight * clamp(above / reach, 0, 1);
            }
          }
        }
        for (let i = 0; i < fineTotal; i++) {
          if (fineZ[i] > -1e29) {
            const d = clamp(darkAccum[i], 0, 1) * fold;
            const o = i * 7;
            // Cool violet-tinted crevice shadow [0.72, 1.0, 0.94]
            fineImg[o] *= 1 - d * 0.72;
            fineImg[o + 1] *= 1 - d;
            fineImg[o + 2] *= 1 - d * 0.94;
            const sMul = 1 - 0.8 * d;
            fineImg[o + 3] *= sMul;
            fineImg[o + 4] *= sMul;
            fineImg[o + 5] *= sMul;
          }
        }
      }
    }

    // Downsample SS×SS
    const outImg = new Float32Array(w * h * 7);
    const outKind = new Uint8Array(w * h);
    const invSS = 1 / (supersample * supersample);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let r = 0, g = 0, b = 0, sr = 0, sg = 0, sb = 0, a = 0;
        let maxK = 0;
        for (let sy = 0; sy < supersample; sy++) {
          const fy = y * supersample + sy;
          for (let sx = 0; sx < supersample; sx++) {
            const fi = fy * fw + (x * supersample + sx);
            const o = fi * 7;
            r += fineImg[o];
            g += fineImg[o + 1];
            b += fineImg[o + 2];
            sr += fineImg[o + 3];
            sg += fineImg[o + 4];
            sb += fineImg[o + 5];
            a += fineImg[o + 6];
            if (fineKind[fi] > maxK) maxK = fineKind[fi];
          }
        }
        const oi = (y * w + x) * 7;
        outImg[oi] = r * invSS;
        outImg[oi + 1] = g * invSS;
        outImg[oi + 2] = b * invSS;
        outImg[oi + 3] = sr * invSS;
        outImg[oi + 4] = sg * invSS;
        outImg[oi + 5] = sb * invSS;
        outImg[oi + 6] = a * invSS;
        outKind[y * w + x] = maxK;
      }
    }

    // Exact soft blurred contact drop shadow behind sprite silhouette
    if (shadow > 0) {
      const alphaBuf = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) alphaBuf[i] = outImg[i * 7 + 6];
      const dark = softBlur(alphaBuf, w, h, 1, 3.6 * detail, 3);
      for (let i = 0; i < w * h; i++) {
        const ai = i * 7 + 6;
        const a = outImg[ai];
        outImg[ai] = a + (1 - a) * (dark[i] * shadow);
      }
    }

    return new DiamondSprite(outImg, outKind, w, h, lowX, lowY, detail);
  }
}

/* ─────────────────────────── Scene Buffer & Stamping ─────────────────────────── */
export class DiamondSceneBuffer {
  width: number;
  height: number;
  image: Float32Array; // [h * w * 3]
  kind: Uint8Array; // [h * w]
  k: number;
  shiftX: number;
  shiftY: number;

  constructor(width: number, height: number, k: number, shiftX: number, shiftY: number) {
    this.width = width;
    this.height = height;
    this.k = k;
    this.shiftX = shiftX;
    this.shiftY = shiftY;
    this.image = new Float32Array(width * height * 3);
    this.kind = new Uint8Array(width * height);
  }

  /** Creates a lightweight copy of the current linear RGB + kind buffers for zero-hole staged reveal snapshots. */
  snapshot(): { image: Float32Array; kind: Uint8Array } {
    return {
      image: new Float32Array(this.image),
      kind: new Uint8Array(this.kind),
    };
  }

  stamp(
    sprite: DiamondSprite,
    placeX: number,
    placeY: number,
    angle = 0,
    sheen = 0,
    sheenDepth = 0.24,
    fade = 1,
    bendFn?: (sy: number) => number,
    bendSlack = 0
  ): void {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const xs = [sprite.lowX, sprite.highX];
    const ys = [sprite.lowY, sprite.highY];
    let minTX = Infinity, maxTX = -Infinity, minTY = Infinity, maxTY = -Infinity;
    for (const cx of xs) {
      for (const cy of ys) {
        const tx = c * cx - s * cy;
        const ty = s * cx + c * cy;
        if (tx < minTX) minTX = tx;
        if (tx > maxTX) maxTX = tx;
        if (ty < minTY) minTY = ty;
        if (ty > maxTY) maxTY = ty;
      }
    }
    const slackX = bendSlack > 0 ? bendSlack : 1;
    const ox = placeX * this.k + this.shiftX;
    const oy = placeY * this.k + this.shiftY;
    const left = Math.max(0, Math.floor(ox + (minTX - slackX) * this.k));
    const right = Math.min(this.width, Math.ceil(ox + (maxTX + slackX) * this.k));
    const top = Math.max(0, Math.floor(oy + (minTY - 1) * this.k));
    const bottom = Math.min(this.height, Math.ceil(oy + (maxTY + 1) * this.k));
    if (left >= right || top >= bottom) return;

    const sw = sprite.width;
    const sh = sprite.height;
    const sImg = sprite.image;
    const sKind = sprite.kind;
    const sSeen = sprite.seen;
    const detail = sprite.detail;
    const invK = 1 / this.k;
    const sheenDenom = 1 / (this.k * 84.0);
    const img = this.image;
    const kBuf = this.kind;
    const w = this.width;
    const doKind = fade > 0.4;

    for (let row = top; row < bottom; row++) {
      const y = (row + 0.5 - oy) * invK;
      const rowOff = row * w;
      for (let col = left; col < right; col++) {
        const x = (col + 0.5 - ox) * invK;
        let sx = c * x + s * y;
        const sy = -s * x + c * y;
        if (bendFn) sx -= bendFn(sy);
        const fxAll = (sx - sprite.lowX) * detail - 0.5;
        const fyAll = (sy - sprite.lowY) * detail - 0.5;
        if (fxAll < 0 || fyAll < 0 || fxAll >= sw - 1 || fyAll >= sh - 1) continue;
        const ix = fxAll | 0;
        const iy = fyAll | 0;
        const base = iy * sw + ix;
        if (!sSeen[base]) continue;

        const fx = fxAll - ix;
        const fy = fyAll - iy;
        const b0 = base * 7;
        const b1 = b0 + 7;
        const b2 = (base + sw) * 7;
        const b3 = b2 + 7;

        const m00 = (1 - fx) * (1 - fy);
        const m10 = fx * (1 - fy);
        const m01 = (1 - fx) * fy;
        const m11 = fx * fy;

        const a = (sImg[b0 + 6] * m00 + sImg[b1 + 6] * m10 + sImg[b2 + 6] * m01 + sImg[b3 + 6] * m11) * fade;
        if (a <= 0.002) continue;

        const r = (sImg[b0] * m00 + sImg[b1] * m10 + sImg[b2] * m01 + sImg[b3] * m11) * fade;
        const g = (sImg[b0 + 1] * m00 + sImg[b1 + 1] * m10 + sImg[b2 + 1] * m01 + sImg[b3 + 1] * m11) * fade;
        const b = (sImg[b0 + 2] * m00 + sImg[b1 + 2] * m10 + sImg[b2 + 2] * m01 + sImg[b3 + 2] * m11) * fade;
        const sr = (sImg[b0 + 3] * m00 + sImg[b1 + 3] * m10 + sImg[b2 + 3] * m01 + sImg[b3 + 3] * m11) * fade;
        const sg = (sImg[b0 + 4] * m00 + sImg[b1 + 4] * m10 + sImg[b2 + 4] * m01 + sImg[b3 + 4] * m11) * fade;
        const sb = (sImg[b0 + 5] * m00 + sImg[b1 + 5] * m10 + sImg[b2 + 5] * m01 + sImg[b3 + 5] * m11) * fade;

        const shimmer = 1 + sheenDepth * Math.sin(sheen + (0.9 * col + 1.6 * row) * sheenDenom);
        const target = rowOff + col;
        const t3 = target * 3;
        const invA = 1 - a;
        img[t3] = img[t3] * invA + r + sr * shimmer;
        img[t3 + 1] = img[t3 + 1] * invA + g + sg * shimmer;
        img[t3 + 2] = img[t3 + 2] * invA + b + sb * shimmer;

        if (doKind) {
          const nk = sKind[base + (fx > 0.5 ? 1 : 0) + (fy > 0.5 ? sw : 0)];
          if (nk > 0) kBuf[target] = nk;
        }
      }
    }
  }

  addStar(
    worldX: number,
    worldY: number,
    size: number,
    light: number,
    color: Vec3,
    haloColor: Vec3 | null,
    widthPx: number,
    sparkKind: number,
    haloMul = 0
  ): void {
    if (light < 0.03) return;
    const x = worldX * this.k + this.shiftX;
    const y = worldY * this.k + this.shiftY;
    const arm = size * this.k * (0.45 + 0.55 * Math.min(light, 1.3));
    const reach = Math.ceil(1.5 * arm);
    const left = Math.max(0, Math.floor(x) - reach);
    const right = Math.min(this.width, Math.floor(x) + reach + 1);
    const top = Math.max(0, Math.floor(y) - reach);
    const bottom = Math.min(this.height, Math.floor(y) + reach + 1);
    if (left >= right || top >= bottom) return;
    const thin = Math.max(0.6, widthPx * this.k);
    const coreRad2 = (2.8 * this.k) ** 2;
    const haloRad2 = (0.32 * arm) ** 2;
    const armW2 = (0.55 * arm) ** 2;

    for (let row = top; row < bottom; row++) {
      const dy = Math.abs(row + 0.5 - y);
      const dy2 = dy * dy;
      const rowOff = row * this.width;
      for (let col = left; col < right; col++) {
        const dx = Math.abs(col + 0.5 - x);
        const dx2 = dx * dx;
        let star =
          Math.exp(-dy2 / (thin * thin) - dx2 / armW2) +
          Math.exp(-dx2 / (thin * thin) - dy2 / armW2) +
          0.8 * Math.exp(-(dx2 + dy2) / coreRad2);
        star *= light;
        const idx = rowOff + col;
        const t3 = idx * 3;
        this.image[t3] += star * color[0];
        this.image[t3 + 1] += star * color[1];
        this.image[t3 + 2] += star * color[2];
        if (haloColor && haloMul > 0) {
          const halo = haloMul * light * Math.exp(-(dx2 + dy2) / Math.max(haloRad2, 1));
          this.image[t3] += halo * haloColor[0];
          this.image[t3 + 1] += halo * haloColor[1];
          this.image[t3 + 2] += halo * haloColor[2];
        }
        if (star > 0.3) this.kind[idx] = sparkKind;
      }
    }
  }

  addDustDot(
    worldX: number,
    worldY: number,
    size: number,
    amount: number,
    color: Vec3,
    sparkKind: number,
    onlyIfFree = false,
    dustKind = -1
  ): void {
    if (amount < 0.02) return;
    const x = worldX * this.k + this.shiftX;
    const y = worldY * this.k + this.shiftY;
    const radius = Math.max(0.75, size * this.k * 0.62);
    const reach = Math.ceil(3 * radius);
    const left = Math.max(0, Math.floor(x) - reach);
    const right = Math.min(this.width, Math.floor(x) + reach + 1);
    const top = Math.max(0, Math.floor(y) - reach);
    const bottom = Math.min(this.height, Math.floor(y) + reach + 1);
    if (left >= right || top >= bottom) return;
    const invR2 = 1 / (radius * radius);

    for (let row = top; row < bottom; row++) {
      const dy = row + 0.5 - y;
      const gy = Math.exp(-dy * dy * invR2);
      const rowOff = row * this.width;
      for (let col = left; col < right; col++) {
        const idx = rowOff + col;
        if (onlyIfFree && this.kind[idx] !== 0 && this.kind[idx] !== dustKind) continue;
        const dx = col + 0.5 - x;
        const spot = amount * gy * Math.exp(-dx * dx * invR2);
        const t3 = idx * 3;
        this.image[t3] += spot * color[0];
        this.image[t3 + 1] += spot * color[1];
        this.image[t3 + 2] += spot * color[2];
        if (spot > 0.08) this.kind[idx] = sparkKind;
      }
    }
  }
}

/* ─────────────────────────── Painter (Exact 3×5 Atlas + Bloom + BLEND_RGB_MAX) ─────────────────────────── */
export interface DiamondPainterOptions {
  outW: number;
  outH: number;
  refW?: number; // default 1080
  charSize?: number; // default 6.75
  lineHeight?: number; // default 0.90
  cellFill?: number; // default 0.66
  brightness?: number; // default 1.30
  sharpness?: number; // default 0.75
  glowIntensity?: number; // default 0.871
  glowTint?: number; // default 0.28
  edgeContrast?: number; // default 0.09
  edgeShare?: number; // default 0.30
  edgeFill?: number; // default 0.35
  edgeLight?: number; // default 1.10
  darkestLetter?: number; // default 0.035
  bloomScale?: number; // default 4
  bloomRadii?: [number, number, number];
  bloomGains?: [number, number, number];
  bloomThreshold?: number;
  bloomTint?: Vec3;
  words: Record<number, string>;
  paperKind?: number;
  sparkKind: number;
  knotWorld?: Vec2;
  sceneK?: number;
  sceneShiftX?: number;
  sceneShiftY?: number;
  paperStrokes?: string;
}

interface GlyphAtlasCacheEntry {
  chars: string[];
  blank: number;
  cellW: number;
  cellH: number;
  atlasMask: Float32Array; // [numChars * cellW * cellH] in 0..1
  edgeCodes: Int32Array;
  edgeShapes: Float32Array; // [numEdge * 15]
}

const atlasCache = new Map<string, GlyphAtlasCacheEntry>();

function getGlyphAtlas(
  charSetKey: string,
  allChars: string[],
  fontPx: number,
  cellH: number
): GlyphAtlasCacheEntry {
  const key = `${fontPx}:${cellH}:${charSetKey}`;
  const hit = atlasCache.get(key);
  if (hit) return hit;

  const measure = document.createElement('canvas');
  measure.width = 64;
  measure.height = 64;
  const mctx = measure.getContext('2d')!;
  const fontStr = `bold ${fontPx}px Consolas, "JetBrains Mono", "Courier New", Menlo, monospace`;
  mctx.font = fontStr;
  const cellW = Math.max(3, Math.round(mctx.measureText('0').width));

  const cellCanvas = document.createElement('canvas');
  cellCanvas.width = cellW;
  cellCanvas.height = cellH;
  const cctx = cellCanvas.getContext('2d', { willReadFrequently: true })!;

  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = 3;
  sampleCanvas.height = 5;
  const sctx = sampleCanvas.getContext('2d', { willReadFrequently: true })!;

  const chars = Array.from(new Set([' ', ...allChars])).sort();
  const blank = chars.indexOf(' ');
  const atlasMask = new Float32Array(chars.length * cellW * cellH);
  const rawShapes = new Float32Array(chars.length * 15);

  for (let i = 0; i < chars.length; i++) {
    cctx.fillStyle = '#000';
    cctx.fillRect(0, 0, cellW, cellH);
    cctx.font = fontStr;
    cctx.fillStyle = '#fff';
    cctx.textAlign = 'center';
    cctx.textBaseline = 'middle';
    cctx.fillText(chars[i], cellW * 0.5, cellH * 0.53);

    const imgData = cctx.getImageData(0, 0, cellW, cellH).data;
    const base = i * cellW * cellH;
    for (let p = 0; p < cellW * cellH; p++) {
      atlasMask[base + p] = imgData[p * 4] / 255;
    }

    sctx.clearRect(0, 0, 3, 5);
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(cellCanvas, 0, 0, 3, 5);
    const sd = sctx.getImageData(0, 0, 3, 5).data;
    const sBase = i * 15;
    for (let p = 0; p < 15; p++) {
      rawShapes[sBase + p] = sd[p * 4] / 255;
    }
  }

  // Unique EDGE_CHARS normalized 3×5 vectors
  const uniqEdge = Array.from(new Set(EDGE_CHARS.split('')));
  const edgeCodes = new Int32Array(uniqEdge.length);
  const edgeShapes = new Float32Array(uniqEdge.length * 15);

  for (let e = 0; e < uniqEdge.length; e++) {
    const idx = chars.indexOf(uniqEdge[e]);
    edgeCodes[e] = idx >= 0 ? idx : blank;
    const srcOff = edgeCodes[e] * 15;
    let mean = 0;
    for (let p = 0; p < 15; p++) mean += rawShapes[srcOff + p];
    mean /= 15;
    let norm2 = 0;
    for (let p = 0; p < 15; p++) {
      const d = rawShapes[srcOff + p] - mean;
      edgeShapes[e * 15 + p] = d;
      norm2 += d * d;
    }
    const invNorm = 1 / Math.max(Math.sqrt(norm2), 1e-6);
    for (let p = 0; p < 15; p++) edgeShapes[e * 15 + p] *= invNorm;
  }

  const entry: GlyphAtlasCacheEntry = { chars, blank, cellW, cellH, atlasMask, edgeCodes, edgeShapes };
  if (atlasCache.size > 16) atlasCache.clear();
  atlasCache.set(key, entry);
  return entry;
}

function exposeChannel(v: number): number {
  return v > 0.75 ? 1 - 0.25 * Math.exp(-(v - 0.75) / 0.25) : v;
}

function exposeRGB(r: number, g: number, b: number, brightness: number): [number, number, number] {
  const cr = r * brightness;
  const cg = g * brightness;
  const cb = b * brightness;
  const peak = Math.max(cr, cg, cb, 1e-6);
  const ratio = exposeChannel(peak) / peak;
  return [
    0.5 * (cr * ratio + exposeChannel(cr)),
    0.5 * (cg * ratio + exposeChannel(cg)),
    0.5 * (cb * ratio + exposeChannel(cb)),
  ];
}

export function getPainterGrid(
  outW: number,
  outH: number,
  charSize: number,
  lineHeight: number,
  refW = 1080
): { cellW: number; cellH: number; cols: number; rows: number; sampleW: number; sampleH: number; fontPx: number } {
  const k = outW / refW;
  const fontPx = Math.max(5, Math.round(charSize * k));
  const cellH = Math.max(4, Math.round(fontPx * lineHeight));
  const measure = document.createElement('canvas');
  const mctx = measure.getContext('2d')!;
  mctx.font = `bold ${fontPx}px Consolas, "JetBrains Mono", "Courier New", Menlo, monospace`;
  const measuredW = mctx.measureText('0').width;
  const cellW = Math.max(3, Math.round(measuredW));
  const cols = Math.floor(outW / cellW);
  const rows = Math.floor(outH / cellH);
  return {
    cellW,
    cellH,
    cols,
    rows,
    sampleW: cols * 3,
    sampleH: rows * 5,
    fontPx,
  };
}

/**
 * Exact diamondart.dev Painter pass:
 * Takes rendered (sampleW × sampleH) linear RGB + material kind buffers,
 * computes 3-radius tinted bloom, 3×5 edge-char template matching over all 44 EDGE_CHARS,
 * dual-tone exposed foreground/background glyph coloring, and BLEND_RGB_MAX composite.
 */
export function renderPainterToCanvas(
  sceneImage: Float32Array,
  sceneKind: Uint8Array,
  sampleW: number,
  sampleH: number,
  opts: DiamondPainterOptions
): HTMLCanvasElement {
  const refW = opts.refW ?? 1080;
  const charSize = opts.charSize ?? 6.75;
  const lineHeight = opts.lineHeight ?? 0.9;
  const cellFill = opts.cellFill ?? 0.66;
  const brightness = opts.brightness ?? 1.3;
  const sharpness = opts.sharpness ?? 0.88;
  const glowIntensity = opts.glowIntensity ?? 0.871;
  const glowTint = opts.glowTint ?? 0.28;
  const edgeContrast = opts.edgeContrast ?? 0.085;
  const edgeShare = opts.edgeShare ?? 0.28;
  const edgeFill = opts.edgeFill ?? 0.35;
  const edgeLight = opts.edgeLight ?? 1.12;
  const darkestLetter = opts.darkestLetter ?? 0.032;
  const bloomScale = opts.bloomScale ?? 4;
  const bloomRadii = opts.bloomRadii ?? [2, 6, 18];
  const bloomGains = opts.bloomGains ?? [0.24, 0.2, 0.17];
  const bloomThreshold = opts.bloomThreshold ?? 0.36;
  const bloomTint = opts.bloomTint ?? [1.0, 0.62, 0.6];
  const paperStrokes = opts.paperStrokes ?? PAPER_STROKES;

  const grid = getPainterGrid(opts.outW, opts.outH, charSize, lineHeight, refW);
  const { cellW, cellH, cols, rows, fontPx } = grid;

  const allWordChars = Object.values(opts.words).join('');
  const allChars = (allWordChars + paperStrokes + EDGE_CHARS).split('');
  const atlas = getGlyphAtlas(allWordChars + paperStrokes, allChars, fontPx, cellH);

  // 1. Exact 3-radius tinted bloom
  const shrink = Math.max(1, Math.round((bloomScale * sampleW) / refW));
  const bw = Math.ceil(sampleW / shrink);
  const bh = Math.ceil(sampleH / shrink);
  const smallBright = new Float32Array(bw * bh * 3);
  const invShrink2 = 1 / (shrink * shrink);

  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < shrink; sy++) {
        const y = by * shrink + sy;
        if (y >= sampleH) continue;
        for (let sx = 0; sx < shrink; sx++) {
          const x = bx * shrink + sx;
          if (x >= sampleW) continue;
          const o = (y * sampleW + x) * 3;
          r += Math.min(sceneImage[o], 1);
          g += Math.min(sceneImage[o + 1], 1);
          b += Math.min(sceneImage[o + 2], 1);
        }
      }
      r *= invShrink2;
      g *= invShrink2;
      b *= invShrink2;
      const peak = Math.max(r, g, b);
      const t = clamp((peak - bloomThreshold) / Math.max(1 - bloomThreshold, 1e-4), 0, 1);
      const dst = (by * bw + bx) * 3;
      smallBright[dst] = r * t;
      smallBright[dst + 1] = g * t;
      smallBright[dst + 2] = b * t;
    }
  }

  const smallGlow = new Float32Array(bw * bh * 3);
  for (let i = 0; i < bloomRadii.length; i++) {
    const rad = Math.max(1, Math.round(((bloomRadii[i] * sampleW) / refW) * (bloomScale / shrink)));
    const blurred = softBlur(smallBright, bw, bh, 3, rad, 3);
    const gain = bloomGains[i];
    for (let p = 0; p < bw * bh * 3; p++) {
      smallGlow[p] += gain * blurred[p];
    }
  }
  for (let p = 0; p < bw * bh; p++) {
    const o = p * 3;
    smallGlow[o] = Math.max(smallGlow[o] * bloomTint[0] * glowIntensity - 0.003, 0);
    smallGlow[o + 1] = Math.max(smallGlow[o + 1] * bloomTint[1] * glowIntensity - 0.003, 0);
    smallGlow[o + 2] = Math.max(smallGlow[o + 2] * bloomTint[2] * glowIntensity - 0.003, 0);
  }

  // Helper to bilinearly sample bloom at (x, y) in sampleW×sampleH
  const sampleGlow = (x: number, y: number): [number, number, number] => {
    const fx = clamp((x + 0.5) / shrink - 0.5, 0, bw - 1);
    const fy = clamp((y + 0.5) / shrink - 0.5, 0, bh - 1);
    const x0 = Math.min(Math.floor(fx), Math.max(0, bw - 2));
    const y0 = Math.min(Math.floor(fy), Math.max(0, bh - 2));
    const tx = fx - x0;
    const ty = fy - y0;
    const i00 = (y0 * bw + x0) * 3;
    const i10 = (y0 * bw + Math.min(bw - 1, x0 + 1)) * 3;
    const i01 = (Math.min(bh - 1, y0 + 1) * bw + x0) * 3;
    const i11 = (Math.min(bh - 1, y0 + 1) * bw + Math.min(bw - 1, x0 + 1)) * 3;
    const m00 = (1 - tx) * (1 - ty);
    const m10 = tx * (1 - ty);
    const m01 = (1 - tx) * ty;
    const m11 = tx * ty;
    return [
      smallGlow[i00] * m00 + smallGlow[i10] * m10 + smallGlow[i01] * m01 + smallGlow[i11] * m11,
      smallGlow[i00 + 1] * m00 + smallGlow[i10 + 1] * m10 + smallGlow[i01 + 1] * m01 + smallGlow[i11 + 1] * m11,
      smallGlow[i00 + 2] * m00 + smallGlow[i10 + 2] * m10 + smallGlow[i01 + 2] * m01 + smallGlow[i11 + 2] * m11,
    ];
  };

  // Precompute word char code arrays
  const wordCodes = new Map<number, Int32Array>();
  for (const [kStr, word] of Object.entries(opts.words)) {
    const kNum = Number(kStr);
    const arr = new Int32Array(word.length);
    for (let i = 0; i < word.length; i++) {
      const idx = atlas.chars.indexOf(word[i]);
      arr[i] = idx >= 0 ? idx : atlas.blank;
    }
    wordCodes.set(kNum, arr);
  }
  const strokeCodes = paperStrokes.split('').map((ch) => {
    const idx = atlas.chars.indexOf(ch);
    return idx >= 0 ? idx : atlas.blank;
  });

  // 2. Per-cell mean color & luminance (for unsharp mask)
  const cellTotal = rows * cols;
  const meanRGB = new Float32Array(cellTotal * 3);
  const cellLevel = new Float32Array(cellTotal);
  const cellKind = new Uint8Array(cellTotal);
  const blockRGB = new Float32Array(cellTotal * 15 * 3);
  const blockLuma = new Float32Array(cellTotal * 15);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ci = r * cols + c;
      let mr = 0, mg = 0, mb = 0;
      let maxK = 0;
      const bOff = ci * 15;
      for (let sy = 0; sy < 5; sy++) {
        const y = r * 5 + sy;
        for (let sx = 0; sx < 3; sx++) {
          const x = c * 3 + sx;
          const p = sy * 3 + sx;
          let pr = 0, pg = 0, pb = 0;
          if (x < sampleW && y < sampleH) {
            const o = (y * sampleW + x) * 3;
            const [gr, gg, gb] = sampleGlow(x, y);
            pr = sceneImage[o] + glowTint * gr;
            pg = sceneImage[o + 1] + glowTint * gg;
            pb = sceneImage[o + 2] + glowTint * gb;
            const k = sceneKind[y * sampleW + x];
            if (k > maxK) maxK = k;
          }
          const bo = (bOff + p) * 3;
          blockRGB[bo] = pr;
          blockRGB[bo + 1] = pg;
          blockRGB[bo + 2] = pb;
          blockLuma[bOff + p] = pr * LUMA_R + pg * LUMA_G + pb * LUMA_B;
          mr += pr;
          mg += pg;
          mb += pb;
        }
      }
      mr /= 15;
      mg /= 15;
      mb /= 15;
      meanRGB[ci * 3] = mr;
      meanRGB[ci * 3 + 1] = mg;
      meanRGB[ci * 3 + 2] = mb;
      cellLevel[ci] = Math.max(mr * LUMA_R + mg * LUMA_G + mb * LUMA_B, 1e-4);
      cellKind[ci] = maxK;
    }
  }

  // Unsharp mask over cell luminance
  const aroundLevel = boxBlurMulti(cellLevel, cols, rows, 1, 1);

  // 3. Render final canvas directly using ImageData (ultra fast, zero canvas blit overhead!)
  const outCanvas = document.createElement('canvas');
  outCanvas.width = opts.outW;
  outCanvas.height = opts.outH;
  const ctx = outCanvas.getContext('2d')!;
  const imgData = ctx.createImageData(opts.outW, opts.outH);
  const px = imgData.data;

  const numEdge = atlas.edgeCodes.length;
  const eShapes = atlas.edgeShapes;
  const eCodes = atlas.edgeCodes;
  const shareTmp = new Float32Array(15);
  const centeredTmp = new Float32Array(15);
  const cellPix = cellW * cellH;
  const gridW = cols * cellW;
  const gridH = rows * cellH;
  const offX = Math.floor((opts.outW - gridW) * 0.5);
  const offY = Math.floor((opts.outH - gridH) * 0.5);

  const hasPaperDir =
    opts.paperKind !== undefined &&
    opts.knotWorld !== undefined &&
    opts.sceneK !== undefined &&
    opts.sceneShiftX !== undefined &&
    opts.sceneShiftY !== undefined;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ci = r * cols + c;
      const k = cellKind[ci];
      let mr = meanRGB[ci * 3];
      let mg = meanRGB[ci * 3 + 1];
      let mb = meanRGB[ci * 3 + 2];
      const maxC = Math.max(mr, mg, mb);

      // Material character selection
      let charIdx = atlas.blank;
      if (maxC >= darkestLetter) {
        if (hasPaperDir && k === opts.paperKind) {
          const wx = ((c + 0.5) * sampleW) / cols / opts.sceneK! - opts.sceneShiftX! / opts.sceneK! - opts.knotWorld![0];
          const wy = ((r + 0.5) * sampleH) / rows / opts.sceneK! - opts.sceneShiftY! / opts.sceneK! - opts.knotWorld![1] - 6;
          const denom = Math.abs(wy) < 1 ? 1 : wy;
          const slope = wx / denom;
          charIdx = slope > 0.35 ? strokeCodes[0] : slope < -0.35 ? strokeCodes[2] : strokeCodes[1];
        } else {
          const wc = wordCodes.get(k);
          if (wc && wc.length > 0) {
            charIdx = wc[(c + 5 * r) % wc.length];
          }
        }
      }

      // Unsharp mask on cell RGB
      const sharpMul = clamp(1 + sharpness * (1 - aroundLevel[ci] / cellLevel[ci]), 0.65, 1.5);
      mr *= sharpMul;
      mg *= sharpMul;
      mb *= sharpMul;

      let [fr, fg, fb] = exposeRGB(mr, mg, mb, brightness);
      let br = fr * cellFill;
      let bg = fg * cellFill;
      let bb = fb * cellFill;

      // Exact 3×5 edge-char template matching across all 44 EDGE_CHARS
      const bOff = ci * 15;
      let low = Infinity;
      let high = -Infinity;
      for (let p = 0; p < 15; p++) {
        const l = blockLuma[bOff + p];
        if (l < low) low = l;
        if (l > high) high = l;
      }
      const span = high - low;
      if (span > Math.max(edgeContrast, edgeShare * high)) {
        const invSpan = 1 / Math.max(span, 1e-6);
        let meanShare = 0;
        let wHi = 0, wLo = 0;
        let hR = 0, hG = 0, hB = 0;
        let dR = 0, dG = 0, dB = 0;
        for (let p = 0; p < 15; p++) {
          const s = (blockLuma[bOff + p] - low) * invSpan;
          shareTmp[p] = s;
          meanShare += s;
          const s2 = s * s;
          const is2 = (1 - s) * (1 - s);
          const bo = (bOff + p) * 3;
          hR += blockRGB[bo] * s2;
          hG += blockRGB[bo + 1] * s2;
          hB += blockRGB[bo + 2] * s2;
          wHi += s2;
          dR += blockRGB[bo] * is2;
          dG += blockRGB[bo + 1] * is2;
          dB += blockRGB[bo + 2] * is2;
          wLo += is2;
        }
        meanShare /= 15;
        for (let p = 0; p < 15; p++) centeredTmp[p] = shareTmp[p] - meanShare;

        if (k !== opts.sparkKind) {
          let bestE = 0;
          let bestDot = -Infinity;
          for (let e = 0; e < numEdge; e++) {
            const eo = e * 15;
            let dot = 0;
            for (let p = 0; p < 15; p++) dot += centeredTmp[p] * eShapes[eo + p];
            if (dot > bestDot) {
              bestDot = dot;
              bestE = e;
            }
          }
          charIdx = eCodes[bestE];
        }

        const invHi = 1 / Math.max(wHi, 1e-6);
        const invLo = 1 / Math.max(wLo, 1e-6);
        const brightR = hR * invHi;
        const brightG = hG * invHi;
        const brightB = hB * invHi;
        const darkR = dR * invLo;
        const darkG = dG * invLo;
        const darkB = dB * invLo;

        [fr, fg, fb] = exposeRGB(brightR * edgeLight, brightG * edgeLight, brightB * edgeLight, brightness);
        const baseR = meanRGB[ci * 3];
        const baseG = meanRGB[ci * 3 + 1];
        const baseB = meanRGB[ci * 3 + 2];
        const [er, eg, eb] = exposeRGB(
          darkR + (baseR - darkR) * edgeFill,
          darkG + (baseG - darkG) * edgeFill,
          darkB + (baseB - darkB) * edgeFill,
          brightness
        );
        br = er * cellFill;
        bg = eg * cellFill;
        bb = eb * cellFill;
      }

      // Stamp glyph cell with exact BLEND_RGB_MAX(glow, letters)
      const maskOff = charIdx * cellPix;
      const cellSx = (c + 0.5) * 3;
      const cellSy = (r + 0.5) * 5;
      const [gr, gg, gb] = sampleGlow(cellSx, cellSy);
      const glR = clamp(gr, 0, 1);
      const glG = clamp(gg, 0, 1);
      const glB = clamp(gb, 0, 1);

      const pyStart = offY + r * cellH;
      const pxStart = offX + c * cellW;
      for (let ly = 0; ly < cellH; ly++) {
        const dy = pyStart + ly;
        if (dy < 0 || dy >= opts.outH) continue;
        const rowOut = dy * opts.outW;
        const mRow = maskOff + ly * cellW;
        for (let lx = 0; lx < cellW; lx++) {
          const dx = pxStart + lx;
          if (dx < 0 || dx >= opts.outW) continue;
          const m = atlas.atlasMask[mRow + lx];
          const im = 1 - m;
          const lr = fr * m + br * im;
          const lg = fg * m + bg * im;
          const lb = fb * m + bb * im;
          // Exact BLEND_RGB_MAX(glow, letters)
          const o = (rowOut + dx) * 4;
          px[o] = clamp(Math.round(Math.max(glR, lr) * 255), 0, 255);
          px[o + 1] = clamp(Math.round(Math.max(glG, lg) * 255), 0, 255);
          px[o + 2] = clamp(Math.round(Math.max(glB, lb) * 255), 0, 255);
          px[o + 3] = 255;
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return outCanvas;
}

/* ─────────────────────────── Colab-Style Live Python Parameter Parser ─────────────────────────── */
export type DiamondScriptKind = 'peony' | 'rose' | 'sakura' | 'butterfly';

export interface DiamondScriptParams {
  kind: DiamondScriptKind | null;
  seed?: number;
  charSize?: number;
  lineHeight?: number;
  cellFill?: number;
  brightness?: number;
  sharpness?: number;
  glowIntensity?: number;
  glowTint?: number;
  bloomThreshold?: number;
  bloomTint?: Vec3;
  bouquetTilt?: number;
  foldShadow?: number;
  sparkles?: number;
  airSparkles?: number;
  dustCount?: number;
  moonGlow?: number;
  username?: string;
  petalDeep?: RGB;
  petalBody?: RGB;
  petalPale?: RGB;
  petalWarm?: RGB;
  petalVein?: RGB;
  ribbonDark?: RGB;
  ribbonBody?: RGB;
  ribbonLight?: RGB;
  ribbonShine?: RGB;
  leafDark?: RGB;
  leafLight?: RGB;
  stemDark?: RGB;
  stemLight?: RGB;
}

function matchNum(code: string, name: string): number | undefined {
  const m = code.match(new RegExp(`^\\s*${name}\\s*=\\s*([-+]?\\d+(?:\\.\\d+)?)`, 'm'));
  if (!m) return undefined;
  const v = Number(m[1]);
  return Number.isFinite(v) ? v : undefined;
}

function matchRGB(code: string, name: string): RGB | undefined {
  const m = code.match(
    new RegExp(`^\\s*${name}\\s*=\\s*\\(\\s*(\\d{1,3})\\s*,\\s*(\\d{1,3})\\s*,\\s*(\\d{1,3})\\s*\\)`, 'm')
  );
  if (!m) return undefined;
  return [
    clamp(Number(m[1]), 0, 255),
    clamp(Number(m[2]), 0, 255),
    clamp(Number(m[3]), 0, 255),
  ];
}

function matchFloat3(code: string, name: string): Vec3 | undefined {
  const m = code.match(
    new RegExp(
      `^\\s*${name}\\s*=\\s*\\(\\s*([-+]?\\d+(?:\\.\\d+)?)\\s*,\\s*([-+]?\\d+(?:\\.\\d+)?)\\s*,\\s*([-+]?\\d+(?:\\.\\d+)?)\\s*\\)`,
      'm'
    )
  );
  if (!m) return undefined;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function detectDiamondScriptKind(code: string): DiamondScriptKind | null {
  if (!code) return null;
  if (/def\s+build_peony|peonypetalbloomblush|PAPER_APRON/.test(code)) return 'peony';
  if (/def\s+build_rose|rosepetalbloomstarlight|ROSE_COLORS/.test(code)) return 'rose';
  if (/def\s+build_moon|sakurapetalbloompink|WRAP_CREASES/.test(code)) return 'sakura';
  if (/FORE_WING|HIND_WING|ORGANZA_COLOR|def\s+_butterfly/.test(code)) return 'butterfly';
  return null;
}

export function isDiamondArtPythonScript(code: string): boolean {
  if (!code) return false;
  return (
    detectDiamondScriptKind(code) !== null ||
    (/EDGE_CHARS/.test(code) && /CELL_SAMPLES/.test(code)) ||
    (/diamondart\.dev/.test(code) && /class\s+Painter/.test(code))
  );
}

export function parseDiamondPythonParams(code: string): DiamondScriptParams {
  const kind = detectDiamondScriptKind(code);
  const userMatch = code.match(/^\s*USERNAME\s*=\s*["']([^"']+)["']/m);
  return {
    kind,
    seed: matchNum(code, 'SEED'),
    charSize: matchNum(code, 'CHAR_SIZE'),
    lineHeight: matchNum(code, 'LINE_HEIGHT'),
    cellFill: matchNum(code, 'CELL_FILL'),
    brightness: matchNum(code, 'BRIGHTNESS'),
    sharpness: matchNum(code, 'SHARPNESS'),
    glowIntensity: matchNum(code, 'GLOW_INTENSITY'),
    glowTint: matchNum(code, 'GLOW_TINT'),
    bloomThreshold: matchNum(code, 'BLOOM_THRESHOLD'),
    bloomTint: matchFloat3(code, 'BLOOM_TINT'),
    bouquetTilt: matchNum(code, 'BOUQUET_TILT'),
    foldShadow: matchNum(code, 'FOLD_SHADOW'),
    moonGlow: matchNum(code, 'MOON_GLOW'),
    username: userMatch ? userMatch[1] : undefined,
    petalDeep: matchRGB(code, 'PETAL_DEEP'),
    petalBody: matchRGB(code, 'PETAL_BODY'),
    petalPale: matchRGB(code, 'PETAL_PALE'),
    petalWarm: matchRGB(code, 'PETAL_WARM'),
    petalVein: matchRGB(code, 'PETAL_VEIN'),
    ribbonDark: matchRGB(code, 'RIBBON_DARK'),
    ribbonBody: matchRGB(code, 'RIBBON_BODY'),
    ribbonLight: matchRGB(code, 'RIBBON_LIGHT'),
    ribbonShine: matchRGB(code, 'RIBBON_SHINE'),
    leafDark: matchRGB(code, 'LEAF_DARK'),
    leafLight: matchRGB(code, 'LEAF_LIGHT'),
    stemDark: matchRGB(code, 'STEM_DARK'),
    stemLight: matchRGB(code, 'STEM_LIGHT'),
  };
}
