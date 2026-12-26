import type { AnimationConfig } from '../types/studio';
import {
  clamp,
  DiamondRng,
  DiamondSceneBuffer,
  DiamondSprite,
  dot3,
  evalBezier2D,
  evalCurve2D,
  evalCurve3D,
  facingMatrix,
  getPainterGrid,
  interp1D,
  mix3,
  mulRowMat3,
  parseDiamondPythonParams,
  PartsBuilder,
  polylineMeta,
  renderPainterToCanvas,
  samplePolyline,
  sideways2D,
  smoothstep,
  surfaceNormalsGrid,
  TAU,
  tone,
  unit2,
  unit3,
  type DiamondScriptKind,
  type DiamondScriptParams,
  type RGB,
  type Vec2,
  type Vec3,
} from './diamondPainter';

/* ─────────────────────────── Shared Geometry Helpers ─────────────────────────── */
function addGridToParts(
  parts: PartsBuilder,
  pos: Float32Array,
  col: Float32Array,
  shine: Float32Array,
  alpha: Float32Array | null,
  kind: number,
  count: number
): void {
  const layer = new Float32Array(count * 7);
  for (let i = 0; i < count; i++) {
    const a = alpha ? alpha[i] : 1;
    const o = i * 7;
    const c3 = i * 3;
    layer[o] = col[c3] * a;
    layer[o + 1] = col[c3 + 1] * a;
    layer[o + 2] = col[c3 + 2] * a;
    layer[o + 3] = shine[c3];
    layer[o + 4] = shine[c3 + 1];
    layer[o + 5] = shine[c3 + 2];
    layer[o + 6] = a;
  }
  parts.addRaw(pos, layer, kind, count);
}

interface PaperSpec {
  outline: Vec2[];
  shade: RGB;
  pale: RGB;
  opacity: number;
  bright: number;
}

function buildPaperSprite(
  spec: PaperSpec,
  knot: Vec2,
  lightDir: Vec3,
  paperLine: RGB,
  paperWarm: RGB,
  rimPale: RGB,
  rimWarm: RGB,
  creases: number,
  rng: DiamondRng,
  detail: number,
  paperKind: number
): DiamondSprite {
  const pts: Vec2[] = spec.outline.map((p) => [p[0] - knot[0], p[1] - knot[1]]);
  const { corners, span } = polylineMeta(pts);
  let far = 1;
  for (const p of pts) far = Math.max(far, Math.hypot(p[0], p[1]));

  const rows = Math.max(24, Math.round(far * detail * 1.15));
  const cols = Math.max(24, Math.round(span * detail * 1.15));
  const count = rows * cols;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const shine = new Float32Array(count * 3);
  const alpha = new Float32Array(count);

  const l2 = unit2([lightDir[0], lightDir[1]]);
  const swellPhase = rng.uniform(0, TAU);
  const washP1 = rng.uniform(0, TAU);
  const washP2 = rng.uniform(0, TAU);
  const facetJitter = new Float32Array(corners.length);
  for (let i = 0; i < corners.length; i++) facetJitter[i] = rng.uniform(-0.17, 0.17);

  const creaseData: Array<{ spot: number; bend: number; begin: number }> = [];
  for (let i = 0; i < creases; i++) {
    creaseData.push({ spot: rng.uniform(0.05, 0.95), bend: rng.normal(0, 0.1), begin: rng.uniform(0, 0.35) });
  }

  const cShade = tone(spec.shade);
  const cPale = tone(spec.pale);
  const cLine = tone(paperLine);
  const cWarm = tone(paperWarm);
  const cRimP = tone(rimPale);
  const cRimW = tone(rimWarm);
  const width = 0.95 / span;

  // Pre-sample rim polyline along `a`
  const rimX = new Float32Array(cols);
  const rimY = new Float32Array(cols);
  const rimFacet = new Int32Array(cols);
  for (let c = 0; c < cols; c++) {
    const a = cols > 1 ? c / (cols - 1) : 0;
    const [rx, ry, fi] = samplePolyline(pts, corners, a);
    rimX[c] = rx;
    rimY[c] = ry;
    rimFacet[c] = Math.min(Math.max(0, fi), Math.max(0, corners.length - 2));
  }

  for (let r = 0; r < rows; r++) {
    const t = 0.02 + 0.98 * (rows > 1 ? r / (rows - 1) : 0);
    const sinPiT = Math.sin(Math.PI * t);
    const tWarm = 0.55 * smoothstep(0.42, 0.05, t);
    const tGlintW = smoothstep(0.5, 1.0, t);
    const borderT = Math.exp(-((((1 - t) * far) / 1.9) ** 2));

    for (let c = 0; c < cols; c++) {
      const a = cols > 1 ? c / (cols - 1) : 0;
      const swell = 5.0 * sinPiT * Math.sin(TAU * 1.5 * a + swellPhase);
      const px = rimX[c] * t + swell * 0.3;
      const py = rimY[c] * t + swell * 0.1;
      const lean = (px * l2[0] + py * l2[1]) / far;

      let level = spec.bright + facetJitter[rimFacet[c]] + 0.26 * lean;
      const wash = Math.sin(7 * a + 3.1 * t + washP1) + Math.sin(15 * a - 4.3 * t + washP2);
      level += 0.15 * smoothstep(0.3, 0.6, wash) - 0.14 * smoothstep(-0.3, -0.7, wash);

      let line = 0;
      let glint = 0;
      for (let k = 1; k < corners.length - 1; k++) {
        const spot = corners[k];
        line += 0.8 * Math.exp(-((((a - spot) * t) / width) ** 2));
        if (a > spot) level += 0.16 * Math.exp(-(a - spot) / 0.05) * t;
      }
      for (const cr of creaseData) {
        const offset = (a - cr.spot - cr.bend * (1 - t) * (1 - t)) * Math.max(t, 0.1);
        const fade = smoothstep(cr.begin + 0.6, cr.begin + 0.25, t);
        line += 0.7 * fade * Math.exp(-((offset / width) ** 2));
        glint += fade * Math.exp(-(((offset - 3.2 * width) / (2.2 * width)) ** 2));
        if (offset > 0) level += 0.12 * fade * Math.exp(-offset / 0.04);
      }
      const cross = t - 0.62 - 0.35 * (a - 0.5);
      level += 0.1 * smoothstep(-0.004, 0.004, cross);
      glint += 0.45 * Math.exp(-((cross / (1.4 / far)) ** 2));

      const borderSide = Math.exp(-(((Math.min(a, 1 - a) * span * Math.max(t, 0.2)) / 1.6) ** 2));
      const border = Math.min(borderT + borderSide, 1);
      level = clamp(level, 0, 1);

      const sDark: Vec3 = [cShade[0] * 0.72, cShade[1] * 0.72, cShade[2] * 0.72];
      let rgb = mix3(sDark, cPale, level);
      const wm = 0.55 + 0.4 * level;
      rgb = mix3(rgb, [cWarm[0] * wm, cWarm[1] * wm, cWarm[2] * wm], tWarm);
      rgb = mix3(rgb, cLine, 0.75 * Math.min(line, 1));

      const lit = clamp(0.3 + 0.9 * lean, 0, 1) * spec.bright;
      const shP = (0.16 + 0.95 * lit) * border + 0.3 * lit * Math.min(glint, 1);
      const shW = 0.3 * lit * lit * tGlintW * smoothstep(0.35, 0.8, level);

      const i = r * cols + c;
      pos[i * 3] = px;
      pos[i * 3 + 1] = py;
      pos[i * 3 + 2] = 0;
      col[i * 3] = rgb[0];
      col[i * 3 + 1] = rgb[1];
      col[i * 3 + 2] = rgb[2];
      shine[i * 3] = cRimP[0] * shP + cRimW[0] * shW;
      shine[i * 3 + 1] = cRimP[1] * shP + cRimW[1] * shW;
      shine[i * 3 + 2] = cRimP[2] * shP + cRimW[2] * shW;
      alpha[i] = clamp(spec.opacity * (0.9 + 0.12 * level) + 0.2 * border, 0, 0.96);
    }
  }

  const parts = new PartsBuilder();
  addGridToParts(parts, pos, col, shine, alpha, paperKind, count);
  return parts.sprite(detail, 0, 0, 1);
}

function addStripToParts(
  parts: PartsBuilder,
  line: readonly Vec2[],
  widths: Float32Array,
  depth: number,
  dark: RGB,
  light: RGB,
  rimColor: RGB,
  shines: Float32Array,
  kind: number,
  rows: number,
  lightDir: Vec3
): void {
  const n = line.length;
  const sides = sideways2D(line);
  const l2 = unit2([lightDir[0], lightDir[1]]);
  const cDark = tone(dark);
  const cLight = tone(light);
  const cRim = tone(rimColor);

  const count = n * rows;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const shine = new Float32Array(count * 3);

  for (let i = 0; i < n; i++) {
    const sx = sides[i][0];
    const sy = sides[i][1];
    const toward = sx * l2[0] + sy * l2[1];
    const w = widths[i];
    const shAmt = shines[i];
    for (let r = 0; r < rows; r++) {
      const v = rows > 1 ? -1 + (2 * r) / (rows - 1) : 0;
      const lit = clamp(0.42 + 0.55 * toward * v, 0, 1) * Math.sqrt(clamp(1 - 0.75 * v * v, 0, 1));
      const glint = smoothstep(0.5, 0.9, toward * v) * shAmt;
      const rgb = mix3(cDark, cLight, lit);
      const idx = i * rows + r;
      pos[idx * 3] = line[i][0] + sx * w * v;
      pos[idx * 3 + 1] = line[i][1] + sy * w * v;
      pos[idx * 3 + 2] = depth;
      col[idx * 3] = rgb[0];
      col[idx * 3 + 1] = rgb[1];
      col[idx * 3 + 2] = rgb[2];
      shine[idx * 3] = cRim[0] * glint;
      shine[idx * 3 + 1] = cRim[1] * glint;
      shine[idx * 3 + 2] = cRim[2] * glint;
    }
  }
  addGridToParts(parts, pos, col, shine, null, kind, count);
}

function buildStemsSprite(
  stems: ReadonlyArray<[Vec2, Vec2, Vec2, number]>,
  knot: Vec2,
  dark: RGB,
  light: RGB,
  rimWarm: RGB,
  lightDir: Vec3,
  detail: number,
  stemKind: number,
  isLower: boolean
): DiamondSprite {
  const parts = new PartsBuilder();
  const cLight = tone(light);
  const cRim = tone(rimWarm);
  stems.forEach(([st, ctl, en, w], num) => {
    const p0: Vec2 = [st[0] - knot[0], st[1] - knot[1]];
    const p1: Vec2 = [ctl[0] - knot[0], ctl[1] - knot[1]];
    const p2: Vec2 = [en[0] - knot[0], en[1] - knot[1]];
    const dist = Math.hypot(p2[0] - p0[0], p2[1] - p0[1]);
    const steps = Math.max(24, Math.round(2.5 * detail * dist));
    const line: Vec2[] = new Array(steps);
    const widths = new Float32Array(steps);
    const shines = new Float32Array(steps);
    for (let i = 0; i < steps; i++) {
      const t = steps > 1 ? i / (steps - 1) : 0;
      line[i] = evalBezier2D(p0, p1, p2, t);
      const knots = Math.exp(-(((t - 0.6 - 0.06 * (num % 4)) / 0.02) ** 2));
      widths[i] = w * (1 - 0.2 * t) * (1 + 0.22 * knots);
      shines[i] = 0.3 * t;
    }
    addStripToParts(parts, line, widths, -0.2 * num, dark, light, rimWarm, shines, stemKind, Math.max(5, Math.round(5 * w * detail)), lightDir);

    if (isLower) {
      const discN = 32;
      const rings = 6;
      const dCount = discN * rings;
      const dp = new Float32Array(dCount * 3);
      const dc = new Float32Array(dCount * 3);
      const ds = new Float32Array(dCount * 3);
      for (let a = 0; a < discN; a++) {
        const ang = (TAU * a) / discN;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        for (let r = 0; r < rings; r++) {
          const rad = (r / (rings - 1)) * 0.8 * w;
          const idx = a * rings + r;
          dp[idx * 3] = p2[0] + ca * rad;
          dp[idx * 3 + 1] = p2[1] + 0.5 * sa * rad;
          dp[idx * 3 + 2] = 1;
          dc[idx * 3] = cLight[0] * 1.1;
          dc[idx * 3 + 1] = cLight[1] * 1.1;
          dc[idx * 3 + 2] = cLight[2] * 1.1;
          ds[idx * 3] = cRim[0] * 0.1;
          ds[idx * 3 + 1] = cRim[1] * 0.1;
          ds[idx * 3 + 2] = cRim[2] * 0.1;
        }
      }
      addGridToParts(parts, dp, dc, ds, null, stemKind, dCount);
    }
  });
  return parts.sprite(detail, 0.35, 0, 1);
}

function buildLeafSprite(
  start: Vec2,
  control: Vec2,
  end: Vec2,
  width: number,
  bright: number,
  toothed: boolean,
  dark: RGB,
  light: RGB,
  rimWarm: RGB,
  lightDir: Vec3,
  detail: number,
  leafKind: number
): DiamondSprite {
  const len = 1.2 * Math.hypot(end[0] - start[0], end[1] - start[1]);
  const rows = Math.max(20, Math.round(2.4 * detail * len));
  const cols = Math.max(10, Math.round(4.5 * detail * width));
  const line: Vec2[] = new Array(rows);
  for (let i = 0; i < rows; i++) {
    const t = rows > 1 ? i / (rows - 1) : 0;
    const p = evalBezier2D(start, control, end, t);
    line[i] = [p[0] - start[0], p[1] - start[1]];
  }
  const sides = sideways2D(line);
  const l2 = unit2([lightDir[0], lightDir[1]]);
  const cDark = tone(dark);
  const cLight = tone(light);
  const cRim = tone(rimWarm);

  const count = rows * cols;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const shine = new Float32Array(count * 3);

  for (let r = 0; r < rows; r++) {
    const t = rows > 1 ? r / (rows - 1) : 0;
    const teeth = toothed ? 1 - 0.13 * ((11 * t) % 1) * smoothstep(0.08, 0.2, t) : 1 - 0.3 * t;
    const shape = width * Math.sin(Math.PI * t ** (toothed ? 0.75 : 0.8)) ** 0.85 * teeth;
    const sideDot = sides[r][0] * l2[0] + sides[r][1] * l2[1];
    const edgeT = smoothstep(0.1, 0.45, t);
    for (let c = 0; c < cols; c++) {
      const v = cols > 1 ? -1 + (2 * c) / (cols - 1) : 0;
      const branching = Math.sin(Math.PI * ((toothed ? 6 : 7) * t - 1.9 * Math.abs(v)));
      const vein = Math.exp(-((v / 0.065) ** 2)) + 0.4 * Math.exp(-((branching / 0.19) ** 2));
      const half = (v >= 0 ? 1 : -1) * sideDot;
      const lit = clamp(bright * ((toothed ? 0.52 : 0.34) + 0.34 * half + 0.25 * vein), 0, 1);
      const edge = smoothstep(0.86, 0.97, Math.abs(v)) * edgeT;
      const rgb = mix3(cDark, cLight, lit);
      const idx = r * cols + c;
      pos[idx * 3] = line[r][0] + sides[r][0] * shape * v;
      pos[idx * 3 + 1] = line[r][1] + sides[r][1] * shape * v;
      pos[idx * 3 + 2] = 0;
      col[idx * 3] = rgb[0];
      col[idx * 3 + 1] = rgb[1];
      col[idx * 3 + 2] = rgb[2];
      const sh = (toothed ? 0.3 : 0.22) * bright * edge;
      shine[idx * 3] = cRim[0] * sh;
      shine[idx * 3 + 1] = cRim[1] * sh;
      shine[idx * 3 + 2] = cRim[2] * sh;
    }
  }
  const parts = new PartsBuilder();
  addGridToParts(parts, pos, col, shine, null, leafKind, count);
  return parts.sprite(detail, 0.42, 0, 1);
}

function addRibbonToParts(
  parts: PartsBuilder,
  spine: readonly Vec2[],
  sides: readonly Vec2[],
  widths: Float32Array,
  depths: Float32Array,
  shades: Float32Array,
  dark: RGB,
  body: RGB,
  light: RGB,
  shineC: RGB,
  rng: DiamondRng,
  rows: number,
  ribbonKind: number,
  forked = false,
  threadMode = false
): void {
  const cDark = tone(dark);
  const cBody = tone(body);
  const cLight = tone(light);
  const cShine = tone(shineC);
  const phase = rng.uniform(0, TAU);
  const n = spine.length;
  const posList: number[] = [];
  const colList: number[] = [];
  const shList: number[] = [];

  for (let i = 0; i < n; i++) {
    const along = n > 1 ? i / (n - 1) : 0;
    const sh = clamp(shades[i], 0, 1);
    const w = widths[i];
    const z = depths[i];
    for (let r = 0; r < rows; r++) {
      const v = rows > 1 ? -1 + (2 * r) / (rows - 1) : 0;
      if (forked && along >= 0.99 - (threadMode ? 0.075 * (1 - Math.abs(v)) : 0.035 * (1 + v))) continue;
      const silk = 0.5 + 0.5 * Math.sin(TAU * (threadMode ? 3.5 : 1.6) * v + phase);
      const thread = threadMode
        ? Math.exp(-((Math.sin(Math.PI * 3 * (v + 1)) / 0.2) ** 2)) * (Math.abs(v) < 0.9 ? 1 : 0)
        : 0;
      const edge = smoothstep(0.8, 0.94, Math.abs(v));
      const lit = clamp(sh * (0.72 + 0.36 * silk), 0, 1);
      let rgb = mix3([cDark[0] * 0.78, cDark[1] * 0.78, cDark[2] * 0.78], cBody, smoothstep(0.05, 0.5, lit));
      rgb = mix3(rgb, cLight, smoothstep(0.45, 1.0, lit));
      const sPow = threadMode
        ? (0.16 + 0.42 * sh) * edge + 0.4 * sh * sh * thread + 0.26 * sh ** 4
        : (0.08 + 0.34 * sh) * edge + 0.42 * sh ** 4 * silk;
      posList.push(spine[i][0] + sides[i][0] * w * v, spine[i][1] + sides[i][1] * w * v, z);
      colList.push(rgb[0], rgb[1], rgb[2]);
      shList.push(cShine[0] * sPow, cShine[1] * sPow, cShine[2] * sPow);
    }
  }
  const count = posList.length / 3;
  addGridToParts(parts, new Float32Array(posList), new Float32Array(colList), new Float32Array(shList), null, ribbonKind, count);
}

interface SceneStageSnapshot {
  image: Float32Array;
  kind: Uint8Array;
  startSec: number;
  endSec: number;
  mode: 'fade' | 'up' | 'radial';
  originNormX?: number;
  originNormY?: number;
}

interface BuiltSceneResult {
  buffer: DiamondSceneBuffer;
  stages: SceneStageSnapshot[];
  knotWorld: Vec2;
  petalsCount: number;
  sparkSpots: Array<{ x: number; y: number; reach: number; phase: number }>;
  crownNormX: number;
  crownNormY: number;
}

/* ─────────────────────────── SCENE 1: PEONY BOUQUET (peony_bouquet_8fc853fe.py) ─────────────────────────── */
function buildPeonyScene(
  sampleW: number,
  sampleH: number,
  params: DiamondScriptParams
): BuiltSceneResult {
  const SEED = params.seed ?? 31;
  const FRAME_WIDTH = 690.0;
  const CAMERA_CENTER: Vec2 = [388.0, 795.0];
  const BOUQUET_TILT = params.bouquetTilt ?? -0.0259;
  const BOUQUET_SHIFT: Vec2 = [0.0, 6.28];
  const KNOT: Vec2 = [243.0, 965.0];
  const LIGHT: Vec3 = [-0.42, -0.76, 0.5];
  const FOLD_SHADOW = params.foldShadow ?? 0.62;
  const SHEEN = 1.714;
  const SHEEN_DEPTH = 0.26;
  const RIBBON_WAVE = 15.0;

  const PETAL_DEEP = params.petalDeep ?? [150, 26, 46];
  const PETAL_BODY = params.petalBody ?? [238, 92, 106];
  const PETAL_PALE = params.petalPale ?? [255, 164, 160];
  const PETAL_WARM = params.petalWarm ?? [238, 112, 66];
  const PETAL_VEIN = params.petalVein ?? [168, 52, 64];
  const RIM_PALE: RGB = [255, 226, 214];
  const RIM_WARM: RGB = [255, 168, 146];
  const PAPER_LINE: RGB = [140, 52, 60];
  const PAPER_WARM: RGB = [232, 110, 100];
  const STEM_DARK = params.stemDark ?? [38, 44, 24];
  const STEM_LIGHT = params.stemLight ?? [126, 134, 76];
  const TWIG_DARK: RGB = [78, 46, 44];
  const TWIG_LIGHT: RGB = [168, 116, 104];
  const LEAF_DARK = params.leafDark ?? [34, 54, 40];
  const LEAF_LIGHT = params.leafLight ?? [148, 168, 122];
  const FILLER_DARK: RGB = [116, 52, 92];
  const FILLER_LIGHT: RGB = [240, 186, 214];
  const BUD_PINK: RGB = [255, 168, 172];
  const BUD_PALE: RGB = [255, 232, 226];
  const RIBBON_DARK = params.ribbonDark ?? [120, 38, 72];
  const RIBBON_BODY = params.ribbonBody ?? [226, 110, 152];
  const RIBBON_LIGHT = params.ribbonLight ?? [255, 172, 200];
  const RIBBON_SHINE = params.ribbonShine ?? [255, 226, 236];
  const SPARKLE_COLOR: RGB = [255, 238, 232];
  const DUST_COLORS: RGB[] = [[255, 206, 200], [255, 240, 236], [255, 196, 160]];

  const PETAL_M = 1, STEM_M = 2, LEAF_M = 3, PAPER_M = 4, RIBBON_M = 5, FILLER_M = 6, SPARK_M = 7;

  const FLOWERS: Array<[number, number, number, number, number, number, number]> = [
    [424.22, 551.57, 82.0, 0.06, -0.42, 0.4, -0.036],
    [306.33, 621.4, 82.0, -0.16, -0.62, 1.9, 0.0243],
    [537.57, 613.53, 85.0, 0.74, -0.3, 3.1, 0.0202],
    [416.65, 714.91, 83.0, 0.46, 0.02, 5.0, -0.0374],
  ];
  const PETAL_LAYERS: Array<[number, number]> = [[0.0, 3], [0.2, 4], [0.42, 5], [0.63, 6], [0.83, 6], [1.0, 6]];

  const PAPER_BACK: PaperSpec[] = [
    { outline: [[282, 575], [358, 448], [438, 453], [476, 570]], shade: [176, 104, 98], pale: [244, 178, 164], opacity: 0.8, bright: 0.55 },
    { outline: [[226, 640], [245, 578], [278, 508], [345, 548]], shade: [150, 104, 98], pale: [232, 190, 174], opacity: 0.82, bright: 0.5 },
    { outline: [[480, 620], [600, 648], [687, 642], [590, 742], [540, 830]], shade: [138, 98, 104], pale: [242, 208, 210], opacity: 0.86, bright: 0.52 },
    { outline: [[222, 650], [262, 590], [400, 560], [530, 640], [548, 790]], shade: [84, 30, 30], pale: [168, 76, 68], opacity: 0.88, bright: 0.28 },
  ];
  const PAPER_FRONT: PaperSpec[] = [
    { outline: [[300, 972], [355, 977], [470, 905], [582, 822], [566, 792], [420, 845]], shade: [132, 92, 100], pale: [222, 178, 180], opacity: 0.84, bright: 0.46 },
    { outline: [[254, 806], [306, 832], [318, 822], [573, 730], [598, 780], [560, 806]], shade: [146, 106, 112], pale: [236, 196, 196], opacity: 0.8, bright: 0.5 },
    { outline: [[197, 925], [161, 820], [181, 700], [165, 601], [262, 584]], shade: [188, 78, 72], pale: [255, 196, 178], opacity: 0.9, bright: 0.6 },
  ];
  const PAPER_SKIRT: PaperSpec = {
    outline: [[200, 946], [135, 998], [95, 1045], [90, 1075], [116, 1142], [190, 1157], [245, 1132], [279, 1078], [274, 985]],
    shade: [136, 92, 98], pale: [240, 188, 186], opacity: 0.84, bright: 0.5,
  };
  const PAPER_APRON: PaperSpec = {
    outline: [[206, 957], [150, 1003], [134, 1062], [196, 1078], [236, 1050], [266, 1010]],
    shade: [178, 104, 108], pale: [250, 190, 188], opacity: 0.46, bright: 0.56,
  };
  const STEMS: Array<[Vec2, Vec2, Vec2, number]> = [
    [[250, 955], [330, 800], [424, 580], 5.0],
    [[246, 955], [290, 820], [315, 660], 4.6],
    [[254, 955], [400, 820], [530, 650], 5.0],
    [[252, 955], [330, 860], [415, 740], 4.6],
    [[248, 955], [300, 820], [362, 690], 3.6],
    [[250, 955], [340, 840], [470, 680], 3.6],
  ];
  const LOWER_STEMS: Array<[Vec2, Vec2, Vec2, number]> = [
    [[244, 968], [212, 1060], [120, 1160], 5.4],
    [[240, 968], [222, 1060], [180, 1139], 5.6],
    [[246, 968], [222, 1040], [174, 1108], 4.4],
    [[249, 968], [238, 1040], [212, 1108], 4.2],
  ];
  const LEAVES: Array<[Vec2, Vec2, Vec2, number, number]> = [
    [[322, 850], [296, 792], [258, 806], 12.0, -0.0518],
    [[338, 800], [330, 750], [352, 712], 9.0, -0.0007],
    [[300, 830], [280, 770], [292, 716], 8.5, 0.052],
    [[400, 800], [440, 776], [486, 790], 13.0, -0.0127],
    [[440, 720], [474, 690], [480, 648], 12.0, -0.0487],
    [[350, 820], [376, 776], [372, 742], 11.0, 0.0253],
  ];
  const FILLERS: Array<[number, number, number, number]> = [
    [496.42, 689.21, 20, -0.0495], [523.01, 713.0, 22, -0.0327], [505.09, 735.53, 19, 0.0141],
    [479.86, 714.86, 18, 0.048], [537.6, 737.77, 17, 0.0377], [514.79, 757.2, 16, -0.0072],
    [478.19, 744.93, 16, -0.0455], [494.93, 768.82, 14, -0.042], [534.43, 700.38, 16, 0.0002],
    [453.38, 641.08, 16, 0.0422], [465.53, 654.34, 13, 0.0454], [440.31, 655.09, 12, 0.0069],
    [353.48, 772.89, 18, -0.0379], [370.5, 792.68, 17, -0.0479], [388.73, 810.93, 16, -0.0138],
    [358.43, 804.59, 14, 0.033], [400.64, 796.17, 14, 0.0494], [341.57, 750.11, 13, 0.0205],
    [282.04, 690.8, 12, -0.0273], [296.85, 710.2, 14, -0.05], [285.19, 743.15, 13, -0.0267],
    [309.4, 767.5, 14, 0.0212], [301.17, 784.98, 12, 0.0496], [417.87, 812.76, 14, 0.0324],
    [461.02, 792.82, 14, -0.0145], [441.58, 805.03, 13, -0.0481],
  ];
  const SPRIGS: Array<[Vec2, Vec2, number, number, number, number]> = [
    [[350, 585], [282, 452], 7, 3.4, 0, -0.0437],
    [[385, 560], [352, 462], 8, 5.0, 1, -0.0309],
    [[262, 615], [178, 528], 7, 4.4, 0, 0.0315],
    [[440, 520], [404, 440], 5, 7.5, 1, 0.0826],
    [[488, 560], [478, 462], 6, 8.5, 1, -0.0269],
    [[500, 560], [556, 478], 7, 9.5, 1, -0.0919],
    [[560, 640], [634, 566], 7, 3.8, 0, 0.0121],
  ];
  const BOW_RINGS: Array<[Vec2[], number, Vec2, number]> = [
    [[[0, 0], [-22, -14], [-54, -12], [-72, 6], [-56, 18], [-26, 12], [0, 3]], 8.5, [0.45, 0.89], 0.4],
    [[[0, 0], [20, -16], [46, -22], [64, -8], [52, 8], [24, 9], [0, 3]], 8.0, [0.3, 0.95], 1.4],
  ];
  const TAILS: Array<[Vec2[], number, Vec2]> = [
    [[[0, 2], [-34, 18], [-72, 46], [-88, 84], [-84, 122]], 8.0, [4.97, 3.256]],
    [[[6, 4], [18, 60], [17, 130], [22, 208], [44, 274]], 7.0, [0.286, 4.856]],
    [[[8, 2], [62, 30], [92, 96], [116, 164], [176, 228], [268, 262]], 7.6, [1.686, 6.256]],
  ];
  const BACK_PETALS: Array<[Vec2, number, Vec3, number, number]> = [
    [[298.2, 346.7], 30.36, [0.738, 0.495, 6.107], 0.668, 1.0],
    [[426.5, 340.5], 31.35, [-0.656, 1.05, 4.312], 0.905, 1.0],
    [[392.3, 290.3], 39.37, [-0.558, -0.006, 1.375], 0.904, 1.0],
    [[594.0, 254.2], 44.3, [0.394, 0.047, 1.279], 0.822, 1.0],
    [[370.2, 304.0], 30.82, [-0.327, 1.077, 4.342], 0.889, 1.0],
    [[333.0, 374.6], 37.76, [-0.029, -0.296, 5.951], 0.838, 1.0],
    [[312.5, 193.3], 48.48, [0.506, 0.018, 1.496], 0.801, 1.0],
    [[383.9, 485.6], 8.04, [0.209, 1.033, 4.679], 0.724, 0.523],
    [[448.4, 475.9], 13.31, [-0.75, -0.292, 5.714], 0.768, 1.0],
  ];
  const FRONT_PETALS: Array<[Vec2, number, Vec3, number, number]> = [
    [[630.9, 219.5], 44.7, [0.018, 0.916, 2.687], 0.686, 1.0],
    [[303.6, 161.5], 32.3, [0.271, -0.231, 0.297], 0.831, 1.0],
    [[390.6, 604.3], 34.56, [0.564, 1.139, 0.452], 0.786, 1.0],
    [[474.1, 596.6], 24.99, [-0.345, -0.071, 3.89], 0.992, 1.0],
    [[296.5, 347.4], 36.83, [-0.583, 1.041, 0.052], 0.772, 1.0],
    [[211.9, 345.3], 31.76, [-0.013, 1.17, 0.202], 0.81, 1.0],
    [[621.8, 460.6], 40.53, [-0.35, -0.123, 1.658], 0.813, 1.0],
    [[498.6, 478.9], 26.81, [0.202, -0.048, 2.759], 0.772, 1.0],
    [[329.0, 373.4], 45.43, [-0.721, 0.797, 0.678], 0.776, 1.0],
    [[667.7, 382.8], 32.46, [-0.276, 0.527, 4.446], 0.908, 1.0],
    [[514.2, 310.0], 27.2, [-0.455, 0.105, 3.568], 0.779, 1.0],
    [[308.3, 415.4], 36.19, [0.119, -0.217, 1.452], 0.897, 1.0],
    [[462.9, 275.0], 42.85, [-0.482, 0.832, 5.21], 0.938, 1.0],
    [[335.6, 559.1], 25.71, [0.625, 1.092, 1.486], 0.946, 1.0],
    [[300.7, 278.4], 41.26, [-0.664, 0.945, 5.73], 0.691, 1.0],
    [[519.8, 397.9], 37.49, [0.567, 0.98, 3.065], 0.742, 1.0],
    [[487.1, 362.6], 24.16, [0.233, 1.103, 3.902], 0.786, 1.0],
    [[271.8, 382.2], 46.38, [0.168, -0.202, 1.659], 0.891, 1.0],
    [[537.7, 336.8], 26.06, [0.273, 1.038, 0.989], 0.679, 1.0],
    [[446.0, 299.2], 24.38, [0.656, 0.986, 0.434], 0.858, 1.0],
    [[455.4, 324.8], 36.26, [-0.619, 0.769, 2.393], 0.857, 1.0],
    [[332.5, 608.1], 12.51, [0.749, 0.127, 3.969], 0.803, 1.0],
    [[446.0, 263.6], 12.86, [0.705, -0.043, 0.862], 0.96, 1.0],
    [[199.1, 210.8], 14.29, [0.182, 1.043, 6.25], 0.899, 1.0],
    [[257.8, 587.8], 13.51, [-0.679, -0.275, 6.121], 0.908, 1.0],
  ];

  // Fit full bouquet + floating petals comfortably inside sampleW × sampleH
  const k = Math.min(sampleW / FRAME_WIDTH, sampleH / 1020) * 0.94;
  const shiftX = sampleW * 0.5 - CAMERA_CENTER[0] * k;
  const shiftY = sampleH * 0.54 - 745.0 * k;
  const detail = k * 1.1;

  const posed = (p: Vec2): Vec2 => {
    const c = Math.cos(BOUQUET_TILT);
    const s = Math.sin(BOUQUET_TILT);
    const dx = p[0] - CAMERA_CENTER[0];
    const dy = p[1] - CAMERA_CENTER[1];
    return [dx * c - dy * s + CAMERA_CENTER[0] + BOUQUET_SHIFT[0], dx * s + dy * c + CAMERA_CENTER[1] + BOUQUET_SHIFT[1]];
  };

  const buffer = new DiamondSceneBuffer(sampleW, sampleH, k, shiftX, shiftY);
  const lightUnit = unit3(LIGHT);
  const toward = unit2([LIGHT[0], LIGHT[1]]);
  const cDeep = tone(PETAL_DEEP);
  const cBody = tone(PETAL_BODY);
  const cPale = tone(PETAL_PALE);
  const cWarm = tone(PETAL_WARM);
  const cVein = tone(PETAL_VEIN);
  const cRimP = tone(RIM_PALE);
  const cRimW = tone(RIM_WARM);

  const peonyPetalColor = (u: number, v: number, light: number, warm: number, wave1: number): Vec3 => {
    let rgb = mix3(cDeep, cBody, smoothstep(0, 0.62, u));
    rgb = mix3(rgb, cPale, 0.62 * smoothstep(0.6, 1.0, u));
    const vein = Math.exp(-((Math.sin(Math.PI * (4.5 * v + 0.5 * Math.sin(3 * u + wave1) * v)) / 0.2) ** 2));
    rgb = mix3(rgb, cVein, 0.2 * vein * smoothstep(0.2, 0.5, u) * smoothstep(1.0, 0.8, u));
    rgb = mix3(rgb, cWarm, warm);
    const lc = clamp(light, 0, 1.2);
    const br = 0.44 + 0.66 * lc;
    const tint = mix3([1.0, 0.86, 0.94], [1, 1, 1], lc);
    return [rgb[0] * br * tint[0], rgb[1] * br * tint[1], rgb[2] * br * tint[2]];
  };

  // Dust motes
  const dRng = new DiamondRng(SEED, 53);
  const dustCount = 150;
  for (let i = 0; i < dustCount; i++) {
    const near = dRng.random() < 0.5;
    const dx = near ? dRng.normal(0, 190) + 400 : CAMERA_CENTER[0] + dRng.uniform(-1, 1) * 0.5 * FRAME_WIDTH;
    const dy = near ? dRng.normal(0, 170) + 520 : CAMERA_CENTER[1] + dRng.uniform(-1, 1) * 0.85 * FRAME_WIDTH;
    const sz = 0.8 + 2.0 * dRng.random() ** 3.5;
    const dim = Math.sin(Math.PI * dRng.random()) ** 1.5 * dRng.uniform(0.45, 1.0);
    const amt = 1.9 * dim * dRng.uniform(0.35, 1.0);
    const dc = tone(DUST_COLORS[dRng.integers(0, 3)]);
    buffer.addDustDot(dx, dy, sz, amt, dc, SPARK_M);
  }

  // Helper to stamp floating 3D petal
  const drawFloatingPetal = (spot: Vec2, size: number, pose: Vec3, light: number, fade: number, num: number, groupLen: number) => {
    const pRng = new DiamondRng(SEED, 51, groupLen, num);
    const wave = [pRng.uniform(0, TAU), pRng.uniform(0, TAU), pRng.uniform(0, TAU)];
    const cnt = Math.max(12, Math.round(2.4 * size * k));
    const mat = facingMatrix(pose[0], pose[1], pose[2]);
    const pos = new Float32Array(cnt * cnt * 3);
    for (let r = 0; r < cnt; r++) {
      const u = 0.02 + 0.98 * (r / (cnt - 1));
      const wide = 0.62 * u ** 0.62 * Math.sqrt(clamp(1.01 - u ** 5, 0, 1)) * 0.78;
      for (let c = 0; c < cnt; c++) {
        const v = -1 + (2 * c) / (cnt - 1);
        const ripple = Math.sin(5 * v + wave[0]) + 0.6 * Math.sin(11 * v + wave[1]);
        const lx = u * (1 - 0.08 * v * v) + 0.018 * ripple * u ** 6 - 0.55;
        const ly = v * wide;
        const lz = 0.42 * u ** 1.8 + 0.26 * v * v * u + 0.02 * ripple * u ** 3 - 0.15;
        const rot = mulRowMat3(lx, ly, lz, mat);
        const o = (r * cnt + c) * 3;
        pos[o] = rot[0] * size;
        pos[o + 1] = rot[1] * size;
        pos[o + 2] = rot[2] * size;
      }
    }
    const norms = surfaceNormalsGrid(pos, cnt, cnt);
    const col = new Float32Array(cnt * cnt * 3);
    const sh = new Float32Array(cnt * cnt * 3);
    for (let r = 0; r < cnt; r++) {
      const u = 0.02 + 0.98 * (r / (cnt - 1));
      for (let c = 0; c < cnt; c++) {
        const v = -1 + (2 * c) / (cnt - 1);
        const idx = r * cnt + c;
        const ndl = clamp(norms[idx * 3] * lightUnit[0] + norms[idx * 3 + 1] * lightUnit[1] + norms[idx * 3 + 2] * lightUnit[2], 0, 1);
        const level = light * (0.4 + 0.72 * ndl) + 0.12 * u;
        const edge = Math.max(smoothstep(0.93, 0.985, u), smoothstep(0.91, 0.98, Math.abs(v)) * smoothstep(0.2, 0.5, u));
        const rgb = peonyPetalColor(0.3 + 0.7 * u, v, level, 0, wave[1]);
        col[idx * 3] = rgb[0];
        col[idx * 3 + 1] = rgb[1];
        col[idx * 3 + 2] = rgb[2];
        const sp = light * (0.14 * u * u + 0.5 * edge);
        sh[idx * 3] = cRimP[0] * sp;
        sh[idx * 3 + 1] = cRimP[1] * sp;
        sh[idx * 3 + 2] = cRimP[2] * sp;
      }
    }
    const parts = new PartsBuilder();
    addGridToParts(parts, pos, col, sh, null, PETAL_M, cnt * cnt);
    buffer.stamp(parts.sprite(k, 0, 0, 1), spot[0], spot[1], 0, SHEEN, SHEEN_DEPTH, fade);
  };

  const stages: SceneStageSnapshot[] = [];
  const kp = posed(KNOT);
  const knotNormX = clamp((kp[0] * k + shiftX) / sampleW, 0.15, 0.85);
  const knotNormY = clamp((kp[1] * k + shiftY) / sampleH, 0.4, 0.96);
  const crownNormX = 0.5;
  const crownNormY = 0.36;

  // Stage 0 (0.00s): Single glowing pink floating petal on pure black (exact match to 00:00 video frame!)
  if (BACK_PETALS.length > 0) {
    const [pt, sz, pose, lt, fd] = BACK_PETALS[0];
    drawFloatingPetal(pt, sz, pose, lt, fd, 0, BACK_PETALS.length);
  }
  stages.push({ ...buffer.snapshot(), startSec: 0, endSec: 0.45, mode: 'fade' });

  // Remaining back floating petals
  for (let i = 1; i < BACK_PETALS.length; i++) {
    const [pt, sz, pose, lt, fd] = BACK_PETALS[i];
    drawFloatingPetal(pt, sz, pose, lt, fd, i, BACK_PETALS.length);
  }

  // Back paper
  PAPER_BACK.forEach((spec, i) => {
    const spr = buildPaperSprite(spec, KNOT, LIGHT, PAPER_LINE, PAPER_WARM, RIM_PALE, RIM_WARM, 7, new DiamondRng(SEED, 40, i), detail, PAPER_M);
    buffer.stamp(spr, kp[0], kp[1], BOUQUET_TILT, SHEEN - i, SHEEN_DEPTH);
  });

  // Skirt + lower stems + apron
  const skirtSpr = buildPaperSprite(PAPER_SKIRT, KNOT, LIGHT, PAPER_LINE, PAPER_WARM, RIM_PALE, RIM_WARM, 7, new DiamondRng(SEED, 40, 7), detail, PAPER_M);
  buffer.stamp(skirtSpr, kp[0], kp[1], BOUQUET_TILT, SHEEN, SHEEN_DEPTH);
  buffer.stamp(buildStemsSprite(LOWER_STEMS, KNOT, STEM_DARK, STEM_LIGHT, RIM_WARM, LIGHT, detail, STEM_M, true), kp[0], kp[1], BOUQUET_TILT, SHEEN, SHEEN_DEPTH);
  const apronSpr = buildPaperSprite(PAPER_APRON, KNOT, LIGHT, PAPER_LINE, PAPER_WARM, RIM_PALE, RIM_WARM, 7, new DiamondRng(SEED, 40, 8), detail, PAPER_M);
  buffer.stamp(apronSpr, kp[0], kp[1], BOUQUET_TILT, SHEEN, SHEEN_DEPTH);
  stages.push({ ...buffer.snapshot(), startSec: 0.45, endSec: 1.45, mode: 'up', originNormX: knotNormX, originNormY: knotNormY });

  // Small blossom helper (for fillers & sprigs)
  const addBlossom = (parts: PartsBuilder, center: Vec3, size: number, mat: Float32Array, dark: RGB, lightC: RGB, shineMul: number, rng: DiamondRng, petals: number) => {
    const cnt = Math.max(8, Math.round(2.4 * size * detail));
    const cD = tone(dark);
    const cL = tone(lightC);
    const begin = rng.uniform(0, TAU);
    for (let pn = 0; pn < petals; pn++) {
      const ang = begin + (TAU * pn) / petals + rng.normal(0, 0.1);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const pos = new Float32Array(cnt * cnt * 3);
      for (let r = 0; r < cnt; r++) {
        const u = 0.05 + 0.95 * (r / (cnt - 1));
        const wide = 0.6 * u ** 0.8 * Math.sqrt(clamp(1.06 - u ** 3, 0, 1));
        for (let c = 0; c < cnt; c++) {
          const v = -1 + (2 * c) / (cnt - 1);
          const along = u * (1 - 0.1 * v * v);
          const across = (v * wide * 4.4) / petals;
          const lx = along * ca - across * sa;
          const ly = along * sa + across * ca;
          const lz = 0.4 * u ** 1.6 + 0.12 * v * v + 0.02 * pn;
          const rot = mulRowMat3(lx, ly, lz, mat);
          const o = (r * cnt + c) * 3;
          pos[o] = rot[0] * size + center[0];
          pos[o + 1] = rot[1] * size + center[1];
          pos[o + 2] = rot[2] * size + center[2];
        }
      }
      const norms = surfaceNormalsGrid(pos, cnt, cnt);
      const col = new Float32Array(cnt * cnt * 3);
      const sh = new Float32Array(cnt * cnt * 3);
      for (let r = 0; r < cnt; r++) {
        const u = 0.05 + 0.95 * (r / (cnt - 1));
        for (let c = 0; c < cnt; c++) {
          const v = -1 + (2 * c) / (cnt - 1);
          const idx = r * cnt + c;
          const ndl = norms[idx * 3] * lightUnit[0] + norms[idx * 3 + 1] * lightUnit[1] + norms[idx * 3 + 2] * lightUnit[2];
          const lit = clamp(0.08 + 0.38 * u + 0.4 * ndl, 0, 1);
          const edge = Math.max(smoothstep(0.86, 0.97, u), smoothstep(0.86, 0.97, Math.abs(v)) * smoothstep(0.4, 0.7, u));
          const tw = smoothstep(-0.2, 0.9, ((pos[idx * 3] - center[0]) * toward[0] + (pos[idx * 3 + 1] - center[1]) * toward[1]) / size);
          const rgb = mix3(cD, cL, lit);
          col[idx * 3] = rgb[0];
          col[idx * 3 + 1] = rgb[1];
          col[idx * 3 + 2] = rgb[2];
          const sp = shineMul * (0.25 + tw) * edge;
          sh[idx * 3] = cRimP[0] * sp;
          sh[idx * 3 + 1] = cRimP[1] * sp;
          sh[idx * 3 + 2] = cRimP[2] * sp;
        }
      }
      addGridToParts(parts, pos, col, sh, null, FILLER_M, cnt * cnt);
    }
  };

  // Sprigs
  SPRIGS.forEach(([st, en, twigs, sz, pink, tilt], i) => {
    const rng = new DiamondRng(SEED, 30, i);
    const parts = new PartsBuilder();
    const relEnd: Vec2 = [en[0] - st[0], en[1] - st[1]];
    const len = Math.hypot(relEnd[0], relEnd[1]) || 1;
    const norm: Vec2 = [-relEnd[1] / len, relEnd[0] / len];
    const mSteps = Math.max(16, Math.round(2.5 * detail * len));
    const main: Vec2[] = new Array(mSteps);
    const mw = new Float32Array(mSteps);
    const ms = new Float32Array(mSteps);
    const bendN = rng.normal(0, 0.12) * len;
    const ctl: Vec2 = [0.5 * relEnd[0] + norm[0] * bendN, 0.5 * relEnd[1] + norm[1] * bendN];
    for (let j = 0; j < mSteps; j++) {
      const t = j / (mSteps - 1);
      main[j] = evalBezier2D([0, 0], ctl, relEnd, t);
      mw[j] = 1.5 - 0.7 * t;
      ms[j] = 0.3;
    }
    addStripToParts(parts, main, mw, 0, TWIG_DARK, TWIG_LIGHT, RIM_WARM, ms, STEM_M, 5, LIGHT);
    const tips: Vec2[] = [main[mSteps - 1]];
    for (let tw = 0; tw < twigs; tw++) {
      const share = 0.38 + (0.58 * (tw + rng.random())) / twigs;
      const base = main[Math.min(mSteps - 1, Math.round(share * (mSteps - 1)))];
      const side = tw % 2 ? 1 : -1;
      const hdg = Math.atan2(relEnd[1], relEnd[0]) + side * rng.uniform(0.35, 0.95);
      const reach = len * rng.uniform(0.2, 0.42) * (1.2 - 0.5 * share);
      const tip: Vec2 = [base[0] + reach * Math.cos(hdg), base[1] + reach * Math.sin(hdg)];
      const tSteps = Math.max(8, Math.round(2 * detail * reach));
      const tLine: Vec2[] = new Array(tSteps);
      const tW = new Float32Array(tSteps);
      const tS = new Float32Array(tSteps);
      const tCtl: Vec2 = [(base[0] + tip[0]) * 0.5 + 0.12 * reach * (relEnd[0] / len), (base[1] + tip[1]) * 0.5 + 0.12 * reach * (relEnd[1] / len)];
      for (let j = 0; j < tSteps; j++) {
        const t = j / (tSteps - 1);
        tLine[j] = evalBezier2D(base, tCtl, tip, t);
        tW[j] = 0.95 - 0.35 * t;
        tS[j] = 0.3;
      }
      addStripToParts(parts, tLine, tW, -0.1, TWIG_DARK, TWIG_LIGHT, RIM_WARM, tS, STEM_M, 4, LIGHT);
      tips.push(tip);
    }
    for (const tip of tips) {
      const own = sz * rng.uniform(0.75, 1.25);
      const mat = facingMatrix(rng.normal(0, 0.5), rng.normal(0, 0.5), 0);
      addBlossom(parts, [tip[0], tip[1], 4 + rng.random()], own, mat, pink ? PETAL_VEIN : BUD_PINK, pink ? BUD_PINK : BUD_PALE, pink ? 0.75 : 1.0, rng, 4 + pink);
    }
    const spPos = posed(st);
    buffer.stamp(parts.sprite(detail, 0, 0, 1), spPos[0], spPos[1], tilt + BOUQUET_TILT, SHEEN, SHEEN_DEPTH);
  });

  // Upper stems
  buffer.stamp(buildStemsSprite(STEMS, KNOT, STEM_DARK, STEM_LIGHT, RIM_WARM, LIGHT, detail, STEM_M, false), kp[0], kp[1], BOUQUET_TILT, SHEEN, SHEEN_DEPTH);

  // Leaves
  LEAVES.forEach(([st, ctl, en, w, tilt]) => {
    const spr = buildLeafSprite(st, ctl, en, w, 1.0, false, LEAF_DARK, LEAF_LIGHT, RIM_WARM, LIGHT, detail, LEAF_M);
    const lp = posed(st);
    buffer.stamp(spr, lp[0], lp[1], tilt + BOUQUET_TILT, SHEEN, SHEEN_DEPTH);
  });

  // Fillers
  FILLERS.forEach(([fx, fy, sz, tilt], i) => {
    const rng = new DiamondRng(SEED, 20, i);
    const parts = new PartsBuilder();
    const mat = facingMatrix(rng.normal(0, 0.35), rng.normal(-0.1, 0.3), 0);
    addBlossom(parts, [0, 0, 0], sz, mat, FILLER_DARK, FILLER_LIGHT, 0.3, rng, 4);
    const fp = posed([fx, fy]);
    buffer.stamp(parts.sprite(detail, 0.4, 0.35, 1), fp[0], fp[1], tilt + BOUQUET_TILT, SHEEN, SHEEN_DEPTH);
  });
  // Stage 2 (1.45s → 2.35s): Upper stems, sprigs, leaves, fillers
  stages.push({ ...buffer.snapshot(), startSec: 1.45, endSec: 2.35, mode: 'up', originNormX: knotNormX, originNormY: knotNormY - 0.12 });

  // 4 Hero Ruffled Peonies (EXACT formula with dual-radius _shade_folds AO & contact shadows!)
  FLOWERS.forEach(([, , size, tiltX, tiltY, spin, tilt], number) => {
    const rng = new DiamondRng(SEED, 10, number);
    const mat = facingMatrix(tiltX, tiltY, spin);
    const parts = new PartsBuilder();
    for (let level = 0; level < PETAL_LAYERS.length; level++) {
      const [layer, pCount] = PETAL_LAYERS[level];
      const radius = size * (0.24 + 0.8 * layer);
      const rows = Math.max(18, Math.round((1.05 + 0.18 * layer) * radius * detail));
      const cols = Math.max(20, Math.round(1.35 * radius * detail));
      const inner = 1 - layer;
      const uStart = 0.26 * inner;
      for (let petal = 0; petal < pCount; petal++) {
        const w0 = rng.uniform(0, TAU);
        const w1 = rng.uniform(0, TAU);
        const w2 = rng.uniform(0, TAU);
        const w3 = rng.uniform(0, TAU);
        const w4 = rng.uniform(0, TAU);
        const around = (TAU * (petal + 0.5 * (level % 2))) / pCount + rng.normal(0, 0.12) + 0.7 * level;
        const pSize = size * rng.uniform(0.96 - 0.06 * layer, 1.05 + 0.04 * layer);
        const topDeg = 12 + 84 * layer ** 1.25 + (7 + 7 * layer) * Math.sin(w0);
        const bottomDeg = Math.min(160, topDeg + 62 + 40 * layer);
        const topRad = (topDeg * Math.PI) / 180;
        const botRad = (bottomDeg * Math.PI) / 180;
        const halfBase = ((64 * inner + 48 * layer) * Math.PI) / 180;
        const radBase = 0.2 + 0.68 * layer;
        const warmBase = 0.5 * inner * inner;

        const pos = new Float32Array(rows * cols * 3);
        for (let r = 0; r < rows; r++) {
          const u = uStart + (1 - uStart) * (r / (rows - 1));
          const half = halfBase * (0.62 + 0.38 * smoothstep(0, 0.7, u));
          const u5 = u ** 5;
          const u4 = u ** 4;
          const angOff = 0.1 * Math.sin(3 * u + w4);
          for (let c = 0; c < cols; c++) {
            const v = -1 + (2 * c) / (cols - 1);
            const ripple = Math.sin(5.2 * v + w1) + 0.65 * Math.sin(11.5 * v + w2) + 0.35 * Math.sin(21 * v + w3);
            const tip = topRad + (0.16 + 0.34 * layer) * Math.abs(v) ** 3.2 + 0.085 * (0.6 + 0.6 * layer) * ripple;
            const polar = botRad + (tip - botRad) * u;
            const angle = around + half * v + angOff;
            const flare = 1 + 0.07 * v + 0.24 * layer * layer * u5 + (0.018 + 0.035 * layer) * ripple * u4;
            const reach = radBase * flare * pSize;
            const ring = reach * Math.sin(polar);
            const rot = mulRowMat3(ring * Math.cos(angle), ring * Math.sin(angle), 0.92 * reach * Math.cos(polar), mat);
            const o = (r * cols + c) * 3;
            pos[o] = rot[0];
            pos[o + 1] = rot[1];
            pos[o + 2] = rot[2];
          }
        }
        const norms = surfaceNormalsGrid(pos, rows, cols);
        const col = new Float32Array(rows * cols * 3);
        const sh = new Float32Array(rows * cols * 3);
        for (let r = 0; r < rows; r++) {
          const u = uStart + (1 - uStart) * (r / (rows - 1));
          const edgeU = smoothstep(0.945, 0.985, u);
          const sideT = smoothstep(0.5, 0.8, u);
          const warm = warmBase * smoothstep(1.0, 0.45, u);
          const shU = smoothstep(0.45, 1.0, u);
          for (let c = 0; c < cols; c++) {
            const v = -1 + (2 * c) / (cols - 1);
            const idx = r * cols + c;
            const px = pos[idx * 3];
            const py = pos[idx * 3 + 1];
            const lean = (px * toward[0] + py * toward[1]) / size;
            const ndl = clamp(norms[idx * 3] * lightUnit[0] + norms[idx * 3 + 1] * lightUnit[1] + norms[idx * 3 + 2] * lightUnit[2], 0, 1);
            const light = 0.4 + 0.34 * lean + 0.42 * ndl - 0.12 * (1 - u);
            const edge = Math.max(edgeU, smoothstep(0.94, 0.99, Math.abs(v)) * sideT);
            let rgb = peonyPetalColor(u, v, light, warm, w1);
            const paleMul = 0.62 + 0.4 * clamp(light, 0, 1);
            rgb = mix3(rgb, [cPale[0] * paleMul, cPale[1] * paleMul, cPale[2] * paleMul], 0.55 * edge);
            col[idx * 3] = rgb[0];
            col[idx * 3 + 1] = rgb[1];
            col[idx * 3 + 2] = rgb[2];
            const lit = smoothstep(0, 0.95, lean + 0.12);
            const sp = (0.1 + 0.85 * lit) * edge;
            const sw = 0.22 * lit ** 1.5 * shU;
            sh[idx * 3] = cRimP[0] * sp + cRimW[0] * sw;
            sh[idx * 3 + 1] = cRimP[1] * sp + cRimW[1] * sw;
            sh[idx * 3 + 2] = cRimP[2] * sp + cRimW[2] * sw;
          }
        }
        addGridToParts(parts, pos, col, sh, null, PETAL_M, rows * cols);
      }
    }
    const fp = posed([FLOWERS[number][0], FLOWERS[number][1]]);
    buffer.stamp(parts.sprite(detail, 0.55, FOLD_SHADOW, 2), fp[0], fp[1], tilt + BOUQUET_TILT, SHEEN, SHEEN_DEPTH);
    if (number === 1) {
      stages.push({ ...buffer.snapshot(), startSec: 2.25, endSec: 3.15, mode: 'radial', originNormX: crownNormX - 0.04, originNormY: crownNormY + 0.02 });
    }
  });

  // Front wrapping paper
  PAPER_FRONT.forEach((spec, i) => {
    const spr = buildPaperSprite(spec, KNOT, LIGHT, PAPER_LINE, PAPER_WARM, RIM_PALE, RIM_WARM, 7, new DiamondRng(SEED, 40, PAPER_BACK.length + i), detail, PAPER_M);
    buffer.stamp(spr, kp[0], kp[1], BOUQUET_TILT, SHEEN - i, SHEEN_DEPTH);
  });
  // Stage 4 (3.15s → 4.10s): Full peonies + front wrap
  stages.push({ ...buffer.snapshot(), startSec: 3.15, endSec: 4.1, mode: 'radial', originNormX: crownNormX, originNormY: crownNormY });

  // Satin ribbon tails + bow
  const rRng = new DiamondRng(SEED, 50);
  TAILS.forEach(([pts, w, [f1, f2]]) => {
    const tParts = new PartsBuilder();
    const steps = Math.max(80, Math.round(650 * detail));
    const spine: Vec2[] = new Array(steps);
    const widths = new Float32Array(steps);
    const depths = new Float32Array(steps);
    const shades = new Float32Array(steps);
    for (let i = 0; i < steps; i++) {
      const s = i / (steps - 1);
      spine[i] = evalCurve2D(pts, s);
      const tw = Math.cos(TAU * 1.15 * s + 0.6);
      widths[i] = w * (0.7 + 0.3 * tw) * smoothstep(-0.12, 0.2, s);
      shades[i] = 0.24 + 0.66 * (0.5 + 0.5 * Math.cos(TAU * 1.15 * s + 3.4)) ** 1.5 + 0.1 * s;
    }
    addRibbonToParts(tParts, spine, sideways2D(spine), widths, depths, shades, RIBBON_DARK, RIBBON_BODY, RIBBON_LIGHT, RIBBON_SHINE, rRng, Math.max(16, Math.round(45 * detail)), RIBBON_M, true);
    const reach = 1.03 * pts[pts.length - 1][1];
    const wave = (y: number) => {
      const share = Math.max(y, 0) / reach;
      return RIBBON_WAVE * share ** 1.4 * (Math.sin(f1 - 3 * share) + 0.35 * Math.sin(f2 - 6 * share));
    };
    buffer.stamp(tParts.sprite(detail, 0.35, 0, 1), kp[0], kp[1], BOUQUET_TILT, SHEEN, SHEEN_DEPTH, 1, wave, 2.2 * RIBBON_WAVE);
  });

  // Bow loops + knot
  {
    const bParts = new PartsBuilder();
    const steps = Math.max(60, Math.round(450 * detail));
    const rows = Math.max(16, Math.round(52 * detail));
    for (const [pts, w, axis, off] of BOW_RINGS) {
      const ax = unit2(axis);
      const spine: Vec2[] = new Array(steps);
      const sides: Vec2[] = new Array(steps);
      const widths = new Float32Array(steps);
      const depths = new Float32Array(steps);
      const shades = new Float32Array(steps);
      for (let i = 0; i < steps; i++) {
        const s = i / (steps - 1);
        spine[i] = evalCurve2D(pts, s);
        sides[i] = ax;
        widths[i] = w * (0.4 + 0.6 * Math.sin(Math.PI * s) ** 0.6);
        const front = smoothstep(0.42, 0.58, s);
        depths[i] = 1 + 1.5 * (1 - front);
        shades[i] = (0.4 + 0.52 * Math.sin(Math.PI * (1.7 * s + 0.1)) ** 2 - 0.22 * front + 0.12 * Math.sin(9 * s + off)) * smoothstep(0, 0.16, Math.min(s, 1 - s) + 0.03);
      }
      addRibbonToParts(bParts, spine, sides, widths, depths, shades, RIBBON_DARK, RIBBON_BODY, RIBBON_LIGHT, RIBBON_SHINE, rRng, rows, RIBBON_M);
    }
    const knotSp: Vec2[] = new Array(steps);
    const knotSd: Vec2[] = new Array(steps);
    const knotW = new Float32Array(steps);
    const knotD = new Float32Array(steps);
    const knotSh = new Float32Array(steps);
    for (let i = 0; i < steps; i++) {
      const s = i / (steps - 1);
      knotSp[i] = [2 * Math.sin(5 * s), -10 + 21 * s];
      knotSd[i] = [1, 0.18];
      const bulge = Math.sin(Math.PI * s);
      knotW[i] = 10 - 2.4 * bulge;
      knotD[i] = 5;
      knotSh[i] = 0.28 + 0.6 * bulge * bulge;
    }
    addRibbonToParts(bParts, knotSp, knotSd, knotW, knotD, knotSh, RIBBON_DARK, RIBBON_BODY, RIBBON_LIGHT, RIBBON_SHINE, rRng, rows, RIBBON_M);
    buffer.stamp(bParts.sprite(detail, 0.45, 0, 1), kp[0], kp[1], -0.0269 + BOUQUET_TILT, SHEEN, SHEEN_DEPTH);
  }

  // Sparkles
  const spRng = new DiamondRng(SEED, 52);
  const sCount = 44 + 24;
  const sparkSpots: Array<{ x: number; y: number; reach: number; phase: number }> = [];
  const cSpark = tone(SPARKLE_COLOR);
  for (let i = 0; i < sCount; i++) {
    const fl = i % FLOWERS.length;
    const fPos = posed([FLOWERS[fl][0], FLOWERS[fl][1]]);
    const fSz = FLOWERS[fl][2];
    const ang = spRng.uniform(0, TAU);
    const far = i < 44 ? spRng.uniform(0.35, 1.1) : spRng.uniform(1.4, 3.6);
    const wx = fPos[0] + Math.cos(ang) * far * fSz;
    const wy = fPos[1] + Math.sin(ang) * far * fSz;
    const phase = spRng.random() * TAU;
    const lt = (0.5 + 0.5 * Math.cos(phase)) ** 7;
    const reach = 11 + 18 * spRng.random() ** 1.8;
    buffer.addStar(wx, wy, reach, 2.5 * lt, cSpark, null, 1.1, SPARK_M);
    sparkSpots.push({ x: (wx * k + shiftX) / sampleW, y: (wy * k + shiftY) / sampleH, reach, phase });
  }

  // Front floating petals
  FRONT_PETALS.forEach(([pt, sz, pose, lt, fd], i) => drawFloatingPetal(pt, sz, pose, lt, fd, i, FRONT_PETALS.length));

  // Final stage (4.10s → 5.05s): Bow, ribbon tails, sparkles & front floating petals
  stages.push({ ...buffer.snapshot(), startSec: 4.1, endSec: 5.05, mode: 'fade', originNormX: knotNormX, originNormY: knotNormY });

  return {
    buffer,
    stages,
    knotWorld: kp,
    petalsCount: BACK_PETALS.length + FRONT_PETALS.length,
    sparkSpots,
    crownNormX,
    crownNormY,
  };
}

/* ─────────────────────────── SCENE 2: STARLIT ROSES (starlit_roses_c3454c51.py) ─────────────────────────── */
function buildRoseScene(
  sampleW: number,
  sampleH: number,
  params: DiamondScriptParams
): BuiltSceneResult {
  const SEED = params.seed ?? 47;
  const FRAME_WIDTH = 752.0;
  const CAMERA_CENTER: Vec2 = [376.0, 700.0];
  const BOUQUET_TILT = params.bouquetTilt ?? -0.0242;
  const BOUQUET_SHIFT: Vec2 = [0.0, 6.28];
  const KNOT: Vec2 = [370.0, 862.0];
  const LIGHT: Vec3 = [-0.5, -0.7, 0.52];
  const FOLD_SHADOW = params.foldShadow ?? 0.66;
  const SHEEN = 1.7136;
  const SHEEN_DEPTH = 0.16;

  const ROSE_COLORS: Array<[RGB, RGB, RGB, RGB]> = [
    [[92, 38, 62], [226, 122, 92], [255, 206, 172], [214, 92, 56]],
    [[132, 78, 80], [238, 188, 160], [255, 238, 214], [222, 130, 88]],
    [[120, 50, 54], [234, 146, 114], [255, 218, 186], [222, 94, 54]],
    [[98, 42, 70], [220, 136, 146], [255, 208, 200], [190, 72, 92]],
    [[112, 36, 48], [232, 110, 96], [255, 190, 168], [210, 78, 70]],
  ];
  if (params.petalBody) {
    ROSE_COLORS[0] = [params.petalDeep ?? ROSE_COLORS[0][0], params.petalBody, params.petalPale ?? ROSE_COLORS[0][2], params.petalWarm ?? ROSE_COLORS[0][3]];
  }
  const RIM_PALE: RGB = [255, 232, 206];
  const RIM_WARM: RGB = [255, 178, 126];
  const PAPER_LINE: RGB = [126, 74, 92];
  const PAPER_WARM: RGB = [206, 132, 112];
  const STEM_DARK = params.stemDark ?? [20, 34, 26];
  const STEM_LIGHT = params.stemLight ?? [116, 132, 78];
  const LEAF_DARK = params.leafDark ?? [12, 32, 30];
  const LEAF_LIGHT = params.leafLight ?? [136, 152, 86];
  const RIBBON_DARK = params.ribbonDark ?? [112, 62, 58];
  const RIBBON_BODY = params.ribbonBody ?? [228, 166, 122];
  const RIBBON_LIGHT = params.ribbonLight ?? [255, 224, 186];
  const RIBBON_SHINE = params.ribbonShine ?? [255, 240, 218];
  const STAR_COLOR: RGB = [255, 238, 214];
  const STAR_WARM: RGB = [255, 186, 112];
  const DOT_COLORS: RGB[] = [[255, 214, 160], [255, 246, 232], [214, 222, 255]];

  const PETAL_M = 1, STEM_M = 2, LEAF_M = 3, PAPER_M = 4, RIBBON_M = 5, SPARK_M = 6;

  const ROSES: Array<[number, number, number, number, number, number, number, number, number]> = [
    [246.42, 409.6, 118.0, -0.16, -1.0, 0.4, 0.88, 0, -0.0327],
    [458.3, 369.3, 140.0, 0.3, -2.7, 2.2, 0.5, 1, 0.0221],
    [253.39, 603.56, 120.0, -0.18, -0.34, 1.2, 1.0, 2, 0.0184],
    [486.8, 568.98, 117.0, 0.34, -0.36, 4.1, 0.97, 3, -0.034],
  ];
  const BUDS: Array<[number, number, number, number, number, number, number, number, number]> = [
    [184, 272, 70.0, -0.55, -2.6, 0.6, 0.5, 4, -0.0385],
    [590, 346, 70.0, 0.95, -2.5, 2.0, 0.5, 4, 0.0402],
    [372, 480, 54.0, -0.05, -2.4, 3.2, 0.5, 4, -0.002],
  ];
  const PETAL_LAYERS: Array<[number, number]> = [[0.0, 2], [0.15, 3], [0.32, 3], [0.52, 4], [0.76, 4], [1.0, 5]];
  const BUD_LAYERS: Array<[number, number]> = [[0.0, 2], [0.16, 3], [0.34, 3], [0.52, 4]];

  const PAPER_BACK: PaperSpec[] = [
    { outline: [[455, 640], [470, 520], [560, 500], [676, 437], [656, 560], [560, 730]], shade: [150, 104, 106], pale: [255, 222, 198], opacity: 0.92, bright: 0.6 },
    { outline: [[150, 740], [98, 628], [116, 550], [170, 578], [262, 540], [330, 640]], shade: [150, 110, 118], pale: [255, 226, 204], opacity: 0.92, bright: 0.62 },
    { outline: [[170, 705], [240, 610], [372, 560], [500, 610], [578, 690]], shade: [70, 42, 52], pale: [158, 104, 100], opacity: 0.92, bright: 0.3 },
  ];
  const PAPER_FRONT: PaperSpec[] = [
    { outline: [[236, 828], [148, 742], [61, 645], [102, 616], [196, 716], [344, 800]], shade: [138, 112, 134], pale: [246, 222, 222], opacity: 0.96, bright: 0.55 },
    { outline: [[402, 800], [545, 708], [628, 618], [734, 615], [628, 742], [520, 836], [420, 838]], shade: [134, 108, 132], pale: [248, 222, 216], opacity: 0.96, bright: 0.54 },
  ];
  const PAPER_SKIRT: PaperSpec = {
    outline: [[322, 872], [291, 972], [303, 1001], [342, 984], [404, 1020], [426, 984], [398, 876]],
    shade: [130, 104, 130], pale: [240, 218, 224], opacity: 0.96, bright: 0.52,
  };
  const PAPER_TILTS = [-0.0059, -0.0024, 0.0047, 0.0049, -0.002];
  const STEMS: Array<[Vec2, Vec2, Vec2, number]> = [
    [[364, 850], [330, 680], [250, 440], 5.4], [[372, 850], [402, 640], [456, 400], 5.4],
    [[362, 850], [320, 760], [262, 640], 5.4], [[376, 850], [420, 740], [486, 610], 5.4],
    [[360, 850], [330, 560], [192, 284], 4.6], [[378, 850], [440, 640], [584, 362], 4.6],
    [[369, 850], [376, 680], [372, 494], 4.2], [[366, 850], [350, 740], [330, 640], 4.0],
    [[374, 850], [392, 740], [410, 640], 4.0],
  ];
  const LOWER_STEMS: Array<[Vec2, Vec2, Vec2, number]> = [
    [[358, 880], [330, 1010], [290, 1084], 5.2], [[362, 880], [342, 1030], [305, 1130], 5.6],
    [[372, 880], [362, 1040], [350, 1150], 5.0], [[368, 880], [350, 1040], [336, 1186], 6.4],
    [[376, 880], [384, 1010], [386, 1116], 4.6], [[378, 880], [396, 1010], [406, 1096], 4.4],
    [[382, 880], [412, 1030], [438, 1136], 5.6], [[384, 880], [420, 1000], [446, 1076], 4.8],
  ];
  const LEAVES: Array<[Vec2, Vec2, Vec2, number, number, number]> = [
    [[224, 338], [246, 290], [308, 264], 15.0, 0.95, -0.0518], [[204, 392], [182, 352], [138, 334], 17.0, 1.0, -0.0007],
    [[540, 440], [584, 412], [648, 430], 14.0, 0.85, 0.052], [[212, 530], [178, 506], [138, 514], 15.0, 0.95, -0.0127],
    [[520, 500], [560, 478], [604, 500], 14.0, 0.75, -0.0487], [[330, 560], [352, 520], [386, 506], 22.0, 0.35, 0.0253],
    [[350, 720], [300, 676], [196, 742], 21.0, 0.8, 0.0422], [[352, 706], [352, 660], [408, 640], 21.0, 0.4, -0.0361],
    [[388, 742], [430, 690], [488, 748], 21.0, 0.38, -0.0329], [[330, 760], [300, 716], [262, 738], 17.0, 0.35, 0.0446],
    [[398, 700], [424, 660], [440, 628], 15.0, 0.4, 0.0214],
  ];
  const SKY_STARS: Array<[number, number, number, number]> = [
    [65, 805, 44, 0.42], [616, 850, 48, 0.43], [213, 150, 34, 0.43], [398, 252, 26, 0.96],
    [716, 938, 28, 0.77], [78, 522, 20, 0.43], [371, 153, 18, 0.62], [130, 395, 16, 0.42],
    [176, 90, 16, 0.69], [640, 196, 22, 0.79], [700, 400, 16, 0.42], [78, 1010, 18, 0.67],
    [30, 660, 14, 0.94], [560, 268, 13, 0.8], [470, 182, 12, 0.98], [700, 730, 13, 0.43],
  ];
  const BOW_RINGS: Array<[Vec2[], number, Vec2, number]> = [
    [[[0, 0], [-42, -14], [-96, -10], [-136, 4], [-122, 60], [-70, 44], [-28, 18], [0, 6]], 21.0, [0.3, 0.95], 0.4],
    [[[0, 0], [36, -14], [86, -14], [134, 16], [112, 74], [66, 48], [28, 18], [0, 6]], 21.0, [-0.26, 0.96], 1.4],
  ];
  const LEFT_TAIL: { pts: Vec2[]; w: number; off: number; f: [number, number, number, number] } = {
    pts: [[-4, 6], [-34, 52], [-96, 92], [-178, 122], [-232, 186], [-240, 246], [-212, 306]],
    w: 25, off: 0.5, f: [5.0696, 3.356, 4.5696, 3.9272],
  };
  const RIGHT_TAIL: { pts: Vec2[]; w: number; off: number; f: [number, number, number, number] } = {
    pts: [[6, 6], [34, 66], [92, 116], [176, 114], [262, 96], [312, 134], [298, 214], [214, 282], [100, 330]],
    w: 27, off: 2.4, f: [0.6864, 5.256, 4.5696, 5.8272],
  };

  const k = Math.min(sampleW / FRAME_WIDTH, sampleH / 1140) * 0.96;
  const shiftX = sampleW * 0.5 - CAMERA_CENTER[0] * k;
  const shiftY = sampleH * 0.51 - 690.0 * k;
  const detail = k * 1.08;
  const buffer = new DiamondSceneBuffer(sampleW, sampleH, k, shiftX, shiftY);
  const sun = unit3(LIGHT);
  const toward = unit2([LIGHT[0], LIGHT[1]]);
  const cRimP = tone(RIM_PALE);
  const cRimW = tone(RIM_WARM);

  const posed = (p: Vec2): Vec2 => {
    const c = Math.cos(BOUQUET_TILT);
    const s = Math.sin(BOUQUET_TILT);
    const dx = p[0] - CAMERA_CENTER[0];
    const dy = p[1] - CAMERA_CENTER[1];
    return [dx * c - dy * s + CAMERA_CENTER[0] + BOUQUET_SHIFT[0], dx * s + dy * c + CAMERA_CENTER[1] + BOUQUET_SHIFT[1]];
  };

  // Sky dots & stars
  const skyRng = new DiamondRng(SEED, 52);
  for (let i = 0; i < 140; i++) {
    const dx = CAMERA_CENTER[0] + skyRng.uniform(-0.5, 0.5) * FRAME_WIDTH;
    const dy = CAMERA_CENTER[1] + skyRng.uniform(-0.65, 0.65) * 1120;
    const sz = 0.8 + 1.8 * skyRng.random() ** 3;
    const dim = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(TAU * skyRng.random())) ** 2;
    buffer.addDustDot(dx, dy, sz, 1.6 * dim * skyRng.uniform(0.25, 0.9), tone(DOT_COLORS[skyRng.integers(0, 3)]), SPARK_M);
  }
  const cStar = tone(STAR_COLOR);
  const cStarW = tone(STAR_WARM);
  for (const [sx, sy, sz, lt] of SKY_STARS) {
    buffer.addStar(sx, sy, sz, 1.25 * lt, cStar, cStarW, 1.0, SPARK_M, 0.2);
  }

  const stages: SceneStageSnapshot[] = [];
  const kp = posed(KNOT);
  const knotNormX = clamp((kp[0] * k + shiftX) / sampleW, 0.15, 0.85);
  const knotNormY = clamp((kp[1] * k + shiftY) / sampleH, 0.4, 0.96);
  const crownNormX = 0.5;
  const crownNormY = 0.36;

  // Stage 0 (0.00s → 0.85s): Stems rising on pure black (exact match to Starlit Roses 00:00!)
  buffer.stamp(buildStemsSprite(LOWER_STEMS, KNOT, STEM_DARK, STEM_LIGHT, RIM_WARM, LIGHT, detail, STEM_M, true), kp[0], kp[1], BOUQUET_TILT, SHEEN, SHEEN_DEPTH);
  buffer.stamp(buildStemsSprite(STEMS, KNOT, STEM_DARK, STEM_LIGHT, RIM_WARM, LIGHT, detail, STEM_M, false), kp[0], kp[1], BOUQUET_TILT, SHEEN, SHEEN_DEPTH);
  stages.push({ ...buffer.snapshot(), startSec: 0, endSec: 0.85, mode: 'up', originNormX: knotNormX, originNormY: knotNormY });

  buffer.stamp(buildPaperSprite(PAPER_SKIRT, KNOT, LIGHT, PAPER_LINE, PAPER_WARM, RIM_PALE, RIM_WARM, 6, new DiamondRng(SEED, 40, 5), detail, PAPER_M), kp[0], kp[1], BOUQUET_TILT, SHEEN, SHEEN_DEPTH);
  PAPER_BACK.forEach((spec, i) => {
    buffer.stamp(buildPaperSprite(spec, KNOT, LIGHT, PAPER_LINE, PAPER_WARM, RIM_PALE, RIM_WARM, 6, new DiamondRng(SEED, 40, i), detail, PAPER_M), kp[0], kp[1], PAPER_TILTS[i] + BOUQUET_TILT, SHEEN - i, SHEEN_DEPTH);
  });
  LEAVES.forEach(([st, ctl, en, w, br, tilt]) => {
    const lp = posed(st);
    buffer.stamp(buildLeafSprite(st, ctl, en, w, br, true, LEAF_DARK, LEAF_LIGHT, RIM_WARM, LIGHT, detail, LEAF_M), lp[0], lp[1], tilt + BOUQUET_TILT, SHEEN, SHEEN_DEPTH);
  });
  stages.push({ ...buffer.snapshot(), startSec: 0.85, endSec: 1.75, mode: 'up', originNormX: knotNormX, originNormY: knotNormY });

  // Rose builder (exact rose_profile + calyx sepals + dual-radius _shade_folds)
  const drawRose = (spec: [number, number, number, number, number, number, number, number, number], num: number, isBud: boolean) => {
    const [rx, ry, size, tx, ty, spin, opened, palIdx, tilt] = spec;
    const rng = new DiamondRng(SEED, isBud ? 11 : 10, num);
    const mat = facingMatrix(tx, ty, spin);
    const [pShadow, pBody, pPale, pWarm] = ROSE_COLORS[palIdx].map(tone);
    const parts = new PartsBuilder();
    const layers = isBud ? BUD_LAYERS : PETAL_LAYERS;

    // Precompute radial profile per layer
    const profN = 48;
    const profU = new Float32Array(profN);
    for (let i = 0; i < profN; i++) profU[i] = i / (profN - 1);

    for (let level = 0; level < layers.length; level++) {
      const [layer, count] = layers[level];
      const rows = Math.max(16, Math.round((0.8 + 0.12 * layer) * size * detail));
      const cols = Math.max(18, Math.round((0.72 + 1.0 * layer) * size * detail));
      const profR = new Float32Array(profN);
      const profH = new Float32Array(profN);
      const leanAng = (( -9 * (1 - layer) + opened * (5 + 64 * layer ** 1.25)) * Math.PI) / 180;
      const curlAng = (opened * (20 + 72 * layer ** 1.3) * Math.PI) / 180;
      const segLen = (0.6 + 0.42 * layer) / profN;
      let cumR = 0.14 * layer * (0.5 + 0.5 * opened);
      let cumH = 0.05 * (1 - layer);
      const rScale = 0.42 + 0.58 * smoothstep(0, 0.24, layer);
      for (let i = 0; i < profN; i++) {
        const u = profU[i];
        const ang = (80 * Math.PI) / 180 * (1 - smoothstep(0, 0.4, u)) + leanAng * smoothstep(0.08, 0.55, u) + curlAng * smoothstep(0.66, 1.0, u);
        cumR += segLen * Math.sin(ang);
        cumH += segLen * Math.cos(ang);
        profR[i] = cumR * rScale;
        profH[i] = cumH;
      }

      const u0 = 0.12 * (1 - layer);
      const halfBase = ((118 - 66 * layer ** 0.8) * Math.PI) / 180;

      for (let p = 0; p < count; p++) {
        const w0 = rng.uniform(0, TAU);
        const w1 = rng.uniform(0, TAU);
        const around = (TAU * (p + 0.5 * (level % 2))) / count + rng.normal(0, 0.24 * (0.4 + 0.6 * layer)) + 0.8 * level - 1.5 * (1 - opened);
        const own = size * rng.uniform(0.94, 1.06);
        const lJitter = rng.uniform(-0.06, 0.06);
        const pos = new Float32Array(rows * cols * 3);
        for (let r = 0; r < rows; r++) {
          const u = u0 + (1 - u0) * (r / (rows - 1));
          const half = halfBase * (0.52 + 0.48 * smoothstep(0, 0.6, u));
          const u3 = u * u * u;
          const u4 = u3 * u;
          for (let c = 0; c < cols; c++) {
            const v = -1 + (2 * c) / (cols - 1);
            const ripple = Math.sin(4.4 * v + w0) + 0.6 * Math.sin(9.5 * v + w1);
            const tip = 1 - (0.1 + 0.2 * layer) * Math.abs(v) ** 3 - 0.11 * layer * (1 - Math.exp(-((v / 0.3) ** 2)));
            const along = clamp(u * tip, 0, 1);
            const ang = around + half * v;
            const ruffle = 0.03 * (0.4 + layer) * ripple * u4;
            const spiral = 1 + 0.17 * v * (1 - 0.45 * layer) + 0.1 * layer * v ** 4 * u * u;
            const rad = own * (interp1D(profU, profR, along) * spiral + ruffle);
            const hgt = own * (interp1D(profU, profH, along) + 0.8 * ruffle - 0.15 * opened * layer * Math.abs(v) ** 3 * u3);
            const rot = mulRowMat3(rad * Math.cos(ang), rad * Math.sin(ang), hgt, mat);
            const o = (r * cols + c) * 3;
            pos[o] = rot[0];
            pos[o + 1] = rot[1];
            pos[o + 2] = rot[2];
          }
        }
        const norms = surfaceNormalsGrid(pos, rows, cols);
        const col = new Float32Array(rows * cols * 3);
        const sh = new Float32Array(rows * cols * 3);
        for (let r = 0; r < rows; r++) {
          const u = u0 + (1 - u0) * (r / (rows - 1));
          const heart = (0.62 * (1 - layer) ** 1.7 + 0.16) * smoothstep(1.0, 0.35, u);
          const edgeU = smoothstep(0.955, 0.985, u);
          const sideT = smoothstep(0.5, 0.8, u);
          for (let c = 0; c < cols; c++) {
            const v = -1 + (2 * c) / (cols - 1);
            const idx = r * cols + c;
            const lean = (pos[idx * 3] * toward[0] + pos[idx * 3 + 1] * toward[1]) / size;
            const ndl = clamp(norms[idx * 3] * sun[0] + norms[idx * 3 + 1] * sun[1] + norms[idx * 3 + 2] * sun[2], 0, 1);
            const light = 0.06 + 0.62 * ndl + 0.22 * lean + 0.12 * u + lJitter;
            const edge = Math.max(edgeU, smoothstep(0.945, 0.985, Math.abs(v)) * sideT);
            let rgb = mix3(pShadow, pBody, smoothstep(0.06, 0.46, light));
            rgb = mix3(rgb, pPale, smoothstep(0.52, 0.94, light + 0.1 * (u - 0.6)));
            const vein = Math.exp(-((Math.sin(Math.PI * (3.5 * v + 0.4 * Math.sin(3 * u) * v)) / 0.16) ** 2));
            const vm = 1 - 0.07 * vein * smoothstep(0.25, 0.6, u) * smoothstep(1.0, 0.8, u);
            rgb = mix3([rgb[0] * vm, rgb[1] * vm, rgb[2] * vm], [pWarm[0] * (0.45 + 0.75 * light), pWarm[1] * (0.45 + 0.75 * light), pWarm[2] * (0.45 + 0.75 * light)], heart);
            const em = 0.6 + 0.42 * clamp(light, 0, 1);
            rgb = mix3(rgb, [pPale[0] * em, pPale[1] * em, pPale[2] * em], 0.6 * edge);
            col[idx * 3] = rgb[0];
            col[idx * 3 + 1] = rgb[1];
            col[idx * 3 + 2] = rgb[2];
            const lit = smoothstep(-0.1, 0.8, lean + 0.2 * light);
            const sp = (0.06 + 0.55 * lit) * edge;
            const sw = 0.16 * lit * smoothstep(0.55, 0.9, light);
            sh[idx * 3] = cRimP[0] * sp + cRimW[0] * sw;
            sh[idx * 3 + 1] = cRimP[1] * sp + cRimW[1] * sw;
            sh[idx * 3 + 2] = cRimP[2] * sp + cRimW[2] * sw;
          }
        }
        addGridToParts(parts, pos, col, sh, null, PETAL_M, rows * cols);
      }
    }
    const lift = isBud ? [0, 0] : [0.42 * size * unit3([tx, ty, 1])[0], 0.42 * size * unit3([tx, ty, 1])[1]];
    const rp = posed([rx - lift[0], ry - lift[1]]);
    buffer.stamp(parts.sprite(detail, 0.55, FOLD_SHADOW, isBud ? 1 : 2), rp[0], rp[1], tilt + BOUQUET_TILT, SHEEN, SHEEN_DEPTH);
  };

  BUDS.forEach((b, i) => drawRose(b, i, true));
  ROSES.forEach((r, i) => {
    drawRose(r, i, false);
    if (i === 1) {
      stages.push({ ...buffer.snapshot(), startSec: 1.75, endSec: 2.85, mode: 'radial', originNormX: crownNormX, originNormY: crownNormY });
    }
  });

  // Front papers
  PAPER_FRONT.forEach((spec, i) => {
    buffer.stamp(buildPaperSprite(spec, KNOT, LIGHT, PAPER_LINE, PAPER_WARM, RIM_PALE, RIM_WARM, 6, new DiamondRng(SEED, 40, PAPER_BACK.length + i), detail, PAPER_M), kp[0], kp[1], PAPER_TILTS[PAPER_BACK.length + i] + BOUQUET_TILT, SHEEN - i, SHEEN_DEPTH);
  });
  stages.push({ ...buffer.snapshot(), startSec: 2.85, endSec: 3.95, mode: 'radial', originNormX: crownNormX, originNormY: crownNormY });

  // Twisting 3D tails + bow
  const rRng = new DiamondRng(SEED, 50);
  for (const tail of [RIGHT_TAIL, LEFT_TAIL]) {
    const tParts = new PartsBuilder();
    const steps = Math.max(80, Math.round(520 * detail));
    const spine: Vec2[] = new Array(steps);
    for (let i = 0; i < steps; i++) spine[i] = evalCurve2D(tail.pts, i / (steps - 1));
    const rawSide = sideways2D(spine);
    const bent: Vec2[] = new Array(steps);
    const widths = new Float32Array(steps);
    const depths = new Float32Array(steps);
    const shades = new Float32Array(steps);
    for (let i = 0; i < steps; i++) {
      const s = i / (steps - 1);
      const bend = 13 * smoothstep(0, 0.5, s) * (Math.sin(tail.f[0] - 5.5 * s) + 0.4 * Math.sin(tail.f[1] - 9.9 * s));
      bent[i] = [spine[i][0] + rawSide[i][0] * bend, spine[i][1] + rawSide[i][1] * bend];
      const tw = 0.95 * Math.sin(TAU * 1.15 * s + tail.off + 0.55 * Math.sin(tail.f[2] - 4 * s));
      widths[i] = tail.w * (0.45 + 0.55 * smoothstep(0, 0.3, s)) * (0.92 + 0.25 * s) * Math.max(0.25, Math.abs(Math.cos(tw)));
      depths[i] = tail.w * Math.sin(tw) * 0.4;
      const towardS = Math.cos(tw) * sun[2] - Math.sin(tw) * (rawSide[i][0] * sun[0] + rawSide[i][1] * sun[1]);
      shades[i] = clamp(0.3 + 0.78 * smoothstep(-0.1, 0.85, towardS), 0, 1);
    }
    addRibbonToParts(tParts, bent, sideways2D(bent), widths, depths, shades, RIBBON_DARK, RIBBON_BODY, RIBBON_LIGHT, RIBBON_SHINE, rRng, Math.max(16, Math.round(52 * detail)), RIBBON_M, true, true);
    buffer.stamp(tParts.sprite(detail, 0.35, 0, 1), kp[0], kp[1], BOUQUET_TILT, SHEEN, SHEEN_DEPTH);
  }
  {
    const bParts = new PartsBuilder();
    const steps = Math.max(60, Math.round(480 * detail));
    const rows = Math.max(18, Math.round(64 * detail));
    for (const [pts, w, axis, off] of BOW_RINGS) {
      const ax = unit2(axis);
      const spine: Vec2[] = new Array(steps);
      const sides: Vec2[] = new Array(steps);
      const widths = new Float32Array(steps);
      const depths = new Float32Array(steps);
      const shades = new Float32Array(steps);
      for (let i = 0; i < steps; i++) {
        const s = i / (steps - 1);
        spine[i] = evalCurve2D(pts, s);
        sides[i] = ax;
        widths[i] = w * (0.34 + 0.66 * Math.sin(Math.PI * s) ** 0.7);
        const front = smoothstep(0.4, 0.56, s);
        depths[i] = 2.5 - 1.5 * front;
        shades[i] = clamp((0.52 + 0.42 * Math.sin(Math.PI * (1.6 * s + 0.1)) ** 2 - 0.3 * front + 0.1 * Math.sin(9 * s + off)) * smoothstep(0, 0.18, Math.min(s, 1 - s) + 0.04), 0, 1);
      }
      addRibbonToParts(bParts, spine, sides, widths, depths, shades, RIBBON_DARK, RIBBON_BODY, RIBBON_LIGHT, RIBBON_SHINE, rRng, rows, RIBBON_M);
    }
    const knotSp: Vec2[] = new Array(steps);
    const knotSd: Vec2[] = new Array(steps);
    const knotW = new Float32Array(steps);
    const knotD = new Float32Array(steps);
    const knotSh = new Float32Array(steps);
    for (let i = 0; i < steps; i++) {
      const s = i / (steps - 1);
      knotSp[i] = [1.5 * Math.sin(5 * s), -15 + 32 * s];
      knotSd[i] = [0.993, 0.119];
      const bulge = Math.sin(Math.PI * s);
      knotW[i] = 15 - 3 * bulge;
      knotD[i] = 6;
      knotSh[i] = clamp(0.34 + 0.56 * bulge * bulge, 0, 1);
    }
    addRibbonToParts(bParts, knotSp, knotSd, knotW, knotD, knotSh, RIBBON_DARK, RIBBON_BODY, RIBBON_LIGHT, RIBBON_SHINE, rRng, rows, RIBBON_M);
    buffer.stamp(bParts.sprite(detail, 0.5, 0, 1), kp[0], kp[1], -0.0224 + BOUQUET_TILT, SHEEN, SHEEN_DEPTH);
  }

  // Rose sparkles
  const sparkSpots: Array<{ x: number; y: number; reach: number; phase: number }> = [];
  for (let i = 0; i < 34; i++) {
    const rIdx = i % ROSES.length;
    const rp = posed([ROSES[rIdx][0], ROSES[rIdx][1]]);
    const ang = skyRng.uniform(0, TAU);
    const far = skyRng.uniform(0.3, 1.25);
    const wx = rp[0] + Math.cos(ang) * far * ROSES[rIdx][2];
    const wy = rp[1] + Math.sin(ang) * far * ROSES[rIdx][2];
    const phase = skyRng.random() * TAU;
    const lt = (0.5 + 0.5 * Math.cos(phase)) ** 8;
    const reach = 10 + 14 * skyRng.random() ** 1.8;
    buffer.addStar(wx, wy, reach, 1.25 * lt, cStar, cStarW, 1.0, SPARK_M, 0.2);
    sparkSpots.push({ x: (wx * k + shiftX) / sampleW, y: (wy * k + shiftY) / sampleH, reach, phase });
  }

  stages.push({ ...buffer.snapshot(), startSec: 3.95, endSec: 4.95, mode: 'fade', originNormX: knotNormX, originNormY: knotNormY });

  return { buffer, stages, knotWorld: kp, petalsCount: 37, sparkSpots, crownNormX, crownNormY };
}

/* ─────────────────────────── SCENE 3: MOONLIT SAKURA (moonlit_sakura_a3c59d11.py) ─────────────────────────── */
function buildSakuraScene(
  sampleW: number,
  sampleH: number,
  params: DiamondScriptParams
): BuiltSceneResult {
  const SEED = params.seed ?? 23;
  const FRAME_WIDTH = 413.0;
  const FRAME_HEIGHT = 734.0;
  const KNOT: Vec2 = [265.0, 516.0];
  const BOUQUET_CENTER: Vec2 = [205.0, 335.0];
  const FLOWER_RADIUS = 30.0;
  const MOON_CENTER: Vec2 = [140.0, 262.0];
  const MOON_RADIUS = 92.0;
  const MOON_GLOW = params.moonGlow ?? 0.8614;
  const LIGHT: Vec3 = [-0.46, -0.74, 0.49];

  const PETAL_DEEP = params.petalDeep ?? [148, 88, 100];
  const PETAL_BODY = params.petalBody ?? [218, 160, 164];
  const PETAL_PALE = params.petalPale ?? [250, 208, 202];
  const PETAL_SHADE: RGB = [142, 108, 122];
  const PETAL_VEIN = params.petalVein ?? [150, 74, 92];
  const RIM_WARM: RGB = [255, 214, 190];
  const RIM_PALE: RGB = [255, 228, 225];
  const CENTER_LIGHT: RGB = [98, 42, 50];
  const ANTHER_LIGHT: RGB = [176, 96, 84];
  const BRANCH_DARK = params.stemDark ?? [62, 39, 35];
  const BRANCH_LIGHT = params.stemLight ?? [112, 78, 72];
  const LEAF_DARK = params.leafDark ?? [74, 66, 56];
  const LEAF_LIGHT = params.leafLight ?? [156, 108, 88];
  const WRAP_SHADE: RGB = [158, 139, 147];
  const WRAP_PALE: RGB = [243, 229, 245];
  const WRAP_SHINE: RGB = [255, 246, 248];
  const RIBBON_DARK = params.ribbonDark ?? [46, 35, 74];
  const RIBBON_BODY = params.ribbonBody ?? [75, 59, 110];
  const RIBBON_LIGHT = params.ribbonLight ?? [110, 90, 158];
  const RIBBON_SHINE = params.ribbonShine ?? [196, 168, 238];
  const MOON_PALE: RGB = [255, 212, 198];
  const MOON_SEA: RGB = [158, 104, 124];
  const HALO_COLOR: RGB = [226, 150, 160];
  const SPARKLE_COLOR: RGB = [255, 238, 234];
  const DUST_COLORS: RGB[] = [[255, 209, 220], [255, 240, 245], [255, 206, 160]];

  const PETAL_M = 1, POLLEN_M = 2, BRANCH_M = 3, LEAF_M = 4, WRAP_M = 5, RIBBON_M = 6, MOON_M = 7, SPARK_M = 8;

  const FLOWERS: Array<[number, number, number, number, number, number, number]> = [
    [222, 285, 0.92, 0.1, -0.6, 0.34, -1], [138, 290, 0.84, -0.3, -0.1, 0.34, -1],
    [204, 328, 0.88, 0.1, 0.1, 0.34, -1], [262, 338, 0.92, 0.3, 0.35, 0.36, -1],
    [292, 380, 0.82, 0.7, 0.3, 0.46, -1], [150, 384, 0.86, -0.1, 0.6, 0.4, -1],
    [200, 252, 0.94, 0.15, -0.55, 0.34, 0], [120, 318, 0.96, -0.55, 0.1, 0.34, 0],
    [302, 330, 0.86, 0.35, -0.45, 0.38, 0], [198, 291, 0.92, 0.1, -0.25, 0.3, 0],
    [141, 352, 0.92, -0.25, 0.45, 0.32, 0], [158, 243, 0.98, -0.12, -0.5, 0.34, 0],
    [119, 271, 1.0, -0.6, -0.3, 0.32, 0], [322, 322, 0.74, 1.05, -0.35, 0.6, 0],
    [237, 257, 1.0, 0.3, -0.45, 0.28, 0], [310, 357, 0.86, 0.7, 0.15, 0.36, 0],
    [108, 369, 0.94, -0.65, 0.15, 0.4, 0], [274, 299, 1.0, 0.5, -0.2, 0.3, 0],
    [272, 383, 0.94, 0.25, 0.65, 0.36, 0], [170, 350, 0.98, -0.1, 0.2, 0.26, 0],
    [163, 305, 1.0, -0.25, -0.12, 0.24, 0], [235, 314, 1.04, 0.12, 0.0, 0.22, 0],
    [222, 357, 1.0, 0.08, 0.28, 0.24, 0], [89, 411, 0.9, -1.0, 0.25, 0.5, 1],
    [180, 414, 0.96, 0.15, 0.8, 0.4, 1], [127, 412, 0.96, -0.3, 0.4, 0.3, 1],
  ];
  const LEAVES: Array<[Vec2, Vec2, Vec2, number, number]> = [
    [[104, 300], [84, 290], [54, 291], 5.4, -0.0594], [[104, 298], [86, 282], [67, 285], 4.4, -0.0008],
    [[106, 300], [84, 304], [76, 331], 5.0, 0.0596], [[160, 285], [150, 268], [133, 264], 5.0, -0.0145],
    [[258, 290], [268, 272], [262, 250], 5.4, -0.0559], [[178, 275], [166, 268], [160, 255], 4.0, 0.0289],
    [[292, 318], [302, 304], [318, 301], 4.2, 0.0484], [[206, 396], [196, 380], [203, 360], 6.0, -0.0414],
    [[250, 400], [246, 372], [256, 340], 6.0, -0.0377],
  ];
  const LOWER_STEMS: Array<[Vec2, Vec2, Vec2, number]> = [
    [[262, 515], [279, 590], [281, 679], 2.6], [[264, 515], [286, 566], [312, 629], 2.2],
    [[267, 515], [282, 560], [300, 611], 1.9], [[261, 515], [272, 565], [290, 640], 1.8],
    [[268, 515], [276, 540], [292, 588], 1.6],
  ];
  const WRAP_FRONT: { neck: [Vec2, Vec2]; ctl: [Vec2, Vec2]; rim: Vec2[]; body: number } = {
    neck: [[255, 517], [275, 517]], ctl: [[203, 500], [300, 478]],
    rim: [[135, 438], [176, 436], [222, 402], [268, 407], [312, 391]], body: 0.23,
  };
  const WRAP_BACK: { neck: [Vec2, Vec2]; ctl: [Vec2, Vec2]; rim: Vec2[]; body: number } = {
    neck: [[256, 517], [274, 517]], ctl: [[208, 490], [301, 474]],
    rim: [[141, 434], [186, 404], [236, 392], [284, 378], [311, 392]], body: 0.15,
  };
  const WRAP_SKIRT: { neck: [Vec2, Vec2]; ctl: [Vec2, Vec2]; rim: Vec2[]; body: number } = {
    neck: [[257, 515], [274, 515]], ctl: [[258, 535], [284, 535]],
    rim: [[262, 566], [272, 580], [281, 573], [290, 584], [297, 572]], body: 0.2,
  };
  const BOW_RINGS: Array<[Vec2[], number, Vec2, number]> = [
    [[[0, 0], [14, -11], [34, -11], [50, -3], [43, 7], [22, 5], [0, 2]], 7.0, [0.6, 0.8], 0.35],
    [[[0, 0], [-14, -8], [-32, 3], [-43, 19], [-33, 25], [-16, 13], [0, 3]], 6.6, [0.9, 0.44], 1.2],
  ];
  const BOW_TAILS: Array<[Vec2[], number, number]> = [
    [[[0, 2], [-12, 18], [-30, 34], [-27, 58], [-37, 84]], 5.4, 4.9696],
    [[[0, 3], [-5, 26], [3, 52], [-4, 78], [2, 103]], 5.0, 0.2864],
    [[[2, 2], [20, 14], [42, 24], [45, 46], [59, 78]], 5.2, 1.6864],
  ];

  const k = Math.min(sampleW / FRAME_WIDTH, sampleH / (FRAME_HEIGHT * 0.82)) * 0.96;
  const shiftX = sampleW * 0.5 - FRAME_WIDTH * 0.5 * k;
  const shiftY = sampleH * 0.5 - 412.0 * k;
  const detail = k * 1.35;
  const buffer = new DiamondSceneBuffer(sampleW, sampleH, k, shiftX, shiftY);
  const lightUnit = unit3(LIGHT);
  const toward = unit2([LIGHT[0], LIGHT[1]]);

  // Moon halo
  const cHalo = tone(HALO_COLOR);
  for (let row = 0; row < sampleH; row++) {
    const wy = ((row + 0.5 - shiftY) / k - MOON_CENTER[1]) / MOON_RADIUS;
    for (let col = 0; col < sampleW; col++) {
      const wx = ((col + 0.5 - shiftX) / k - MOON_CENTER[0]) / MOON_RADIUS;
      const far = Math.hypot(wx, wy);
      const glow = Math.max(0.15 * Math.exp(-Math.max(far - 0.9, 0) / 0.26) - 0.002, 0) * MOON_GLOW;
      if (glow > 0.001) {
        const o = (row * sampleW + col) * 3;
        buffer.image[o] += glow * cHalo[0];
        buffer.image[o + 1] += glow * cHalo[1];
        buffer.image[o + 2] += glow * cHalo[2];
      }
    }
  }

  // Cratered 5-octave full moon
  {
    const mRng = new DiamondRng(SEED, 100);
    const waves: Array<[number, number, number, number, number]> = [];
    for (const [freq, wt] of [[1.6, 1.0], [3.1, 0.6], [6.3, 0.34], [12.7, 0.2], [25.0, 0.1]]) {
      for (let j = 0; j < 3; j++) {
        waves.push([freq, wt / 3, mRng.uniform(0, TAU), mRng.uniform(0, TAU), mRng.uniform(0, TAU)]);
      }
    }
    const sz = Math.ceil(2 * (MOON_RADIUS + 3) * k);
    const img = new Float32Array(sz * sz * 7);
    const kind = new Uint8Array(sz * sz);
    const cMP = tone(MOON_PALE);
    const cMS = tone(MOON_SEA);
    for (let r = 0; r < sz; r++) {
      const y = ((r + 0.5) / k - MOON_RADIUS - 3) / MOON_RADIUS;
      for (let c = 0; c < sz; c++) {
        const x = ((c + 0.5) / k - MOON_RADIUS - 3) / MOON_RADIUS;
        const far = Math.hypot(x, y);
        const depth = Math.sqrt(clamp(1 - far * far, 0, 1));
        const u = x / (0.55 + 0.45 * depth);
        const v = y / (0.55 + 0.45 * depth);
        let sea = 0;
        for (const [freq, w, ang, f1, f2] of waves) {
          const al = Math.cos(ang) * u + Math.sin(ang) * v;
          const ac = Math.cos(ang) * v - Math.sin(ang) * u;
          sea += w * Math.sin(freq * al * 2 + f1 + 1.4 * Math.sin(freq * ac * 1.3 + f2));
        }
        const tint = mix3(cMP, cMS, 0.8 * smoothstep(-0.1, 0.75, sea));
        const lit = 0.39 * (0.72 + 0.28 * depth) * (1 - 0.22 * (x + y));
        const cover = clamp((MOON_RADIUS - far * MOON_RADIUS) * k + 0.5, 0, 1);
        const rim = 0.16 * Math.exp(-(((1 - far) / 0.035) ** 2)) * smoothstep(-0.4, 0.9, -(x + y));
        const i = r * sz + c;
        const o = i * 7;
        img[o] = tint[0] * lit * cover;
        img[o + 1] = tint[1] * lit * cover;
        img[o + 2] = tint[2] * lit * cover;
        img[o + 3] = cMP[0] * rim * cover;
        img[o + 4] = cMP[1] * rim * cover;
        img[o + 5] = cMP[2] * rim * cover;
        img[o + 6] = cover;
        if (cover > 0.5) kind[i] = MOON_M;
      }
    }
    buffer.stamp(new DiamondSprite(img, kind, sz, sz, -MOON_RADIUS - 3, -MOON_RADIUS - 3, k), MOON_CENTER[0], MOON_CENTER[1], 0, 0, 0);
  }

  // Cellophane wrap helper
  const buildWrap = (spec: { neck: [Vec2, Vec2]; ctl: [Vec2, Vec2]; rim: Vec2[]; body: number }, rng: DiamondRng): DiamondSprite => {
    const rows = Math.max(40, Math.round(115 * detail));
    const cols = Math.max(40, Math.round(135 * detail));
    const count = rows * cols;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const sh = new Float32Array(count * 3);
    const alpha = new Float32Array(count);
    const cWS = tone(WRAP_SHADE);
    const cWP = tone(WRAP_PALE);
    const cWSh = tone(WRAP_SHINE);
    const cRW = tone(RIM_WARM);

    const fPhase = rng.uniform(0, TAU);
    const creases: Array<[number, number, number, number]> = [
      [0.86, 1.1, 0.12, 0.45], [0.66, -1.3, 0.36, 0.62], [0.6, 1.4, 0.52, 0.8],
      [0.8, -0.9, 0.62, 0.94], [0.72, 1.6, 0.24, 0.46],
    ];
    for (let r = 0; r < rows; r++) {
      const t = r / (rows - 1);
      const borderT = Math.exp(-(((1 - t) / 0.012) ** 2));
      const rollT = Math.exp(-(((1 - t - 0.035) / 0.014) ** 2));
      for (let c = 0; c < cols; c++) {
        const a = c / (cols - 1);
        const start: Vec2 = [spec.neck[0][0] + (spec.neck[1][0] - spec.neck[0][0]) * a, spec.neck[0][1] + (spec.neck[1][1] - spec.neck[0][1]) * a];
        const mid: Vec2 = [spec.ctl[0][0] + (spec.ctl[1][0] - spec.ctl[0][0]) * a, spec.ctl[0][1] + (spec.ctl[1][1] - spec.ctl[0][1]) * a];
        const end = evalCurve2D(spec.rim, a);
        end[1] += 2.2 * Math.sin(TAU * 2.6 * a + 0.7) * Math.sin(Math.PI * a);
        const pt = evalBezier2D(start, mid, end, t);

        const soft = 0.5 + 0.5 * Math.sin(TAU * (3.2 * a + 0.35 * t) + 1.3 * Math.sin(TAU * 1.7 * a + 2 * t));
        const wide = clamp(0.6 + 0.5 * Math.sin(TAU * 4.5 * a + fPhase) * Math.sin(Math.PI * t), 0, 1.2);
        let thin = clamp(Math.pow(0.5 + 0.5 * Math.sin(TAU * 11 * a + 1.5 * t + fPhase), 6), 0, 1);
        for (const [low, rise, lf, rt] of creases) {
          const line = t - low - rise * (a - 0.5) - 0.015 * Math.sin(14 * a + low * 40);
          thin = Math.min(1, thin + 0.55 * Math.exp(-((line / 0.008) ** 2)) * smoothstep(0, 0.1, a - lf) * smoothstep(0, 0.1, rt - a));
        }
        const glint = thin * (0.5 + 0.5 * Math.sin(TAU * (2.3 * t + 5 * a))) ** 3;
        const border = Math.min(1, borderT + Math.exp(-((Math.min(a, 1 - a) / 0.009) ** 2)) * smoothstep(0.08, 0.3, t));
        const roll = rollT * (0.4 + 0.6 * soft);
        const al = clamp(spec.body * (0.55 + 0.75 * soft) + 0.16 * wide + 0.22 * thin + 0.16 * smoothstep(0.35, 0, t) + 0.4 * border + 0.12 * roll, 0, 0.86);
        const pale = clamp(0.1 + 0.42 * wide + 0.45 * thin + 0.4 * border, 0, 1);
        const rgb = mix3([cWS[0] * 0.62, cWS[1] * 0.62, cWS[2] * 0.62], [cWP[0] * 0.92, cWP[1] * 0.92, cWP[2] * 0.92], pale);
        const spark = (0.3 * thin ** 1.4 + 0.62 * glint + 0.6 * border + 0.12 * roll) * (0.5 + 2.2 * spec.body);

        const idx = r * cols + c;
        pos[idx * 3] = pt[0];
        pos[idx * 3 + 1] = pt[1];
        pos[idx * 3 + 2] = 0;
        col[idx * 3] = rgb[0];
        col[idx * 3 + 1] = rgb[1];
        col[idx * 3 + 2] = rgb[2];
        sh[idx * 3] = cWSh[0] * spark + cRW[0] * 0.07 * wide;
        sh[idx * 3 + 1] = cWSh[1] * spark + cRW[1] * 0.07 * wide;
        sh[idx * 3 + 2] = cWSh[2] * spark + cRW[2] * 0.07 * wide;
        alpha[idx] = al;
      }
    }
    const parts = new PartsBuilder();
    addGridToParts(parts, pos, col, sh, alpha, WRAP_M, count);
    return parts.sprite(detail, 0, 0, 1);
  };

  const stages: SceneStageSnapshot[] = [];
  const knotNormX = clamp((KNOT[0] * k + shiftX) / sampleW, 0.15, 0.85);
  const knotNormY = clamp((KNOT[1] * k + shiftY) / sampleH, 0.4, 0.96);
  const crownNormX = clamp((BOUQUET_CENTER[0] * k + shiftX) / sampleW, 0.2, 0.8);
  const crownNormY = clamp((BOUQUET_CENTER[1] * k + shiftY) / sampleH, 0.15, 0.65);

  buffer.stamp(buildWrap(WRAP_BACK, new DiamondRng(SEED, 0)), 0, 0, 0, 1.7136, 0.28);
  stages.push({ ...buffer.snapshot(), startSec: 0, endSec: 0.9, mode: 'fade' });

  // Lower stems & branches
  buffer.stamp(buildStemsSprite(LOWER_STEMS, [0, 0], BRANCH_DARK, BRANCH_LIGHT, RIM_WARM, LIGHT, detail, BRANCH_M, false), 0, 0, 0, 1.7136, 0.28);
  {
    const brParts = new PartsBuilder();
    FLOWERS.forEach(([x, y], num) => {
      const start: Vec2 = [KNOT[0] - 6 + 12 * ((num * 0.618) % 1), KNOT[1]];
      const ctl: Vec2 = [236 + 0.22 * (x - 205) + 7 * Math.sin(num * 2.4), 428 + 0.12 * (y - 335)];
      const steps = 40;
      const line: Vec2[] = new Array(steps);
      const ws = new Float32Array(steps);
      const ss = new Float32Array(steps);
      for (let i = 0; i < steps; i++) {
        const t = i / (steps - 1);
        line[i] = evalBezier2D(start, ctl, [x, y], t);
        ws[i] = 1.35 - 0.45 * t;
        ss[i] = 0.18 * t;
      }
      addStripToParts(brParts, line, ws, num * 0.1, BRANCH_DARK, BRANCH_LIGHT, RIM_WARM, ss, BRANCH_M, 4, LIGHT);
    });
    buffer.stamp(brParts.sprite(detail, 0, 0, 1), 0, 0, 0, 1.7136, 0.28);
  }

  // Leaves
  LEAVES.forEach(([st, ctl, en, w, tilt]) => {
    buffer.stamp(buildLeafSprite(st, ctl, en, w, 1.0, false, LEAF_DARK, LEAF_LIGHT, RIM_WARM, LIGHT, detail, LEAF_M), st[0], st[1], tilt, 1.7136, 0.28);
  });
  stages.push({ ...buffer.snapshot(), startSec: 0.9, endSec: 1.75, mode: 'up', originNormX: knotNormX, originNormY: knotNormY });

  // 26 5-petal notched Sakura blossoms with 20 stamens
  const cPD = tone(PETAL_DEEP);
  const cPB = tone(PETAL_BODY);
  const cPP = tone(PETAL_PALE);
  const cPS = tone(PETAL_SHADE);
  const cPV = tone(PETAL_VEIN);
  const cCL = tone(CENTER_LIGHT);
  const cAL = tone(ANTHER_LIGHT);
  const cRW = tone(RIM_WARM);
  const cRP = tone(RIM_PALE);

  FLOWERS.forEach(([fx, fy, sz, tx, ty, cup, layerFlag], fi) => {
    const rng = new DiamondRng(SEED, 10 + fi);
    const sun = clamp(0.56 - 0.0016 * (fx - BOUQUET_CENTER[0]) - 0.0046 * (fy - BOUQUET_CENTER[1]), 0.12, 1.0) * (layerFlag < 0 ? 0.42 : 1.0);
    const radius = FLOWER_RADIUS * sz;
    const mat = facingMatrix(tx, ty, rng.uniform(0, TAU));
    const parts = new PartsBuilder();
    const rows = Math.max(14, Math.round(radius * 0.72 * detail));
    const cols = Math.max(12, Math.round(radius * 0.62 * detail));

    for (let pn = 0; pn < 5; pn++) {
      const w0 = rng.uniform(0, TAU);
      const w1 = rng.uniform(0, TAU);
      const w2 = rng.uniform(0, TAU);
      const ang = (TAU * pn) / 5 + rng.normal(0, 0.05);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const pCup = cup + rng.normal(0, 0.035);
      const pScale = rng.uniform(0.95, 1.04) * radius;
      const pos = new Float32Array(rows * cols * 3);
      for (let r = 0; r < rows; r++) {
        const u = 0.03 + 0.97 * (r / (rows - 1));
        const width = 0.75 * u ** 0.8 * (1 - 0.48 * u ** 3.8);
        const u7 = u ** 7;
        for (let c = 0; c < cols; c++) {
          const v = -1 + (2 * c) / (cols - 1);
          const notch = 0.15 * Math.exp(-((v / 0.24) ** 2)) * u7;
          const along = u * (1 - (0.12 * v * v + 0.22 * v ** 4) * u * u) - notch + 0.014 * Math.sin(8 * v + w0) * u ** 8;
          const across = v * width * (1 + 0.025 * Math.sin(13 * u + w1));
          const hgt = pCup * u ** 1.7 + 0.09 * v * v * u + 0.045 * v * u + 0.035 * Math.sin(5.5 * v + w2) * u * u - 0.07 * smoothstep(0.75, 1.0, u);
          const rx = along * ca - across * sa;
          const ry = along * sa + across * ca;
          const rot = mulRowMat3(rx, ry, hgt, mat);
          const o = (r * cols + c) * 3;
          pos[o] = rot[0] * pScale;
          pos[o + 1] = rot[1] * pScale;
          pos[o + 2] = rot[2] * pScale;
        }
      }
      const norms = surfaceNormalsGrid(pos, rows, cols);
      const col = new Float32Array(rows * cols * 3);
      const sh = new Float32Array(rows * cols * 3);
      for (let r = 0; r < rows; r++) {
        const u = 0.03 + 0.97 * (r / (rows - 1));
        for (let c = 0; c < cols; c++) {
          const v = -1 + (2 * c) / (cols - 1);
          const idx = r * cols + c;
          const lean = (pos[idx * 3] * toward[0] + pos[idx * 3 + 1] * toward[1]) / radius;
          const ndl = clamp(norms[idx * 3] * lightUnit[0] + norms[idx * 3 + 1] * lightUnit[1] + norms[idx * 3 + 2] * lightUnit[2], 0, 1);
          let light = 0.6 * sun + 0.46 * lean + 0.42 * ndl - 0.06;
          light -= 0.42 * smoothstep(0.35, 1.0, Math.abs(v)) * smoothstep(0.95, 0.45, u);
          let rgb = mix3(cPD, cPB, smoothstep(0.1, 0.52, u));
          rgb = mix3(rgb, cPP, 0.75 * smoothstep(0.5, 1.0, u));
          const fan = Math.abs(Math.sin(Math.PI * (3.5 * v + 0.35 * Math.sin(5 * u + w0) * v)));
          const vein = Math.exp(-((fan / 0.24) ** 2)) * smoothstep(0.08, 0.25, u) * smoothstep(1.0, 0.55, u);
          rgb = mix3(rgb, cPV, 0.5 * vein);
          const cool: Vec3 = [rgb[0] * (cPS[0] / cPB[0]) * 0.86, rgb[1] * (cPS[1] / cPB[1]) * 0.86, rgb[2] * (cPS[2] / cPB[2]) * 0.86];
          const lt = clamp(light, 0, 1.15);
          rgb = mix3(cool, [rgb[0] * 1.04, rgb[1] * 1.04, rgb[2] * 1.04], clamp(light, 0, 1));
          const lm = 0.6 + 0.46 * lt;
          rgb = [rgb[0] * lm, rgb[1] * lm, rgb[2] * lm];
          const core = smoothstep(0.25, 0.08, u + 0.06 * Math.sin(17 * v + w1));
          rgb = mix3(rgb, cCL, 0.85 * core);
          const edge = Math.max(smoothstep(0.925, 0.99, u), smoothstep(0.9, 0.985, Math.abs(v)) * smoothstep(0.25, 0.6, u));
          const em = 0.62 + 0.38 * sun;
          rgb = mix3(rgb, [cPP[0] * em, cPP[1] * em, cPP[2] * em], 0.45 * edge);
          col[idx * 3] = rgb[0];
          col[idx * 3 + 1] = rgb[1];
          col[idx * 3 + 2] = rgb[2];
          const catchL = smoothstep(-0.15, 0.85, lean) * (0.12 + 0.88 * sun ** 1.3);
          const wash = 0.16 * smoothstep(0.35, 1.0, u) * catchL;
          const rimP = 0.62 * edge * catchL;
          sh[idx * 3] = cRW[0] * wash + cRP[0] * rimP;
          sh[idx * 3 + 1] = cRW[1] * wash + cRP[1] * rimP;
          sh[idx * 3 + 2] = cRW[2] * wash + cRP[2] * rimP;
        }
      }
      addGridToParts(parts, pos, col, sh, null, PETAL_M, rows * cols);
    }

    // 20 Stamens + glowing anthers
    const spList: number[] = [];
    const scList: number[] = [];
    const ssList: number[] = [];
    for (let st = 0; st < 20; st++) {
      const ang = (TAU * (st + rng.uniform(-0.35, 0.35))) / 20;
      const outMax = rng.uniform(0.18, 0.4);
      for (let j = 0; j < 10; j++) {
        const s = j / 9;
        const rot = mulRowMat3(Math.cos(ang) * outMax * s, Math.sin(ang) * outMax * s, 0.05 + 0.24 * s * (1 - 0.35 * s), mat);
        spList.push(rot[0] * radius, rot[1] * radius, rot[2] * radius);
        scList.push(cCL[0] * (0.75 + 0.35 * sun), cCL[1] * (0.75 + 0.35 * sun), cCL[2] * (0.75 + 0.35 * sun));
        ssList.push(0, 0, 0);
      }
      const tip = mulRowMat3(Math.cos(ang) * outMax, Math.sin(ang) * outMax, 0.05 + 0.24 * 0.65, mat);
      spList.push(tip[0] * radius, tip[1] * radius, tip[2] * radius + 1);
      scList.push(cAL[0], cAL[1], cAL[2]);
      ssList.push(cAL[0] * 0.25, cAL[1] * 0.25, cAL[2] * 0.25);
    }
    addGridToParts(parts, new Float32Array(spList), new Float32Array(scList), new Float32Array(ssList), null, POLLEN_M, spList.length / 3);
    buffer.stamp(parts.sprite(detail, 0.55, 0, layerFlag < 0 ? 1 : 2), fx, fy, 0, 1.7136, 0.28);
    if (fi === 12) {
      stages.push({ ...buffer.snapshot(), startSec: 1.75, endSec: 2.8, mode: 'radial', originNormX: crownNormX, originNormY: crownNormY });
    }
  });

  // Front wrap + skirt
  stages.push({ ...buffer.snapshot(), startSec: 2.8, endSec: 3.9, mode: 'radial', originNormX: crownNormX, originNormY: crownNormY });
  buffer.stamp(buildWrap(WRAP_FRONT, new DiamondRng(SEED, 1)), 0, 0, 0, 1.7136, 0.28);
  buffer.stamp(buildWrap(WRAP_SKIRT, new DiamondRng(SEED, 2)), 0, 0, 0, 1.7136, 0.28);

  // Lavender satin bow & tails
  const rRng = new DiamondRng(SEED, 3);
  BOW_TAILS.forEach(([pts, w]) => {
    const tParts = new PartsBuilder();
    const steps = Math.max(40, Math.round(280 * detail));
    const spine: Vec2[] = new Array(steps);
    const ws = new Float32Array(steps);
    const ds = new Float32Array(steps);
    const shs = new Float32Array(steps);
    for (let i = 0; i < steps; i++) {
      const s = i / (steps - 1);
      spine[i] = evalCurve2D(pts, s);
      const tw = Math.cos(TAU * 1.15 * s + 0.6);
      ws[i] = w * (0.72 + 0.28 * tw) * smoothstep(-0.12, 0.2, s);
      shs[i] = 0.16 + 0.62 * (0.5 + 0.5 * Math.cos(TAU * 1.15 * s + 3.4)) ** 1.5 + 0.1 * s;
    }
    addRibbonToParts(tParts, spine, sideways2D(spine), ws, ds, shs, RIBBON_DARK, RIBBON_BODY, RIBBON_LIGHT, RIBBON_SHINE, rRng, Math.max(12, Math.round(32 * detail)), RIBBON_M, true, true);
    buffer.stamp(tParts.sprite(detail, 0.35, 0, 1), KNOT[0], KNOT[1], 0, 1.7136, 0.28);
  });
  {
    const bParts = new PartsBuilder();
    const steps = Math.max(40, Math.round(300 * detail));
    const rows = Math.max(12, Math.round(36 * detail));
    for (const [pts, w, axis, off] of BOW_RINGS) {
      const ax = unit2(axis);
      const spine: Vec2[] = new Array(steps);
      const sides: Vec2[] = new Array(steps);
      const ws = new Float32Array(steps);
      const ds = new Float32Array(steps);
      const shs = new Float32Array(steps);
      for (let i = 0; i < steps; i++) {
        const s = i / (steps - 1);
        spine[i] = evalCurve2D(pts, s);
        sides[i] = ax;
        ws[i] = w * (0.38 + 0.62 * Math.sin(Math.PI * s) ** 0.6);
        const front = smoothstep(0.42, 0.58, s);
        ds[i] = 1 + 1.5 * (1 - front);
        shs[i] = (0.34 + 0.5 * Math.sin(Math.PI * (1.7 * s + 0.1)) ** 2 - 0.18 * front + 0.12 * Math.sin(9 * s + off)) * smoothstep(0, 0.16, Math.min(s, 1 - s) + 0.03);
      }
      addRibbonToParts(bParts, spine, sides, ws, ds, shs, RIBBON_DARK, RIBBON_BODY, RIBBON_LIGHT, RIBBON_SHINE, rRng, rows, RIBBON_M, false, true);
    }
    buffer.stamp(bParts.sprite(detail, 0.45, 0, 1), KNOT[0], KNOT[1], -0.0179, 1.7136, 0.28);
  }

  // Dust & sparkles
  const dRng = new DiamondRng(SEED, 9);
  for (let i = 0; i < 180; i++) {
    const near = dRng.random() < 0.55;
    const dx = near ? dRng.normal(0, 105) + 215 : dRng.uniform(0, FRAME_WIDTH);
    const dy = near ? dRng.normal(0, 150) + 400 : dRng.uniform(120, 680);
    const sz = 0.45 + 1.25 * dRng.random() ** 3.5;
    const amt = Math.sin(Math.PI * dRng.random()) ** 1.5 * dRng.uniform(0.45, 1.0);
    buffer.addDustDot(dx, dy, sz, amt, tone(DUST_COLORS[dRng.integers(0, 3)]), SPARK_M);
  }

  const spRng = new DiamondRng(SEED, 102);
  const cSpark = tone(SPARKLE_COLOR);
  const sparkSpots: Array<{ x: number; y: number; reach: number; phase: number }> = [];
  for (let i = 0; i < 72; i++) {
    const fl = FLOWERS[6 + (i % 20)];
    const ang = spRng.uniform(0, TAU);
    const far = i < 48 ? spRng.uniform(0.45, 1.05) : spRng.uniform(1.3, 3.0);
    const wx = fl[0] + Math.cos(ang) * far * FLOWER_RADIUS * fl[2];
    const wy = fl[1] + Math.sin(ang) * far * FLOWER_RADIUS * fl[2];
    const phase = spRng.random() * TAU;
    const lt = Math.cos(phase * 0.5) ** 14;
    const reach = 6 + 11 * spRng.random() ** 1.8;
    buffer.addStar(wx, wy, reach, 2.6 * lt, cSpark, null, 0.62, SPARK_M);
    sparkSpots.push({ x: (wx * k + shiftX) / sampleW, y: (wy * k + shiftY) / sampleH, reach, phase });
  }

  stages.push({ ...buffer.snapshot(), startSec: 3.9, endSec: 4.9, mode: 'fade', originNormX: knotNormX, originNormY: knotNormY });

  return { buffer, stages, knotWorld: KNOT, petalsCount: 5, sparkSpots, crownNormX, crownNormY };
}

/* ─────────────────────────── SCENE 4: BUTTERFLY BLOSSOMS (butterfly_blossoms_c20f4f36.py) ─────────────────────────── */
function buildButterflyScene(
  sampleW: number,
  sampleH: number,
  params: DiamondScriptParams
): BuiltSceneResult {
  const SEED = params.seed ?? 11;
  const FRAME_WIDTH = 740.0;
  const CAMERA_CENTER: Vec2 = [346.0, 688.0];
  const KNOT: Vec3 = [347.0, 733.0, 10.0];
  const LIGHT: Vec3 = unit3([0.3381, -0.6639, 0.667]);

  const PETAL_COLORS: Array<[RGB, RGB]> = [
    [params.petalBody ?? [224, 130, 84], params.petalPale ?? [255, 208, 172]],
    [[236, 164, 92], [255, 224, 188]],
    [[222, 208, 180], [252, 248, 244]],
  ];
  const STEM_DARK = params.stemDark ?? [52, 68, 34];
  const STEM_LIGHT = params.stemLight ?? [138, 152, 92];
  const ANTHER_COLOR: RGB = [255, 206, 96];
  const ORGANZA_COLOR: RGB = params.ribbonLight ?? [246, 224, 204];
  const KNOT_COLOR: RGB = params.ribbonBody ?? [236, 176, 124];
  const WING_HEART: RGB = [255, 196, 124];
  const WING_WARM: RGB = [255, 214, 168];
  const WING_COOL: RGB = [206, 214, 236];
  const STAR_COLORS: RGB[] = [[255, 238, 214], [255, 206, 146], [206, 220, 255]];
  const SPARKLE_COLOR: RGB = [255, 236, 204];
  const DUST_COLOR: RGB = [255, 204, 126];

  const PETAL_M = 1, POLLEN_M = 2, STEM_M = 3, ORGANZA_M = 4, WING_M = 5, SPARK_M = 6;

  const FLOWERS: Array<[number, number, number, number]> = [
    [364, 534, 46, 0], [298, 432, 42, 0], [352, 374, 40, 0], [412, 628, 40, 0],
    [446, 522, 34, 0], [405, 490, 32, 0], [292, 525, 33, 0], [284, 620, 31, 0],
    [470, 410, 32, 0], [143, 473, 31, 0], [228, 570, 29, 0], [188, 602, 28, 0],
    [225, 492, 28, 0], [118, 420, 30, 0], [410, 352, 28, 0], [272, 372, 29, 0],
    [396, 268, 30, 0], [445, 448, 30, 0], [155, 536, 26, 0], [527, 372, 25, 0],
    [548, 566, 29, 0], [482, 362, 27, 0], [330, 293, 25, 0], [243, 296, 24, 0],
    [330, 480, 26, 0], [350, 440, 28, 0], [180, 440, 24, 0], [440, 580, 26, 0],
    [212, 366, 38, 1], [488, 470, 37, 1], [556, 452, 30, 1], [446, 322, 27, 1],
    [530, 506, 25, 1], [172, 382, 22, 1], [308, 330, 24, 1], [395, 410, 28, 1],
    [520, 420, 24, 1], [360, 322, 22, 1], [250, 420, 25, 1], [172, 405, 21, 2],
    [200, 446, 25, 2], [384, 450, 27, 2], [256, 462, 22, 2], [232, 527, 23, 2],
    [323, 596, 27, 2], [498, 632, 25, 2], [495, 570, 23, 2], [406, 566, 20, 2],
  ];
  const BUTTERFLIES: Array<[Vec3, number, Vec3, Vec3, number, number, boolean]> = [
    [[203, 297, 60], 112, [0.3, -0.95, 0.1], [-0.96, -0.18, 0.2], 0.0, 0.2, false],
    [[508, 318, 70], 116, [-0.34, -0.92, 0.2], [0.9, -0.42, 0.1], 1.0, 0.737, false],
    [[282.83, 647.27, 146.27], 92, [-0.9472, -0.3136, -0.067], [0.237, -0.8006, 0.5504], 0.55, 1.052, true],
    [[98, 634, 60], 78, [0.22, -0.95, 0.1], [-0.94, -0.1, 0.3], 0.35, 0.713, false],
    [[612, 548, 70], 58, [-0.42, -0.88, 0.1], [0.86, -0.36, 0.3], 1.0, 0.563, false],
    [[66, 462, 20], 50, [0.55, -0.82, 0.1], [-0.8, -0.5, 0.3], 0.2, 0.397, false],
  ];
  const FREED: Array<[number, number, number, number, number, number, number]> = [
    [25.7, 186, 36.3, 1.269, 0.791, -1.148, 1], [548.5, 493, 35, 0.883, 1, 0.025, -1],
    [328.8, 89.2, 28.2, 0.485, 1, -0.281, -1], [490.1, 127.6, 34.4, 0.688, 1, -0.165, -1],
    [288.5, 394.8, 35.3, 0.919, 0.972, -0.206, -1], [401.4, 111.9, 35.3, 1.232, 1, 0.009, -1],
    [645, 225.2, 27.2, 0.473, 1, 0.552, -1], [22.4, 368.4, 29.3, 1.448, 1, -0.441, -1],
    [668.6, 410.2, 31.6, 1.032, 0.979, 0.279, 1], [217.8, 327.4, 37.5, 0.284, 1, -0.641, -1],
    [563.3, 247.9, 33.5, 1.376, 1, 0.633, 1],
  ];
  const FORE_WING: Vec2[] = [[0.04, 0.1], [0.3, 0.46], [0.62, 0.8], [0.86, 0.97], [0.98, 0.95], [1.0, 0.8], [0.92, 0.58], [0.83, 0.36], [0.72, 0.14], [0.4, 0.0], [0.05, -0.03]];
  const HIND_WING: Vec2[] = [[0.06, 0.06], [0.38, 0.16], [0.66, 0.12], [0.82, -0.08], [0.83, -0.32], [0.7, -0.54], [0.5, -0.67], [0.31, -0.66], [0.15, -0.46], [0.05, -0.12]];
  const TRAIL: Vec3[] = [
    [282.8, 649, 146.3], [373.6, 648.2, 149.3], [459.2, 650.2, 137.7], [531.5, 645.5, 113.9],
    [584.9, 623.5, 81.8], [617.5, 583.2, 45.6], [630.4, 532.9, 9.2], [620.2, 473, -7.9],
  ];

  const k = Math.min(sampleW / FRAME_WIDTH, sampleH / 1080) * 0.94;
  const shiftX = sampleW * 0.5 - CAMERA_CENTER[0] * k;
  const shiftY = sampleH * 0.51 - 635.0 * k;
  const detail = k * 1.1;
  const buffer = new DiamondSceneBuffer(sampleW, sampleH, k, shiftX, shiftY);

  // Sky stars
  const skyRng = new DiamondRng(SEED, 4);
  for (let i = 0; i < 240; i++) {
    const sx = CAMERA_CENTER[0] + skyRng.uniform(-0.6, 0.6) * FRAME_WIDTH;
    const sy = 50 + skyRng.random() * 1050;
    const sh = skyRng.random() ** 4;
    const lt = (0.45 + 1.95 * sh) * (0.55 + 0.45 * Math.cos(TAU * skyRng.random()));
    buffer.addDustDot(sx, sy, 0.8 + 1.5 * sh, lt, tone(STAR_COLORS[skyRng.integers(0, 3)]), SPARK_M);
  }

  // Dome stems
  const stemRng = new DiamondRng(SEED, 1);
  const lowerStems: Array<[Vec2, Vec2, Vec2, number]> = FLOWERS.slice(0, 26).map(([fx, fy]) => {
    const foot = clamp(KNOT[0] - 8 - 0.2 * (fx - KNOT[0]) + stemRng.normal(0, 24), 268, 402);
    return [[foot, stemRng.uniform(915, 995) - 0.35 * Math.abs(foot - 345)], [KNOT[0], KNOT[1]], [fx, fy], 3.2];
  });
  const stages: SceneStageSnapshot[] = [];
  const knotNormX = clamp((KNOT[0] * k + shiftX) / sampleW, 0.15, 0.85);
  const knotNormY = clamp((KNOT[1] * k + shiftY) / sampleH, 0.4, 0.96);
  const crownNormX = 0.5;
  const crownNormY = 0.36;

  buffer.stamp(buildStemsSprite(lowerStems, [0, 0], STEM_DARK, STEM_LIGHT, [255, 224, 188], LIGHT, detail, STEM_M, false), 0, 0, 0, 0, 0);
  stages.push({ ...buffer.snapshot(), startSec: 0, endSec: 0.75, mode: 'up', originNormX: knotNormX, originNormY: knotNormY });

  // 48 blossoms arranged on a 3D dome (back-to-front by z)
  const items = FLOWERS.map(([fx, fy, sz, sort], i) => {
    const ax = (fx - 346) / 310;
    const ay = (fy - 455) / 250;
    const depth = 120 * Math.sqrt(clamp(1 - ax * ax - ay * ay, 0.02, 1)) + 1.1 * sz - 60;
    return { fx, fy, sz, sort, depth, ax, ay, i };
  }).sort((a, b) => a.depth - b.depth);

  const cAnth = tone(ANTHER_COLOR);
  const cKey = tone([255, 232, 208]);
  let domeIdx = 0;
  for (const it of items) {
    const rng = new DiamondRng(SEED, 100 + it.i);
    const [baseRGB, edgeRGB] = PETAL_COLORS[it.sort];
    const cB = tone(baseRGB);
    const cE = tone(edgeRGB);
    const lBoost = 0.72 + 0.28 * smoothstep(-10, 70, it.depth);
    const mat = facingMatrix(0.75 * it.ax + rng.normal(0, 0.14), 0.62 * it.ay - 0.2 + rng.normal(0, 0.14), rng.uniform(0, TAU));
    const parts = new PartsBuilder();
    const layers: Array<[number, number]> = it.sort === 2 ? [[6, 1.0], [5, 0.68]] : [[8, 1.12], [6, 0.8], [5, 0.52]];

    for (const [cntP, lenScale] of layers) {
      const startAng = rng.uniform(0, TAU);
      for (let p = 0; p < cntP; p++) {
        const ang = startAng + (TAU * (p + rng.uniform(-0.15, 0.15))) / cntP;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const pLen = it.sz * lenScale * rng.uniform(0.9, 1.08);
        const pW = it.sz * 0.36;
        const rows = 10;
        const cols = 8;
        const pos = new Float32Array(rows * cols * 3);
        const col = new Float32Array(rows * cols * 3);
        const sh = new Float32Array(rows * cols * 3);
        for (let r = 0; r < rows; r++) {
          const u = r / (rows - 1);
          const half = pW * (0.28 + 0.78 * smoothstep(0, 0.66, u)) * (0.14 + 0.86 * Math.sqrt(clamp(1 - Math.max(0, (u - 0.66) / 0.34) ** 2.6, 0, 1)));
          const bend = ((18 - 16 * u ** 1.5) * Math.PI) / 180;
          const out = 0.07 * it.sz + pLen * u * Math.cos(bend);
          const up = pLen * u * Math.sin(bend);
          const baseRGBU = mix3(cB, cE, smoothstep(0.02, 0.7, u));
          for (let c = 0; c < cols; c++) {
            const v = -1 + (2 * c) / (cols - 1);
            const across = half * v;
            const cup = half * 0.34 * v * v;
            const lx = out * ca - across * sa;
            const ly = out * sa + across * ca;
            const rot = mulRowMat3(lx, ly, up + cup, mat);
            const idx = r * cols + c;
            pos[idx * 3] = rot[0];
            pos[idx * 3 + 1] = rot[1];
            pos[idx * 3 + 2] = rot[2];
            const shade = (0.45 + 0.62 * smoothstep(0, 0.65, u)) * (1 - 0.18 * v ** 4) * lBoost;
            col[idx * 3] = baseRGBU[0] * shade * cKey[0];
            col[idx * 3 + 1] = baseRGBU[1] * shade * cKey[1];
            col[idx * 3 + 2] = baseRGBU[2] * shade * cKey[2];
            const edgeS = smoothstep(0.75, 0.98, Math.max(u, Math.abs(v))) * 0.25;
            sh[idx * 3] = cKey[0] * edgeS;
            sh[idx * 3 + 1] = cKey[1] * edgeS;
            sh[idx * 3 + 2] = cKey[2] * edgeS;
          }
        }
        addGridToParts(parts, pos, col, sh, null, PETAL_M, rows * cols);
      }
    }
    // Golden anthers
    const ap = new Float32Array(12 * 3);
    const ac = new Float32Array(12 * 3);
    const ash = new Float32Array(12 * 3);
    for (let a = 0; a < 12; a++) {
      const ang = a * 2.39996;
      const rr = 0.17 * it.sz * Math.sqrt((a + 0.5) / 12);
      const rot = mulRowMat3(rr * Math.cos(ang), rr * Math.sin(ang), 0.2 * it.sz, mat);
      ap[a * 3] = rot[0]; ap[a * 3 + 1] = rot[1]; ap[a * 3 + 2] = rot[2];
      ac[a * 3] = cAnth[0]; ac[a * 3 + 1] = cAnth[1]; ac[a * 3 + 2] = cAnth[2];
      ash[a * 3] = cAnth[0] * 0.35; ash[a * 3 + 1] = cAnth[1] * 0.35; ash[a * 3 + 2] = cAnth[2] * 0.35;
    }
    addGridToParts(parts, ap, ac, ash, null, POLLEN_M, 12);
    buffer.stamp(parts.sprite(detail, 0.45, 0.32, 1), it.fx, it.fy, 0, 0, 0);
    if (++domeIdx === Math.floor(items.length / 2)) {
      stages.push({ ...buffer.snapshot(), startSec: 0.75, endSec: 1.9, mode: 'radial', originNormX: crownNormX, originNormY: crownNormY });
    }
  }
  stages.push({ ...buffer.snapshot(), startSec: 1.9, endSec: 3.0, mode: 'radial', originNormX: crownNormX, originNormY: crownNormY });

  // Translucent pleated organza bow & tails
  const orgSheets: Array<[Vec2[][], number]> = [
    [[[[334, 716], [330, 729], [334, 742]], [[291, 668], [283, 710], [290, 752]], [[248, 643], [233, 700], [236, 763]], [[215, 642], [181, 694], [190, 754]]], 1],
    [[[[360, 716], [364, 729], [360, 744]], [[405, 689], [413, 730], [407, 768]], [[456, 670], [470, 724], [462, 788]], [[500, 676], [515, 726], [500, 784]]], 1],
    [[[[330, 744], [337, 748], [344, 750]], [[284, 806], [303, 815], [326, 820]], [[238, 880], [257, 885], [280, 890]], [[229, 950], [249, 954], [270, 946]], [[262, 1014], [279, 1000], [296, 982]], [[310, 1062], [324, 1038], [337, 1014]]], 0],
    [[[[350, 744], [358, 747], [366, 744]], [[362, 812], [382, 811], [402, 800]], [[392, 884], [413, 880], [434, 868]], [[411, 964], [433, 960], [456, 950]], [[411, 1054], [434, 1056], [459, 1046]], [[386, 1146], [408, 1154], [430, 1161]]], 0],
  ];
  const cOrg = tone(ORGANZA_COLOR);
  const cKn = tone(KNOT_COLOR);
  for (const [rowsPts, isLoop] of orgSheets) {
    const uN = isLoop ? 38 : 66;
    const vN = 28;
    const pos = new Float32Array(uN * vN * 3);
    const col = new Float32Array(uN * vN * 3);
    const sh = new Float32Array(uN * vN * 3);
    const al = new Float32Array(uN * vN);
    for (let i = 0; i < uN; i++) {
      const u = i / (uN - 1);
      const gather = Math.exp(-u / 0.26);
      for (let j = 0; j < vN; j++) {
        const v = j / (vN - 1);
        const w = -1 + 2 * v;
        const rowPts: Vec2[] = rowsPts.map((rp) => evalCurve2D(rp, v));
        const pt = evalCurve2D(rowPts, u);
        const hem = Math.max(Math.exp(-(((1 - Math.abs(w)) / 0.08) ** 2)), Math.exp(-(((1 - u) / 0.05) ** 2)));
        const pleat = 0.5 + 0.5 * Math.sin(10 * w + 4 * u);
        const a = clamp(0.26 + 0.22 * pleat + 0.5 * hem + 0.35 * gather, 0, 0.9);
        const lum = 0.55 + 0.45 * pleat + 0.35 * hem;
        const idx = i * vN + j;
        pos[idx * 3] = pt[0]; pos[idx * 3 + 1] = pt[1]; pos[idx * 3 + 2] = 0;
        col[idx * 3] = cOrg[0] * lum; col[idx * 3 + 1] = cOrg[1] * lum; col[idx * 3 + 2] = cOrg[2] * lum;
        sh[idx * 3] = cKey[0] * (hem * 0.55 + pleat * 0.14);
        sh[idx * 3 + 1] = cKey[1] * (hem * 0.55 + pleat * 0.14);
        sh[idx * 3 + 2] = cKey[2] * (hem * 0.55 + pleat * 0.14);
        al[idx] = a;
      }
    }
    const parts = new PartsBuilder();
    addGridToParts(parts, pos, col, sh, al, ORGANZA_M, uN * vN);
    buffer.stamp(parts.sprite(detail, 0, 0, 1), 0, 0, 0, 0, 0);
  }
  // Organza knot pill
  {
    const parts = new PartsBuilder();
    const uN = 18;
    const vN = 18;
    const pos = new Float32Array(uN * vN * 3);
    const col = new Float32Array(uN * vN * 3);
    const sh = new Float32Array(uN * vN * 3);
    for (let i = 0; i < uN; i++) {
      const a = (Math.PI * i) / (uN - 1);
      for (let j = 0; j < vN; j++) {
        const t = -1 + (2 * j) / (vN - 1);
        const ring = Math.sqrt(clamp(1 - Math.abs(t) ** 2.6, 0, 1));
        const idx = i * vN + j;
        pos[idx * 3] = KNOT[0] + 17 * ring * Math.cos(a);
        pos[idx * 3 + 1] = KNOT[1] + 20 * t;
        pos[idx * 3 + 2] = 0;
        const lum = 0.55 + 0.45 * ring * Math.sin(a);
        col[idx * 3] = cKn[0] * lum; col[idx * 3 + 1] = cKn[1] * lum; col[idx * 3 + 2] = cKn[2] * lum;
        sh[idx * 3] = cKey[0] * 0.25 * lum; sh[idx * 3 + 1] = cKey[1] * 0.25 * lum; sh[idx * 3 + 2] = cKey[2] * 0.25 * lum;
      }
    }
    addGridToParts(parts, pos, col, sh, null, ORGANZA_M, uN * vN);
    buffer.stamp(parts.sprite(detail, 0.35, 0, 1), 0, 0, 0, 0, 0);
  }
  stages.push({ ...buffer.snapshot(), startSec: 3.0, endSec: 3.9, mode: 'fade', originNormX: knotNormX, originNormY: knotNormY });

  // Exact spline-veined glowing butterflies
  const cWH = tone(WING_HEART);
  const cWW = tone(WING_WARM);
  const cWC = tone(WING_COOL);
  const cDust = tone(DUST_COLOR);

  const drawButterfly = (place: Vec3, size: number, head: Vec3, up: Vec3, spread: number, fade: number, tint: number, lt: number) => {
    const h = unit3(head);
    const u0 = unit3([up[0] - h[0] * dot3(up, h), up[1] - h[1] * dot3(up, h), up[2] - h[2] * dot3(up, h)]);
    const side: Vec3 = [h[1] * u0[2] - h[2] * u0[1], h[2] * u0[0] - h[0] * u0[2], h[0] * u0[1] - h[1] * u0[0]];
    const parts = new PartsBuilder();
    const posL: number[] = [];
    const colL: number[] = [];
    const shL: number[] = [];
    const alL: number[] = [];

    for (const hand of [-1, 1]) {
      const out: Vec3 = [Math.cos(spread) * u0[0] + hand * Math.sin(spread) * side[0], Math.cos(spread) * u0[1] + hand * Math.sin(spread) * side[1], Math.cos(spread) * u0[2] + hand * Math.sin(spread) * side[2]];
      const normal: Vec3 = [hand * Math.cos(spread) * side[0] - Math.sin(spread) * u0[0], hand * Math.cos(spread) * side[1] - Math.sin(spread) * u0[1], hand * Math.cos(spread) * side[2] - Math.sin(spread) * u0[2]];
      const facing = Math.abs(dot3(normal, LIGHT));
      const outer = mix3(cWC, cWW, clamp(tint + 0.35 * (facing - 0.5), 0, 1));
      const power = lt * (0.7 + 0.55 * facing);

      for (const wingPts of [FORE_WING, HIND_WING]) {
        const tN = Math.max(20, Math.round(size * 0.45 * detail));
        const rN = Math.max(14, Math.round(size * 0.35 * detail));
        for (let ti = 0; ti < tN; ti++) {
          const t = ti / (tN - 1);
          const outline = evalCurve2D(wingPts, t);
          const ox = outline[0] - 0.02;
          const oy = outline[1] - 0.02;
          const reach = Math.hypot(ox, oy);
          const scallop = 1 - 0.028 * Math.abs(Math.sin(Math.PI * 6 * t)) * smoothstep(0.1, 0.3, t);
          for (let ri = 0; ri < rN; ri++) {
            const r = 0.04 + 0.96 * (ri / (rN - 1));
            const fx = 0.02 + r * ox * scallop;
            const fy = 0.02 + r * oy * scallop;
            const rim = Math.exp(-((((1 - r) * reach) / 0.045) ** 2));
            const vein = Math.exp(-(((Math.sin(Math.PI * 6 * t) * r * reach) / 0.04) ** 2)) * smoothstep(0.05, 0.22, r);
            const bright = 0.48 + 0.85 * vein + 0.7 * rim + 0.45 * Math.exp(-((r / 0.28) ** 2));
            const alpha = clamp(0.42 + 0.4 * vein + 0.45 * rim + 0.25 * Math.exp(-((r / 0.35) ** 2)), 0, 0.95) * fade;
            const rgb = mix3(cWH, outer, smoothstep(0.1, 0.85, r));
            posL.push(place[0] + size * (fx * out[0] + fy * h[0]), place[1] + size * (fx * out[1] + fy * h[1]), fx * out[2] + fy * h[2]);
            colL.push(rgb[0] * bright * power, rgb[1] * bright * power, rgb[2] * bright * power);
            shL.push(rgb[0] * rim * 0.45 * fade, rgb[1] * rim * 0.45 * fade, rgb[2] * rim * 0.45 * fade);
            alL.push(alpha);
          }
        }
      }
    }
    addGridToParts(parts, new Float32Array(posL), new Float32Array(colL), new Float32Array(shL), new Float32Array(alL), WING_M, alL.length);
    buffer.stamp(parts.sprite(detail, 0, 0, 2), 0, 0, 0, 0, 0);
  };

  // Golden flight trail
  for (let i = 0; i < 40; i++) {
    const share = i / 39;
    const tp = evalCurve3D(TRAIL, share);
    buffer.addDustDot(tp[0] + Math.sin(i * 2.1) * (5 + 10 * share), tp[1] + 22 * share ** 1.5, 1.5, 1.5 * (1 - share) ** 1.2, cDust, SPARK_M);
  }

  for (const [x, y, sz, spread, fd, lean, hand] of FREED) {
    drawButterfly([x, y, 0], sz, [lean, -0.9, 0.2], [0.7 * hand, -0.35, 0.7], spread, fd, 0.8, 1.25);
  }
  for (const [place, sz, head, up, tint, spread, flying] of BUTTERFLIES) {
    drawButterfly(place, sz, head, up, spread, 1.0, tint, flying ? 1.48 : 1.3);
  }

  // Sparkles
  const spRng = new DiamondRng(SEED, 5);
  const cSpark = tone(SPARKLE_COLOR);
  const sparkSpots: Array<{ x: number; y: number; reach: number; phase: number }> = [];
  for (let i = 0; i < 48; i++) {
    const fl = FLOWERS[i % FLOWERS.length];
    const ang = spRng.uniform(0, TAU);
    const wx = fl[0] + Math.cos(ang) * fl[2] * spRng.uniform(0.6, 1.3);
    const wy = fl[1] + Math.sin(ang) * fl[2] * spRng.uniform(0.6, 1.3);
    const phase = spRng.random() * TAU;
    const lt = (0.5 + 0.5 * Math.cos(phase)) ** 7;
    const reach = 13 + 23 * spRng.random() ** 1.6;
    buffer.addStar(wx, wy, reach, 3.0 * lt, cSpark, null, 1.15, SPARK_M);
    sparkSpots.push({ x: (wx * k + shiftX) / sampleW, y: (wy * k + shiftY) / sampleH, reach, phase });
  }

  stages.push({ ...buffer.snapshot(), startSec: 3.9, endSec: 4.95, mode: 'fade', originNormX: crownNormX, originNormY: crownNormY });

  return { buffer, stages, knotWorld: [KNOT[0], KNOT[1]], petalsCount: FLOWERS.length, sparkSpots, crownNormX, crownNormY };
}

/* ─────────────────────────── Cache & 15s Live Renderer ─────────────────────────── */
interface CachedStageLayer {
  canvas: HTMLCanvasElement;
  startSec: number;
  endSec: number;
  mode: 'fade' | 'up' | 'radial';
  originNormX: number;
  originNormY: number;
}

interface SilkThreadDef {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  rot: number;
  twist: number;
  phase: number;
  speed: number;
  spread: number;
  color: string;
  alpha: number;
  width: number;
}

interface CachedDiamondRender {
  canvas: HTMLCanvasElement;
  stages: CachedStageLayer[];
  workCanvas: HTMLCanvasElement;
  workCtx: CanvasRenderingContext2D;
  kind: DiamondScriptKind;
  artW: number;
  artH: number;
  knotNormX: number;
  knotNormY: number;
  petalsCount: number;
  sparkSpots: Array<{ x: number; y: number; reach: number; phase: number }>;
  dust: Array<{ x: number; y: number; speed: number; size: number; phase: number; color: string }>;
  silkThreads: SilkThreadDef[];
  username: string;
}

const sceneCache = new Map<string, CachedDiamondRender>();

function resolveKind(template: string, params: DiamondScriptParams): DiamondScriptKind | null {
  if (params.kind) return params.kind;
  if (template === 'peony-vase') return 'peony';
  if (template === 'rose') return 'rose';
  if (template === 'sakura-branch') return 'sakura';
  if (template === 'butterfly') return 'butterfly';
  return null;
}

export function canRenderWithDiamondEngine(config: AnimationConfig, pythonCode: string): boolean {
  const params = parseDiamondPythonParams(pythonCode);
  return resolveKind(config.template, params) !== null;
}

function getOrBuildDiamondRender(
  kind: DiamondScriptKind,
  config: AnimationConfig,
  artW: number,
  artH: number,
  params: DiamondScriptParams
): CachedDiamondRender {
  const paramKey = JSON.stringify({
    kind,
    artW,
    artH,
    seed: params.seed ?? config.seed,
    cs: params.charSize,
    lh: params.lineHeight,
    cf: params.cellFill,
    br: params.brightness,
    sh: params.sharpness,
    gi: params.glowIntensity,
    gt: params.glowTint,
    bt: params.bloomThreshold,
    btint: params.bloomTint,
    tilt: params.bouquetTilt,
    fs: params.foldShadow,
    mg: params.moonGlow,
    pd: params.petalDeep,
    pb: params.petalBody,
    pp: params.petalPale,
    rb: params.ribbonBody,
    ld: params.leafDark,
    ll: params.leafLight,
    u: params.username,
    sig: config.signature,
  });

  const hit = sceneCache.get(paramKey);
  if (hit) return hit;

  const charSize = params.charSize ?? 5.8;
  const lineHeight = params.lineHeight ?? 0.9;
  const grid = getPainterGrid(artW, artH, charSize, lineHeight, 720);

  let built: BuiltSceneResult;

  let words: Record<number, string>;
  let paperKind: number | undefined;
  let sparkKind: number;
  let bloomTint: Vec3;
  let bloomGains: [number, number, number];
  let bloomThreshold: number;
  let brightness: number;
  let glowIntensity: number;
  let glowTint: number;
  let cellFill: number;
  let edgeContrast: number;
  let edgeShare: number;

  if (kind === 'peony') {
    built = buildPeonyScene(grid.sampleW, grid.sampleH, params);
    words = { 1: 'peonypetalbloomblush', 2: 'stem', 3: 'leaf', 5: 'ribbonsatin', 6: 'blossom', 7: '*+\u00b7' };
    paperKind = 4;
    sparkKind = 7;
    bloomTint = params.bloomTint ?? [1.0, 0.62, 0.6];
    bloomGains = [0.25, 0.21, 0.17];
    bloomThreshold = params.bloomThreshold ?? 0.34;
    brightness = params.brightness ?? 1.32;
    glowIntensity = params.glowIntensity ?? 0.89;
    glowTint = params.glowTint ?? 0.29;
    cellFill = params.cellFill ?? 0.67;
    edgeContrast = 0.082;
    edgeShare = 0.28;
  } else if (kind === 'rose') {
    built = buildRoseScene(grid.sampleW, grid.sampleH, params);
    words = { 1: 'rosepetalbloomstarlight', 2: 'stem', 3: 'leaf', 5: 'ribbonsatin', 6: '*+\u00b7' };
    paperKind = 4;
    sparkKind = 6;
    bloomTint = params.bloomTint ?? [1.0, 0.68, 0.56];
    bloomGains = [0.24, 0.19, 0.14];
    bloomThreshold = params.bloomThreshold ?? 0.42;
    brightness = params.brightness ?? 1.28;
    glowIntensity = params.glowIntensity ?? 0.94;
    glowTint = params.glowTint ?? 0.26;
    cellFill = params.cellFill ?? 0.67;
    edgeContrast = 0.082;
    edgeShare = 0.28;
  } else if (kind === 'sakura') {
    built = buildSakuraScene(grid.sampleW, grid.sampleH, params);
    words = { 1: 'sakurapetalbloompink', 2: '*.:o', 3: 'branchstem', 4: 'leaf', 6: 'ribbonbowtie', 7: 'moonlight', 8: '*+\u00b7' };
    paperKind = 5;
    sparkKind = 8;
    bloomTint = params.bloomTint ?? [1.0, 0.72, 0.66];
    bloomGains = [0.33, 0.29, 0.2];
    bloomThreshold = params.bloomThreshold ?? 0.29;
    brightness = params.brightness ?? 1.4;
    glowIntensity = params.glowIntensity ?? 1.02;
    glowTint = params.glowTint ?? 0.35;
    cellFill = params.cellFill ?? 0.66;
    edgeContrast = 0.09;
    edgeShare = 0.31;
  } else {
    built = buildButterflyScene(grid.sampleW, grid.sampleH, params);
    words = { 1: 'blossom', 2: 'pollen', 3: 'stem', 4: 'organza', 5: 'butterfly', 6: '*+\u00b7' };
    paperKind = undefined;
    sparkKind = 6;
    bloomTint = params.bloomTint ?? [1.0, 0.82, 0.58];
    bloomGains = [0.22, 0.17, 0.13];
    bloomThreshold = params.bloomThreshold ?? 0.38;
    brightness = params.brightness ?? 1.44;
    glowIntensity = params.glowIntensity ?? 0.92;
    glowTint = params.glowTint ?? 0.26;
    cellFill = params.cellFill ?? 0.63;
    edgeContrast = 0.068;
    edgeShare = 0.25;
  }

  const painterOpts = {
    outW: artW,
    outH: artH,
    refW: 720,
    charSize,
    lineHeight,
    cellFill,
    brightness,
    sharpness: params.sharpness ?? 0.9,
    glowIntensity,
    glowTint,
    edgeContrast,
    edgeShare,
    bloomScale: 4,
    bloomRadii: [2, 6, 18] as [number, number, number],
    bloomGains,
    bloomThreshold,
    bloomTint,
    words,
    paperKind,
    sparkKind,
    knotWorld: built.knotWorld,
    sceneK: built.buffer.k,
    sceneShiftX: built.buffer.shiftX,
    sceneShiftY: built.buffer.shiftY,
  };

  const renderedStages: CachedStageLayer[] = built.stages.map((st) => ({
    canvas: renderPainterToCanvas(st.image, st.kind, grid.sampleW, grid.sampleH, painterOpts),
    startSec: st.startSec,
    endSec: st.endSec,
    mode: st.mode,
    originNormX: st.originNormX ?? built.crownNormX,
    originNormY: st.originNormY ?? built.crownNormY,
  }));
  const finalCanvas = renderedStages[renderedStages.length - 1].canvas;

  const workCanvas = document.createElement('canvas');
  workCanvas.width = artW;
  workCanvas.height = artH;
  const workCtx = workCanvas.getContext('2d')!;

  // Pre-build drifting golden dust motes spanning full height (0..1280)
  const dustRng = new DiamondRng(params.seed ?? config.seed, 777);
  const dustColors =
    kind === 'sakura'
      ? ['#ffd6e4', '#fff0f5', '#ffd3a8']
      : kind === 'peony'
        ? ['#ffcbc2', '#fff0ec', '#ffc4a0']
        : ['#ffe0a8', '#fff4df', '#ffd299'];

  const dust = Array.from({ length: 70 }, (_, i) => ({
    x: dustRng.random(),
    y: dustRng.random(),
    speed: 0.02 + 0.055 * dustRng.random(),
    size: 1.0 + 2.5 * dustRng.random() ** 2.2,
    phase: dustRng.random() * TAU,
    color: dustColors[i % dustColors.length],
  }));

  // Live glowing silk light threads sweeping across the bouquet (matches starlit_roses & peony_bouquet videos!)
  const thRng = new DiamondRng(params.seed ?? config.seed, 919);
  const threadPalette =
    kind === 'rose'
      ? ['#ff7aa8', '#ffb3cb', '#ffe1ec', '#e8689c']
      : kind === 'peony'
        ? ['#ff9aae', '#ffd0d8', '#fff0f2', '#f48ca4']
        : kind === 'sakura'
          ? ['#ffaec4', '#ffd8e4', '#fff0f5']
          : ['#ffd092', '#ffe6be', '#fff4e0'];
  const threadCount = kind === 'rose' ? 20 : kind === 'peony' ? 12 : 8;
  const silkThreads: SilkThreadDef[] = Array.from({ length: threadCount }, (_, i) => ({
    cx: built.crownNormX + thRng.uniform(-0.14, 0.14),
    cy: built.crownNormY + thRng.uniform(-0.1, 0.16),
    rx: thRng.uniform(0.16, 0.42),
    ry: thRng.uniform(0.09, 0.28),
    rot: thRng.uniform(-0.9, 0.9),
    twist: thRng.uniform(1.2, 2.8),
    phase: thRng.uniform(0, TAU),
    speed: thRng.uniform(0.28, 0.62) * (thRng.random() < 0.5 ? 1 : -1),
    spread: thRng.uniform(0.6, 1.35),
    color: threadPalette[i % threadPalette.length],
    alpha: kind === 'rose' ? thRng.uniform(0.28, 0.56) : thRng.uniform(0.14, 0.3),
    width: thRng.uniform(0.7, 1.6),
  }));

  const entry: CachedDiamondRender = {
    canvas: finalCanvas,
    stages: renderedStages,
    workCanvas,
    workCtx,
    kind,
    artW,
    artH,
    knotNormX: clamp((built.knotWorld[0] * built.buffer.k + built.buffer.shiftX) / grid.sampleW, 0.1, 0.9),
    knotNormY: clamp((built.knotWorld[1] * built.buffer.k + built.buffer.shiftY) / grid.sampleH, 0.1, 0.95),
    petalsCount: built.petalsCount,
    sparkSpots: built.sparkSpots,
    dust,
    silkThreads,
    username: params.username || config.signature || 'ahm3d.dev',
  };

  if (sceneCache.size > 4) sceneCache.clear();
  sceneCache.set(paramKey, entry);
  return entry;
}

/* ─────────────────────────── Live Terminal Code Renderer ─────────────────────────── */
export function drawCodeTerminal(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  artH: number,
  sec: number,
  username: string,
  code: string
): void {
  const termTop = artH;
  const termH = h - termTop;
  if (termH < 40) return;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, termTop, w, termH);

  // Subtle divider glow
  const grad = ctx.createLinearGradient(0, termTop - 22, 0, termTop + 14);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.6, 'rgba(0,0,0,0.86)');
  grad.addColorStop(1, '#000000');
  ctx.fillStyle = grad;
  ctx.fillRect(0, termTop - 22, w, 36);

  const padX = Math.round(w * 0.048);
  const headerSize = Math.max(15, Math.round(w * 0.036));
  const headerY = termTop + Math.round(headerSize * 1.35);
  ctx.font = `700 ${headerSize}px "JetBrains Mono", Consolas, monospace`;
  ctx.fillStyle = '#f5f2f4';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(username, padX, headerY);

  // Subtle horizontal separator line below header like the reference videos
  const lineY = headerY + Math.round(headerSize * 0.72);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fillRect(padX, lineY, w - padX * 2, 1);

  const rawLines = (code || '').split(/\r?\n/).filter((l) => l.trim().length > 0);
  const lines =
    rawLines.length > 0
      ? rawLines
      : [
          'def build_peony(number: int, detail: float) -> Sprite:',
          '    parts = Parts()',
          '    for level, (layer, count) in enumerate(PETAL_LAYERS):',
          '        place = peony_petal(u, v, layer, around, wave, size)',
          '        color = petal_color(u, v, light, warm, wave)',
          '        parts.add(place, color, shine, PETAL_M)',
          '    return parts.sprite(detail, shadow=0.55, fold=FOLD_SHADOW)',
        ];

  const codeTop = lineY + Math.round(headerSize * 0.45);
  const lineH = Math.max(15, Math.round(termH / 16.2));
  const fontSize = Math.max(10, Math.round(lineH * 0.62));
  const maxVisible = Math.max(6, Math.floor((h - codeTop - 16) / lineH));

  // Smooth scrolling typing cursor across full 15s loop
  const totalVirtual = Math.max(1, Math.min(lines.length, 460));
  const charsPerSec = 220;
  const cursorLineFloat = ((sec * charsPerSec) / 38) % totalVirtual;
  const activeIdx = Math.floor(cursorLineFloat);
  const startIdx = Math.max(0, activeIdx - maxVisible + 2);

  ctx.font = `400 ${fontSize}px "JetBrains Mono", Consolas, monospace`;
  const gutterW = Math.round(fontSize * 3.1);

  for (let row = 0; row < maxVisible; row++) {
    const idx = startIdx + row;
    if (idx >= lines.length) break;
    const y = codeTop + row * lineH + lineH * 0.5;
    const lineStr = lines[idx].slice(0, 68);

    // Muted dark-gray line numbers matching video
    ctx.fillStyle = 'rgba(136, 130, 136, 0.52)';
    ctx.textAlign = 'right';
    ctx.fillText(String(idx + 1), padX + gutterW - 10, y);

    // Crisp silver-white monospace Python code matching reference videos
    ctx.textAlign = 'left';
    const isTyping = idx === activeIdx;
    const isDef = /^\s*(def|class|return|for|if|elif|else|from|import)\b/.test(lineStr);
    const shown = isTyping
      ? lineStr.slice(0, Math.max(1, Math.floor((cursorLineFloat - activeIdx) * lineStr.length)))
      : lineStr;
    ctx.fillStyle = isTyping ? '#ffffff' : isDef ? 'rgba(244, 232, 230, 0.94)' : 'rgba(224, 220, 224, 0.8)';
    ctx.fillText(shown, padX + gutterW, y);

    // Bright solid white block cursor at typing tip
    if (isTyping && Math.floor(sec * 3.2) % 2 === 0) {
      const tw = ctx.measureText(shown).width;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(padX + gutterW + tw + 2, y - fontSize * 0.52, Math.max(6, fontSize * 0.58), fontSize * 1.04);
    }
  }
}

/* ─────────────────────────── Live Glowing Silk Light Threads ─────────────────────────── */
function drawSilkThreads(
  ctx: CanvasRenderingContext2D,
  cached: CachedDiamondRender,
  artW: number,
  artH: number,
  sec: number,
  swayX: number,
  swayY: number,
  intensity: number
): void {
  if (intensity <= 0.01) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  const scale = artW / 720;

  for (const th of cached.silkThreads) {
    const t = sec * th.speed + th.phase;
    const pulse = (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 1.4))) * intensity;
    if (pulse < 0.04) continue;

    const cx = th.cx * artW + swayX;
    const cy = th.cy * artH + swayY;
    const rx = th.rx * artW;
    const ry = th.ry * artH;
    const cr = Math.cos(th.rot + Math.sin(t * 0.35) * 0.25);
    const sr = Math.sin(th.rot + Math.sin(t * 0.35) * 0.25);

    ctx.beginPath();
    const segs = 28;
    const sBegin = t * 0.55;
    const sSpan = th.spread * 2.2;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const a = sBegin + u * sSpan;
      const lx = Math.cos(a) * rx * (1 + 0.14 * Math.sin(th.twist * a + t * 0.5));
      const ly = Math.sin(a * 1.05 + Math.cos(t * 0.4) * 0.3) * ry;
      const px = cx + lx * cr - ly * sr;
      const py = cy + lx * sr + ly * cr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }

    // Soft outer luminous halo + crisp hairline silk core
    ctx.strokeStyle = th.color;
    ctx.globalAlpha = th.alpha * pulse * 0.24;
    ctx.lineWidth = Math.max(1.8, th.width * 4.2 * scale);
    ctx.stroke();

    ctx.globalAlpha = th.alpha * pulse * 0.85;
    ctx.lineWidth = Math.max(0.65, th.width * scale);
    ctx.stroke();
  }
  ctx.restore();
}

/* ─────────────────────────── Masked Stage Layer Composite ─────────────────────────── */
function drawMaskedStage(
  ctx: CanvasRenderingContext2D,
  workCanvas: HTMLCanvasElement,
  workCtx: CanvasRenderingContext2D,
  stage: CachedStageLayer,
  artW: number,
  artH: number,
  progress: number
): void {
  const eased = 1 - (1 - clamp(progress, 0, 1)) ** 2.6;
  if (eased <= 0.002) return;
  if (eased >= 0.998) {
    ctx.drawImage(stage.canvas, 0, 0, artW, artH);
    return;
  }

  if (stage.mode === 'fade') {
    ctx.save();
    ctx.globalAlpha = eased;
    ctx.drawImage(stage.canvas, 0, 0, artW, artH);
    ctx.restore();
    return;
  }

  // Exact soft directional / radial mask on reusable offscreen canvas (ZERO seams, ZERO holes!)
  workCtx.globalCompositeOperation = 'source-over';
  workCtx.clearRect(0, 0, artW, artH);
  workCtx.drawImage(stage.canvas, 0, 0, artW, artH);
  workCtx.globalCompositeOperation = 'destination-in';

  if (stage.mode === 'up') {
    const startY = stage.originNormY * artH + artH * 0.22;
    const endY = -artH * 0.08;
    const frontY = startY + (endY - startY) * eased;
    const feather = artH * 0.26;
    const grad = workCtx.createLinearGradient(0, frontY - feather, 0, frontY + feather * 0.65);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(1, 'rgba(255,255,255,1)');
    workCtx.fillStyle = grad;
    workCtx.fillRect(0, 0, artW, artH);
  } else {
    const ox = stage.originNormX * artW;
    const oy = stage.originNormY * artH;
    const maxR = Math.hypot(artW, artH) * 0.72;
    const radius = Math.max(12, maxR * eased);
    const innerR = radius * 0.58;
    const grad = workCtx.createRadialGradient(ox, oy, innerR, ox, oy, radius);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    workCtx.fillStyle = grad;
    workCtx.fillRect(0, 0, artW, artH);
  }

  workCtx.globalCompositeOperation = 'source-over';
  ctx.drawImage(workCanvas, 0, 0, artW, artH);
}

/* ─────────────────────────── Main 15s Frame Entry ─────────────────────────── */
export function renderDiamondFrame(
  ctx: CanvasRenderingContext2D,
  config: AnimationConfig,
  seconds: number,
  targetW: number,
  targetH: number,
  pythonCode = ''
): boolean {
  const params = parseDiamondPythonParams(pythonCode);
  const kind = resolveKind(config.template, params);
  if (!kind) return false;

  const isPortrait = targetH > targetW;
  const artW = targetW;
  const artH = isPortrait ? Math.round(targetH * 0.65) : targetH;
  const sec = Math.max(0, seconds) * Math.max(0.25, config.speed || 1);

  const cached = getOrBuildDiamondRender(kind, config, artW, artH, params);

  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, targetW, targetH);

  // Subtle alive breathing sway
  const swayAmp = isPortrait ? 2.4 : 1.7;
  const swayX = Math.sin(sec * 0.72) * swayAmp;
  const swayY = Math.cos(sec * 0.52) * (swayAmp * 0.42);
  const breathe = 1 + Math.sin(sec * 0.65) * 0.007;

  ctx.save();
  const pivotX = cached.knotNormX * artW;
  const pivotY = cached.knotNormY * artH;
  ctx.translate(pivotX + swayX, pivotY + swayY);
  ctx.scale(breathe, breathe);
  ctx.translate(-pivotX, -pivotY);

  // Exact multi-stage video reveal (0.00s → ~5.05s) with ZERO holes & ZERO seams!
  const stages = cached.stages;
  const lastStage = stages[stages.length - 1];
  if (sec >= lastStage.endSec) {
    ctx.drawImage(cached.canvas, 0, 0, artW, artH);
  } else {
    // Find latest fully completed stage as solid base layer
    let baseIdx = -1;
    for (let i = 0; i < stages.length; i++) {
      if (sec >= stages[i].endSec) baseIdx = i;
    }
    if (baseIdx >= 0) {
      ctx.drawImage(stages[baseIdx].canvas, 0, 0, artW, artH);
    }
    // Draw any active transitioning stages on top with smooth upward/radial mask
    for (let i = baseIdx + 1; i < stages.length; i++) {
      const st = stages[i];
      if (sec <= st.startSec) break;
      const prog = (sec - st.startSec) / Math.max(0.05, st.endSec - st.startSec);
      drawMaskedStage(ctx, cached.workCanvas, cached.workCtx, st, artW, artH, prog);
    }
  }
  ctx.restore();

  // Live glowing silk light threads sweeping across bouquet (matches Starlit Roses & Peony videos!)
  const threadStart = kind === 'rose' ? 1.9 : 3.6;
  const threadFade = smoothstep(threadStart, threadStart + 1.8, sec);
  drawSilkThreads(ctx, cached, artW, artH, sec, swayX, swayY, threadFade);

  // Live twinkling 4-point cross sparkles
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const sparkFade = smoothstep(2.4, 4.9, sec);
  for (const sp of cached.sparkSpots) {
    const twinkle = Math.pow(0.5 + 0.5 * Math.cos(sec * 2.25 + sp.phase), 10);
    if (twinkle < 0.05) continue;
    const x = sp.x * artW + swayX;
    const y = sp.y * artH + swayY;
    const arm = sp.reach * (artW / 720) * (0.58 + 0.85 * twinkle) * sparkFade;
    const g = ctx.createRadialGradient(x, y, 0, x, y, arm * 0.65);
    g.addColorStop(0, `rgba(255,248,244,${(0.98 * twinkle * sparkFade).toFixed(3)})`);
    g.addColorStop(0.28, `rgba(255,204,194,${(0.36 * twinkle * sparkFade).toFixed(3)})`);
    g.addColorStop(1, 'rgba(255,180,170,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, arm * 0.65, 0, TAU);
    ctx.fill();

    // Crisp razor-thin 4-point cross flare arms
    ctx.strokeStyle = `rgba(255,248,244,${(0.9 * twinkle * sparkFade).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.85, artW / 660);
    ctx.beginPath();
    ctx.moveTo(x - arm, y);
    ctx.lineTo(x + arm, y);
    ctx.moveTo(x, y - arm);
    ctx.lineTo(x, y + arm);
    ctx.stroke();
  }
  ctx.restore();

  // Full-frame drifting golden dust motes (y = 0..targetH)
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const dustFade = smoothstep(0.6, 3.0, sec);
  for (const d of cached.dust) {
    const yNorm = (d.y + sec * d.speed) % 1;
    const x = (d.x + Math.sin(sec * 0.8 + d.phase) * 0.025) * targetW;
    const y = yNorm * targetH;
    const flicker = 0.35 + 0.65 * Math.sin(sec * 1.9 + d.phase) ** 2;
    ctx.globalAlpha = flicker * 0.78 * (0.35 + 0.65 * dustFade);
    ctx.fillStyle = d.color;
    ctx.beginPath();
    ctx.arc(x, y, d.size * (targetW / 720), 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  // Live scrolling Python code terminal (portrait 9:16 layout matching video)
  if (isPortrait) {
    drawCodeTerminal(ctx, targetW, targetH, artH, sec, cached.username, pythonCode);
  }

  ctx.restore();
  return true;
}
