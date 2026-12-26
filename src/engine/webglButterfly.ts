import type { AnimationConfig } from '../types/studio';
import { hexToRgb, mixColor } from './math';
import { ASCII_COMPOSITE_FRAG, createAsciiAtlasTexture } from './asciiAtlas';
import { drawCodeTerminal } from './diamondScenes';

/**
 * WebGL Custom-Shader 3D Particle Morpho Butterfly Engine
 *
 * Implements:
 * - ~212,000 tiny 1–2px WebGL point sprites forming real 3D parametric surfaces:
 *   forewings, hindwings, raised radial/cell veins, curled scalloped margins,
 *   dark velvet outer bands, golden sub-marginal jewel dots, segmented thorax &
 *   abdomen, compound eyes, clubbed curved antennae, and delicate legs.
 * - Analytical 3D surface normals transformed live with wing-flap kinematics &
 *   aeroelastic wingtip flex.
 * - True hardware WebGL DEPTH_TEST occlusion so near parts hide far parts.
 * - 0–7s spiral vortex intro assembling gradually part-by-part with smoothstep.
 * - 7–15s gentle 3D flight hover, rotation, wing flapping, diagonal light sweep,
 *   and shedding golden dust / sparks.
 * - Multi-pass thresholded FBO Bloom (bright-pass extract > threshold + two
 *   separable Gaussian blur sizes: tight half-res & wide quarter-res) so glow
 *   only hugs bright pixels and never washes out wing details.
 * - Seamless 720×1280 composition: WebGL art top (720×820) + developer name &
 *   live-typing ASCII code scroll below + full-frame falling golden dust.
 */

const REF_W = 720;
const REF_ART = 820;
const REF_H = 1280;

/* ─────────────────────────── DETERMINISTIC PRNG ─────────────────────────── */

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

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / Math.max(1e-6, b - a));
  return t * t * (3 - 2 * t);
}

/* ─────────────────────────── CATMULL-ROM SPLINE ─────────────────────────── */

function evalClosedSpline(points: Array<[number, number]>, v: number): [number, number] {
  const n = points.length;
  const f = ((v % 1) + 1) % 1 * n;
  const i = Math.floor(f);
  const t = f - i;
  const t2 = t * t;
  const t3 = t2 * t;
  const a = points[(i - 1 + n) % n];
  const b = points[i % n];
  const c = points[(i + 1) % n];
  const d = points[(i + 2) % n];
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
  return [x, y];
}

/* ─────────────────────────── PARAMETRIC 3D WING GEOMETRY ─────────────────────────── */

// Normalized butterfly silhouette (right half; mirrored for left half).
// Thorax center = (0, 0), wingspan roughly [-1.25 .. +1.25], height [-1.0 .. +0.95]
const FOREWING_OUTLINE: Array<[number, number]> = [
  [0.03, 0.14],
  [0.24, 0.44],
  [0.58, 0.72],
  [0.98, 0.88],
  [1.16, 0.82],
  [1.15, 0.62],
  [1.04, 0.36],
  [0.91, 0.12],
  [0.72, -0.02],
  [0.42, -0.03],
  [0.06, -0.01],
];
const FOREWING_ROOT: [number, number] = [0.04, 0.08];

const HINDWING_OUTLINE: Array<[number, number]> = [
  [0.04, -0.01],
  [0.36, -0.03],
  [0.68, -0.14],
  [0.78, -0.34],
  [0.72, -0.56],
  [0.56, -0.74],
  [0.44, -0.78],
  [0.37, -0.96], // Graceful swallowtail-inspired lobe
  [0.26, -0.74],
  [0.14, -0.54],
  [0.05, -0.32],
  [0.03, -0.14],
];
const HINDWING_ROOT: [number, number] = [0.04, -0.04];

interface WingParams {
  outline: Array<[number, number]>;
  root: [number, number];
  isFore: boolean;
  veinVs: number[];
  scallopFreq: number;
  bandStart: number;
}

const FORE_PARAMS: WingParams = {
  outline: FOREWING_OUTLINE,
  root: FOREWING_ROOT,
  isFore: true,
  veinVs: [0.09, 0.16, 0.24, 0.32, 0.40, 0.47, 0.54, 0.61, 0.69, 0.78],
  scallopFreq: 18,
  bandStart: 0.79,
};

const HIND_PARAMS: WingParams = {
  outline: HINDWING_OUTLINE,
  root: HINDWING_ROOT,
  isFore: false,
  veinVs: [0.16, 0.24, 0.32, 0.41, 0.49, 0.57, 0.66, 0.74],
  scallopFreq: 14,
  bandStart: 0.78,
};

/** Evaluates 3D parametric wing surface (right half, mirror with side = -1 | +1) */
function evalWingPoint(
  wp: WingParams,
  u: number,
  v: number
): { x: number; y: number; z: number; vein: number; edgeScallop: number } {
  const [ex, ey] = evalClosedSpline(wp.outline, v);
  const rx = wp.root[0];
  const ry = wp.root[1];

  // Subtle organic scallop undulation along outer margin only
  const outerMask = smoothstep(0.18, 0.55, v) * smoothstep(0.92, 0.68, v);
  const scallop = Math.sin(v * Math.PI * 2 * wp.scallopFreq) * 0.016 * outerMask;
  const rFactor = u * (1 + scallop * smoothstep(0.65, 1.0, u));

  const x = rx + (ex - rx) * rFactor;
  const y = ry + (ey - ry) * rFactor;

  // Raised curved radial veins + slight branching arc
  let vein = 0;
  const vBend = Math.sin(u * Math.PI) * (wp.isFore ? 0.018 : 0.014);
  for (let i = 0; i < wp.veinVs.length; i++) {
    const dv = Math.abs(v - (wp.veinVs[i] + vBend * (i % 2 === 0 ? 1 : -0.6)));
    const wrapped = Math.min(dv, 1 - dv);
    const w = wp.isFore ? 0.0055 + 0.003 * (1 - u) : 0.0065 + 0.003 * (1 - u);
    const ridge = Math.exp(-(wrapped * wrapped) / (2 * w * w));
    if (ridge > vein) vein = ridge;
  }
  // Curved discal cell cross-vein
  const cellU = wp.isFore ? 0.42 : 0.36;
  if (v > (wp.isFore ? 0.14 : 0.18) && v < (wp.isFore ? 0.68 : 0.66)) {
    const du = u - (cellU + Math.sin(v * Math.PI * 2.5) * 0.04);
    const cross = Math.exp(-(du * du) / (2 * 0.014 * 0.014));
    vein = Math.max(vein, cross * 0.72);
  }
  vein *= smoothstep(0.06, 0.16, u) * smoothstep(0.99, 0.90, u);

  // 3D aerodynamic wing camber, dihedral dome & curled trailing edge
  const camber = Math.sin(u * Math.PI) * (wp.isFore ? 0.12 : 0.09) * (0.65 + 0.35 * Math.sin(v * Math.PI));
  const tipLift = Math.pow(u, 2.1) * (wp.isFore ? 0.095 : 0.045) * (0.5 + 0.5 * Math.cos(v * Math.PI * 2));
  const marginCurl = -Math.pow(smoothstep(0.76, 1.0, u), 2.0) * 0.065;
  const ripple = Math.sin(v * Math.PI * 2 * wp.scallopFreq) * 0.014 * Math.pow(u, 2.5) * outerMask;
  const foreOverHind = wp.isFore ? 0.042 : -0.022;

  const z = foreOverHind + camber + tipLift + marginCurl + ripple + vein * 0.022;
  return { x, y, z, vein, edgeScallop: scallop };
}

/** Finite-difference analytical surface normal for wing point */
function evalWingNormal(wp: WingParams, u: number, v: number, side: number): [number, number, number] {
  const eu = 0.008;
  const ev = 0.004;
  const p0 = evalWingPoint(wp, Math.max(0.01, u - eu), v);
  const p1 = evalWingPoint(wp, Math.min(0.99, u + eu), v);
  const q0 = evalWingPoint(wp, u, v - ev);
  const q1 = evalWingPoint(wp, u, v + ev);

  const ux = (p1.x - p0.x) * side;
  const uy = p1.y - p0.y;
  const uz = p1.z - p0.z;

  const vx = (q1.x - q0.x) * side;
  const vy = q1.y - q0.y;
  const vz = q1.z - q0.z;

  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  if (nz < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

/* ─────────────────────────── BUFFER BUILDER (~212,000 DOTS) ─────────────────────────── */

// Vertex stride = 16 floats:
// 0..2:  aPos (x, y, z)
// 3..5:  aNormal (nx, ny, nz)
// 6..8:  aMeta (u, v, partId) -> partId: 0=body, 1=R-fore, 2=L-fore, 3=R-hind, 4=L-hind, 5=antennae, 6=legs
// 9..11: aStyle (kind, delay, seed) -> kind: 0=body, 1=lamina, 2=vein, 3=rim, 4=goldDot, 5=antenna, 6=eye
// 12..14: aSwirl (startRadius, startAngle, startY)
// 15:    aSize (1.0 - 2.2)

const FLOATS_PER_VERT = 16;

interface ButterflyMeshData {
  meshVerts: Float32Array;
  meshCount: number;
  heroVerts: Float32Array;
  heroCount: number;
  starVerts: Float32Array;
  starCount: number;
  dustVerts: Float32Array;
  dustCount: number;
  dustSeedData: Float32Array; // Mirrored on CPU so falling dust continues over bottom code panel
}

function makePt(
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
  u: number,
  v: number,
  partId: number,
  kind: number,
  delay: number,
  ptSeed: number,
  sr: number,
  sa: number,
  sy: number,
  size = 1.0
): number[] {
  return [x, y, z, nx, ny, nz, u, v, partId, kind, delay, ptSeed, sr, sa, sy, size];
}

function pushTri(out: number[], a: number[], b: number[], c: number[]) {
  for (let i = 0; i < 16; i++) out.push(a[i]);
  for (let i = 0; i < 16; i++) out.push(b[i]);
  for (let i = 0; i < 16; i++) out.push(c[i]);
}

function pushQuadGrid(out: number[], grid: number[][][], wrapCols: boolean) {
  const rows = grid.length;
  if (rows < 2) return;
  const cols = grid[0].length;
  const maxC = wrapCols ? cols : cols - 1;
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < maxC; c++) {
      const c1 = wrapCols ? (c + 1) % cols : c + 1;
      const a = grid[r][c];
      const b = grid[r][c1];
      const d = grid[r + 1][c];
      const e = grid[r + 1][c1];
      pushTri(out, a, b, e);
      pushTri(out, a, e, d);
    }
  }
}

function buildButterflyMesh(seed: number): ButterflyMeshData {
  const rng = makeRng(seed * 97 + 13);
  const meshList: number[] = [];
  const heroList: number[] = [];

  const pushDot = (
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number,
    partId: number,
    kind: number,
    delay: number,
    ptSeed: number,
    size: number,
    swirlMin = 1.6,
    swirlMax = 4.4
  ) => {
    const sr = swirlMin + rng.rand() * (swirlMax - swirlMin);
    const sa = rng.rand() * Math.PI * 2;
    const sy = (rng.rand() - 0.5) * 3.8;
    heroList.push(x, y, z, nx, ny, nz, u, v, partId, kind, delay, ptSeed, sr, sa, sy, size);
  };

  // Coherent part-level swirl parameters so solid triangle meshes stay 100% watertight during 0–7s intro
  const partSwirl = (baseR: number, baseA: number, baseY: number): [number, number, number] => [
    baseR + (rng.rand() - 0.5) * 0.35,
    baseA + (rng.rand() - 0.5) * 0.35,
    baseY + (rng.rand() - 0.5) * 0.35,
  ];

  // 1) Wings: Watertight 3D lamina + raised radial vein ribbons + electric rim ribbon + jewel pearl dots
  const wingConfigs: Array<{ wp: WingParams; side: number; partId: number; baseDelay: number; sAng: number; sY: number }> = [
    { wp: FORE_PARAMS, side: 1, partId: 1, baseDelay: 1.45, sAng: 0.4, sY: 0.7 },
    { wp: FORE_PARAMS, side: -1, partId: 2, baseDelay: 1.55, sAng: Math.PI - 0.4, sY: 0.7 },
    { wp: HIND_PARAMS, side: 1, partId: 3, baseDelay: 2.65, sAng: -0.55, sY: -0.7 },
    { wp: HIND_PARAMS, side: -1, partId: 4, baseDelay: 2.75, sAng: Math.PI + 0.55, sY: -0.7 },
  ];

  for (const cfg of wingConfigs) {
    const { wp, side, partId, baseDelay, sAng, sY } = cfg;
    const [wSr, wSa, wSy] = partSwirl(2.15, sAng, sY);

    // A) Watertight solid parametric wing lamina surface (closed along v)
    const uSeg = wp.isFore ? 24 : 20;
    const vSeg = wp.isFore ? 72 : 60;
    const laminaGrid: number[][][] = [];
    for (let r = 0; r <= uSeg; r++) {
      const u = 0.015 + (r / uSeg) * 0.985;
      const row: number[][] = [];
      for (let c = 0; c < vSeg; c++) {
        const v = c / vSeg;
        const p = evalWingPoint(wp, u, v);
        const [nx, ny, nz] = evalWingNormal(wp, u, v, side);
        const delay = baseDelay + u * (wp.isFore ? 1.55 : 1.65);
        row.push(makePt(p.x * side, p.y, p.z, nx, ny, nz, u, v, partId, 1, delay, 0.5, wSr, wSa, wSy, 1.0));
      }
      laminaGrid.push(row);
    }
    pushQuadGrid(meshList, laminaGrid, true);

    // B) Raised solid radial vein ribbons (floating slightly above lamina for razor-sharp glowing cyan veins)
    for (let vi = 0; vi < wp.veinVs.length; vi++) {
      const vBase = wp.veinVs[vi];
      const veinSteps = wp.isFore ? 26 : 20;
      const vGrid: number[][][] = [];
      for (let k = 0; k <= veinSteps; k++) {
        const u = 0.05 + (k / veinSteps) * 0.91;
        const vBend = Math.sin(u * Math.PI) * (wp.isFore ? 0.018 : 0.014) * (vi % 2 === 0 ? 1 : -0.6);
        const vc = vBase + vBend;
        const halfW = (wp.isFore ? 0.0038 : 0.0044) * (1.15 - 0.55 * u);
        const pL = evalWingPoint(wp, u, vc - halfW);
        const pR = evalWingPoint(wp, u, vc + halfW);
        const [nx, ny, nz] = evalWingNormal(wp, u, vc, side);
        const delay = baseDelay + u * 1.45 - 0.18;
        vGrid.push([
          makePt(pL.x * side, pL.y, pL.z + 0.0055, nx, ny, nz, u, vc - halfW, partId, 2, Math.max(0.25, delay), 0.5, wSr, wSa, wSy),
          makePt(pR.x * side, pR.y, pR.z + 0.0055, nx, ny, nz, u, vc + halfW, partId, 2, Math.max(0.25, delay), 0.5, wSr, wSa, wSy),
        ]);
      }
      pushQuadGrid(meshList, vGrid, false);
    }

    // Discal cell raised cross-vein ribbon
    {
      const cellU = wp.isFore ? 0.42 : 0.36;
      const v0 = wp.isFore ? 0.14 : 0.18;
      const v1 = wp.isFore ? 0.68 : 0.66;
      const cSteps = 22;
      const cGrid: number[][][] = [];
      for (let k = 0; k <= cSteps; k++) {
        const v = v0 + (k / cSteps) * (v1 - v0);
        const uMid = cellU + Math.sin(v * Math.PI * 2.5) * 0.04;
        const pIn = evalWingPoint(wp, uMid - 0.0085, v);
        const pOut = evalWingPoint(wp, uMid + 0.0085, v);
        const [nx, ny, nz] = evalWingNormal(wp, uMid, v, side);
        const delay = baseDelay + uMid * 1.45 - 0.12;
        cGrid.push([
          makePt(pIn.x * side, pIn.y, pIn.z + 0.0055, nx, ny, nz, uMid, v, partId, 2, Math.max(0.25, delay), 0.5, wSr, wSa, wSy),
          makePt(pOut.x * side, pOut.y, pOut.z + 0.0055, nx, ny, nz, uMid, v, partId, 2, Math.max(0.25, delay), 0.5, wSr, wSa, wSy),
        ]);
      }
      pushQuadGrid(meshList, cGrid, false);
    }

    // C) Thin luminous electric rim ribbon around outer wing contour
    {
      const rSeg = wp.isFore ? 84 : 68;
      const rimGrid: number[][][] = [];
      const rowIn: number[][] = [];
      const rowOut: number[][] = [];
      for (let c = 0; c < rSeg; c++) {
        const v = c / rSeg;
        const pIn = evalWingPoint(wp, 0.978, v);
        const pOut = evalWingPoint(wp, 1.006, v);
        const [nx, ny, nz] = evalWingNormal(wp, 0.99, v, side);
        const delay = baseDelay + 1.55;
        rowIn.push(makePt(pIn.x * side, pIn.y, pIn.z + 0.0065, nx, ny, nz, 0.978, v, partId, 3, delay, 0.5, wSr, wSa, wSy));
        rowOut.push(makePt(pOut.x * side, pOut.y, pOut.z + 0.0065, nx, ny, nz, 1.0, v, partId, 3, delay, 0.5, wSr, wSa, wSy));
      }
      rimGrid.push(rowIn, rowOut);
      pushQuadGrid(meshList, rimGrid, true);
    }

    // D) Delicate sparkling dust points swirling along lamina during intro + glowing rim dust
    const sparkleCount = wp.isFore ? 3200 : 2200;
    for (let i = 0; i < sparkleCount; i++) {
      const v = rng.rand();
      const u = Math.pow(rng.rand(), 0.62);
      const p = evalWingPoint(wp, u, v);
      const [nx, ny, nz] = evalWingNormal(wp, u, v, side);
      const isVein = p.vein > 0.48;
      const delay = baseDelay - 0.15 + u * (wp.isFore ? 1.7 : 1.75) + rng.rand() * 0.6;
      pushDot(
        p.x * side + rng.normal(0, 0.003),
        p.y + rng.normal(0, 0.003),
        p.z + 0.0085,
        nx,
        ny,
        nz,
        u,
        v,
        partId,
        isVein ? 2 : 3,
        Math.max(0.2, delay),
        rng.rand(),
        isVein ? 1.25 + rng.rand() * 0.45 : 1.0 + rng.rand() * 0.45
      );
    }

    // E) Golden jewel dots tucked inside the dark outer marginal band (solid mini disc + sparkling pearl)
    const cellCount = wp.isFore ? 11 : 9;
    const vStart = wp.isFore ? 0.16 : 0.20;
    const vEnd = wp.isFore ? 0.72 : 0.72;
    for (let c = 0; c < cellCount; c++) {
      const vc = vStart + (c / Math.max(1, cellCount - 1)) * (vEnd - vStart);
      const pOut = evalWingPoint(wp, 0.905, vc);
      const [nx, ny, nz] = evalWingNormal(wp, 0.905, vc, side);
      const delay = baseDelay + 1.85 + (c / cellCount) * 0.45;
      const radDisc = wp.isFore ? 0.017 : 0.014;
      const cx = pOut.x * side;
      const cy = pOut.y;
      const cz = pOut.z + 0.011;
      const center = makePt(cx, cy, cz, nx, ny, nz, 0.91, vc, partId, 4, delay, 0.5, wSr, wSa, wSy);
      const sides = 8;
      for (let s = 0; s < sides; s++) {
        const a0 = (s / sides) * Math.PI * 2;
        const a1 = ((s + 1) / sides) * Math.PI * 2;
        pushTri(
          meshList,
          center,
          makePt(cx + Math.cos(a0) * radDisc, cy + Math.sin(a0) * radDisc, cz, nx, ny, nz, 0.91, vc, partId, 4, delay, 0.5, wSr, wSa, wSy),
          makePt(cx + Math.cos(a1) * radDisc, cy + Math.sin(a1) * radDisc, cz, nx, ny, nz, 0.91, vc, partId, 4, delay, 0.5, wSr, wSa, wSy)
        );
      }

      // Soft sparkle halo around golden pearl
      for (let d = 0; d < 26; d++) {
        const rad = Math.abs(rng.normal(0, radDisc * 1.15));
        const ang = rng.rand() * Math.PI * 2;
        pushDot(
          cx + Math.cos(ang) * rad,
          cy + Math.sin(ang) * rad,
          cz + 0.002,
          nx,
          ny,
          nz,
          0.91,
          vc,
          partId,
          4,
          delay + rng.rand() * 0.35,
          rng.rand(),
          1.35 + rng.rand() * 0.55
        );
      }

      // Secondary inner delicate gold-white sub-spot
      if (vc > (wp.isFore ? 0.22 : 0.26) && vc < (wp.isFore ? 0.66 : 0.66)) {
        const pIn = evalWingPoint(wp, 0.845, vc + 0.008);
        const ix = pIn.x * side;
        const iy = pIn.y;
        const iz = pIn.z + 0.010;
        const rIn = 0.010;
        const iCenter = makePt(ix, iy, iz, nx, ny, nz, 0.85, vc, partId, 4, delay + 0.25, 0.5, wSr, wSa, wSy);
        for (let s = 0; s < 6; s++) {
          const a0 = (s / 6) * Math.PI * 2;
          const a1 = ((s + 1) / 6) * Math.PI * 2;
          pushTri(
            meshList,
            iCenter,
            makePt(ix + Math.cos(a0) * rIn, iy + Math.sin(a0) * rIn, iz, nx, ny, nz, 0.85, vc, partId, 4, delay + 0.25, 0.5, wSr, wSa, wSy),
            makePt(ix + Math.cos(a1) * rIn, iy + Math.sin(a1) * rIn, iz, nx, ny, nz, 0.85, vc, partId, 4, delay + 0.25, 0.5, wSr, wSa, wSy)
          );
        }
      }
    }
  }

  // 2) Body: Watertight sculpted Head, Thorax & Segmented Abdomen
  const [bSr, bSa, bSy] = partSwirl(1.45, 1.55, 0.15);
  {
    const rows = 34;
    const cols = 20;
    const bodyGrid: number[][][] = [];
    for (let r = 0; r <= rows; r++) {
      const t = 0.006 + (r / rows) * 0.988;
      let y = 0;
      let rx = 0;
      let rz = 0;
      let segShade = 1;
      if (t < 0.14) {
        const ht = t / 0.14;
        y = 0.23 - ht * 0.09;
        const s = Math.sin(ht * Math.PI);
        rx = 0.044 * s + 0.003;
        rz = 0.042 * s + 0.003;
      } else if (t < 0.42) {
        const tt = (t - 0.14) / 0.28;
        y = 0.14 - tt * 0.26;
        const s = Math.sin(tt * Math.PI);
        rx = 0.056 * (0.55 + 0.45 * s);
        rz = 0.064 * (0.52 + 0.48 * s);
      } else {
        const at = (t - 0.42) / 0.58;
        y = -0.12 - at * 0.56;
        const taper = Math.sin((1 - at * 0.85) * Math.PI * 0.65);
        const segWave = 0.88 + 0.12 * Math.sin(at * Math.PI * 16);
        rx = 0.044 * taper * segWave + 0.002;
        rz = 0.048 * taper * segWave + 0.002;
        segShade = segWave;
      }
      const row: number[][] = [];
      for (let c = 0; c < cols; c++) {
        const ang = (c / cols) * Math.PI * 2;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const x = ca * rx;
        const z = sa * rz + 0.03;
        const delay = 0.08 + t * 0.88;
        row.push(makePt(x, y, z, ca, 0.14, sa, t, segShade, 0, 0, delay, 0.5, bSr, bSa, bSy));
      }
      bodyGrid.push(row);
    }
    pushQuadGrid(meshList, bodyGrid, true);

    // Glossy compound eyes (two solid obsidian spheres seated on head sides)
    for (const side of [-1, 1]) {
      const ex = side * 0.034;
      const ey = 0.194;
      const ez = 0.048;
      const er = 0.019;
      const eRows = 8;
      const eCols = 12;
      const eGrid: number[][][] = [];
      for (let r = 0; r <= eRows; r++) {
        const phi = 0.08 + (r / eRows) * (Math.PI - 0.16);
        const sp = Math.sin(phi);
        const cp = Math.cos(phi);
        const row: number[][] = [];
        for (let c = 0; c < eCols; c++) {
          const th = (c / eCols) * Math.PI * 2;
          const nx = sp * Math.cos(th);
          const ny = cp;
          const nz = sp * Math.sin(th);
          row.push(makePt(ex + nx * er, ey + ny * er, ez + nz * er, nx, ny, nz, 0.08, 1.0, 0, 6, 0.15, 0.5, bSr, bSa, bSy));
        }
        eGrid.push(row);
      }
      pushQuadGrid(meshList, eGrid, true);
    }
  }

  // 3) Curved 3D Clubbed Antennae (watertight tube meshes)
  for (const side of [-1, 1]) {
    const [aSr, aSa, aSy] = partSwirl(1.65, side > 0 ? 1.1 : 2.05, 1.05);
    const tSeg = 22;
    const radSeg = 8;
    const aGrid: number[][][] = [];
    for (let i = 0; i <= tSeg; i++) {
      const t = i / tSeg;
      const tNext = Math.min(1, t + 0.02);
      const bx = side * (0.018 + t * 0.24 + Math.pow(t, 2.3) * 0.09);
      const by = 0.22 + t * 0.44 - Math.pow(t, 3.0) * 0.04;
      const bz = 0.06 + Math.sin(t * Math.PI) * 0.09 + t * 0.11;
      const nxB = side * (0.018 + tNext * 0.24 + Math.pow(tNext, 2.3) * 0.09);
      const nyB = 0.22 + tNext * 0.44 - Math.pow(tNext, 3.0) * 0.04;
      const nzB = 0.06 + Math.sin(tNext * Math.PI) * 0.09 + tNext * 0.11;
      let tx = nxB - bx;
      let ty = nyB - by;
      let tz = nzB - bz;
      const tLen = Math.hypot(tx, ty, tz) || 1;
      tx /= tLen; ty /= tLen; tz /= tLen;
      // Orthogonal basis
      let ux = -tz;
      let uy = 0;
      let uz = tx;
      const uLen = Math.hypot(ux, uy, uz) || 1;
      ux /= uLen; uz /= uLen;
      const vx = ty * uz - tz * uy;
      const vy = tz * ux - tx * uz;
      const vz = tx * uy - ty * ux;

      const radius = 0.0062 + smoothstep(0.80, 0.96, t) * 0.0145 * Math.sin(clamp01((t - 0.78) / 0.22) * Math.PI);
      const row: number[][] = [];
      for (let c = 0; c < radSeg; c++) {
        const ang = (c / radSeg) * Math.PI * 2;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const nx = ux * ca + vx * sa;
        const ny = uy * ca + vy * sa;
        const nz = uz * ca + vz * sa;
        row.push(makePt(bx + nx * radius, by + ny * radius, bz + nz * radius, nx, ny, nz, t, 0, 5, 5, 0.78 + t * 0.78, 0.5, aSr, aSa, aSy));
      }
      aGrid.push(row);
    }
    pushQuadGrid(meshList, aGrid, true);
  }

  // 4) Delicate tucked legs underneath thorax (watertight thin tubes)
  for (const side of [-1, 1]) {
    for (let l = 0; l < 3; l++) {
      const y0 = 0.06 - l * 0.085;
      const lSeg = 8;
      const rSeg = 6;
      const lGrid: number[][][] = [];
      for (let i = 0; i <= lSeg; i++) {
        const t = i / lSeg;
        const bx = side * (0.036 + t * 0.07 + Math.sin(t * Math.PI) * 0.035);
        const by = y0 - t * 0.11;
        const bz = 0.0 - Math.sin(t * Math.PI) * 0.06;
        const radius = 0.0052 * (1 - 0.35 * t);
        const row: number[][] = [];
        for (let c = 0; c < rSeg; c++) {
          const ang = (c / rSeg) * Math.PI * 2;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          row.push(makePt(bx + ca * radius, by, bz + sa * radius, ca, -0.25, sa, t, l / 3, 6, 0, 0.55 + t * 0.55, 0.5, bSr, bSa, bSy));
        }
        lGrid.push(row);
      }
      pushQuadGrid(meshList, lGrid, true);
    }
  }

  // 5) Twinkling Stars (900)
  const starCount = 900;
  const starVerts = new Float32Array(starCount * 5);
  for (let i = 0; i < starCount; i++) {
    starVerts[i * 5 + 0] = rng.rand() * 2 - 1;
    starVerts[i * 5 + 1] = rng.rand() * 2 - 1;
    starVerts[i * 5 + 2] = 0.8 + rng.rand() * 1.4; // size
    starVerts[i * 5 + 3] = rng.rand() * Math.PI * 2; // twinkle phase
    starVerts[i * 5 + 4] = rng.rand(); // warmth tint
  }

  // 6) Falling & floating Golden Dust / Sparks spanning FULL 720x1280 video frame!
  const dustCount = 1400;
  const dustVerts = new Float32Array(dustCount * 4);
  const dustSeedData = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    const lifeOff = rng.rand();
    const xNorm = rng.rand();
    const spdSeed = rng.rand();
    const sz = 1.1 + rng.rand() * 1.5;
    dustVerts[i * 4 + 0] = lifeOff;
    dustVerts[i * 4 + 1] = xNorm;
    dustVerts[i * 4 + 2] = spdSeed;
    dustVerts[i * 4 + 3] = sz;
    dustSeedData[i * 3 + 0] = lifeOff;
    dustSeedData[i * 3 + 1] = xNorm;
    dustSeedData[i * 3 + 2] = spdSeed;
  }

  return {
    meshVerts: new Float32Array(meshList),
    meshCount: meshList.length / FLOATS_PER_VERT,
    heroVerts: new Float32Array(heroList),
    heroCount: heroList.length / FLOATS_PER_VERT,
    starVerts,
    starCount,
    dustVerts,
    dustCount,
    dustSeedData,
  };
}

/* ─────────────────────────── GLSL SHADERS ─────────────────────────── */

const FULLSCREEN_VERT = `
attribute vec2 aQuad;
varying vec2 vUv;
void main() {
  vUv = aQuad * 0.5 + 0.5;
  gl_Position = vec4(aQuad, 0.0, 1.0);
}
`;

// Background: very dark midnight gradient + soft colored pulsing radial halo behind butterfly
const BG_FRAG = `
precision mediump float;
varying vec2 vUv;
uniform vec3 uBgBase;
uniform vec3 uBgGlow;
uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform float uTime;

void main() {
  vec2 p = vUv - vec2(0.5, 0.52);
  p.x *= 0.878; // 720 / 820 aspect
  float d = length(p);

  float pulse = 0.90 + 0.10 * sin(uTime * 0.85);
  float haloInner = exp(-d * d * 5.8) * pulse;
  float haloOuter = exp(-d * d * 2.1);

  vec3 col = vec3(0.0);
  col += mix(uBgGlow, vec3(0.04, 0.08, 0.16), 0.45) * haloOuter * 0.48;
  col += mix(uPrimary, uSecondary, 0.42) * haloInner * 0.18;

  gl_FragColor = vec4(col, 1.0);
}
`;

// Twinkling starfield shader
const STAR_VERT = `
attribute vec2 aPos;
attribute float aSize;
attribute float aPhase;
attribute float aTint;
uniform float uTime;
varying float vAlpha;
varying float vTint;

void main() {
  gl_Position = vec4(aPos, 0.99, 1.0);
  float tw = 0.32 + 0.68 * pow(0.5 + 0.5 * sin(uTime * 1.9 + aPhase), 2.0);
  vAlpha = tw * 0.68;
  vTint = aTint;
  gl_PointSize = aSize * (0.85 + 0.3 * tw);
}
`;

const STAR_FRAG = `
precision mediump float;
varying float vAlpha;
varying float vTint;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  if (r > 1.0) discard;
  float core = exp(-r * r * 3.8);
  vec3 col = mix(vec3(0.75, 0.86, 1.0), vec3(1.0, 0.95, 0.82), vTint * 0.45);
  gl_FragColor = vec4(col * core, vAlpha * core);
}
`;

// Main 3D Depth-Tested Hero Butterfly Particle Shader (~212k tiny 1-2px dots)
const HERO_VERT = `
precision highp float;

attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec3 aMeta;    // u, v, partId (0=body, 1=R-fore, 2=L-fore, 3=R-hind, 4=L-hind, 5=ant, 6=legs)
attribute vec3 aStyle;   // kind, delay, seed
attribute vec3 aSwirl;   // startR, startAng, startY
attribute float aSize;

uniform float uTime;
uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform vec3 uAccent;
uniform vec2 uAspect;    // (REF_ART / REF_W, 1.0)

varying vec3 vColor;
varying float vAlpha;

mat3 rotX(float a) {
  float c = cos(a), s = sin(a);
  return mat3(1.0,0.0,0.0, 0.0,c,-s, 0.0,s,c);
}
mat3 rotY(float a) {
  float c = cos(a), s = sin(a);
  return mat3(c,0.0,s, 0.0,1.0,0.0, -s,0.0,c);
}
mat3 rotZ(float a) {
  float c = cos(a), s = sin(a);
  return mat3(c,-s,0.0, s,c,0.0, 0.0,0.0,1.0);
}

void main() {
  float u = aMeta.x;
  float v = aMeta.y;
  float partId = aMeta.z;
  float kind = aStyle.x;
  float delay = aStyle.y;
  float ptSeed = aStyle.z;

  // ── 1) Intro 0–7s smoothstep spiral assembly ──
  float dur = 1.45;
  float e = smoothstep(0.0, 1.0, (uTime - delay) / dur);
  float lifeFade = smoothstep(6.2, 7.6, uTime);

  // ── 2) Live 3D wing flapping with phase lag + aeroelastic wingtip flex ──
  float isFore = (partId == 1.0 || partId == 2.0) ? 1.0 : 0.0;
  float isHind = (partId == 3.0 || partId == 4.0) ? 1.0 : 0.0;
  float side = (partId == 2.0 || partId == 4.0) ? -1.0 : 1.0;

  vec3 pos = aPos;
  vec3 norm = normalize(aNormal);

  if (isFore > 0.5 || isHind > 0.5) {
    float introFlap = 0.22 * sin(uTime * 1.4 + (isHind * 0.22)) * smoothstep(2.8, 6.8, uTime);
    // Asymmetric organic wingbeat: crisp downstroke, buoyant upstroke
    float ph = (uTime - 6.8) * 2.55 - isHind * 0.26;
    float beat = sin(ph) + 0.18 * sin(2.0 * ph - 0.6);
    float liveFlap = (0.58 * beat + 0.12) * lifeFade;
    float flapAngle = (introFlap + liveFlap) * side;

    // Aeroelastic twist/flex lagging behind root motion
    float flex = u * u * 0.26 * cos(ph) * lifeFade * side;
    float hingeX = 0.036 * side;

    pos.x -= hingeX;
    mat3 mWing = rotY(flapAngle + flex * 0.55) * rotZ(flex * 0.18);
    pos = mWing * pos;
    pos.x += hingeX;
    norm = normalize(mWing * norm);
  }

  // Subtle antennae gentle quiver after 7s
  if (partId == 5.0) {
    float q = sin(uTime * 4.5 + aPos.x * 12.0) * 0.015 * u * lifeFade;
    pos.x += q;
    pos.z += q * 0.5;
  }

  // ── 3) Global 3D hovering orientation & figure-8 sway ──
  float introYaw = -0.18 + 0.12 * smoothstep(0.0, 6.8, uTime);
  float introPitch = 0.26 - 0.08 * smoothstep(0.0, 7.0, uTime);
  float liveYaw = 0.26 * sin((uTime - 7.0) * 0.62) * lifeFade;
  float livePitch = 0.14 * sin((uTime - 7.0) * 0.48 + 1.0) * lifeFade;
  float liveRoll = 0.09 * sin((uTime - 7.0) * 0.76) * lifeFade;

  mat3 mGlobal = rotZ(liveRoll) * rotY(introYaw + liveYaw) * rotX(introPitch + livePitch);
  vec3 worldPos = mGlobal * (pos * 1.03);
  vec3 worldNorm = normalize(mGlobal * norm);

  // Subtle floating lift during flight
  worldPos.y += 0.04 + 0.055 * sin((uTime - 7.0) * 1.35) * lifeFade;
  worldPos.x += 0.035 * sin((uTime - 7.0) * 0.68) * lifeFade;

  // ── 4) Swirl trajectory during 0–7s intro ──
  if (e < 0.9999) {
    float spin = aSwirl.y + uTime * (1.25 - 0.55 * e);
    float rad = aSwirl.x * (1.0 - e * 0.25);
    vec3 swirlPos = vec3(cos(spin) * rad, aSwirl.z * (1.0 - e) * 0.8 + sin(spin * 0.7) * 0.45, sin(spin) * rad * 0.85 - 0.4);
    worldPos = mix(swirlPos, worldPos, e);
  }

  // ── 5) Perspective projection ──
  vec3 camPos = vec3(0.0, 0.04, 3.35);
  vec3 rel = worldPos - camPos;
  float depth = -rel.z;
  float fovScale = 2.05 / max(0.4, depth);
  vec2 ndc = vec2(rel.x * fovScale * uAspect.x, rel.y * fovScale * uAspect.y);
  // Subtle lift to center hero generously inside 720×820 top art area
  ndc.y += 0.04;

  gl_Position = vec4(ndc, clamp((depth - 1.2) / 5.0, -0.95, 0.95), 1.0);

  // ── 6) Physically-inspired 3D lighting & Morpho iridescence ──
  vec3 V = normalize(camPos - worldPos);
  vec3 N = worldNorm;
  // Flip normal smoothly for back-facing wing underside (keep underside darker)
  float facing = dot(N, V);
  float isUnderside = facing < 0.0 ? 1.0 : 0.0;
  if (facing < 0.0) N = -N;

  vec3 L1 = normalize(vec3(-0.46, 0.74, 0.50));
  vec3 L2 = normalize(vec3(0.68, -0.22, -0.45));
  vec3 H1 = normalize(L1 + V);

  float diff = max(dot(N, L1), 0.0);
  float rimBack = pow(max(dot(N, L2), 0.0), 2.1);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.4);
  float spec = pow(max(dot(N, H1), 0.0), 30.0);

  // Structural Morpho blue→cyan iridescent shift with viewing angle
  float irid = pow(max(dot(N, V), 0.0), 0.85);
  vec3 deepRoyal = uPrimary * 0.36;
  vec3 midBlue = mix(uPrimary, uSecondary, 0.28 + 0.56 * irid);
  vec3 brightCyan = mix(uSecondary, vec3(0.76, 0.97, 1.0), 0.58);
  vec3 goldColor = mix(uAccent, vec3(1.0, 0.86, 0.52), 0.48);

  vec3 col = vec3(0.0);

  if (kind < 0.5) {
    // Thorax, abdomen & legs: velvety midnight navy with chitin highlights
    float seg = aMeta.y;
    col = mix(vec3(0.05, 0.08, 0.18), uPrimary * 0.52, 0.38 * seg);
    col *= (0.54 + 0.72 * diff);
    col += uSecondary * fresnel * 0.65 + vec3(0.85, 0.92, 1.0) * spec * 0.62;
  } else if (kind < 1.5) {
    // Wing lamina: rich sapphire root -> saturated iridescent middle -> dark velvet outer scalloped band!
    float scallop = sin(v * 6.283185 * (isFore > 0.5 ? 18.0 : 14.0)) * 0.018;
    float bandEdge = (isFore > 0.5 ? 0.795 : 0.785) + scallop;
    float bandArc = isFore > 0.5
      ? smoothstep(0.06, 0.22, v) * smoothstep(0.92, 0.72, v)
      : smoothstep(0.14, 0.28, v) * smoothstep(0.90, 0.72, v);
    float inBand = smoothstep(bandEdge - 0.045, bandEdge + 0.025, u) * bandArc;
    float baseAO = smoothstep(0.04, 0.28, u);
    float micro = 0.95 + 0.05 * sin(u * 14.0 + v * 36.0 + uTime * 1.1);

    vec3 laminaCol = mix(deepRoyal, midBlue, baseAO) * micro;
    laminaCol = mix(laminaCol, brightCyan, smoothstep(0.48, 0.78, u) * 0.30);
    // Dark velvet indigo-black outer band framing golden dots & glowing rim
    vec3 bandCol = vec3(0.032, 0.042, 0.105);
    col = mix(laminaCol, bandCol, inBand);
    col *= (0.56 + 0.64 * diff);
    col += uSecondary * fresnel * 0.56 * (1.0 - inBand * 0.60);
    col += vec3(0.78, 0.96, 1.0) * spec * (0.48 * (1.0 - inBand * 0.55));
    col += uPrimary * rimBack * 0.24;
  } else if (kind < 2.5) {
    // Raised wing veins: crisp dark sapphire core near base, glowing cyan outward
    float rootFade = smoothstep(0.04, 0.24, u);
    col = mix(uPrimary * 0.42, mix(uSecondary, vec3(0.74, 0.96, 1.0), 0.40), rootFade);
    col *= (0.64 + 0.60 * diff);
    col += vec3(0.88, 0.98, 1.0) * spec * 0.78;
  } else if (kind < 3.5) {
    // Thin electric glowing outer wing rim edge
    col = mix(uSecondary, vec3(0.82, 0.98, 1.0), 0.65) * (0.86 + 0.42 * fresnel);
  } else if (kind < 4.5) {
    // Golden-white jewel dots tucked cleanly inside dark outer band
    col = mix(goldColor, vec3(1.0, 0.98, 0.88), smoothstep(0.3, 0.95, diff) * 0.45) * 1.15;
  } else if (kind < 5.5) {
    // Antennae: sleek dark stem glowing into warm gold clubbed tip
    float club = smoothstep(0.78, 0.96, u);
    col = mix(uPrimary * 0.66, goldColor * 1.2, club);
    col += uSecondary * fresnel * 0.45;
  } else {
    // Compound eyes: crisp dark glossy obsidian with bright pinpoint specular
    col = vec3(0.05, 0.08, 0.16) + vec3(0.85, 0.97, 1.0) * (spec * 1.3 + fresnel * 0.5);
  }

  // Wing underside stays lush velvety sapphire-indigo so 3D flapping feels tangible without crushing black
  if (isUnderside > 0.5 && (isFore > 0.5 || isHind > 0.5)) {
    col = mix(col * 0.72, vec3(0.14, 0.12, 0.24), 0.20);
  }

  // ── 7) Diagonal luminous light sweep (most prominent after 7s) ──
  float sweepOn = smoothstep(5.5, 7.5, uTime);
  if (sweepOn > 0.01) {
    float sPos = mod(uTime * 0.62, 3.8) - 1.9;
    float sDist = (worldPos.x * 0.72 + worldPos.y * 0.69 - sPos) / 0.18;
    float sweep = exp(-sDist * sDist) * sweepOn;
    col += mix(uSecondary, vec3(1.0, 0.98, 0.92), 0.35) * sweep * (kind == 1.0 ? 0.55 : 0.74);
  }

  // Slight bright comet sparkle while particles swirl in during 0–7s intro
  if (e < 0.999) {
    float trailGlow = (1.0 - e) * 0.58;
    col = mix(col, mix(uSecondary, goldColor, ptSeed), trailGlow * 0.48);
  }

  vColor = clamp(col, 0.0, 1.30);
  vAlpha = (0.36 + 0.64 * e) * smoothstep(0.0, 0.38, uTime);

  float sizeBoost = (kind > 1.5 && kind < 3.5) ? mix(1.05, 1.55, e) : mix(1.10, 1.72, e);
  gl_PointSize = aSize * sizeBoost * (0.86 + 0.22 * fovScale * 0.65);
}
`;

// Watertight solid 3D triangle mesh fragment shader (ZERO circular pinhole discards!)
const HERO_MESH_FRAG = `
precision mediump float;
varying vec3 vColor;
varying float vAlpha;

void main() {
  gl_FragColor = vec4(vColor, 1.0);
}
`;

const HERO_FRAG = `
precision mediump float;
varying vec3 vColor;
varying float vAlpha;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  if (r > 1.0) discard;
  float edge = smoothstep(1.0, 0.30, r);
  float dotTex = 0.90 + 0.14 * (1.0 - r * r);
  gl_FragColor = vec4(vColor * dotTex, edge * vAlpha);
}
`;

// Full-frame falling golden dust & shedding sparks (top ART=820 portion inside WebGL)
const DUST_VERT = `
attribute vec4 aDust; // lifeOffset, xNorm, speedSeed, size
uniform float uTime;
uniform float uSpanRatio; // REF_H / REF_ART when code scroll enabled, else 1.0
varying float vAlpha;
varying float vWarm;

void main() {
  float speedMul = 0.70 + aDust.z * 0.60;
  float life = mod(aDust.x + uTime * 0.12 * speedMul, 1.0);
  float x = (aDust.y * 2.0 - 1.0) + sin(life * 10.0 + aDust.z * 6.283) * 0.06;
  // Map full video height [0..1] into top art NDC [1..-1]
  float yFull = life * uSpanRatio;
  float ndcY = 1.0 - yFull * 2.0;
  gl_Position = vec4(x, ndcY, -0.5, 1.0);

  float fade = smoothstep(0.0, 1.2, uTime);
  float env = sin(life * 3.14159);
  // Only visible inside top art area
  float clipMask = yFull <= 1.02 ? 1.0 : 0.0;
  vAlpha = env * fade * clipMask * 0.85;
  vWarm = aDust.z;
  gl_PointSize = aDust.w * (0.9 + 0.35 * sin(uTime * 3.0 + aDust.x * 20.0));
}
`;

const DUST_FRAG = `
precision mediump float;
uniform vec3 uAccent;
varying float vAlpha;
varying float vWarm;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  if (r > 1.0) discard;
  float glow = exp(-r * r * 3.4);
  vec3 col = mix(uAccent, vec3(1.0, 0.88, 0.56), 0.55 + 0.35 * vWarm);
  gl_FragColor = vec4(col * glow * 1.15, vAlpha * glow);
}
`;

// Multi-pass Bloom: Bright-pass threshold extract (only bright pixels glow!)
const BRIGHT_FRAG = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform float uThreshold;

void main() {
  vec3 col = texture2D(uTex, vUv).rgb;
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float knee = 0.24;
  float soft = clamp((luma - uThreshold + knee) / (2.0 * knee), 0.0, 1.0);
  soft = soft * soft * (3.0 - 2.0 * soft);
  float contrib = max(soft * 0.85, max(0.0, luma - uThreshold) / max(0.001, luma));
  gl_FragColor = vec4(col * contrib, 1.0);
}
`;

// Separable 9-tap Gaussian blur shader (tight & wide bloom passes)
const BLUR_FRAG = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uDir; // texelStep * direction

void main() {
  vec3 sum = texture2D(uTex, vUv).rgb * 0.227027;
  sum += texture2D(uTex, vUv + uDir * 1.384615).rgb * 0.316216;
  sum += texture2D(uTex, vUv - uDir * 1.384615).rgb * 0.316216;
  sum += texture2D(uTex, vUv + uDir * 3.230769).rgb * 0.070270;
  sum += texture2D(uTex, vUv - uDir * 3.230769).rgb * 0.070270;
  gl_FragColor = vec4(sum, 1.0);
}
`;

const COMPOSITE_FRAG = ASCII_COMPOSITE_FRAG;

/* ─────────────────────────── WEBGL CONTEXT & PIPELINE ─────────────────────────── */

interface Fbo {
  fb: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
  depth?: WebGLRenderbuffer;
}

interface GlPipeline {
  canvas: HTMLCanvasElement;
  gl: WebGLRenderingContext;
  quadBuf: WebGLBuffer;
  progBg: WebGLProgram;
  progStar: WebGLProgram;
  progMesh: WebGLProgram;
  progHero: WebGLProgram;
  progDust: WebGLProgram;
  progBright: WebGLProgram;
  progBlur: WebGLProgram;
  progComp: WebGLProgram;
  fboScene: Fbo;
  fboBright: Fbo;
  fboTightPing: Fbo;
  fboTightPong: Fbo;
  fboWidePing: Fbo;
  fboWidePong: Fbo;
  meshBuf: WebGLBuffer;
  heroBuf: WebGLBuffer;
  starBuf: WebGLBuffer;
  dustBuf: WebGLBuffer;
  atlasTex: WebGLTexture;
  mesh: ButterflyMeshData;
  meshSeed: number;
}

let pipeline: GlPipeline | null = null;
let webglUnavailable = false;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error(`WebGL shader error: ${log}`);
  }
  return s;
}

function linkProgram(gl: WebGLRenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram()!;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog);
    throw new Error(`WebGL link error: ${log}`);
  }
  return prog;
}

function createFbo(gl: WebGLRenderingContext, w: number, h: number, withDepth = false): Fbo {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const fb = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

  let depth: WebGLRenderbuffer | undefined;
  if (withDepth) {
    depth = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { fb, tex, w, h, depth };
}

function ensurePipeline(seed: number): GlPipeline | null {
  if (webglUnavailable) return null;
  if (pipeline) {
    if (pipeline.meshSeed !== seed) {
      const gl = pipeline.gl;
      const mesh = buildButterflyMesh(seed);
      gl.bindBuffer(gl.ARRAY_BUFFER, pipeline.meshBuf);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.meshVerts, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, pipeline.heroBuf);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.heroVerts, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, pipeline.starBuf);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.starVerts, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, pipeline.dustBuf);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.dustVerts, gl.STATIC_DRAW);
      pipeline.mesh = mesh;
      pipeline.meshSeed = seed;
    }
    return pipeline;
  }

  try {
    const canvas = document.createElement('canvas');
    canvas.width = REF_W;
    canvas.height = REF_ART;
    const gl = canvas.getContext('webgl', {
      antialias: false,
      alpha: false,
      depth: true,
      preserveDrawingBuffer: true,
    });
    if (!gl) {
      webglUnavailable = true;
      return null;
    }

    const quadBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    const mesh = buildButterflyMesh(seed);
    const meshBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, meshBuf);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.meshVerts, gl.STATIC_DRAW);

    const heroBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, heroBuf);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.heroVerts, gl.STATIC_DRAW);

    const starBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, starBuf);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.starVerts, gl.STATIC_DRAW);

    const dustBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, dustBuf);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.dustVerts, gl.STATIC_DRAW);

    pipeline = {
      canvas,
      gl,
      quadBuf,
      progBg: linkProgram(gl, FULLSCREEN_VERT, BG_FRAG),
      progStar: linkProgram(gl, STAR_VERT, STAR_FRAG),
      progMesh: linkProgram(gl, HERO_VERT, HERO_MESH_FRAG),
      progHero: linkProgram(gl, HERO_VERT, HERO_FRAG),
      progDust: linkProgram(gl, DUST_VERT, DUST_FRAG),
      progBright: linkProgram(gl, FULLSCREEN_VERT, BRIGHT_FRAG),
      progBlur: linkProgram(gl, FULLSCREEN_VERT, BLUR_FRAG),
      progComp: linkProgram(gl, FULLSCREEN_VERT, COMPOSITE_FRAG),
      fboScene: createFbo(gl, REF_W, REF_ART, true),
      fboBright: createFbo(gl, REF_W >> 1, REF_ART >> 1),
      fboTightPing: createFbo(gl, REF_W >> 1, REF_ART >> 1),
      fboTightPong: createFbo(gl, REF_W >> 1, REF_ART >> 1),
      fboWidePing: createFbo(gl, REF_W >> 2, REF_ART >> 2),
      fboWidePong: createFbo(gl, REF_W >> 2, REF_ART >> 2),
      meshBuf,
      heroBuf,
      starBuf,
      dustBuf,
      atlasTex: createAsciiAtlasTexture(gl),
      mesh,
      meshSeed: seed,
    };
    return pipeline;
  } catch (err) {
    console.warn('WebGL butterfly initialization failed, using 2D fallback:', err);
    webglUnavailable = true;
    return null;
  }
}

function rgbVec3(hex: string): [number, number, number] {
  const c = hexToRgb(hex);
  return [c.r / 255, c.g / 255, c.b / 255];
}

function drawQuad(gl: WebGLRenderingContext, prog: WebGLProgram, quadBuf: WebGLBuffer) {
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  const loc = gl.getAttribLocation(prog, 'aQuad');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

/* ─────────────────────────── PUBLIC FRAME RENDERER ─────────────────────────── */

export function renderWebGLButterflyFrame(
  targetCtx: CanvasRenderingContext2D,
  config: AnimationConfig,
  seconds: number,
  targetW: number,
  targetH: number,
  sourceCodeForScroll: string
): boolean {
  const pl = ensurePipeline(config.seed);
  if (!pl) return false;

  const { gl } = pl;
  const now = Math.max(0, seconds) * config.speed;
  const showCodeScroll = config.showCodeScroll !== false;

  const bgBase = rgbVec3(config.palette.bgBase);
  const bgGlow = rgbVec3(config.palette.bgGlow);
  const primary = rgbVec3(config.palette.primary);
  const secondary = rgbVec3(config.palette.secondary);
  const accent = rgbVec3(config.palette.accent);

  // ── PASS 1: Render 3D scene into offscreen Scene FBO with DEPTH_TEST ──
  gl.bindFramebuffer(gl.FRAMEBUFFER, pl.fboScene.fb);
  gl.viewport(0, 0, REF_W, REF_ART);
  gl.depthMask(true);
  gl.clearColor(0.0, 0.0, 0.0, 1.0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  // 1a) Background dark gradient & soft colored halo
  gl.disable(gl.DEPTH_TEST);
  gl.depthMask(false);
  gl.disable(gl.BLEND);
  gl.useProgram(pl.progBg);
  gl.uniform3fv(gl.getUniformLocation(pl.progBg, 'uBgBase'), bgBase);
  gl.uniform3fv(gl.getUniformLocation(pl.progBg, 'uBgGlow'), bgGlow);
  gl.uniform3fv(gl.getUniformLocation(pl.progBg, 'uPrimary'), primary);
  gl.uniform3fv(gl.getUniformLocation(pl.progBg, 'uSecondary'), secondary);
  gl.uniform1f(gl.getUniformLocation(pl.progBg, 'uTime'), now);
  drawQuad(gl, pl.progBg, pl.quadBuf);

  // 1b) Twinkling stars
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
  gl.useProgram(pl.progStar);
  gl.uniform1f(gl.getUniformLocation(pl.progStar, 'uTime'), now);
  gl.bindBuffer(gl.ARRAY_BUFFER, pl.starBuf);
  const sStride = 5 * 4;
  const sPos = gl.getAttribLocation(pl.progStar, 'aPos');
  const sSize = gl.getAttribLocation(pl.progStar, 'aSize');
  const sPhase = gl.getAttribLocation(pl.progStar, 'aPhase');
  const sTint = gl.getAttribLocation(pl.progStar, 'aTint');
  gl.enableVertexAttribArray(sPos);
  gl.vertexAttribPointer(sPos, 2, gl.FLOAT, false, sStride, 0);
  gl.enableVertexAttribArray(sSize);
  gl.vertexAttribPointer(sSize, 1, gl.FLOAT, false, sStride, 8);
  gl.enableVertexAttribArray(sPhase);
  gl.vertexAttribPointer(sPhase, 1, gl.FLOAT, false, sStride, 12);
  gl.enableVertexAttribArray(sTint);
  gl.vertexAttribPointer(sTint, 1, gl.FLOAT, false, sStride, 16);
  gl.drawArrays(gl.POINTS, 0, pl.mesh.starCount);
  gl.disableVertexAttribArray(sPos);
  gl.disableVertexAttribArray(sSize);
  gl.disableVertexAttribArray(sPhase);
  gl.disableVertexAttribArray(sTint);

  // 1c) Watertight solid 3D Butterfly Triangle Mesh (opaque, DEPTH_TEST, zero pinhole discards)
  const hStride = FLOATS_PER_VERT * 4;
  const drawHeroPass = (prog: WebGLProgram, buf: WebGLBuffer, mode: number, count: number) => {
    gl.useProgram(prog);
    gl.uniform1f(gl.getUniformLocation(prog, 'uTime'), now);
    gl.uniform3fv(gl.getUniformLocation(prog, 'uPrimary'), primary);
    gl.uniform3fv(gl.getUniformLocation(prog, 'uSecondary'), secondary);
    gl.uniform3fv(gl.getUniformLocation(prog, 'uAccent'), accent);
    gl.uniform2f(gl.getUniformLocation(prog, 'uAspect'), REF_ART / REF_W, 1.0);

    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const locPos = gl.getAttribLocation(prog, 'aPos');
    const locNorm = gl.getAttribLocation(prog, 'aNormal');
    const locMeta = gl.getAttribLocation(prog, 'aMeta');
    const locStyle = gl.getAttribLocation(prog, 'aStyle');
    const locSwirl = gl.getAttribLocation(prog, 'aSwirl');
    const locSize = gl.getAttribLocation(prog, 'aSize');
    gl.enableVertexAttribArray(locPos);
    gl.vertexAttribPointer(locPos, 3, gl.FLOAT, false, hStride, 0);
    gl.enableVertexAttribArray(locNorm);
    gl.vertexAttribPointer(locNorm, 3, gl.FLOAT, false, hStride, 12);
    gl.enableVertexAttribArray(locMeta);
    gl.vertexAttribPointer(locMeta, 3, gl.FLOAT, false, hStride, 24);
    gl.enableVertexAttribArray(locStyle);
    gl.vertexAttribPointer(locStyle, 3, gl.FLOAT, false, hStride, 36);
    gl.enableVertexAttribArray(locSwirl);
    gl.vertexAttribPointer(locSwirl, 3, gl.FLOAT, false, hStride, 48);
    if (locSize >= 0) {
      gl.enableVertexAttribArray(locSize);
      gl.vertexAttribPointer(locSize, 1, gl.FLOAT, false, hStride, 60);
    }

    gl.drawArrays(mode, 0, count);

    gl.disableVertexAttribArray(locPos);
    gl.disableVertexAttribArray(locNorm);
    gl.disableVertexAttribArray(locMeta);
    gl.disableVertexAttribArray(locStyle);
    gl.disableVertexAttribArray(locSwirl);
    if (locSize >= 0) gl.disableVertexAttribArray(locSize);
  };

  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LESS);
  gl.depthMask(true);
  gl.disable(gl.CULL_FACE);
  gl.disable(gl.BLEND);
  if (pl.mesh.meshCount > 0) {
    drawHeroPass(pl.progMesh, pl.meshBuf, gl.TRIANGLES, pl.mesh.meshCount);
  }

  // 1d) Crisp gl.POINTS sparkles & golden pearl highlights over solid mesh
  gl.depthMask(false);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  if (pl.mesh.heroCount > 0) {
    drawHeroPass(pl.progHero, pl.heroBuf, gl.POINTS, pl.mesh.heroCount);
  }

  // 1d) Floating & falling golden dust motes (top art portion)
  gl.disable(gl.DEPTH_TEST);
  gl.depthMask(false);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
  gl.useProgram(pl.progDust);
  gl.uniform1f(gl.getUniformLocation(pl.progDust, 'uTime'), now);
  gl.uniform1f(gl.getUniformLocation(pl.progDust, 'uSpanRatio'), showCodeScroll ? REF_H / REF_ART : 1.0);
  gl.uniform3fv(gl.getUniformLocation(pl.progDust, 'uAccent'), accent);
  gl.bindBuffer(gl.ARRAY_BUFFER, pl.dustBuf);
  const dLoc = gl.getAttribLocation(pl.progDust, 'aDust');
  gl.enableVertexAttribArray(dLoc);
  gl.vertexAttribPointer(dLoc, 4, gl.FLOAT, false, 16, 0);
  const dustLimit = Math.min(pl.mesh.dustCount, Math.round((config.particleCount / 84) * pl.mesh.dustCount));
  gl.drawArrays(gl.POINTS, 0, Math.max(0, dustLimit));
  gl.disableVertexAttribArray(dLoc);
  gl.disable(gl.BLEND);

  // ── PASS 2: Threshold bright-pass extract (ONLY bright pixels bloom!) ──
  if (config.showGlow) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, pl.fboBright.fb);
    gl.viewport(0, 0, pl.fboBright.w, pl.fboBright.h);
    gl.useProgram(pl.progBright);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, pl.fboScene.tex);
    gl.uniform1i(gl.getUniformLocation(pl.progBright, 'uTex'), 0);
    gl.uniform1f(gl.getUniformLocation(pl.progBright, 'uThreshold'), 0.32);
    drawQuad(gl, pl.progBright, pl.quadBuf);

    // ── PASS 3a: Tight separable Gaussian blur (half-res) ──
    gl.useProgram(pl.progBlur);
    gl.uniform1i(gl.getUniformLocation(pl.progBlur, 'uTex'), 0);
    gl.viewport(0, 0, pl.fboTightPing.w, pl.fboTightPing.h);

    gl.bindFramebuffer(gl.FRAMEBUFFER, pl.fboTightPing.fb);
    gl.bindTexture(gl.TEXTURE_2D, pl.fboBright.tex);
    gl.uniform2f(gl.getUniformLocation(pl.progBlur, 'uDir'), 1.0 / pl.fboTightPing.w, 0.0);
    drawQuad(gl, pl.progBlur, pl.quadBuf);

    gl.bindFramebuffer(gl.FRAMEBUFFER, pl.fboTightPong.fb);
    gl.bindTexture(gl.TEXTURE_2D, pl.fboTightPing.tex);
    gl.uniform2f(gl.getUniformLocation(pl.progBlur, 'uDir'), 0.0, 1.0 / pl.fboTightPong.h);
    drawQuad(gl, pl.progBlur, pl.quadBuf);

    // ── PASS 3b: Wide separable Gaussian blur (quarter-res, 2 iterations) ──
    gl.viewport(0, 0, pl.fboWidePing.w, pl.fboWidePing.h);
    let srcTex = pl.fboTightPong.tex;
    for (let it = 0; it < 2; it++) {
      const spread = 1.65 + it * 1.1;
      gl.bindFramebuffer(gl.FRAMEBUFFER, pl.fboWidePing.fb);
      gl.bindTexture(gl.TEXTURE_2D, srcTex);
      gl.uniform2f(gl.getUniformLocation(pl.progBlur, 'uDir'), spread / pl.fboWidePing.w, 0.0);
      drawQuad(gl, pl.progBlur, pl.quadBuf);

      gl.bindFramebuffer(gl.FRAMEBUFFER, pl.fboWidePong.fb);
      gl.bindTexture(gl.TEXTURE_2D, pl.fboWidePing.tex);
      gl.uniform2f(gl.getUniformLocation(pl.progBlur, 'uDir'), 0.0, spread / pl.fboWidePong.h);
      drawQuad(gl, pl.progBlur, pl.quadBuf);
      srcTex = pl.fboWidePong.tex;
    }
  }

  // ── PASS 4: Composite sharp scene + tight bloom + wide bloom onto WebGL canvas ──
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, REF_W, REF_ART);
  gl.useProgram(pl.progComp);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, pl.fboScene.tex);
  gl.uniform1i(gl.getUniformLocation(pl.progComp, 'uScene'), 0);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, pl.fboTightPong.tex);
  gl.uniform1i(gl.getUniformLocation(pl.progComp, 'uTight'), 1);
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, pl.fboWidePong.tex);
  gl.uniform1i(gl.getUniformLocation(pl.progComp, 'uWide'), 2);
  gl.activeTexture(gl.TEXTURE3);
  gl.bindTexture(gl.TEXTURE_2D, pl.atlasTex);
  gl.uniform1i(gl.getUniformLocation(pl.progComp, 'uAtlas'), 3);
  gl.uniform1f(gl.getUniformLocation(pl.progComp, 'uBloomOn'), config.showGlow ? 1.0 : 0.0);
  gl.uniform1f(gl.getUniformLocation(pl.progComp, 'uFadeBottom'), showCodeScroll ? 1.0 : 0.0);
  // Render crisp typographic ASCII mosaic immediately from frame 0.0 (matches reference videos!)
  gl.uniform1f(gl.getUniformLocation(pl.progComp, 'uMatrixOn'), 1.0);
  gl.uniform1f(gl.getUniformLocation(pl.progComp, 'uTime'), now);
  gl.uniform2f(gl.getUniformLocation(pl.progComp, 'uRes'), REF_W, REF_ART);
  gl.uniform1f(gl.getUniformLocation(pl.progComp, 'uStyleHint'), 4.0); // butterflywing
  gl.uniform2f(gl.getUniformLocation(pl.progComp, 'uKnotUv'), 0.5, 0.5);
  gl.uniform3f(gl.getUniformLocation(pl.progComp, 'uBloomTint'), 0.72, 0.90, 1.0);
  gl.uniform1f(gl.getUniformLocation(pl.progComp, 'uGlowGain'), 1.20);
  gl.uniform3f(gl.getUniformLocation(pl.progComp, 'uSparkleTint'), 0.78, 0.95, 1.0);
  gl.uniform1f(gl.getUniformLocation(pl.progComp, 'uSparkleGain'), 1.22);
  gl.uniform1f(gl.getUniformLocation(pl.progComp, 'uScanMode'), 4.0);
  gl.uniform3f(gl.getUniformLocation(pl.progComp, 'uFadeColor'), 0.0, 0.0, 0.0);
  drawQuad(gl, pl.progComp, pl.quadBuf);

  gl.flush();

  // ── Final 720×1280 2D Composition (WebGL Art + Developer Name + Live Typing Code) ──
  targetCtx.save();
  targetCtx.fillStyle = '#000000';
  targetCtx.fillRect(0, 0, targetW, targetH);

  const dustRgb = hexToRgb(mixColor(config.palette.accent, '#ffd68a', 0.55));
  const dustFade = smoothstep(0, 1.2, now);

  if (showCodeScroll) {
    const fitScale = Math.min(targetW / REF_W, targetH / REF_H);
    const ox = (targetW - REF_W * fitScale) / 2;
    const oy = (targetH - REF_H * fitScale) / 2;

    targetCtx.save();
    targetCtx.translate(ox, oy);
    targetCtx.scale(fitScale, fitScale);

    // Draw razor-sharp WebGL output onto top 720×820
    targetCtx.drawImage(pl.canvas, 0, 0, REF_W, REF_ART);

    // Iridescent morpho cyan-gold cross sparkles drifting across butterfly wings
    const fxFade = smoothstep(0.8, 3.0, now);
    if (fxFade > 0.01) {
      targetCtx.save();
      targetCtx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 18; i++) {
        const s = config.seed * 17 + i * 7.3;
        const hx = Math.sin(s * 12.9898) * 43758.5453;
        const hy = Math.sin((s + 3.1) * 78.233) * 43758.5453;
        const rx = hx - Math.floor(hx);
        const ry = hy - Math.floor(hy);
        const x = (0.16 + rx * 0.68 + Math.sin(now * 0.8 + i) * 0.025) * REF_W;
        const y = (0.14 + ry * 0.68 + Math.cos(now * 0.65 + i) * 0.025) * REF_ART;
        const tw = Math.pow(0.5 + 0.5 * Math.cos(now * 2.4 + i * 1.9), 8);
        if (tw < 0.06) continue;
        const arm = (9 + 14 * tw) * fxFade;
        const g = targetCtx.createRadialGradient(x, y, 0, x, y, arm * 0.72);
        g.addColorStop(0, `rgba(240,252,255,${(tw * fxFade).toFixed(3)})`);
        g.addColorStop(0.32, i % 3 === 0 ? 'rgba(255,216,132,0.45)' : 'rgba(110,225,255,0.45)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        targetCtx.fillStyle = g;
        targetCtx.beginPath();
        targetCtx.arc(x, y, arm * 0.72, 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.strokeStyle = `rgba(245,252,255,${(0.92 * tw * fxFade).toFixed(3)})`;
        targetCtx.lineWidth = 1.05;
        targetCtx.beginPath();
        targetCtx.moveTo(x - arm, y);
        targetCtx.lineTo(x + arm, y);
        targetCtx.moveTo(x, y - arm);
        targetCtx.lineTo(x, y + arm);
        targetCtx.stroke();
      }
      targetCtx.restore();
    }

    if (config.titleText.trim()) {
      const ta = smoothstep(2.0, 3.6, now);
      if (ta > 0.01) {
        targetCtx.save();
        targetCtx.globalAlpha = ta;
        targetCtx.textAlign = 'center';
        targetCtx.font = '600 32px "Readex Pro", "IBM Plex Sans Arabic", sans-serif';
        targetCtx.fillStyle = config.palette.accent;
        targetCtx.shadowColor = config.palette.secondary;
        targetCtx.shadowBlur = 16;
        targetCtx.fillText(config.titleText.trim(), REF_W / 2, 66);
        targetCtx.restore();
      }
    }

    // Exact video-matched crisp terminal code block
    const nameLabel = config.signature.trim() || 'ahm3d.dev';
    drawCodeTerminal(targetCtx, REF_W, REF_H, REF_ART, seconds, nameLabel, sourceCodeForScroll);

    // Continue the exact same falling golden dust over the bottom code panel
    if (dustFade > 0.005) {
      const ds = pl.mesh.dustSeedData;
      for (let i = 0; i < dustLimit; i++) {
        const lifeOff = ds[i * 3];
        const xNorm = ds[i * 3 + 1];
        const spdSeed = ds[i * 3 + 2];
        const speedMul = 0.70 + spdSeed * 0.60;
        const life = (lifeOff + now * 0.12 * speedMul) % 1;
        const dy = life * REF_H;
        if (dy >= REF_ART) {
          const dx = (xNorm * 2 - 1 + Math.sin(life * 10 + spdSeed * 6.283) * 0.06) * 0.5 * REF_W + REF_W * 0.5;
          const alpha = Math.sin(life * Math.PI) * dustFade * 0.72;
          if (alpha > 0.025) {
            targetCtx.fillStyle = `rgba(${dustRgb.r},${dustRgb.g},${dustRgb.b},${alpha.toFixed(3)})`;
            const sz = 1.5 + (spdSeed > 0.7 ? 1.0 : 0);
            targetCtx.fillRect(dx, dy, sz, sz);
          }
        }
      }
    }

    targetCtx.restore();
  } else {
    const fitScale = Math.min(targetW / REF_W, targetH / REF_ART);
    const ox = (targetW - REF_W * fitScale) / 2;
    const oy = (targetH - REF_H * fitScale) / 2;
    targetCtx.drawImage(pl.canvas, ox, oy, REF_W * fitScale, REF_ART * fitScale);

    if (config.titleText.trim()) {
      const ta = smoothstep(2.0, 3.6, now);
      if (ta > 0.01) {
        targetCtx.save();
        targetCtx.globalAlpha = ta;
        targetCtx.textAlign = 'center';
        targetCtx.textBaseline = 'middle';
        const fSize = Math.round(Math.min(targetW, targetH) * 0.052);
        targetCtx.font = `600 ${fSize}px "Readex Pro", "IBM Plex Sans Arabic", sans-serif`;
        targetCtx.fillStyle = config.palette.accent;
        targetCtx.shadowColor = config.palette.secondary;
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
      targetCtx.fillStyle = 'rgba(235, 238, 246, 0.85)';
      targetCtx.fillText(config.signature.trim(), targetW / 2, targetH - Math.max(26, targetH * 0.045));
      targetCtx.restore();
    }
  }

  targetCtx.restore();
  return true;
}
