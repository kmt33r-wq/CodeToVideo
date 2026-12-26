import type { AnimationConfig } from '../types/studio';
import { hexToRgb, mixColor, shadeColor } from './math';

/**
 * High-fidelity TypeScript port of the user's NumPy + Pillow + FFmpeg
 * particle morpho butterfly script (`butterfly.mp4`).
 *
 * Uses typed Float32/Uint8Clamped pixel buffers matching `np.add.at` additive
 * particle splatting, Catmull-Rom closed splines, 3D perspective wing flap,
 * swirling convergence assembly, diagonal specular shine sweep, twinkling stars,
 * falling golden dust, dual-pass bloom glow, and live-typing source code scroll.
 */

const REF_W = 720;
const REF_ART = 820;
const REF_H = 1280;

function smooth(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Deterministic PRNG (Mulberry32) with Box-Muller Gaussian helper */
function makeRng(seed: number) {
  let state = (seed >>> 0) || 1;
  const rand = (): number => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = (mean = 0, std = 1): number => {
    const u1 = Math.max(1e-7, rand());
    const u2 = rand();
    return mean + std * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
  return { rand, normal };
}

/** Closed Catmull-Rom spline matching the Python script */
function spline(points: Array<[number, number]>, steps = 40): Float32Array {
  const n = points.length;
  const out = new Float32Array(n * steps * 2);
  let ptr = 0;
  for (let i = 0; i < n; i++) {
    const a = points[(i - 1 + n) % n];
    const b = points[i];
    const c = points[(i + 1) % n];
    const d = points[(i + 2) % n];
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * b[0] +
          (c[0] - a[0]) * t +
          (2 * a[0] - 5 * b[0] + 4 * c[0] - d[0]) * t2 +
          (3 * b[0] - a[0] - 3 * c[0] + d[0]) * t3);
      const y =
        0.5 *
        (2 * b[1] +
          (c[1] - a[1]) * t +
          (2 * a[1] - 5 * b[1] + 4 * c[1] - d[1]) * t2 +
          (3 * b[1] - a[1] - 3 * c[1] + d[1]) * t3);
      out[ptr++] = x;
      out[ptr++] = y;
    }
  }
  return out;
}

interface WingGeometry {
  pts: Float32Array;
  /** colorKind: 0 = body gradient (uses sFactor), 1 = veins, 2 = rim, 3 = golden dots */
  kind: Uint8Array;
  sFactor: Float32Array;
  darkMask: Float32Array;
  count: number;
}

function buildWing(
  outline: Array<[number, number]>,
  root: [number, number],
  fillCount: number,
  isUpper: boolean,
  rng: ReturnType<typeof makeRng>
): WingGeometry {
  const edge = spline(outline, 40);
  const edgeCount = edge.length / 2;

  // Count veins
  const veinTargets: number[] = [];
  for (let i = 0; i < edgeCount; i += 23) veinTargets.push(i);
  const veinPtsPer = 110;
  const veinCount = veinTargets.length * veinPtsPer;

  const rimCount = 2200;

  // Dots
  const dotTargets: number[] = [];
  for (let i = 0; i < edgeCount; i += 17) dotTargets.push(i);
  const dotsPer = 14;
  const dotCount = dotTargets.length * dotsPer;

  const total = fillCount + veinCount + rimCount + dotCount;
  const pts = new Float32Array(total * 2);
  const kind = new Uint8Array(total);
  const sFactor = new Float32Array(total);
  const darkMask = new Float32Array(total);

  let idx = 0;

  // Body fill particles
  for (let i = 0; i < fillCount; i++) {
    const pick = Math.floor(rng.rand() * edgeCount);
    const ex = edge[pick * 2];
    const ey = edge[pick * 2 + 1];
    const s = Math.pow(rng.rand(), 0.6);
    pts[idx * 2] = root[0] + (ex - root[0]) * s;
    pts[idx * 2 + 1] = root[1] + (ey - root[1]) * s;
    kind[idx] = isUpper ? 0 : 4;
    sFactor[idx] = s;
    darkMask[idx] = s > 0.86 ? 0.25 : 0.55;
    idx++;
  }

  // Radial curved veins
  for (const ti of veinTargets) {
    const tx = edge[ti * 2];
    const ty = edge[ti * 2 + 1];
    for (let k = 0; k < veinPtsPer; k++) {
      const u = 0.16 + (k / (veinPtsPer - 1)) * 0.8;
      const bendY = Math.sin(u * Math.PI) * 14.0;
      pts[idx * 2] = root[0] + (tx - root[0]) * u;
      pts[idx * 2 + 1] = root[1] + (ty - root[1]) * u + bendY;
      kind[idx] = 1;
      idx++;
    }
  }

  // Glowing rim particles
  for (let i = 0; i < rimCount; i++) {
    const pick = Math.floor(rng.rand() * edgeCount);
    pts[idx * 2] = edge[pick * 2] + rng.normal(0, 1.2);
    pts[idx * 2 + 1] = edge[pick * 2 + 1] + rng.normal(0, 1.2);
    kind[idx] = 2;
    idx++;
  }

  // Marginal golden dots
  for (const ti of dotTargets) {
    const bx = root[0] + (edge[ti * 2] - root[0]) * 0.91;
    const by = root[1] + (edge[ti * 2 + 1] - root[1]) * 0.91;
    for (let d = 0; d < dotsPer; d++) {
      pts[idx * 2] = bx + rng.normal(0, 2.6);
      pts[idx * 2 + 1] = by + rng.normal(0, 2.6);
      kind[idx] = 3;
      idx++;
    }
  }

  return { pts, kind, sFactor, darkMask, count: total };
}

interface ButterflyCache {
  seed: number;
  wingCount: number;
  bodyCount: number;
  totalCount: number;
  /** Mirrored wings: [x, y] */
  wingPts: Float32Array;
  wingKind: Uint8Array;
  wingS: Float32Array;
  wingDark: Float32Array;
  /** Body + antennae + tips */
  bodyPts: Float32Array;
  /** Convergence animation parameters */
  startR: Float32Array;
  startA: Float32Array;
  delay: Float32Array;
  /** Stars & falling golden dust */
  stars: Float32Array;
  dust: Float32Array;
  /** Base radial background gradient RGB buffer (720 * 820 * 3) */
  backKey: string;
  backRgb: Float32Array;
}

const cacheMap = new Map<number, ButterflyCache>();

function getButterflyCache(seed: number): ButterflyCache {
  const existing = cacheMap.get(seed);
  if (existing) return existing;

  const rng = makeRng(seed);

  const upperOutline: Array<[number, number]> = [
    [8, -40],
    [70, -170],
    [170, -265],
    [285, -290],
    [300, -225],
    [260, -120],
    [215, -35],
    [110, -5],
    [14, -8],
  ];
  const lowerOutline: Array<[number, number]> = [
    [12, 0],
    [110, 8],
    [200, 55],
    [210, 140],
    [160, 215],
    [120, 205],
    [105, 275],
    [78, 215],
    [30, 130],
    [8, 45],
  ];

  const upper = buildWing(upperOutline, [10, -22], 9000, true, rng);
  const lower = buildWing(lowerOutline, [10, 8], 7000, false, rng);

  const halfCount = upper.count + lower.count;
  const wingCount = halfCount * 2;
  const wingPts = new Float32Array(wingCount * 2);
  const wingKind = new Uint8Array(wingCount);
  const wingS = new Float32Array(wingCount);
  const wingDark = new Float32Array(wingCount);

  // Copy right half then mirrored left half
  let ptr = 0;
  for (const w of [upper, lower]) {
    for (let i = 0; i < w.count; i++) {
      const x = w.pts[i * 2];
      const y = w.pts[i * 2 + 1];
      wingPts[ptr * 2] = x;
      wingPts[ptr * 2 + 1] = y;
      wingKind[ptr] = w.kind[i];
      wingS[ptr] = w.sFactor[i];
      wingDark[ptr] = w.darkMask[i];

      const mPtr = ptr + halfCount;
      wingPts[mPtr * 2] = -x;
      wingPts[mPtr * 2 + 1] = y;
      wingKind[mPtr] = w.kind[i];
      wingS[mPtr] = w.sFactor[i];
      wingDark[mPtr] = w.darkMask[i];
      ptr++;
    }
  }

  // Body + antennae + glowing tips
  const bodyCore = 2600;
  const feelPer = 260;
  const tipsPer = 90;
  const bodyCount = bodyCore + feelPer * 2 + tipsPer * 2;
  const bodyPts = new Float32Array(bodyCount * 2);

  let bi = 0;
  for (let i = 0; i < bodyCore; i++) {
    const u = rng.rand() * 2 - 1;
    bodyPts[bi * 2] = rng.normal(0, 1) * 7 * Math.sqrt(Math.max(0, 1 - u * u));
    bodyPts[bi * 2 + 1] = u * 95 + 5;
    bi++;
  }
  const feelEnds: Array<[number, number]> = [];
  for (const side of [-1, 1]) {
    let lx = 0;
    let ly = 0;
    for (let k = 0; k < feelPer; k++) {
      const t = k / (feelPer - 1);
      lx = side * (4 + 85 * Math.pow(t, 1.4));
      ly = -90 - 150 * t + 30 * t * t * t;
      bodyPts[bi * 2] = lx;
      bodyPts[bi * 2 + 1] = ly;
      bi++;
    }
    feelEnds.push([lx, ly]);
  }
  for (const [ex, ey] of feelEnds) {
    for (let k = 0; k < tipsPer; k++) {
      bodyPts[bi * 2] = ex + rng.normal(0, 3.5);
      bodyPts[bi * 2 + 1] = ey + rng.normal(0, 3.5);
      bi++;
    }
  }

  // Swirling assembly params
  const totalCount = wingCount + bodyCount;
  const startR = new Float32Array(totalCount);
  const startA = new Float32Array(totalCount);
  const delay = new Float32Array(totalCount);

  for (let i = 0; i < totalCount; i++) {
    startR[i] = 250 + rng.rand() * 450;
    startA[i] = rng.rand() * Math.PI * 2;
    if (i < wingCount) {
      const dist = Math.hypot(wingPts[i * 2], wingPts[i * 2 + 1]);
      delay[i] = 1.2 + dist / 110 + rng.rand() * 0.8;
    } else {
      delay[i] = 0.6 + rng.rand() * 1.2 + rng.rand() * 0.8;
    }
  }

  // Stars (420)
  const stars = new Float32Array(420 * 2);
  for (let i = 0; i < 420; i++) {
    stars[i * 2] = rng.rand() * REF_W;
    stars[i * 2 + 1] = rng.rand() * REF_ART;
  }

  // Falling golden dust (900 * 4)
  const dust = new Float32Array(900 * 3);
  for (let i = 0; i < 900; i++) {
    dust[i * 3] = rng.rand(); // phase
    dust[i * 3 + 1] = rng.rand(); // x norm
    dust[i * 3 + 2] = rng.rand(); // wiggle phase
  }

  const cache: ButterflyCache = {
    seed,
    wingCount,
    bodyCount,
    totalCount,
    wingPts,
    wingKind,
    wingS,
    wingDark,
    bodyPts,
    startR,
    startA,
    delay,
    stars,
    dust,
    backKey: '',
    backRgb: new Float32Array(REF_W * REF_ART * 3),
  };

  if (cacheMap.size > 4) cacheMap.clear();
  cacheMap.set(seed, cache);
  return cache;
}

// Reusable offscreen work buffers so rendering runs smoothly at 30–60 FPS with zero GC churn
let artCanvas: HTMLCanvasElement | null = null;
let artCtx: CanvasRenderingContext2D | null = null;
let artImgData: ImageData | null = null;
let bloomSmallCanvas: HTMLCanvasElement | null = null;
let bloomSmallCtx: CanvasRenderingContext2D | null = null;
let bloomBlurCanvas: HTMLCanvasElement | null = null;
let bloomBlurCtx: CanvasRenderingContext2D | null = null;
let accumBuffer: Float32Array | null = null;

function ensureBuffers() {
  if (!artCanvas) {
    artCanvas = document.createElement('canvas');
    artCanvas.width = REF_W;
    artCanvas.height = REF_ART;
    artCtx = artCanvas.getContext('2d');
    artImgData = artCtx!.createImageData(REF_W, REF_ART);
  }
  if (!bloomSmallCanvas) {
    bloomSmallCanvas = document.createElement('canvas');
    bloomSmallCanvas.width = REF_W >> 2;
    bloomSmallCanvas.height = REF_ART >> 2;
    bloomSmallCtx = bloomSmallCanvas.getContext('2d');
  }
  if (!bloomBlurCanvas) {
    bloomBlurCanvas = document.createElement('canvas');
    bloomBlurCanvas.width = REF_W >> 2;
    bloomBlurCanvas.height = REF_ART >> 2;
    bloomBlurCtx = bloomBlurCanvas.getContext('2d');
  }
  if (!accumBuffer) {
    accumBuffer = new Float32Array(REF_W * REF_ART * 3);
  }
}

function getBackgroundBuffer(cache: ButterflyCache, bgBase: string, bgGlow: string, fadeBottom: boolean) {
  const key = `${bgBase}|${bgGlow}|${fadeBottom ? 1 : 0}`;
  if (cache.backKey === key) return cache.backRgb;

  const base = hexToRgb(bgBase);
  const glow = hexToRgb(bgGlow);
  const dr = glow.r - base.r;
  const dg = glow.g - base.g;
  const db = glow.b - base.b;

  const buf = cache.backRgb;
  let ptr = 0;
  for (let y = 0; y < REF_ART; y++) {
    const fade = fadeBottom ? Math.min(1, (REF_ART - y) / 120) : 1;
    const dy = (y - 400) / 330;
    const dy2 = dy * dy;
    for (let x = 0; x < REF_W; x++) {
      const dx = (x - 360) / 300;
      const g = Math.exp(-(dx * dx + dy2));
      buf[ptr++] = (base.r + g * dr) * fade;
      buf[ptr++] = (base.g + g * dg) * fade;
      buf[ptr++] = (base.b + g * db) * fade;
    }
  }
  cache.backKey = key;
  return buf;
}

/** Fast additive subpixel splat mirroring Python's `add(canvas, p, col)` */
function splat(
  buf: Float32Array,
  xFloat: number,
  yFloat: number,
  r: number,
  g: number,
  b: number
) {
  const x = xFloat | 0;
  const y = yFloat | 0;
  if (x < 1 || x >= REF_W - 1 || y < 1 || y >= REF_ART - 1) return;

  const i0 = (y * REF_W + x) * 3;
  buf[i0] += r;
  buf[i0 + 1] += g;
  buf[i0 + 2] += b;

  const ix = i0 + 3;
  buf[ix] += r * 0.45;
  buf[ix + 1] += g * 0.45;
  buf[ix + 2] += b * 0.45;

  const iy = i0 + REF_W * 3;
  buf[iy] += r * 0.45;
  buf[iy + 1] += g * 0.45;
  buf[iy + 2] += b * 0.45;
}

export function renderParticleButterflyFrame(
  targetCtx: CanvasRenderingContext2D,
  config: AnimationConfig,
  seconds: number,
  targetW: number,
  targetH: number,
  sourceCodeForScroll: string
) {
  ensureBuffers();
  const cache = getButterflyCache(config.seed);
  const { palette } = config;
  const now = Math.max(0, seconds) * config.speed;
  const showCodeScroll = config.showCodeScroll !== false;

  const backBuf = getBackgroundBuffer(cache, palette.bgBase, palette.bgGlow, showCodeScroll);
  const acc = accumBuffer!;
  acc.set(backBuf);

  // Derive colors from palette (defaults match exact electric blue morpho RGBs!)
  const upperInner = hexToRgb(palette.primary);
  const upperOuter = hexToRgb(palette.secondary);
  const lowerInner = hexToRgb(mixColor(palette.primary, '#6e28e6', 0.42));
  const lowerOuter = hexToRgb(mixColor(palette.secondary, '#1eb4ff', 0.25));
  const veinRgb = hexToRgb(shadeColor(palette.secondary, 1.15));
  const rimRgb = hexToRgb(mixColor(palette.primary, palette.secondary, 0.72));
  const dotRgb = hexToRgb(palette.accent);
  const bodyRgb = hexToRgb(mixColor(palette.accent, '#ffcd82', 0.65));

  const flap = smooth(5.5, 7.0, now) * 1.05 * (0.5 - 0.5 * Math.cos((now - 5.5) * 3.4));
  const sinFlap = Math.sin(flap);
  const cosFlap = Math.cos(flap);
  const hover = 12 * Math.sin(now * 1.7) * smooth(5.0, 7.0, now);
  const masterFade = smooth(0, 1.0, now);
  const shineEnabled = now > 6;
  const shinePhase = (now % 4) * 500;
  const cyBase = 440 + hover;

  // Render wing particles (~35,000 additive particles)
  const wCount = cache.wingCount;
  const wPts = cache.wingPts;
  const wKind = cache.wingKind;
  const wS = cache.wingS;
  const wDark = cache.wingDark;
  const startR = cache.startR;
  const startA = cache.startA;
  const delay = cache.delay;

  for (let i = 0; i < wCount; i++) {
    const wx = wPts[i * 2];
    const wy = wPts[i * 2 + 1];

    const z = Math.abs(wx) * sinFlap;
    const sc = 1500 / (1500 - z);
    const fx = wx * cosFlap * sc * 0.98 + 360;
    const fy = (wy - z * 0.08) * sc * 0.98 + cyBase;

    const e = smooth(0, 1, (now - delay[i] + 1.6) / 2.2);
    let px = fx;
    let py = fy;
    if (e < 0.9999) {
      const ang = startA[i] + now * 0.9;
      const swx = Math.cos(ang) * startR[i] + 360;
      const swy = Math.sin(ang) * startR[i] * 0.75 + 420;
      px = swx + (fx - swx) * e;
      py = swy + (fy - swy) * e;
    }

    let r = 0;
    let g = 0;
    let b = 0;
    const k = wKind[i];
    if (k === 0) {
      const s = wS[i];
      const dm = wDark[i];
      r = (upperInner.r + (upperOuter.r - upperInner.r) * s) * dm;
      g = (upperInner.g + (upperOuter.g - upperInner.g) * s) * dm;
      b = (upperInner.b + (upperOuter.b - upperInner.b) * s) * dm;
    } else if (k === 4) {
      const s = wS[i];
      const dm = wDark[i];
      r = (lowerInner.r + (lowerOuter.r - lowerInner.r) * s) * dm;
      g = (lowerInner.g + (lowerOuter.g - lowerInner.g) * s) * dm;
      b = (lowerInner.b + (lowerOuter.b - lowerInner.b) * s) * dm;
    } else if (k === 1) {
      r = veinRgb.r * 0.5;
      g = veinRgb.g * 0.5;
      b = veinRgb.b * 0.5;
    } else if (k === 2) {
      r = rimRgb.r * 0.85;
      g = rimRgb.g * 0.85;
      b = rimRgb.b * 0.85;
    } else {
      r = dotRgb.r;
      g = dotRgb.g;
      b = dotRgb.b;
    }

    let mult = (0.3 + 0.7 * e) * masterFade * 0.48;
    if (shineEnabled) {
      const d = (px + py - shinePhase) / 45;
      mult *= 1 + 1.2 * Math.exp(-(d * d));
    }
    splat(acc, px, py, r * mult, g * mult, b * mult);
  }

  // Render body, antennae, and glowing antenna tips
  const bCount = cache.bodyCount;
  const bPts = cache.bodyPts;
  for (let i = 0; i < bCount; i++) {
    const idx = wCount + i;
    const fx = bPts[i * 2] * 0.98 + 360;
    const fy = bPts[i * 2 + 1] * 0.98 + cyBase;
    const e = smooth(0, 1, (now - delay[idx] + 1.6) / 2.2);
    let px = fx;
    let py = fy;
    if (e < 0.9999) {
      const ang = startA[idx] + now * 0.9;
      const swx = Math.cos(ang) * startR[idx] + 360;
      const swy = Math.sin(ang) * startR[idx] * 0.75 + 420;
      px = swx + (fx - swx) * e;
      py = swy + (fy - swy) * e;
    }
    let mult = (0.3 + 0.7 * e) * masterFade * 0.52;
    if (shineEnabled) {
      const d = (px + py - shinePhase) / 45;
      mult *= 1 + 1.15 * Math.exp(-(d * d));
    }
    splat(acc, px, py, bodyRgb.r * mult, bodyRgb.g * mult, bodyRgb.b * mult);
  }

  // Twinkling background stars (420)
  const stars = cache.stars;
  for (let i = 0; i < 420; i++) {
    const sx = stars[i * 2];
    const sy = stars[i * 2 + 1];
    const tw = 60 + 60 * Math.sin(now * 3 + sx);
    splat(acc, sx, sy, tw * 0.8, tw * 0.85, tw);
  }

  // Falling golden dust motes spanning full video width from the very top
  const dustFade = smooth(0, 1.2, now);
  const dust = cache.dust;
  const dustLimit = Math.min(900, Math.round((config.particleCount / 84) * 900));
  const fullSpanH = showCodeScroll ? REF_H : REF_ART;
  if (dustFade > 0.005) {
    for (let i = 0; i < dustLimit; i++) {
      const speedMul = 0.72 + dust[i * 3 + 2] * 0.56;
      const life = (dust[i * 3] + now * 0.14 * speedMul) % 1;
      const dx = dust[i * 3 + 1] * REF_W + Math.sin(life * 10 + dust[i * 3 + 2] * 6) * 20;
      const dy = life * fullSpanH;
      if (dy < REF_ART) {
        const amp = Math.sin(life * Math.PI) * dustFade * 0.92;
        splat(acc, dx, dy, bodyRgb.r * amp, bodyRgb.g * amp * 0.96, bodyRgb.b * amp * 0.92);
      }
    }
  }

  // Flush additive Float32 buffer into artCanvas ImageData
  const data = artImgData!.data;
  const pxTotal = REF_W * REF_ART;
  for (let i = 0, s = 0, d = 0; i < pxTotal; i++, s += 3, d += 4) {
    const r = acc[s];
    const g = acc[s + 1];
    const b = acc[s + 2];
    data[d] = r > 255 ? 255 : r;
    data[d + 1] = g > 255 ? 255 : g;
    data[d + 2] = b > 255 ? 255 : b;
    data[d + 3] = 255;
  }
  artCtx!.putImageData(artImgData!, 0, 0);

  // Dual-pass additive bloom matching Python's `small.filter(GaussianBlur(r)) * k`
  if (config.showGlow && bloomSmallCtx && bloomBlurCtx && bloomSmallCanvas && bloomBlurCanvas) {
    const sw = bloomSmallCanvas.width;
    const sh = bloomSmallCanvas.height;
    bloomSmallCtx.clearRect(0, 0, sw, sh);
    bloomSmallCtx.drawImage(artCanvas!, 0, 0, sw, sh);

    artCtx!.save();
    artCtx!.globalCompositeOperation = 'lighter';

    // Tight bloom pass (r=2, k=0.45)
    bloomBlurCtx.clearRect(0, 0, sw, sh);
    bloomBlurCtx.filter = 'blur(2px)';
    bloomBlurCtx.drawImage(bloomSmallCanvas, 0, 0);
    bloomBlurCtx.filter = 'none';
    artCtx!.globalAlpha = 0.48;
    artCtx!.drawImage(bloomBlurCanvas, 0, 0, REF_W, REF_ART);

    // Wide cinematic bloom pass (r=9, k=0.40)
    bloomBlurCtx.clearRect(0, 0, sw, sh);
    bloomBlurCtx.filter = 'blur(8px)';
    bloomBlurCtx.drawImage(bloomSmallCanvas, 0, 0);
    bloomBlurCtx.filter = 'none';
    artCtx!.globalAlpha = 0.42;
    artCtx!.drawImage(bloomBlurCanvas, 0, 0, REF_W, REF_ART);

    artCtx!.restore();
  }

  // Paint final output onto targetCtx
  targetCtx.save();
  targetCtx.fillStyle = palette.bgBase;
  targetCtx.fillRect(0, 0, targetW, targetH);

  if (showCodeScroll) {
    // Frame the full 720×1280 composition (top 820px art + bottom 460px live-typing code)
    const fitScale = Math.min(targetW / REF_W, targetH / REF_H);
    const ox = (targetW - REF_W * fitScale) / 2;
    const oy = (targetH - REF_H * fitScale) / 2;

    targetCtx.save();
    targetCtx.translate(ox, oy);
    targetCtx.scale(fitScale, fitScale);

    // Art region
    targetCtx.drawImage(artCanvas!, 0, 0, REF_W, REF_ART);

    // Subtle dark base beneath art for code legibility
    targetCtx.fillStyle = '#04050c';
    targetCtx.fillRect(0, REF_ART, REF_W, REF_H - REF_ART);

    // Signature / Author Name
    const nameLabel = config.signature.trim() || 'ahm3d.dev';
    targetCtx.font = '400 13.5px "JetBrains Mono", monospace';
    targetCtx.textAlign = 'left';
    targetCtx.textBaseline = 'top';
    targetCtx.fillStyle = 'rgb(175, 190, 215)';
    targetCtx.fillText(nameLabel, 20, 830);

    // Optional greeting title inside art top region
    if (config.titleText.trim()) {
      const ta = smooth(2.2, 3.6, now);
      if (ta > 0.01) {
        targetCtx.save();
        targetCtx.globalAlpha = ta;
        targetCtx.textAlign = 'center';
        targetCtx.font = '600 32px "Readex Pro", "IBM Plex Sans Arabic", sans-serif';
        targetCtx.fillStyle = palette.accent;
        targetCtx.shadowColor = palette.secondary;
        targetCtx.shadowBlur = 16;
        targetCtx.fillText(config.titleText.trim(), REF_W / 2, 74);
        targetCtx.restore();
      }
    }

    // Live-typing numbered source code scroll (last 20 lines, ASCII lines just like Python script!)
    const rawLines = sourceCodeForScroll
      .split(/\r?\n/)
      .map((line, i) => `${String(i + 1).padStart(4, ' ')}  ${line}`.slice(0, 76));
    const asciiLines = rawLines.filter((l) => /^[\x00-\x7F]*$/.test(l));
    const totalChars = asciiLines.reduce((accSum, l) => accSum + l.length, 0);
    const progress = Math.max(0, Math.min(1, seconds / Math.max(0.5, config.duration)));
    let remaining = Math.floor(totalChars * progress);

    const typed: string[] = [];
    for (const line of asciiLines) {
      if (remaining <= 0) break;
      typed.push(line.slice(0, remaining));
      remaining -= line.length;
    }
    const visibleLines = typed.slice(-20);

    targetCtx.font = '400 13.5px "JetBrains Mono", monospace';
    targetCtx.textAlign = 'left';
    targetCtx.textBaseline = 'top';
    targetCtx.fillStyle = 'rgb(175, 190, 215)';
    for (let i = 0; i < visibleLines.length; i++) {
      targetCtx.fillText(visibleLines[i], 20, 860 + i * 20);
    }

    // Continue the same falling golden dust dots cleanly over the lower code region
    if (dustFade > 0.005) {
      const dr = Math.round(bodyRgb.r);
      const dg = Math.round(bodyRgb.g * 0.96);
      const db = Math.round(bodyRgb.b * 0.92);
      for (let i = 0; i < dustLimit; i++) {
        const speedMul = 0.72 + dust[i * 3 + 2] * 0.56;
        const life = (dust[i * 3] + now * 0.14 * speedMul) % 1;
        const dy = life * fullSpanH;
        if (dy >= REF_ART) {
          const dx = dust[i * 3 + 1] * REF_W + Math.sin(life * 10 + dust[i * 3 + 2] * 6) * 20;
          const alpha = Math.sin(life * Math.PI) * dustFade * 0.72;
          if (alpha > 0.02) {
            targetCtx.fillStyle = `rgba(${dr}, ${dg}, ${db}, ${alpha.toFixed(3)})`;
            const sz = 1.6 + (dust[i * 3 + 2] > 0.7 ? 1.2 : 0);
            targetCtx.fillRect(dx, dy, sz, sz);
          }
        }
      }
    }

    targetCtx.restore();
  } else {
    // Full-bleed butterfly without bottom code scroll
    const fitScale = Math.min(targetW / REF_W, targetH / REF_ART);
    const ox = (targetW - REF_W * fitScale) / 2;
    const oy = (targetH - REF_ART * fitScale) / 2;
    targetCtx.drawImage(artCanvas!, ox, oy, REF_W * fitScale, REF_ART * fitScale);

    if (config.titleText.trim()) {
      const ta = smooth(2.2, 3.6, now);
      if (ta > 0.01) {
        targetCtx.save();
        targetCtx.globalAlpha = ta;
        targetCtx.textAlign = 'center';
        targetCtx.textBaseline = 'middle';
        const fSize = Math.round(Math.min(targetW, targetH) * 0.052);
        targetCtx.font = `600 ${fSize}px "Readex Pro", "IBM Plex Sans Arabic", sans-serif`;
        targetCtx.fillStyle = palette.accent;
        targetCtx.shadowColor = palette.secondary;
        targetCtx.shadowBlur = 16;
        targetCtx.fillText(config.titleText.trim(), targetW / 2, targetH * 0.11);
        targetCtx.restore();
      }
    }

    if (config.signature.trim()) {
      targetCtx.save();
      targetCtx.textAlign = 'center';
      targetCtx.textBaseline = 'middle';
      const sigSize = Math.max(13, Math.round(Math.min(targetW, targetH) * 0.032));
      targetCtx.font = `500 ${sigSize}px "JetBrains Mono", monospace`;
      targetCtx.fillStyle = 'rgba(235, 235, 240, 0.85)';
      targetCtx.fillText(config.signature.trim(), targetW / 2, targetH - Math.max(26, targetH * 0.045));
      targetCtx.restore();
    }
  }

  targetCtx.restore();
}
