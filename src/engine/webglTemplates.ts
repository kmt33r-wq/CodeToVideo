import type { AnimationConfig } from '../types/studio';
import {
  hexToRgbF,
  mixRgbF,
  mulRgbF,
  SceneCloudBuilder,
  type RgbF,
  type SceneBuildSpec,
} from './webglSceneEngine';

/**
 * Real 3D Parametric Particle Geometry Builders for all 14 non-morpho templates.
 * Each template generates 125,000–175,000 tiny 1–2px dots on mathematically
 * curved, cupped, ribbed, veined 3D surfaces with analytical normals and
 * part-by-part 0–7s swirl assembly delays.
 */

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/* ─────────────────────────── 3D TRANSFORM HELPERS ─────────────────────────── */

interface Mat3 {
  m00: number; m01: number; m02: number;
  m10: number; m11: number; m12: number;
  m20: number; m21: number; m22: number;
}

function rotX(a: number): Mat3 {
  const c = Math.cos(a), s = Math.sin(a);
  return { m00: 1, m01: 0, m02: 0, m10: 0, m11: c, m12: -s, m20: 0, m21: s, m22: c };
}

function rotY(a: number): Mat3 {
  const c = Math.cos(a), s = Math.sin(a);
  return { m00: c, m01: 0, m02: s, m10: 0, m11: 1, m12: 0, m20: -s, m21: 0, m22: c };
}

function rotZ(a: number): Mat3 {
  const c = Math.cos(a), s = Math.sin(a);
  return { m00: c, m01: -s, m02: 0, m10: s, m11: c, m12: 0, m20: 0, m21: 0, m22: 1 };
}

function mulMat3(a: Mat3, b: Mat3): Mat3 {
  return {
    m00: a.m00 * b.m00 + a.m01 * b.m10 + a.m02 * b.m20,
    m01: a.m00 * b.m01 + a.m01 * b.m11 + a.m02 * b.m21,
    m02: a.m00 * b.m02 + a.m01 * b.m12 + a.m02 * b.m22,
    m10: a.m10 * b.m00 + a.m11 * b.m10 + a.m12 * b.m20,
    m11: a.m10 * b.m01 + a.m11 * b.m11 + a.m12 * b.m21,
    m12: a.m10 * b.m02 + a.m11 * b.m12 + a.m12 * b.m22,
    m20: a.m20 * b.m00 + a.m21 * b.m10 + a.m22 * b.m20,
    m21: a.m20 * b.m01 + a.m21 * b.m11 + a.m22 * b.m21,
    m22: a.m20 * b.m02 + a.m21 * b.m12 + a.m22 * b.m22,
  };
}

function makeEuler(rx: number, ry: number, rz: number): Mat3 {
  // Rz * Ry * Rx
  return mulMat3(rotZ(rz), mulMat3(rotY(ry), rotX(rx)));
}

function rotV(m: Mat3, x: number, y: number, z: number): [number, number, number] {
  return [
    m.m00 * x + m.m01 * y + m.m02 * z,
    m.m10 * x + m.m11 * y + m.m12 * z,
    m.m20 * x + m.m21 * y + m.m22 * z,
  ];
}

/* ─────────────────────────── 3D WATERTIGHT MESH PRIMITIVES ─────────────────────────── */

/** Helper to construct a MeshVertex concisely */
function mv(
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
  col: RgbF,
  uShade: number,
  matKind: number,
  group: number,
  delay: number,
  seed: number,
  swirl: [number, number, number]
) {
  return {
    x, y, z,
    nx, ny, nz,
    r: col.r, g: col.g, b: col.b,
    uShade, matKind, group,
    delay, seed,
    sr: swirl[0], sa: swirl[1], sy: swirl[2],
  };
}

/** Smoothstep helper matching Python reference scripts */
function smoothstep(low: number, high: number, val: number): number {
  const t = clamp01((val - low) / (high - low));
  return t * t * (3 - 2 * t);
}

/** Curved 3D tubular stem, branch, chain, or filament tendril (watertight mesh for thick tubes, points for ultra-fine silk tendrils) */
function addTube3D(
  b: SceneCloudBuilder,
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  r0: number,
  r1: number,
  colA: RgbF,
  colB: RgbF,
  count: number,
  delayBase: number,
  matKind = 0,
  group = 0,
  size = 1.48
) {
  const rng = b.rng;
  // Hair-fine glowing tendrils look razor-sharp as continuous overlapping points
  if (r0 <= 0.0045 && matKind === 1) {
    const steps = Math.max(40, Math.min(180, Math.round(count * 0.45)));
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      const omt = 1 - t;
      const cx = omt * omt * p0[0] + 2 * omt * t * p1[0] + t * t * p2[0];
      const cy = omt * omt * p0[1] + 2 * omt * t * p1[1] + t * t * p2[1];
      const cz = omt * omt * p0[2] + 2 * omt * t * p1[2] + t * t * p2[2];
      const col = mixRgbF(colA, colB, t);
      b.push(cx, cy, cz, 0, 0.2, 1, col.r, col.g, col.b, 0.4 + 0.6 * t, matKind, group, delayBase + t * 0.65, size);
    }
    return;
  }

  const rows = Math.max(10, Math.min(24, Math.round(Math.sqrt(count * 0.28))));
  const cols = 11;
  const swirl = b.makePartSwirl();
  const seed = rng.rand();
  b.addQuadGrid(rows, cols, matKind === 2, (t, v) => {
    const omt = 1 - t;
    const cx = omt * omt * p0[0] + 2 * omt * t * p1[0] + t * t * p2[0];
    const cy = omt * omt * p0[1] + 2 * omt * t * p1[1] + t * t * p2[1];
    const cz = omt * omt * p0[2] + 2 * omt * t * p1[2] + t * t * p2[2];
    const rad = Math.max(0.0018, r0 + (r1 - r0) * t);
    const ang = v * Math.PI * 2;
    const nx = Math.cos(ang);
    const nz = Math.sin(ang);
    const col = mixRgbF(colA, colB, t);
    return mv(
      cx + nx * rad, cy, cz + nz * rad,
      nx, 0.14, nz,
      col, 0.36 + 0.64 * t, matKind, group,
      delayBase + t * 0.65, seed, swirl
    );
  });
}

/** Arched watertight 3D botanical leaf with exact serrated teeth & feather-branching veins */
function addLeaf3D(
  b: SceneCloudBuilder,
  ox: number,
  oy: number,
  oz: number,
  len: number,
  wid: number,
  rx: number,
  ry: number,
  rz: number,
  colBase: RgbF,
  colTip: RgbF,
  _count: number,
  delayBase: number,
  serrated = false,
  group = 0
) {
  const m = makeEuler(rx, ry, rz);
  const swirl = b.makePartSwirl();
  const seed = b.rng.rand();
  const rows = serrated ? 22 : 16;
  const cols = 13;
  b.addQuadGrid(rows, cols, false, (u, v) => {
    const s = v * 2 - 1;
    const teeth = serrated ? 1 - 0.13 * ((11 * u) % 1) * smoothstep(0.08, 0.20, u) : 1;
    const profile = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.75)), 0.85) * teeth;
    const lx = u * len;
    const ly = s * wid * profile * 0.5;
    const lz = Math.sin(u * Math.PI) * len * 0.13 - u * u * len * 0.08 + Math.abs(s) * wid * 0.18;
    const midVein = Math.exp(-Math.pow(s / 0.08, 2));
    const branching = Math.sin(Math.PI * (6.5 * u - 1.85 * Math.abs(s)));
    const latVein = 0.48 * Math.exp(-Math.pow(branching / 0.20, 2));
    const veinAmt = clamp01(midVein + latVein);
    const isRim = Math.abs(s) > 0.90 || u > 0.95;
    const [wx, wy, wz] = rotV(m, lx, ly, lz + veinAmt * 0.005);
    const [nx, ny, nz] = rotV(m, -Math.cos(u * Math.PI) * 0.24, -s * 0.36, 1.0);
    const halfLit = 0.5 + 0.32 * Math.sign(s);
    const lit = clamp01(0.42 + 0.30 * halfLit + 0.28 * veinAmt);
    let col = mixRgbF(mulRgbF(colBase, 0.58), colTip, lit * (0.45 + 0.55 * u));
    if (veinAmt > 0.42 && u > 0.05 && u < 0.95) col = mixRgbF(col, { r: 0.78, g: 0.92, b: 0.56 }, 0.42 * veinAmt);
    if (isRim) col = mixRgbF(colTip, { r: 1.0, g: 0.88, b: 0.72 }, 0.30);
    return mv(
      ox + wx, oy + wy, oz + wz,
      nx, ny, nz, col,
      0.28 + 0.72 * u, isRim ? 5 : 0, group,
      delayBase + u * 0.55, seed, swirl
    );
  });
}

/** Green watertight receptacle knob + 5 recurved tapered sepals beneath roses & buds */
function addCalyx3D(
  b: SceneCloudBuilder,
  cx: number,
  cy: number,
  cz: number,
  size: number,
  headM: Mat3,
  leafDark: RgbF,
  leafLight: RgbF,
  delayBase: number,
  rise = 0.55,
  group = 0
) {
  const rng = b.rng;
  const swirl = b.makePartSwirl();
  const seed = rng.rand();
  // Watertight sphere receptacle knob
  b.addQuadGrid(10, 14, false, (u, v) => {
    const phi = u * Math.PI;
    const th = v * Math.PI * 2;
    const lx = 0.13 * size * Math.sin(phi) * Math.cos(th);
    const ly = 0.13 * size * Math.sin(phi) * Math.sin(th);
    const lz = (0.16 * Math.cos(phi) - 0.06) * size;
    const [wx, wy, wz] = rotV(headM, lx, ly, lz);
    const [nx, ny, nz] = rotV(headM, Math.sin(phi) * Math.cos(th), Math.sin(phi) * Math.sin(th), Math.cos(phi));
    const col = mixRgbF(leafDark, leafLight, clamp01(0.25 + 0.65 * (0.5 + 0.5 * nz)));
    return mv(cx + wx, cy + wy, cz + wz, nx, ny, nz, col, 0.58, 0, group, delayBase, seed, swirl);
  });
  // 5 watertight recurved tapered sepals
  for (let k = 0; k < 5; k++) {
    const angle = (k / 5) * Math.PI * 2 + rng.normal(0, 0.12);
    const bend = 0.85 + rng.rand() * 0.35;
    const sSwirl = b.makePartSwirl();
    const sSeed = rng.rand();
    const ca = Math.cos(angle), sa = Math.sin(angle);
    b.addQuadGrid(12, 7, false, (t, vv) => {
      const v = vv * 2 - 1;
      const out = (0.10 + 0.50 * bend * Math.pow(t, 1.1)) * size;
      const height = (rise * (1.15 * t - 1.10 * bend * Math.pow(t, 2.4)) - 0.04) * size;
      const wide = v * 0.098 * size * Math.pow(Math.sin(Math.PI * (0.06 + 0.92 * t)), 0.8);
      const [wx, wy, wz] = rotV(headM, out * ca - wide * sa, out * sa + wide * ca, height + 0.35 * Math.abs(wide));
      const [nx, ny, nz] = rotV(headM, ca * 0.4, sa * 0.4, 0.85);
      const isEdge = Math.abs(v) > 0.82;
      const col = isEdge ? mixRgbF(leafLight, { r: 1, g: 0.82, b: 0.68 }, 0.24) : mixRgbF(leafDark, leafLight, 0.22 + 0.62 * t);
      return mv(cx + wx, cy + wy, cz + wz, nx, ny, nz, col, 0.42 + 0.58 * t, isEdge ? 5 : 0, group, delayBase + t * 0.35, sSeed, sSwirl);
    });
  }
}

/** Cupped curved watertight 3D petal with natural AO base, subtle veins & sunlit curled rim */
function addCuppedPetal3D(
  b: SceneCloudBuilder,
  ox: number,
  oy: number,
  oz: number,
  m: Mat3,
  len: number,
  wid: number,
  cupDepth: number,
  curlOut: number,
  colBase: RgbF,
  colMid: RgbF,
  colRim: RgbF,
  count: number,
  delayBase: number,
  notch = false,
  group = 0,
  _size = 1.42
) {
  const swirl = b.makePartSwirl();
  const seed = b.rng.rand();
  const rows = count > 1400 ? 18 : count > 500 ? 14 : 11;
  const cols = count > 1400 ? 15 : count > 500 ? 11 : 7;
  b.addQuadGrid(rows, cols, false, (u, vv) => {
    const s = vv * 2 - 1;
    const prof = Math.sin(Math.pow(u, 0.72) * Math.PI);
    let lenMod = 1.0;
    if (notch && u > 0.76) {
      const centerDip = Math.exp(-s * s * 18.0) * 0.22;
      lenMod -= centerDip * ((u - 0.76) / 0.24);
    }
    const lx = s * wid * 0.5 * prof;
    const ly = u * len * lenMod;
    const veinAmt = Math.exp(-Math.pow(Math.sin(s * Math.PI * 3.5) / 0.22, 2)) * smoothstep(0.08, 0.22, u) * smoothstep(0.96, 0.75, u);
    const lz = cupDepth * (1 - s * s * 0.8) * Math.sin(u * Math.PI * 0.88) + curlOut * Math.pow(u, 2.6) + veinAmt * 0.005 * len;
    const [wx, wy, wz] = rotV(m, lx, ly, lz);
    const [nx, ny, nz] = rotV(m, s * 0.42, -curlOut * 1.4 * u, 1.0);
    const isRim = Math.abs(s) > 0.92 || u > 0.95;
    let col = u < 0.42 ? mixRgbF(mulRgbF(colBase, 0.62), colMid, u / 0.42) : mixRgbF(colMid, colRim, (u - 0.42) / 0.58);
    if (veinAmt > 0.25) col = mixRgbF(col, mixRgbF(colMid, colRim, 0.65), 0.34 * veinAmt);
    if (isRim) col = mixRgbF(colRim, { r: 1.0, g: 0.97, b: 0.93 }, 0.32);
    return mv(
      ox + wx, oy + wy, oz + wz,
      nx, ny, nz, col,
      clamp01(0.20 + u * 0.80), isRim ? 5 : 0, group,
      delayBase + u * 0.55, seed, swirl
    );
  });
}

/** Exact starlit_roses.py rose profile (cumulative polar lean & curl curve) */
function sampleRoseProfile(u: number, layer: number, opened: number): [number, number] {
  const steps = 16;
  const maxS = Math.max(1, Math.round(u * steps));
  const lean = (-9 * (1 - layer) + opened * (5 + 64 * Math.pow(layer, 1.25))) * (Math.PI / 180);
  const curl = opened * (20 + 72 * Math.pow(layer, 1.3)) * (Math.PI / 180);
  const stepLen = (0.60 + 0.42 * layer) / steps;
  let r = 0.14 * layer * (0.5 + 0.5 * opened);
  let h = 0.05 * (1 - layer);
  for (let i = 1; i <= maxS; i++) {
    const t = i / steps;
    const ang = (80 * Math.PI / 180) * (1 - smoothstep(0, 0.40, t)) + lean * smoothstep(0.08, 0.55, t) + curl * smoothstep(0.66, 1.0, t);
    r += stepLen * Math.sin(ang);
    h += stepLen * Math.cos(ang);
  }
  r *= 0.42 + 0.58 * smoothstep(0.0, 0.24, layer);
  return [r, h];
}

/** 3D Sculptural Layered Watertight Rose & Rosebud matching starlit_roses.py */
function addRose3D(
  b: SceneCloudBuilder,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  primary: RgbF,
  secondary: RgbF,
  accent: RgbF,
  _petalCount: number,
  dotsPerPetal: number,
  delayBase: number,
  options?: { tiltX?: number; tiltY?: number; dim?: number; tendrils?: number; group?: number; warmCore?: boolean; opened?: number; bud?: boolean; calyx?: boolean; leafCol?: RgbF }
) {
  const rng = b.rng;
  const dim = options?.dim ?? 1;
  const group = options?.group ?? 0;
  const bud = options?.bud ?? false;
  const opened = options?.opened ?? (bud ? 0.50 : 0.94);
  const headM = makeEuler(options?.tiltX ?? 0, options?.tiltY ?? 0, 0);

  const deepBase = mulRgbF(primary, 0.26 * dim);
  const midCol = mulRgbF(mixRgbF(primary, secondary, 0.50), dim);
  const paleCol = mulRgbF(mixRgbF(secondary, accent, 0.78), Math.min(1.26, dim * 1.12));
  const warmHeart = mulRgbF(mixRgbF(accent, { r: 1, g: 0.62, b: 0.40 }, 0.56), dim);

  const layers: Array<[number, number]> = bud
    ? [[0.0, 2], [0.16, 3], [0.34, 3], [0.52, 4]]
    : [[0.0, 2], [0.15, 3], [0.32, 3], [0.52, 4], [0.76, 4], [1.0, 5]];

  const rows = dotsPerPetal > 600 ? 18 : 12;
  const cols = dotsPerPetal > 600 ? 16 : 11;

  layers.forEach(([layer, count], level) => {
    for (let p = 0; p < count; p++) {
      const w0 = rng.rand() * Math.PI * 2;
      const w1 = rng.rand() * Math.PI * 2;
      const around = (Math.PI * 2 * (p + 0.5 * (level % 2))) / count + rng.normal(0, 0.16 * (0.4 + 0.6 * layer)) + 0.8 * level - 1.5 * (1 - opened);
      const own = radius * (0.94 + rng.rand() * 0.12);
      const halfSpan = ((118 - 66 * Math.pow(layer, 0.8)) * Math.PI) / 180;
      const foldAO = 0.62 + 0.38 * layer;
      const pSwirl = b.makePartSwirl();
      const pSeed = rng.rand();

      b.addQuadGrid(rows, cols, false, (uu, vv) => {
        const u = 0.10 * (1 - layer) + (1 - 0.10 * (1 - layer)) * uu;
        const v = vv * 2 - 1;
        const ripple = Math.sin(4.4 * v + w0) + 0.6 * Math.sin(9.5 * v + w1);
        const tip = 1 - (0.10 + 0.20 * layer) * Math.pow(Math.abs(v), 3) - 0.11 * layer * (1 - Math.exp(-Math.pow(v / 0.30, 2)));
        const along = clamp01(u * tip);
        const [profR, profH] = sampleRoseProfile(along, layer, opened);
        const angle = around + halfSpan * (0.52 + 0.48 * smoothstep(0, 0.6, u)) * v;
        const ruffle = 0.030 * (0.4 + layer) * ripple * Math.pow(u, 4);
        const spiral = 1 + 0.17 * v * (1 - 0.45 * layer) + 0.10 * layer * Math.pow(v, 4) * u * u;
        const rr = own * (profR * spiral + ruffle);
        const hh = own * (profH + 0.8 * ruffle - 0.15 * opened * layer * Math.pow(Math.abs(v), 3) * Math.pow(u, 3));
        const lx = rr * Math.cos(angle);
        const ly = rr * Math.sin(angle);
        const [wx, wy, wz] = rotV(headM, lx, ly, hh);
        const [nx, ny, nz] = rotV(headM, Math.cos(angle) * (0.4 + 0.4 * u), Math.sin(angle) * (0.4 + 0.4 * u), 0.72 - 0.35 * layer * u);

        const edgeAmt = Math.max(smoothstep(0.90, 0.985, u), smoothstep(0.90, 0.985, Math.abs(v)) * smoothstep(0.42, 0.78, u));
        const vein = Math.exp(-Math.pow(Math.sin(Math.PI * (3.5 * v + 0.4 * Math.sin(3 * u) * v)) / 0.18, 2));
        const heart = (options?.warmCore === false ? 0 : (0.58 * Math.pow(1 - layer, 1.7) + 0.14) * smoothstep(1.0, 0.35, u));
        const shade = clamp01((0.24 + 0.58 * u + 0.22 * (0.5 + 0.5 * (wx / radius))) * foldAO);
        let col = mixRgbF(deepBase, midCol, smoothstep(0.06, 0.48, shade));
        col = mixRgbF(col, paleCol, smoothstep(0.52, 0.95, shade + 0.12 * (u - 0.52)));
        col = mulRgbF(col, 1 - 0.10 * vein * smoothstep(0.25, 0.6, u) * smoothstep(1.0, 0.8, u));
        if (heart > 0.01) col = mixRgbF(col, warmHeart, clamp01(heart));
        if (edgeAmt > 0.1) col = mixRgbF(col, { r: 1, g: 0.94, b: 0.88 }, 0.56 * edgeAmt * dim);

        return mv(
          cx + wx, cy + wy, cz + wz,
          nx, ny, nz, col,
          clamp01(0.10 + 0.90 * Math.pow(u, 1.15) * foldAO),
          edgeAmt > 0.52 ? 5 : heart > 0.42 ? 4 : 0,
          group,
          delayBase + layer * 0.9 + u * 0.3,
          pSeed, pSwirl
        );
      });
    }
  });

  if (options?.calyx !== false && options?.leafCol) {
    addCalyx3D(b, cx, cy, cz, radius * (bud ? 1.15 : 0.86), headM, mulRgbF(options.leafCol, 0.42), mulRgbF(options.leafCol, 1.18), delayBase + 0.2, bud ? 0.72 : 0.44, group);
  }

  const tendrilCount = options?.tendrils ?? 0;
  for (let i = 0; i < tendrilCount; i++) {
    const startA = (i / tendrilCount) * Math.PI * 2 + rng.rand() * 0.4;
    const sr = radius * (0.58 + rng.rand() * 0.34);
    const dir = rng.rand() > 0.5 ? 1 : -1;
    const reach = radius * (0.42 + rng.rand() * 0.48);
    const p0: [number, number, number] = [cx + Math.cos(startA) * sr, cy + Math.sin(startA) * sr, cz + (rng.rand() - 0.5) * radius * 0.16];
    const p1: [number, number, number] = [cx + Math.cos(startA + dir * 0.65) * (sr + reach * 0.58), cy + Math.sin(startA + dir * 0.65) * (sr + reach * 0.58), cz + radius * 0.14];
    const p2: [number, number, number] = [cx + Math.cos(startA + dir * 1.55) * (sr + reach * 0.38), cy + Math.sin(startA + dir * 1.55) * (sr + reach * 0.38), cz - radius * 0.10];
    addTube3D(b, p0, p1, p2, radius * 0.004, radius * 0.002, paleCol, mixRgbF(secondary, accent, 0.78), 160, delayBase + 1.2 + rng.rand() * 0.6, 1, group, 1.22);
  }
}

/** 3D Lush 6-Layer Watertight Ruffled Peony matching peony_bouquet.py exact color tones */
function addPeony3D(
  b: SceneCloudBuilder,
  cx: number,
  cy: number,
  cz: number,
  size: number,
  tiltX: number,
  tiltY: number,
  spinZ: number,
  primary: RgbF,
  secondary: RgbF,
  accent: RgbF,
  delayBase: number,
  dim = 1
) {
  const rng = b.rng;
  const headM = makeEuler(tiltX, tiltY, spinZ);
  // Exact peony_bouquet.py velvety crimson crevice -> rose body -> bright pearly blush rim
  const deepCol = mulRgbF(mixRgbF(primary, { r: 0.34, g: 0.05, b: 0.11 }, 0.62), dim);
  const bodyCol = mulRgbF(mixRgbF(primary, { r: 0.94, g: 0.34, b: 0.40 }, 0.50), dim);
  const paleCol = mulRgbF(mixRgbF(secondary, { r: 1.0, g: 0.66, b: 0.64 }, 0.58), Math.min(1.22, dim * 1.08));
  const rimCol = mulRgbF(mixRgbF(accent, { r: 1.0, g: 0.92, b: 0.88 }, 0.72), dim);
  const warmCol = mulRgbF({ r: 0.96, g: 0.50, b: 0.30 }, dim);
  const layers: Array<[number, number]> = [[0.0, 3], [0.20, 4], [0.42, 5], [0.63, 6], [0.83, 6], [1.0, 6]];

  layers.forEach(([layer, count], level) => {
    const inner = 1 - layer;
    for (let p = 0; p < count; p++) {
      const w0 = rng.rand() * Math.PI * 2;
      const w1 = rng.rand() * Math.PI * 2;
      const w2 = rng.rand() * Math.PI * 2;
      const w3 = rng.rand() * Math.PI * 2;
      const w4 = rng.rand() * Math.PI * 2;
      const around = (Math.PI * 2 * (p + 0.5 * (level % 2))) / count + rng.normal(0, 0.12) + 0.7 * level;
      const top = (12 + 84 * Math.pow(layer, 1.25) + (7 + 7 * layer) * Math.sin(w0)) * (Math.PI / 180);
      const bottom = Math.min(160, (top * 180 / Math.PI) + 62 + 40 * layer) * (Math.PI / 180);
      const half = ((64 * inner + 48 * layer) * Math.PI) / 180;
      const baseR = (0.20 + 0.68 * layer) * size * (0.95 + rng.rand() * 0.10);
      const pSwirl = b.makePartSwirl();
      const pSeed = rng.rand();

      b.addQuadGrid(14, 15, false, (uu, vv) => {
        const u = 0.24 * (1 - layer) + (1 - 0.24 * (1 - layer)) * uu;
        const v = vv * 2 - 1;
        const ripple = Math.sin(5.2 * v + w1) + 0.65 * Math.sin(11.5 * v + w2) + 0.35 * Math.sin(21 * v + w3);
        const tip = top + (0.16 + 0.34 * layer) * Math.pow(Math.abs(v), 3.2) + 0.085 * (0.6 + 0.6 * layer) * ripple;
        const polar = bottom + (tip - bottom) * u;
        const angle = around + half * (0.62 + 0.38 * smoothstep(0, 0.7, u)) * v + 0.10 * Math.sin(3 * u + w4);
        const flare = 1 + 0.07 * v + 0.24 * layer * layer * Math.pow(u, 5) + (0.018 + 0.035 * layer) * ripple * Math.pow(u, 4);
        const reach = baseR * flare;
        const ring = reach * Math.sin(polar);
        const lx = ring * Math.cos(angle);
        const ly = ring * Math.sin(angle);
        const lz = 0.92 * reach * Math.cos(polar);
        const [wx, wy, wz] = rotV(headM, lx, ly, lz);
        const [nx, ny, nz] = rotV(headM, Math.cos(angle) * Math.sin(polar), Math.sin(angle) * Math.sin(polar), Math.cos(polar));

        const warm = 0.50 * Math.pow(1 - layer, 2) * smoothstep(1.0, 0.45, u);
        const vein = Math.exp(-Math.pow(Math.sin(Math.PI * (4.5 * v + 0.5 * Math.sin(3 * u + w1))) / 0.22, 2)) * 0.12;
        const edgeAmt = Math.max(smoothstep(0.90, 0.985, u), smoothstep(0.89, 0.985, Math.abs(v)) * smoothstep(0.5, 0.8, u));
        let col = mixRgbF(deepCol, bodyCol, smoothstep(0, 0.62, u));
        col = mixRgbF(col, paleCol, 0.68 * smoothstep(0.56, 1.0, u));
        col = mixRgbF(col, rimCol, vein * smoothstep(0.25, 0.75, u));
        if (warm > 0.01) col = mixRgbF(col, warmCol, warm);
        if (edgeAmt > 0.1) col = mixRgbF(col, rimCol, 0.68 * edgeAmt);

        return mv(
          cx + wx, cy + wy, cz + wz,
          nx, ny, nz, col,
          clamp01(0.08 + 0.92 * (0.34 + 0.66 * layer) * Math.pow(u, 1.18)),
          edgeAmt > 0.48 ? 5 : 0, 0,
          delayBase + layer * 0.85 + u * 0.3,
          pSeed, pSwirl
        );
      });
    }
  });
}

/** 3D Realistic Cupped Hollow Watertight Tulip (6 plump overlapping upright petals) */
function addTulip3D(
  b: SceneCloudBuilder,
  cx: number,
  cy: number,
  cz: number,
  scale: number,
  tiltZ: number,
  primary: RgbF,
  secondary: RgbF,
  accent: RgbF,
  delayBase: number,
  dotsPerPetal = 920
) {
  const baseDark = mulRgbF(primary, 0.44);
  const rimCol = mixRgbF(secondary, accent, 0.62);
  const headM = makeEuler(0.40, 0, tiltZ);
  const cSwirl = b.makePartSwirl();
  const cSeed = b.rng.rand();

  // Watertight velvety burgundy hollow cup + warm gold stamen core deep inside
  b.addQuadGrid(10, 14, false, (t, v) => {
    const a = v * Math.PI * 2;
    const r = 0.056 * scale * (0.04 + 0.96 * t);
    const [wx, wy, wz] = rotV(headM, Math.sin(a) * r, (0.05 + t * 0.16) * scale, Math.cos(a) * r);
    const col = t > 0.34 ? { r: 0.30, g: 0.04, b: 0.08 } : { r: 0.96, g: 0.78, b: 0.38 };
    return mv(cx + wx, cy + wy, cz + wz, Math.sin(a), 0.32, Math.cos(a), col, 0.42, t > 0.34 ? 0 : 4, 0, delayBase + 0.2, cSeed, cSwirl);
  });

  for (let ring = 0; ring < 2; ring++) {
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + ring * (Math.PI / 3);
      const rOff = (ring === 0 ? 0.044 : 0.062) * scale;
      const pm = mulMat3(headM, mulMat3(rotY(a), rotX(ring === 0 ? -0.05 : -0.10)));
      const [ox, oy, oz] = rotV(headM, Math.sin(a) * rOff, -0.02 * scale, Math.cos(a) * rOff);
      addCuppedPetal3D(
        b, cx + ox, cy + oy, cz + oz, pm,
        (ring === 0 ? 0.23 : 0.25) * scale,
        (ring === 0 ? 0.15 : 0.168) * scale,
        0.058 * scale,
        -0.046 * scale,
        baseDark,
        ring === 0 ? mixRgbF(primary, secondary, 0.72) : mixRgbF(primary, secondary, 0.38),
        rimCol,
        dotsPerPetal, delayBase + ring * 0.2 + k * 0.06, false, 0, 1.46
      );
    }
  }
}

/** 3D Watertight Sunflower with fiery orange-gold pointed ray petals, textured Fibonacci seed dome & back calyx */
function addSunflower3D(
  b: SceneCloudBuilder,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  yaw: number,
  pitch: number,
  primary: RgbF,
  secondary: RgbF,
  accent: RgbF,
  delayBase: number,
  dim = 1,
  showBackCalyx = false
) {
  const rng = b.rng;
  const m = makeEuler(pitch, yaw, 0);
  const pBase = mulRgbF(mixRgbF(primary, { r: 0.74, g: 0.28, b: 0.02 }, 0.54), dim);
  const pMid = mulRgbF(mixRgbF(secondary, { r: 1.0, g: 0.72, b: 0.08 }, 0.50), dim);
  const pTip = mulRgbF(mixRgbF(secondary, accent, 0.74), dim);

  for (const ring of [
    { count: 22, off: 0, zOff: -0.020 * radius, len: 1.06, wid: 0.23, tilt: -0.10, dots: 300 },
    { count: 20, off: Math.PI / 20, zOff: 0.008 * radius, len: 0.96, wid: 0.21, tilt: 0.06, dots: 270 },
  ]) {
    for (let k = 0; k < ring.count; k++) {
      const theta = (k / ring.count) * Math.PI * 2 + ring.off;
      const pm = mulMat3(m, mulMat3(rotZ(theta), rotX(ring.tilt)));
      const dirX = -Math.sin(theta);
      const dirY = Math.cos(theta);
      const [ox, oy, oz] = rotV(m, dirX * radius * 0.30, dirY * radius * 0.30, ring.zOff);
      addCuppedPetal3D(
        b, cx + ox, cy + oy, cz + oz, pm,
        radius * 0.72 * ring.len, radius * ring.wid,
        radius * 0.048, -radius * 0.095,
        pBase, pMid, pTip, ring.dots, delayBase + 0.25 + rng.rand() * 0.35, false, 0, 1.40
      );
    }
  }

  // Watertight espresso-brown convex seed disk with woven spiral seed texture & golden outer floret ring
  const diskR = radius * 0.42;
  const dSwirl = b.makePartSwirl();
  const dSeed = rng.rand();
  b.addQuadGrid(14, 24, false, (t, v) => {
    const r = t * diskR;
    const a = v * Math.PI * 2;
    const lx = Math.cos(a) * r;
    const ly = Math.sin(a) * r;
    const spiralSeed = 0.5 + 0.5 * Math.sin(a * 21 + t * 28) * Math.sin(a * 13 - t * 24);
    const lz = Math.sqrt(Math.max(0, 1 - t * t)) * diskR * 0.38 + spiralSeed * 0.014 * radius;
    const [wx, wy, wz] = rotV(m, lx, ly, lz);
    const [nx, ny, nz] = rotV(m, lx / diskR, ly / diskR, 0.92);
    const isOuter = t > 0.74;
    const col = isOuter
      ? mulRgbF(mixRgbF({ r: 0.76, g: 0.38, b: 0.06 }, accent, 0.42 * (0.6 + 0.4 * spiralSeed)), dim)
      : mulRgbF(mixRgbF({ r: 0.14, g: 0.06, b: 0.02 }, { r: 0.36, g: 0.18, b: 0.04 }, (1 - t * 0.75) * (0.45 + 0.55 * spiralSeed)), dim);
    return mv(cx + wx, cy + wy, cz + wz, nx, ny, nz, col, 0.36 + 0.64 * (1 - t * 0.35), isOuter ? 1 : 0, 0, delayBase + t * 0.42, dSeed, dSwirl);
  });

  if (showBackCalyx) {
    addCalyx3D(b, cx, cy, cz - 0.04 * radius, radius * 1.15, m, { r: 0.16, g: 0.28, b: 0.10 }, { r: 0.36, g: 0.54, b: 0.20 }, delayBase + 0.15, 0.35, 0);
  }
}

/** 3D Watertight Daisy with two grooved notched white petal rings & golden-amber dome */
function addDaisy3D(
  b: SceneCloudBuilder,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  yaw: number,
  pitch: number,
  petalCol: RgbF,
  goldCol: RgbF,
  delayBase: number,
  dim = 1
) {
  const rng = b.rng;
  const m = makeEuler(pitch, yaw, 0);
  const baseShade = mulRgbF({ r: 0.64, g: 0.64, b: 0.68 }, dim);
  const midWhite = mulRgbF(mixRgbF(petalCol, { r: 0.94, g: 0.94, b: 0.96 }, 0.62), dim);
  const tipHi = mulRgbF(mixRgbF(petalCol, { r: 1, g: 1, b: 1 }, 0.88), dim);

  for (const ring of [
    { n: 18, off: 0, z: -0.015 * radius, tilt: -0.08, dots: 260 },
    { n: 16, off: Math.PI / 16, z: 0.010 * radius, tilt: 0.07, dots: 240 },
  ]) {
    for (let k = 0; k < ring.n; k++) {
      const theta = (k / ring.n) * Math.PI * 2 + ring.off + rng.normal(0, 0.03);
      const pm = mulMat3(m, mulMat3(rotZ(theta), rotX(ring.tilt)));
      const dirX = -Math.sin(theta);
      const dirY = Math.cos(theta);
      const [ox, oy, oz] = rotV(m, dirX * radius * 0.24, dirY * radius * 0.24, ring.z);
      addCuppedPetal3D(b, cx + ox, cy + oy, cz + oz, pm, radius * 0.78, radius * 0.23, radius * 0.042, -radius * 0.068, baseShade, midWhite, tipHi, ring.dots, delayBase + 0.28 + rng.rand() * 0.32, true, 0, 1.38);
    }
  }

  const cr = radius * 0.31;
  const dSwirl = b.makePartSwirl();
  const dSeed = rng.rand();
  b.addQuadGrid(12, 20, false, (t, v) => {
    const a = v * Math.PI * 2;
    const lx = Math.cos(a) * cr * t;
    const ly = Math.sin(a) * cr * t;
    const bumps = (0.5 + 0.5 * Math.sin(a * 17 + t * 22)) * 0.016 * radius;
    const lz = Math.sqrt(Math.max(0, 1 - t * t)) * cr * 0.44 + bumps;
    const [wx, wy, wz] = rotV(m, lx, ly, lz);
    const [nx, ny, nz] = rotV(m, lx / cr, ly / cr, 0.9);
    const outerRing = t > 0.72;
    const col = outerRing
      ? mulRgbF({ r: 0.78, g: 0.46, b: 0.10 }, dim)
      : mixRgbF({ r: 1.0, g: 0.88, b: 0.30 }, mulRgbF(goldCol, 0.82), t);
    return mv(cx + wx, cy + wy, cz + wz, nx, ny, nz, col, 0.46 + 0.54 * (1 - t * 0.4), t < 0.48 ? 4 : 0, 0, delayBase + t * 0.36, dSeed, dSwirl);
  });
}

/** 3D Watertight Stargazer Lily: 6 recurved crimson-pink petals with pearl-white ruffled rim, lime throat & rust anthers */
function addStargazerLily3D(
  b: SceneCloudBuilder,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  tiltX: number,
  tiltY: number,
  primary: RgbF,
  secondary: RgbF,
  accent: RgbF,
  delayBase: number
) {
  const rng = b.rng;
  const m = makeEuler(tiltX, tiltY, 0);
  const rimCol = mixRgbF(accent, { r: 1.0, g: 0.98, b: 0.99 }, 0.78);
  const throatCol = { r: 0.90, g: 0.96, b: 0.72 };
  const speckleCol = { r: 0.42, g: 0.05, b: 0.18 };
  const antherCol = { r: 0.82, g: 0.34, b: 0.09 };

  for (let k = 0; k < 6; k++) {
    const theta = (k / 6) * Math.PI * 2 + (k % 2 === 0 ? 0.04 : -0.04);
    const pm = mulMat3(m, mulMat3(rotZ(theta), rotX(k % 2 === 0 ? 0.16 : 0.26)));
    const pSwirl = b.makePartSwirl();
    const pSeed = rng.rand();
    b.addQuadGrid(22, 16, false, (u, vv) => {
      const s = vv * 2 - 1;
      const prof = Math.sin(Math.pow(u, 0.68) * Math.PI) * (k % 2 === 0 ? 0.38 : 0.44);
      const lx = s * radius * prof;
      const ly = u * radius;
      const veinAmt = Math.exp(-Math.pow(Math.sin(s * Math.PI * 4.0) / 0.20, 2)) * smoothstep(0.10, 0.24, u) * smoothstep(0.95, 0.78, u);
      const lz = Math.sin(u * Math.PI * 0.72) * radius * 0.24 - Math.pow(u, 2.2) * radius * 0.34 + veinAmt * 0.006 * radius;
      const [wx, wy, wz] = rotV(pm, lx, ly, lz);
      const [nx, ny, nz] = rotV(pm, s * 0.4, -0.35 + u * 0.8, 1.0);
      const isRim = Math.abs(s) > 0.88 || u > 0.935;
      const isThroat = u < 0.16;
      let col = isThroat ? mixRgbF(throatCol, primary, u / 0.16) : mixRgbF(primary, secondary, (u - 0.16) / 0.72);
      if (veinAmt > 0.2 && !isRim) col = mixRgbF(col, rimCol, 0.40 * veinAmt);
      if (isRim) col = rimCol;
      return mv(cx + wx, cy + wy, cz + wz, nx, ny, nz, col, 0.30 + 0.70 * u, isRim ? 5 : 0, 0, delayBase + u * 0.8, pSeed, pSwirl);
    });
    // Authentic crisp burgundy speckles sitting just above the petal surface
    for (let sp = 0; sp < 48; sp++) {
      const u = 0.20 + rng.rand() * 0.48;
      const s = (rng.rand() - 0.5) * 0.82;
      const prof = Math.sin(Math.pow(u, 0.68) * Math.PI) * (k % 2 === 0 ? 0.38 : 0.44);
      const lz = Math.sin(u * Math.PI * 0.72) * radius * 0.24 - Math.pow(u, 2.2) * radius * 0.34 + 0.012 * radius;
      const [wx, wy, wz] = rotV(pm, s * radius * prof, u * radius, lz);
      b.push(cx + wx, cy + wy, cz + wz, 0, 0, 1, speckleCol.r, speckleCol.g, speckleCol.b, 0.95, 0, 0, delayBase + u * 0.85, 2.1);
    }
  }

  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.35;
    const [p1x, p1y, p1z] = rotV(m, Math.cos(a) * radius * 0.26, Math.sin(a) * radius * 0.26, radius * 0.28);
    const [p2x, p2y, p2z] = rotV(m, Math.cos(a) * radius * 0.46, Math.sin(a) * radius * 0.46, radius * 0.36);
    addTube3D(b, [cx, cy, cz], [cx + p1x, cy + p1y, cz + p1z], [cx + p2x, cy + p2y, cz + p2z], radius * 0.012, radius * 0.008, throatCol, mixRgbF(secondary, { r: 1, g: 0.96, b: 0.98 }, 0.65), 140, delayBase + 0.75, 1, 0, 1.38);
    const aSwirl = b.makePartSwirl();
    const aSeed = rng.rand();
    b.addQuadGrid(6, 10, false, (u, v) => {
      const phi = u * Math.PI;
      const th = v * Math.PI * 2;
      const rx = 0.036 * radius * Math.sin(phi) * Math.cos(th);
      const ry = 0.018 * radius * Math.sin(phi) * Math.sin(th);
      const rz = 0.016 * radius * Math.cos(phi);
      return mv(cx + p2x + rx, cy + p2y + ry, cz + p2z + rz, Math.cos(th), Math.sin(th), Math.cos(phi), antherCol, 0.95, 4, 0, delayBase + 0.95, aSeed, aSwirl);
    });
  }
}

/** 3D Watertight 5-petal notched Sakura blossom matching moonlit_sakura.py */
function addSakura3D(
  b: SceneCloudBuilder,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  spinZ: number,
  primary: RgbF,
  secondary: RgbF,
  delayBase: number,
  _dotsPerPetal = 420
) {
  const rng = b.rng;
  const deepCore = mulRgbF(primary, 0.56);
  const bodyCol = mixRgbF(primary, secondary, 0.60);
  const tipCol = mixRgbF(secondary, { r: 1, g: 0.92, b: 0.90 }, 0.68);
  const veinCol = mulRgbF(primary, 0.65);

  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + spinZ + rng.normal(0, 0.04);
    const pm = mulMat3(rotZ(a), rotX(-0.14));
    const w0 = rng.rand() * Math.PI * 2;
    const w1 = rng.rand() * Math.PI * 2;
    const w2 = rng.rand() * Math.PI * 2;
    const pSwirl = b.makePartSwirl();
    const pSeed = rng.rand();
    b.addQuadGrid(14, 13, false, (uu, vv) => {
      const u = 0.03 + 0.97 * uu;
      const v = vv * 2 - 1;
      const width = 0.75 * Math.pow(u, 0.80) * (1.0 - 0.48 * Math.pow(u, 3.8));
      const notch = 0.15 * Math.exp(-Math.pow(v / 0.24, 2)) * Math.pow(u, 7);
      const along = u * (1.0 - (0.12 * v * v + 0.22 * Math.pow(v, 4)) * u * u) - notch + 0.014 * Math.sin(8 * v + w0) * Math.pow(u, 8);
      const across = v * width * (1.0 + 0.025 * Math.sin(13 * u + w1));
      const height = 0.30 * Math.pow(u, 1.7) + 0.09 * v * v * u + 0.045 * v * u + 0.035 * Math.sin(5.5 * v + w2) * u * u - 0.07 * smoothstep(0.75, 1.0, u);
      const [wx, wy, wz] = rotV(pm, across * radius, along * radius, height * radius);
      const [nx, ny, nz] = rotV(pm, v * 0.35, -0.18 + u * 0.25, 0.92);

      const fan = Math.abs(Math.sin(Math.PI * (3.5 * v + 0.35 * Math.sin(5 * u + w0) * v)));
      const vein = Math.exp(-Math.pow(fan / 0.24, 2)) * smoothstep(0.08, 0.25, u) * smoothstep(1.0, 0.55, u);
      const isEdge = Math.max(smoothstep(0.92, 0.99, u), smoothstep(0.89, 0.985, Math.abs(v)) * smoothstep(0.25, 0.6, u)) > 0.45;
      let col = mixRgbF(deepCore, bodyCol, smoothstep(0.10, 0.52, u));
      col = mixRgbF(col, tipCol, 0.72 * smoothstep(0.50, 1.0, u));
      col = mixRgbF(col, veinCol, 0.42 * vein);
      const core = smoothstep(0.26, 0.09, u + 0.06 * Math.sin(17 * v + w1));
      if (core > 0.01) col = mixRgbF(col, { r: 0.42, g: 0.14, b: 0.20 }, 0.85 * core);
      if (isEdge) col = mixRgbF(col, { r: 1, g: 0.94, b: 0.92 }, 0.46);
      return mv(cx + wx, cy + wy, cz + wz, nx, ny, nz, col, 0.36 + 0.64 * u, isEdge ? 5 : 0, 0, delayBase + k * 0.04 + u * 0.3, pSeed, pSwirl);
    });
  }

  for (let i = 0; i < 18; i++) {
    const ang = (Math.PI * 2 * (i + (rng.rand() - 0.5) * 0.5)) / 18;
    const out = (0.18 + rng.rand() * 0.22) * radius;
    const px = Math.cos(ang) * out;
    const py = Math.sin(ang) * out;
    const pz = (0.20 + rng.rand() * 0.08) * radius;
    for (let s = 0; s < 5; s++) {
      const f = s / 4;
      b.push(cx + px * f, cy + py * f, cz + pz * f * (1 - 0.25 * f), Math.cos(ang), Math.sin(ang), 0.9, 0.52, 0.20, 0.24, 0.7, 1, 0, delayBase + 0.25, 1.35);
    }
    b.push(cx + px, cy + py, cz + pz + radius * 0.015, 0, 0, 1, 0.88, 0.54, 0.38, 1.0, 4, 0, delayBase + 0.32, 2.2);
  }
}

/** Graceful flowing multi-strand silk/smoke ribbon swirl */
function addSilkSwirlRibbon3D(
  b: SceneCloudBuilder,
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  p3: [number, number, number],
  width: number,
  strands: number,
  colA: RgbF,
  colB: RgbF,
  delayBase: number,
  dotsPerStrand = 150,
  size = 1.24,
  group = 0
) {
  for (let s = 0; s < strands; s++) {
    const k = strands === 1 ? 0 : (s / (strands - 1)) * 2 - 1;
    const wOff = k * width;
    for (let i = 0; i < dotsPerStrand; i++) {
      const t = i / (dotsPerStrand - 1);
      const omt = 1 - t;
      const b0 = omt * omt * omt;
      const b1 = 3 * omt * omt * t;
      const b2 = 3 * omt * t * t;
      const b3 = t * t * t;
      const wave = Math.sin(t * Math.PI * 2.5 + k * 2.0) * width * 0.35;
      const taper = Math.sin(t * Math.PI);
      const x = b0 * p0[0] + b1 * p1[0] + b2 * p2[0] + b3 * p3[0] + (wOff + wave) * (0.4 + 0.6 * taper);
      const y = b0 * p0[1] + b1 * p1[1] + b2 * p2[1] + b3 * p3[1] + (wOff * 0.5 - wave * 0.4) * (0.4 + 0.6 * taper);
      const z = b0 * p0[2] + b1 * p1[2] + b2 * p2[2] + b3 * p3[2] + Math.sin(t * Math.PI * 2 + k) * 0.04;
      const col = mixRgbF(colA, colB, 0.35 + 0.65 * Math.abs(k) * 0.5 + 0.35 * taper);
      b.push(x, y, z, 0, 0.2, 1, col.r, col.g, col.b, 0.35 + 0.65 * taper, s % 2 === 0 ? 1 : 2, group, delayBase + t * 0.75, size * (0.82 + 0.22 * taper));
    }
  }
}

/** Razor-thin luminous calligraphic silk light-threads spiraling around roses (Video 2 exact strands!) */
function addRoseLightThreads3D(
  b: SceneCloudBuilder,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  threadCount: number,
  colCore: RgbF,
  colTip: RgbF,
  delayBase: number
) {
  const rng = b.rng;
  for (let s = 0; s < threadCount; s++) {
    const startA = (s / threadCount) * Math.PI * 2 + rng.normal(0, 0.22);
    const spinDir = s % 2 === 0 ? 1 : -1;
    const loops = 0.75 + rng.rand() * 0.95;
    const twist = 2.0 + rng.rand() * 2.2;
    const phase = rng.rand() * Math.PI * 2;
    const front = s % 3 !== 0;
    const zSign = front ? 1 : -1;
    const rMin = radius * (0.54 + rng.rand() * 0.32);
    const rMax = radius * (1.16 + rng.rand() * 0.56);
    const steps = 140;
    for (let i = 0; i < steps; i++) {
      const u = i / (steps - 1);
      const env = Math.sin(u * Math.PI);
      const ang = startA + spinDir * u * Math.PI * loops;
      const rr = rMin + (rMax - rMin) * Math.pow(u, 0.85) + Math.sin(u * Math.PI * twist + phase) * radius * 0.14 * env;
      const px = cx + Math.cos(ang) * rr;
      const py = cy + Math.sin(ang) * rr;
      const pz = cz + zSign * (0.04 + 0.18 * env) * radius + Math.cos(u * Math.PI * 2 + phase) * 0.05 * radius;
      const col = mixRgbF(colCore, colTip, clamp01(u * 0.85 + 0.15 * env));
      b.push(px, py, pz, Math.cos(ang) * 0.3, Math.sin(ang) * 0.3, 0.95, col.r, col.g, col.b, 0.32 + 0.68 * env, u > 0.72 ? 5 : 1, 10, delayBase + u * 0.8 + rng.rand() * 0.18, 1.32 + 0.35 * env);
    }
  }
}

/** Tiny delicate watertight fluttering blush butterfly hovering around peony bouquet crown (Video 1!) */
function addTinyFlutterButterfly3D(
  b: SceneCloudBuilder,
  cx: number,
  cy: number,
  cz: number,
  sc: number,
  grp: number,
  colInner: RgbF,
  colOuter: RgbF,
  delayBase: number
) {
  const swirl = b.makePartSwirl();
  const seed = b.rng.rand();
  for (const side of [-1, 1]) {
    for (const isUpper of [true, false]) {
      b.addQuadGrid(8, 10, false, (rr, t) => {
        const r = 0.04 + 0.96 * rr;
        const ang = isUpper ? t * 1.45 - 0.12 : -t * 1.32 - 0.12;
        const baseR = isUpper ? 0.95 + 0.24 * Math.sin(Math.pow(t, 0.82) * Math.PI) : 0.68 + 0.18 * Math.sin(t * Math.PI);
        const wx = cx + side * Math.cos(ang) * baseR * r * sc;
        const wy = cy + Math.sin(ang) * baseR * r * sc;
        const wz = cz + Math.sin(r * Math.PI) * 0.03 * sc;
        const col = mixRgbF(colInner, colOuter, r);
        return mv(wx, wy, wz, side * 0.15, 0.22, 1, col, 0.42 + 0.58 * r, r > 0.86 ? 5 : 4, grp, delayBase + r * 0.3, seed, swirl);
      });
    }
  }
}

/** Arcing golden pollen/firefly swarm flying smoothly into sunflower domes (Video 4!) */
function addPollenSwarm3D(
  b: SceneCloudBuilder,
  centers: Array<[number, number, number]>,
  countPerCenter: number,
  colA: RgbF,
  colB: RgbF
) {
  const rng = b.rng;
  for (const [cx, cy, cz] of centers) {
    for (let i = 0; i < countPerCenter; i++) {
      const a = rng.rand() * Math.PI * 2;
      const r = rng.rand() * 0.14;
      const col = mixRgbF(colA, colB, rng.rand());
      b.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r, cz + 0.04, 0, 0, 1, col.r, col.g, col.b, 0.95, 4, 11, 0.4 + rng.rand() * 2.0, 1.85 + rng.rand() * 0.85);
    }
  }
}

/** 3D Watertight Sculpted Satin Bow with silk stripe sheen & V-forked waving tails */
function addSatinBow3D(
  b: SceneCloudBuilder,
  cx: number,
  cy: number,
  cz: number,
  scale: number,
  ribbonCol: RgbF,
  delayBase: number,
  tailLen = 0.56
) {
  const hi = mixRgbF(ribbonCol, { r: 1.0, g: 0.97, b: 0.94 }, 0.52);
  const dark = mulRgbF(ribbonCol, 0.44);
  const seed = b.rng.rand();

  for (const side of [-1, 1]) {
    const lSwirl = b.makePartSwirl();
    b.addQuadGrid(18, 11, false, (u, vv) => {
      const v = vv * 2 - 1;
      const a = u * Math.PI;
      const x = side * Math.sin(a) * 0.35 * scale;
      const y = (Math.sin(a * 2) * 0.11 + v * (0.038 + 0.10 * Math.sin(a))) * scale;
      const z = (Math.sin(a) * 0.08 + Math.cos(v * 1.5) * 0.025) * scale;
      const silk = 0.5 + 0.5 * Math.sin(Math.PI * 2 * 1.6 * v + side * 0.7);
      const isEdge = Math.abs(v) > 0.88;
      const col = isEdge ? hi : mixRgbF(dark, ribbonCol, clamp01((0.40 + 0.60 * Math.sin(a)) * (0.76 + 0.30 * silk)));
      return mv(cx + x, cy + y, cz + z, side * 0.25, v * 0.5, 0.9, col, 0.34 + 0.66 * Math.sin(a), isEdge ? 5 : 3, 0, delayBase + u * 0.5, seed, lSwirl);
    });
    const tSwirl = b.makePartSwirl();
    b.addQuadGrid(18, 11, false, (tRaw, vv) => {
      const v = vv * 2 - 1;
      // Smooth V-forked notch tip built right into mesh parameterization (zero missing holes!)
      const maxT = 0.985 - 0.105 * (1 - Math.abs(v));
      const t = tRaw * maxT;
      const wave = Math.sin(t * 4.2 + side * 0.9) * 0.045 * Math.pow(t, 1.3);
      const x = side * (0.03 + Math.pow(t, 0.85) * 0.27 + v * 0.056) * scale + wave * scale;
      const y = -t * tailLen * scale;
      const z = Math.sin(t * Math.PI * 1.15) * 0.06 * scale;
      const silk = 0.5 + 0.5 * Math.sin(Math.PI * 2 * 1.4 * v + t * 5.0);
      const isEdge = Math.abs(v) > 0.88 || tRaw > 0.93;
      const col = isEdge ? hi : mixRgbF(dark, ribbonCol, clamp01((0.36 + 0.60 * (1 - t * 0.38)) * (0.76 + 0.30 * silk)));
      return mv(cx + x, cy + y, cz + z, side * 0.2, 0.15, 0.95, col, 0.40 + 0.60 * (1 - t * 0.3), isEdge ? 5 : 3, 0, delayBase + 0.3 + t * 0.45, seed, tSwirl);
    });
  }
  const kSwirl = b.makePartSwirl();
  b.addQuadGrid(10, 16, false, (rr, uu) => {
    const u = uu * Math.PI * 2;
    const v = rr * 2 - 1;
    const bulge = Math.cos(v * Math.PI * 0.5);
    const x = Math.cos(u) * (0.062 + 0.012 * bulge) * scale;
    const y = v * 0.056 * scale;
    const z = (Math.sin(u) * 0.055 + 0.052) * scale;
    const col = mixRgbF(dark, hi, 0.54 + 0.40 * Math.sin(u));
    return mv(cx + x, cy + y, cz + z, Math.cos(u), 0, Math.sin(u), col, 0.92, 3, 0, delayBase + 0.1, seed, kSwirl);
  });
}

/** Sharp polygonal watertight folded florist paper sheet fanning from knot (peony_bouquet.py build_paper) */
function addPaperSheet3D(
  b: SceneCloudBuilder,
  knot: [number, number, number],
  outline: Array<[number, number]>,
  shadeCol: RgbF,
  paleCol: RgbF,
  zBase: number,
  bright: number,
  delayBase: number,
  creases = 5
) {
  const rng = b.rng;
  const n = outline.length;
  if (n < 2) return;
  const cumLen = [0];
  for (let i = 1; i < n; i++) {
    cumLen.push(cumLen[i - 1] + Math.hypot(outline[i][0] - outline[i - 1][0], outline[i][1] - outline[i - 1][1]));
  }
  const totalLen = Math.max(0.01, cumLen[n - 1]);
  const facetBias: number[] = [];
  for (let i = 0; i < n; i++) facetBias.push((rng.rand() - 0.5) * 0.30);
  const creasePos: number[] = [];
  for (let c = 0; c < creases; c++) creasePos.push(0.08 + rng.rand() * 0.84);
  const swirl = b.makePartSwirl();
  const seed = rng.rand();

  b.addQuadGrid(20, 32, false, (tRaw, a) => {
    const t = 0.01 + 0.99 * tRaw;
    const targetLen = a * totalLen;
    let seg = 0;
    while (seg < n - 2 && cumLen[seg + 1] < targetLen) seg++;
    const segSpan = Math.max(0.0001, cumLen[seg + 1] - cumLen[seg]);
    const f = clamp01((targetLen - cumLen[seg]) / segSpan);
    const rx = outline[seg][0] + (outline[seg + 1][0] - outline[seg][0]) * f;
    const ry = outline[seg][1] + (outline[seg + 1][1] - outline[seg][1]) * f;
    const px = knot[0] + (rx - knot[0]) * t;
    const py = knot[1] + (ry - knot[1]) * t;
    const swell = 0.018 * Math.sin(Math.PI * t) * Math.sin(a * Math.PI * 3.0);
    const pz = zBase + knot[2] + swell;

    let level = bright + facetBias[seg] + 0.20 * (1 - t);
    let line = 0;
    for (const spot of creasePos) {
      line += 0.88 * Math.exp(-Math.pow(((a - spot) * Math.max(t, 0.2)) / 0.014, 2));
    }
    const border = Math.max(
      Math.exp(-Math.pow((1 - t) / 0.028, 2)),
      Math.exp(-Math.pow((Math.min(a, 1 - a) * Math.max(t, 0.2)) / 0.018, 2))
    );
    let col = mixRgbF(mulRgbF(shadeCol, 0.56), paleCol, clamp01(level));
    col = mixRgbF(col, mulRgbF(shadeCol, 0.30), clamp01(line) * 0.78);
    const isBorder = border > 0.42;
    if (isBorder) col = mixRgbF(col, { r: 1, g: 0.96, b: 0.92 }, 0.82);
    return mv(px, py, pz, (a - 0.5) * 0.3, 0.12, 0.95, col, 0.24 + 0.76 * t, isBorder ? 5 : 0, 0, delayBase + t * 0.55, seed, swirl);
  });
}

/** Delicate branching woody sprig tipped with 5-petal pink/ivory buds (peony_bouquet.py build_sprig) */
function addSprig3D(
  b: SceneCloudBuilder,
  p0: [number, number, number],
  p2: [number, number, number],
  twigs: number,
  budColA: RgbF,
  budColB: RgbF,
  delayBase: number,
  budSize = 0.036
) {
  const rng = b.rng;
  const p1: [number, number, number] = [(p0[0] + p2[0]) * 0.5 + (rng.rand() - 0.5) * 0.06, (p0[1] + p2[1]) * 0.5, (p0[2] + p2[2]) * 0.5];
  addTube3D(b, p0, p1, p2, 0.006, 0.0035, { r: 0.36, g: 0.22, b: 0.20 }, { r: 0.68, g: 0.48, b: 0.42 }, 180, delayBase);
  const tips: Array<[number, number, number]> = [p2];
  for (let i = 0; i < twigs; i++) {
    const f = 0.36 + 0.58 * ((i + rng.rand() * 0.7) / twigs);
    const bx = p0[0] + (p2[0] - p0[0]) * f;
    const by = p0[1] + (p2[1] - p0[1]) * f;
    const bz = p0[2] + (p2[2] - p0[2]) * f;
    const side = i % 2 === 0 ? 1 : -1;
    const tx = bx + side * (0.045 + rng.rand() * 0.055);
    const ty = by + 0.04 + rng.rand() * 0.06;
    const tz = bz + (rng.rand() - 0.5) * 0.02;
    addTube3D(b, [bx, by, bz], [(bx + tx) * 0.5, (by + ty) * 0.5, tz], [tx, ty, tz], 0.004, 0.0025, { r: 0.38, g: 0.24, b: 0.22 }, { r: 0.72, g: 0.52, b: 0.46 }, 90, delayBase + 0.12);
    tips.push([tx, ty, tz]);
  }
  for (const [tx, ty, tz] of tips) {
    for (let k = 0; k < 5; k++) {
      const ka = (k / 5) * Math.PI * 2 + rng.rand() * 0.4;
      const px = tx + Math.cos(ka) * budSize * 0.52;
      const py = ty + Math.sin(ka) * budSize * 0.52;
      const swirl = b.makePartSwirl();
      const seed = rng.rand();
      b.addQuadGrid(5, 7, false, (r, vv) => {
        const da = vv * Math.PI * 2;
        const dr = r * budSize * 0.44;
        const col = mixRgbF(budColA, budColB, r);
        return mv(px + Math.cos(da) * dr, py + Math.sin(da) * dr, tz + 0.008 + (1 - r) * 0.005, 0, 0, 1, col, 0.92, r < 0.25 ? 4 : 0, 0, delayBase + 0.25, seed, swirl);
      });
    }
  }
}

/** TRUE 3D Watertight Open-Front Florist V-Wrap (opaque kraft/newsprint or translucent glass/organza/cellophane) */
function addWrapCone3D(
  b: SceneCloudBuilder,
  cx: number,
  tieY: number,
  topY: number,
  botY: number,
  rTop: number,
  rTie: number,
  rBot: number,
  colA: RgbF,
  colB: RgbF,
  _count: number,
  delayBase: number,
  options?: { matKind?: number; pleatFreq?: number; tiltZ?: number; stripes?: boolean; frontDip?: number; backOffsetZ?: number; squareWings?: boolean; crispWeave?: boolean }
) {
  const matKind = options?.matKind ?? 0;
  const pleatFreq = options?.pleatFreq ?? 14;
  const m = rotZ(options?.tiltZ ?? 0);
  const frontDip = options?.frontDip ?? 0.24;
  const backOffsetZ = options?.backOffsetZ ?? -0.06;
  const squareWings = options?.squareWings ?? false;
  const crispWeave = options?.crispWeave ?? false;
  const swirl = b.makePartSwirl();
  const seed = b.rng.rand();

  b.addQuadGrid(34, 68, matKind === 2, (t, v) => {
    const a = v * Math.PI * 2;
    const frontAmt = Math.max(0, Math.sin(a));
    const sideAmt = Math.abs(Math.cos(a));
    const localTopY = tieY + (topY - tieY) * (1 - (1 - frontDip) * Math.pow(frontAmt, 1.35));

    let y = 0;
    let r = 0;
    if (t < 0.28) {
      const k = t / 0.28;
      y = botY + (tieY - botY) * k;
      r = squareWings
        ? rTie + (rBot - rTie) * Math.sin((1 - k) * Math.PI * 0.72)
        : rBot + (rTie - rBot) * k;
    } else {
      const k = (t - 0.28) / 0.72;
      y = tieY + (localTopY - tieY) * k;
      const hFrac = Math.max(0, Math.min(1, (y - tieY) / Math.max(0.05, topY - tieY)));
      const wingBoost = squareWings ? 1 + 0.16 * sideAmt * Math.pow(hFrac, 1.4) : 1;
      r = rTie + (rTop - rTie) * Math.pow(hFrac, squareWings ? 0.78 : 0.90) * (1 - 0.22 * frontAmt) * wingBoost;
    }

    const pleatVal = Math.sin(a * pleatFreq);
    const pleat = pleatVal * 0.022 * (t > 0.28 ? (t - 0.28) : 0.25);
    const waveLip = t > 0.92 ? (squareWings ? 0 : Math.sin(a * 5) * 0.024) : 0;
    const rr = r + pleat;
    const lx = Math.cos(a) * rr;
    const zScale = Math.sin(a) >= 0 ? 0.42 : 0.62;
    const lz = Math.sin(a) * rr * zScale + backOffsetZ * (t > 0.28 ? (t - 0.28) / 0.72 : 0);
    const ly = y - tieY + waveLip;
    const [wx, wy, wz] = rotV(m, lx, ly, lz);
    const [nx, ny, nz] = rotV(m, Math.cos(a), 0.16, Math.sin(a));

    const isRib = pleatVal > 0.88 && t > 0.28;
    const isValley = pleatVal < -0.78 && t > 0.28;
    const isLip = t > 0.960;
    const backShade = Math.sin(a) < 0 ? 0.70 : 1.0;
    let col = mulRgbF(mixRgbF(mulRgbF(colA, 0.48), colB, 0.28 + 0.66 * (0.5 + 0.5 * pleatVal)), backShade);
    if (isValley) col = mulRgbF(col, 0.52);
    if (options?.stripes) {
      const w1 = Math.abs(Math.sin(t * Math.PI * (crispWeave ? 34 : 24)));
      const w2 = Math.abs(Math.sin(a * (crispWeave ? 28 : 18)));
      if (w1 < 0.22 || w2 < 0.18) {
        col = mulRgbF(col, 0.30);
      }
    }
    if (isRib) col = mixRgbF(colB, { r: 1.0, g: 0.97, b: 0.92 }, 0.38 * backShade);
    if (isLip) col = mixRgbF(colB, { r: 1.0, g: 0.98, b: 0.94 }, 0.62);
    return mv(
      cx + wx, tieY + wy, wz, nx, ny, nz, col,
      0.22 + 0.78 * t,
      isLip ? 5 : isRib ? 1 : matKind,
      0, delayBase + t * 0.65, seed, swirl
    );
  });
}

/** Delicate white baby's breath (gypsophila) sprig clusters for realistic florist bouquets */
function addBabysBreath3D(
  b: SceneCloudBuilder,
  spots: Array<[number, number, number]>,
  delayBase: number,
  col: RgbF = { r: 0.96, g: 0.94, b: 0.92 }
) {
  const rng = b.rng;
  spots.forEach(([sx, sy, sz], idx) => {
    for (let c = 0; c < 4; c++) {
      const ox = sx + (rng.rand() - 0.5) * 0.08;
      const oy = sy + (rng.rand() - 0.5) * 0.08;
      const oz = sz + (rng.rand() - 0.5) * 0.04;
      const rMax = 0.018 + rng.rand() * 0.012;
      const swirl = b.makePartSwirl();
      const seed = rng.rand();
      b.addQuadGrid(5, 8, false, (r, v) => {
        const a = v * Math.PI * 2;
        return mv(ox + Math.cos(a) * r * rMax, oy + Math.sin(a) * r * rMax, oz + (1 - r) * 0.01, 0, 0.2, 1, col, 0.95, r < 0.28 ? 4 : 0, 0, delayBase + idx * 0.05, seed, swirl);
      });
    }
  });
}

/** 3D Watertight Lathe Vessel (opaque wood/brass/buds/lanterns or translucent crystal glass) */
function addLathe3D(
  b: SceneCloudBuilder,
  cx: number,
  yBot: number,
  yTop: number,
  profileFn: (t: number) => number,
  colA: RgbF,
  colB: RgbF,
  count: number,
  delayBase: number,
  options?: { matKind?: number; flutes?: number; frontCapOnly?: boolean; group?: number }
) {
  const matKind = options?.matKind ?? 0;
  const flutes = options?.flutes ?? 0;
  const group = options?.group ?? 0;
  const rows = count > 10000 ? 24 : 14;
  const cols = flutes > 0 ? Math.max(28, flutes * 6) : 32;
  const swirl = b.makePartSwirl();
  const seed = b.rng.rand();

  b.addQuadGrid(rows, cols, matKind === 2, (t, v) => {
    const a = v * Math.PI * 2;
    const baseR = profileFn(t);
    const fluteWave = flutes > 0 ? Math.sin(a * flutes) : 0;
    const rib = flutes > 0 ? 1 + 0.06 * fluteWave : 1;
    const r = baseR * rib;
    const y = yBot + (yTop - yBot) * t;
    const x = cx + Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const isRim = t > 0.968 || t < 0.032;
    const isVein = matKind !== 4 && flutes > 0 && fluteWave > 0.90;
    let col = mixRgbF(mulRgbF(colA, 0.66), colB, flutes > 0 ? 0.35 + 0.55 * (0.5 + 0.5 * fluteWave) : 0.42 + 0.48 * t);
    if (isVein) col = mixRgbF(colB, { r: 1.0, g: 0.97, b: 0.92 }, 0.28);
    if (isRim) col = mixRgbF(colB, { r: 1.0, g: 0.98, b: 0.94 }, 0.42);
    return mv(
      x, y, z, Math.cos(a), 0.14, Math.sin(a), col,
      0.34 + 0.66 * t, isRim ? 5 : isVein ? 1 : matKind,
      group, delayBase + t * 0.65, seed, swirl
    );
  });
}

/** Scattered drifting 3D falling petals (motionGroup = 12 — zero overlap with butterfly swarm!) */
function addDriftingPetals3D(b: SceneCloudBuilder, colA: RgbF, colB: RgbF, petalCount: number) {
  const rng = b.rng;
  for (let p = 0; p < petalCount; p++) {
    const px = (rng.rand() - 0.5) * 1.9;
    const py = (rng.rand() - 0.5) * 1.8;
    const pz = (rng.rand() - 0.5) * 0.8;
    const sz = 0.032 + rng.rand() * 0.022;
    const col = mixRgbF(colA, colB, rng.rand());
    const swirl = b.makePartSwirl();
    const seed = rng.rand();
    const d = 1.8 + rng.rand() * 2.0;
    b.addQuadGrid(4, 5, false, (u, vv) => {
      const s = vv * 2 - 1;
      const prof = Math.sin(u * Math.PI);
      const x = px + s * sz * 0.55 * prof;
      const y = py + (u - 0.5) * sz * 1.25;
      const z = pz + (1 - s * s) * sz * 0.18;
      return mv(x, y, z, s * 0.3, 0.3, 1, col, 0.92, 1, 12, d, seed, swirl);
    });
  }
}

/* ─────────────────────────── ALL 14 TEMPLATE BUILDERS ─────────────────────────── */

export function buildWebGLTemplateScene(config: AnimationConfig): SceneBuildSpec {
  const { template, palette, seed } = config;
  const b = new SceneCloudBuilder(seed * 73 + 29);
  const P = hexToRgbF(palette.primary);
  const S = hexToRgbF(palette.secondary);
  const A = hexToRgbF(palette.accent);
  const L = hexToRgbF(palette.leaf);
  const W = hexToRgbF(palette.wrap);
  const R = hexToRgbF(palette.ribbon);

  let haloColor = mixRgbF(P, S, 0.45);
  let haloIntensity = 0.22;
  let dustColor = mixRgbF(A, { r: 1, g: 0.85, b: 0.52 }, 0.55);
  let swayAmp = 0.032;
  let yawAmp = 0.22;
  let motionMode: SceneBuildSpec['motionMode'] = 'standard';
  let bgMode = 0;
  let styleHint = 3;
  let knotUv: [number, number] = [0.5, 0.28];
  let bloomTint: [number, number, number] = [1.0, 0.78, 0.70];
  let revealMode = 0;
  let effectMode = 0;
  let sparkleTint: [number, number, number] = [1.0, 0.94, 0.88];
  let sparkleGain = 1.05;
  let glowGain = 1.12;
  let scanMode = 0;
  let overlayAccent = palette.accent;
  let overlaySecondary = palette.secondary;
  let anchors: Float32Array | undefined;

  if (template === 'tulip') {
    // Matches Screenshot 074300: wide squared-wing kraft paper fan, rounded skirt, dusty-pink bow + 12 coral-pink velvety tulips + golden sunbeams
    bgMode = 1;
    const kraftDark = { r: 0.44, g: 0.30, b: 0.19 };
    const kraftLight = { r: 0.78, g: 0.58, b: 0.38 };
    addWrapCone3D(b, 0, -0.34, 0.40, -0.82, 0.58, 0.11, 0.24, kraftDark, kraftLight, 26000, 0.35, {
      pleatFreq: 18,
      frontDip: 0.14,
      backOffsetZ: -0.15,
      squareWings: true,
    });
    const tulipP = mixRgbF(P, { r: 0.88, g: 0.28, b: 0.36 }, 0.35);
    const tulipS = mixRgbF(S, { r: 0.98, g: 0.62, b: 0.66 }, 0.35);
    const spots: Array<[number, number, number, number, number]> = [
      // Back upper crown
      [-0.26, 0.46, 0.04, 0.98, -0.18], [0.0, 0.50, 0.02, 1.04, 0.04], [0.26, 0.44, 0.04, 1.0, 0.16],
      // Mid-upper row
      [-0.36, 0.26, 0.12, 1.0, -0.30], [-0.12, 0.32, 0.14, 1.08, -0.08], [0.12, 0.30, 0.14, 1.06, 0.10], [0.35, 0.24, 0.12, 1.0, 0.28],
      // Mid-front row
      [-0.26, 0.11, 0.20, 1.10, -0.14], [0.0, 0.15, 0.22, 1.14, 0.04], [0.26, 0.10, 0.20, 1.08, 0.18],
      // Hero front pair showing velvety dark wine openings!
      [-0.13, -0.01, 0.28, 1.16, -0.08], [0.15, -0.02, 0.28, 1.16, 0.10],
    ];
    spots.forEach(([x, y, z, s, tz], i) => {
      addTube3D(b, [0, -0.36, 0.04], [x * 0.46, (y - 0.36) * 0.5, z * 0.55], [x, y - 0.06, z], 0.022, 0.015, mulRgbF(L, 0.52), mulRgbF(L, 1.14), 1150, 0.2 + i * 0.04);
      addTulip3D(b, x, y, z, s, tz, tulipP, tulipS, A, 1.1 + i * 0.22, 950);
    });
    // Wide upright strap-like green tulip leaves cradling stems inside the open V-collar
    addLeaf3D(b, -0.08, -0.26, 0.13, 0.50, 0.16, 0.20, 0.22, 2.08, mulRgbF(L, 0.58), mulRgbF(L, 1.28), 2500, 0.85);
    addLeaf3D(b, 0.08, -0.26, 0.13, 0.50, 0.16, 0.20, -0.22, 1.06, mulRgbF(L, 0.58), mulRgbF(L, 1.28), 2500, 0.92);
    addLeaf3D(b, -0.15, -0.18, 0.11, 0.46, 0.15, 0.18, 0.18, 2.38, mulRgbF(L, 0.54), mulRgbF(L, 1.22), 2100, 0.96);
    addLeaf3D(b, 0.15, -0.18, 0.11, 0.46, 0.15, 0.18, -0.18, 0.76, mulRgbF(L, 0.54), mulRgbF(L, 1.22), 2100, 1.0);
    // Tiny cream-white baby's breath buds & delicate sprigs nestled between tulip heads
    addSprig3D(b, [-0.20, 0.26, 0.16], [-0.42, 0.54, 0.14], 4, { r: 0.98, g: 0.86, b: 0.82 }, { r: 1, g: 0.96, b: 0.92 }, 2.9, 0.028);
    addSprig3D(b, [0.22, 0.26, 0.16], [0.42, 0.52, 0.14], 4, { r: 0.98, g: 0.86, b: 0.82 }, { r: 1, g: 0.96, b: 0.92 }, 3.0, 0.028);
    addBabysBreath3D(b, [
      [-0.22, 0.36, 0.16], [0.22, 0.34, 0.16], [-0.28, 0.16, 0.20],
      [0.28, 0.14, 0.20], [-0.02, 0.42, 0.14], [0.02, 0.05, 0.27],
    ], 3.0, { r: 0.98, g: 0.92, b: 0.86 });
    // Soft dusty-pink satin bow with wide flowing V-forked tails!
    addSatinBow3D(b, 0, -0.35, 0.20, 1.04, mixRgbF(R, { r: 0.86, g: 0.48, b: 0.56 }, 0.4), 3.9, 0.58);
    addDriftingPetals3D(b, tulipS, tulipP, 20);
    styleHint = 3;
    knotUv = [0.50, 0.28];
    bloomTint = [1.0, 0.68, 0.56];
    revealMode = 0;
    effectMode = 0;
    sparkleTint = [1.0, 0.88, 0.78];
    sparkleGain = 1.05;
    glowGain = 1.14;
    scanMode = 0;
    overlayAccent = 'rgba(255,190,148,0.48)';
    overlaySecondary = 'rgba(255,140,145,0.40)';
    dustColor = { r: 1.0, g: 0.82, b: 0.60 };
    haloColor = { r: 0.85, g: 0.54, b: 0.32 };
  } else if (template === 'rose') {
    // Video 2 EXACT match: 3 HUGE sculptural magenta-pink roses with warm golden-peach cores + dark emerald serrated leaves + hair-fine waving luminous silk threads!
    bgMode = 3;
    styleHint = 2;
    knotUv = [0.50, 0.24];
    bloomTint = [1.0, 0.62, 0.72];
    const stemDark = { r: 0.14, g: 0.22, b: 0.12 };
    const stemMid = { r: 0.42, g: 0.50, b: 0.28 };
    addTube3D(b, [-0.12, -0.94, -0.04], [-0.04, -0.34, 0.0], [0.22, 0.34, 0.14], 0.024, 0.016, stemDark, stemMid, 4400, 0.15);
    addTube3D(b, [-0.06, -0.58, -0.02], [-0.18, -0.24, 0.02], [-0.30, -0.04, 0.10], 0.021, 0.015, stemDark, stemMid, 2900, 0.22);
    addTube3D(b, [-0.03, -0.66, -0.04], [0.12, -0.48, -0.06], [0.28, -0.28, -0.08], 0.019, 0.014, stemDark, stemMid, 2500, 0.28);
    // Sleek dark-emerald serrated rose leaves along the lower stem
    addLeaf3D(b, -0.08, -0.56, 0.02, 0.40, 0.18, 0.24, 0.16, 2.55, mulRgbF(L, 0.48), mulRgbF(L, 1.18), 3400, 0.45, true);
    addLeaf3D(b, 0.0, -0.64, 0.02, 0.36, 0.16, 0.24, -0.16, 0.55, mulRgbF(L, 0.48), mulRgbF(L, 1.18), 3200, 0.55, true);
    addLeaf3D(b, -0.10, -0.28, 0.02, 0.32, 0.15, 0.20, 0.18, 2.32, mulRgbF(L, 0.46), mulRgbF(L, 1.14), 2600, 0.65, true);
    addLeaf3D(b, 0.12, -0.16, 0.02, 0.30, 0.14, 0.20, -0.18, 0.85, mulRgbF(L, 0.46), mulRgbF(L, 1.14), 2400, 0.72, true);

    const roseGlowP = mixRgbF(P, { r: 0.90, g: 0.24, b: 0.44 }, 0.45);
    const roseGlowS = mixRgbF(S, { r: 1.0, g: 0.78, b: 0.84 }, 0.52);
    const silkWhite = { r: 1.0, g: 0.92, b: 0.95 };
    // Lower-right deep velvety burgundy shadow rose (exact Video 2 composition!)
    addRose3D(b, 0.28, -0.26, -0.02, 0.37, roseGlowP, roseGlowS, A, 21, 1080, 0.85, { tiltX: 0.22, tiltY: -0.20, dim: 0.46, tendrils: 8, warmCore: false, calyx: true, leafCol: L });
    // Mid-left bright glowing hero rose
    addRose3D(b, -0.29, 0.00, 0.16, 0.41, roseGlowP, roseGlowS, A, 21, 1220, 1.45, { tiltX: 0.12, tiltY: 0.20, dim: 1.08, tendrils: 10, warmCore: true, calyx: true, leafCol: L });
    // Upper-right bright hero rose
    addRose3D(b, 0.20, 0.38, 0.22, 0.43, roseGlowP, roseGlowS, A, 21, 1260, 2.05, { tiltX: 0.08, tiltY: -0.12, dim: 1.14, tendrils: 10, warmCore: true, calyx: true, leafCol: L });

    // Video 2 signature: delicate waving hair-fine calligraphic silk light threads spinning gracefully around all 3 roses!
    addRoseLightThreads3D(b, 0.20, 0.38, 0.22, 0.43, 18, roseGlowS, silkWhite, 2.1);
    addRoseLightThreads3D(b, -0.29, 0.00, 0.16, 0.41, 18, roseGlowS, silkWhite, 1.8);
    addRoseLightThreads3D(b, 0.28, -0.26, -0.02, 0.37, 16, roseGlowP, roseGlowS, 1.6);
    addDriftingPetals3D(b, roseGlowS, roseGlowP, 12);
    haloIntensity = 0.20;
  } else if (template === 'sunflower') {
    // Video 4 EXACT match: diagonal tilted aged newsprint/cream-kraft cone (-20°), tiny rustic twine bow, 8 fiery golden sunflowers (1 back calyx view!), white baby's breath & golden pollen/firefly swarm!
    bgMode = 2;
    const kraftA = { r: 0.46, g: 0.34, b: 0.20 };
    const kraftB = { r: 0.90, g: 0.78, b: 0.58 };
    addWrapCone3D(b, -0.10, -0.48, 0.36, -0.84, 0.62, 0.095, 0.18, kraftA, kraftB, 34000, 0.25, {
      pleatFreq: 16,
      tiltZ: -0.24,
      stripes: true,
      crispWeave: true,
      frontDip: 0.14,
      backOffsetZ: -0.15,
    });
    const heads: Array<[number, number, number, number, number, number, number, boolean]> = [
      [-0.36, 0.34, 0.06, 0.24, 0.42, -0.12, 0.88, true], // Tilted side-back bloom showing dark green calyx (Video 4!)
      [0.08, 0.56, 0.04, 0.23, -0.10, 0.26, 0.94, false],
      [0.30, 0.30, 0.10, 0.25, -0.28, -0.12, 0.96, false],
      [-0.34, 0.05, 0.12, 0.22, 0.44, 0.14, 0.90, false],
      [-0.10, 0.32, 0.18, 0.29, 0.08, 0.08, 1.04, false],
      [0.36, -0.01, 0.12, 0.24, -0.36, 0.16, 0.92, false],
      [0.16, -0.18, 0.20, 0.22, -0.18, -0.08, 0.92, false],
      [-0.02, 0.04, 0.30, 0.33, 0.03, 0.04, 1.10, false], // Hero front sunflower
    ];
    heads.forEach(([x, y, z, r, yaw, pitch, dim, backCalyx], i) => {
      addTube3D(b, [-0.14, -0.48, 0.06], [x * 0.40 - 0.04, (y - 0.48) * 0.5, z * 0.55], [x, y - 0.03, z - 0.04], 0.022, 0.016, mulRgbF(L, 0.56), mulRgbF(L, 1.24), 950, 0.18 + i * 0.04);
      addSunflower3D(b, x, y, z, r, yaw, pitch, P, S, A, 0.9 + i * 0.22, dim, backCalyx);
    });
    // Broad glossy green pointed leaves framing top-right & left
    addLeaf3D(b, -0.22, 0.16, 0.03, 0.42, 0.19, 0.20, 0.20, 2.22, mulRgbF(L, 0.52), mulRgbF(L, 1.28), 2500, 0.7, true);
    addLeaf3D(b, 0.24, 0.18, 0.03, 0.44, 0.19, 0.20, -0.20, 0.80, mulRgbF(L, 0.52), mulRgbF(L, 1.28), 2500, 0.78, true);
    addLeaf3D(b, -0.12, -0.16, 0.08, 0.36, 0.16, 0.18, 0.18, 2.52, mulRgbF(L, 0.50), mulRgbF(L, 1.20), 1900, 0.84, true);
    addLeaf3D(b, 0.14, -0.18, 0.08, 0.34, 0.15, 0.18, -0.18, 0.62, mulRgbF(L, 0.50), mulRgbF(L, 1.20), 1800, 0.88, true);
    // Airy white baby's breath clusters arching out around crown
    addBabysBreath3D(b, [
      [-0.50, 0.26, 0.12], [-0.40, 0.46, 0.10], [-0.14, 0.54, 0.10],
      [0.34, 0.50, 0.10], [0.48, 0.30, 0.12], [0.44, 0.12, 0.14],
    ], 2.8, { r: 0.98, g: 0.96, b: 0.92 });
    // Tiny rustic twine/cream bow tied tight at the flared newsprint waist
    addSatinBow3D(b, -0.13, -0.52, 0.17, 0.44, { r: 0.92, g: 0.84, b: 0.68 }, 3.4, 0.24);
    // Video 4 signature: golden firefly/pollen swarm arcing smoothly into the sunflower seed domes!
    addPollenSwarm3D(b, heads.map(([x, y, z]) => [x, y, z]), 26, { r: 1.0, g: 0.82, b: 0.30 }, { r: 1.0, g: 0.96, b: 0.72 });
    styleHint = 3;
    knotUv = [0.41, 0.20];
    bloomTint = [1.0, 0.80, 0.34];
    revealMode = 1;
    effectMode = 1;
    sparkleTint = [1.0, 0.90, 0.52];
    sparkleGain = 1.24;
    glowGain = 1.18;
    scanMode = 2;
    overlayAccent = 'rgba(255,216,96,0.52)';
    overlaySecondary = 'rgba(255,158,36,0.42)';
    dustColor = { r: 1.0, g: 0.84, b: 0.32 };
    haloColor = { r: 0.88, g: 0.58, b: 0.16 };
  } else if (template === 'orchid-vase') {
    // Transparent 3D crystal glass vase + water meniscus + 6 authentic radial Phalaenopsis orchids
    addLathe3D(b, 0, -0.84, -0.14, (t) => 0.20 + Math.sin(t * Math.PI * 0.88) * 0.14 - t * 0.04, { r: 0.55, g: 0.78, b: 0.95 }, { r: 0.92, g: 0.98, b: 1.0 }, 24000, 0.45, { matKind: 2 });
    // Water meniscus ring inside vase
    addLathe3D(b, 0, -0.46, -0.43, () => 0.275, { r: 0.45, g: 0.78, b: 0.95 }, { r: 0.9, g: 0.98, b: 1.0 }, 3200, 0.85, { matKind: 2 });
    // Stems rising smoothly through the open rim
    addTube3D(b, [-0.04, -0.80, 0], [-0.08, -0.18, 0.02], [0.28, 0.62, 0.10], 0.018, 0.011, mulRgbF(L, 0.7), mulRgbF(L, 1.25), 5200, 0.25);
    addTube3D(b, [0.05, -0.80, 0], [0.08, -0.12, 0.02], [-0.30, 0.38, 0.08], 0.016, 0.010, mulRgbF(L, 0.7), mulRgbF(L, 1.25), 4200, 0.35);
    // Broad orchid leaves draping cleanly over the rim
    addLeaf3D(b, -0.02, -0.12, 0.08, 0.50, 0.20, 0.26, 0.26, 2.55, mulRgbF(L, 0.58), mulRgbF(L, 1.25), 4600, 0.8);
    addLeaf3D(b, 0.02, -0.12, 0.08, 0.48, 0.19, 0.26, -0.26, 0.58, mulRgbF(L, 0.58), mulRgbF(L, 1.25), 4600, 0.9);
    const orchs: Array<[number, number, number, number]> = [
      [0.24, 0.58, 0.14, 0.22], [0.07, 0.42, 0.18, 0.24], [-0.09, 0.24, 0.16, 0.23],
      [-0.29, 0.34, 0.12, 0.21], [0.19, 0.16, 0.14, 0.22], [-0.12, 0.04, 0.16, 0.21],
    ];
    orchs.forEach(([x, y, z, r], i) => {
      const d = 1.55 + i * 0.40;
      // 1 tall dorsal sepal + 2 lower lateral sepals using exact radial rotZ * rotX
      for (const a of [0, 2.45, -2.45]) {
        const m = mulMat3(rotZ(a), rotX(-0.18));
        addCuppedPetal3D(b, x, y, z, m, r, r * 0.44, 0.028, -0.022, P, S, mixRgbF(S, { r: 1, g: 1, b: 1 }, 0.6), 1950, d);
      }
      // 2 broad rounded lateral wings slightly in front
      for (const side of [-1, 1]) {
        const m = mulMat3(rotZ(side * 1.48), rotX(-0.08));
        addCuppedPetal3D(b, x, y, z + 0.02, m, r * 0.98, r * 0.80, 0.034, -0.018, P, S, { r: 1, g: 0.96, b: 1 }, 2700, d + 0.14);
      }
      // Crimson-gold labellum lip pointing downward and forward toward viewer
      const lipM = mulMat3(rotZ(Math.PI), rotX(0.48));
      addCuppedPetal3D(b, x, y - r * 0.03, z + 0.055, lipM, r * 0.46, r * 0.34, 0.04, 0.02, mulRgbF(P, 0.62), A, A, 1000, d + 0.28);
    });
    styleHint = 3;
    knotUv = [0.50, 0.24];
    bloomTint = [0.80, 0.92, 1.0];
    revealMode = 2;
    effectMode = 2;
    sparkleTint = [0.82, 0.94, 1.0];
    sparkleGain = 1.28;
    glowGain = 1.16;
    scanMode = 1;
    overlayAccent = 'rgba(176,232,255,0.48)';
    overlaySecondary = 'rgba(232,188,255,0.42)';
    dustColor = { r: 0.80, g: 0.92, b: 1.0 };
    haloColor = { r: 0.45, g: 0.72, b: 0.92 };
  } else if (template === 'lily-bouquet') {
    // Matches Screenshot 074247: incandescent white-throated magenta stargazer lilies + tall smooth vertical bud + curling crimson-pink silk-smoke ribbons
    bgMode = 4;
    addTube3D(b, [0.02, -0.94, -0.02], [0.04, -0.2, 0.04], [-0.02, 0.40, 0.14], 0.034, 0.024, mulRgbF(L, 0.72), mixRgbF(L, { r: 0.72, g: 0.86, b: 0.62 }, 0.35), 4800, 0.15);
    addTube3D(b, [0.03, -0.94, -0.02], [-0.08, -0.45, 0.04], [-0.28, -0.24, 0.10], 0.030, 0.022, mulRgbF(L, 0.72), mixRgbF(L, { r: 0.72, g: 0.86, b: 0.62 }, 0.35), 3600, 0.25);
    addTube3D(b, [0.04, -0.94, -0.02], [0.22, -0.42, 0.02], [0.36, -0.20, 0.06], 0.028, 0.020, mulRgbF(L, 0.72), mixRgbF(L, { r: 0.72, g: 0.86, b: 0.62 }, 0.35), 3400, 0.35);
    addLeaf3D(b, 0.02, -0.78, 0.0, 0.64, 0.16, 0.22, 0.2, 2.38, mulRgbF(L, 0.62), mulRgbF(L, 1.35), 4200, 0.55);
    addLeaf3D(b, 0.02, -0.58, 0.0, 0.62, 0.16, 0.22, -0.2, 0.64, mulRgbF(L, 0.62), mulRgbF(L, 1.35), 4200, 0.65);
    addLeaf3D(b, -0.02, -0.18, 0.0, 0.56, 0.15, 0.2, 0.15, 2.48, mulRgbF(L, 0.62), mulRgbF(L, 1.35), 3800, 0.75);
    addLeaf3D(b, 0.04, -0.16, 0.0, 0.54, 0.15, 0.2, -0.15, 0.72, mulRgbF(L, 0.62), mulRgbF(L, 1.35), 3800, 0.85);
    // Tall smooth ribbed vertical closed bud on lower-right
    addLathe3D(b, 0.36, -0.24, 0.26, (t) => 0.118 * Math.sin(Math.pow(t, 0.62) * Math.PI), P, mixRgbF(S, { r: 1, g: 0.96, b: 0.98 }, 0.68), 16000, 1.85, { flutes: 5 });
    // Two giant overlapping incandescent open hero stargazer lilies
    addStargazerLily3D(b, -0.28, -0.22, 0.16, 0.46, 0.16, 0.22, P, S, { r: 1, g: 0.98, b: 0.99 }, 2.0);
    addStargazerLily3D(b, 0.02, 0.40, 0.22, 0.50, 0.10, -0.12, P, S, { r: 1, g: 0.98, b: 0.99 }, 2.85);
    // Framing curling crimson-pink silk-smoke ribbons along edges (Screenshot 074247!)
    addSilkSwirlRibbon3D(b, [-0.72, -0.68, -0.05], [-0.56, -0.18, 0.0], [-0.70, 0.30, 0.02], [-0.40, 0.78, -0.02], 0.06, 6, mulRgbF(P, 0.72), S, 2.5, 130, 1.35);
    addSilkSwirlRibbon3D(b, [0.70, -0.62, -0.05], [0.56, -0.10, 0.02], [0.72, 0.36, 0.02], [0.46, 0.80, -0.02], 0.06, 6, mulRgbF(P, 0.72), S, 2.7, 130, 1.35);
    bloomTint = [1.0, 0.56, 0.78];
    revealMode = 3;
    effectMode = 3;
    sparkleTint = [1.0, 0.86, 0.94];
    sparkleGain = 1.25;
    glowGain = 1.22;
    scanMode = 0;
    overlayAccent = '#ff84b2';
    overlaySecondary = '#ffd6e6';
    dustColor = { r: 1.0, g: 0.74, b: 0.86 };
    haloColor = { r: 0.92, g: 0.32, b: 0.56 };
  } else if (template === 'lavender-bouquet') {
    // Open V-front translucent pleated organza wrap so ALL 32 lavender stems & florets bloom in front
    addWrapCone3D(b, 0, -0.44, 0.24, -0.82, 0.58, 0.09, 0.17, mulRgbF(W, 0.68), mixRgbF(S, { r: 0.9, g: 0.94, b: 1 }, 0.5), 28000, 0.45, {
      matKind: 2,
      pleatFreq: 18,
      frontDip: 0.22,
      backOffsetZ: -0.12,
    });
    const goldenLav = 2.399963229728653;
    const count = 32;
    for (let i = 0; i < count; i++) {
      const u = i / (count - 1) - 0.5;
      const spread = u * 1.18;
      const topX = Math.sin(spread) * 0.72;
      const topY = -0.10 + Math.cos(spread) * 0.84 + (b.rng.rand() - 0.5) * 0.07;
      // Keep every stem & spike cleanly in front of the organza fan
      const z = 0.04 + (1 - Math.abs(u) * 1.3) * 0.14 + (b.rng.rand() - 0.5) * 0.04;
      addTube3D(b, [u * 0.10, -0.82, 0.02], [u * 0.08, -0.42, 0.06], [topX, topY, z], 0.009, 0.007, mulRgbF(L, 0.68), L, 560, 0.2 + i * 0.035);
      // Dense rounded lavender floret whorls using Fibonacci placement (gap-free!)
      for (let r = 0; r < 12; r++) {
        const f = r / 11;
        const fx = topX + (u * 0.08 - topX) * f * 0.42;
        const fy = topY + (-0.42 - topY) * f * 0.42;
        const fz = z + (0.06 - z) * f * 0.42;
        const radBase = 0.023 + Math.sin(f * Math.PI) * 0.017;
        for (let k = 0; k < 72; k++) {
          const ang = k * goldenLav;
          const rr = Math.sqrt((k + 0.5) / 72) * radBase;
          const fyOff = ((k % 5) / 4 - 0.5) * 0.024;
          const col = mixRgbF(P, mixRgbF(S, A, 0.52), clamp01(0.25 + 0.75 * (1 - f * 0.45) * (0.5 + 0.5 * Math.sin(ang))));
          b.push(fx + Math.cos(ang) * rr, fy + fyOff, fz + Math.sin(ang) * rr, Math.cos(ang), 0.3, Math.sin(ang), col.r, col.g, col.b, 0.42 + 0.58 * (1 - f * 0.38), 0, 0, 1.3 + i * 0.07 + f * 0.45, 1.48);
        }
      }
    }
    // Crisp solid dangling gift tag cleanly in front of wrap (watertight!)
    const tagSwirl = b.makePartSwirl();
    const tagSeed = b.rng.rand();
    b.addQuadGrid(10, 8, false, (v, uu) => {
      const u = uu - 0.5;
      const isBorder = Math.abs(u) > 0.42 || v < 0.06 || v > 0.94;
      const col = isBorder ? { r: 0.92, g: 0.95, b: 1.0 } : { r: 0.78, g: 0.84, b: 0.96 };
      return mv(0.14 + u * 0.12, -0.50 - v * 0.24, 0.20, 0, 0.12, 1, col, 0.92, isBorder ? 5 : 1, 0, 3.6 + v * 0.3, tagSeed, tagSwirl);
    });
    // Sweeping ribbon tail + bow cleanly in front
    addTube3D(b, [0.06, -0.45, 0.18], [0.24, -0.66, 0.19], [0.68, -0.84, 0.10], 0.012, 0.008, R, A, 1600, 4.25, 3);
    addSatinBow3D(b, 0, -0.44, 0.18, 0.50, R, 3.8, 0.35);
    addDriftingPetals3D(b, S, P, 10);
    styleHint = 3;
    knotUv = [0.50, 0.26];
    bloomTint = [0.82, 0.68, 1.0];
    revealMode = 4;
    effectMode = 4;
    sparkleTint = [0.90, 0.84, 1.0];
    sparkleGain = 1.15;
    glowGain = 1.16;
    scanMode = 1;
    overlayAccent = 'rgba(202,168,255,0.46)';
    overlaySecondary = 'rgba(235,218,255,0.42)';
    dustColor = { r: 0.84, g: 0.72, b: 1.0 };
    haloColor = { r: 0.56, g: 0.38, b: 0.88 };
  } else if (template === 'daisy-bouquet') {
    // Video 3 EXACT match: tight bundle of 26 emerald stems, wide glossy champagne-gold satin bow, 17 white daisies with golden-orange phyllotaxis domes & cool moonlight ↔ warm dusk light sweep!
    motionMode = 'daisyLight';
    bgMode = 0;
    styleHint = 3;
    knotUv = [0.50, 0.33];
    for (let i = 0; i < 26; i++) {
      const u = i / 25 - 0.5;
      addTube3D(b, [u * 0.20, -0.84, (b.rng.rand() - 0.5) * 0.05], [u * 0.035, -0.24, 0.02], [u * 0.50, 0.36, 0.02 + (1 - Math.abs(u)) * 0.08], 0.015, 0.011, mulRgbF(L, 0.54), mulRgbF(L, 1.24), 950, 0.12 + i * 0.025);
    }
    addLeaf3D(b, -0.20, -0.06, 0.02, 0.36, 0.13, 0.18, 0.18, 2.38, mulRgbF(L, 0.54), mulRgbF(L, 1.22), 1900, 0.6);
    addLeaf3D(b, 0.20, -0.06, 0.02, 0.36, 0.13, 0.18, -0.18, 0.74, mulRgbF(L, 0.54), mulRgbF(L, 1.22), 1900, 0.66);
    addLeaf3D(b, -0.12, 0.06, 0.04, 0.30, 0.12, 0.16, 0.16, 2.22, mulRgbF(L, 0.50), mulRgbF(L, 1.18), 1600, 0.72);
    addLeaf3D(b, 0.12, 0.06, 0.04, 0.30, 0.12, 0.16, -0.16, 0.88, mulRgbF(L, 0.50), mulRgbF(L, 1.18), 1600, 0.76);
    const ds: Array<[number, number, number, number, number, number, number]> = [
      [-0.24, 0.62, 0.02, 0.20, 0.26, 0.20, 0.88], [0.00, 0.66, 0.00, 0.22, -0.02, 0.22, 0.90], [0.24, 0.60, 0.02, 0.21, -0.24, 0.18, 0.90],
      [-0.42, 0.42, 0.04, 0.20, 0.44, 0.10, 0.86], [-0.18, 0.44, 0.08, 0.23, 0.18, 0.12, 0.94], [0.08, 0.46, 0.08, 0.24, -0.08, 0.14, 0.94], [0.36, 0.40, 0.06, 0.21, -0.38, 0.10, 0.88],
      [-0.44, 0.18, 0.08, 0.20, 0.46, -0.02, 0.88], [-0.24, 0.24, 0.16, 0.24, 0.22, 0.04, 0.98], [0.02, 0.26, 0.18, 0.26, -0.02, 0.06, 1.02], [0.28, 0.22, 0.14, 0.23, -0.28, 0.02, 0.94], [0.44, 0.16, 0.08, 0.19, -0.44, -0.04, 0.86],
      [-0.30, 0.00, 0.14, 0.21, 0.34, -0.08, 0.92], [-0.10, 0.04, 0.22, 0.24, 0.10, -0.04, 0.98], [0.16, 0.02, 0.22, 0.23, -0.14, -0.06, 0.96], [0.32, -0.04, 0.14, 0.20, -0.36, -0.10, 0.90],
      [0.02, 0.12, 0.28, 0.27, 0.02, 0.04, 1.08], // Hero center daisy
    ];
    ds.forEach(([x, y, z, r, yaw, pitch, dim], i) => {
      addDaisy3D(b, x, y, z, r, yaw, pitch, S, P, 0.85 + i * 0.18, dim);
    });
    // Wide glossy champagne-gold satin ribbon bow (Video 3 centerpiece!)
    const goldBow = { r: 0.92, g: 0.72, b: 0.44 };
    addSatinBow3D(b, 0, -0.24, 0.19, 1.12, goldBow, 3.4, 0.56);
    addDriftingPetals3D(b, { r: 0.98, g: 0.96, b: 0.90 }, { r: 0.88, g: 0.76, b: 0.54 }, 14);
    bloomTint = [1.0, 0.90, 0.72];
    revealMode = 5;
    effectMode = 5;
    sparkleTint = [1.0, 0.96, 0.84];
    sparkleGain = 1.08;
    glowGain = 1.12;
    scanMode = 0;
    overlayAccent = 'rgba(255,226,158,0.45)';
    overlaySecondary = 'rgba(205,228,255,0.42)';
    dustColor = { r: 1.0, g: 0.90, b: 0.68 };
  } else if (template === 'peony-vase') {
    // EXACT port of peony_bouquet.py layout & palette: tilted left knot, 4 HUGE coral-crimson peonies,
    // 24 lilac-magenta filler blossoms, 7 woody pink/ivory bud sprigs, angular PAPER_BACK + PAPER_FRONT + SKIRT + APRON,
    // 6 serrated leaves, lush satin pink bow with waving ribbon tails, 32 drifting pink petals & 6 fluttering butterflies!
    motionMode = 'peonyButterflies';
    bgMode = 0;
    styleHint = 1;
    bloomTint = [1.0, 0.62, 0.60]; // exact peony_bouquet.py BLOOM_TINT

    // Helper mapping peony_bouquet.py coordinates (centered at CAMERA_CENTER=(388,795), FRAME_WIDTH=690) into WebGL world space
    const mapPx = (px: number, py: number): [number, number] => [
      ((px - 388.0) / 380.0),
      ((795.0 - py) / 415.0) - 0.04,
    ];
    const [kx, ky] = mapPx(243.0, 965.0);
    const knot: [number, number, number] = [kx, ky, -0.02];
    knotUv = [clamp01(0.5 + kx * 0.44), clamp01(0.5 + ky * 0.42)];

    // Exact PAPER_BACK angular folded blush-kraft sheets
    addPaperSheet3D(b, knot, [mapPx(282, 575), mapPx(358, 448), mapPx(438, 453), mapPx(476, 570)], { r: 0.69, g: 0.41, b: 0.38 }, { r: 0.96, g: 0.70, b: 0.64 }, -0.20, 0.62, 0.18, 7);
    addPaperSheet3D(b, knot, [mapPx(226, 640), mapPx(245, 578), mapPx(278, 508), mapPx(345, 548)], { r: 0.59, g: 0.41, b: 0.38 }, { r: 0.91, g: 0.75, b: 0.68 }, -0.18, 0.56, 0.22, 7);
    addPaperSheet3D(b, knot, [mapPx(480, 620), mapPx(600, 648), mapPx(687, 642), mapPx(590, 742), mapPx(540, 830)], { r: 0.54, g: 0.38, b: 0.41 }, { r: 0.95, g: 0.82, b: 0.82 }, -0.16, 0.58, 0.26, 7);
    addPaperSheet3D(b, knot, [mapPx(222, 650), mapPx(262, 590), mapPx(400, 560), mapPx(530, 640), mapPx(548, 790)], { r: 0.33, g: 0.12, b: 0.12 }, { r: 0.66, g: 0.30, b: 0.27 }, -0.12, 0.38, 0.30, 7);

    // Exact PAPER_SKIRT & PAPER_APRON below knot
    addPaperSheet3D(b, knot, [mapPx(200, 946), mapPx(135, 998), mapPx(95, 1045), mapPx(90, 1075), mapPx(116, 1142), mapPx(190, 1157), mapPx(245, 1132), mapPx(279, 1078), mapPx(274, 985)], { r: 0.53, g: 0.36, b: 0.38 }, { r: 0.94, g: 0.74, b: 0.73 }, -0.10, 0.54, 0.34, 6);
    addPaperSheet3D(b, knot, [mapPx(206, 957), mapPx(150, 1003), mapPx(134, 1062), mapPx(196, 1078), mapPx(236, 1050), mapPx(266, 1010)], { r: 0.70, g: 0.41, b: 0.42 }, { r: 0.98, g: 0.75, b: 0.74 }, 0.08, 0.58, 0.38, 5);

    // Exact LOWER_STEMS splayed cleanly down-left
    const lowStems: Array<[number, number, number, number, number, number]> = [
      [244, 968, 212, 1060, 120, 1160],
      [240, 968, 222, 1060, 180, 1139],
      [246, 968, 222, 1040, 174, 1108],
      [249, 968, 238, 1040, 212, 1108],
    ];
    lowStems.forEach(([x0, y0, x1, y1, x2, y2], i) => {
      const p0 = mapPx(x0, y0), p1 = mapPx(x1, y1), p2 = mapPx(x2, y2);
      addTube3D(b, [p0[0], p0[1], 0.02], [p1[0], p1[1], 0.02], [p2[0], p2[1], 0.01], 0.016, 0.013, { r: 0.15, g: 0.17, b: 0.09 }, { r: 0.49, g: 0.53, b: 0.30 }, 720, 0.28 + i * 0.03);
    });

    // Exact 7 branching woody SPRIGS tipped with pink/ivory buds
    const sprigs: Array<[number, number, number, number, number, boolean]> = [
      [350, 585, 282, 452, 7, false], [385, 560, 352, 462, 8, true],
      [262, 615, 178, 528, 7, false], [440, 520, 404, 440, 5, true],
      [488, 560, 478, 462, 6, true], [500, 560, 556, 478, 7, true],
      [560, 640, 634, 566, 7, false],
    ];
    sprigs.forEach(([sx0, sy0, sx2, sy2, tw, isPink], i) => {
      const p0 = mapPx(sx0, sy0), p2 = mapPx(sx2, sy2);
      addSprig3D(b, [p0[0], p0[1], 0.02], [p2[0], p2[1], 0.04], tw, isPink ? { r: 0.66, g: 0.20, b: 0.25 } : { r: 1, g: 0.66, b: 0.68 }, isPink ? { r: 1, g: 0.66, b: 0.68 } : { r: 1, g: 0.91, b: 0.89 }, 0.62 + i * 0.05, 0.030);
    });

    // Exact 6 serrated green LEAVES
    const leafSpecs: Array<[number, number, number, number]> = [
      [322, 850, 258, 806], [338, 800, 352, 712], [300, 830, 292, 716],
      [400, 800, 486, 790], [440, 720, 480, 648], [350, 820, 372, 742],
    ];
    leafSpecs.forEach(([lx0, ly0, lx2, ly2], i) => {
      const p0 = mapPx(lx0, ly0), p2 = mapPx(lx2, ly2);
      const ang = Math.atan2(p2[1] - p0[1], p2[0] - p0[0]);
      addLeaf3D(b, p0[0], p0[1], 0.08, Math.hypot(p2[0] - p0[0], p2[1] - p0[1]) * 1.15, 0.12, 0.18, 0.16, ang, { r: 0.13, g: 0.21, b: 0.16 }, { r: 0.58, g: 0.66, b: 0.48 }, 1800, 0.65 + i * 0.05, true);
    });

    // Exact lilac-magenta FILLERS nestled snugly between the 4 hero peonies
    const fillerCoords: Array<[number, number, number]> = [
      [496, 689, 0.068], [523, 713, 0.072], [505, 736, 0.064], [480, 715, 0.060],
      [538, 738, 0.058], [515, 757, 0.055], [478, 745, 0.055], [495, 769, 0.050],
      [534, 700, 0.056], [453, 641, 0.056], [466, 654, 0.048], [440, 655, 0.045],
      [353, 773, 0.062], [371, 793, 0.060], [389, 811, 0.056], [358, 805, 0.050],
      [401, 796, 0.050], [342, 750, 0.048], [282, 691, 0.045], [297, 710, 0.050],
      [285, 743, 0.048], [309, 768, 0.050], [301, 785, 0.045], [418, 813, 0.050],
    ];
    fillerCoords.forEach(([fx, fy, fs], i) => {
      const [px, py] = mapPx(fx, fy);
      const sw = b.makePartSwirl();
      const sd = b.rng.rand();
      const ph = i * 1.1;
      for (let k = 0; k < 4; k++) {
        const ka = ph + (k / 4) * Math.PI * 2;
        const pM = mulMat3(rotZ(ka), rotX(0.32));
        addCuppedPetal3D(b, px, py, 0.14, pM, fs, fs * 0.62, 0.015, 0.008, { r: 0.45, g: 0.20, b: 0.36 }, { r: 0.94, g: 0.73, b: 0.84 }, { r: 1, g: 0.89, b: 0.84 }, 90, 0.8 + i * 0.03, false, 0, 1.3);
      }
      b.addQuadGrid(4, 6, false, (r, v) => {
        const a = v * Math.PI * 2;
        return mv(px + Math.cos(a) * r * fs * 0.24, py + Math.sin(a) * r * fs * 0.24, 0.16, 0, 0, 1, { r: 0.93, g: 0.44, b: 0.26 }, 0.9, 4, 0, 0.9 + i * 0.03, sd, sw);
      });
    });

    // Exact 4 HUGE plush 6-layer ruffled peonies matching peony_bouquet.py FLOWERS!
    const peoSpecs: Array<[number, number, number, number, number, number, number]> = [
      [424.22, 551.57, 0.31, 0.06, -0.42, 0.4, 1.02],
      [306.33, 621.40, 0.31, -0.16, -0.62, 1.9, 1.00],
      [537.57, 613.53, 0.32, 0.74, -0.30, 3.1, 1.02],
      [416.65, 714.91, 0.33, 0.46, 0.02, 5.0, 1.08], // Hero front peony
    ];
    peoSpecs.forEach(([fx, fy, sz, tx, ty, sp, dim], i) => {
      const [px, py] = mapPx(fx, fy);
      const z = i === 3 ? 0.24 : i === 2 ? 0.16 : 0.14;
      addTube3D(b, [kx + 0.02, ky + 0.02, 0.03], [(kx + px) * 0.5, (ky + py) * 0.5, 0.04], [px, py - 0.06, z - 0.05], 0.017, 0.013, { r: 0.15, g: 0.17, b: 0.09 }, { r: 0.49, g: 0.53, b: 0.30 }, 860, 0.45 + i * 0.05);
      addPeony3D(b, px, py, z, sz, tx, ty, sp, P, S, A, 0.90 + i * 0.28, dim);
    });

    // Exact PAPER_FRONT diagonal blush wrapping collars framing the blooms cleanly below
    addPaperSheet3D(b, knot, [mapPx(300, 972), mapPx(355, 977), mapPx(470, 905), mapPx(582, 822), mapPx(566, 792), mapPx(420, 845)], { r: 0.52, g: 0.36, b: 0.39 }, { r: 0.87, g: 0.70, b: 0.71 }, 0.18, 0.52, 2.3, 6);
    addPaperSheet3D(b, knot, [mapPx(254, 806), mapPx(306, 832), mapPx(318, 822), mapPx(573, 730), mapPx(598, 780), mapPx(560, 806)], { r: 0.57, g: 0.42, b: 0.44 }, { r: 0.93, g: 0.77, b: 0.77 }, 0.17, 0.56, 2.4, 6);
    addPaperSheet3D(b, knot, [mapPx(197, 925), mapPx(161, 820), mapPx(181, 700), mapPx(165, 601), mapPx(262, 584)], { r: 0.74, g: 0.31, b: 0.28 }, { r: 1.0, g: 0.77, b: 0.70 }, 0.16, 0.64, 2.5, 6);

    // Lush hot-pink satin bow tied cleanly at tilted knot (peony_bouquet.py RIBBON_BODY)
    addSatinBow3D(b, knot[0], knot[1], 0.24, 0.98, { r: 0.89, g: 0.43, b: 0.60 }, 3.0, 0.52);

    // 6 tiny delicate fluttering pink/peach butterflies floating above the tilted crown!
    const miniBfly: Array<[number, number, number, number]> = [
      [-0.36, 0.68, 0.20, 0.082],
      [0.24, 0.74, 0.18, 0.078],
      [0.52, 0.48, 0.22, 0.072],
      [-0.50, 0.34, 0.20, 0.068],
      [0.06, 0.58, 0.26, 0.062],
      [-0.14, 0.80, 0.14, 0.060],
    ];
    anchors = new Float32Array(21);
    miniBfly.forEach(([bx, by, bz, sc], idx) => {
      anchors![idx * 3] = bx;
      anchors![idx * 3 + 1] = by;
      anchors![idx * 3 + 2] = bz;
      addTinyFlutterButterfly3D(b, bx, by, bz, sc, idx + 1, { r: 1.0, g: 0.88, b: 0.86 }, { r: 0.96, g: 0.54, b: 0.68 }, 2.1 + idx * 0.25);
    });
    addDriftingPetals3D(b, { r: 1.0, g: 0.68, b: 0.68 }, { r: 0.93, g: 0.36, b: 0.42 }, 32);
    haloColor = { r: 0.96, g: 0.46, b: 0.52 };
  } else if (template === 'sakura-branch') {
    // Matches moonlit_sakura.py: 5-octave cratered moon upper-left + wind-leaning woody stems + clear pleated cellophane wrap + violet forked bow + notched 20-stamen sakura dome!
    bgMode = 5;
    styleHint = 0;
    bloomTint = [1.0, 0.70, 0.74];
    knotUv = [0.54, 0.25];
    const mcx = -0.28, mcy = 0.48, mcz = -0.46, mr = 0.36;
    // Watertight 5-octave cratered rose-taupe moon upper-left (zero pinholes!)
    const moonFreqs: Array<[number, number]> = [[1.6, 1.0], [3.1, 0.6], [6.3, 0.34], [12.7, 0.20], [25.0, 0.10]];
    const mSwirl = b.makePartSwirl(0.4, 1.0);
    const mSeed = b.rng.rand();
    b.addQuadGrid(28, 48, false, (rf, vf) => {
      const a = vf * Math.PI * 2;
      const r = rf * mr;
      const lx = Math.cos(a) * rf;
      const ly = Math.sin(a) * rf;
      const depth = Math.sqrt(Math.max(0, 1 - lx * lx - ly * ly));
      const u = lx / (0.55 + 0.45 * depth);
      const v = ly / (0.55 + 0.45 * depth);
      let sea = 0;
      for (const [freq, wt] of moonFreqs) {
        sea += wt * Math.sin(freq * (u * 0.8 + v * 0.6) * 2 + 0.5 + 1.3 * Math.sin(freq * (v * 0.8 - u * 0.6) * 1.3 - 0.7));
      }
      const maria = smoothstep(-0.25, 1.35, sea);
      const lit = 0.68 * (0.76 + 0.24 * depth) * (1.0 - 0.20 * (lx + ly));
      const rim = 0.26 * Math.exp(-Math.pow((1 - rf) / 0.045, 2)) * smoothstep(-0.3, 0.9, -(lx + ly));
      const baseCol = mixRgbF({ r: 1.0, g: 0.85, b: 0.80 }, { r: 0.64, g: 0.44, b: 0.52 }, 0.78 * maria);
      const col = mulRgbF(baseCol, lit + rim);
      return mv(mcx + lx * mr, mcy + ly * mr, mcz + depth * mr * 0.55, lx, ly, depth, col, 0.54 + 0.46 * depth, rim > 0.12 ? 5 : 0, 6, 0.15 + rf * 0.5, mSeed, mSwirl);
    });
    // Woody dark-brown cherry branches with gentle wind lean visible through clear wrap
    for (let i = 0; i < 14; i++) {
      const u = i / 13 - 0.5;
      addTube3D(b, [u * 0.18 + 0.18, -0.84, 0.02], [u * 0.08 + 0.10, -0.44, 0.05], [u * 0.44 - 0.02, 0.28, 0.08 + (1 - Math.abs(u)) * 0.06], 0.011, 0.008, { r: 0.24, g: 0.15, b: 0.14 }, { r: 0.44, g: 0.30, b: 0.28 }, 620, 0.65);
    }
    // Subtle dark olive-copper leaves peeking out from the sakura dome
    addLeaf3D(b, -0.34, 0.34, 0.04, 0.26, 0.11, 0.18, 0.14, 2.55, { r: 0.29, g: 0.26, b: 0.22 }, { r: 0.61, g: 0.42, b: 0.34 }, 1400, 1.2, false);
    addLeaf3D(b, 0.30, 0.24, 0.04, 0.24, 0.10, 0.18, -0.14, 0.55, { r: 0.29, g: 0.26, b: 0.22 }, { r: 0.61, g: 0.42, b: 0.34 }, 1300, 1.25, false);
    // Glossy clear pleated cellophane open V-wrap tilted gently right
    addWrapCone3D(b, 0.10, -0.44, 0.08, -0.60, 0.44, 0.09, 0.13, { r: 0.62, g: 0.54, b: 0.58 }, { r: 0.95, g: 0.90, b: 0.96 }, 18000, 1.15, {
      matKind: 2,
      pleatFreq: 20,
      tiltZ: 0.18,
      frontDip: 0.22,
      backOffsetZ: -0.08,
    });
    // Airy rounded dome of 21 exact notched 20-stamen sakura blossoms
    const blossoms: Array<[number, number, number, number]> = [
      [-0.24, 0.58, 0.10, 0.135], [-0.02, 0.56, 0.12, 0.14], [0.18, 0.52, 0.10, 0.13],
      [-0.38, 0.44, 0.12, 0.135], [0.34, 0.38, 0.08, 0.125], [-0.18, 0.38, 0.16, 0.145],
      [0.02, 0.40, 0.18, 0.145], [0.20, 0.30, 0.16, 0.135], [-0.34, 0.26, 0.14, 0.13],
      [-0.12, 0.22, 0.20, 0.145], [0.08, 0.20, 0.20, 0.14], [0.38, 0.18, 0.10, 0.12],
      [-0.40, 0.08, 0.12, 0.125], [-0.20, 0.06, 0.18, 0.135], [0.02, 0.08, 0.18, 0.13],
      [0.24, 0.06, 0.16, 0.125], [-0.30, -0.08, 0.16, 0.12], [-0.10, -0.06, 0.18, 0.125],
      [0.10, -0.06, 0.18, 0.125], [-0.04, 0.28, 0.24, 0.135], [0.16, 0.12, 0.22, 0.125],
    ];
    blossoms.forEach(([x, y, z, r], i) => addSakura3D(b, x, y, z, r, i * 0.42, P, S, 1.7 + i * 0.16, 520));
    addSatinBow3D(b, 0.10, -0.44, 0.18, 0.88, { r: 0.43, g: 0.35, b: 0.62 }, 4.4, 0.44);
    addDriftingPetals3D(b, S, P, 24);
  } else if (template === 'lotus-pond') {
    motionMode = 'pond';
    // Moonlit pond concentric ripple surface (watertight!)
    const pondSwirl = b.makePartSwirl();
    const pondSeed = b.rng.rand();
    b.addQuadGrid(26, 48, false, (rf, vf) => {
      const a = vf * Math.PI * 2;
      const r = rf * 0.92;
      const ring = 0.5 + 0.5 * Math.sin(r * 24);
      const col = mixRgbF({ r: 0.06, g: 0.18, b: 0.20 }, mulRgbF(mixRgbF(L, A, 0.35), 0.78), ring * (1 - r * 0.55));
      return mv(Math.cos(a) * r, -0.26 + Math.sin(a) * r * 0.32, Math.sin(a) * r * 0.65 - 0.1, 0, 1, 0.2, col, 0.52 + 0.48 * ring, ring > 0.82 ? 1 : 0, 8, 0.2 + r * 0.9, pondSeed, pondSwirl);
    });
    // 3 notched waxy lily pads (watertight!)
    for (const [px, py, pz, rx, ry, na] of [[-0.44, -0.24, 0.04, 0.28, 0.11, 0.4], [0.44, -0.18, 0.02, 0.26, 0.10, 2.7], [0.0, -0.34, 0.14, 0.38, 0.14, -0.7]]) {
      const lpSwirl = b.makePartSwirl();
      const lpSeed = b.rng.rand();
      b.addQuadGrid(10, 26, false, (r, vf) => {
        const rawA = 0.18 + vf * (Math.PI * 2 - 0.36);
        const a = na + rawA;
        const col = mixRgbF(mulRgbF(L, 0.60), mulRgbF(L, 1.32), r * 0.82);
        return mv(px + Math.cos(a) * rx * r, py + Math.sin(a) * ry * r, pz + Math.sin(a) * 0.06, 0, 1, 0.3, col, 0.46 + 0.54 * r, r > 0.92 ? 1 : 0, 0, 0.9 + r * 0.5, lpSeed, lpSwirl);
      });
    }
    // Symmetrical 4-tier Sacred Pink-Ivory Lotus Bloom using exact rotY(a) * rotX(tilt)
    const tiers: Array<[number, number, number, number, number]> = [
      [10, 0.11, 0.36, 1.12, 0.0],
      [9, 0.08, 0.39, 0.82, 0.35],
      [8, 0.055, 0.36, 0.52, 0.18],
      [6, 0.032, 0.30, 0.26, 0.52],
    ];
    tiers.forEach(([n, rad, h, tilt, phase], tierIdx) => {
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + phase;
        const pm = mulMat3(rotY(a), rotX(tilt));
        addCuppedPetal3D(
          b,
          Math.sin(a) * rad,
          -0.22 + tierIdx * 0.015,
          Math.cos(a) * rad + 0.10,
          pm, h, h * 0.48, 0.048, 0.024,
          P, S, { r: 1, g: 0.96, b: 0.98 }, 1950, 1.7 + tierIdx * 0.35 + k * 0.05
        );
      }
    });
    // Dense Fibonacci golden stamen crown nestled inside the inner petals
    const goldenStamen = 2.399963229728653;
    for (let i = 0; i < 2400; i++) {
      const a = i * goldenStamen;
      const r = Math.sqrt((i + 0.5) / 2400) * 0.115;
      b.push(Math.cos(a) * r, -0.05 + Math.cos((r / 0.115) * Math.PI * 0.5) * 0.07, Math.sin(a) * r + 0.10, 0, 1, 0.25, A.r, A.g, A.b, 1.0, 4, 0, 3.6 + (r / 0.115) * 0.45, 1.5);
    }
    addDriftingPetals3D(b, S, A, 10);
    styleHint = 3;
    knotUv = [0.50, 0.34];
    bloomTint = [0.56, 0.96, 0.90];
    revealMode = 6;
    effectMode = 6;
    sparkleTint = [0.76, 1.0, 0.92];
    sparkleGain = 1.18;
    glowGain = 1.16;
    scanMode = 3;
    overlayAccent = 'rgba(130,248,220,0.46)';
    overlaySecondary = 'rgba(255,224,158,0.42)';
    dustColor = { r: 0.66, g: 0.96, b: 0.88 };
    haloColor = { r: 0.22, g: 0.68, b: 0.64 };
  } else if (template === 'nebula-rose') {
    motionMode = 'dome';
    // Walnut wood pedestal base + brass rim
    addLathe3D(b, 0, -0.78, -0.60, (t) => 0.48 - t * 0.03, { r: 0.16, g: 0.08, b: 0.04 }, { r: 0.44, g: 0.26, b: 0.14 }, 14000, 0.25);
    addLathe3D(b, 0, -0.60, -0.58, () => 0.46, R, { r: 1.0, g: 0.88, b: 0.58 }, 2800, 0.5, { matKind: 3 });
    // Floating enchanted hero rose (group 9)
    addTube3D(b, [0, -0.58, 0], [-0.04, -0.22, 0.02], [0.0, 0.06, 0.02], 0.022, 0.016, mulRgbF(L, 0.7), L, 2800, 0.9, 0, 9);
    addLeaf3D(b, -0.02, -0.32, 0.02, 0.30, 0.14, 0.2, 0.2, 2.35, mulRgbF(L, 0.6), mulRgbF(L, 1.3), 2400, 1.2, true, 9);
    addLeaf3D(b, 0.02, -0.38, 0.02, 0.28, 0.13, 0.2, -0.2, 0.75, mulRgbF(L, 0.6), mulRgbF(L, 1.3), 2200, 1.3, true, 9);
    addRose3D(b, 0, 0.14, 0.04, 0.34, P, S, A, 34, 1100, 1.6, { tiltX: 0.15, tendrils: 10, group: 9, warmCore: true });
    // Fallen crimson petals on walnut base
    for (const [px, pz] of [[-0.22, 0.14], [-0.08, 0.22], [0.16, 0.18], [0.24, -0.08]]) {
      addCuppedPetal3D(b, px, -0.58, pz, makeEuler(1.3, px * 6, 0.2), 0.12, 0.08, 0.02, 0, mulRgbF(P, 0.6), P, S, 550, 2.4);
    }
    // Translucent crystal bell dome
    addLathe3D(b, 0, -0.58, 0.68, (t) => (t < 0.66 ? 0.44 : 0.44 * Math.sqrt(Math.max(0, 1 - Math.pow((t - 0.66) / 0.34, 2)))), { r: 0.95, g: 0.90, b: 0.82 }, { r: 1, g: 1, b: 1 }, 26000, 3.6, { matKind: 2 });
    knotUv = [0.50, 0.28];
    bloomTint = [1.0, 0.68, 0.56];
    revealMode = 7;
    effectMode = 7;
    sparkleTint = [1.0, 0.88, 0.62];
    sparkleGain = 1.24;
    glowGain = 1.20;
    scanMode = 1;
    overlayAccent = 'rgba(255,214,132,0.48)';
    overlaySecondary = 'rgba(255,140,175,0.42)';
    dustColor = { r: 1.0, g: 0.84, b: 0.46 };
    haloColor = { r: 0.86, g: 0.34, b: 0.44 };
  } else if (template === 'heart') {
    // Solid watertight 3D heart cushion + velvet roses + leaf bed + satin bow
    const hSwirl = b.makePartSwirl();
    const hSeed = b.rng.rand();
    b.addQuadGrid(14, 40, false, (u, v) => {
      const t = v * Math.PI * 2;
      const hx = 16 * Math.pow(Math.sin(t), 3) * 0.036 * u;
      const hy = (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * 0.036 * u + 0.10;
      const hz = -0.10 + (1 - u * u) * 0.16;
      return mv(hx, hy, hz, 0, 0, 1, { r: L.r * 0.44, g: L.g * 0.54, b: L.b * 0.44 }, 0.35 + 0.55 * (1 - u), 0, 0, 0.2 + u * 0.7, hSeed, hSwirl);
    });
    let idx = 0;
    for (let y = -0.34; y <= 0.44; y += 0.16) {
      for (let x = -0.54; x <= 0.54; x += 0.18) {
        const nx = x / 0.48;
        const ny = (y - 0.08) / 0.46;
        const f = Math.pow(nx * nx + ny * ny - 1, 3) - nx * nx * Math.pow(ny, 3);
        if (f < 0.06) {
          addRose3D(b, x + (b.rng.rand() - 0.5) * 0.03, y + (b.rng.rand() - 0.5) * 0.03, 0.06 + (1 - Math.hypot(nx, ny)) * 0.08, 0.125 + b.rng.rand() * 0.025, P, S, A, 16, 175, 1.0 + idx * 0.12, { warmCore: idx % 2 === 0 });
          idx++;
        }
      }
    }
    addSatinBow3D(b, 0, -0.52, 0.12, 0.85, R, 4.4, 0.36);
    addDriftingPetals3D(b, S, P, 16);
    knotUv = [0.50, 0.24];
    bloomTint = [1.0, 0.52, 0.66];
    revealMode = 8;
    effectMode = 8;
    sparkleTint = [1.0, 0.80, 0.88];
    sparkleGain = 1.18;
    glowGain = 1.18;
    scanMode = 0;
    overlayAccent = 'rgba(255,140,175,0.48)';
    overlaySecondary = 'rgba(255,212,188,0.40)';
    dustColor = { r: 1.0, g: 0.68, b: 0.78 };
    haloColor = { r: 0.92, g: 0.26, b: 0.42 };
  } else if (template === 'lantern') {
    motionMode = 'lantern';
    bgMode = 6;
    anchors = new Float32Array([
      -0.44, 0.96, 0,
      0.0, 0.96, 0,
      0.44, 0.96, 0,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    // Glowing sculpted 3D crescent moon (watertight static group 6)
    const crSwirl = b.makePartSwirl(0.3, 0.8);
    const crSeed = b.rng.rand();
    b.addQuadGrid(8, 30, false, (rf, vf) => {
      const a = -1.25 + vf * 4.55;
      const outerR = 0.22;
      const innerR = 0.11 + 0.09 * Math.sin(vf * Math.PI);
      const r = innerR + (outerR - innerR) * rf;
      const mx = 0.44 + Math.cos(a) * r;
      const my = 0.58 + Math.sin(a) * r;
      const mz = -0.25 + Math.sqrt(Math.max(0, outerR * outerR - r * r * 0.6)) * 0.35;
      return mv(mx, my, mz, 0, 0, 1, { r: 1.0, g: 0.93, b: 0.72 }, 0.95, 4, 6, 0.2 + rf * 0.5, crSeed, crSwirl);
    });
    // 3 ornate brass & amber glass hanging oriental lanterns
    const lanterns: Array<[number, number, number, number]> = [
      [-0.44, 0.04, 0.84, 1],
      [0.0, -0.18, 1.12, 2],
      [0.44, 0.08, 0.80, 3],
    ];
    for (const [lx, ly, sc, grp] of lanterns) {
      // Brass hanging chain
      addTube3D(b, [lx, 0.96, 0], [lx, (0.96 + ly + 0.22 * sc) * 0.5, 0], [lx, ly + 0.22 * sc, 0], 0.008 * sc, 0.008 * sc, R, A, 1200, 0.25, 3, grp);
      // Ornate dome cap
      addLathe3D(b, lx, ly + 0.12 * sc, ly + 0.28 * sc, (t) => (0.14 * sc) * Math.cos(t * Math.PI * 0.5), { r: 0.48, g: 0.30, b: 0.10 }, R, 7500, 0.9 + grp * 0.3, { matKind: 3, flutes: 8, group: grp });
      // Luminous amber stained glass chamber
      addLathe3D(b, lx, ly - 0.16 * sc, ly + 0.12 * sc, () => 0.125 * sc, P, S, 13000, 1.6 + grp * 0.3, { matKind: 4, group: grp });
      // Filigree brass ribs
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        addTube3D(b, [lx + Math.cos(a) * 0.132 * sc, ly - 0.16 * sc, Math.sin(a) * 0.132 * sc], [lx + Math.cos(a) * 0.14 * sc, ly - 0.02 * sc, Math.sin(a) * 0.14 * sc], [lx + Math.cos(a) * 0.132 * sc, ly + 0.12 * sc, Math.sin(a) * 0.132 * sc], 0.009 * sc, 0.009 * sc, { r: 0.28, g: 0.16, b: 0.05 }, R, 420, 1.8 + grp * 0.2, 3, grp);
      }
      // Flickering flame core
      for (let i = 0; i < 1200; i++) {
        const u = b.rng.rand();
        const a = b.rng.rand() * Math.PI * 2;
        const r = Math.sin(u * Math.PI) * 0.03 * sc;
        b.push(lx + Math.cos(a) * r, ly - 0.06 * sc + u * 0.12 * sc, Math.sin(a) * r, 0, 0.4, 1, 1.0, 0.98, 0.85, 1.0, 4, grp, 2.2, 1.5);
      }
      // Brass pedestal base & tassel
      addLathe3D(b, lx, ly - 0.22 * sc, ly - 0.16 * sc, (t) => (0.09 + t * 0.05) * sc, { r: 0.35, g: 0.22, b: 0.07 }, R, 4500, 1.4, { matKind: 3, group: grp });
      addTube3D(b, [lx, ly - 0.22 * sc, 0], [lx, ly - 0.34 * sc, 0], [lx, ly - 0.44 * sc, 0], 0.015 * sc, 0.006 * sc, A, R, 900, 2.5, 1, grp);
    }
    swayAmp = 0.012;
    yawAmp = 0.06;
    knotUv = [0.50, 0.52];
    bloomTint = [1.0, 0.78, 0.38];
    revealMode = 9;
    effectMode = 9;
    sparkleTint = [1.0, 0.88, 0.56];
    sparkleGain = 1.22;
    glowGain = 1.24;
    scanMode = 2;
    overlayAccent = 'rgba(255,212,118,0.52)';
    overlaySecondary = 'rgba(255,148,54,0.42)';
    dustColor = { r: 1.0, g: 0.82, b: 0.42 };
    haloColor = { r: 0.96, g: 0.62, b: 0.18 };
  } else {
    // 'butterfly' — Matches butterfly_blossoms.py: arching sakura sprigs + spline-curved butterflies with scalloped edges, radial veins, cell arcs, jewel spots & sparkling flight trails!
    motionMode = 'butterflySwarm';
    bgMode = 6;
    styleHint = 4;
    knotUv = [0.50, 0.50];
    addTube3D(b, [-0.95, -0.78, -0.08], [-0.36, -0.44, -0.02], [0.16, -0.34, 0.0], 0.028, 0.012, mulRgbF(P, 0.28), mixRgbF(S, A, 0.4), 5200, 0.2, 3);
    addTube3D(b, [0.95, -0.80, -0.08], [0.42, -0.48, -0.02], [-0.04, -0.36, 0.0], 0.028, 0.012, mulRgbF(P, 0.28), mixRgbF(S, A, 0.4), 5200, 0.3, 3);
    for (const [bx, by] of [[-0.64, -0.60], [-0.36, -0.46], [-0.10, -0.38], [0.18, -0.40], [0.46, -0.52], [0.70, -0.66]]) {
      addSakura3D(b, bx, by, 0.04, 0.10, bx * 3, P, S, 0.8 + Math.abs(bx), 340);
    }
    const swarm: Array<[number, number, number, number]> = [
      [0.0, 0.24, 0.16, 0.38], [-0.42, 0.02, 0.06, 0.26], [0.42, 0.08, 0.08, 0.28],
      [-0.30, 0.48, -0.04, 0.22], [0.32, 0.44, -0.04, 0.22], [0.02, -0.10, 0.12, 0.20],
      [-0.56, -0.22, 0.04, 0.18],
    ];
    // Exact butterfly_blossoms.py wing color harmony (warm heart -> iridescent tip)
    const wingHeart = mixRgbF(A, { r: 1.0, g: 0.77, b: 0.49 }, 0.55);
    const wingWarm = mixRgbF(S, { r: 1.0, g: 0.84, b: 0.66 }, 0.35);
    const wingCool = mixRgbF(P, { r: 0.80, g: 0.84, b: 0.96 }, 0.38);
    anchors = new Float32Array(21);
    swarm.forEach(([bx, by, bz, sc], idx) => {
      const grp = idx + 1;
      anchors![idx * 3] = bx;
      anchors![idx * 3 + 1] = by;
      anchors![idx * 3 + 2] = bz;
      // Exact watertight scalloped radial-vein wings with discal cell arc & jewel spots
      const veinStopsFore = [0.08, 0.22, 0.35, 0.48, 0.61, 0.74, 0.88];
      const veinStopsHind = [0.10, 0.25, 0.40, 0.55, 0.70, 0.86];
      const wSwirl = b.makePartSwirl();
      const wSeed = b.rng.rand();
      for (const side of [-1, 1]) {
        for (const isUpper of [true, false]) {
          const veins = isUpper ? veinStopsFore : veinStopsHind;
          const uRows = isUpper ? 22 : 16;
          const vCols = isUpper ? 28 : 22;
          b.addQuadGrid(uRows, vCols, false, (rr, t) => {
            const r = 0.03 + 0.97 * rr;
            const ang = isUpper ? t * 1.48 - 0.14 : -t * 1.38 - 0.12;
            const baseR = isUpper ? 0.95 + 0.26 * Math.sin(Math.pow(t, 0.82) * Math.PI) : 0.66 + 0.20 * Math.sin(t * Math.PI);
            const scallop = 1 - 0.032 * Math.abs(Math.sin(Math.PI * veins.length * t)) * smoothstep(0.1, 0.3, t);
            const wx = bx + side * Math.cos(ang) * baseR * scallop * r * sc;
            const wy = by + Math.sin(ang) * baseR * scallop * r * sc;
            const wz = bz + Math.sin(r * Math.PI) * 0.06 * sc;

            let veinHit = 0;
            for (const vs of veins) {
              const vc = vs + 0.035 * Math.sin(Math.PI * r);
              veinHit = Math.max(veinHit, Math.exp(-Math.pow((t - vc) * r / 0.018, 2)) * smoothstep(0.05, 0.20, r));
            }
            const cellArc = 0.52 + 0.05 * Math.sin(3 * Math.PI * t);
            const cellHit = 0.8 * Math.exp(-Math.pow((r - cellArc) / 0.020, 2)) * (Math.abs(t - 0.5) < 0.40 ? 1 : 0);
            const isVein = Math.max(veinHit, cellHit) > 0.52;
            const isRim = r > 0.945;
            const band = smoothstep(0.70, 0.84, r) * (1 - smoothstep(0.90, 0.96, r));
            const spots = Math.exp(-Math.pow((r - 0.87) / 0.042, 2)) * Math.pow(Math.max(0, Math.sin(Math.PI * (veins.length + 1) * t)), 4);

            const outer = mixRgbF(wingCool, wingWarm, idx % 2 === 0 ? 0.65 : 0.35);
            let col = mixRgbF(wingHeart, outer, smoothstep(0.10, 0.85, r));
            col = mulRgbF(col, 0.72 + 0.42 * Math.exp(-Math.pow(r / 0.28, 2)) - 0.34 * band);
            if (isVein) col = mixRgbF(col, { r: 1, g: 0.94, b: 0.86 }, 0.62);
            if (spots > 0.42) col = { r: 1.0, g: 0.92, b: 0.64 };
            if (isRim) col = mixRgbF(outer, { r: 1, g: 0.98, b: 0.94 }, 0.65);

            return mv(wx, wy, wz, side * 0.12, 0.22, 1, col, 0.32 + 0.68 * r, isRim ? 5 : spots > 0.42 ? 4 : isVein ? 1 : 0, grp, 1.2 + idx * 0.26 + r * 0.65, wSeed, wSwirl);
          });
        }
      }
      // Curved sparkling golden flight trail behind hero & mid butterflies (butterfly_blossoms.py TRAIL!)
      if (idx < 3) {
        for (let k = 0; k < 28; k++) {
          const f = k / 27;
          const tx = bx - Math.sin(f * Math.PI * 1.4 + idx) * 0.18 * f - 0.08 * f;
          const ty = by - f * 0.42 - 0.06 * Math.cos(f * 5);
          const tz = bz - 0.08 * f;
          b.push(tx + b.rng.normal(0, 0.015), ty + b.rng.normal(0, 0.015), tz, 0, 0, 1, wingHeart.r, wingHeart.g, wingHeart.b, 0.95 * (1 - f), 4, 0, 2.2 + f * 0.9, 1.52);
        }
      }
      addTube3D(b, [bx, by - 0.18 * sc, bz + 0.02], [bx, by, bz + 0.03], [bx, by + 0.14 * sc, bz + 0.02], 0.016 * sc, 0.012 * sc, { r: 0.24, g: 0.16, b: 0.10 }, { r: 0.56, g: 0.38, b: 0.24 }, 480, 1.1 + idx * 0.2, 3, grp, 1.32);
    });
    addDriftingPetals3D(b, S, A, 16);
  }

  // Assign natural styleHint for remaining templates
  if (template === 'nebula-rose' || template === 'heart') {
    styleHint = 2;
  } else if (template === 'lantern') {
    styleHint = 4;
  }

  return {
    verts: b.build(),
    vertCount: b.count,
    meshOpaqueVerts: b.buildMeshOpaque(),
    meshOpaqueCount: b.opaqueCount,
    meshGlassVerts: b.buildMeshGlass(),
    meshGlassCount: b.glassCount,
    haloColor,
    haloIntensity,
    dustColor,
    starCount: 900,
    swayAmp,
    yawAmp,
    motionMode,
    bgMode,
    styleHint,
    knotUv,
    bloomTint,
    revealMode,
    effectMode,
    sparkleTint,
    sparkleGain,
    glowGain,
    scanMode,
    overlayAccent,
    overlaySecondary,
    anchors,
  };
}
